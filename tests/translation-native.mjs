// node tests/translation-native.mjs [chrome|msedge] [site root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/translation-native.js')],bundle:true,
  format:'iife',write:false,globalName:'nativeTest'}).outputFiles[0].text;
async function exercise(){
  const {PDFDocument,PDFName,StandardFonts,rgb}=PDFLib;
  const {planNative,applyNative,pruneNative}=globalThis.nativeTest;
  const check=(valid,label)=>{if(!valid)throw Error(label);};
  const doc=await PDFDocument.create();
  const en=await doc.embedFont(StandardFonts.Helvetica);
  const tc=await PDFTools.fontFor(doc,'繁體中文');
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=8;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#e46021';ctx.fillRect(0,0,8,8);ctx.fillStyle='#2e7b16';ctx.fillRect(4,0,4,8);
  const image=await doc.embedPng(canvas.toDataURL());
  const page=doc.addPage([380,400]);
  page.drawRectangle({x:20,y:175,width:330,height:177,borderWidth:1,borderColor:rgb(0,0,0),color:rgb(.8,.9,1)});
  page.drawLine({start:{x:20,y:295},end:{x:350,y:295},thickness:2});
  page.drawImage(image,{x:215,y:200,width:90,height:122});
  page.drawText('First Name',{font:en,x:36,y:307,size:16,color:rgb(1,0,.15)});
  page.drawText('繁體中文',{font:tc,x:36,y:264,size:16});
  page.drawText('Unchanged',{font:en,x:36,y:220,size:16});
  const c=doc.context,contents=PDFName.of('Contents');
  const makePage=content=>{
    const p=doc.addPage([380,400]);
    p.node.set(PDFName.of('Resources'),c.obj({Font:{F:en.ref}}));
    p.node.set(contents,c.register(c.flateStream(content)));
    return p;
  };
  const raw=makePage([
    '% BT (ignore me) Tj ET',
    'BT /F 15 Tf 30 TL 1 0 0 1 45 355 Tm (Red) Tj [(Car) 25 (pet)] TJ',
    "(Green) ' 0 1 (Blue) \" T* (Sunny) Tj",
    '0 -32 Td /Span<</ActualText <FEFF0058002800590029> >> BDC (X\\(Y\\)) Tj EMC 0 -32 TD <46696E697368> Tj ET',
    'BT /F 15 Tf 3 Tr 45 60 Td (Invisible) Tj ET'
  ].join('\n'));
  const shared=makePage('BT /F 15 Tf 1 0 0 1 50 110 Tm (Retain) Tj ET');
  shared.node.set(contents,raw.node.get(contents));
  makePage('/P << /ActualText (Extra words) >> BDC BT /F 22 Tf 40 90 Td (Safe original) Tj ET EMC');
  const bytes=await doc.save(),pdf=await PDFDocument.load(bytes);
  const before=await PDFTools.renderDocument(bytes),plans=[],expected=[];
  for(let n=1;n<=4;n++){
    const js=await before.getPage(n),{items}=await js.getTextContent();
    const plan=await planNative(pdf.getPage(n-1),js,items);
    plans.push(structuredClone(plan));
    const texts=plan.groups.map(g=>g.indices.map(i=>items[i].str).join(''));
    expected.push(texts);
    if(n===1){
      check(texts.join('|')==='First Name|繁體中文|Unchanged',JSON.stringify(texts));
      check(plan.groups[0].color[0]===1 && plan.groups[0].color[1]===0,'RGB');
    }else if(n<4){
      check(texts.join('|')==='RedCarpet|Green|Blue|Sunny|X(Y)|Finish',JSON.stringify(texts));
    }else check(!texts.length,'Unsafe ActualText');
  }
  const second=await PDFDocument.load(bytes);
  const oldRefs=second.getPage(0).node.Contents().asArray();
  const signal=AbortSignal.abort();
  let cancelled=false;
  try{await applyNative(second.getPage(0),plans[0],new Set([0]),signal);}catch(e){cancelled=e.name==='AbortError';}
  check(cancelled,'Cancel');
  check(!await applyNative(second.getPage(0),plans[1],new Set([1])),'Stale plan');
  check(await applyNative(second.getPage(0),plans[0],new Set([0,1])),'First change');
  check(await applyNative(second.getPage(1),plans[1],new Set([0,1,2,4])),'Second change');
  pruneNative(second);
  check(oldRefs.every(r=>second.context.lookup(r)===undefined),'Orphaned streams');
  second.getPage(0).drawText('Replacement',{font:await second.embedFont(StandardFonts.Helvetica),x:36,y:307,size:16});
  const after=await PDFTools.renderDocument(await second.save());
  const words=async(d,n)=>(await (await d.getPage(n)).getTextContent()).items.filter(i=>i.str.trim());
  const rendered=async(d,n)=>{
    const p=await d.getPage(n),viewport=p.getViewport({scale:1});
    canvas.width=viewport.width;canvas.height=viewport.height;
    await p.render({canvas,canvasContext:ctx,viewport}).promise;
    return ctx.getImageData(0,0,canvas.width,canvas.height).data;
  };
  const texts=(await words(after,1)).map(i=>i.str).join('|');
  check(texts==='Unchanged|Replacement',texts);
  const original=await rendered(before,1),edited=await rendered(after,1);
  for(let i=0;i<original.length;i++){
    const x=(i>>2)%380,y=Math.floor(i/1520);
    if(x>=30&&x<=183&&((y>=70&&y<=103)||(y>=112&&y<=154)))continue;
    check(original[i]===edited[i],'Graphics or table changed');
  }
  const remaining=(await words(before,2)).filter(i=>['Sunny','Finish','Invisible'].includes(i.str));
  check(JSON.stringify(remaining.map(i=>[i.str,i.transform]))===JSON.stringify((await words(after,2)).map(i=>[i.str,i.transform])),'Relative movement');
  for(const n of [3,4]){
    const pixels=await rendered(after,n);
    check((await rendered(before,n)).every((v,i)=>v===pixels[i]),'Shared stream or skipped page changed');
  }
  await before.destroy();await after.destroy();
  return expected;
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
    console.log('PASS',channel,offline?'file offline':'HTTP','text removal, TJ, movement, color, CJK, image/table, shared stream, unsupported content, abort',results[0]);
    await p.close();
  }
}finally{server.kill();await browser.close();}
