// node tests/translation-placement.mjs [chrome|msedge] [site root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/translation-layout.js')],bundle:true,
  format:'iife',write:false,globalName:'placementTest'}).outputFiles[0].text;
async function exercise(){
  const {PDFDocument,StandardFonts,PDFName,rgb,degrees}=PDFLib;
  const {readLayout,preservePdf}=globalThis.placementTest;
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const near=(a,b)=>Math.abs(a-b)<.01;
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
  const view=[30,40,370,370];
  function add(rotation=0){
    const page=doc.addPage([400,400]);
    page.setCropBox(30,40,340,330);
    page.setRotation(degrees(rotation));
    return page;
  }
  const mixed=add();
  const write=(text,y)=>mixed.drawText(text,{x:62,y,font,size:12});
  write('Move',310);write('Keep',246);write('Edge',204);write('Auto',164);
  const manual={x:66,y:65,width:115,height:20,manual:true,background:[255,255,255],
    source:'Manual',translation:'框選',placement:{dx:132,dy:4,size:16}};
  mixed.drawRectangle({x:76,y:68,width:48,height:10,color:rgb(0,0,0)});
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  const rotations=[0,90,180,270],regions=[];
  // An image-only selection is kept in original page space on all four rotations.
  for(const rotation of rotations){
    const page=add(rotation),sideways=rotation%180!==0;
    if(rotation===180)page.node.set(PDFName.of('UserUnit'),doc.context.obj(2));
    const rect={x:97,y:123,width:sideways?34:154,height:sideways?154:34};
    canvas.width=rect.width*2;canvas.height=rect.height*2;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#111';ctx.fillRect(10,10,canvas.width-20,canvas.height-20);
    page.drawImage(await doc.embedPng(canvas.toDataURL()),rect);
    regions.push({...manual,...rect,translation:'字型 Test',placement:{dx:15,dy:17,size:18}});
  }
  const original=await doc.save();
  const {pages}=await readLayout({bytes:original},{source:'en',ocr:false});
  check(pages.length===5,'Page count');
  for(const [i,p] of pages.entries()){
    check(JSON.stringify(p.view)===JSON.stringify(view),'CropBox');
    check(p.rotation===(rotations[i-1]||0)&&p.userUnit===(i===3?2:1),'Rotation or user unit');
  }
  const list=pages[0].blocks;
  check(list.map(b=>b.source).join(' ')==='Move Keep Edge Auto','Native text detection');
  Object.assign(list[0],{translation:'第一行\n第二行',room:list[0].width,placement:{dx:18,dy:-13,size:19}});
  Object.assign(list[1],{translation:'Keep this original',keep:true,placement:{size:42}});
  Object.assign(list[2],{translation:'Outside',placement:{dx:300,dy:0,size:14}});
  Object.assign(list[3],{translation:'自動',placement:{dx:13,dy:6}});
  list.push(manual);
  for(const [index,region] of regions.entries())pages[index+1].blocks=[region];
  const result=await preservePdf(pages,{original,target:'zh-Hant'});
  const {report}=result;
  check(!JSON.stringify(report).includes('第一行'),'No document content in report');
  check(report.pages[0].indices.join(',')==='2,3','Keep and crop rejection');
  const boxes=report.pages[0].boxes;
  check(boxes.length===5&&boxes.map(b=>+b.changed).join('')==='10011','Block ordering');
  check(boxes[0].size===19&&boxes[0].width>list[0].width&&boxes[0].height>30,'Explicit size and line break');
  check(boxes[2].x===62&&boxes[2].width===list[2].width,'Original rejection target');
  check(boxes[3].size===12&&boxes[4].size===16,'Auto fit / mixed manual fit');
  const after=await PDFTools.renderDocument(result.bytes);
  async function render(page){
    const viewport=page.getViewport({scale:2});
    canvas.width=viewport.width;canvas.height=viewport.height;
    await page.render({canvas,canvasContext:ctx,viewport}).promise;
    return viewport;
  }
  const bounds=async(page,box)=>{
    const viewport=await render(page);
    const [x0,y0,x1,y1]=viewport.convertToViewportRectangle([box.x,box.y,box.x+box.width,box.y+box.height]);
    const {width,height}=canvas,pixels=ctx.getImageData(0,0,width,height).data;
    let minX=width,minY=height,maxX=0,maxY=0;
    for(let j=0;j<pixels.length;j+=4)if(pixels[j]<188){
      const x=j/4%width,y=Math.floor(j/4/width);
      minX=Math.min(minX,x);maxX=Math.max(maxX,x+1);
      minY=Math.min(minY,y);maxY=Math.max(maxY,y+1);
    }
    const actual=[minX,minY,maxX,maxY];
    const expected=[Math.min(x0,x1),Math.min(y0,y1),Math.max(x0,x1),Math.max(y0,y1)];
    check(actual.every((n,i)=>Math.abs(n-expected[i])<2.5),'Ink outside hit target '+JSON.stringify({actual,expected}));
    check(maxX-minX>maxY-minY,'Horizontal after page rotation');
  };
  try{
    const page=await after.getPage(1);
    const {items}=await page.getTextContent();
    const find=text=>items.find(i=>i.str===text);
    check(find('Keep')&&find('Edge')&&!find('Move')&&!find('Auto')&&!find('Outside'),'Native replacements');
    check(find('第一行')&&find('第二行')&&find('框選')&&find('自動'),'Mixed searchable translations');
    const [a,,,d,x,y]=find('第一行').transform;
    check(near(x,80)&&near(y,297)&&near(a,19)&&near(d,19),'Native position and size');
    check(near(find('第二行').transform[5],297-19*1.18),'Explicit line break');
    check(near(find('自動').transform[4],75)&&near(find('自動').transform[5],170),'Auto position');
    const viewport=await render(page);
    const [u,v]=viewport.convertToViewportPoint(90,72);
    check(ctx.getImageData(u,v,1,1).data[0]===255,'Manual region erased at the old location');
    for(let i=0;i<4;i++){
      const sheet=await after.getPage(i+2),box=report.pages[i+1].boxes[0];
      check(box.changed&&box.size===18,'Rotation '+sheet.rotate);
      const strings=(await sheet.getTextContent()).items.map(s=>s.str).join('').replace(/\s/gu,'');
      check(strings==='字型Test','Manual text extraction '+strings);
      await bounds(sheet,box);
      const {dx,dy}=regions[i].placement;
      const geometry=report.pages[i+1].boxes[0];
      check(geometry.x>=regions[i].x+dx-1&&geometry.y>=regions[i].y+dy-1,'Manual translation');
    }
  }finally{await after.destroy();}
  // A failed placement cannot leave a painted cover or an orphaned removal.
  for(const p of pages)for(const b of p.blocks)b.placement={size:24,dx:-10000,dy:0};
  const untouched=await preservePdf(pages,{original,target:'zh-Hant'});
  check(!untouched.report.changed&&original.every((n,i)=>n===untouched.bytes[i]),'Byte-exact fallback');
  // Start with an actual image-only page. Tesseract chooses the wipe area,
  // but the translation may be placed somewhere else on that same scan.
  const imagePdf=await PDFDocument.create();
  const imagePage=imagePdf.addPage([500,245]);
  canvas.width=1500;canvas.height=735;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';ctx.font='60px Arial';ctx.fillText('Today is a sunny day.',95,180);
  imagePage.drawImage(await imagePdf.embedPng(canvas.toDataURL()),{x:0,y:0,width:500,height:245});
  const scan=await readLayout({bytes:await imagePdf.save()},{source:'en',ocr:true});
  const scanBlock=scan.pages[0].blocks[0];
  check(scan.pages[0].ocr&&scanBlock?.source==='Today is a sunny day.','Real OCR');
  Object.assign(scanBlock,{translation:'晴天',placement:{dx:37,dy:-92,size:26}});
  const changed=await preservePdf(scan.pages,{original:scan.bytes,target:'zh-Hant'});
  const scanBox=changed.report.pages[0].boxes[0];
  check(scanBox.changed&&scanBox.size===26&&scanBox.y<scanBlock.y-50,'Move scan text');
  const scanDoc=await PDFTools.renderDocument(changed.bytes);
  try{
    const scanned=await scanDoc.getPage(1);
    check((await scanned.getTextContent()).items.some(item=>item.str==='晴天'),'Selectable scan');
    await bounds(scanned,scanBox);
  }finally{await scanDoc.destroy();}
  return {blocks:report.changed,rotations,crop:view,ocr:true};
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
    console.log('PASS',channel,offline?'file offline':'HTTP','manual and native placement, glyph bounds, overflow fallback, mixed surfaces',results);
    await p.close();
  }
}finally{server.kill();await browser.close();}
