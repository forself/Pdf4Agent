// Run in isolated origins. All HTTP(S) traffic is served from these fixtures.
import assert from 'node:assert/strict';
import {readFile, mkdtemp, writeFile, mkdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const monitor = await readFile(new URL('../js/privacy-monitor.js', import.meta.url), 'utf8');
const boot = ['js/pins.js','js/privacy-monitor.js','js/entry.js'];
const paths = [...boot,'js/ocr-runtime.js','js/ocr-preview.js','js/app.js','js/office-lite.js','portable/app.js','known.json','sw.js','downloads/Pdf4Agent.zip'];
const pins = {boot,paths,imports:['js/app.js?v=42'],hashes:Object.fromEntries(paths.map(path => [path,'test']))};
const fixture = {
  'js/pins.js':'globalThis.Pdf4AgentPins = ' + JSON.stringify(pins),
  'js/privacy-monitor.js':monitor,
  'js/entry.js':'window.ready = true',
  'js/ocr-runtime.js':'', 'js/ocr-preview.js':'',
  'js/app.js':'', 'js/office-lite.js':'', 'portable/app.js':'',
  'removed.js':'document.currentScript.remove()',
  'known.json':'{}',
};
const pageHTML = prefix => '<!doctype html><head><link rel="icon" href="data:,">' + prefix +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' blob:">' +
  boot.map(path => '<script src="'+path+'"></script>').join('') + '</head><body></body>';
const browser = await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome'});
const tmp = await mkdtemp(join(tmpdir(), 'pdf4agent-monitor-'));
const url = 'http://127.0.0.1:35431/static/';
const read = page => page.evaluate(() => Pdf4AgentMonitor.snapshot());
const has = (page,kind) => page.waitForFunction(k => Pdf4AgentMonitor.snapshot().events.some(e=>e.kind===k),kind,{timeout:3000});
try {
  const online = await browser.newContext({serviceWorkers:'block'});
  await online.route('**/*',route => {
    const request = route.request().url();
    if (!request.startsWith(url)) return route.abort();
    const path = request.slice(url.length);
    if (path === '' || path === 'early') return route.fulfill({contentType:'text/html',
      body:pageHTML(path ? '<script src="removed.js"></script>' : '')});
    return route.fulfill({contentType:'text/javascript',body:fixture[path] ?? ''});
  });
  // Pinning a file is necessary but insufficient for use as a script tag.
  // Verify only the real on-demand OCR runtime is allowed in either mode.
  const insertTag=(tab,src)=>tab.evaluate(src=>new Promise((done,fail)=>{
    const script=document.createElement('script');
    script.onload=()=>done();
    script.onerror=()=>fail(new Error('script fixture failed'));
    script.src=src;
    document.head.append(script);
  }),src);
  const page = await online.newPage();
  await page.goto(url + 'early');
  assert.equal(await page.locator('script[src="removed.js"]').count(), 0);
  await has(page,'source'); // caught via Resource Timing after removal
  await page.goto(url);
  await page.evaluate(async () => {
    for (const file of ['known.json','downloads/Pdf4Agent.zip?release='+'0'.repeat(64)]) await fetch(file);
    await import('./js/app.js');
    await import('./js/app.js?v=42');
  });
  await insertTag(page,'js/ocr-runtime.js');
  await page.waitForTimeout(120);
  assert.deepEqual(await read(page),{scripts:0,connections:0,events:[],supported:true});
  await page.evaluate(()=>import('./js/app.js?v=43').then(()=>{}));
  await has(page,'source');
  await page.goto(url);
  await page.evaluate(async () => {
    globalThis.observed = 0;
    window.addEventListener('pdf4agent-privacy',()=>observed++);
    const script = document.createElement('script');
    script.src = 'unexpected-private.js';
    document.body.append(script);
    script.remove();
    const nested = document.createElement('div');
    nested.innerHTML = '<script>/* private value */</script>';
    document.body.append(nested);
    nested.remove();
    const existing = document.querySelector('script[src="js/entry.js"]');
    document.body.append(existing.cloneNode(true));
    existing.src = 'js/app.js';
  });
  for (const kind of ['source','inline','duplicate','changed']) await has(page,kind);
  const before = (await read(page)).connections;
  await page.evaluate(async () => {
    const hidden = 'private-value';
    await fetch('known.json?q='+hidden);
    await fetch(new Request('known.json',{method:'POST',body:hidden}));
    await fetch('/elsewhere').catch(()=>{});
    const xhr = new XMLHttpRequest();
    xhr.open('POST','known.json');
    xhr.send(hidden);
    navigator.sendBeacon('known.json',hidden);
    await fetch('https://example.invalid/'+hidden).catch(()=>{});
    new Image().src = 'unknown-private.png';
  });
  for (const kind of ['fetch','xhr','beacon','policy','resource']) await has(page,kind);
  const snapshot = await read(page);
  assert.ok(snapshot.connections > before);
  assert.ok(await page.evaluate(()=>observed>0));
  assert.ok(!JSON.stringify(snapshot).includes('private'));
  for (const event of snapshot.events) {
    assert.deepEqual(Object.keys(event).sort(),['kind','time','type']);
    assert.ok(Number.isFinite(event.time));
  }

  await mkdir(join(tmp,'js'));
  await mkdir(join(tmp,'portable'));
  for (const [path,body] of Object.entries(fixture)) await writeFile(join(tmp,path),body);
  await writeFile(join(tmp,'index.html'),pageHTML(''));
  const offline = await browser.newContext({offline:true,serviceWorkers:'block'});
  const file = await offline.newPage();
  await file.goto(pathToFileURL(join(tmp,'index.html')).href);
  await file.evaluate(async () => {
    const script = document.createElement('script');
    const done = new Promise(resolve=>script.onload=resolve);
    script.src = 'portable/app.js';
    document.head.append(script);
    await done;
    script.remove();
  });
  await insertTag(file,'js/ocr-runtime.js');
  assert.deepEqual(await read(file),{scripts:0,connections:0,events:[],supported:true});
  await insertTag(file,'js/ocr-preview.js');
  await has(file,'source');
  await file.evaluate(() => {
    const script = document.createElement('script');
    script.src = URL.createObjectURL(new Blob(['/* local test */'],{type:'text/javascript'}));
    document.body.append(script);
    script.remove();
  });
  await has(file,'blob');
  console.log('PASS privacy monitor: early removal, DOM mutations, blob, methods, timing, CSP, redaction, approved OCR runtime only, HTTP and file.');
} finally {
  await browser.close();
  await rm(tmp,{recursive:true,force:true});
}
