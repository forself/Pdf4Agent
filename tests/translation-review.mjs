// node tests/translation-review.mjs [chrome|msedge] [extracted site directory or HTTPS URL]
// Uses an actual translation pack, print OCR, mouse and emulated touch input.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const channel=process.argv[2]||'chrome';
const repo=fileURLToPath(new URL('../',import.meta.url));
const arg=process.argv[3]||repo,hosted=arg.startsWith('https://'),root=hosted?null:path.resolve(arg);
const out=path.join(repo,'output/pdf/review-'+channel);
await mkdir(out,{recursive:true});

// The first page uses the real model. Seed known mistakes on the second page
// using the regular proofreader, not internal application state.
const phrase='Do not set AB-123 to 15 mm, 30%, USD 70 on 2026-03-01. Count 100';
const mistakes='AB-132 設定 15 cm，35%，USD 80，日期 2026-02-03。數量 200';
const corrected='請勿將 AB-123 設為 15 mm，30%，USD 70，日期 2026-03-01。數量 100';
const rows=[
  [phrase,mistakes,corrected],
  ['Daily forecast','每日預測','每日預報'],
  ['Open the door','Open the door','打開門'],
  ['Close the door','請關閉大門。請關閉大門。','請關閉大門。'],
  ['Weather','今天的天氣預報與未來一星期全國各地每日氣溫的變化及基本戶外活動建議會刊載在明早的新聞上。','天氣']
];

async function fixture(texts){
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const pdf=await PDFDocument.create(),page=pdf.addPage([540,400]);
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  const label=(page,text,y,size=20)=>page.drawText(text,{x:60,y,size,font,color:rgb(.04,.27,.28)});
  label(page,'The weather is nice today.',344);
  // A second column lets the split view show a complete source and translation.
  page.drawText('The weather is nice today.',{x:344,y:344,size:15,font,color:rgb(.04,.27,.28)});
  label(page,'Daily forecast',294);
  const c=document.createElement('canvas');
  c.width=1500;c.height=680;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#ccebed';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#ffbc59';ctx.beginPath();ctx.arc(1030,230,108,0,Math.PI*2);ctx.fill();
  for(const [i,color] of ['#8dbdc3','#308b93','#195460'].entries()){
    ctx.beginPath();ctx.moveTo(0,c.height);
    for(let x=0;x<=c.width;x++)ctx.lineTo(x,305+95*i+60*Math.cos(x*.006+1.5*i)+42*Math.cos(x*.012-i));
    ctx.lineTo(c.width,c.height);ctx.fillStyle=color;ctx.fill();
  }
  page.drawImage(await pdf.embedPng(c.toDataURL()),{x:60,y:44,width:420,height:190});
  const sheet=pdf.addPage([540,400]);
  texts.forEach((text,i)=>label(sheet,text,346-i*65,i?18:13));

  // Deliberately ambiguous 11.Il yields a near-threshold scan with Arial
  // in Windows Chromium. No OCR results are injected.
  c.height=1500;
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='black';ctx.font='50px Arial';
  ['Open hours','Payment 11.Il USD','Code XAB-3841'].forEach((line,i)=>ctx.fillText(line,95,215+i*315));
  const scan=pdf.addPage([500,500]);
  scan.drawImage(await pdf.embedPng(c.toDataURL()),{x:0,y:0,width:500,height:500});
  return pdf.saveAsBase64();
}

// Use the same local PDF.js engine on the download. Exclude editor controls
// from the pixel comparison, and inspect the actual PDF text matrices too.
async function inspect({encoded,index}){
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const preview=document.querySelector('#mtPageImage').src;
  const rendered=await PDFTools.thumbnail(bytes,index,1.25);
  const pdf=await PDFTools.renderDocument(bytes);
  const pages=[];
  try{
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n),{items}=await page.getTextContent();
      pages.push({view:page.view,items:items.filter(t=>t.str.trim()).map(t=>({
        text:t.str,x:t.transform[4],y:t.transform[5],size:Math.hypot(t.transform[0],t.transform[1])
      }))});
    }
    return {matches:preview===rendered.url,pages};
  }finally{await pdf.destroy();}
}

