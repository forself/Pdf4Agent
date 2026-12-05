/** Controlled handwriting experiment. Requires the two original offline model packs.
 * node tests/handwriting-ablation.mjs --corpus output/handwriting-corpus/corpus.json --split dev
 * --root points to an extracted toolkit; --glm-worker can specify another source to compare.
 * A test-only branch bypasses automatic detection when measuring annotated crops.
 * Recognition uses the original worker functions and never receives the transcription.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir, rename} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo=fileURLToPath(new URL('../',import.meta.url));
function option(name, fallback) {
  const i=process.argv.indexOf('--'+name);
  return i<0 ? fallback : process.argv[i+1];
}
const root=path.resolve(option('root',repo)), corpusFile=path.resolve(option('corpus','output/handwriting-corpus/corpus.json'));
const split=option('split','dev'), modes=option('models','pp,glm').split(',');
const scales=option('scales','1,1.5,3').split(',').map(Number);
const crops=option('crops','auto,oracle').split(',');
assert.ok(modes.every(m=>m==='pp'||m==='glm')&&crops.every(c=>['auto','oracle','page'].includes(c)));
assert.ok(scales.every(s=>Number.isFinite(s)&&s>=0.5&&s<=3));
const variant=option('variant','release');
const out=path.resolve(option('out','output/handwriting-ablation/'+split+'-'+variant+'.json'));
const resume=option('resume') ? JSON.parse(await readFile(path.resolve(option('resume')),'utf8')) : null;
const corpusBytes=await readFile(corpusFile);
const {samples}=JSON.parse(corpusBytes);
const subset=samples.filter(s=>s.split===split && (!option('id')||s.id===option('id')));
assert.ok(subset.length>0);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function normalized(text) { return Array.from(text.normalize('NFC').replace(/\s/gu,'')); }
function editDistance(ref,hyp) {
  const a=normalized(ref), b=normalized(hyp); let row=b.map((_,i)=>i+1);
  row.unshift(0);
  for(const c of a) {
    const next=[row[0]+1];
    for(let i=0;i<b.length;i++) next.push(Math.min(row[i]+Number(c!==b[i]),row[i+1]+1,next[i]+1));
    row=next;
  }
  return row.at(-1);
}

// Capture all detector boxes before recognition, including boxes that read as empty.
// For oracle runs the ONLY model input difference is the source box.
function experimentSource(mode,source) {
  const insertion='  self.onmessage=';
  assert.equal(source.split(insertion).length,2,'Worker entry point changed; review diagnostic hooks');
  const glm=mode==='glm';
  const handler='  self.addEventListener("message",async ({data})=>{'+
    'if(data.type!=="benchOracle" && data.type!=="benchWhole")return;try{'+
    'const canvas=new OffscreenCanvas(data.width,data.height);'+
    'canvas.getContext("2d").putImageData(new ImageData(data.rgba,data.width,data.height),0,0); const lines=[];'+
    (glm ? 'if(data.type==="benchWhole"){'+
      'const image=new library.RawImage(data.rgba,data.width,data.height,4).rgb(), inputs=await processor(prompt,image);'+
      'let ids,out;try{ids=await model.generate({...inputs,do_sample:false,max_new_tokens:768});'+
      'out=ids.slice(null,[inputs.input_ids.dims.at(-1),null]);if(out.dims.at(-1)>=768)throw Error("Whole-page token limit");'+
      'lines.push({text:processor.batch_decode(out,{skip_special_tokens:true})[0].trim(),box:[0,0,data.width,data.height]});'+
      '}finally{for(const v of [out,ids,...Object.values(inputs)])v?.dispose?.();}'+
      '}else{for(const box of data.boxes)lines.push({box,text:await recognize(canvas,box)});}' :
      'for(const box of data.boxes)lines.push(await recognize(canvas,box));')+
    'self.postMessage({type:"result",lines});}catch(error){self.postMessage({type:"error",message:error.message});}});\n';
  let altered=source.replace(insertion,handler+insertion);
  // Instrument detection without changing its ordering, crop, or recognized output.
  // Alternative layout implementations can omit this marker; their returned
  // nonempty regions then remain available in the per-line results.
  const assignment=glm ? 'const boxes=textBands(image,width,height),lines=[];' : 'const boxes=await detect(canvas);';
  altered=altered.replace(assignment,assignment+'self.postMessage({type:"benchDetected",boxes});');
  const start='pending=pending.then(async()=>{';
  assert.equal(altered.split(start).length,2);
  return altered.replace(start,'if(data.type==="benchOracle" || data.type==="benchWhole")return;'+start);
}

async function openBrowserBench(page,{mode,source,pin}) {
  await page.evaluate(async ({mode,source,pin})=>{
    const report=()=>{}, t=s=>s;
    const pack=document.querySelector('#ablation-file').files[0];
    let parts, arrays;
    if(mode==='glm') {
      const files=await globalThis.Pdf4AgentGlmPack.read(pack,undefined,t,report);
      parts={files};arrays=Object.values(files);
    } else {
      const data=await pack.arrayBuffer();
      const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
      if(hex!==pin.sha256)throw Error('Wrong PP model ZIP');
      const archive=await JSZip.loadAsync(data), partsByName={};
      for(const [name,file] of Object.entries(pin.files))partsByName[name]=await archive.file(file).async('uint8array');
      const {ortJS,wasmLoader,wasmBinary,...models}=partsByName;
      parts={runtime:{ortJS,wasmLoader,wasmBinary},models};arrays=Object.values(partsByName);
    }
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    const worker=new Worker(url);
    function send(message, transfers) {
      return new Promise((resolve,reject)=>{
        let detectedBoxes;
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=({data})=>{
          if(data.type==='benchDetected')detectedBoxes=data.boxes;
          else if(data.type==='ready'||data.type==='result')resolve({...data,detectedBoxes});
          else if(data.type==='error')reject(Error(data.message));
        };
        worker.postMessage(message,transfers);
      });
    }
    await send({type:'init',...parts},Array.from(new Set(arrays.map(v=>v.buffer))));
    globalThis.diagnostic={send,stop(){worker.terminate();URL.revokeObjectURL(url);}};
  },{mode,source,pin});
}
async function render(page,scale) {
  return page.evaluate(async scale=>{
    const doc=globalThis.diagnostic.pdf, p=await doc.getPage(1), view=p.getViewport({scale});
    const canvas=document.createElement('canvas'); canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
    if(canvas.width*canvas.height>16e6)throw Error('Page exceeds toolkit pixel limit');
    const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
    await p.render({viewport:view,canvasContext:ctx,background:'rgb(255,255,255)'}).promise;
    globalThis.diagnostic.pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    canvas.width=canvas.height=1;
    return {width:Math.ceil(view.width),height:Math.ceil(view.height)};
  },scale);
}
async function measure(page,crop,boxes) {
  return page.evaluate(async ({crop,boxes})=>{
    const {pixels,send}=globalThis.diagnostic;
    const rgba=pixels.data.slice(), start=performance.now();
    try {
      const {lines,detectedBoxes}=await send({type:crop==='auto'?'page':crop==='oracle'?'benchOracle':'benchWhole',
        rgba,width:pixels.width,height:pixels.height,boxes:crop==='oracle'?boxes:undefined},[rgba.buffer]);
      return {seconds:Math.round(performance.now()-start)/1000,...(detectedBoxes&&{detectedBoxes}),
        lines:lines.map(({box,text})=>({box,text}))};
    } catch(error) {
      if (!/token limit/i.test(error.message))throw error;
      return {seconds:Math.round(performance.now()-start)/1000,lines:[],failure:error.message};
    }
  },{crop,boxes});
}
async function save(report) {
  const tmp=out+'.tmp';
  await mkdir(path.dirname(out),{recursive:true});
  await writeFile(tmp,JSON.stringify(report,null,2)+'\n');
  await rename(tmp,out);
}
const browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const context=await browser.newContext({offline:true,serviceWorkers:'block'});
const network=[];
await context.route(/^https?:\/\//,route=>{network.push(route.request().url());return route.abort();});
const page=await context.newPage();
const report={method:'Native file:// PDF.js page rendering, unmodified installed model packs, one warm worker per model. Wall time from worker message to line results, excluding initialization, PDF rendering and export. Character edit distance on NFC text with whitespace removed; case, punctuation and character forms retained.',
  browser:browser.version(),cpu:os.cpus()[0]?.model?.trim(),corpusSHA256:hash(corpusBytes),split,variant,
  scales,crops,modelPacks:{},workerHashes:{},runs:[],networkRequests:network};
try {
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.locator('[data-tool="ocr"]').first().waitFor();
  for(const name of ['js/glm-pack-info.js','js/glm-pack.js','js/handwriting-pack-info.js'])
    await page.addScriptTag({url:new URL(name,page.url()).href});
  await page.evaluate(()=>{
    const input=document.createElement('input');input.type='file'; input.id='ablation-file';document.body.append(input);
  });
  const input=page.locator('#ablation-file');
  for(const mode of modes) {
    const file=mode==='glm'?'glm-worker.js':'handwriting-worker.js';
    const workerFile=mode==='glm'?path.resolve(option('glm-worker',path.join(root,'js',file))):path.join(root,'js',file);
    const source=await readFile(workerFile,'utf8');
    report.workerHashes[mode]=hash(source);
    const pin=await page.evaluate(mode=>(mode==='glm'?Pdf4AgentGlmPackInfo:Pdf4AgentHandwritingPackInfo),mode);
    report.modelPacks[mode]=pin.sha256;
    await input.setInputFiles(path.resolve(option(mode+'-pack',path.join(repo,'dist',mode==='glm'?'Pdf4Agent-glm-ocr.zip':'Pdf4Agent-handwriting.zip'))));
    await openBrowserBench(page,{mode,source:experimentSource(mode,source),pin});
    for(const [index,sample] of subset.entries()) {
      const pdf=path.resolve(path.dirname(corpusFile),sample.pdf);
      const reference=sample.rows.map(r=>r.text).join('\n'),refChars=normalized(reference).length;
      const sourceSHA256=hash(await readFile(pdf));
      await input.setInputFiles(pdf);
      const size=await page.evaluate(async()=>{
        const pdfjs=await Pdf4AgentFileEngines.pdfjs();
        const source=await pdfjs.getDocument({data:new Uint8Array(await document.querySelector('#ablation-file').files[0].arrayBuffer()),
          isEvalSupported:false,...Pdf4AgentFileEngines.pdfOptions}).promise;
        if(source.numPages!==1)throw Error('Each evaluation input must be a single page');
        globalThis.diagnostic.pdf=source;
        const p=await source.getPage(1), view=p.getViewport({scale:1});
        return {width:view.width,height:view.height};
      });
      if(Math.abs(size.width-sample.width)>0.02||Math.abs(size.height-sample.height)>0.02)throw Error('Annotation/page dimensions differ for '+sample.id);
      for(const scale of scales) {
        const {width,height}=await render(page,scale);
        const boxes=sample.rows.map(r=>r.box.map((v,i)=>Math.max(0,Math.min(i%2?height:width,(i<2?Math.floor:Math.ceil)(v*scale)))));
        for(const crop of crops) {
          if(crop==='page' && (mode!=='glm'||split!=='dev'||scale!==1.5)) continue;
          const previous=resume?.browser===report.browser && resume.split===split && resume.variant===variant &&
            resume.workerHashes[mode]===report.workerHashes[mode] && resume.modelPacks[mode]===report.modelPacks[mode] &&
            resume.runs.find(r=>r.sample===sample.id && r.mode===mode && r.scale===scale && r.crop===crop &&
              r.sourceSHA256===sourceSHA256 && r.writer===sample.writer && r.reference===reference &&
              JSON.stringify(r.referenceBoxes)===JSON.stringify(boxes));
          if(previous) { report.runs.push(previous); await save(report); continue; }
          const result=await measure(page,crop,boxes);
          const measured=result.lines.map(x=>x.text).join('\n');
          const run={sample:sample.id,writer:sample.writer,split,mode,variant:mode==='pp'?'release':variant,scale,crop,sourceSHA256,reference,referenceBoxes:boxes,
            refChars,edits:editDistance(reference,measured),...result};
          report.runs.push(run);
          console.log([index+1,subset.length,mode,variant,sample.id,scale,crop,run.edits+'/'+refChars,run.seconds+'s'].join(' '));
          await save(report);
        }
      }
      await page.evaluate(()=>globalThis.diagnostic.pdf.destroy());
    }
    await page.evaluate(()=>globalThis.diagnostic.stop());
  }
  assert.deepEqual(network,[]);
  report.pass=true;
  await save(report);
} finally {await browser.close();}
