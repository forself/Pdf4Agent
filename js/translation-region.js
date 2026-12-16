// Read only the selected rectangle in the original PDF. Coordinates refer to
// the displayed CropBox after page rotation, normalized from the top left.
const models={'zh-Hant':'chi_tra',en:'eng',ja:'jpn'};
const white=[255,255,255],padding=12;
const luminance=(r,g,b)=>(54*r+183*g+19*b)>>8;

function quantile(histogram,rank){
  for(let i=0;i<256;i++)if((rank-=histogram[i])<0)return i;
  return 255;
}

// Sample the unmodified border before preparing a high-contrast OCR copy.
// A dark, nonuniform or patterned background requires explicit user review.
function prepare(ctx,width,height) {
  const image=ctx.getImageData(0,0,width,height),d=image.data;
  const hist=Array.from({length:4},()=>new Uint32Array(256));
  let count=0;
  function add(i){
    hist[0][d[i]]++;hist[1][d[i+1]]++;hist[2][d[i+2]]++;
    hist[3][luminance(d[i],d[i+1],d[i+2])]++;count++;
  }
  for(let x=0;x<width;x++){add(x*4);add(((height-1)*width+x)*4);}
  for(let y=1;y<height-1;y++){add(y*width*4);add(((y+1)*width-1)*4);}
  const [r,g,b,mid]=hist.map(h=>quantile(h,count/2));
  const low=quantile(hist[3],count*.05),high=quantile(hist[3],count*.95);
  let complex=Math.min(r,g,b)<160||hist.slice(0,3).some(h=>
    quantile(h,count*.99)-quantile(h,count*.01)>28);
  // Use the darker end of the background range for mixed light backgrounds.
  // This separates black text from both colours of a split-shaded cell.
  let invert=false;
  if(mid<160&&high-low<40){
    // On a dark cell, the foreground may be either white or black.
    let dark=0,light=0;
    for(let i=0;i<d.length;i+=4){
      const lum=luminance(d[i],d[i+1],d[i+2]);
      if(lum<mid-32)dark++;
      if(lum>mid+32)light++;
    }
    invert=light>dark;
  }
  const level=Math.max(24,invert?255-high:low);
  let ink=0,coloured=0,rowInk=0,last=-1,lines=0;
  for(let i=0;i<d.length;i+=4){
    const lum=luminance(d[i],d[i+1],d[i+2]);
    const gray=Math.min(255,Math.round((invert?255-lum:lum)*255/level));
    const dr=r-d[i],dg=g-d[i+1],db=b-d[i+2];
    if(Math.max(dr,dg,db)-Math.min(dr,dg,db)>42)coloured++;
    if(gray<175){ink++;rowInk++;}
    d[i]=d[i+1]=d[i+2]=gray;
    if((i/4+1)%width===0){
      const y=Math.floor(i/4/width);
      if(rowInk>=Math.max(2,width*.002)){
        if(last<0||y-last>8)lines++;
        last=y;
      }
      rowInk=0;
    }
  }
  complex=complex||coloured>width*height*.025||ink>width*height*.48;
  // Give a tightly selected line a clean margin without reading outside the selection.
  ctx.fillStyle='white';
  ctx.fillRect(0,0,width+2*padding,height+2*padding);
  ctx.putImageData(image,padding,padding);
  return {background:complex?white.slice():[r,g,b],complex,ink,layout:lines===1?'line':'block'};
}

export async function recognizeRegion(originalBytes,pageIndex,rect,{source,signal,onProgress=()=>{}}={}) {
  const report=f=>{signal?.throwIfAborted();onProgress(f,'ocr');signal?.throwIfAborted();};
  report(0);
  if(!Object.hasOwn(models,source))throw Error('language');
  const {x,y,width,height}=rect||{};
  if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||
    x+width>1+1e-9||y+height>1+1e-9||!Number.isInteger(pageIndex)||pageIndex<0)throw Error('region');
  if(!originalBytes?.byteLength||originalBytes.byteLength>64*1024*1024)throw Error('limit');
  const doc=await globalThis.PDFTools.renderDocument(originalBytes);
  let canvas;
  try{
    report(.02);
    if(pageIndex>=doc.numPages)throw Error('region');
    const page=await doc.getPage(pageIndex+1);
    const view=page.getViewport({scale:1}),w=width*view.width,h=height*view.height;
    if(!Number.isFinite(w+h)||Math.min(w,h)<1)throw Error('region');
    // Render into a crop-sized canvas, bounding raster memory independently
    // of the full page size. Preserve the viewport's native rotation and offset.
    const scale=Math.min(Math.max(3,96/h),6,Math.sqrt(8000000/(w*h)),8192/Math.max(w,h));
    if(!Number.isFinite(scale)||scale<.5)throw Error('limit');
    const viewport=page.getViewport({scale});
    const pw=Math.floor(viewport.width*width),ph=Math.floor(viewport.height*height);
    if(Math.min(pw,ph)<4)throw Error('region');
    canvas=document.createElement('canvas');
    canvas.width=pw+padding*2;canvas.height=ph+padding*2;
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    report(.04);
    const task=page.render({canvasContext:ctx,viewport,background:'#fff',annotationMode:0,
      transform:[1,0,0,1,-x*viewport.width,-y*viewport.height]});
    const cancel=()=>task.cancel();
    signal?.addEventListener('abort',cancel,{once:true});
    try{await task.promise;}
    finally{signal?.removeEventListener('abort',cancel);signal?.throwIfAborted();}
    report(.12);
    const {background,complex,ink,layout}=prepare(ctx,pw,ph);
    let text='',confidence=0;
    if(ink>=8){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      if(!blob)throw Error('engine');
      const png=await blob.arrayBuffer();
      report(.18);
      const blocks=await globalThis.PDFOCR.recognizeLines(png,{language:models[source],layout,signal,
        onProgress:f=>{if(!signal?.aborted)onProgress(.18+.81*f,'ocr');}});
      signal?.throwIfAborted();
      const lines=blocks.flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[])).filter(l=>l.text?.trim());
      text=lines.map(l=>l.text.trim()).join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,'');
      if(source!=='en')text=text.replace(/([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]) +(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])/gu,'$1');
      if(text.length>500000)throw Error('limit');
      if(text)confidence=Math.round(lines.reduce((sum,l)=>sum+Math.min(100,Math.max(0,Number(l.confidence)||0)),0)/lines.length);
    }
    report(1);
    return {text,confidence,background,complex};
  }finally{
    if(canvas)canvas.width=canvas.height=1;
    await doc.destroy();
  }
}
