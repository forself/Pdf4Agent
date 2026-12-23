/** Build both local fixtures per tests/handwriting-corpus.md, place the PP
 * pack in dist/, then run node tests/handwriting-correction.mjs [--record].
 * The actual file:// entry point sees only input pixels and the model pack.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {gunzipSync} from 'node:zlib';
import '../js/handwriting-correction-data.js';
import {chromium} from 'playwright';
import {editDistance, normalized} from './handwriting-bench-helpers.mjs';

const repo=fileURLToPath(new URL('../', import.meta.url));
const file=name=>path.join(repo,name);
const bytes=name=>readFile(file(name));
const json=async name=>JSON.parse(await bytes(name));
const hash=data=>createHash('sha256').update(data).digest('hex');
const baseline=await json('tests/pp-preprocessing-report.json');
// Isolate spelling conversion from the full dictionary and PP candidate rescoring.
const variants=new Map(JSON.parse(gunzipSync(Buffer.from(globalThis.Pdf4AgentCorrectionData,'base64'))).variants);
const pack='dist/Pdf4Agent-handwriting.zip';
const samples=[];
const input=await PDFDocument.create();
for (const [name, digest] of Object.entries(baseline.corpusSHA256)) {
  const manifest=await bytes(name);
  assert.equal(hash(manifest),digest);
  for (const sample of JSON.parse(manifest).samples) {
    const pdf=await bytes(path.join(path.dirname(name), sample.pdf));
    const pinned=baseline.samples.find(s=>s.id===sample.id);
    assert.equal(hash(pdf),pinned.sha256);
    const [page]=await input.copyPages(await PDFDocument.load(pdf),[0]);
    input.addPage(page);
    samples.push(pinned);
  }
}
assert.equal(samples.length,18);
const tmp=file('output/playwright/handwriting-correction');
await mkdir(tmp,{recursive:true});
const scan=path.join(tmp,'merged.pdf');
await writeFile(scan,await input.save());
const report={
  version:(await json('package.json')).version, modelPackSHA256:hash(await bytes(pack)),
  method:'Same 216 dpi PP scan twice in a network-disabled file:// browser. Explicitly disabled first, default correction second. NFC, whitespace removed, all other code points scored by edit distance per crop. The comparison group was used in prior releases.',
  runtimeSHA256:{},network:[],guards:{},samples:[],summary:{}
};
assert.equal(report.modelPackSHA256,baseline.modelSHA256);
for (const name of ['handwriting-preprocess','handwriting-worker','handwriting-correction','handwriting-correction-data']) {
  const src='js/'+name+'.js';
  report.runtimeSHA256[src]=hash(await bytes(src));
}
const browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome',
  ignoreDefaultArgs:['--allow-file-access-from-files']});
report.browser=browser.version();
try {
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  await context.route(/^https?:\/\//,route=>{report.network.push(route.request().url());return route.abort();});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(pathToFileURL(file('index.html')).href);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
  await page.waitForFunction(()=>!!globalThis.PDFOCR);
  // Set up a browser FileList without storing model bytes in the report.
  await page.evaluate(()=>{
    const upload=document.createElement('input');
    upload.type='file';
    upload.multiple=true;
    upload.id='correction-fixtures';
    document.body.append(upload);
  });
  await page.locator('#correction-fixtures').setInputFiles([scan,file(pack)]);
  async function run(kind) {
    return page.evaluate(async kind=>{
      const [scan,handwritingPack]=document.querySelector('#correction-fixtures').files;
      const options={ocrMode:'handwriting',handwritingPack,locale:'en'};
      if (kind==='raw') options.smartCorrection=false;
      const original=globalThis.Pdf4AgentCorrectionData;
      if (kind==='corrupt') {
        // One valid base64 character changes without altering file size.
        const changed=original[100]==='X'?'Y':'X';
        globalThis.Pdf4AgentCorrectionData=original.slice(0,100)+changed+original.slice(101);
      }
      const controller=new AbortController(), phases=[];
      try {
        const [result]=await PDFOCR.process({files:[{name:scan.name,bytes:await scan.arrayBuffer()}],
          options,signal:controller.signal,onProgress:({resource})=>{
            if (resource?.phase) phases.push(resource.phase);
            if (resource?.phase==='correction' && kind==='cancel') controller.abort();
          }});
        return {phases,pages:result.ocrTextPages};
      } catch(error) {
        return {phases,name:error.name,message:error.message};
      } finally {
        if (kind==='corrupt') globalThis.Pdf4AgentCorrectionData=original;
      }
    },kind);
  }
  const raw=await run('raw');
  assert.equal(raw.pages?.length,samples.length,raw.message);
  assert.ok(!raw.phases.some(p=>p.startsWith('correction')));
  assert.equal(await page.evaluate(()=>typeof globalThis.Pdf4AgentCorrectionData),'undefined');
  report.guards.disabledSkipsDictionary=true;
  const cancel=await run('cancel');
  assert.ok(cancel.phases.includes('correctionLoad') && cancel.phases.includes('correction'));
  assert.equal(cancel.name,'AbortError',cancel.message);
  const corrupt=await run('corrupt');
  assert.match(corrupt.message,/verify the Traditional Chinese correction data/);
  assert.equal(corrupt.pages,undefined);
  report.guards.invalidDataRejected=true;
  const corrected=await run('corrected');
  assert.equal(corrected.pages?.length,samples.length,corrected.message);
  assert.ok(corrected.phases.includes('correction'));
  report.guards.cancelledAndRetried=true;
  for (const [index,{id,split,reference}] of samples.entries()) {
    const expected=baseline.runs.find(r=>r.sample===id && r.scale===3 && r.treatment==='both');
    const row={id,split,reference,raw:raw.pages[index],corrected:corrected.pages[index]};
    assert.equal(row.raw,expected.text,id);
    row.rawEdits=editDistance(reference,row.raw);
    row.variantsOnly=Array.from(row.raw,c=>variants.get(c)??c).join('');
    row.variantsOnlyEdits=editDistance(reference,row.variantsOnly);
    row.correctedEdits=editDistance(reference,row.corrected);
    assert.equal(row.rawEdits,expected.edits,id);
    assert.equal(Array.from(row.raw).length,Array.from(row.corrected).length,id);
    const summary=report.summary[split]??={characters:0,rawEdits:0,variantsOnlyEdits:0,correctedEdits:0};
    summary.characters+=normalized(reference).length;
    summary.rawEdits+=row.rawEdits;
    summary.variantsOnlyEdits+=row.variantsOnlyEdits;
    summary.correctedEdits+=row.correctedEdits;
    report.samples.push(row);
  }
  assert.deepEqual(report.network,[]);
  assert.deepEqual(errors,[]);
  assert.ok(report.summary.holdout.correctedEdits<report.summary.holdout.rawEdits);
  report.pass=true;
  const dest=process.argv.includes('--record')?file('tests'):tmp;
  await writeFile(path.join(dest,'handwriting-correction-report.json'),JSON.stringify(report,null,2)+'\n');
  console.table(report.summary);
  console.log('PASS 18 offline PP pairs, original baseline, cancellation, data integrity and retry.');
} finally {
  await browser.close();
}
