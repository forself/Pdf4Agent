// node tests/translation-layout.mjs [chrome|msedge] [extracted site directory or HTTPS installation]
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument} from 'pdf-lib';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const channel=process.argv[2]||'chrome';
const repo=fileURLToPath(new URL('../',import.meta.url));
const arg=process.argv[3]||repo,hosted=arg.startsWith('https://'),root=hosted?null:path.resolve(arg);
const out=path.join(repo,'output/pdf/layout-'+channel);
await mkdir(out,{recursive:true});
async function fixture(){
  const {PDFDocument,StandardFonts,rgb,degrees}=PDFLib;
  const pdf=await PDFDocument.create(),page=pdf.addPage([540,405]);
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  const teal=rgb(.02,.33,.33),ink=rgb(.08,.18,.24),line=rgb(.64,.74,.76);
  const label=(text,x,y,size,color=ink)=>page.drawText(text,{font,x,y,size,color});
  const canvas=document.createElement('canvas');
  canvas.width=1200;canvas.height=300;
  const ctx=canvas.getContext('2d');
  const sky=ctx.createLinearGradient(0,0,0,300);
  sky.addColorStop(0,'#bde1e4');sky.addColorStop(1,'#fcebd2');
  ctx.fillStyle=sky;ctx.fillRect(0,0,1200,300);
  ctx.fillStyle='#ffbc58';ctx.beginPath();ctx.arc(840,118,62,0,Math.PI*2);ctx.fill();
  for(const [i,color] of ['#74acb8','#31858e','#164f5c'].entries()){
    ctx.beginPath();ctx.moveTo(0,300);
    for(let x=0;x<=1200;x++)ctx.lineTo(x,140+52*i+42*Math.cos(x*.008+2*i)+28*Math.cos(x*.013-1.4*i));
    ctx.lineTo(1200,300);ctx.fillStyle=color;ctx.fill();
  }
  page.drawImage(await pdf.embedPng(canvas.toDataURL()),{x:40,y:222,width:460,height:115});
  label('Weather report',40,352,24,teal);
  label('2026.12.16',425,354,14);
  label('The weather is nice today.',40,187,17);
  page.drawRectangle({x:40,y:110,width:460,height:38,color:rgb(.9,.96,.95)});
  page.drawRectangle({x:40,y:34,width:460,height:114,borderWidth:1,borderColor:line});
  for(const y of [72,110])page.drawLine({start:{x:40,y},end:{x:500,y},color:line});
  page.drawLine({start:{x:270,y:34},end:{x:270,y:148},color:line});
  label('City',54,124,14,teal);label('Temperature',284,124,14,teal);
  label('Tokyo',54,86,14);label('18',284,86,14);
  label('Taipei',54,48,14);label('23',284,48,14);
  page.drawText('SIDE NOTE',{x:523,y:36,size:9,rotate:degrees(90),font});
  canvas.width=1500;canvas.height=1500;
  ctx.fillStyle='white';ctx.fillRect(0,0,1500,1500);
  ctx.fillStyle='black';ctx.font='60px Arial';ctx.fillText('Today is a sunny day.',95,180);
  ctx.lineWidth=6;ctx.strokeRect(60,230,1380,360);ctx.strokeRect(60,230,720,180);
  ctx.fillText('Daily forecast',95,350);ctx.fillText('Weather',840,350);
  ctx.fillText('Daily forecast',95,530);ctx.fillText('Tomorrow',840,530);
  ctx.fillStyle='#369';ctx.fillRect(70,790,600,440);ctx.fillStyle='#bbc';ctx.fillRect(670,790,650,440);
  ctx.fillStyle='black';ctx.fillText('KEEP THIS CHART',400,1010);ctx.fillText('123456789',100,1380);
  const scan=pdf.addPage([500,500]);
  scan.drawImage(await pdf.embedPng(canvas.toDataURL()),{x:0,y:0,width:500,height:500});
  pdf.addPage([440,300]);
  return pdf.saveAsBase64();
}

