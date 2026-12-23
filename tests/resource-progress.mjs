/** Browser regression for resource progress in the normal toolbox UI.
 * node tests/resource-progress.mjs [--root extracted-directory] [--pack model.zip] [--record]
 * node tests/resource-progress.mjs --url https://example.com/Pdf4Agent/
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
function option(key, fallback) {
  const i = args.indexOf(key);
  if (i < 0) return fallback;
  assert.ok(args[i + 1] && !args[i + 1].startsWith('--'), 'Missing value after ' + key);
  return args[i + 1];
}
const root = path.resolve(option('--root', repo));
const pack = path.resolve(option('--pack', path.join(repo, 'dist/Pdf4Agent-handwriting.zip')));
const packSize = (await stat(pack)).size;
const url = option('--url');
const record = args.includes('--record');
assert.ok(!record || !url, 'Record both local protocols for a release');
const fixture = name => path.join(repo, 'tests', 'fixtures', name);
const output = path.join(repo, 'output', 'playwright', 'resource-progress');
await mkdir(output, {recursive:true});

// Observe only rendered UI, including fast file reads which might finish between polls.
function observeUI() {
  window.progressTest = {rows:[], startup:[], cache:[], cancelledAt:null, cancelAt:null};
  const events = window.progressTest;
  const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  new MutationObserver(() => {
    const startup = document.getElementById('startupStatus');
    if (visible(startup)) {
      const progress = document.getElementById('startupProgress');
      if (progress?.hasAttribute('value')) {
        const entry = {loaded:progress.value, total:progress.max, message:startup.innerText.trim()};
        if (JSON.stringify(events.startup.at(-1)) !== JSON.stringify(entry)) events.startup.push(entry);
      }
    }
    const cache = document.getElementById('offlineCacheProgress');
    if (visible(cache)) {
      const status = document.getElementById('environment');
      const message = [status?.textContent, cache.textContent].filter(Boolean).join(' ').trim();
      const now = cache.getAttribute('aria-valuenow') ?? cache.querySelector('[aria-valuenow]')?.getAttribute('aria-valuenow');
      const entry = {message, now:now == null ? null : Number(now), loaded:Number(cache.dataset.loaded), total:Number(cache.dataset.total)};
      if (JSON.stringify(events.cache.at(-1)) !== JSON.stringify(entry)) events.cache.push(entry);
    }
    const panel = document.getElementById('resourceProgress');
    const bar = document.getElementById('resourceProgressBar');
    if (!visible(panel) || !bar) return;
    const rect = panel.getBoundingClientRect();
    const preview = document.getElementById('previewPanel').getBoundingClientRect();
    const entry = {
      phase:panel.dataset.phase || '', unit:panel.dataset.unit || '',
      label:document.getElementById('resourceProgressLabel')?.textContent.trim() || '',
      value:document.getElementById('resourceProgressValue')?.textContent.trim() || '',
      role:bar.getAttribute('role'),
      now:bar.hasAttribute('aria-valuenow') ? Number(bar.getAttribute('aria-valuenow')) : null,
      min:Number(bar.getAttribute('aria-valuemin') ?? 0), max:Number(bar.getAttribute('aria-valuemax') ?? 100),
      fits:rect.left >= -1 && rect.right <= innerWidth + 1,
      inPreview:preview.top <= rect.top && rect.bottom <= preview.bottom,
      onScreen:rect.top >= -1 && rect.bottom <= innerHeight + 1
    };
    const previous = events.rows.at(-1);
    if (JSON.stringify(previous) !== JSON.stringify(entry)) events.rows.push(entry);
    if (events.cancelAt === entry.phase) {
      events.cancelAt = null;
      events.cancelledAt = entry.phase;
      document.getElementById('resourceCancelBtn').click();
    }
  }).observe(document, {attributes:true, childList:true, subtree:true, characterData:true});
}
async function select(page, selector, value) {
  await page.locator(selector).click();
  await page.locator('.dropdown__menu:visible [data-value="' + value + '"]').click();
}
async function resetTrace(page, cancelAt=null) {
  await page.evaluate(cancelAt => Object.assign(window.progressTest, {rows:[], cancelledAt:null, cancelAt}), cancelAt);
}
async function trace(page) {
  return page.evaluate(() => window.progressTest.rows);
}
function summarize(rows) {
  const phases = [];
  for (const row of rows) {
    const prev = phases.at(-1);
    if (prev?.phase === row.phase) continue;
    phases.push({phase:row.phase, label:row.label, kind:row.now === null ? 'indeterminate' : 'measured'});
  }
  return phases;
}
function inspectRows(rows) {
  assert.ok(rows.length, 'Expected a visible resource loading panel');
  for (const row of rows) {
    assert.ok(row.phase && row.label, 'Loading must identify the resource or phase');
    assert.equal(row.role, 'progressbar');
    assert.ok(row.fits && row.inPreview, 'Resource panel is clipped or outside the preview: ' + row.phase);
    assert.doesNotMatch(row.label, /(?:advanced|work|office)\.\w+/);
    if (row.now === null) assert.doesNotMatch(row.value, /\d\s*%/, 'Unknown work must not show a percentage');
    else assert.ok(Number.isFinite(row.now) && row.max > row.min && row.now >= row.min && row.now <= row.max);
  }
}
async function expectIdle(page) {
  await page.locator('#resourceProgress').waitFor({state:'hidden'});
  await page.locator('#cancelBtn').waitFor({state:'hidden'});
}
async function waitOutput(page) {
  await page.waitForFunction(() => document.querySelector('[data-save="0"]') || document.querySelector('#status.error'), null, {timeout:180000});
  assert.equal(await page.locator('#status.error').count(), 0, await page.locator('#status').innerText());
  await expectIdle(page);
}
const languagePatterns = {
  'zh-TW':/讀取|載入|手寫|解壓|辨識/,
  en:/read|load|pack|model|unpack/i,
  ja:/読み込|読込|読み取|パック|モデル|展開/
};

async function exercise(browser, entry, locale, mobile) {
  const {origin, protocol} = new URL(entry);
  const disk = protocol === 'file:';
  const viewport = mobile ? {width:390, height:844} : {width:1280, height:900};
  const context = await browser.newContext({offline:disk, serviceWorkers:'block', viewport, isMobile:mobile, hasTouch:mobile});
  try {
    const external = [], errors = [];
    await context.route(/^https?:/, route => {
      if (!disk && new URL(route.request().url()).origin === origin) return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    await context.addInitScript(observeUI);
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(entry, {waitUntil:'domcontentloaded'});
    await page.locator('[data-tool="ocr"][data-bricks-mounted]').waitFor();
    await page.locator('#startupStatus').waitFor({state:'hidden'});
    const startup = await page.evaluate(() => window.progressTest.startup);
    assert.ok(startup.some(row => row.loaded < row.total && /\.js\b/.test(row.message)), 'Name the pending boot script');
    if (locale !== 'zh-TW') await select(page, '#language-select', locale);
    await page.locator('[data-tool="ocr"]').click();
    await page.locator('#workspace').waitFor();
    await page.locator('#fileInput').setInputFiles(fixture('advanced-scan.pdf'));
    await select(page, '#select-language', 'eng');
    await resetTrace(page);
    await page.locator('#ocrStartBtn').click();
    await waitOutput(page);
    assert.match(await page.locator('#resultPreviewText').innerText(), /OFFLINE OCR TEST/i);
    const printRows = await trace(page);
    inspectRows(printRows);
    assert.ok(printRows.some(x => x.phase === 'languageModel' && languagePatterns[locale].test(x.label)), 'Missing localized print model prompt');
    assert.ok(printRows.some(x => x.now === null), 'Print initialization should expose an indeterminate stage');

    await select(page, '#select-ocrMode', 'handwriting');
    const packInput = page.locator('#handwritingPack');
    await packInput.setInputFiles({name:'wrong.zip', mimeType:'application/zip', buffer:Buffer.from('not the model pack')});
    await resetTrace(page);
    if (disk) {
      await page.locator('#ocrStartBtn').click();
    } else {
      // Hold a real same-origin request to reproduce a slow connection. The
      // unknown-duration stage should retranslate without restarting the job.
      let unblock;
      const hold = new Promise(resolve => { unblock = resolve; });
      const script = '**/js/pdf-handwriting.js';
      await page.route(script, route => hold.then(() => route.continue()));
      try {
        await page.locator('#ocrStartBtn').click();
        await page.locator('#resourceProgress[data-phase="handwritingScripts"]').waitFor();
        const label = page.locator('#resourceProgressLabel');
        const initial = await label.textContent();
        assert.match(initial, languagePatterns[locale]);
        await page.locator('#resourceProgress').screenshot({path:path.join(output,'waiting-' + locale + '.png')});
        await select(page, '#language-select', 'ja');
        assert.match(await label.textContent(), languagePatterns.ja);
        assert.notEqual(await label.textContent(), initial);
        assert.equal(await page.locator('#resourceProgressBar').getAttribute('aria-valuenow'), null);
        await select(page, '#language-select', locale);
        assert.equal(await label.textContent(), initial);
      } finally { unblock(); }
    }
    await page.locator('#status.error').waitFor();
    await expectIdle(page);
    const rejected = await trace(page);
    assert.ok(rejected.some(x => x.phase === 'packRead' && /18 B\b/.test(x.value)), 'Read small files in bytes');
    assert.ok(rejected.some(x => x.phase === 'packVerify'));
    assert.ok(!rejected.some(x => ['packUnpack','detector','recognizer'].includes(x.phase)), 'Invalid pack reached model initialization');
    assert.equal(await page.locator('[data-save]').count(), 0);

    await packInput.setInputFiles(pack);
    await resetTrace(page, 'packRead');
    await page.locator('#ocrStartBtn').click();
    await expectIdle(page);
    assert.equal(await page.evaluate(() => window.progressTest.cancelledAt), 'packRead', 'Cancel during a genuine ZIP read');
    assert.equal(await page.locator('[data-save]').count(), 0);

    await resetTrace(page);
    await page.locator('#ocrStartBtn').click();
    await waitOutput(page);
    const handRows = await trace(page);
    inspectRows(handRows);
    const required = ['packRead', 'packVerify', 'packUnpack', 'runtime', 'detector', 'recognizer'];
    let lastIndex = -1;
    for (const phase of required) {
      const index = handRows.findIndex(x => x.phase === phase);
      assert.ok(index > lastIndex, 'Missing or misordered handwriting stage: ' + phase + ' ' + JSON.stringify(summarize(handRows)));
      lastIndex = index;
    }
    const reads = handRows.filter(x => x.phase === 'packRead');
    assert.ok(reads.some(x => x.unit === 'bytes' && x.now !== null), 'ZIP file size is known');
    const sizeLabel = (packSize / 1048576).toLocaleString(locale, {maximumFractionDigits:1}) + ' MiB';
    assert.ok(reads.some(x => x.value.includes(sizeLabel)), 'Displayed total should match the selected ZIP');
    assert.ok(reads.some(x => languagePatterns[locale].test(x.label)), 'Expected localized ZIP read label');
    const verify = handRows.filter(x => x.phase === 'packVerify');
    assert.ok(verify.every(x => x.now === null && x.label.includes('SHA-256')), 'Hash checking must not present a byte percentage');
    const unpack = handRows.filter(x => x.phase === 'packUnpack');
    assert.ok(unpack.some(x => x.now > x.min && x.now < x.max && x.unit === 'items'), 'ZIP extraction must report completed entries');
    assert.ok(handRows.some(x => x.onScreen), 'Loading should be visible at the OCR action');
    assert.match(await page.locator('#resultPreviewText').innerText(), /HELLO WORLD/i);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-save="0"]').click()]);
    assert.match(download.suggestedFilename(), /\.pdf$/i);
    await page.locator('#clearBtn').click();
    await expectIdle(page);
    assert.equal(await page.locator('[data-save]').count(), 0);
    const result = {protocol, offline:disk, locale, viewport, startupResourceCount:startup.at(-1).total, packBytes:packSize, print:summarize(printRows),
      handwriting:summarize(handRows), cancelledDuringRead:true, rejectedBeforeUnpack:true, downloadable:true, switchedLanguageWhileLoading:!disk};
    // A new page resets the Office engine loader in the same browser context.
    await page.goto(entry, {waitUntil:'domcontentloaded'});
    await page.locator('[data-tool="docx-pdf"][data-bricks-mounted]').click();
    await page.locator('#workspace').waitFor();
    await page.locator('#fileInput').setInputFiles(fixture('office-sample.docx'));
    await select(page, '#select-officeMode', 'light');
    await resetTrace(page);
    await page.locator('#runBtn').click();
    await waitOutput(page);
    const officeRows = await trace(page);
    inspectRows(officeRows);
    assert.ok(officeRows.some(x => x.phase === 'office-engine'), 'Missing Office lazy engine loading progress');
    result.office = summarize(officeRows);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return {...result, externalRequests:external, pageErrors:errors, pass:true};
  } finally { await context.close(); }
}

