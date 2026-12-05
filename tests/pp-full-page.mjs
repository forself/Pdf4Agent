/** Run the shipped high-resolution worker on a full source form and on a
 * tilted control; private fields are never recorded in the report. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {openBrowserBench} from './handwriting-bench-helpers.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),file=name=>path.join(root,name);
const source=await readFile(file('js/handwriting-worker.js'),'utf8');
const preprocess=await readFile(file('js/handwriting-preprocess.js'),'utf8');
const corpus=JSON.parse(await readFile(file('output/handwriting-corpus/corpus.json'),'utf8'));
const ref=corpus.samples.find(r=>r.id==='chanyiuhung-occupation');
const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const report={browser:browser.version(),source:ref.writer,sourceSHA256:ref.sourceSHA256,page:ref.sourcePage,runs:[],requests:[]};
try {
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  await context.route(/^https?:\/\//,r=>{report.requests.push(r.request().url());return r.abort();});
  const page=await context.newPage();await page.goto(pathToFileURL(file('index.html')).href);
  await page.locator('[data-tool="ocr"]').first().waitFor();
  await page.addScriptTag({url:new URL('js/handwriting-pack-info.js',page.url()).href});
  await page.evaluate(()=>{const el=document.createElement('input');el.id='ablation-file';el.type='file';document.body.append(el);});
  const input=page.locator('#ablation-file');await input.setInputFiles(file('dist/Pdf4Agent-handwriting.zip'));
  const pin=await page.evaluate(()=>Pdf4AgentHandwritingPackInfo);
  // Record deskewed box coordinates alongside their final, inverse-mapped boxes.
  // The independent check uses the browser's affine matrix implementation.
  const patch=(str,old,replacement)=>{assert.equal(str.split(old).length,2);return str.replace(old,replacement);};
  let diagnostic=patch(source,'let rotation;','let rotation; const coordinates=[];');
  diagnostic=patch(diagnostic,'line.box = originalBox(line.box,rotation);','const before=line.box; line.box = originalBox(line.box,rotation); coordinates.push({before,after:line.box});');
  diagnostic=patch(diagnostic,'    return lines;','    self.postMessage({type:"benchDetected",boxes:{rotation,coordinates}}); return lines;');
  await openBrowserBench(page,{mode:'pp',source:preprocess+'\n'+diagnostic,pin});
  await input.setInputFiles(file('output/handwriting-corpus/'+ref.writer+'.pdf'));
  await page.evaluate(async number=>{
    const pdfjs=await Pdf4AgentFileEngines.pdfjs();
    diagnostic.pdf=await pdfjs.getDocument({data:new Uint8Array(await document.querySelector('#ablation-file').files[0].arrayBuffer()),
      isEvalSupported:false,...Pdf4AgentFileEngines.pdfOptions}).promise;
    diagnostic.page=await diagnostic.pdf.getPage(number);
  },ref.sourcePage);
  for(const [scale,tilt] of [[1.5,0],[3,0],[3,4]]) {
    const result=await page.evaluate(async({scale,tilt})=>{
      const t0=performance.now(), v=diagnostic.page.getViewport({scale}), c=document.createElement('canvas');
      c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);
      const ctx=c.getContext('2d',{willReadFrequently:true,alpha:false});
      await diagnostic.page.render({viewport:v,canvasContext:ctx,background:'rgb(255,255,255)'}).promise;
      let target=c;
      if(tilt) {
        target=document.createElement('canvas');target.width=c.width;target.height=c.height;
        const g=target.getContext('2d',{willReadFrequently:true,alpha:false});
        g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.translate(c.width/2,c.height/2);g.rotate(tilt*Math.PI/180);g.drawImage(c,-c.width/2,-c.height/2);
      }
      const {data}=target.getContext('2d').getImageData(0,0,c.width,c.height), rendered=performance.now();
      const {lines,detectedBoxes:{rotation,coordinates}}=await diagnostic.send({type:'page',scale,rgba:data,width:c.width,height:c.height},[data.buffer]);
      const done=performance.now();
      if(!lines.length||!coordinates.length)throw Error('Blank full page');
      let worst=0;
      for(const {before,after} of coordinates) {
        if(after[0]<0||after[1]<0||after[2]>c.width||after[3]>c.height)throw Error('Box lies outside input');
        if(!rotation)continue;
        const {rw,rh,w,h,degrees}=rotation;
        const inv=new DOMMatrix().translate(rw/2,rh/2).rotate(-degrees).translate(-w/2,-h/2).inverse();
        const pts=[before[0],before[2]].flatMap(x=>[before[1],before[3]].map(y=>inv.transformPoint({x,y})));
        const expected=[Math.max(0,Math.min(...pts.map(p=>p.x))),Math.max(0,Math.min(...pts.map(p=>p.y))),
          Math.min(w,Math.max(...pts.map(p=>p.x))),Math.min(h,Math.max(...pts.map(p=>p.y)))];
        worst=Math.max(worst,...expected.map((value,i)=>Math.abs(value-after[i])));
      }
      return {scale,addedTilt:tilt,estimatedDegrees:rotation?.degrees||0,width:c.width,height:c.height,recognizedBoxes:lines.length,
        checkedBoxes:coordinates.length,worstPixelRounding:+worst.toFixed(4),seconds:+((done-t0)/1000).toFixed(3),renderSeconds:+((rendered-t0)/1000).toFixed(3)};
    },{scale,tilt});
    assert.ok(result.worstPixelRounding<=1.0001);
    if(tilt)assert.ok(Math.abs(result.estimatedDegrees-tilt)<=2,'The synthetic tilted full form did not deskew');
    report.runs.push(result);console.log(JSON.stringify(result));
  }
  assert.deepEqual(report.requests,[]);report.pass=true;
  await writeFile(file('tests/pp-full-page-report.json'),JSON.stringify(report,null,2)+'\n');
} finally {await browser.close();}
