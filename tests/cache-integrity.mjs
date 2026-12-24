/** Run in isolated browser contexts against a loopback copy, never on a live site.
 * node tests/cache-integrity.mjs [--root extracted-directory] [--channel chrome|msedge]
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {buffer} from 'node:stream/consumers';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {PDFDocument} from 'pdf-lib';
import {chromium} from 'playwright';

const {values}=parseArgs({options:{root:{type:'string'},channel:{type:'string'}}});
const root=path.resolve(values.root||fileURLToPath(new URL('../',import.meta.url)));
const read=name=>readFile(path.join(root,name));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=JSON.parse(await read('offline-manifest.json'));
const entry=await read('index.html');
const worker=await read('sw.js');
assert.equal(hash(entry),manifest.hashes['index.html']);

const encoded=entry.toString('base64');
// An inert script tests the same DOM warning as an injected inline script.
// There is no executable payload, no external address, and no remote server.
const marker='<script type="application/json" id="added-marker">{"source":"test"}</script>';
const modified=Buffer.from(entry.toString().replace('</head>',marker+'</head>'));
assert.notEqual(hash(modified),hash(entry));
const wrongManifest=structuredClone(manifest);
wrongManifest.hashes['index.html']=hash(modified);

const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.mjs':'text/javascript','.json':'application/json','.wasm':'application/wasm'};
const allowed=new Set([...manifest.files,'offline-manifest.json']);
const prefix='/Pdf4Agent/';
const secondaryPages=['api/host.html','knowledge/models/bridge.html'];
const policy={
  'content-security-policy':"base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
  'x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer',
  'permissions-policy':'camera=(), microphone=()'
};
async function serve(initial) {
  let fault=initial;
  const events=[],errors=[];
  const server=createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://127.0.0.1');
      const name=url.pathname.slice(prefix.length)||'index.html';
      if(req.method!=='GET'||!url.pathname.startsWith(prefix)||!allowed.has(name)){
        errors.push('Out-of-scope request, '+req.method);
        res.writeHead(404);res.end();return;
      }
      // The browser loads the directory. Only the worker requests index.html
      // explicitly, so an HTTP error there must not block the initial visit.
      const explicit=url.pathname===prefix+'index.html';
      events.push({name,fault,explicit});
      if(explicit&&fault==='redirect'){
        res.writeHead(302,{'Location':prefix,'Cache-Control':'no-store'});
        res.end();return;
      }
      let bytes;
      if(name==='index.html')bytes=modified;
      else if(name==='sw.js'&&fault==='copy'){
        // Alter the embedded copy but leave the expected digest intact.
        bytes=worker.toString().replace(encoded,modified.toString('base64'));
      }else if(name==='offline-manifest.json'&&fault==='manifest'){
        // A manifest that agrees with the injected HTML must not redefine
        // the worker’s independent identity for the entry page.
        bytes=JSON.stringify(wrongManifest);
      }else if(secondaryPages.includes(name)){
        bytes=Buffer.concat([await read(name),Buffer.from('\n<!-- modified -->')]);
      }else if(name==='js/offline-html.json'&&fault==='archive'){
        bytes=Buffer.concat([await read(name),Buffer.from(' ')]);
      }else if(name==='css/toolbox.min.css'&&fault==='stylesheet'){
        bytes=Buffer.concat([await read(name),Buffer.from('\n/* changed */')]);
      }else bytes=await read(name);
      const headers=name==='index.html'?{...policy,'Content-Length':bytes.length}:{};
      res.writeHead(explicit&&fault==='404'?404:200,{...headers,
        'Content-Type':mime[path.extname(name)]||'application/octet-stream','Cache-Control':'no-store'});
      res.end(bytes);
    } catch(error) {
      errors.push(error.message);
      res.writeHead(500);res.end();
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+prefix;
  return {base,events,errors,change(next){fault=next;},stop(){if(server.listening)server.close();}};
}

async function inspectCache(page,base) {
  const entries=await page.evaluate(async base=>{
    const list=[];
    for(const cacheName of await caches.keys()){
      const cache=await caches.open(cacheName);
      for(const request of await cache.keys()){
        if(!request.url.startsWith(base))throw Error('Unexpected cached origin');
        const file=request.url.slice(base.length);
        const response=await cache.match(request);
        const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
        const sha=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
        list.push({file,sha,method:request.method});
      }
    }
    return list;
  },base);
  for(const item of entries){
    assert.equal(item.method,'GET');
    assert.ok(allowed.has(item.file),'Only application assets belong in offline storage');
    if(item.file!=='offline-manifest.json'){
      assert.equal(item.sha,manifest.hashes[item.file],item.file+' differs from the original release');
    }
  }
  return entries.map(item=>item.file).sort();
}

async function warning(page) {
  await page.locator('#privacyBar[data-level="warn"]').waitFor();
  assert.equal(await page.locator('#added-marker').count(),1);
  const report=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
  assert.ok(report.supported&&report.scripts>0&&report.events.some(x=>x.kind==='inline'));
  assert.equal(report.connections,0);
}

async function installed(page,base){
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  await page.locator('#cacheBtn[data-bricks-mounted="BasicButton"]').waitFor();
  await warning(page);
  assert.deepEqual(await inspectCache(page,base),[...manifest.shell,'offline-manifest.json'].sort());
}

async function rejected(page){
  await page.locator('#offlineCacheProgress[data-state="failed"]').waitFor({state:'attached'});
  await warning(page);
  assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),false);
  assert.equal(await page.evaluate(async()=>!!(await caches.match('index.html'))),false);
}

