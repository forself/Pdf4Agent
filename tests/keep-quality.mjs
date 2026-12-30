// Real stdio MCP and browser: compression keeps the text, and printed OCR keeps
// the scanned picture. No network and no model packs.
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {MCPClient} from './mcp-client.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
globalThis.window=globalThis;globalThis.self=globalThis;
globalThis.DOMMatrix??=class {constructor(m=[1,0,0,1,0,0]){[this.a,this.b,this.c,this.d,this.e,this.f]=m;}};
vm.runInThisContext(await readFile(path.join(root,'vendor/pdf-lib.min.js'),'utf8'));
const P=globalThis.PDFLib,N=P.PDFName.of,pdfjs=await import(pathToFileURL(path.join(root,'vendor/pdfjs/pdf.mjs')).href);
await mkdir(path.join(root,'output'),{recursive:true});
const workspace=await mkdtemp(path.join(root,'output','keep-quality-')),client=new MCPClient(workspace);
const run=async(tool,input,options={})=>{
  const value=(await client.call(tool,{inputs:[{path:input}],options})).structuredContent;assert.equal(value.ok,true,JSON.stringify(value.error));
  const [output]=value.outputs;return {...output,bytes:new Uint8Array(await readFile(path.join(workspace,output.path)))};
};
const words=async bytes=>{
  const task=pdfjs.getDocument({data:bytes.slice(),verbosity:0,isEvalSupported:false,useSystemFonts:true}),doc=await task.promise,pages=[];
  try{for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i),view=page.getViewport({scale:1});
    pages.push((await page.getTextContent()).items.filter(item=>item.str.trim()).map(item=>({text:item.str.trim(),at:view.convertToViewportPoint(item.transform[4],item.transform[5])})));}}
  finally{await task.destroy();}
  return pages;
};
const text=async bytes=>(await words(bytes)).map(page=>page.map(item=>item.text).join(' '));
const pictures=doc=>doc.context.enumerateIndirectObjects().map(([,object])=>object).filter(object=>object instanceof P.PDFRawStream&&object.dict.lookup(N('Subtype'))?.toString()==='/Image');
const number=(image,key)=>image.dict.lookup(N(key)).asNumber();
let passed=0;
async function test(name,work){await work();passed++;console.log('PASS '+name);}

