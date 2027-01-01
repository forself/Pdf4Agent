// Pictures for an agent that can see, and measurements for one that cannot.
import {invalid,parsePages,round} from './shared.js';

const jpeg=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?blob.arrayBuffer().then(b=>resolve(new Uint8Array(b)),reject):reject(Error('The picture could not be written.')),'image/jpeg',.88));
const make=(w,h)=>{const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w));canvas.height=Math.max(1,Math.round(h));return canvas;};

// Percentages match the x/y/width/height options of edit, sign and redact.
function grid(ctx,{x,y,width,height}) {
  const {canvas}=ctx, step=Math.max(width,height)>50?10:Math.max(width,height)>20?5:1;
  ctx.font='12px sans-serif';ctx.lineWidth=1;
  const line=(at,vertical)=>{
    const p=vertical?(at-x)/width*canvas.width:(at-y)/height*canvas.height;
    ctx.strokeStyle='rgba(220,0,60,.55)';ctx.beginPath();
    if (vertical) {ctx.moveTo(p,0);ctx.lineTo(p,canvas.height);} else {ctx.moveTo(0,p);ctx.lineTo(canvas.width,p);}
    ctx.stroke();
    const label=String(at), w=ctx.measureText(label).width+4;
    const [lx,ly]=vertical?[Math.min(p,canvas.width-w),0]:[0,Math.min(p,canvas.height-14)];
    ctx.fillStyle='#fff';ctx.fillRect(lx,ly,w,14);ctx.fillStyle='#b0003a';ctx.fillText(label,lx+2,ly+11);
  };
  for (let v=Math.ceil(x/step)*step;v<=x+width;v+=step) line(v,true);
  for (let v=Math.ceil(y/step)*step;v<=y+height;v+=step) line(v,false);
}

export async function view({files,options,signal,loadScript,base,progress}) {
  const {maxEdge,region}=options, area=region||{x:0,y:0,width:100,height:100}, outputs=[];
  if (area.x+area.width>100.001 || area.y+area.height>100.001) throw invalid('The region extends past the page.','options.region');
  async function add(width,height,paint,page) {
    const w=width*area.width/100, h=height*area.height/100, scale=maxEdge/Math.max(w,h), canvas=make(w*scale,h*scale);
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    await paint(ctx,scale,-width*area.x/100*scale,-height*area.y/100*scale);
    if (options.grid) grid(ctx,area);
    outputs.push({name:'view-'+page+'.jpg',mime:'image/jpeg',bytes:await jpeg(canvas),
      view:{page,width:round(width),height:round(height),unit:pdf?'points':'pixels',region:area,pixels:[canvas.width,canvas.height]}});
    canvas.width=0;
  }
  const pdf=files[0].mime==='application/pdf';
  if (!pdf) {
    for (const [i,file] of files.entries()) {
      signal.throwIfAborted();
      const image=await createImageBitmap(new Blob([file.bytes],{type:file.mime}));
      await add(image.width,image.height,(ctx,k,x,y)=>ctx.drawImage(image,x,y,image.width*k,image.height*k),i+1);
      image.close();progress((i+1)/files.length);
    }
    return {outputs};
  }
  if (files.length>1) throw invalid('View one PDF at a time.','files');
  await base({core:true});
  const doc=await PDFTools.renderDocument(files[0].bytes);
  try {
    const pages=parsePages(options.pages||'1',doc.numPages);
    if (pages.length>6) throw invalid('View at most 6 pages per call.','options.pages');
    for (const number of pages) {
      signal.throwIfAborted();
      const page=await doc.getPage(number), {width,height}=page.getViewport({scale:1});
      await add(width,height,async(ctx,scale,x,y)=>{
        await page.render({canvasContext:ctx,viewport:page.getViewport({scale}),transform:[1,0,0,1,x,y],background:'white'}).promise;
      },number);
      page.cleanup();progress(outputs.length/pages.length);
    }
    return {outputs,pageCount:doc.numPages};
  } finally {await doc.destroy();}
}

/** Paper corners and page gaps, in the exact form that scan and images accept. */
export async function analyzeImages({files,options,signal,loadScript,progress}) {
  const wanted=options.detect, images=[], warnings=[];
  if (wanted!=='cuts') {
    await loadScript('js/document-resources.js','Model4AgentResources');
    await loadScript('js/scan-image.js','PdfScanImage');
    await loadScript('js/scan-detector.js','PdfScanDetector');
  }
  const {detectPageGaps}=wanted==='paper'?{}:await import('../../js/image-gaps.js');
  for (const [i,file] of files.entries()) {
    signal.throwIfAborted();
    const blob=new Blob([file.bytes],{type:file.mime}), item={input:i+1};
    // An <img> applies the EXIF orientation, as the engine does later.
    const url=URL.createObjectURL(blob), image=new Image();
    try {
      image.src=url;await image.decode();
      const {naturalWidth:w,naturalHeight:h}=image;
      Object.assign(item,{width:w,height:h});
      if (wanted!=='cuts') {
        const k=Math.min(1,3200/Math.max(w,h)), canvas=make(w*k,h*k);
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        const points=await PdfScanDetector.detect(canvas,{signal});
        canvas.width=0;
        item.corners=points && PdfScanImage.valid(points)?points.flat().map(v=>Math.round(v*10000)/10000):null;
        if (!item.corners) warnings.push('Input '+(i+1)+': no paper detected.');
      }
      if (detectPageGaps) {
        const {x,y}=detectPageGaps(image);
        item.imageCuts=x.length || y.length?{x:x.map(v=>Math.round(v/w*1e6)/1e6),y:y.map(v=>Math.round(v/h*1e6)/1e6)}:null;
      }
    } finally {URL.revokeObjectURL(url);}
    images.push(item);progress((i+1)/files.length);
  }
  return {data:{images},warnings};
}