async function splitDocument(page) {
  await page.locator('[data-tool="split"]').click();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles(fixture('sample-three-pages.pdf'));
  await page.locator('#runBtn').click();
  await waitOutput(page);
  assert.equal(await page.locator('[data-save]').count(),3);
  await page.locator('#backBtn').click();
}

async function verifyEarlyLaunch(browser,url) {
  const context=await browser.newContext({serviceWorkers:'allow'});
  let release;
  const delay=new Promise(resolve=>{release=resolve;});
  try {
    const page=await context.newPage();
    await page.route('**/offline-manifest.json',async route=>{
      await delay;
      await route.continue();
    },{times:1});
    await page.goto(url,{waitUntil:'domcontentloaded'});
    // The first operation must finish even while installation is blocked.
    await splitDocument(page);
    assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),false);
    release();
    await page.locator('#cacheBtn[data-bricks-mounted]').waitFor();
    await page.waitForFunction(async()=>{
      const resources=['vendor/pdf-lib.min.js','js/pdf-tools.js','vendor/pdfjs/pdf.mjs','vendor/pdfjs/pdf.worker.mjs'];
      return (await Promise.all(resources.map(file=>caches.match(file)))).every(Boolean);
    });
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await splitDocument(page);
    console.log('PASS first split before worker installation and offline replay');
    return {beforeController:true,offlineReplay:true,pass:true};
  } finally {
    release();
    await context.close();
  }
}

