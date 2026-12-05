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

async function verifyColdCache(browser, url) {
  const context = await browser.newContext({serviceWorkers:'allow', viewport:{width:390,height:844}});
  try {
    await context.addInitScript(observeUI);
    const page = await context.newPage();
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.locator('#offlineCacheProgress').waitFor({state:'hidden'});
    const result = await page.evaluate(async () => {
      const keys = (await caches.keys()).filter(key => key.startsWith('pdf4agent-static-'));
      if (keys.length !== 1) throw Error('Expected one new release cache in a clean browser');
      const requests = await (await caches.open(keys[0])).keys();
      const count = requests.filter(req => !new URL(req.url).pathname.endsWith('/offline-manifest.json')).length;
      return {count, rows:window.progressTest.cache.filter(row => row.total > 0)};
    });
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
    console.log('PASS fresh offline cache', result.count, 'resources; offline reload');
    return {items:result.count,intermediate:true,offlineReload:true,pass:true};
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
  if (!url) report.coldCache = await verifyColdCache(browser, http);
  report.pass = true;
  const destination = record ? path.join(repo,'tests') : output;
  await writeFile(path.join(destination,'resource-progress-report.json'), JSON.stringify(report,null,2)+'\n');
} finally {
  await browser?.close();
  if (server && server.exitCode === null && !server.signalCode) {
    const stopped = once(server,'close'); server.kill(); await stopped;
  }
}