async function sixRoutes(p,press,act,ready){
  const zip=await JSZip.loadAsync(await readFile(path.join(repo,'dist/Pdf4Agent-translation.zip')));
  const fonts={
    ja:await zip.file('font/NotoSansJP-Regular.otf').async('nodebuffer'),
    'zh-Hant':await readFile(path.join(root,'fonts/NotoSansTC-Regular.otf'))
  };
  const examples={en:'The weather is nice today.',ja:'今日は天気がいいです。','zh-Hant':'今天的天氣很好。'};
  const expected={en:/weather/i,ja:/天気/,'zh-Hant':/天氣/};
  await press('#mtLayout label');
  for(const [from,text] of Object.entries(examples)){
    const doc=await PDFDocument.create();doc.registerFontkit(fontkit);
    const font=await doc.embedFont(fonts[from]||fonts['zh-Hant'],{subset:true});
    doc.addPage([420,160]).drawText(text,{x:30,y:74,font,size:15});
    await press('#mtFromLanguage');await press('#mtFrom [role="option"][data-value="'+from+'"]');
    await p.setInputFiles('#mtFile',{name:'native.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())});
    await ready();
    assert.equal(await p.inputValue('#mtSource'),text);
    for(const to of Object.keys(examples)){
      if(to===from)continue;
      await press('#mtToLanguage');await press('#mtTo [role="option"][data-value="'+to+'"]');
      await act('run');await ready();
      assert.match(await p.inputValue('#mtTranslation'),expected[to]);
      if(to!=='en'&&from!=='en')assert.match(await p.innerText('#mtEnglish'),expected.en);
      await act('preview');await ready();
      const [dl]=await Promise.all([p.waitForEvent('download'),act('save')]);
      const decoded=await p.evaluate(async base64=>{
        const pdf=await PDFTools.renderDocument(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));
        try{
          const page=await pdf.getPage(1);
          return (await page.getTextContent()).items.map(t=>t.str).join('');
        } finally {await pdf.destroy();}
      },(await readFile(await dl.path())).toString('base64'));
      assert.match(decoded,expected[to]);assert.doesNotMatch(decoded,expected[from]);
      console.log('PASS preserved',channel,from,to,decoded);
      await act('editing');
    }
  }
}
async function test(url,offline) {
  const size=offline?390:1440,issues=[];
  const p=await b.newPage({viewport:{width:size,height:offline?844:1000},offline,hasTouch:offline,isMobile:offline,serviceWorkers:'block',locale:'zh-TW'});
  let active=false;
  await p.route(/^https?:/,route=>{
    const r=route.request();
    if(!offline&&r.url().startsWith(url)&&r.method()==='GET')return route.continue();
    if(!hosted||active)issues.push(r.method());
    return route.abort();
  });
  p.on('pageerror',e=>issues.push(e.message));
  const locate=q=>p.locator(q),source=locate('#mtSource'),result=locate('#mtTranslation');
  const press=q=>offline?locate(q).tap():locate(q).click();
  const act=k=>press('[data-mt="'+k+'"]:visible');
  async function ready(){
    await locate('#mtProgress[hidden]').waitFor({state:'attached',timeout:120000});
    assert.equal(await locate('#mtStatus.mt-error').count(),0,await locate('#mtStatus').textContent());
    assert.ok(await locate('#translationDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  try{
    await p.goto(url);
    if(offline)await locate('html[data-privacy-gate="open"]').waitFor();
    await press('#translateOpen');active=true;
    await p.locator('#translationDialog[open]').waitFor();
    const before=await p.evaluate(()=>Pdf4AgentMonitor.snapshot());
    const input=Buffer.from(await p.evaluate(fixture),'base64');
    await writeFile(path.join(out,'original.pdf'),input);
    await p.setInputFiles('#mtPack',path.join(repo,'dist/Pdf4Agent-translation.zip'));await ready();
    await act('swap');
    assert.equal(await source.getAttribute('lang'),'en');
    if(offline)await press('#mtLayout label');
    await p.setInputFiles('#mtFile',{name:'weather.pdf',mimeType:'application/pdf',buffer:input});
    if(!offline){
      await locate('#mtProgress[hidden]').waitFor({state:'attached',timeout:120000});
      assert.match(await locate('#mtStatus').textContent(),/1 頁未取得文字/);
    }else await ready();
    if(!offline){
      await act('run');await ready();
      const reflow=await result.inputValue();
      assert.match(reflow,/天氣/);
      await result.fill(reflow+' 7179');
      await press('#mtLayout label');await ready();
      await locate('#mtExports:not([hidden])').waitFor({timeout:120000});
    }else{
      await act('run');await ready();
    }
    assert.equal(await source.inputValue(),'Weather report');
    assert.equal(await locate('#mtBilingual').isVisible(),false);
    assert.equal(await locate('[data-mt=json]').isVisible(),false);
    await result.fill('天氣報告');
    await act('nextBlock');
    assert.equal(await source.inputValue(),'The weather is nice today.');
    assert.match(await result.inputValue(),/天氣/);
    await act('nextBlock');assert.equal(await source.inputValue(),'City');
    await press('#mtKeep label');
    await act('nextBlock');assert.equal(await source.inputValue(),'Temperature');
    await result.fill('超出範圍'.repeat(80));
    await p.screenshot({path:path.join(out,size+'-edit.png')});
    await act('preview');await ready();
    assert.match(await locate('#mtDetails').textContent(),/3, 4/);
    await act('reviewBlock');assert.equal(await source.inputValue(),'City');
    assert.equal(await locate('#mtKeepInput').isChecked(),true);
    await act('nextBlock');await result.fill('氣溫');
    await act('preview');await ready();
    assert.ok(!(await locate('#mtDetails').textContent()).includes('3, 4'));
    await locate('#mtPageImage').evaluate(img=>img.decode());
    await p.screenshot({path:path.join(out,size+'-preview.png')});
    const [dl]=await Promise.all([p.waitForEvent('download'),act('save')]);
    const bytes=await readFile(await dl.path());
    await writeFile(path.join(out,'translated.pdf'),bytes);
    const proof=await p.evaluate(async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const same=(await PDFTools.thumbnail(bytes,0,1.25)).url===document.querySelector('#mtPageImage').src;
      const pdf=await PDFTools.renderDocument(bytes);
      const pages=[];
      try {
        for(let i=1;i<=pdf.numPages;i++){
          const page=await pdf.getPage(i);
          pages.push({size:page.view,text:(await page.getTextContent()).items.map(t=>t.str).join('').replace(/\s/gu,'')});
        }
      }finally{await pdf.destroy();}
      return {same,pages};
    },bytes.toString('base64'));
    assert(proof.same);assert.deepEqual(proof.pages.map(p=>p.size),[[0,0,540,405],[0,0,500,500],[0,0,440,300]]);
    for(const part of ['氣溫','天氣報告','City','SIDENOTE','18','23'])assert(proof.pages[0].text.includes(part),proof.pages[0].text);
    assert.doesNotMatch(proof.pages[0].text,/weather|temperature|超出/i);
    assert.match(proof.pages[1].text,/\p{Script=Han}/u);
    assert.equal(proof.pages[2].text,'');
    await act('next');await ready();await act('next');await ready();await act('editing');
    assert.equal(await locate('#mtSkipped').isVisible(),true);
    await act('back');await act('back');assert.equal(await result.inputValue(),'天氣報告');
    if(!offline){
      await press('#mtLayout label');await ready();
      assert.match(await result.inputValue(),/7179/);
      await press('#mtLayout label');await ready();
      assert.equal(await result.inputValue(),'天氣報告');
    }
    await act('reset');assert.equal(await source.inputValue(),'');assert.equal(await locate('#mtLayoutInput').isChecked(),false);
    if(offline)await sixRoutes(p,press,act,ready);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    console.log('PASS',channel,size,url.split(':')[0],proof.pages.map(p=>p.text));
  }catch(e){
    await p.screenshot({path:path.join(out,'failure.png')});
    console.error(issues,await locate('#mtStatus').allTextContents(),await locate('#mtSkipped').allTextContents());throw e;
  }finally{await p.close();}
}

const b=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(arg,false);
  else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
    const [line]=await once(server.stdout,'data');
    const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    await test(site,false);
    await test(pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1',true);
  }
}finally{server?.kill();await b.close();}