async function verifyLazyLoading(browser,url,mobile) {
  const viewport=mobile?{width:390,height:844}:{width:1280,height:840};
  const context=await browser.newContext({serviceWorkers:'block',viewport,isMobile:mobile,hasTouch:mobile});
  const gates=new Map();
  try {
    const page=await context.newPage();
    const errors=[],requests={};
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/\/(?:js\/pdf-(?:tools|ocr|office)|vendor\/(?:pdf-lib|jszip)\.min)\.js$/,async route=>{
      const file=new URL(route.request().url()).pathname.split('/').at(-1);
      requests[file]=(requests[file]||0)+1;
      if(file==='pdf-tools.js' && requests[file]===1) return route.fulfill({status:404,body:'Unavailable'});
      if(['pdf-ocr.js','pdf-office.js'].includes(file)&&requests[file]===1) {
        await new Promise(resolve=>gates.set(file,resolve));
      }
      await route.continue();
    });
    const choose=id=>page.locator('[data-tool="'+id+'"][data-bricks-mounted]').click();
    const opened=async id=>{
      await page.locator('#workspace').waitFor();
      assert.equal(await page.evaluate(async()=>(await window.pdfToolboxDiagnostics()).tool),id);
    };
    const loading=page.locator('#toolLoading');
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.locator('[data-tool="split"][data-bricks-mounted]').waitFor();
    assert.deepEqual(requests,{});
    await choose('split');
    await page.locator('#toolLoading[data-state="failed"]').waitFor();
    assert.ok((await loading.innerText()).trim());
    assert.ok(await page.locator('#homeView').isVisible());
    await splitDocument(page);
    assert.equal(requests['pdf-tools.js'],2);
    assert.equal(requests['pdf-lib.min.js'],1);

    // Click twice before a slow engine finishes, then cancel via search.
    await choose('ocr');
    await loading.waitFor();
    assert.equal(await loading.getAttribute('data-state'),'loading');
    await choose('ocr');
    await page.locator('#toolSearch').fill('split');
    await loading.waitFor({state:'hidden'});
    gates.get('pdf-ocr.js')();
    await page.waitForFunction(()=>!!window.PDFOCR);
    await page.locator('#resetFilter').click();
    assert.ok(await page.locator('#homeView').isVisible());
    await choose('ocr');
    await opened('ocr');
    await page.locator('#backBtn').click();

    // A completed request for an abandoned tool cannot replace the new one.
    await choose('docx-pdf');
    await loading.waitFor();
    await choose('split');
    await opened('split');
    gates.get('pdf-office.js')();
    await page.waitForFunction(()=>!!window.PDFOffice);
    await opened('split');
    await page.locator('#backBtn').click();
    await choose('docx-pdf');
    await opened('docx-pdf');
    assert.deepEqual(requests,{'pdf-lib.min.js':1,'pdf-tools.js':2,'pdf-ocr.js':1,'pdf-office.js':1,'jszip.min.js':1});
    assert.deepEqual(errors,[]);
    console.log('PASS lazy engines',viewport.width,'px, 404 retry, cancellation, tool change, reuse');
    return {viewport,retry:true,cancelled:true,switched:true,requests,pass:true};
  } finally {
    for(const resume of gates.values()) resume();
    await context.close();
  }
}

