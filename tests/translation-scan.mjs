// node tests/translation-scan.mjs [chrome|msedge] [extracted application directory]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/translation-scan.js')],bundle:true,
  format:'iife',globalName:'scanTest',write:false}).outputFiles[0].text;

async function exercise() {
  const {scanBlocks,clearScan}=globalThis.scanTest;
  const check=(value,message)=>{if(!value)throw Error(message);};
  const doc=await PDFLib.PDFDocument.create();
  const canvas=document.createElement('canvas');canvas.width=1500;canvas.height=1500;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,1500,1500);
  ctx.fillStyle='black';ctx.font='60px Arial';ctx.fillText('Today is a sunny day.',95,180);
  ctx.lineWidth=6;ctx.strokeRect(60,230,1380,360);ctx.strokeRect(60,230,720,180);
  ctx.fillText('Daily forecast',95,350);ctx.fillText('Weather',840,350);
  ctx.fillText('Daily forecast',95,530);ctx.fillText('Tomorrow',840,530);
  ctx.fillStyle='#369';ctx.fillRect(70,790,600,440);
  ctx.fillStyle='#bbc';ctx.fillRect(670,790,650,440);
  ctx.fillStyle='black';ctx.fillText('KEEP THIS CHART',400,1010);
  ctx.fillText('123456789',100,1380);
  const png=await doc.embedPng(canvas.toDataURL());
  const pdfPage=doc.addPage([600,620]);
  pdfPage.setCropBox(30,50,500,500);
  pdfPage.drawImage(png,{x:30,y:50,width:500,height:500});
  doc.addPage([150,150]);
  const original=await doc.save();
  async function render(page) {
    const viewport=page.getViewport({scale:3});
    await page.render({canvasContext:ctx,viewport}).promise;
    return ctx.getImageData(0,0,canvas.width,canvas.height).data;
  }
  let before,report,position;
  const reader=await PDFTools.renderDocument(original);
  try {
    const page=await reader.getPage(1);
    check(!(await page.getTextContent()).items.length,'Fixture has text layer');
    before=await render(page);
    const progress=[];
    const {blocks,skipped}=await scanBlocks(page,{source:'en',onProgress:f=>progress.push(f)});
    check(progress.at(-1)===1 && progress.every((f,i)=>!i||f>=progress[i-1]),'OCR progress');
    const texts=blocks.map(b=>b.text);
    check(texts.includes('Today is a sunny day.') && texts.includes('Daily forecast') &&
      texts.includes('Weather') && texts.includes('Tomorrow'),JSON.stringify({texts,skipped}));
    check(skipped>0 && blocks.every(b=>b.confidence>=83 && b.y>345),'Unsafe graphic or number patch');
    const block=blocks.find(b=>b.text==='Weather');
    const {x,y,width,height}=block;
    check(x>300 && x<320 && y>425 && y<460 && width>65 && height>14,'CropBox conversion');
    position=page.getViewport({scale:3}).convertToViewportRectangle([x,y,x+width,y+height]);
    const output=await PDFLib.PDFDocument.load(original);
    // Simulate the caller accepting a single translation. Everything else,
    // including other valid but skipped lines, must keep its original pixels.
    const target=output.getPage(0);
    clearScan(target,block);
    target.drawText('METEO',{x:x+1,y:y+3,size:12});
    const saved=await output.save();
    const reopened=await PDFTools.renderDocument(saved);
    try {
      const outputPage=await reopened.getPage(1);
      const after=await render(outputPage);
      check((await outputPage.getTextContent()).items.some(i=>i.str==='METEO'),'Selectable translation');
      const [left,bottom,right,top]=position;
      let changed=0, outside=0;
      for(let i=0;i<before.length;i+=4){
        if(before[i]===after[i] && before[i+1]===after[i+1] && before[i+2]===after[i+2])continue;
        changed++;
        const xx=i/4%canvas.width, yy=Math.floor(i/4/canvas.width);
        if(xx<left-1||xx>right+1||yy<top-1||yy>bottom+1)outside++;
      }
      check(changed>500 && !outside,'Unexpected pixel changes '+JSON.stringify({changed,outside}));
      report={texts,skipped,changed,outside};
    } finally {await reopened.destroy();}
    const blank=await scanBlocks(await reader.getPage(2),{source:'en'});
    check(!blank.blocks.length && blank.skipped,'Blank page fallback');
    const controller=new AbortController();
    let aborted;
    try {await scanBlocks(page,{source:'en',signal:controller.signal,onProgress:f=>{if(f>.1)controller.abort();}});}
    catch(e){aborted=e.name;}
    check(aborted==='AbortError','Worker cancellation');
  } finally {await reader.destroy();}
  return report;
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
try {
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for (const offline of [true,false]) {
    const page=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{
      const req=route.request();
      if (!offline && req.method()==='GET' && req.url().startsWith(site)) return route.continue();
      errors.push(req.resourceType());return route.abort();
    });
    await page.goto(offline?pathToFileURL(path.join(root,'index.html')).href:site);
    await page.locator('#translateOpen').click();
    await page.locator('#translationDialog[open]').waitFor();
    await page.waitForFunction(()=>globalThis.PDFTools && globalThis.PDFOCR);
    await page.evaluate(code);
    const result=await page.evaluate(exercise);
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,offline?'file':'http',result);
    await page.close();
  }
} finally {server.kill();await browser.close();}
