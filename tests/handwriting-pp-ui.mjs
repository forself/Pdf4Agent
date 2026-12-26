/** Time the v1.8.1 and current extracted releases on the same held-out form crops.
 * node tests/handwriting-pp-ui.mjs --before <v1.8.1 folder> --after <new folder>
 * --correction <report.json> compares raw and corrected recognition within the current release.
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
  before: {type:'string'}, after: {type:'string'}, out: {type:'string'},
  corpus: {type:'string', default:path.join(repo, 'output/handwriting-corpus/corpus.json')},
  experiment: {type:'string'}, treatment: {type:'string'}, correction: {type:'string'},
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
assert.equal(Boolean(values.experiment), Boolean(values.treatment), 'Pass both --experiment and --treatment to verify the deployed preprocessing');
const experiment = values.experiment ? JSON.parse(await readFile(values.experiment, 'utf8')) : null;
const correction = values.correction ? JSON.parse(await readFile(values.correction, 'utf8')) : null;
if (correction) assert.ok(correction.pass && experiment, 'Supply the preprocessing and correction evidence');

async function choose(page, name, value) {
  await page.locator('#select-'+name).click();
  await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
}

async function checkReview(page, corrected) {
  const original = samples.map(s=>correction.samples.find(r=>r.id===s.id).raw);
  const last = samples.length - 1;
  const active = page.locator('#ocrReview');
  const changes = active.locator('[data-ocr-change]');
  const save = page.locator('[data-save="0"]');
  async function verifyState(previews, label) {
    await page.waitForFunction(text=>document.getElementById('resultPreviewText').textContent===text &&
      document.getElementById('ocrReview').getAttribute('aria-busy')!=='true' &&
      !document.querySelector('[data-save="0"]').disabled, previews[last]);
    const selected = await page.locator('#resultPreviewText').evaluate(element => {
      const selection = window.getSelection();
      selection.selectAllChildren(element);
      const text = selection.toString();
      selection.removeAllRanges();
      return text;
    });
    assert.equal(selected,previews[last],'Selectable result should contain only the reviewed text');
    const [download] = await Promise.all([page.waitForEvent('download'),save.click()]);
    const result = path.join(directory, label+'.pdf');
    await download.saveAs(result);
    await inspectPDF(result,previews);
  }
  // The last sample contains exactly one correction. A single revert must leave the other pages intact.
  assert.equal(await changes.count(),1);
  assert.equal(await changes.first().getAttribute('aria-pressed'),'true');
  await active.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
  await page.screenshot({path:path.join(directory,'review-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await changes.first().click();
  const partial = corrected.slice();
  partial[last]=original[last];
  await verifyState(partial,'one-reverted');
  for (const locale of ['en','ja','zh-TW']) {
    await page.locator('#language-select').click();
    await page.locator('.dropdown__menu:visible [data-value="'+locale+'"]').click();
    assert.equal(await changes.first().getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#resultPreviewText').textContent(),partial[last]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await active.scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(directory,'review-mobile.png')});
  await changes.first().click();
  await verifyState(corrected,'one-reapplied');
  await page.locator('#ocrRevertAll').click();
  await verifyState(original,'all-reverted');
  await page.locator('#previewPrevBtn').click();
  assert.equal(await page.locator('#resultPreviewText').textContent(),original[last-1]);
  await page.locator('#previewNextBtn').click();
  await page.locator('#ocrApplyAll').click();
  await verifyState(corrected,'all-reapplied');
  return {individualRevert:true,individualReapply:true,revertAll:true,applyAll:true,localeRoundTrip:true,
    selectableText:true,mobileWidth:390,unchangedPixels:true,bothReadersMatch:true};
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
    const context = await browser.newContext({offline:true,serviceWorkers:'block',locale:'zh-TW'});
    const requests = [], errors = [];
    await context.route(/^https?:/, route => {requests.push(route.request().url()); return route.abort();});
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
    await page.locator('#workspace').waitFor();
    await page.locator('#fileInput').setInputFiles(scan);
    if (correction) assert.equal(await page.locator('[data-field="smartCorrection"]').isVisible(),false);
    await choose(page,'ocrMode','handwriting');
    if (correction) {
      const toggle=page.locator('#smartCorrection');
      const control=page.locator('[data-field="smartCorrection"] [data-bricks-mounted="Checkbox"]');
      assert.ok(await control.isVisible() && await toggle.isChecked());
      if (arm==='before') await control.click();
      assert.equal(await toggle.isChecked(),arm==='after');
    }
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
      if (correction) {
        const row = correction.samples.find(r=>r.id===s.id);
        assert.equal(text,arm==='before'?row.raw:row.corrected,'UI differs from worker for '+s.id);
      } else if (arm==='before') assert.equal(text, expected.get(s.id), 'Prior output changed for '+s.id);
      if (experiment && arm===(correction?'before':'after')) {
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
      if (correction && arm==='before') assert.equal(await page.locator('#ocrReview').isVisible(),false);
      if (arm==='after') {
        if (correction) report.review=await checkReview(page,previews);
        await choose(page, 'handwritingModel', 'glm');
        assert.ok(await page.locator('#glmPack').isVisible());
        if (correction) {
          assert.equal(await page.locator('[data-field="smartCorrection"]').isVisible(),false);
          assert.equal(await page.locator('#ocrReview').isVisible(),false);
        }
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
  if (scripts.includes('ocr-runtime.js')) resources.push('js/ocr-runtime.js');
  if (scripts.includes('ocr-accelerator.js')) resources.push('js/ocr-accelerator.js');
  if (scripts.includes('handwriting-preprocess.js')) resources.push('js/handwriting-preprocess.js');
  if (correction) resources.push('js/handwriting-correction.js','js/handwriting-correction-data.js');
  for (const resource of resources) {
    runtimeSHA256[resource] = hash(await readFile(path.join(root,resource)));
  }
  report.versions[arm] = {version,allJsDirectorySHA256:codeDigest.digest('hex'),runtimeSHA256};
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
