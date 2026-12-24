/** Cold home → search → real merge in isolated Chromium contexts.
 * node tests/startup-performance.mjs [--root <extraction>] [--url <site>] [--runs 3] [--report <file>]
 * Use --baseline only to measure a previous, eager release. Without --url test both HTTP and disconnected file:.
 * Sizes are uncompressed installed bytes. File origins lack dependable network transfer/timing entries.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,readFile,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {PDFDocument} from 'pdf-lib';
import {chromium} from 'playwright';

const {values:opts}=parseArgs({options:{
  root:{type:'string'},url:{type:'string'},runs:{type:'string',default:'1'},
  baseline:{type:'boolean'},report:{type:'string'}
}});
const runs=Number(opts.runs);
assert.ok(Number.isInteger(runs)&&runs>=1);
const app=path.resolve(opts.root||fileURLToPath(new URL('../',import.meta.url)));
const version=JSON.parse(await readFile(path.join(app,'package.json'),'utf8')).version;
const output=path.resolve(opts.report||'output/startup-performance.json');
const file=pathToFileURL(path.join(app,'index.html'));
const fixtures=['sample-three-pages.pdf','sample-two-pages.pdf'].map(f=>path.join(app,'tests/fixtures',f));
const channel=process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome';
const report={version,channel,baseline:!!opts.baseline,started:new Date().toISOString(),
  bytes:'uncompressed installed file sizes, page and service worker requests counted separately',cases:[]};
await import(new URL('js/privacy-hashes.js',file).href);
const pins=globalThis.Pdf4AgentPins;
const allowed=new Set([...pins.paths,...pins.imports,'index.html','sw.js']);
const manifest=JSON.parse(await readFile(path.join(app,'offline-manifest.json'),'utf8'));
const sizes=new Map();
async function bytes(name) {
  if(!sizes.has(name))sizes.set(name,(await stat(path.join(app,name))).size);
  return sizes.get(name);
}
async function totals(names){
  const scripts=names.filter(n=>/\.m?js$/i.test(n));
  const sum=async list=>(await Promise.all(list.map(bytes))).reduce((n,v)=>n+v,0);
  return {requests:names.length,bytes:await sum(names),jsRequests:scripts.length,jsBytes:await sum(scripts)};
}

// End the readiness timer on the first frame with a real card and an enabled search field.
// Only pre-input layout shifts contribute to the largest CLS session window.
function monitor() {
  const state=window.coldStart={cls:0};
  let since=-Infinity,last=-Infinity,score=0;
  new PerformanceObserver(list=>{
    for(const change of list.getEntries()){
      if(change.hadRecentInput)continue;
      if(change.startTime-last>=1000||change.startTime-since>=5000){score=0;since=change.startTime;}
      last=change.startTime;
      score+=change.value;
      state.cls=Math.max(state.cls,score);
    }
  }).observe({type:'layout-shift',buffered:true});
  requestAnimationFrame(function check(){
    const card=document.querySelector('[data-tool="merge"][data-bricks-mounted="FeatureCard"]');
    const search=document.querySelector('#toolSearch:enabled');
    if(card&&search&&card.offsetWidth&&search.offsetWidth&&getComputedStyle(card).visibility==='visible'&&
        getComputedStyle(search).visibility==='visible'&&document.querySelector('#startupStatus[hidden]')){
      state.readyMs=performance.now();
    }else requestAnimationFrame(check);
  });
}

const pdfCore=['vendor/pdf-lib.min.js','js/pdf-tools.js'];
const otherEngines=/^(?:vendor\/(?!pdfjs\/|pdf-lib\.min\.js$)|js\/(?:features\/|(?:pdf-(?!tools\.)|office-|scan-|uvdoc-|handwriting-|glm-)[\w-]+\.js$)|downloads\/)|\.(?:traineddata\.gz|onnx|zip)$/;
const startupOnly=/^(?:vendor\/|portable\/(?!app\.js$)|js\/pdf-tools\.js$)|\.(?:wasm|otf|ttf)$/;
const optionalGlobals=['PDFOCR','PDFOffice','PDFSecurity','PDFHTML','PDFAdvanced','PdfScanImage','JSZip','fontkit'];
async function test(browser,entry,mobile){
  const local=entry.protocol==='file:',base=new URL('.',entry);
  const viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const context=await browser.newContext({viewport,offline:local,isMobile:mobile,hasTouch:mobile,serviceWorkers:'allow'});
  const page=await context.newPage();
  const row={protocol:entry.protocol,...viewport,mobile,blockedAtStartup:[],errors:[]};
  const pageFiles=[],workerFiles=[];
  let loading=true;
  function relative(href){
    const url=new URL(href);
    if(!url.href.startsWith(base.href))return null;
    const name=decodeURIComponent(url.pathname.slice(base.pathname.length))||'index.html';
    return allowed.has(name)?name:null;
  }
  try {
    await context.route(/^https?:/,route=>{
      const req=route.request();
      if(!local&&req.method()==='GET'&&relative(req.url()))return route.continue();
      const item={host:new URL(req.url()).host,method:req.method(),type:req.resourceType()};
      if(loading&&entry.protocol==='https:'&&!req.url().startsWith(base.href))row.blockedAtStartup.push(item);
      else row.errors.push(item);
      return route.abort('internetdisconnected');
    });
    context.on('request',request=>{
      const name=relative(request.url());
      if(name)(request.serviceWorker()?workerFiles:pageFiles).push(name);
      else if(request.url().startsWith(base.href))row.errors.push('Unlisted local resource');
    });
    context.on('response',r=>{if(relative(r.url())&&r.status()>=400)row.errors.push(r.status()+' '+relative(r.url()));});
    page.on('pageerror',e=>row.errors.push(e.message));
    await page.addInitScript(monitor);
    page.setDefaultTimeout(90000);
    await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.coldStart?.readyMs>0);
    loading=false;
    assert.equal(await page.evaluate(()=>navigator.onLine),!local);
    assert.ok(await page.evaluate(hashes=>JSON.stringify(hashes)===JSON.stringify(Pdf4AgentPins.hashes),pins.hashes),
      'The tested installation must match the selected files');
    if(!local)await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:180000});
    // Observe idle startup as well as first paint. Include background cache.addAll,
    // even on browsers where page resource timing omits worker-initiated traffic.
    await page.waitForTimeout(1200);
    const {readyMs,cls}=await page.evaluate(()=>window.coldStart);
    row.readyMs=Math.round(readyMs);row.cls=Number(cls.toFixed(4));
    await page.locator('#toolSearch').fill('merge');
    const card=page.locator('[data-tool="merge"]');
    await page.waitForFunction(()=>document.querySelectorAll('#toolGrid [data-tool]').length===1);
    await card.waitFor();
    const cached=local?[]:await page.evaluate(async()=>{
      const out=[];
      for(const name of await caches.keys()){
        for(const request of await (await caches.open(name)).keys())out.push(request.url);
      }
      return out;
    });
    const appCache=cached.map(relative);
    assert.ok(appCache.every(Boolean),'Unexpected cached resource');
    const home=[...new Set([...pageFiles,...workerFiles,...appCache])];
    const before=pageFiles.length;
    row.page=await totals(pageFiles.slice());
    row.worker=await totals(workerFiles.slice());
    row.cache=await totals(appCache);
    row.unique=await totals(home);
    row.deferredLoaded=home.filter(name=>startupOnly.test(name)||otherEngines.test(name));
    assert.ok(home.includes('index.html')&&home.includes('js/entry.js')&&home.includes(opts.baseline?'css/desk.css':'css/toolbox.min.css'),'Missing request observations');
    if(!opts.baseline){
      assert.deepEqual(row.deferredLoaded,[],'Startup or search loaded an engine, model or ZIP');
      assert.deepEqual(await page.evaluate(keys=>keys.filter(k=>window[k]),['PDFLib','PDFTools',...optionalGlobals]),[]);
      const extras=local?['js/file-assets.js','js/file-engine-assets.js']:['sw.js','offline-manifest.json'];
      const shell=new Set([...manifest.shell,...extras]);
      assert.deepEqual(home.filter(name=>!shell.has(name)),[],'Unexpected background resource outside the app shell');
    }
    const press=locator=>mobile?locator.tap():locator.click();
    await press(card);
    await page.locator('#workspace').waitFor();
    assert.equal(await page.evaluate(async()=>(await pdfToolboxDiagnostics()).tool),'merge');
    if(!opts.baseline){
      for(const name of pdfCore)assert.ok(pageFiles.slice(before).includes(name),'Merge did not load '+name);
      assert.ok(await page.evaluate(()=>!!window.PDFLib&&!!window.PDFTools));
    }
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),press(page.locator('#uploadTitle'))]);
    await picker.setFiles(fixtures);
    await page.waitForFunction(()=>document.querySelectorAll('#fileList .file-row').length===2);
    await press(page.locator('#runBtn'));
    const [download]=await Promise.all([page.waitForEvent('download'),press(page.locator('[data-save="0"]'))]);
    const content=await readFile(await download.path());
    const preview=await page.evaluate(async()=> (await pdfToolboxDiagnostics()).previewResults[0].sha256);
    assert.equal(createHash('sha256').update(content).digest('hex'),preview);
    row.mergedPages=(await PDFDocument.load(content)).getPageCount();
    assert.equal(row.mergedPages,5);
    const later=pageFiles.slice(before);
    row.merge=await totals(later);
    if(!opts.baseline){
      assert.deepEqual([...new Set([...pageFiles,...workerFiles])].filter(n=>otherEngines.test(n)),[],
        'Merge fetched an unrelated engine, model or ZIP');
      assert.deepEqual(await page.evaluate(keys=>keys.filter(k=>window[k]),optionalGlobals),[]);
    }
    assert.deepEqual(row.errors,[]);
    return row;
  }finally{await context.close();}
}

let server,browser;
try{
  let entries;
  if(opts.url){
    const url=new URL(opts.url);
    assert.ok(['http:','https:'].includes(url.protocol)&&!url.search&&!url.hash&&!url.username&&!url.password);
    if(!url.pathname.endsWith('/')&&!url.pathname.endsWith('/index.html'))url.pathname+='/';
    entries=[url];
  }else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:app,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [message]=await once(server.stdout,'data');
    entries=[new URL(message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]),file];
  }
  browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser=browser.version();
  for(let i=0;i<runs;i++)for(const entry of entries)for(const mobile of [false,true]){
    const row=await test(browser,entry,mobile);
    report.cases.push(row);
    console.log('PASS',entry.protocol,row.width,row.readyMs+'ms','CLS',row.cls,'page',row.page.requests,row.page.bytes,
      'scripts',row.page.jsRequests,'cached',row.cache.requests,'total unique bytes',row.unique.bytes);
  }
  report.pass=true;
  await mkdir(path.dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(report,null,2)+'\n');
}finally{
  await browser?.close();
  server?.kill();
}
