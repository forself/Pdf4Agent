/** End-to-end engine tests with real PDF and OCR engines in a local browser.
 * node tests/workflow.mjs [--handwriting] [--record]
 * --handwriting uses the PP model in dist/ and one local crop from handwriting-corpus.md.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {validatePlan} from '../js/workflow.js';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const plan=steps=>({version:1,steps});
const rename={type:'rename',pattern:'{name}'};
for (const bad of [
  null, {version:2,steps:[rename]}, plan([]),plan([rename,rename]),
  {version:1,steps:[rename],url:'not-a-source'},plan([{type:'unknown'}]),
  plan([{type:'ocr',password:'no'}]),plan([{type:'ocr',scale:0}]),
  plan([{type:'ocr',ocrMode:'handwriting',personalTerms:[]}]),
  plan([{type:'ocr',glmPack:'not-allowed'}]),plan([{type:'split',pages:1.1}]),
  plan([{type:'split',pages:1,keyword:'bad'}]),plan([{type:'split',keyword:'  '}]),
  plan([{type:'folder',pattern:'C:\\folder'}]),plan([{type:'rename',pattern:'../dir'}]),
  plan([{type:'rename',pattern:'{name'}]),plan([{type:'rename',pattern:'{unknown}'}]),
  plan([{type:'folder',pattern:'{field:}'}]),plan([{type:'extract',format:'zip'}]),
  plan([{type:'extract',template:{version:1,mode:'regions',fields:[]}}]),
  JSON.parse('{"version":1,"steps":[{"type":"split","pages":1,"__proto__":{}}]}')
]) assert.throws(()=>validatePlan(bad,'en'),{code:'VALIDATION_ERROR'});
const canonical=validatePlan(plan([{type:'ocr'},{type:'split',pages:2},{type:'extract'},rename,
  {type:'folder',keyword:'YES',pattern:'OK'}]));
assert.deepEqual(validatePlan(JSON.parse(JSON.stringify(canonical))),canonical);
console.log('PASS plan validation and round-trip');

const handwriting=process.argv.includes('--handwriting');
const server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:'0'},windowsHide:true});
let browser;
try {
  const [message]=await once(server.stdout,'data');
  const url=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome'});
  const context=await browser.newContext({serviceWorkers:'block'});
  const external=[],errors=[];
  await context.route(/^https?:/,route=>{
    if (new URL(route.request().url()).origin===url && route.request().method()==='GET') return route.continue();
    external.push(route.request().url());return route.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.locator('[data-flow=new]').click();
  await page.locator('#flowDialog[open]').waitFor();
  if (handwriting) {
    await page.evaluate(()=>{
      const input=document.createElement('input');
      input.type='file';input.id='pp-test';input.multiple=true;document.body.append(input);
    });
    await page.locator('#pp-test').setInputFiles(['output/handwriting-corpus/pangchisang-sector.pdf','dist/Pdf4Agent-handwriting.zip']);
  }
  const checks=await page.evaluate(async handwriting=>{
    const {runWorkflow}=await import('./js/workflow.js');
    const {PDFDocument}=window.PDFLib;
    const checks=[];
    function verify(condition,label,details='') {
      if (!condition) throw Error('Failed '+label+' '+JSON.stringify(details));
      checks.push(label);
    }
    const run=(files,steps,options={})=>runWorkflow({files,plan:{version:1,steps},locale:'en',...options});
    const doc=await PDFDocument.create();
    for (const title of ['Order Alpha','Sample','Order Beta','']) {
      const page=doc.addPage([400,140]);
      if (title) page.drawText(title,{x:42,y:70,size:24});
    }
    const source={name:'試算.pdf',bytes:await doc.save()};
    const firstLine={type:'rename',pattern:'{firstLine}'};
    const template={version:1,mode:'regions',fields:[{name:'Title',type:'text',page:1,x:0,y:0,width:1,height:1}]};
    const steps=[
      {type:'split',keyword:'Order '},{type:'extract',template,format:'all'},
      {type:'rename',pattern:'{name}-{part}-{Title}'},{type:'folder',pattern:'甲',keyword:'alpha',otherwise:'乙'}
    ];
    const previews=[],progress=[];
    const success=await run([source],steps,{
      onProgress:info=>progress.push(info.progress),
      onPreview:async info=>previews.push({type:info.type,count:(await PDFDocument.load(info.bytes)).getPageCount(),text:info.text})
    });
    verify(success.outputs.length===1 && !success.errors.length,'batch ZIP with no errors',success.errors);
    verify(progress.at(-1)===1 && progress.every((r,i)=>r>=0&&r<=1&&(!i||r>=progress[i-1])),'monotone progress');
    verify(previews.length===4&&previews.every(s=>s.count===2)&&previews[1].text.includes('Alpha'),'awaited previews');
    const zipped=await JSZip.loadAsync(success.outputs[0].bytes,{checkCRC32:true});
    const pdfs=['甲/試算-1-Order Alpha.pdf','乙/試算-2-Order Beta.pdf'];
    verify(success.entries.slice(0,2).join('|')===pdfs.join('|'),'keyword split and route',success.entries);
    verify((await PDFDocument.load(await zipped.file(pdfs[1]).async('uint8array'))).getPageCount()===2,'trailing blank retained');
    const rows=JSON.parse(await zipped.file('data.json').async('text'));
    verify(rows.length===2&&rows[1].Title==='Order Beta','structured regions on split PDF');
    verify((await zipped.file('data.csv').async('text')).includes('"Order Beta"'),'CSV');
    const book=await JSZip.loadAsync(await zipped.file('data.xlsx').async('uint8array'));
    verify((await book.file('xl/worksheets/sheet1.xml').async('text')).includes('Order Alpha'),'XLSX');
    const fixed=await run([source],[{type:'split',pages:3}]);
    verify(fixed.entries.join('|')==='試算-1.pdf|試算-2.pdf','fixed-size split');
    const noMatch=await run([source],[{type:'split',keyword:'Absent'},firstLine]);
    verify(noMatch.entries[0]==='Order Alpha.pdf'&&noMatch.warnings.length===1,'nonmatching keyword and first line');
    const formDoc=await PDFDocument.create();
    const formPage=formDoc.addPage();
    const field=formDoc.getForm().createTextField('name');
    field.setText('../Q:1');field.addToPage(formPage);
    const form=new File([await formDoc.save()],'A.pdf');
    const named=[{type:'extract',format:'json'},{type:'rename',pattern:'{field:name}'},{type:'folder',pattern:'NUL'}];
    const safe=await run([form,form],named);
    verify(safe.entries.join('|')==='_NUL/_Q_1.pdf|_NUL/_Q_1 (2).pdf|data.json','AcroForm, traversal and collisions',safe.entries);
    verify(safe.rows.length===2&&safe.rows[1].name==='../Q:1','field text preserved');
    const single={type:'rename',pattern:'{index}'};
    const mixed=await run([source,{name:'broken.pdf',bytes:new Uint8Array([1])},source],[single]);
    verify(mixed.entries.join('|')==='1.pdf|3.pdf'&&mixed.errors.length===1&&mixed.errors[0].index===1,'per-file isolation');
    const retry=await run([source],[single],{sourceIndices:[mixed.errors[0].index]});
    verify(retry.entries[0]==='2.pdf','retry with stable index');
    const failed=await run([source],[...steps.slice(0,2),{type:'rename',pattern:'{missing}'}]);
    verify(!failed.outputs.length&&!failed.rows.length&&failed.errors[0].step===2,'rollback on failure');
    const many=await PDFDocument.create();
    for (let i=0;i<501;i++) many.addPage([10,10]);
    const bounded=await run([{name:'large.pdf',bytes:await many.save()},source],[{type:'split'}]);
    verify(bounded.errors.length===1&&bounded.errors[0].index===0&&bounded.entries.length===4,'split limit and recovery');
    const aliased=await run(['a.pdf','Ａ.pdf','CON.pdf','..\\..\\a.pdf'].map(name=>({name,bytes:source.bytes})),
      [{type:'rename',pattern:'{name}'}]);
    verify(aliased.entries.join('|')==='a.pdf|A (2).pdf|_CON.pdf|_.._a.pdf','case-folded aliases, device names and path safety',aliased.entries);
    for (const phase of ['split','zip']) {
      const controller=new AbortController();
      let cancelled=false;
      try {
        await run([source],[{type:'split',pages:1}],{
          signal:controller.signal,onProgress:info=>{if(info.type===phase && info.progress>0)controller.abort();}
        });
      } catch (error) {cancelled=error.name==='AbortError';}
      verify(cancelled,'cancel during '+phase);
    }
    const scan=await PDFDocument.create();
    const canvas=document.createElement('canvas');
    canvas.width=960;canvas.height=160;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,960,160);
    ctx.fillStyle='black';ctx.font='bold 72px Arial';ctx.fillText('ORDER ALPHA',45,110);
    const stamp=await scan.embedPng(canvas.toDataURL());
    for (let i=0;i<2;i++) scan.addPage([480,80]).drawImage(stamp,{width:480,height:80});
    const ocr=await run([{name:'scan.pdf',bytes:await scan.save()}],[
      {type:'ocr',language:'eng',scale:2,layout:'line'},{type:'split',keyword:'ORDER'},
      {type:'extract',template,format:'json'},firstLine,{type:'folder',pattern:'scans'}
    ]);
    verify(ocr.rows.length===2&&ocr.rows.every(row=>/ORDER ALPHA/.test(row.Title))&&
      ocr.entries[0]==='scans/ORDER ALPHA.pdf','OCR before split and extract',ocr.errors);
    verify((await PDFDocument.load(source.bytes)).getPageCount()===4,'input bytes remain valid');
    if (handwriting) {
      const [input,pack]=document.querySelector('#pp-test').files;
      const pp=await run([input],[{type:'ocr',ocrMode:'handwriting'},firstLine],{handwritingPack:pack});
      verify(pp.entries[0]==='設計.pdf','corrected PP filename',pp.errors);
    }
    return checks;
  },handwriting);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS '+checks.length+' browser workflow checks, local GET only.');
  if (process.argv.includes('--record')) {
    const {version}=JSON.parse(await readFile('package.json'));
    await writeFile('tests/workflow-report.json',JSON.stringify({
      version,browser:browser.version(),handwriting,checks,external,errors,pass:true
    },null,2)+'\n');
  }
} finally {
  await browser?.close();
  server.kill();
}
