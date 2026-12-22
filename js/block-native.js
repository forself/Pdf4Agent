import {contents,contentDigest,showOperands,decodeRuns,align,imageBounds,applyNative} from './translation-native.js';
export {pruneNative} from './translation-native.js';

// Work in the displayed CropBox coordinate system throughout the editor.
function clipped(view,points){
  const x=Math.max(0,Math.min(...points.map(p=>p[0])));
  const y=Math.max(0,Math.min(...points.map(p=>p[1])));
  const width=Math.min(view.width,Math.max(...points.map(p=>p[0])))-x;
  const height=Math.min(view.height,Math.max(...points.map(p=>p[1])))-y;
  if(width>.1&&height>.1)return {x,y,width,height};
}
function textRect(view,item){
  const [a,b,,,x,y]=item.transform;
  const norm=Math.hypot(a,b),h=item.height||norm;
  if(!norm||!h||!item.width)return;
  const ux=a/norm,uy=b/norm;
  const point=(i,j)=>view.convertToViewportPoint(x+i*ux-j*uy,y+i*uy+j*ux);
  const bounds=clipped(view,[point(0,h*.87),point(item.width,h*.87),point(0,-h*.23),point(item.width,-h*.23)]);
  if(!bounds)return;
  const [l,t]=point(0,0),[r,v]=point(1,0);
  const angle=(Math.atan2(v-t,r-l)*180/Math.PI+360)%360;
  return {...bounds,fontSize:h*Math.hypot(r-l,v-t),baseline:t,angle:Math.round(angle/90)*90%360,
    straight:Math.abs(angle/90-Math.round(angle/90))<.001};
}
function textBlocks(view,items,groups){
  const used=new Set(),blocks=[],boxes=items.map(item=>item.str?.trim()?textRect(view,item):null);
  function add(indices,group,index){
    const lines=indices.map(n=>boxes[n]).filter(Boolean);
    if(!lines.length)return;
    const first=lines[0];
    if(group&&(!lines.every(l=>l.angle===first.angle&&l.straight)||
       lines.length>1&&lines.some(l=>l.angle||Math.abs(l.baseline-first.baseline)>first.fontSize*.2)))return;
    const region=clipped(view,lines.flatMap(r=>[[r.x,r.y],[r.x+r.width,r.y+r.height]]));
    if(!region)return;
    const text=items.slice(indices[0],indices.at(-1)+1).map(it=>it.str||'').join('');
    const color=group?'#'+group.color.map(c=>Math.round(c*255).toString(16).padStart(2,'0')).join(''):'#111111';
    blocks.push({...first,...region,id:'t'+indices[0],kind:'text',text,color,group:index,native:!!group});
    for(const n of indices)used.add(n);
  }
  groups.forEach((group,i)=>add(group.indices,group,i));
  boxes.forEach((box,i)=>{if(box&&!used.has(i))add([i]);});
  return blocks.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)));
}
// Match only direct image invocations in page content, never a shared image
// inside a form. A mismatch between PDF.js and the source disables rewriting.
function matchImages(lib,draws,trace){
  const {PDFName,PDFRef}=PDFLib,resources=lib.node.Resources(),map=new Map();
  const objects=resources?.lookup(PDFName.of('XObject'));
  if(!objects)return map;
  const images=[];
  for(const draw of draws){
    const name=PDFName.of(draw.name),ref=objects.get(name),object=objects.lookup(name);
    const type=object?.dict?.lookup(PDFName.of('Subtype'));
    if(type===PDFName.of('Form'))continue;
    if(type!==PDFName.of('Image')||!(ref instanceof PDFRef))return map;
    images.push({...draw,name,ref});
  }
  if(images.length!==trace.length)return map;
  images.forEach((draw,i)=>{
    if(trace[i].index!=null&&!draw.tagged)map.set(trace[i].index,{draw,matrix:trace[i].matrix,imageRef:draw.ref});
  });
  return map;
}

export async function readBlocks(lib,page,signal){
  signal?.throwIfAborted();
  const view=page.getViewport({scale:1});
  const {OPS}=await PDFTools.pdfjs();
  const [{items},ops]=await Promise.all([page.getTextContent(),page.getOperatorList({annotationMode:0})]);
  signal?.throwIfAborted();
  const trace=[],boxes=imageBounds(ops,OPS,trace);
  let images=new Map(),groups=[],digest;
  const draws=[];
  try{
    const {bytes}=await contents(lib,signal);
    const shows=showOperands(bytes,draws);
    digest=await contentDigest(bytes);
    images=matchImages(lib,draws,trace);
    groups=align(decodeRuns(ops,shows,OPS),items);
  }catch{signal?.throwIfAborted();}
  const blocks=textBlocks(view,items,groups);
  for(const [i,b] of boxes.entries()){
    const region=clipped(view,[view.convertToViewportPoint(b.x,b.y),view.convertToViewportPoint(b.x+b.width,b.y+b.height)]);
    if(region)blocks.push({...region,id:'i'+i,kind:'image',native:images.has(i),...images.get(i)});
  }
  return {width:view.width,height:view.height,blocks,plan:{groups,digest,draws}};
}

export async function removeBlocks(lib,{blocks,plan},ids,signal){
  const text=new Set(),images=[],byId=new Map(blocks.map(b=>[b.id,b]));
  for(const id of ids){
    const block=byId.get(id);
    if(!block?.native)return false;
    if(block.kind==='text')text.add(block.group);
    else images.push(block.draw);
  }
  if(!await applyNative(lib,plan,text,signal,images))return false;
  // Clone the resource dictionaries before writing. A second Do referencing
  // the same name still needs the original resource, as may a different page.
  const {PDFName}=PDFLib;
  const resources=lib.node.Resources()?.clone();
  if(resources){
    const objects=resources.lookup(PDFName.of('XObject'))?.clone();
    if(objects){
      const removed=new Set(images.map(d=>d.start));
      const keep=new Set(plan.draws.filter(d=>!removed.has(d.start)).map(d=>PDFName.of(d.name)));
      for(const {name} of images)if(!keep.has(name))objects.delete(name);
      resources.set(PDFName.of('XObject'),objects);
    }
    const fonts=resources.lookup(PDFName.of('Font'))?.clone();
    if(fonts)resources.set(PDFName.of('Font'),fonts);
    lib.node.set(PDFName.of('Resources'),resources);
  }
  return true;
}
