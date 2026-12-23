// node tests/image-cuts-auto-ui.mjs [chrome|msedge] [extracted directory or HTTPS URL]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inflateSync} from 'node:zlib';
import {PDFDocument,PDFName} from 'pdf-lib';
import {chromium} from 'playwright';
import {downloadBytes} from './translation-download.mjs';

const channel=process.argv[2]||'chrome';
const target=process.argv[3]||fileURLToPath(new URL('../',import.meta.url));
const hosted=target.startsWith('https://');
const colors=[[30,92,124],[201,88,46],[78,117,76],[96,65,141]];

// Four white sheets on a gray background, separated by 20 px gutters.
// The colored stamps let us identify pages independently of the editor.
function fixtures(colors){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const png=()=>canvas.toDataURL().split(',')[1];
  function text(x,y){
    ctx.fillStyle='#202830';ctx.font='18px sans-serif';
    for(let row=0;row<18;row++){
      ctx.fillText('Page notes  '+(row+1)+'     Review the table of contents.',x+34,y+65+row*30);
    }
  }
  canvas.width=480;canvas.height=640;
  ctx.fillStyle='white';ctx.fillRect(0,0,480,640);text(0,0);
  const plain=png();
  canvas.width=980;canvas.height=1300;
  ctx.fillStyle='#aaa';ctx.fillRect(0,0,980,1300);
  colors.forEach((rgb,i)=>{
    const x=i%2*500,y=(i>>1)*660;
    ctx.fillStyle='white';ctx.fillRect(x,y,480,640);text(x,y);
    ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(x+185,y+265,110,110);
    ctx.fillText('Sheet '+(i+1),x+375,y+605);
  });
  const grid=png();
  canvas.width=96;canvas.height=86*101-6;
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#999';
  for(let i=0;i<100;i++)ctx.fillRect(0,86*i+80,96,6);
  return {plain,grid,overLimit:png()};
}

async function verifyDownload(page,press,x,y,sensitive){
  const preview=await page.evaluate(()=>pdfToolboxDiagnostics());
  assert.ok(preview.previewReady);
  await press('#runBtn');
  const [download]=await Promise.all([page.waitForEvent('download'),press('#resultList [data-save]')]);
  const data=await downloadBytes(download);
  if(!sensitive)assert.equal(createHash('sha256').update(data).digest('hex'),preview.previewResults[0].sha256);
  const pdf=await PDFDocument.load(data);
  assert.equal(pdf.getPageCount(),4);
  // The order selected *before* detection must survive auto-detection and edits.
  for(const [i,id] of [1,0,3,2].entries()){
    const objects=pdf.getPage(i).node.Resources().lookup(PDFName.of('XObject')).entries();
    assert.equal(objects.length,1);
    const image=pdf.context.lookup(objects[0][1]);
    const width=id%2?980-x:x,height=id<2?y:1300-y;
    assert.equal(image.dict.lookup(PDFName.of('Width')).asNumber(),width);
    assert.equal(image.dict.lookup(PDFName.of('Height')).asNumber(),height);
    const rgb=inflateSync(image.contents),offset=((height>>1)*width+(width>>1))*3;
    assert.deepEqual([...rgb.subarray(offset,offset+3)],colors[id]);
    await press('[data-cut-page="'+(i+1)+'"]');
    const expected=await page.evaluate(async({encoded,i})=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      return (await PDFTools.thumbnail(bytes,i,1)).url;
    },{encoded:data.toString('base64'),i});
    await page.waitForFunction(url=>{
      const img=document.getElementById('resultPreviewImg');
      return img.complete&&img.naturalWidth&&img.src===url&&!img.classList.contains('hidden');
    },expected);
  }
}

