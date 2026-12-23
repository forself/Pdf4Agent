// node tests/image-cuts-ui.mjs [chrome|msedge] [extracted directory or HTTPS URL]
// The editor is exercised exclusively through mouse, keyboard and touch actions.
// File input pixels are compared to the rendered download and the visible preview.
import {auditBricks} from './bricks-runtime.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {downloadBytes} from './translation-download.mjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
const channel=process.argv[2]||'chrome',target=process.argv[3]||repo;
const hosted=target.startsWith('https://'),root=hosted?null:path.resolve(target);
const out=path.join(repo,'output/pdf/cuts-'+channel);
await mkdir(out,{recursive:true});
const rgb=[[12,91,110],[197,85,50],[68,119,72],[109,77,141],[32,87,164],[191,134,31]];

// Four labelled quadrants, a JPEG with two stacked sheets and a 3:1 strip.
// Inset captions make sheet identity and reading order evident in screenshots.
function fixtures(colors){
  return ['image/png','image/jpeg','image/png'].map((mime,k)=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=k?400:800;canvas.height=k===2?1200:600;
    for(let i=k===1?4:0;i<(k===1?6:4);i++){
      const x=k?0:i%2*400,y=(k===2?i:k===1?i-4:i>>1)*300;
      ctx.fillStyle='rgb('+colors[i].join(',')+')';
      ctx.fillRect(x,y,400,300);
      ctx.fillStyle='white';ctx.font='600 58px sans-serif';
      ctx.fillText(String.fromCharCode(65+i),x+90,y+96);
      ctx.fillStyle='rgba(255,255,255,.65)';
      ctx.fillRect(x+32,y+218,290,6);ctx.fillRect(x+32,y+238,235,6);
      ctx.fillRect(x+32,y+258,261,6);
    }
    return canvas.toDataURL(mime,.96).split(',')[1];
  });
}

async function checkPage({encoded,index}){
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const visible=document.getElementById('resultPreviewImg');
  await visible.decode();
  const {url}=await PDFTools.thumbnail(bytes,index,1);
  if(visible.src!==url)throw Error('Preview differs from PDF page '+(index+1));
  const canvas=document.createElement('canvas');
  canvas.width=visible.naturalWidth;canvas.height=visible.naturalHeight;
  const ctx=canvas.getContext('2d');ctx.drawImage(visible,0,0);
  return Array.from(ctx.getImageData(canvas.width>>1,canvas.height>>1,1,1).data).slice(0,3);
}