try {
  const noise=(width,height,channels)=>{let seed=4281;return Uint8Array.from({length:width*height*channels},(_,i)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return 90+(Math.floor(i/channels)%width)/width*120+(seed>>>28);});};
  const doc=await P.PDFDocument.create(),font=await doc.embedFont(P.StandardFonts.Helvetica);
  const image=(width,height,data,extra)=>doc.context.register(doc.context.flateStream(data,{Type:'XObject',Subtype:'Image',Width:width,Height:height,BitsPerComponent:8,...extra}));
  const place=(page,ref,x,y,w,h)=>{const key=page.node.newXObject('Photo',ref);page.pushOperators(P.pushGraphicsState(),P.concatTransformationMatrix(w,0,0,h,x,y),P.drawObject(key),P.popGraphicsState());};
  const photo=image(1200,900,noise(1200,900,3),{ColorSpace:'DeviceRGB'}),mask=image(600,600,noise(600,600,1),{ColorSpace:'DeviceGray'});
  const veiled=image(600,600,noise(600,600,3),{ColorSpace:'DeviceRGB',SMask:mask}),scan=image(1600,1600,new Uint8Array(200*1600).fill(0x5a),{ColorSpace:'DeviceGray',BitsPerComponent:1});
  const first=doc.addPage([600,800]);first.drawText('Site photo A-001',{x:50,y:740,size:12,font});place(first,photo,50,400,400,300);place(first,photo,50,300,80,60);
  const second=doc.addPage([600,800]);second.drawText('Transparent stamp and two-level scan',{x:50,y:740,size:12,font});place(second,veiled,50,450,250,250);place(second,scan,50,150,250,250);
  const field=doc.getForm().createTextField('name');field.setText('kept');field.addToPage(second,{x:320,y:600,width:150,height:20});
  const source=await doc.save();await writeFile(path.join(workspace,'photos.pdf'),source);

  await test('compression shrinks pictures and keeps text, fields and two-level scans',async()=>{
    const output=await run('compress','photos.pdf'),result=await P.PDFDocument.load(output.bytes),list=pictures(result);
    assert.ok(output.bytes.length<source.length*.3,output.bytes.length+' of '+source.length);assert.deepEqual(await text(output.bytes),await text(source));
    assert.equal(result.getForm().getTextField('name').getText(),'kept');
    const [large]=list.filter(item=>item.dict.lookup(N('Filter')).toString()==='/DCTDecode'&&number(item,'Width')===600);assert.ok(large,'108 dpi at the larger of two placements');
    assert.equal(list.filter(item=>item.dict.has(N('SMask'))).length,1);assert.equal(list.filter(item=>number(item,'BitsPerComponent')===1&&number(item,'Width')===1600).length,1);
    assert.deepEqual({images:output.report.images,recompressed:output.report.recompressedImages,kept:output.report.keptOriginal},{images:3,recompressed:2,kept:false});
  });
  await test('a second pass returns the same bytes, and page pictures stay an option',async()=>{
    const once=await run('compress','photos.pdf');await writeFile(path.join(workspace,'once.pdf'),once.bytes);
    const twice=await run('compress','once.pdf');assert.equal(twice.report.keptOriginal,true);assert.ok(Buffer.from(twice.bytes).equals(Buffer.from(once.bytes)));
    const raster=await run('compress','photos.pdf',{compressMode:'raster'});assert.deepEqual(await text(raster.bytes),['','']);
  });
  await copyFile(path.join(root,'tests/fixtures/advanced-scan.pdf'),path.join(workspace,'scan.pdf'));
  await test('printed OCR keeps the source picture and adds words',async()=>{
    const before=pictures(await P.PDFDocument.load(await readFile(path.join(workspace,'scan.pdf')))),output=await run('ocr','scan.pdf',{language:'eng'}),after=pictures(await P.PDFDocument.load(output.bytes));
    assert.equal(after.length,before.length);before.forEach((item,index)=>assert.ok(Buffer.from(after[index].contents).equals(Buffer.from(item.contents))));
    assert.match((await text(output.bytes)).join(' '),/OFFLINE\s+OCR\s+TEST/i);
  });
  await test('OCR words follow page rotation and the crop box',async()=>{
    const plain=(await words((await run('ocr','scan.pdf',{language:'eng'})).bytes))[0].find(item=>/OFFLINE/i.test(item.text));
    const original=await P.PDFDocument.load(await readFile(path.join(workspace,'scan.pdf'))),turned=await P.PDFDocument.create();
    const [picture]=await turned.embedPages([original.getPage(0)]),{width,height}=picture;
    // The same upright view, stored sideways with an offset crop box.
    for(const angle of [90,180,270]){
      const side=angle!==180,page=turned.addPage([(side?height:width)+60,(side?width:height)+40]);page.setCropBox(30,20,side?height:width,side?width:height);page.setRotation(P.degrees(angle));
      const [x,y]={90:[30+height,20],180:[30+width,20+height],270:[30,20+width]}[angle];page.drawPage(picture,{x,y,rotate:P.degrees(angle)});
    }
    await writeFile(path.join(workspace,'turned.pdf'),await turned.save());
    for(const page of await words((await run('ocr','turned.pdf',{language:'eng'})).bytes)){
      const word=page.find(item=>/OFFLINE/i.test(item.text));assert.ok(word);assert.ok(Math.hypot(word.at[0]-plain.at[0],word.at[1]-plain.at[1])<4,JSON.stringify([word.at,plain.at]));
    }
  });
  console.log('PASS '+passed+' quality checks');
} finally {await client.close();await rm(workspace,{recursive:true,force:true});}
