/** Time the v1.8.1 and current extracted releases on the same held-out form crops.
 * node tests/handwriting-pp-ui.mjs --before <v1.8.1 folder> --after <new folder>
 * Build the local crops with tests/handwriting-corpus.py first. Requires installed
 * Edge, Python/PyMuPDF, Playwright and the original PP model ZIP in dist/.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {chromium} from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url));
const {values} = parseArgs({options: {
  before: {type:'string'}, after: {type:'string'}, out: {type:'string'}, baseline: {type:'string'},
  corpus: {type:'string', default:path.join(repo, 'output/handwriting-corpus/corpus.json')},
  experiment: {type:'string'}, treatment: {type:'string'},
  pack: {type:'string', default:path.join(repo, 'dist/Pdf4Agent-handwriting.zip')},
  pairs: {type:'string', default:'4'}
}});
assert.ok(values.before && values.after, 'Supply the extracted --before and --after directories');
const pairs = Number(values.pairs);
assert.ok(Number.isInteger(pairs) && pairs > 0);
const directory = path.join(repo, 'output/playwright/handwriting-pp-ui');
await mkdir(directory, {recursive:true});
const out = path.resolve(values.out || path.join(directory, 'report.json'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const compact = text => text.normalize('NFC').replace(/\s/gu, '');
function edits(reference, recognized) {
  const hypothesis = Array.from(compact(recognized));
  let row = Array.from({length:hypothesis.length + 1}, (_, i) => i);
  for (const c of compact(reference)) {
    const next = [row[0] + 1];
    for (const [j, other] of hypothesis.entries()) next.push(Math.min(row[j]+Number(c!==other), next[j]+1, row[j+1]+1));
    row = next;
  }
  return row.at(-1);
}
function median(items) {
  const sorted = items.toSorted((a,b) => a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2;
}
const corpusBytes = await readFile(values.corpus);
const samples = JSON.parse(corpusBytes).samples.filter(item => item.split === 'holdout');
assert.ok(samples.length > 0);
const scan = path.join(directory, 'holdout.pdf');
const merged = await PDFDocument.create();
merged.setCreationDate(new Date(0));
merged.setModificationDate(new Date(0));
for (const item of samples) {
  const doc = await PDFDocument.load(await readFile(path.resolve(path.dirname(values.corpus), item.pdf)));
  const [page] = await merged.copyPages(doc, [0]);
  merged.addPage(page);
}
await writeFile(scan, await merged.save());
const baseline = JSON.parse(await readFile(path.join(repo, 'tests/handwriting-ablation-report.json'), 'utf8'));
const expected = new Map(baseline.runs.filter(r => r.mode === 'pp' && r.crop === 'auto' && r.scale === 1.5)
  .map(r => [r.sample, r.lines.map(l => l.text).join('\n')]));
// Canvas resampling can vary across machines. Optionally compare the previous
// UI to its independent worker run on this browser. The published edit counts
// must still match for every sample. Never change the current 3x reference.
const referenceBytes = values.baseline && await readFile(values.baseline);
const reference = referenceBytes && JSON.parse(referenceBytes);
assert.equal(Boolean(values.experiment), Boolean(values.treatment), 'Pass both --experiment and --treatment to verify the deployed preprocessing');
const experiment = values.experiment ? JSON.parse(await readFile(values.experiment, 'utf8')) : null;

async function choose(page, name, value) {
  await page.locator('#select-'+name).click();
  await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
}
async function inspectPDF(result, preview) {
  const python = spawnSync(process.env.PYTHON || 'python', ['-X','utf8','-c',`
import fitz,json,sys
with fitz.open(sys.argv[1]) as orig, fitz.open(sys.argv[2]) as out:
    assert len(orig)==len(out)
    pages=[]
    for p,q in zip(orig,out):
        assert p.rect==q.rect
        assert p.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).samples==q.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).samples
        imgs=p.get_images(); copies=q.get_images()
        assert len(imgs)==len(copies)==1
        assert orig.xref_stream_raw(imgs[0][0])==out.xref_stream_raw(copies[0][0])
        pages.append(q.get_text())
    print(json.dumps(pages))
`,scan,result], {encoding:'utf8', windowsHide:true});
  assert.equal(python.status, 0, python.stderr);
  const native = JSON.parse(python.stdout);
  const doc = await getDocument({data:new Uint8Array(await readFile(result)), isEvalSupported:false}).promise;
  const pages = [];
  try {
    assert.equal(doc.numPages, samples.length);
    for (const [i, sample] of samples.entries()) {
      const p = await doc.getPage(i+1);
      const {items} = await p.getTextContent();
      const text = compact(preview[i]);
      assert.equal(compact(items.map(it => it.str).join('')), text, sample.id + ' PDF.js');
      assert.equal(compact(native[i]), text, sample.id + ' MuPDF');
      // These source PDFs have horizontal unrotated pages. Each searchable text
      // run should occupy its original handwritten row (top-left PDF points).
      const [,, width,height] = p.view;
      const anchors = items.filter(it => it.str.trim()).map(it => [it.transform[4]+it.width/2, height-it.transform[5]]);
      const covers = ([x,y], [x0,y0,x1,y1]) => x>=x0-5 && x<=x1+5 && y>=y0-5 && y<=y1+5;
      for (const anchor of anchors) {
        assert.ok(covers(anchor,[0,0,width,height]), sample.id+' text anchor outside page');
        assert.ok(sample.rows.some(row => covers(anchor,row.box)), sample.id+' text anchor outside handwriting '+anchor);
      }
      const truth = sample.rows.map(row => row.text).join('\n');
      pages.push({sample:sample.id, preview:preview[i], edits:edits(truth,preview[i]), referenceCharacters:[...compact(truth)].length,
        referenceRows:sample.rows.length, coveredRows:sample.rows.filter(r=>anchors.some(a=>covers(a,r.box))).length,
        unchangedImageStream:true, unchangedPixels:true, bothReadersMatch:true});
    }
  } finally { await doc.destroy(); }
  return pages;
}

const channel = process.env.PDF4AGENT_BROWSER_CHANNEL || 'msedge';
const report = {method:'Independent fresh offline browser launches in alternating paired order. Times run from OCR button click until both the first nonempty visible text preview and the downloadable PDF are ready; includes model ZIP verification, runtime/model initialization, all-page processing and PDF generation. Excludes app/scan opening, manual file selection, saving to disk and independent reader checks. OS file cache is not cleared.',
  channel,cpu:os.cpus()[0]?.model?.trim(), modelPackSHA256:hash(await readFile(values.pack)),
  corpusSHA256:hash(corpusBytes), inputSHA256:hash(await readFile(scan)), versions:{}, pages:{}, runs:[]};
async function run(arm) {
  const root = path.resolve(values[arm]);
  const browser = await chromium.launch({channel, ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser = browser.version();
  try {
    if (reference) assert.equal(reference.browser, report.browser);
    const context = await browser.newContext({offline:true,serviceWorkers:'block',locale:'zh-TW'});
    const requests = [], errors = [];
    await context.route(/^https?:/, route => {requests.push(route.request().url()); return route.abort();});
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
    await page.locator('#fileInput').setInputFiles(scan);
    await choose(page,'ocrMode','handwriting');
    if (arm==='after') assert.equal(await page.locator('#handwritingModel').inputValue(),'pp');
    assert.ok(await page.locator('#handwritingPack').isVisible());
    await page.locator('#handwritingPack').setInputFiles(values.pack);
    const scale = await page.locator('#scale').inputValue();
    if (arm==='after' && experiment) report.treatment = values.treatment;
    await page.evaluate(() => {
      document.querySelector('#ocrStartBtn').addEventListener('click', () => {
        const start = performance.now();
        const watch = new MutationObserver(() => {
          const preview = document.querySelector('#resultPreviewText');
          if (preview?.checkVisibility() && preview.textContent.trim() && document.querySelector('[data-save="0"]')?.checkVisibility()) {
            window.ppElapsed = performance.now()-start;
            watch.disconnect();
          }
        });
        watch.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
      }, {capture:true, once:true});
    });
    await page.locator('#ocrStartBtn').click();
    await page.waitForFunction(() => window.ppElapsed || document.querySelector('#status.error'), undefined,{timeout:300000});
    assert.equal(await page.locator('#status.error').count(), 0, await page.locator('#status').innerText());
    const seconds = Number((await page.evaluate(() => window.ppElapsed/1000)).toFixed(3));
    const previews = [];
    for (const [i, s] of samples.entries()) {
      if (i) await page.locator('#previewNextBtn').click();
      const text = await page.locator('#resultPreviewText').textContent();
      if (arm==='before') assert.equal(text, expected.get(s.id), 'Prior output changed for '+s.id);
      if (arm==='after' && experiment) {
        const row = experiment.runs.find(r=>r.sample===s.id && r.scale===Number(scale) && r.treatment===values.treatment);
        assert.ok(row, 'No matching experiment for '+s.id+' (scale '+scale+', '+values.treatment+')');
        assert.equal(compact(text), compact(row.text), 'UI differs from experiment for '+s.id);
      }
      previews.push(text);
    }
    if (!report.pages[arm]) {
      const result = path.join(directory,arm+'.pdf');
      const [download] = await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
      await download.saveAs(result);
      report.pages[arm] = await inspectPDF(result, previews);
      if (arm==='after') {
        await choose(page, 'handwritingModel', 'glm');
        assert.ok(await page.locator('#glmPack').isVisible());
        assert.equal(await page.locator('#handwritingPack:visible').count(), 0);
        await choose(page, 'handwritingModel', 'pp');
        assert.ok(await page.locator('#handwritingPack').isVisible());
      }
    } else assert.deepEqual(previews, report.pages[arm].map(p=>p.preview), arm+' output differs on repeat');
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    report.runs.push({arm,scale,seconds,webRequests:requests,pageErrors:errors});
    console.log(arm, 'scale', scale, seconds, 'seconds');
  } finally {await browser.close();}
}
for (const arm of ['before','after']) {
  const root = values[arm];
  const {version} = JSON.parse(await readFile(path.join(root,'package.json')));
  const scripts = (await readdir(path.join(root,'js'))).filter(name=>name.endsWith('.js')).sort();
  const codeDigest = createHash('sha256');
  for (const name of scripts) codeDigest.update(name+'\0').update(await readFile(path.join(root,'js',name)));
  const runtimeSHA256 = {};
  const resources = ['index.html','portable/app.js','portable/pdfjs.js','portable/font.js','js/handwriting-worker.js','js/pdf-handwriting.js','js/pdf-ocr.js'];
  if (scripts.includes('handwriting-preprocess.js')) resources.push('js/handwriting-preprocess.js');
  for (const resource of resources) {
    runtimeSHA256[resource] = hash(await readFile(path.join(root,resource)));
  }
  report.versions[arm] = {version,allJsDirectorySHA256:codeDigest.digest('hex'),runtimeSHA256};
}
if (reference) {
  const worker = report.versions.before.runtimeSHA256['js/handwriting-worker.js'];
  assert.equal(worker, baseline.workerSHA256['pp:release']);
  assert.equal(reference.workerHashes.pp, worker);
  assert.equal(reference.modelPacks.pp, baseline.modelPackSHA256.pp);
  assert.equal(reference.modelPacks.pp, report.modelPackSHA256);
  assert.equal(reference.corpusSHA256, report.corpusSHA256);
  assert.equal(reference.cpu, report.cpu);
  assert.equal(reference.pass, true);
  assert.deepEqual(reference.networkRequests, []);
  assert.equal(reference.runs.length, samples.length);
  report.baseline = {sha256:hash(referenceBytes), worker, variations:[]};
  for (const sample of samples) {
    const run = reference.runs.find(r => r.sample === sample.id && r.mode === 'pp' &&
      r.scale === 1.5 && r.crop === 'auto' && r.split === 'holdout');
    assert.ok(run && expected.has(sample.id), 'Missing worker control for '+sample.id);
    const text = run.lines.map(line => line.text).join('\n');
    const published = expected.get(sample.id);
    const truth = sample.rows.map(row => row.text).join('\n');
    assert.equal(edits(truth,text), edits(truth,published), 'Control edits changed for '+sample.id);
    if (text !== published) report.baseline.variations.push({sample:sample.id, published, measured:text});
    expected.set(sample.id,text);
  }
}
for (let i=0; i<pairs; i++) {
  for (const arm of i%2===0 ? ['before','after'] : ['after','before']) await run(arm);
}
report.summary = {};
for (const arm of ['before','after']) {
  const pages = report.pages[arm];
  const total = key => pages.reduce((n,p)=>n+p[key],0);
  const errors = total('edits'), characters = total('referenceCharacters');
  report.summary[arm] = {errors,characters,cer:errors/characters,coveredRows:total('coveredRows'),referenceRows:total('referenceRows'),
    medianSeconds:median(report.runs.filter(r=>r.arm===arm).map(r=>r.seconds))};
}
report.pass = true;
await mkdir(path.dirname(out), {recursive:true});
await writeFile(out,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report.summary));