async function test(browser,url,offline){
  const width=offline?390:1440,tag=hosted?'hosted':String(width);
  const p=await browser.newPage({viewport:{width,height:offline?844:1000},offline,isMobile:offline,
    hasTouch:offline,serviceWorkers:'block',locale:'zh-TW'});
  p.setDefaultTimeout(40000);
  const cdp=offline?await p.context().newCDPSession(p):null;
  // Creating a CDP session before navigation can reset navigator.onLine.
  if(cdp)await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const loc=s=>p.locator(s),press=s=>offline?loc(s).tap():loc(s).click();
  const action=k=>press('[data-mt="'+k+'"]:visible');
  const zone='#mtCanvas [data-zone="0"]',panel=loc('#mtInspector'),image=loc('#mtPageImage');
  const input=loc('#mtRegionSource'),output=loc('#mtRegionText');
  const shot=name=>p.screenshot({path:path.join(out,tag+'-'+name+'.png')});
  const issues=[];
  let active=false;
  p.on('pageerror',e=>issues.push(e.message));
  p.on('websocket',()=>issues.push('websocket'));
  await p.route(/^https?:/,route=>{
    const r=route.request();
    if(!offline&&r.method()==='GET'&&r.url().startsWith(url))return route.continue();
    if(!hosted||active)issues.push(r.method());
    return route.abort();
  });
  async function ready(){
    await loc('#mtProgress[hidden]').waitFor({state:'attached',timeout:120000});
    assert.equal(await loc('#mtStatus.mt-error').count(),0,await loc('#mtStatus').textContent());
    assert.ok(await loc('#translationDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Horizontal overflow');
  }
  async function task(k){
    await action(k);await ready();
  }
  async function download(index,name){
    await image.evaluate(el=>el.decode());
    const [file]=await Promise.all([p.waitForEvent('download'),action('save')]);
    const data=await readFile(await file.path());
    const proof=await p.evaluate(inspect,{index,encoded:data.toString('base64')});
    assert.ok(proof.matches,'Download differs from the current PDF preview');
    assert.deepEqual(proof.pages.map(p=>p.view),[[0,0,540,400],[0,0,540,400],[0,0,500,500]]);
    if(name)await writeFile(path.join(out,tag+'-'+name+'.pdf'),data);
    return proof.pages.map(p=>p.items);
  }
  async function drag(x,y,dx,dy){
    if(cdp){
      for(let i=0;i<=8;i++){
        const point={x:x+i*dx/8,y:y+i*dy/8};
        await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[point]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await p.mouse.move(x,y);await p.mouse.down();
      await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up();
    }
  }
  async function center(el){
    await el.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    return el.boundingBox();
  }
  const quality=loc('#mtQualityPanel'),split=loc('#mtLensDivider');
  const originalLayer=loc('#mtLensOriginal'),peek=loc('#mtLensPeek');
  const codes=new Set();
  const issue=(code,page,index)=>'[data-issue="'+code+'"][data-page="'+page+'"][data-index="'+index+'"]';
  async function showQA(){
    if(!await quality.isVisible())await task('quality');
    await quality.waitFor();
    assert.ok(await quality.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Warning list overflow');
  }
  async function jump(code,page,index){
    await showQA();
    const selector=issue(code,page,index);
    assert.equal(await loc(selector).count(),1,'Missing '+selector+' in '+await quality.textContent());
    assert.equal(await loc(selector).getAttribute('data-bricks-mounted'),'BasicButton');
    await press(selector);
    await panel.waitFor();await ready();
    assert.ok(!await quality.isVisible(),'Warnings obscured block');
    assert.ok((await loc('#mtSheet').textContent()).includes('第 '+(page+1)+' 頁'));
    assert.ok(await loc('#mtOutline').isVisible());
    assert.equal(await loc('#mtIssueSummary [data-check]').first().getAttribute('data-check'),code);
    codes.add(code);
  }
  async function apply(){
    await task('applyRegion');await panel.waitFor({state:'hidden'});
  }
  async function cleared(code,page,index){
    await showQA();
    assert.equal(await loc(issue(code,page,index)).count(),0,'Unresolved '+code);
  }
  async function compare(original,translation){
    const expected=await p.evaluate(async data=>{
      const raw=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      return (await PDFTools.thumbnail(raw,0,1.25)).url;
    },original.toString('base64'));
    const preview=await image.getAttribute('src');
    assert.notEqual(expected,preview);
    await task('lensOriginal');await originalLayer.waitFor();
    assert.ok(await originalLayer.evaluate((e,src)=>e.src===src,expected),'Wrong original page');
    await task('lensOcr');await loc('#mtLensOcr').waitFor();
    assert.equal(await loc('[data-recognized="0"]').textContent(),'The weather is nice today.');
    await task('lensCompare');await loc('#mtLensHandle').waitFor();
    const ratio=async()=>Number(await split.getAttribute('aria-valuenow'));
    assert.ok(await split.evaluate(el=>!!el.closest('[data-bricks-mounted="Slider"]')));
    assert.equal(await ratio(),50);
    const r=await center(image);
    await drag(r.x+r.width*.5,r.y+r.height*.5,r.width*.05,0);
    assert.ok(Math.abs(await ratio()-55)<=1,'Divider did not move');
    if(cdp)await p.waitForTimeout(400);
    const before=await ratio();
    await split.press('ArrowRight');
    assert.equal(await ratio(),before+5);
    assert.ok((await originalLayer.evaluate(e=>e.style.clipPath)).includes((95-before)+'%'));
    assert.ok(await image.evaluate((e,src)=>e.src===src,preview));
    await shot('compare');
    await task('lensTranslation');await originalLayer.waitFor({state:'hidden'});
    const z=await center(loc(zone));
    if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:z.x+z.width/2,y:z.y+z.height/2}]});
    else await loc(zone).hover();
    await peek.waitFor();
    assert.equal(await loc('#mtLensPeekSource').textContent(),'The weather is nice today.');
    assert.equal(await loc('#mtLensPeekText').textContent(),translation);
    await loc('#mtLensCrop').waitFor();
    await shot('peek');
    if(cdp){
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await p.waitForTimeout(500);
    }else await p.mouse.move(0,0);
    await peek.waitFor({state:'hidden'});
    assert.ok(!await panel.isVisible(),'Peeking also opened the editor');
  }
  try{
    await p.goto(url);
    if(offline)await loc('html[data-privacy-gate="open"]').waitFor();
    await loc('#toolGrid [data-tool]').first().waitFor();
    await press('#translateOpen');active=true;
    await p.locator('#translationDialog[open]').waitFor();
    const before=await p.evaluate(()=>Pdf4AgentMonitor.snapshot());
    const original=Buffer.from(await p.evaluate(fixture,rows.map(row=>row[0])),'base64');
    await writeFile(path.join(out,tag+'-original.pdf'),original);
    await p.setInputFiles('#mtPack',path.join(repo,'dist/Pdf4Agent-translation.zip'));
    await loc('#mtPackRow.mt-ready').waitFor();await ready();
    await action('swap');await press('#mtLayout label');
    assert.ok(await loc('#mtOcrInput').isChecked());
    await p.setInputFiles('#mtFile',{name:'review.pdf',mimeType:'application/pdf',buffer:original});
    await ready();await task('run');
    const translation=await loc('#mtTranslation').inputValue();
    assert.match(translation,/天氣/);
    await action('nextBlock');await action('nextBlock');
    assert.equal(await loc('#mtSource').inputValue(),'Daily forecast');
    await loc('#mtTranslation').fill('每日預報');
    await action('next');
    for(const [i,[source,target]] of rows.entries()){
      if(i)await action('nextBlock');
      assert.equal(await loc('#mtSource').inputValue(),source);
      await loc('#mtTranslation').fill(target);
    }
    await action('back');await task('preview');
    await compare(original,translation);
    console.log('PASS',channel,tag,'original, native source, split, keyboard, translation and peek');

    for(const [code,y] of [['overlap',50],['image',222]]){
      await press(zone);await panel.waitFor();
      const field=loc('#mtRegionY');
      await field.fill(String(y));await field.press('Tab');await apply();
      await jump(code,0,0);
      assert.equal(await output.inputValue(),translation);
      await task('resetPlacement');await apply();
      await cleared(code,0,0);
      await task('quality');
    }
    await showQA();
    assert.equal(await loc('#mtIssueList [data-issue]').count(),12);
    await shot('warnings');
    const factual=['model','amount','percent','date','unit','negation','number'];
    for(const code of factual){
      await jump(code,1,0);
      assert.equal(await input.inputValue(),phrase);
      assert.equal(await output.inputValue(),mistakes);
      if(code!=='number')await task('discardRegion');
    }
    await output.fill(corrected);
    await shot('jump');await apply();
    for(const code of factual)await cleared(code,1,0);
    await task('quality');await task('undoRegion');
    await jump('number',1,0);
    assert.equal(await output.inputValue(),mistakes);
    await output.fill(corrected);await apply();
    for(const [j,code] of ['term','missing','duplicate','fit'].entries()){
      const i=j+1;
      await jump(code,1,i);
      assert.equal(await input.inputValue(),rows[i][0]);
      assert.equal(await output.inputValue(),rows[i][1]);
      await output.fill(rows[i][2]);await apply();await cleared(code,1,i);
    }
    console.log('PASS',channel,tag,'13 warning jumps, corrections and undo');
    await jump('ocr',2,1);
    const reading=await input.inputValue();
    assert.match(reading,/Payment/);
    await input.fill('Payment 11.11 USD');await output.fill('付款 11.11 USD');
    await press('#mtReviewed label');
    await apply();await cleared('ocr',2,1);
    assert.equal(await loc('#mtIssueList [data-issue]').count(),0);
    await task('quality');
    await task('lensOcr');await loc('#mtLensOcr').waitFor();
    assert.equal(await loc('[data-recognized="1"]').textContent(),reading);
    await p.waitForTimeout(200);
    await shot('ocr');
    const [first,second,third]=await download(2,'corrected');
    assert.ok(first.some(item=>item.text===translation));
    for(const [,,text] of rows)assert.ok(second.some(item=>item.text===text),JSON.stringify(second));
    assert.ok(third.some(item=>item.text==='付款 11.11 USD'));
    await action('close');
    assert.equal(await loc('#mtQualityPanel,#mtLensCrop,#mtRegionText').count(),0);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);assert.equal(codes.size,14);
    console.log('PASS',channel,tag,'OCR review, original recognition retained, PDF readback, preview parity, privacy',Array.from(codes).join(', '));
  }catch(error){
    await shot('failure');
    console.error(channel,tag,issues,await loc('#mtStatus').allTextContents());
    throw error;
  }finally{await p.close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,arg,false);
  else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    await test(browser,site,false);
    await test(browser,pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1',true);
  }
}finally{server?.kill();await browser.close();}