async function test(browser,url,width,offline=false,sensitive=false){
  const touch=width<600,tag=(offline?'offline':hosted?'HTTPS':'HTTP')+' '+width+(sensitive?' sensitive':'');
  const context=await browser.newContext({viewport:{width,height:touch?844:1000},isMobile:touch,
    hasTouch:touch,offline,acceptDownloads:true,serviceWorkers:'block',locale:'zh-TW'});
  const page=await context.newPage(),issues=[];
  page.setDefaultTimeout(30000);page.setDefaultNavigationTimeout(90000);
  const loc=selector=>page.locator(selector);
  const press=selector=>touch?loc(selector).tap():loc(selector).click();
  const cut=name=>press('[data-cut="'+name+'"]');
  const lines=axis=>loc('[data-cut-line="'+axis+'"]').evaluateAll(els=>els.map(e=>Number(e.getAttribute('aria-valuenow'))));
  async function grid(nx,ny){
    assert.equal((await lines('x')).length,nx);
    assert.equal((await lines('y')).length,ny);
    assert.equal(await loc('[data-cut-page]').count(),(nx+1)*(ny+1));
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#workspace,.upload-panel,#imageCuts,#imageCutsEditor')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className));
    assert.deepEqual(overflow,[]);
  }
  async function detect(expected){
    await cut('detect');
    await page.waitForFunction(()=>{
      const state=document.getElementById('imageCutsDetection')?.dataset.state;
      return ['done','none','unchanged','error','limit'].includes(state);
    });
    const status=loc('#imageCutsDetection');
    assert.equal(await status.getAttribute('data-state'),expected,await status.textContent());
    assert.ok(await status.isVisible()&&(await status.innerText()).trim());
  }
  async function open(name,data){
    await loc('#fileInput').setInputFiles({name,mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    await page.waitForFunction(()=>document.querySelector('#fileList .file-row')&&!document.getElementById('fileInput').disabled);
    await press('#imageCutsToggle label');
    await loc('#imageCutsStage').waitFor();
    await loc('[data-cut-page]').first().waitFor();
    await grid(0,0);
  }
  let active=false;
  try{
    page.on('pageerror',e=>issues.push(e.message));
    page.on('websocket',()=>issues.push('WebSocket'));
    await context.route(/^https?:/,route=>{
      const r=route.request();
      if(!offline&&r.method()==='GET'&&r.url().startsWith(url))return route.continue();
      if(!hosted||active)issues.push(r.method());
      return route.abort();
    });
    const response=await page.goto(url);
    if(hosted)assert.ok(response.ok(),'Site returned '+response.status());
    if(sensitive)await loc('html[data-privacy-gate=open]').waitFor();
    await press('#toolGrid [data-tool=images]');active=true;
    await page.locator('#workspace').waitFor();
    const before=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
    const images=await page.evaluate(fixtures,colors);
    await open('grid.png',images.grid);
    assert.ok(await loc('[data-cut=detect]').evaluate(el=>!!el.closest('[data-bricks-mounted=BasicButton]')));
    await press('#imageCutsOrder .dropdown__selector');
    await press('.dropdown__menu:visible .dropdown__option[data-value=rtl]');
    await detect('done');await grid(1,1);
    const [x]=await lines('x'),[y]=await lines('y');
    assert.ok(Math.abs(x-490)<=3&&Math.abs(y-650)<=3,'Expected gutter centers, got '+[x,y]);
    await cut('undo');await grid(0,0);
    await detect('done');await grid(1,1);
    await press('[data-cut-line=x] i');
    const input=loc('#imageCutsPosition');
    await input.fill('495');await input.press('Tab');
    assert.deepEqual(await lines('x'),[495]);
    await detect('unchanged');await grid(1,1);
    assert.deepEqual(await lines('x'),[495]);
    await press('[data-cut-line=y] i');
    await cut('delete');await grid(1,0);
    await detect('done');await grid(1,1);
    assert.deepEqual(await lines('x'),[495]);
    assert.deepEqual(await lines('y'),[y]);
    await cut('undo');await grid(1,0);
    assert.deepEqual(await lines('x'),[495]);
    await detect('done');await grid(1,1);
    await page.waitForFunction(()=>{
      const img=document.getElementById('resultPreviewImg');
      return img.complete&&img.naturalWidth&&!img.classList.contains('hidden')&&!document.getElementById('runBtn').disabled;
    });
    await verifyDownload(page,press,495,y,sensitive);
    console.log('PASS',channel,tag,'2×2 gutters',x,y,'undo, manual position retained, missing line restored, RTL preview and embedded PDF pixels');

    await press('#clearBtn');await open('plain.png',images.plain);
    await detect('none');await grid(0,0);
    assert.ok(await loc('[data-cut=undo]').isDisabled());
    await cut('horizontal');await cut('bisect');await grid(0,1);
    await detect('none');await grid(0,1);
    await press('#clearBtn');await open('many.png',images.overLimit);
    await detect('limit');await grid(0,0);
    assert.ok(await loc('[data-cut=undo]').isDisabled());
    await press('#clearBtn');await press('#backBtn');
    assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    console.log('PASS',channel,tag,'no-gap keeps manual line, 101 pages rejected, no overflow, requests or errors');
  }catch(error){
    console.error(channel,tag,issues,await loc('#imageCutsDetection,#status').allTextContents().catch(()=>[]));
    throw error;
  }finally{await context.close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,target,channel==='chrome'?390:1440);
  else{
    const root=path.resolve(target);
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    const file=pathToFileURL(path.join(root,'index.html')).href;
    const runs=await Promise.allSettled([test(browser,url,1440),test(browser,file,390,true),test(browser,file+'?sensitive=1',320,true,true)]);
    for(const run of runs)if(run.status==='rejected')throw run.reason;
  }
}finally{server?.kill();await browser.close();}
