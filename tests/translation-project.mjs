// node tests/translation-project.mjs [chrome|msedge] [extracted root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({stdin:{resolveDir:root,contents:[
  'export {saveProject,loadProject} from "./js/translation-project.js";',
  'export {readLayout,preservePdf} from "./js/translation-layout.js";'
].join('\n')},bundle:true,format:'iife',write:false,globalName:'projectTest'}).outputFiles[0].text;

async function exercise(){
  const {saveProject,loadProject,readLayout,preservePdf}=globalThis.projectTest;
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  let rejected=0;
  async function reject(task,label,expected='project'){
    try{await task();}catch(error){
      check(error.message===expected||error.name===expected,label+' unexpected '+error.message);
      rejected++;return;
    }
    throw Error(label+' accepted');
  }
  const asFile=bytes=>new File([bytes],'user.p4a',{type:'application/zip'});
  const from='en',to='zh-Hant';
  const library=[
    {kind:'term',from,to,source:'Library',target:'圖書館',previous:'文庫'},
    {kind:'memory',from,to,source:'Sunny weather.',target:'晴天。'}
  ];
  const blank={from,to,ocrEnabled:true,bilingual:false,translated:false,preserve:false,
    index:0,block:0,pages:[{page:1,source:'typed document\n日本語',ocr:false}],library};
  const plain=await saveProject({...blank,pack:new Blob(['model']),sessionSecret:'secret'});
  const round=await loadProject(asFile(plain.bytes));
  check(plain.name.endsWith('.p4a')&&round.pages[0].source===blank.pages[0].source&&!round.translated&&
    round.file===null&&round.other===null&&round.library[0].previous==='文庫','plain text draft');
  const simple=await JSZip.loadAsync(plain.bytes,{checkCRC32:true});
  check(Object.keys(simple.files).length===2&&!(await simple.file('project.json').async('string')).includes('secret'),'plain allowlist');
  const doc=await PDFLib.PDFDocument.create();
  const font=await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const native=doc.addPage([500,500]);
  native.setCropBox(10,15,460,455);
  native.drawText('Library',{x:50,y:369,size:22,font});
  native.drawText('Keep this original.',{x:50,y:299,size:16,font});
  const scan=doc.addPage([500,500]);
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=canvas.height=1500;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1500,1500);
  ctx.fillStyle='#111';ctx.font='56px Arial';ctx.fillText('Today is a sunny day.',90,220);
  scan.drawImage(await doc.embedPng(canvas.toDataURL()),{x:0,y:0,width:500,height:500});
  const file=new File([await doc.save()],'圖書館.pdf',{type:'application/pdf'});
  const {bytes:original,pages}=await readLayout(file,{source:from,ocr:true});
  check(pages[0].blocks.length===2&&pages[1].ocr&&pages[1].blocks[0]?.text==='Today is a sunny day.','real native and scan OCR');
  const [first,second]=pages;
  const history=[{page:0,blocks:first.blocks.slice()}];
  first.blocks=first.blocks.slice();
  first.blocks[0]={...first.blocks[0],edited:true,originalText:'Library',source:'Library!',translation:'圖書館',pivot:'Library',
    placement:{dx:20,dy:10,size:16},ocrText:'Library?',confidence:83,ocrReviewed:true};
  first.blocks[1].keep=true;
  first.blocks.push({manual:true,x:45,y:125,width:130,height:38,background:[255,255,255],complex:true,
    originalText:'',source:'Manual',translation:'手動',pivot:null,placement:{dx:5,dy:-10,size:18},edited:true});
  second.blocks[0].translation='晴天';
  const other={index:1,block:0,preserve:false,translated:true,pages:[
    {page:1,source:'Original',translation:'原稿',edited:true,ocr:false},
    {page:2,source:'Sun',translation:'太陽',ocr:true}
  ]};
  const state={...blank,preserve:true,translated:true,file,original,other,pages,history,block:2};
  const progress=[];
  const full=await saveProject(state,{onProgress:n=>progress.push(n)});
  check(progress[0]===0&&progress.at(-1)===1,'save progress');
  const content=await JSZip.loadAsync(full.bytes);
  const project=JSON.parse(await content.file('project.json').async('string'));
  check(Object.keys(content.files).sort().join(',')==='manifest.json,original.pdf,project.json','members');
  check(!JSON.stringify(project).includes('"plan"')&&!JSON.stringify(project).includes('"groups"'),'no operators');
  check((await content.file('original.pdf').async('uint8array')).every((byte,i)=>byte===original[i]),'original PDF bytes');
  const loadProgress=[];
  const loaded=await loadProject(asFile(full.bytes),{onProgress:n=>loadProgress.push(n)});
  check(loadProgress[0]===0&&loadProgress.at(-1)===1&&loadProgress.every((v,i)=>!i||v>=loadProgress[i-1]),'load progress');
  check(loaded.file.name===file.name&&loaded.file.type==='application/pdf'&&loaded.original.length===original.length,'source document');
  check(loaded.pages[0].plan.digest===first.plan.digest&&loaded.pages[0].view[0]===10&&loaded.pages[0].view[1]===15,'rebuilt native plan');
  check(loaded.pages[0].blocks[0].ocrReviewed&&loaded.pages[0].blocks[0].pivot==='Library'&&
    loaded.pages[0].blocks[1].keep&&loaded.pages[0].blocks[2].manual&&loaded.block===2&&
    loaded.pages[1].blocks[0].text===second.blocks[0].text,'layout settings');
  check(loaded.history[0].blocks.length===2&&!loaded.history[0].blocks[0].edited&&
    loaded.other.pages[1].translation==='太陽'&&loaded.other.index===1&&loaded.library.length===2,'library, undo and alternative mode');
  const repeated=await saveProject(loaded);
  check(repeated.bytes.length===full.bytes.length,'repeat save retains compact history');
  const before=await preservePdf(pages,{target:to,original});
  const after=await preservePdf(loaded.pages,{target:to,original:loaded.original});
  check(before.report.changed===3&&JSON.stringify(before.report)===JSON.stringify(after.report),'geometry parity');
  for(const i of [0,1]){
    const renders=await Promise.all([before,after].map(pdf=>PDFTools.thumbnail(pdf.bytes,i,1.25)));
    check(renders[0].url===renders[1].url,'rendered PDF parity '+i);
  }
  const swapped=await loadProject(await saveProject({...blank,...other,file,other:state}));
  check(swapped.other.original.length===original.length&&swapped.other.history.length===1,'layout saved as alternative');
  const only=await loadProject(await saveProject({...blank,...other,file}));
  check(only.file.size===file.size&&only.pages.length===2,'reflow with PDF only');

  async function altered(change,restamp=true){
    const zip=await JSZip.loadAsync(full.bytes);
    const data=structuredClone(project);
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    change(data,manifest,zip);
    const body=new TextEncoder().encode(JSON.stringify(data));
    if(restamp)manifest.project={size:body.length,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body)),n=>n.toString(16).padStart(2,'0')).join('')};
    zip.file('manifest.json',JSON.stringify(manifest));
    zip.file('project.json',body);
    return loadProject(asFile(await zip.generateAsync({type:'uint8array'})));
  }
  await reject(()=>altered(x=>x.from='ja',false),'stale digest');
  await reject(()=>altered((d,m)=>m.version=2),'unknown version');
  await reject(()=>altered(d=>d.name='../source.pdf'),'unsafe path');
  await reject(()=>altered((d,m,z)=>z.file('unknown.js','x')),'extra entry');
  await reject(()=>altered((d,m,z)=>z.file('original.pdf','changed')),'changed PDF');
  await reject(()=>altered(x=>x.main.records[0].groups=[99]),'operator data');
  await reject(()=>altered(x=>x.main.pages[0].blocks.reverse()),'misaligned native text');
  await reject(()=>altered(x=>x.main.pages[0].blocks[1]=0),'duplicate block');
  const flags=plain.bytes.slice();flags[8]=8;
  await reject(()=>loadProject({bytes:flags}),'inconsistent compression marker');
  await reject(()=>altered(x=>x.main.pages[0].plan={}), 'forged plan');
  await reject(()=>altered(x=>x.main.pages[0].blocks[0]=999999),'unknown block');
  await reject(()=>altered(x=>x.main.records[2].x=-10),'manual region outside PDF');
  await reject(()=>altered(x=>x.main.records[2].placement.size=-1),'invalid size');
  await reject(()=>altered(x=>x.main.history[0].page=50),'history page');
  await reject(()=>altered(x=>x.main.index=-1),'current page');
  await reject(()=>altered(x=>x.library[0].kind='unknown'),'invalid library');
  await reject(()=>loadProject({bytes:plain.bytes.slice(0,-1)}),'truncated ZIP');
  await reject(async()=>loadProject({bytes:await simple.generateAsync({type:'uint8array',compression:'DEFLATE'})}),'compressed ZIP');
  await reject(()=>loadProject({size:100*1024*1024}),'archive limit','limit');
  await reject(()=>saveProject({...blank,pages:Array(201).fill(blank.pages[0])}),'pages limit','limit');
  for(const fn of [saveProject,loadProject]){
    const controller=new AbortController();
    await reject(()=>fn(fn===loadProject?full:state,{signal:controller.signal,onProgress:n=>{if(n>0)controller.abort();}}),'abort','AbortError');
  }
  return {bytes:full.bytes.length,rejected,renderedPages:2};
}
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for(const offline of [true,false]){
    const p=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,route=>{
      const req=route.request();
      if(!offline&&req.method()==='GET'&&req.url().startsWith(site))return route.continue();
      errors.push(req.resourceType());return route.abort();
    });
    await p.goto(offline?pathToFileURL(path.join(root,'index.html')).href:site);
    await p.locator('#translateOpen').click();
    await p.locator('#translationDialog[open]').waitFor();
    await p.waitForFunction(()=>globalThis.PDFTools?.renderDocument&&globalThis.PDFLib);
    await p.evaluate(code);
    const results=await p.evaluate(exercise);
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,offline?'file offline':'HTTP','project archive, PDF parity, OCR, history and library',results);
    await p.close();
  }
}finally{server.kill();await browser.close();}