async function verifyColdCache(browser, url) {
  const context = await browser.newContext({serviceWorkers:'allow', viewport:{width:390,height:844}});
  try {
    await context.addInitScript(observeUI);
    const page = await context.newPage();
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.locator('#cacheBtn[data-bricks-mounted="BasicButton"]').waitFor();
    const initial=await page.evaluate(async()=>{
      const [name]=(await caches.keys()).filter(key=>key.startsWith('pdf4agent-static-'));
      const cache=await caches.open(name);
      const {shell}=await (await cache.match('offline-manifest.json')).json();
      const stored=(await cache.keys()).map(item=>item.url).sort();
      const expected=[...shell,'offline-manifest.json'].map(file=>new URL(file,document.baseURI).href).sort();
      return {stored,expected,shell};
    });
    assert.deepEqual(initial.stored,initial.expected,'Only the launch resources belong in the cold cache');
    assert.ok(initial.shell.length<100 && initial.shell.includes('portable/app.js'));
    assert.ok(!initial.shell.some(file=>file.startsWith('vendor/')||file.startsWith('fonts/')));
    await splitDocument(page);
    const selected=await page.evaluate(async()=>{
      const [name]=(await caches.keys()).filter(key=>key.startsWith('pdf4agent-static-'));
      return (await (await caches.open(name)).keys()).map(item=>item.url);
    });
    assert.ok(selected.includes(new URL('vendor/pdf-lib.min.js',page.url()).href));
    assert.ok(!selected.some(url=>/\/tests\/fixtures\/|\/vendor\/(?:tesseract|office-full)\/|\/js\/office-(?:lite|full)\.js|\/downloads\//.test(url)));
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await splitDocument(page);
    await context.setOffline(false);
    await page.locator('#cacheBtn').click();
    await page.locator('#offlineCacheProgress:is([data-state="ready"],[data-state="failed"])').waitFor({state:'attached',timeout:180000});
    assert.equal(await page.locator('#offlineCacheProgress').getAttribute('data-state'),'ready','Offline cache preparation failed');
    await page.locator('#offlineCacheProgress').waitFor({state:'hidden'});
    const result = await page.evaluate(async () => {
      const keys = (await caches.keys()).filter(key => key.startsWith('pdf4agent-static-'));
      if (keys.length !== 1) throw Error('Expected one new release cache in a clean browser');
      const requests = await (await caches.open(keys[0])).keys();
      const count = requests.filter(req => !new URL(req.url).pathname.endsWith('/offline-manifest.json')).length;
      const manifest=await (await (await caches.open(keys[0])).match('offline-manifest.json')).json();
      const expected=manifest.files.filter(file=>!file.startsWith('vendor/tesseract/') &&
        !file.startsWith('vendor/office-full/') && !['js/office-lite.js','js/office-full.js'].includes(file));
      const stored=new Set(requests.map(item=>item.url));
      return {count,expected:expected.length,missing:expected.filter(file=>!stored.has(new URL(file,document.baseURI).href)),
        rows:window.progressTest.cache.filter(row => row.total > 0)};
    });
    assert.deepEqual(result.missing,[]);
    assert.equal(result.count,result.expected);
    assert.ok(result.rows.some(row => row.loaded > 0 && row.loaded < row.total && row.message.includes('/')), 'Cache installation must report intermediate completed items');
    let previous = 0;
    for (const row of result.rows) {
      assert.equal(row.total, result.count, 'Reported cache total should equal resources actually stored');
      assert.ok(Number.isInteger(row.loaded) && row.loaded >= previous && row.loaded <= row.total);
      previous = row.loaded;
    }
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-tool="ocr"][data-bricks-mounted]').waitFor();
    await page.locator('#offlineCacheProgress').waitFor({state:'hidden'});
    console.log('PASS cold shell', initial.shell.length, 'assets; split replayed offline; explicit base cache', result.count, 'resources; offline reload');
    return {shellItems:initial.shell.length,afterSplit:selected.length-1,usedToolOffline:true,explicit:true,items:result.count,intermediate:true,offlineReload:true,pass:true};
  } finally { await context.close(); }
}

let server, browser;
const report = {suite:'resource-loading-progress',version:JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version, cases:[]};
try {
  let http = url;
  if (!http) {
    server = spawn(process.execPath, [path.join(root,'scripts/serve.mjs')], {cwd:root, env:{...process.env, PORT:'0'}, stdio:['ignore','pipe','inherit'], windowsHide:true});
    const [message] = await once(server.stdout,'data');
    http = message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0] + '/';
  }
  browser = await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome', ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser = browser.version();
  const disk = pathToFileURL(path.join(root,'index.html')).href;
  const scenarios = url ? [[http, 'zh-TW', true]] : [[http, 'en', false], [disk, 'zh-TW', true], [disk, 'ja', false]];
  for (const [entry, locale, mobile] of scenarios) {
    report.cases.push(await exercise(browser, entry, locale, mobile));
    console.log('PASS', new URL(entry).protocol, locale, mobile ? '390px' : '1280px', 'OCR and Office resource progress');
  }
  if (!url) {
    report.lazyLoading=[];
    for (const mobile of [false,true]) report.lazyLoading.push(await verifyLazyLoading(browser,http,mobile));
    report.earlyLaunch=await verifyEarlyLaunch(browser,http);
    report.coldCache=await verifyColdCache(browser,http);
  }
  report.pass = true;
  const destination = record ? path.join(repo,'tests') : output;
  await writeFile(path.join(destination,'resource-progress-report.json'), JSON.stringify(report,null,2)+'\n');
} finally {
  await browser?.close();
  if (server && server.exitCode === null && !server.signalCode) {
    const stopped = once(server,'close'); server.kill(); await stopped;
  }
}
