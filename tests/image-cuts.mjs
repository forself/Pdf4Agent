// node tests/image-cuts.mjs [chrome|msedge] [extracted site directory or HTTPS URL]
// Draw fixtures in a browser and inspect both rendered pages and the actual
// image streams. A PDF clip hiding a neighbouring tile would fail these checks.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inflateSync} from 'node:zlib';
import {PDFDocument,PDFName} from 'pdf-lib';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const arg=process.argv[3]||fileURLToPath(new URL('../',import.meta.url));
const hosted=arg.startsWith('https://');

async function exercise(){
  const {imageRegions,process}=PDFTools;
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  const blobBytes=async(canvas,type)=>new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve,type,1))).arrayBuffer());
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=17;canvas.height=13;
  for(let y=0;y<13;y++)for(let x=0;x<17;x++){
    if(x===0&&y===0)continue;
    ctx.fillStyle='rgb('+x*11+','+y*13+',33)';
    ctx.fillRect(x,y,1,1);
  }
  const png={name:'coordinates.png',type:'image/png',bytes:await blobBytes(canvas,'image/png')};
  canvas.width=80;canvas.height=40;
  ctx.fillStyle='#ff0000';ctx.fillRect(0,0,40,40);
  ctx.fillStyle='#0000ff';ctx.fillRect(40,0,40,40);
  const jpeg=await blobBytes(canvas,'image/jpeg');
  const jpg={name:'spread.jpg',type:'image/jpeg',bytes:jpeg};
  // EXIF APP1 with a little-endian TIFF orientation tag, value 6 (90° CW).
  const exif={...jpg,bytes:new Uint8Array([255,216,255,225,0,34,69,120,105,102,0,0,
    73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0,...jpeg.subarray(2)])};
  const grid={x:[.28,.7],y:[.46]};
  const run=async(files,options={},extras={})=>{
    const result=await process({tool:'images',files,options:{paper:'original',margin:0,...options},...extras});
    check(result.length===1&&result[0].mime==='application/pdf','PDF output');
    return result[0].bytes;
  };
  check(imageRegions(17,13).length===1&&imageRegions(17,13,{}).length===1,'disabled split');
  const nine=Array.from({length:9},(_,i)=>(i+1)/10);
  check(imageRegions(10,10,{x:nine,y:nine}).length===100,'100 tiles');
  const cases=[{x:[0]},{y:[1]},{x:[.1,.11]},{y:[.9,.4]},{x:[.5,.5]},{x:[.99]},
    {x:[Infinity]},{y:[NaN]},{x:['.5']},{y:null},{x:.5},{x:Array(2)},{order:'zigzag'},
    {x:nine,y:[...nine,.91]},{z:[.1]},[],false];
  let rejected=0;
  async function reject(task,code='VALIDATION_ERROR'){
    try{await task();}catch(e){
      if(e.code!==code&&e.name!==code)throw e;
      rejected++;return;
    }
    throw Error('Invalid cuts were accepted');
  }
  for(const item of cases)await reject(()=>imageRegions(17,13,item));
  await reject(()=>imageRegions(0,13,{}));
  await reject(()=>run([png],{imageCuts:[]}));
  await reject(()=>run([png],{imageCuts:{}}));
  await reject(()=>run([png],{imageCuts:[{x:[.1,.11]}]}));
  await reject(()=>run([{...png,imageCuts:grid,scan:{}}]));
  const originalDecode=globalThis.createImageBitmap;
  let decoded=0,closed=0;
  const originalClose=ImageBitmap.prototype.close;
  globalThis.createImageBitmap=(...args)=>{decoded++;return originalDecode(...args);};
  ImageBitmap.prototype.close=function(){closed++;return originalClose.call(this);};
  const streams={};
  try{
    for(const order of ['ltr','rtl','column','column-rtl']){
      const cuts={...grid,order};
      streams[order]=Array.from(await run([{...png,imageCuts:cuts}]));
    }
    check(decoded===4&&closed===4,'decode/release once per split image');
    const controller=new AbortController();
    await reject(()=>run([png],{imageCuts:[grid]},{
      signal:controller.signal,onProgress:({current,total})=>{if(current>0&&current<total)controller.abort();}
    }),'AbortError');
    check(decoded===5&&closed===5,'bitmap released on abort');
  }finally{
    globalThis.createImageBitmap=originalDecode;
    ImageBitmap.prototype.close=originalClose;
  }
  async function render(bytes,expected){
    const doc=await PDFTools.renderDocument(bytes);
    try{
      check(doc.numPages===expected.length,'page count');
      for(const [i,[w,h,colour,mark]] of expected.entries()){
        const page=await doc.getPage(i+1),viewport=page.getViewport({scale:1});
        check(Math.abs(viewport.width-w)<.01&&Math.abs(viewport.height-h)<.01,'page dimensions '+(i+1));
        canvas.width=Math.ceil(w);canvas.height=Math.ceil(h);
        await page.render({canvasContext:ctx,viewport}).promise;
        const sample=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3);
        const near=(actual,want)=>actual.every((v,j)=>Math.abs(v-want[j])<14);
        if(colour)check(near(sample(w/2,h/2),colour),'colour '+i+' '+sample(w/2,h/2));
        if(mark)for(const [x,y,rgb] of mark)check(near(sample(x,y),rgb),'fit '+i+' at '+x+','+y);
        page.cleanup();
      }
    }finally{await doc.destroy();}
  }
  const red=[255,0,0],blue=[0,0,255],white=[255,255,255];
  const mixed=await run([png,exif,jpg],{imageCuts:[null,{y:[.5]},{x:[.5],order:'rtl'}]});
  await render(mixed,[[12.75,9.75],[30,30,red],[30,30,blue],[30,30,blue],[30,30,red]]);
  try {
    globalThis.createImageBitmap=undefined;
    await render(await run([{...exif,imageCuts:{y:[.5]}}]),[[30,30,red],[30,30,blue]]);
  }finally{globalThis.createImageBitmap=originalDecode;}
  for(const fit of ['contain','cover']){
    const paper=await run([{...jpg,imageCuts:{x:[.5]}}],{fit,paper:'Letter',orientation:'landscape',margin:40});
    await render(paper,[red,blue].map(colour=>[792,612,colour,
      [[20,300,white],[80,300,fit==='cover'?colour:white],[395,42,colour],[395,35,white]]]));
  }
  await render(await run([jpg],{margin:5}),[[70,40,null,[[2,20,white],[15,20,red],[53,20,blue]]]]);
  return {streams,rejected};
}