async function test(browser,url,offline=false,sensitive=false){
  const width=offline?390:1440,tag=hosted?'hosted':sensitive?'sensitive':'w'+width;
  const context=await browser.newContext({viewport:{width,height:offline?844:1000},hasTouch:offline,
    isMobile:offline,offline,acceptDownloads:true,serviceWorkers:'block',locale:'zh-TW'});
  const page=await context.newPage(),cdp=offline?await context.newCDPSession(page):null;
  const issues=[];let active=false;
  page.setDefaultTimeout(35000);page.setDefaultNavigationTimeout(90000);
  const loc=selector=>page.locator(selector);
  const press=selector=>offline?loc(selector).tap():loc(selector).click();
  const cut=action=>press('[data-cut="'+action+'"]');
  const toggle=()=>press('#imageCutsToggle label');
  async function shot(name){
    if(name!=='failure')await loc('.notification-item:visible').first().waitFor({state:'hidden',timeout:8000});
    await page.screenshot({path:path.join(out,tag+'-'+name+'.png')});
  }
  const pass=label=>console.log('PASS',channel,tag,label);
  const position=()=>loc('#imageCutsPosition').inputValue().then(Number);
  const option=value=>press('.dropdown__menu:visible .dropdown__option[data-value="'+value+'"]');
  async function center(selector){
    await loc(selector).evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  }
  async function ready(){
    await page.waitForFunction(()=>{
      const img=document.getElementById('resultPreviewImg');
      return img.complete&&img.naturalWidth&&!img.classList.contains('hidden')&&!document.getElementById('runBtn').disabled||
        document.querySelector('#status.error');
    });
    assert.equal(await loc('#status.error').count(),0,await loc('#status').innerText());
    assert.ok((await page.evaluate(()=>pdfToolboxDiagnostics())).previewReady,'Stale preview');
  }
  async function upload(files,count){
    await loc('#fileInput').setInputFiles(files);
    await page.waitForFunction(n=>document.querySelectorAll('#fileList .file-row').length===n&&
      !document.getElementById('fileInput').disabled,count);
    await ready();
  }
  async function layout(){
    const overflow=await page.evaluate(()=>[document.documentElement,document.getElementById('workspace'),
      document.querySelector('.upload-panel')].filter(el=>el.scrollWidth>el.clientWidth+1)
      .map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(overflow,[],'Controls must fit the available width');
  }
  async function stage(){
    await loc('#imageCutsStage').waitFor();
    await center('#imageCutsStage');
    const box=await loc('#imageCutsStage').boundingBox();
    assert.ok(box.width>=100&&box.height>=100,'Editor has no usable image area');
    return box;
  }
  async function add(x,y){
    await stage();
    await loc('#imageCutsSurface').evaluate((el,y)=>{
      const stage=el.querySelector('#imageCutsStage');
      if(stage.clientHeight>el.clientHeight)el.scrollTop=stage.clientHeight*y-el.clientHeight/2;
    },y);
    const box=await loc('#imageCutsStage').boundingBox();
    const px=box.x+box.width*x,py=box.y+box.height*y;
    if(offline)await page.touchscreen.tap(px,py);
    else await page.mouse.click(px,py);
  }
  async function moveLineY(target){
    const box=await stage(),line=await loc('[data-cut-line="y"]').boundingBox();
    const x=line.x+.3*line.width,y=line.y+.5*line.height,end=box.y+target*box.height;
    if(cdp){
      for(let i=0;i<=10;i++){
        await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x,y:y+(end-y)*i/10}]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x,end,{steps:10});await page.mouse.up();
    }
    assert.ok(Math.abs(await position()-600*target)<=4,'Dragging should move a horizontal line to the selected row');
  }
  async function setPosition(px){
    const input=loc('#imageCutsPosition');
    await input.fill(String(px));await input.press('Tab');
    assert.equal(await position(),px);
  }
  async function regions(n){
    await page.waitForFunction(n=>document.querySelectorAll('[data-cut-page]').length===n,n);
    await layout();
  }
  async function order(value){
    await press('#imageCutsOrder .dropdown__selector');await option(value);await ready();
  }
  async function download(name,colors){
    await ready();
    const diag=await page.evaluate(()=>pdfToolboxDiagnostics());
    await press('#runBtn');
    const [file]=await Promise.all([page.waitForEvent('download'),press('#resultList [data-save]')]);
    const data=await downloadBytes(file);
    assert.ok(file.suggestedFilename().toLowerCase().endsWith('.pdf'));
    const pdf=await PDFDocument.load(data);
    assert.equal(pdf.getPageCount(),colors.length,name+' page count');
    await writeFile(path.join(out,tag+'-'+name+'.pdf'),data);
    if(!sensitive)assert.equal(diag.previewResults[0].sha256,createHash('sha256').update(data).digest('hex'));
    // Editing can focus a particular sheet. Start comparison at the first.
    for(let i=0;i<colors.length&&await loc('#previewPrevBtn').isEnabled();i++){
      await press('#previewPrevBtn');await ready();
    }
    assert.ok(await loc('#previewPrevBtn').isDisabled());
    for(const [index,id] of colors.entries()){
      if(index){await press('#previewNextBtn');await ready();}
      const actual=await page.evaluate(checkPage,{encoded:data.toString('base64'),index});
      if(id!==null)assert.ok(actual.every((v,i)=>Math.abs(v-rgb[id][i])<6),
        name+' page '+(index+1)+' expected '+rgb[id]+', got '+actual);
    }
    assert.ok(await loc('#previewNextBtn').isDisabled());
    return pdf;
  }
  try{
    if(cdp)await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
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
    const [png,jpg,long]=await page.evaluate(fixtures,rgb);
    const grid={name:'sheets.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
    const stacked={name:'stack.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpg,'base64')};
    await upload(grid,1);
    const checkbox=loc('#imageCutsEnabled');
    assert.ok(await checkbox.evaluate(e=>!!e.closest('[data-bricks-mounted=Checkbox]')));
    assert.ok(!await checkbox.isChecked());
    await download('whole',[null]);
    await toggle();await regions(1);
    assert.ok(await checkbox.isChecked());
    for(const name of ['horizontal','vertical','undo','delete','clear']){
      assert.ok(await loc('[data-cut="'+name+'"]').evaluate(e=>!!e.closest('[data-bricks-mounted=BasicButton]')),name);
    }
    await cut('horizontal');await add(.32,.36);await regions(2);
    assert.ok(Math.abs(await position()-216)<=4);
    await moveLineY(.56);await setPosition(300);
    await loc('[data-cut-line="y"]').press('ArrowDown');
    const lineControls=await auditBricks(page,'image divider');
    assert.ok(lineControls.types.Slider>=1);
    assert.equal(await position(),301);
    await loc('[data-cut-line="y"]').press('ArrowUp');
    assert.equal(await position(),300);
    await cut('left');assert.equal(await position(),299);
    await cut('right');assert.equal(await position(),300);
    const input=loc('#imageCutsPosition');
    await input.fill('0');await input.press('Enter');
    assert.equal(await position(),300);
    await loc('#imageCutsMessage').waitFor();
    await cut('bisect');await regions(3);assert.equal(await position(),150);
    // Move directly from a pending numeric edit to a different guide.
    await input.fill('120');
    await press('[data-cut-line="y"][data-index="1"]');
    assert.equal(await position(),300);
    assert.deepEqual(await loc('[data-cut-line="y"]').evaluateAll(lines=>lines.map(l=>l.getAttribute('aria-valuenow'))),['120','300']);
    await cut('undo');await regions(3);
    await cut('undo');await regions(2);
    await cut('vertical');await add(.43,.27);await regions(4);
    assert.ok(Math.abs(await position()-344)<=4);
    await setPosition(400);await ready();
    const base=await stage();
    await cut('up');await layout();
    assert.ok((await loc('#imageCutsStage').boundingBox()).width>base.width*1.9);
    await cut('down');await layout();
    await stage();await shot('grid');
    await press('[data-cut-page="4"]');
    await page.waitForFunction(()=>document.getElementById('previewNextBtn').disabled&&!document.getElementById('previewPrevBtn').disabled);
    assert.equal(await loc('#previewTitle').evaluate(e=>e===document.activeElement),true);
    await download('four',[0,1,2,3]);
    pass('default single page, placement, drag, pixel input, keyboard, bisect, zoom, 2×2 preview and PDF');

    await cut('delete');await regions(2);
    await cut('undo');await regions(4);
    await cut('clear');await regions(1);
    await cut('undo');await regions(4);
    await toggle();await download('disabled',[null]);
    await toggle();await regions(4);
    assert.ok(await loc('#imageCutsOrder [data-bricks-mounted=Dropdown]').count());
    for(const [value,expected] of [['rtl',[1,0,3,2]],['column',[0,2,1,3]],['column-rtl',[1,3,0,2]]]){
      await order(value);await download(value,expected);
    }
    pass('delete, undo, clear grid, restore cuts on re-enable, four reading orders');

    if(!sensitive){
      for(const locale of ['en','ja','zh-TW']){
        await press('#language-select');await option(locale);
        assert.equal(await loc('html').getAttribute('lang'),locale==='zh-TW'?'zh-Hant':locale);
        await regions(4);await stage();await shot(locale);
      }
      await order('ltr');
      await upload(stacked,2);
      await cut('next');await regions(1);
      assert.equal(await loc('[data-cut-page]').getAttribute('data-cut-page'),'5');
      await cut('horizontal');await add(.35,.46);await setPosition(300);await regions(2);
      await cut('previous');await regions(4);
      await download('mixed',[0,1,2,3,4,5]);
      await press('#fileList [data-index="1"][data-move="-1"]');
      await download('reordered',[4,5,0,1,2,3]);
      await press('#fileList [data-remove="0"]');await regions(4);
      await download('remaining',[0,1,2,3]);
      pass('localized controls, separate grids per PNG/JPEG, file order, remove file');
    }
    await press('#clearBtn');
    assert.equal(await loc('#fileList .file-row').count(),0);
    assert.ok(await loc('#imageCutsStage').isHidden());
    await upload(grid,1);
    assert.ok(!await checkbox.isChecked(),'Clear should disable the editor');
    await download('clean',[null]);
    if(!sensitive){
      await press('#clearBtn');
      await upload({name:'strip.png',mimeType:'image/png',buffer:Buffer.from(long,'base64')},1);
      await toggle();await regions(1);await cut('horizontal');
      for(const n of [1,3,2]){
        await add(.38,n/4);await setPosition(n*300);
      }
      await regions(4);await shot('strip');
      await download('strip',[0,1,2,3]);
      pass('three horizontal lines placed out of order on a scrollable tall PNG');
    }
    await press('#clearBtn');await press('#backBtn');
    assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    pass('clean reset and no document requests or errors');
  }catch(error){
    await shot('failure').catch(()=>{});
    console.error(channel,tag,issues,await loc('#status,#previewStatus').allTextContents().catch(()=>[]));
    throw error;
  }finally{await context.close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,target);
  else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    const entry=pathToFileURL(path.join(root,'index.html')).href;
    const runs=await Promise.allSettled([test(browser,url),test(browser,entry,true),test(browser,entry+'?sensitive=1',true,true)]);
    for(const run of runs)if(run.status==='rejected')throw run.reason;
  }
}finally{server?.kill();await browser.close();}
