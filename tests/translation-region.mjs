// node tests/translation-region.mjs [chrome|msedge] [extracted site root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/translation-region.js')],bundle:true,
  format:'iife',globalName:'regionTest',write:false}).outputFiles[0].text;

async function exercise(){
  const {recognizeRegion}=globalThis.regionTest;
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  const {PDFDocument,StandardFonts,degrees,rgb}=PDFLib;
  const doc=await PDFDocument.create(),latin=await doc.embedFont(StandardFonts.Helvetica);
  const tc=await PDFTools.fontFor(doc,'漢');
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1500;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,1500,1500);
  ctx.fillStyle='#369';ctx.fillRect(70,790,600,440);
  ctx.fillStyle='#bbc';ctx.fillRect(670,790,650,440);
  ctx.fillStyle='black';ctx.font='60px Arial';
  ctx.fillText('KEEP THIS CHART',400,1010);ctx.fillText('DO NOT INCLUDE',400,1160);
  const scan=doc.addPage([600,620]);
  scan.setCropBox(30,50,500,500);
  scan.drawImage(await doc.embedPng(canvas.toDataURL()),{x:30,y:50,width:500,height:500});
  const plain=doc.addPage([500,500]);
  for(const [i,line] of ['A sunny morning','The sky is blue','Outside the region'].entries())
    plain.drawText(line,{x:30,y:420-i*40,size:20,font:latin});
  plain.drawText('今天天氣很好。',{x:30,y:220,size:20,font:tc});
  plain.drawText('明日午前十時',{x:30,y:120,size:20,font:tc});
  // Identical visible position under three rotations and offset CropBoxes.
  for(const [rotation,x,y] of [[0,30,380],[90,120,30],[180,270,120],[270,380,270]]){
    const [w,h]=rotation%180?[500,300]:[300,500];
    const page=doc.addPage([700,700]);
    page.setCropBox(55,90,w,h);page.setRotation(degrees(rotation));
    page.drawRectangle({x:55,y:90,width:w,height:h,color:rgb(.9,.95,1)});
    page.drawText('REGION 4281',{x:55+x,y:90+y,size:18,font:latin,rotate:degrees(rotation)});
  }
  const dark=doc.addPage([300,200]);
  dark.drawRectangle({x:0,y:0,width:300,height:200,color:rgb(.2,.4,.6)});
  dark.drawText('NIGHT SKY',{x:35,y:135,font:latin,size:24,color:rgb(1,1,1)});
  dark.drawText('DEEP BLUE',{x:35,y:35,font:latin,size:24,color:rgb(0,0,0)});
  const bytes=await doc.save();
  const original=bytes.slice();
  const records=[];
  const chart={x:.23,y:.615,width:.44,height:.09};
  async function run(page,rect,source,expected){
    const progress=[],start=performance.now();
    const result=await recognizeRegion(bytes,page,rect,{source,onProgress:(v,kind)=>{
      check(kind==='ocr'&&v>=0&&v<=1,'Invalid progress');progress.push(v);
    }});
    check(progress[0]===0&&progress.at(-1)===1&&progress.every((v,i)=>!i||v>=progress[i-1]),'Progress');
    const {text,confidence}=result;
    check(text===expected,'Expected '+expected+' but received '+JSON.stringify(result));
    check(text?(confidence>0&&confidence<=100):confidence===0,'Confidence');
    records.push({text,confidence,ms:Math.round(performance.now()-start)});
    return result;
  }
  const onChart=await run(0,chart,'en','KEEP THIS CHART');
  check(onChart.complex&&onChart.background.every(c=>c===255),'Split background warning');
  const blank=await run(0,{x:.04,y:.08,width:.6,height:.2},'en','');
  check(!blank.complex,'Blank region');
  await run(1,{x:.03,y:.08,width:.55,height:.19},'en','A sunny morning\nThe sky is blue');
  await run(1,{x:.04,y:.51,width:.39,height:.08},'zh-Hant','今天天氣很好。');
  await run(1,{x:.04,y:.705,width:.33,height:.08},'ja','明日午前十時');
  for(let i=2;i<6;i++){
    const result=await run(i,{x:.08,y:.205,width:.48,height:.046},'en','REGION 4281');
    check(!result.complex&&result.background.every((c,j)=>Math.abs(c-[230,242,255][j])<=1),'Tinted background '+JSON.stringify(result));
  }
  for(const [i,label] of ['NIGHT SKY','DEEP BLUE'].entries()){
    const darkResult=await run(6,{x:.06,y:.18+i*.5,width:.65,height:.22},'en',label);
    check(darkResult.complex,'Dark background warning');
  }
  const rejected=async(fn,expected)=>{
    let failure;try{await fn();}catch(e){failure=e.name==='AbortError'?e.name:e.message;}
    check(failure===expected,'Expected '+expected+', received '+String(failure));
  };
  for(const input of [null,{x:-.01},{x:NaN},{y:1},{width:0},{height:Infinity},{width:2},{width:.000001}]){
    await rejected(()=>recognizeRegion(bytes,0,input?{...chart,...input}:null,{source:'en'}),'region');
  }
  await rejected(()=>recognizeRegion(bytes,7,chart,{source:'en'}),'region');
  await rejected(()=>recognizeRegion(bytes,0,chart,{source:'xx'}),'language');
  const control=new AbortController();
  await rejected(()=>recognizeRegion(bytes,0,chart,{source:'en',signal:control.signal,
    onProgress:v=>{if(v>.18)control.abort();}}),'AbortError');
  await rejected(()=>recognizeRegion(bytes,0,chart,{source:'en',signal:control.signal}),'AbortError');
  await run(0,chart,'en','KEEP THIS CHART');
  check(bytes.length===original.length&&bytes.every((v,i)=>v===original[i]),'Input mutated');
  return records;
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
try{
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for(const offline of [true,false]){
    const page=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{
      const req=route.request();
      if(!offline&&req.method()==='GET'&&req.url().startsWith(site))return route.continue();
      errors.push(req.resourceType());return route.abort();
    });
    await page.goto(offline?pathToFileURL(path.join(root,'index.html')).href:site);
    await page.locator('#translateOpen').click();
    await page.locator('#translationDialog[open]').waitFor();
    await page.waitForFunction(()=>globalThis.PDFTools&&globalThis.PDFOCR);
    await page.evaluate(code);
    const records=await page.evaluate(exercise);
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,offline?'file':'http',records);
    await page.close();
  }
}finally{server.kill();await browser.close();}