async function verifyStreams(streams){
  const orderings={ltr:[0,1,2,3,4,5],rtl:[2,1,0,5,4,3],column:[0,3,1,4,2,5],'column-rtl':[2,5,1,4,0,3]};
  for(const [order,indices] of Object.entries(orderings)){
    const doc=await PDFDocument.load(Uint8Array.from(streams[order]));
    assert.equal(doc.getPageCount(),6);
    let pixels=0;
    for(const [i,id] of indices.entries()){
      const x0=[0,5,12][id%3],y0=id<3?0:6,width=[5,7,5][id%3],height=id<3?6:7;
      const page=doc.getPage(i);
      assert.deepEqual(page.getSize(),{width:width*.75,height:height*.75});
      const images=page.node.Resources().lookup(PDFName.of('XObject')).entries();
      assert.equal(images.length,1);
      const img=doc.context.lookup(images[0][1]);
      assert.equal(img.dict.lookup(PDFName.of('Width')).asNumber(),width);
      assert.equal(img.dict.lookup(PDFName.of('Height')).asNumber(),height);
      const rgb=inflateSync(img.contents);
      assert.equal(rgb.length,width*height*3);
      const mask=img.dict.lookup(PDFName.of('SMask'));
      const alpha=mask?inflateSync(mask.contents):null;
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const offset=y*width+x;
        assert.equal(alpha?.[offset]??255,x0+x===0&&y0+y===0?0:255);
        if(x+x0||y+y0)assert.deepEqual([...rgb.subarray(offset*3,offset*3+3)],[(x+x0)*11,(y+y0)*13,33]);
        pixels++;
      }
    }
    assert.equal(pixels,17*13);
  }
}

let server,browser;
try{
  const variants=[];
  if(hosted)variants.push([arg,false]);
  else{
    const root=path.resolve(arg);
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    variants.push([line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/',false]);
    variants.push([pathToFileURL(path.join(root,'index.html')).href,true]);
  }
  browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
  for(const [url,offline] of variants){
    const p=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,route=>{
      const req=route.request();
      if(!offline&&req.method()==='GET'&&req.url().startsWith(url))return route.continue();
      if(!hosted||req.method()!=='GET')errors.push(req.resourceType());
      return route.abort();
    });
    await p.goto(url);
    await p.locator('[data-tool=images]').click();
    await p.waitForFunction(()=>globalThis.PDFTools?.imageRegions&&globalThis.PDFLib);
    const {streams,rejected}=await p.evaluate(exercise);
    await verifyStreams(streams);
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,offline?'file offline':hosted?'HTTPS':'HTTP','4 reading orders, PNG pixels and alpha, JPEG EXIF, multiple images, cover/contain, margins, cancellation, rejected',rejected);
    await p.close();
  }
}finally{await browser?.close();server?.kill();}
