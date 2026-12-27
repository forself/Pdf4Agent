/** Benchmark the same public Traditional Chinese handwriting page from the actual OCR UI.
 * node tests/glm-ocr.mjs [--root extracted-directory] [--fixtures path] [--record]
 * Build the fixture once using tests/handwriting-preview.mjs --public.
 * --baseline-only measures the legacy pack. --url checks a deployed site.
 * Both optional ZIPs are selected from disk; page data and weights stay on device.
 */
import assert from 'node:assert/strict';
const luid=process.env.PDF4AGENT_GPU_LUID;
if(luid&&!/^[0-9]+,[0-9]+$/.test(luid))throw Error('Invalid GPU adapter LUID');
const gpuArgs=luid?['--use-adapter-luid='+luid]:[];

import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url));
const argv = process.argv.slice(2);
function option(name, fallback) {
  const index = argv.indexOf(name);
  if (index < 0) return fallback;
  assert.ok(argv[index + 1] && !argv[index + 1].startsWith('--'), 'Missing value after ' + name);
  return argv[index + 1];
}
const root = path.resolve(option('--root',repo));
const fixtures = path.resolve(option('--fixtures',path.join(repo,'output/public-handwriting-fixtures')));
const packs = {
  handwriting:path.resolve(option('--handwriting-pack',path.join(repo,'dist/Pdf4Agent-handwriting.zip'))),
  glm:path.resolve(option('--glm-pack',path.join(repo,'dist/Pdf4Agent-glm-ocr.zip')))
};
const url = option('--url'), baselineOnly = argv.includes('--baseline-only'), record = argv.includes('--record');
const repeats = Number(option('--repeats',2));
assert.ok(Number.isInteger(repeats) && repeats>=1 && repeats<=10);
assert.ok(!record || (!baselineOnly && !url && repeats>=2),'Record complete local offline/HTTP comparisons only');
const modes = baselineOnly ? ['handwriting'] : ['handwriting','glm'];
const output = path.join(repo,'output/playwright/glm-ocr');
await mkdir(output,{recursive:true});
const metadata = JSON.parse(await readFile(path.join(fixtures,'evaluation-set.json')));
const sample = metadata.pdfs.zh;
const truth = sample.rows.map(row=>row.text).join('\n');
const pdf = path.join(fixtures,sample.file);
const normalized = s=>s.normalize('NFC').toLowerCase().replace(/\s+/gu,'');
const count = s=>Array.from(s).length;
const refCount = count(normalized(truth));
const sec = ms=>Math.round(ms)/1000;
function edits(a,b) {
  const actual=Array.from(normalized(b));
  let previous=actual.map((_,i)=>i+1);
  previous.unshift(0);
  for(const expected of Array.from(normalized(a))) {
    const next=[previous[0]+1];
    for(let j=0;j<actual.length;j++)
      next.push(Math.min(next[j]+1,previous[j+1]+1,previous[j]+Number(actual[j]!==expected)));
    previous=next;
  }
  return previous.at(-1);
}
async function sha(file) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function inspect(source,file,preview) {
  const run=spawnSync(process.env.PYTHON||'python',['-X','utf8','-c',`
import fitz,json,sys
with fitz.open(sys.argv[1]) as a,fitz.open(sys.argv[2]) as b:
    assert len(a)==len(b)==1
    assert list(a[0].rect)==list(b[0].rect)
    assert not a[0].get_text().strip()
    def pixels(page): return page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),alpha=False).samples
    assert pixels(a[0])==pixels(b[0]), 'Visible original scan changed'
    words=b[0].get_text('words')
    print(json.dumps(dict(text=b[0].get_text(),boxes=[list(w[:4]) for w in words])))
`,source,file],{encoding:'utf8',windowsHide:true});
  if(run.error) throw run.error;
  assert.equal(run.status,0,run.stderr);
  const {text,boxes}=JSON.parse(run.stdout);
  assert.equal(normalized(text),normalized(preview),'PyMuPDF PDF readback must match the preview');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfjs=await getDocument({data:new Uint8Array(await readFile(file)),isEvalSupported:false}).promise;
  let pdfjsText;
  try {
    const page=await pdfjs.getPage(1);
    pdfjsText=(await page.getTextContent()).items.map(item=>item.str).filter(Boolean).join('\n');
    assert.equal(normalized(pdfjsText),normalized(preview),'PDF.js readback must match the preview');
  } finally {await pdfjs.destroy();}
  assert.ok(boxes.length>0);
  const located=new Set();
  for(const [left,top,right,bottom] of boxes) {
    const x=(left+right)/2, y=(top+bottom)/2;
    const row=sample.rows.findIndex(({xyxyPoints:[x1,y1,x2,y2]})=>x>=x1-8 && x<=x2+8 && y>=y1-8 && y<=y2+8);
    assert.ok(row>=0,'Invisible OCR text outside original handwriting line: '+[x,y]);
    located.add(row);
  }
  return {text,pdfjsText,wordBoxes:boxes.length,locatedRows:located.size,samePagePixels:true};
}
function observe() {
  document.addEventListener('click',event=>{
    if (!event.target.closest('#ocrStartBtn')) return;
    window.timer={start:performance.now(),page:null,export:null,preview:null,phases:[],lastPhase:null,byteProgress:[],lineProgress:[]};
  },true);
  new MutationObserver(()=>{
    const t=window.timer;
    if(!t || t.preview!==null)return;
    const now=performance.now();
    const status=document.getElementById('previewStatus')?.textContent||'';
    if(t.page===null && status.includes('正在辨識第')) t.page=now;
    const panel=document.getElementById('resourceProgress');
    const phase=panel?.dataset.phase;
    if(phase && phase!==t.lastPhase) {
      const detail=document.getElementById('resourceProgressLabel')?.textContent||'';
      t.phases.push({phase,detail,elapsedMs:Math.round(now-t.start)});
      t.lastPhase=phase;
      if(phase==='export' && t.page!==null) t.export=now;
    }
    if(phase==='glmVerify' && panel.dataset.unit==='bytes') {
      const bar=document.getElementById('resourceProgressBar');
      const percent=bar?.hasAttribute('aria-valuenow')?Number(bar.getAttribute('aria-valuenow')):null;
      if(percent!==null && percent!==t.byteProgress.at(-1)) t.byteProgress.push(percent);
      if(window.cancelDuringPack && percent>0 && percent<100) {
        window.cancelDuringPack=false;window.cancelledPercent=percent;
        document.getElementById('resourceCancelBtn').click();
      }
    }
    if(phase==='glmRecognize' && panel.dataset.unit==='items') {
      const value=document.getElementById('resourceProgressValue').innerText;
      if(value!==t.lineProgress.at(-1)) t.lineProgress.push(value);
    }
    const visible=document.getElementById('resultPreviewText');
    if(visible?.getClientRects().length && visible.textContent.trim())t.preview=now;
  }).observe(document,{subtree:true,childList:true,characterData:true,attributes:true});
}
async function select(page,id,value) {
  // Archived versions have one flat mode menu. Current versions show a separate handwriting model.
  if(id==='ocrMode' && value==='glm' && await page.locator('#handwritingModel').count()){
    await select(page,'ocrMode','handwriting');
    await select(page,'handwritingModel','glm');
    return;
  }
  await page.locator('#select-'+id).click();
  await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
}
async function fresh(browser,entry,{gpuSetup,mobile=false}={}) {
  const {origin,protocol}=new URL(entry);
  const disk=protocol==='file:';
  const context=await browser.newContext({offline:disk,serviceWorkers:'block',viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,locale:'zh-TW'});
  const external=[],errors=[],modelRequests=[];
  await context.route(/^https?:/,route=>{
    if(!disk && new URL(route.request().url()).origin===origin) {
      const pathname=new URL(route.request().url()).pathname;
      if (/\.onnx|(?:ort-wasm|transformers).*\.wasm|glm.*\.zip/i.test(pathname)) modelRequests.push(route.request().url());
      return route.continue();
    }
    external.push(route.request().url());
    return route.abort();
  });
  await context.addInitScript(observe);
  if(gpuSetup)await context.addInitScript(setup=>Object.defineProperty(navigator,'gpu',{
    value:setup==='no-api'?undefined:{requestAdapter:async()=>null}
  }),gpuSetup);
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(entry,{waitUntil:'domcontentloaded'});
  await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
  await page.locator('#workspace').waitFor();
  assert.equal(await page.evaluate(()=>navigator.onLine),!disk);
  await page.locator('#fileInput').setInputFiles(pdf);
  return {context,page,external,errors,modelRequests};
}
async function gpu(page) {
  return page.evaluate(async()=>{
    if(!navigator.gpu) return {available:false};
    const gpu=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    const info=gpu?.info;
    return {available:!!gpu,vendor:info?.vendor,architecture:info?.architecture,description:info?.description,
      shaderF16:gpu?.features.has('shader-f16'),maxStorageBufferBindingSize:gpu?.limits.maxStorageBufferBindingSize};
  });
}
async function benchmark(browser,entry,mode,run) {
  const {context,page,errors,external}=await fresh(browser,entry);
  try {
    const info=await gpu(page);
    await select(page,'ocrMode',mode);
    // Compare the raw recognizers at the historical scale, independently of language correction.
    if (mode==='handwriting' && await page.locator('#smartCorrection:checked').count()) {
      await page.locator('[data-field="smartCorrection"] .checkbox').click();
      assert.equal(await page.locator('#smartCorrection').isChecked(),false);
    }
    await select(page,'scale','1.5');
    await page.locator(mode==='glm'?'#glmPack':'#handwritingPack').setInputFiles(packs[mode]);
    await page.locator('#ocrStartBtn').click();
    const progressTimer=setInterval(async()=>{
      const state=await page.evaluate(()=>[document.querySelector('#previewStatus')?.textContent,
        document.querySelector('#resourceProgressLabel')?.textContent,document.querySelector('#resourceProgressValue')?.textContent]).catch(()=>[]);
      console.log(mode,new URL(entry).protocol,'waiting for OCR:',state.join(' '));
    },30000);
    try {
      await page.waitForFunction(()=>document.querySelector('[data-save="0"]') || document.querySelector('#status.error'),null,{timeout:900000});
    } finally {clearInterval(progressTimer);}
    assert.equal(await page.locator('#status.error').count(),0,await page.locator('#status').innerText());
    const preview=await page.locator('#resultPreviewText').innerText();
    assert.ok(preview.trim(),'OCR produced no recognized text');
    const t=await page.evaluate(()=>window.timer);
    assert.ok(t.start<=t.page && t.page<=t.preview,'Missing OCR page/preview event: '+JSON.stringify(t));
    if(mode==='glm') {
      const names=t.phases.map(item=>item.phase);
      for(const name of ['glmVerify','glmRuntime','glmModel','glmRecognize','export'])
        assert.ok(names.includes(name),'Missing real OCR progress phase: '+name+' -- '+names.join(', '));
      assert.ok(t.byteProgress.some(x=>x>0 && x<100),'No intermediate progress for the model pack');
      assert.ok(t.lineProgress.some(value=>/25\s*%/.test(value)) && t.lineProgress.some(value=>/75\s*%/.test(value)),
        'Missing intermediate line counts during real handwriting inference: '+JSON.stringify(t.lineProgress));
      assert.ok(t.phases.every(item=>item.detail.trim()),'Every recorded phase must have a visible label');
    }
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
    const file=path.join(output,mode+'-'+new URL(entry).protocol.replace(':','')+'-'+run+'.pdf');
    await download.saveAs(file);
    const independentlyRead=await inspect(pdf,file,preview),errorsCount=edits(truth,preview);
    assert.ok(errorsCount<refCount,'Failed to recover meaningful handwriting: '+preview);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    const result={mode,run,renderScale:1.5,totalSeconds:sec(t.preview-t.start),beforePageSeconds:sec(t.page-t.start),
      pageThroughPreviewSeconds:sec(t.preview-t.page),preview,edits:errorsCount,referenceCharacters:refCount,
      characterErrorRate:errorsCount/refCount,phases:t.phases,pdf:independentlyRead,adapter:info,
      outsideRequests:external,pageErrors:errors,pass:true};
    if(mode==='glm') {
      result.packReadProgressPercent=t.byteProgress;
      result.lineProgress=t.lineProgress;
      const start=t.phases.find(p=>p.phase==='glmRecognize'), after=t.phases.find(p=>p.phase==='font');
      if(start && after)result.lineInferenceAndPDFPageCopySeconds=sec(after.elapsedMs-start.elapsedMs);
    }
    if(t.export!==null)result.pageBeforeExportSeconds=sec(t.export-t.page);
    console.log(mode,run,result.totalSeconds+'s',errorsCount+'/'+refCount,preview.replaceAll('\n',' / '));
    return result;
  } finally {await context.close();}
}
async function safeguards(browser,entry) {
  const {context,page,errors,external,modelRequests}=await fresh(browser,entry);
  try {
    await select(page,'ocrMode','glm');
    const warnings=[];
    const mobile=await fresh(browser,entry,{mobile:true,gpuSetup:'no-api'});
    let invalidWithoutGPU;
    try {
      await select(mobile.page,'ocrMode','glm');
      for(const [width,target] of [[1280,page],[390,mobile.page]]) {
        const chooser=target.locator('#glmPack');
        await chooser.scrollIntoViewIfNeeded();
        const box=target.locator('[data-field="glmPack"]');
        const warning=box.locator('.model-warning');
        const downloadLink=box.locator('a[href*="Pdf4Agent-glm-ocr.zip"]');
        const message=await warning.innerText();
        for(const term of [/下載/,/OCR/,/大幅/,/時間|耗時/,/效能|高階/]) assert.match(message,term);
        await downloadLink.waitFor();
        const [note,link]=await Promise.all([warning.boundingBox(),downloadLink.boundingBox()]);
        assert.ok(note && link && note.y+note.height<=link.y+1,'Warning must appear before the download link');
        assert.ok(note.x>=-1 && note.x+note.width<=width+1,'Warning must fit the viewport');
        assert.ok(await target.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        warnings.push({width,message});
      }
      await mobile.page.locator('#glmPack').setInputFiles({name:'check-before-read.zip',mimeType:'application/zip',buffer:Buffer.from('test')});
      await mobile.page.locator('#ocrStartBtn').click();
      await mobile.page.locator('#status.error').waitFor();
      invalidWithoutGPU=await mobile.page.locator('#status').innerText();
      assert.match(invalidWithoutGPU,/GLM.*離線包/);
      assert.deepEqual(mobile.modelRequests,[]);assert.deepEqual(mobile.external,[]);assert.deepEqual(mobile.errors,[]);
    } finally {
      await mobile.context.close();
    }
    const noAdapter=await fresh(browser,entry,{gpuSetup:'no-adapter'});
    try {
      await select(noAdapter.page,'ocrMode','glm');
      await noAdapter.page.locator('#glmPack').setInputFiles({name:'check-before-read.zip',mimeType:'application/zip',buffer:Buffer.from('test')});
      await noAdapter.page.locator('#ocrStartBtn').click();
      await noAdapter.page.locator('#status.error').waitFor();
      assert.equal(await noAdapter.page.locator('#status').innerText(),invalidWithoutGPU);
      assert.ok(!(await noAdapter.page.evaluate(()=>window.timer.phases)).some(p=>p.phase==='glmRead'));
      assert.deepEqual(noAdapter.modelRequests,[]);assert.deepEqual(noAdapter.external,[]);assert.deepEqual(noAdapter.errors,[]);
    } finally {await noAdapter.context.close();}
    assert.equal(modelRequests.length,0,'Model must only load after a user chooses it and starts OCR');
    await page.locator('#ocrStartBtn').click();
    await page.locator('#status.error').waitFor();
    const missing=await page.locator('#status').innerText();
    assert.match(missing,/GLM/);
    await page.locator('#glmPack').setInputFiles({name:'invalid.zip',mimeType:'application/zip',buffer:Buffer.from('wrong pack')});
    await page.locator('#ocrStartBtn').click();
    await page.locator('#status.error').waitFor();
    const wrong=await page.locator('#status').innerText();assert.match(wrong,/GLM/);assert.notEqual(wrong,missing);
    assert.equal(await page.locator('[data-save]').count(),0);
    await page.locator('#glmPack').setInputFiles(packs.glm);
    await page.locator('#glmPack').evaluate(input=>{
      const file=input.files[0], transfer=new DataTransfer();
      transfer.items.add(new File([Uint8Array.of(0),file.slice(1)],'altered-model.zip',{type:'application/zip'}));
      input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await page.locator('#ocrStartBtn').click();
    await page.locator('#status.error').waitFor();
    assert.equal(await page.locator('#status').innerText(),wrong,'Reject a modified pack of the correct size');
    assert.ok((await page.evaluate(()=>window.timer.phases)).some(x=>x.phase==='glmRead'));
    assert.equal(await page.locator('[data-save]').count(),0);
    await page.locator('#glmPack').setInputFiles(packs.glm);
    await page.evaluate(()=>{window.cancelDuringPack=true;});
    await page.locator('#ocrStartBtn').click();
    await page.waitForFunction(()=>window.cancelledPercent>0,null,{timeout:90000});
    await page.locator('#ocrStartBtn').waitFor();assert.match(await page.locator('#status').innerText(),/取消/);
    assert.equal(await page.locator('[data-save]').count(),0);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    const cancelledAtPercent=await page.evaluate(()=>window.cancelledPercent);
    return {warnings,invalidWithoutGPU,invalidPackWithoutAdapter:true,missing,wrong,sameSizeCorruptPackRejected:true,cancelledAtPercent,noModelDownloadOnSelection:true,pass:true};
  } finally {await context.close();}
}
let browser,server;
try {
  const version=JSON.parse(await readFile(path.join(root,'package.json'))).version;
  browser=await chromium.launch({args:gpuArgs,channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
  const report={suite:'glm-ocr-offline-handwriting-comparison',version,browser:browser.version(),
    host:{system:os.type(),osRelease:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model?.trim(),ramGiB:Math.round(os.totalmem()/1073741824)},
    sample:{fileSHA256:await sha(pdf),rows:sample.rows.map(r=>r.text),referenceCharacters:refCount,sources:metadata.origins.filter(s=>metadata.crops.some(c=>c.sourceId===s.id && c.name.startsWith('zh-'))).map(s=>s.source)},
    metric:'Character edit distance (insertions, deletions and substitutions); Unicode NFC, case-insensitive, all whitespace removed, variants and punctuation preserved. A small horizontal-writing sample from two writers. Accuracy on other handwriting has not been estimated.',
    timing:'Browser performance.now(), from the actual OCR button click to recognized text visible in preview. Each run starts in a new browser context and reloads its pack. beforePageSeconds includes input verification, data loading and model initialization. pageThroughPreviewSeconds includes rendering, OCR and searchable PDF creation. Downloads and installation excluded; OS file and driver caches may be warm.',
    packs:{},cases:[]};
  for(const mode of modes)report.packs[mode]={sha256:await sha(packs[mode]),bytes:(await stat(packs[mode])).size};
  const entries=[];
  if(!url)entries.push(pathToFileURL(path.join(root,'index.html')).href);
  if(url)entries.push(url);
  if(!url && !baselineOnly) {
    server=spawn(process.execPath,[path.join(root,'scripts/serve.mjs')],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
    const [line]=await once(server.stdout,'data');
    entries.push(line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/');
  }
  for(const entry of entries) {
    const disk=new URL(entry).protocol==='file:';
    const item={protocol:new URL(entry).protocol,offline:disk,runs:[]};
    if(!baselineOnly)item.guards=await safeguards(browser,entry);
    for(let i=0;i<(disk?repeats:1);i++){
      const order=i%2===0?modes:[...modes].reverse();
      for(const mode of order)item.runs.push(await benchmark(browser,entry,mode,i+1));
    }
    for(const mode of modes){
      const runs=item.runs.filter(r=>r.mode===mode);
      const mean=field=>sec(1000*runs.reduce((sum,r)=>sum+r[field],0)/runs.length);
      const rate=runs.reduce((sum,r)=>sum+r.edits,0)/(refCount*runs.length);
      item[mode]={runs:runs.length,errors:runs.map(r=>r.edits),referenceCharacters:refCount,
        characterErrorRate:rate,oneMinusCharacterErrorRate:1-rate,meanTotalSeconds:mean('totalSeconds'),
        meanBeforePageSeconds:mean('beforePageSeconds'),meanPageThroughPreviewSeconds:mean('pageThroughPreviewSeconds')};
    }
    item.pass=true;report.cases.push(item);
  }
  for(const mode of modes)assert.equal(await sha(packs[mode]),report.packs[mode].sha256,'Model ZIP changed during benchmark');
  report.pass=true;
  await writeFile(path.join(record?path.join(repo,'tests'):output,baselineOnly?'baseline.json':'glm-ocr-report.json'),JSON.stringify(report,null,2)+'\n');
} finally {
  await browser?.close();
  if(server && server.exitCode===null && !server.signalCode){const stopped=once(server,'close');server.kill();await stopped;}
}
