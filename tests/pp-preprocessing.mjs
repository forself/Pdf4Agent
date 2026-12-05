/** Rebuild the two handwriting corpora (tests/handwriting-corpus.md), then
 * node tests/pp-preprocessing.mjs. Requires Git history at v1.8.1 and the PP ZIP.
 * Run in one quiet browser, serially. The treatment never receives labels.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {normalized,editDistance,openBrowserBench} from './handwriting-bench-helpers.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const resolve=p=>path.join(root,p);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const worker=execFileSync('git',['show','2b1c9836fdefddd442bf70e03ab4fcd5f57c4609:js/handwriting-worker.js'],{cwd:root,encoding:'utf8'});
const candidate=await readFile(resolve('js/handwriting-preprocess.js'),'utf8');
const treatmentNames=['none','grid','deskew','both'];
const cases=[1,1.5,2,3].flatMap(scale=>treatmentNames.map(treatment=>({scale,treatment})));
assert.equal(hash(worker),'8b65697a36be5c522c5af4f97c007e830a4234a60499204ebafb1e7bcca30ffa');
// The benchmark injects only a pixel transform and diagnostics into the
// pinned worker. Detection, decoding and ordering are exactly as released.
const hook='    const boxes=await detect(canvas);';
assert.equal(worker.split(hook).length,2);
const source=candidate+'\n'+worker
  .replace('readPage({rgba,width,height})','readPage({rgba,width,height,treatment})')
  .replace('const canvas=new OffscreenCanvas(width,height);','let canvas=new OffscreenCanvas(width,height);')
  .replace(hook,'const prep=ppPreprocess(canvas,treatment);canvas=prep.canvas;'+
    'self.postMessage({type:"benchDetected",boxes:{angle:prep.rotation?.degrees??0,removedPixels:prep.removed}});\n'+hook);
const files=['output/handwriting-corpus/corpus.json','output/handwriting-corpus-external/corpus.json'];
const samples=[], corpora={};
for(const file of files) {
  const bytes=await readFile(resolve(file));corpora[file]=hash(bytes);
  for(const s of JSON.parse(bytes).samples){
    const pdf=resolve(path.join(path.dirname(file),s.pdf));
    samples.push({...s,pdf,pdfSHA256:hash(await readFile(pdf))});
  }
}
const previousStudy=JSON.parse(await readFile(resolve('tests/handwriting-ablation-report.json'),'utf8'));
const pin=previousStudy.modelPackSHA256.pp;
for(const [split,n] of [['dev',7],['holdout',10],['external',1]])assert.equal(samples.filter(s=>s.split===split).length,n);
const out=resolve(process.argv[2]||'tests/pp-preprocessing-report.json');
const browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const report={browser:browser.version(),cpu:os.cpus()[0].model.trim(),corpusSHA256:corpora,workerSHA256:hash(worker),candidateSHA256:hash(candidate),
  modelSHA256:pin,method:'Offline file://. Cold per-crop PDF document open and warm single-threaded WASM worker. Timed samples exclude document open, pack verification, worker startup, overlay and export. Each measurement includes PDF.js viewport/raster, pixel transfer, JavaScript preprocessing, PP detection and recognition. Two passes per crop, opposing order. First-position offset rotates by crop; whole experiment is serial. Split timings add per-crop means of the two runs. CER counts NFC code points with whitespace removed; punctuation and traditional/simplified differences count. Ruling removal erases continuous thin horizontal/vertical strokes, preserving crossings with thicker ink. Deskew tests projection profiles from -6 to +6 degrees, then rotates confident estimates on a white expanded canvas. Combined treatment deskews before removing rules.',
  selection:'Freeze candidates, choose minimum total development edits. Ties prefer fewer operations, then lower resolution, then treatment name. Consider deployment only if the selected configuration also reduces edits on the same four previously reported holdout filers vs 1.5x none. External chalkboard is a separate check.',
  network:[],samples:[],runs:[],summary:[]};
const save=()=>writeFile(out,JSON.stringify(report,null,2)+'\n');
try {
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  await context.route(/^https?:\/\//,route=>{report.network.push(route.request().url());return route.abort();});
  const page=await context.newPage();
  await page.goto(pathToFileURL(resolve('index.html')).href);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.locator('[data-tool="ocr"]').first().waitFor();
  await page.addScriptTag({url:new URL('js/handwriting-pack-info.js',page.url()).href});
  await page.evaluate(()=>{const el=document.createElement('input');el.type='file';el.id='ablation-file';document.body.append(el);});
  const input=page.locator('#ablation-file'), info=await page.evaluate(()=>Pdf4AgentHandwritingPackInfo);
  assert.equal(info.sha256,pin);
  await input.setInputFiles(resolve('dist/Pdf4Agent-handwriting.zip'));
  await openBrowserBench(page,{mode:'pp',pin:info,source});
  // Positive controls verify both transforms can activate, even in a corpus
  // with only a few straight lines. Exclude these generated pixels from CER.
  await page.addScriptTag({url:new URL('js/handwriting-preprocess.js',page.url()).href});
  report.positiveControls=await page.evaluate(()=>{
    const c=new OffscreenCanvas(400,240), ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='white';ctx.fillRect(0,0,400,240);ctx.translate(200,120);ctx.rotate(4*Math.PI/180);ctx.strokeStyle='black';
    for(const y of [-70,-25,20,65]) {ctx.beginPath();ctx.moveTo(-170,y);ctx.lineTo(170,y);ctx.stroke();}
    const tilted=ppPreprocess(c,'deskew');
    const g=new OffscreenCanvas(400,240), p=g.getContext('2d',{willReadFrequently:true});
    p.fillStyle='white';p.fillRect(0,0,400,240);p.fillStyle='black';p.fillRect(0,80,400,1);p.fillRect(100,0,1,240);
    const cleaned=ppPreprocess(g,'grid');
    return {inputSlopeDegrees:4,estimatedSlopeDegrees:tilted.rotation?.degrees??0,
      testGridPixels:639,removedGridPixels:cleaned.removed};
  });
  assert.ok(Math.abs(report.positiveControls.estimatedSlopeDegrees-4)<=1);
  assert.ok(report.positiveControls.removedGridPixels>=600);
  async function openSample(sample) {
    await input.setInputFiles(sample.pdf);
    return page.evaluate(async()=>{
      const pdfjs=await Pdf4AgentFileEngines.pdfjs();
      const bytes=await document.querySelector('#ablation-file').files[0].arrayBuffer();
      diagnostic.pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,...Pdf4AgentFileEngines.pdfOptions}).promise;
      diagnostic.page=await diagnostic.pdf.getPage(1);
      return diagnostic.pdf.numPages;
    });
  }
  async function measure(settings) {
    return page.evaluate(async({scale,treatment})=>{
      const start=performance.now();
      const view=diagnostic.page.getViewport({scale}), canvas=document.createElement('canvas');
      canvas.width=Math.ceil(view.width); canvas.height=Math.ceil(view.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
      await diagnostic.page.render({viewport:view,canvasContext:ctx,background:'rgb(255,255,255)'}).promise;
      const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),afterRender=performance.now();
      const result=await diagnostic.send({type:'page',treatment,rgba:data,width:canvas.width,height:canvas.height},[data.buffer]);
      const stop=performance.now(); canvas.width=canvas.height=1;
      return {text:result.lines.map(line=>line.text).join('\n'),...result.detectedBoxes,
        seconds:(stop-start)/1000,renderSeconds:(afterRender-start)/1000};
    },settings);
  }
  const warm=samples.find(s=>s.split==='dev');
  await openSample(warm);await measure({scale:1.5,treatment:'none'});await page.evaluate(()=>diagnostic.pdf.destroy());
  for(const split of ['dev','holdout','external']) {
    for(const sample of samples.filter(s=>s.split===split)){
      const reference=sample.rows.map(r=>r.text).join('\n'),chars=normalized(reference).length;
      report.samples.push({id:sample.id,writer:sample.writer,split,reference,chars,sha256:sample.pdfSHA256});
      assert.equal(await openSample(sample),1);
      const offset=report.samples.length*5%cases.length;
      const order=cases.slice(offset).concat(cases.slice(0,offset));
      const results=new Map();
      for(const settings of [...order,...order.toReversed()]) {
        const result=await measure(settings), key=settings.scale+':'+settings.treatment, old=results.get(key);
        if(old) {
          for(const name of ['text','angle','removedPixels'])assert.equal(result[name],old[name],sample.id+' '+key);
          old.seconds.push(+result.seconds.toFixed(4));old.renderSeconds.push(+result.renderSeconds.toFixed(4));
        } else {
          results.set(key,{sample:sample.id,...settings,text:result.text,edits:editDistance(reference,result.text),
            angle:result.angle,removedPixels:result.removedPixels,seconds:[+result.seconds.toFixed(4)],renderSeconds:[+result.renderSeconds.toFixed(4)]});
        }
      }
      report.runs.push(...results.values());await page.evaluate(()=>diagnostic.pdf.destroy());
      await save();console.log(split,sample.id,'complete');
    }
    const group=report.samples.filter(s=>s.split===split);
    const summary=cases.map(({scale,treatment})=>{
      const rows=report.runs.filter(r=>group.some(s=>s.id===r.sample)&&r.scale===scale&&r.treatment===treatment);
      return {split,scale,treatment,chars:group.reduce((n,s)=>n+s.chars,0),edits:rows.reduce((n,r)=>n+r.edits,0),
        seconds:+rows.reduce((n,r)=>n+(r.seconds[0]+r.seconds[1])/2,0).toFixed(3),
        deskewed:rows.filter(r=>r.angle!==0).length,deRuled:rows.filter(r=>r.removedPixels>0).length};
    });
    const operations=t=>t==='none'?0:t==='both'?2:1;
    if(split==='dev')report.frozenSelection={...summary.toSorted((a,b)=>a.edits-b.edits||
      operations(a.treatment)-operations(b.treatment)||a.scale-b.scale||a.treatment.localeCompare(b.treatment))[0]};
    report.summary.push(...summary);await save();console.table(summary);
  }
  const shared=previousStudy.runs.filter(r=>r.mode==='pp'&&r.crop==='auto');
  for (const r of shared) {
    const now=report.runs.find(x=>x.sample===r.sample&&x.scale===r.scale&&x.treatment==='none');
    assert.equal(now.text,r.lines.map(l=>l.text).join('\n'),r.sample);
    assert.equal(now.edits,r.edits,r.sample);
  }
  assert.equal(shared.length,52);
  assert.deepEqual(report.network,[]);report.pass=true;await save();
} finally {await browser.close();}