async function split(page,mobile) {
  const press=element=>mobile?element.tap():element.click();
  await press(page.locator('[data-tool="split"]'));
  await page.locator('#workspace').waitFor();
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),press(page.locator('#uploadTitle'))]);
  await picker.setFiles(path.join(root,'tests','fixtures','sample-three-pages.pdf'));
  await page.waitForFunction(()=>document.querySelectorAll('#fileList .file-row').length===1);
  await press(page.locator('#runBtn'));
  await page.locator('[data-save="2"]').waitFor();
  assert.equal(await page.locator('[data-save]').count(),3);
  const [download]=await Promise.all([page.waitForEvent('download'),press(page.locator('[data-save="1"]'))]);
  const output=await buffer(await download.createReadStream());
  const preview=await page.evaluate(async()=> (await pdfToolboxDiagnostics()).previewResults[1]);
  assert.equal(hash(output),preview.sha256);
  assert.equal((await PDFDocument.load(output)).getPageCount(),1);
}

async function secondary(page,site) {
  const readPage=name=>page.evaluate(async file=>(await fetch(file)).text(),name);
  // Neither a changed host page nor a changed model connector should enter
  // the cache from the network or from a damaged archive. Read only the HTML.
  assert.ok(!site.events.some(item=>item.name==='js/offline-html.json'));
  site.change('archive');
  for (const name of secondaryPages) {
    await assert.rejects(readPage(name),/Failed to fetch/);
    assert.ok(site.events.some(item=>item.name===name&&item.fault==='archive'));
    assert.equal(await page.evaluate(async file=>!!(await caches.match(file)),name),false);
  }
  assert.ok(site.events.some(item=>item.name==='js/offline-html.json'&&item.fault==='archive'));
  site.change(null);
  for (const name of secondaryPages) assert.equal(hash(await readPage(name)),manifest.hashes[name]);
}

async function changedCache(page){
  // Only change our isolated test origin, never an existing user cache.
  await page.evaluate(async html=>{
    const names=await caches.keys();
    if(names.length!==1||!navigator.serviceWorker.controller)throw Error('Missing active cache');
    const cache=await caches.open(names[0]);
    const original=await cache.match('index.html');
    await cache.put('index.html',new Response(html,{headers:original.headers}));
    if((await (await cache.match('index.html')).text())!==html)throw Error('Fixture not installed');
  },modified.toString());
  await assert.rejects(page.evaluate(()=>fetch('index.html').then(r=>r.text())),/Failed to fetch/);
  await assert.rejects(page.reload({waitUntil:'commit'}),/net::ERR_FAILED/);
}

async function run(browser,mobile,fault=null) {
  const site=await serve(fault);
  const viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,serviceWorkers:'allow'});
  try {
    await context.route(/^https?:/,route=>{
      const req=route.request();
      if(req.method()==='GET'&&req.url().startsWith(site.base))return route.continue();
      site.errors.push('Blocked out-of-scope request');
      return route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',error=>site.errors.push(error.message));
    const response=await page.goto(site.base);
    assert.equal(hash(await response.body()),hash(modified),'Test requires the modified online page');
    if(fault){
      await rejected(page);
      const target={copy:'sw.js',manifest:'offline-manifest.json',stylesheet:'css/toolbox.min.css'}[fault];
      assert.ok(site.events.some(item=>item.fault===fault&&(target?item.name===target:item.explicit)),
        'Fault was never exercised');
      site.change(null);
      await page.reload();
      await installed(page,site.base);
    }else {
      await installed(page,site.base);
      // Prime only the resources for this workflow. The initial document
      // remains flagged before the reload. No private files are used.
      await split(page,mobile);
      await warning(page);
      await secondary(page,site);
      const selected=await inspectCache(page,site.base);
      for(const file of ['vendor/pdf-lib.min.js','js/pdf-tools.js','vendor/pdfjs/pdf.mjs','vendor/pdfjs/pdf.worker.mjs']){
        assert.ok(selected.includes(file),'Split dependency was not cached: '+file);
      }
      site.stop();
      await context.setOffline(true);
      const offline=await page.reload();
      assert.ok(offline.fromServiceWorker());
      assert.equal(hash(await offline.body()),hash(entry),'Offline content must be byte-for-byte original');
      assert.match(offline.headers()['content-type'],/^text\/html\b/i);
      for(const [header,value] of Object.entries(policy)){
        assert.equal(offline.headers()[header],value,'Missing protection on restored entry: '+header);
      }
      const length=offline.headers()['content-length'];
      if(length!==undefined)assert.equal(Number(length),entry.length,'Stale Content-Length');
      await page.locator('#privacyBar[data-level="normal"]').waitFor();
      assert.equal(await page.locator('#added-marker').count(),0);
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
      await split(page,mobile);
      assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),
        {scripts:0,connections:0,supported:true,events:[]});
      assert.deepEqual(await inspectCache(page,site.base),selected);
      await changedCache(page);
    }
    assert.deepEqual(site.errors,[]);
    console.log('PASS',viewport.width,'px',fault?'rejected changed '+fault+' and retried':
      'live warning, pinned bytes, offline reload, split/download, restored API and model pages, rejected archive and changed cache');
  }finally{
    await context.close();
    site.stop();
  }
}

assert.ok(worker.includes(encoded),'The release worker must embed the exact entry page');
for(const channel of values.channel?[values.channel]:['chrome','msedge']){
  const browser=await chromium.launch({channel});
  try {
    console.log(channel,browser.version());
    await run(browser,false);
    await run(browser,true);
    for(const fault of ['copy','manifest','stylesheet','404','redirect'])await run(browser,false,fault);
  }finally{await browser.close();}
}
