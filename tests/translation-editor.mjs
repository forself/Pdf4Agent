// node tests/translation-editor.mjs [chrome|msedge] [extracted site directory or HTTPS URL]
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
const out=path.join(repo,'output/pdf/editor-'+channel);
await mkdir(out,{recursive:true});

async function fixture(){
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const pdf=await PDFDocument.create(),page=pdf.addPage([540,400]);
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText('The weather is nice today.',{x:60,y:310,size:20,font,color:rgb(.04,.27,.28)});
  page.drawText('2026.12.16',{x:418,y:354,size:12,font,color:rgb(.2,.34,.35)});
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
  // Entirely raster second page. The second English line must not be
  // recognized or covered when dragging across the first one.
  c.height=1100;
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#10494a';ctx.fillRect(0,0,c.width,170);
  ctx.fillStyle='#ffffff';ctx.font='bold 52px Arial';ctx.fillText('LIBRARY',156,106);
  ctx.fillStyle='#151515';ctx.font='58px Arial';
  ctx.fillText('The library is open today.',156,426);
  ctx.fillStyle='#e8f3f2';ctx.fillRect(156,620,1188,252);
  ctx.fillStyle='#173e3f';ctx.font='44px Arial';
  ctx.fillText('Reading room',210,720);ctx.fillText('09:00 - 18:00',210,790);
  const scan=pdf.addPage([540,396]);
  scan.drawImage(await pdf.embedPng(c.toDataURL()),{x:0,y:0,width:540,height:396});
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
  p.setDefaultTimeout(20000);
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
  async function rejectEdit(){
    const prior=await image.getAttribute('src');
    await action('applyRegion');
    await loc('#mtProgress[hidden]').waitFor({state:'attached'});
    await loc('#mtStatus.mt-error').waitFor({state:'attached'});
    assert.ok(await panel.isVisible(),'Rejected edit closed the inspector');
    assert.ok(await image.getAttribute('src')===prior,'Rejected edit changed the rendered preview');
  }
  async function download(index,name){
    await image.evaluate(el=>el.decode());
    const [file]=await Promise.all([p.waitForEvent('download'),action('save')]);
    const data=await readFile(await file.path());
    const proof=await p.evaluate(inspect,{index,encoded:data.toString('base64')});
    assert.ok(proof.matches,'Download differs from the current PDF preview');
    assert.deepEqual(proof.pages.map(p=>p.view),[[0,0,540,400],[0,0,540,396]]);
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
  const bounds=selector=>loc(selector).evaluate(el=>
    ['left','top','width','height'].map(k=>Number.parseFloat(el.style[k])));
  async function number(key,value){
    const field=loc('#mtRegion'+key);
    await field.fill(String(value));await field.press('Tab');
    assert.equal(Number(await field.inputValue()),value);
  }
  const exact=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.2,actual+' differs from '+expected);
  try{
    await p.goto(url);
    if(offline)await loc('html[data-privacy-gate="open"]').waitFor();
    await press('#translateOpen');active=true;
    await p.locator('#translationDialog[open]').waitFor();
    const before=await p.evaluate(()=>Pdf4AgentMonitor.snapshot());
    const original=Buffer.from(await p.evaluate(fixture),'base64');
    await writeFile(path.join(out,tag+'-original.pdf'),original);
    await p.setInputFiles('#mtPack',path.join(repo,'dist/Pdf4Agent-translation.zip'));
    await loc('#mtPackRow.mt-ready').waitFor();await ready();
    await action('swap');await press('#mtLayout label');await press('#mtOcr label');
    assert.equal(await loc('#mtOcrInput').isChecked(),false);
    await p.setInputFiles('#mtFile',{name:'notice.pdf',mimeType:'application/pdf',buffer:original});
    await ready();await task('run');await task('preview');
    const [baseline,rawScan]=await download(0);
    assert.equal(rawScan.length,0,'Raster page was processed despite automatic OCR being off');
    const initial=baseline.find(item=>item.text.includes('天氣'));
    assert.ok(initial,JSON.stringify(baseline));exact(initial.x,60);exact(initial.y,310);
    await press(zone);await panel.waitFor();
    assert.match(await input.inputValue(),/weather/i);
    assert.match(await output.inputValue(),/天氣/);
    for(const [selector,component] of [['#mtRegionText','TextArea'],['#mtRegionX','NumberInput'],[zone,'BasicButton']]){
      assert.ok(await loc(selector).evaluate((el,type)=>!!el.closest('[data-bricks-mounted="'+type+'"]'),component));
    }
    await input.fill('The weather changed yesterday.');
    await rejectEdit(); // Source changed, but the translation is stale.
    await output.fill('未提交的內容');await number('X',800);
    await rejectEdit(); // Off-page placement must not commit.
    await action('discardRegion');
    await panel.waitFor({state:'hidden'});
    await press(zone);await panel.waitFor();
    assert.equal(await output.inputValue(),initial.text);
    // Drag at 150% and verify the resulting displacement in PDF points.
    const unzoomed=await image.boundingBox();
    await task('zoomIn');
    assert.equal(await loc('#mtZoomValue').textContent(),'150%');
    const block=await center(loc('#mtOutline'));
    const screen=await image.boundingBox();
    assert.ok(Math.abs(screen.width/unzoomed.width-1.5)<.02,'Preview did not zoom');
    await drag(block.x+block.width/2,block.y+block.height/2,screen.width*30/540,screen.height*24/400);
    const dx=Number(await loc('#mtRegionX').inputValue()),dy=Number(await loc('#mtRegionY').inputValue());
    assert.ok(Math.abs(dx-30)<3&&Math.abs(dy-24)<3,'Drag offsets '+JSON.stringify({dx,dy}));
    // Separate a new tap from Chromium's touch gesture suppression window.
    if(cdp)await p.waitForTimeout(400);
    await task('zoomOut');
    assert.equal(await loc('#mtZoomValue').textContent(),'100%');
    await task('applyRegion');await panel.waitFor({state:'hidden'});
    const dragged=(await download(0))[0].find(item=>item.text===initial.text);
    exact(dragged.x,initial.x+dx);exact(dragged.y,initial.y-dy);
    await task('undoRegion');
    assert.deepEqual((await download(0))[0],baseline,'Undo did not restore original text geometry');
    await press(zone);await panel.waitFor();
    const corrected='今天晴朗，適合散步。';
    await output.fill(corrected);
    await number('Size',22);await number('X',18);await number('Y',32);
    await ready();await shot('position');
    const textBox=await bounds('#mtOutline');
    await task('applyRegion');await panel.waitFor({state:'hidden'});
    assert.deepEqual(await bounds(zone),textBox,'Text outline differed from exported glyph bounds');
    const [native]=await download(0);
    const edited=native.find(item=>item.text===corrected);
    assert.ok(edited,JSON.stringify(native));exact(edited.x,78);exact(edited.y,278);exact(edited.size,22);
    assert.ok(!native.some(item=>item.text===initial.text||/weather/i.test(item.text)));
    await press(zone);await panel.waitFor();
    assert.equal(await output.inputValue(),corrected);
    await action('discardRegion');await task('next');

    assert.equal(await loc(zone).count(),0);
    const blank=await image.getAttribute('src');
    await action('region');
    const area=await center(image);
    await drag(area.x+area.width*.08,area.y+area.height*.31,area.width*.54,area.height*.11);
    await panel.waitFor();await ready();
    const recognized=await input.inputValue();
    assert.match(recognized,/library is open today/i);
    assert.doesNotMatch(recognized,/reading|room|09:00/i);
    await input.fill('Retry');
    if(offline){
      await center(loc('[data-mt="retryOcr"]'));
      await p.waitForTimeout(400);
    }
    await action('retryOcr');
    await p.waitForFunction(()=>document.getElementById('mtRegionSource').value!=='Retry');
    await ready();
    assert.equal(await input.inputValue(),recognized);
    await task('regionTranslate');
    const translated=await output.inputValue();
    assert.match(translated,/圖書館/);
    await output.fill('今日圖書館開館。');
    await number('Size',16);await ready();await shot('ocr');
    const manualBox=await bounds('#mtOutline');
    await task('applyRegion');await panel.waitFor({state:'hidden'});
    assert.deepEqual(await bounds(zone),manualBox,'OCR outline differed from exported glyph bounds');
    const [first,second]=await download(1,'translated');
    assert.deepEqual(first,native,'Manual OCR changed an unrelated page');
    assert.equal(second.length,1);assert.equal(second[0].text,'今日圖書館開館。');
    exact(second[0].size,16);
    assert.ok(second[0].x>=38&&second[0].x<66&&second[0].y>220&&second[0].y<282,JSON.stringify(second[0]));
    const committed=await image.getAttribute('src');
    assert.ok(committed!==blank);await shot('result');
    await press(zone);await panel.waitFor();
    await task('removeRegion');await panel.waitFor({state:'hidden'});
    assert.equal(await loc(zone).count(),0);
    assert.ok(await image.getAttribute('src')===blank,'Removing the region did not recover the source scan');
    assert.deepEqual((await download(1))[1],[]);
    await task('undoRegion');
    assert.ok(await image.getAttribute('src')===committed,'Undo did not recover the translated scan');
    await task('back');assert.deepEqual((await download(0))[0],native);
    await action('close');
    assert.equal(await loc('#mtRegionText').count(),0);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    console.log('PASS',channel,tag,'preview edits, stale/off-page rejection, zoomed drag, numeric offsets, font size, undo, manual OCR, translation, removal, PDF rendering',{dx,dy,recognized,translated});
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
