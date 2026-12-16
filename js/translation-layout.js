// Keep source geometry in PDF user space. A plan belongs to one immutable input.
// It is not serialized into TXT, JSON, or any agent response.
import {planNative,applyNative,pruneNative} from './translation-native.js';
import {scanBlocks,clearScan} from './translation-scan.js';
import {translationFonts,put} from './translation-document.js';

const maxFile=64*1024*1024;
const limit=500000;
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const hasLetters=text=>/\p{L}/u.test(text);
const uncertain=text=>/[\uFFFD\p{Co}\p{Cs}\p{Cc}]/u.test(text)||/^(?:https?:\/\/|www\.)|^[^\s]+@[^\s]+\.[^\s]+$/iu.test(text);
const right=b=>b.x+b.width;
const top=b=>b.y+b.height;
const rowOrder=(a,b)=>Math.abs(a.y-b.y)<.3*Math.min(a.height,b.height)?a.x-b.x:b.y-a.y;
function join(a,b,gap) {
  const cjk=/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u;
  return a+((gap>.11||/\s$/.test(a))&&!cjk.test(a.at(-1))&&!cjk.test(b[0])?' ':'')+b;
}

// A single text move can paint several PDF.js runs. Never partly suppress such
// a group, or join columns just because they happen to have the same baseline.
function runBox(items,ids,index,color,view) {
  const runs=ids.map(id=>items[id]).filter(t=>t?.str?.trim());
  if(!runs.length)return;
  const {transform:[,,,size,x,baseline]}=runs[0];
  const y=baseline-.22*size;
  if(!Number.isFinite(size)||size<4||size>240||x<view[0]-.5||y<view[1]-1||y+size>view[3]+1)return;
  let end=x,text='';
  for(const t of runs){
    const [a,b,c,d,left,base]=t.transform;
    if(t.dir!=='ltr'||a<=0||Math.abs(b)>.01||Math.abs(c)>.01||Math.abs(d-size)>.1*size||
        Math.abs(base-baseline)>.15*size||left<end-.15*size||left>end+.7*size||t.width<=0)return;
    text=join(text,t.str.trim().replace(/[\u2f00-\u2fd5]/gu,c=>c.normalize('NFKC')),(left-end)/size);
    end=left+t.width;
  }
  if(!Number.isFinite(end)||end>view[2]+.5||uncertain(text))return;
  return {source:text,x,y,width:end-x,height:size,baseline,groups:[index],color:color||[0,0,0]};
}

// Probe painted pixels only to find spare room in a cell. Pixels are never
// copied into native PDF output. Keep a gap before borders and adjacent ink.
async function allowRoom(page,blocks,signal) {
  if(!blocks.length)return;
  const unscaled=page.getViewport({scale:1,rotation:0});
  const scale=Math.min(2,Math.sqrt(6000000/(unscaled.width*unscaled.height)),6000/Math.max(unscaled.width,unscaled.height));
  if(!Number.isFinite(scale)||scale<.85)return;
  const view=page.getViewport({scale,rotation:0}),canvas=document.createElement('canvas');
  const sx=view.transform[0];
  canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const task=page.render({canvasContext:ctx,viewport:view,background:'#fff'});
  const stop=()=>task.cancel();
  signal?.addEventListener('abort',stop,{once:true});
  try{
    await task.promise;
    const {width,height}=canvas;
    const pixels=ctx.getImageData(0,0,width,height).data;
    let budget=24000000;
    for(const b of blocks){
      const [x0,y0]=view.convertToViewportPoint(b.x,top(b)+b.height*.13);
      const [x1,y1]=view.convertToViewportPoint(right(b),b.y);
      const start=Math.ceil(x1)+1, end=Math.min(width-2,start+Math.ceil(sx*Math.min(180,Math.max(32,b.width*1.6))));
      const y=Math.max(0,Math.floor(y0)),bottom=Math.min(height,Math.ceil(y1));
      if(start>=end||bottom<=y||budget<=0)continue;
      const ref=(y*width+start)*4;
      const same=i=>Math.abs(pixels[i]-pixels[ref])+Math.abs(pixels[i+1]-pixels[ref+1])+Math.abs(pixels[i+2]-pixels[ref+2])<15;
      let edge=start;
      across:for(;edge<end;edge++){
        for(let t=y;t<bottom;t++)if(--budget<=0||!same((t*width+edge)*4))break across;
      }
      const extra=(edge-x1)/sx-3;
      if(extra>0)b.room=b.width+extra;
      // One additional line is allowed only if the whole rectangle below it
      // is empty and uniformly coloured, including the gap between lines.
      if(extra<2||x0<0)continue;
      const floor=bottom+Math.ceil(b.height*sx*1.23)+2;
      if(floor>height)continue;
      let empty=true;
      below:for(let t=bottom;t<floor;t++){
        for(let x=Math.floor(x0);x<edge;x++)if(--budget<=0||!same((t*width+x)*4)){empty=false;break below;}
      }
      if(empty)b.twoLines=true;
    }
  }catch{signal?.throwIfAborted();}finally{
    signal?.removeEventListener('abort',stop);canvas.width=canvas.height=0;
  }
}

async function nativePage(page,lib,items,signal) {
  const plan=await planNative(lib,page,items,signal);
  const matched=new Set(),runs=[];
  let skipped=0;
  for(const [i,g] of plan.groups.entries()){
    for(const id of g.indices)matched.add(id);
    const box=runBox(items,g.indices,i,g.color,page.view);
    if(box)runs.push(box);
    else if(g.indices.some(id=>hasLetters(items[id]?.str||'')))skipped++;
  }
  for(const [i,item] of items.entries())if(!matched.has(i)&&hasLetters(item.str||''))skipped++;
  const lines=[];
  for(const b of runs.sort(rowOrder)){
    const prev=lines.at(-1),gap=prev?(b.x-right(prev))/b.height:0;
    if(prev&&Math.abs(prev.baseline-b.baseline)<.1*b.height&&Math.abs(prev.height-b.height)<.1*b.height&&
        gap>=-.04&&gap<.45&&prev.color.every((v,i)=>Math.abs(v-b.color[i])<.01)){
      prev.source=join(prev.source,b.source,gap);
      prev.width=right(b)-prev.x;prev.groups.push(...b.groups);
    }else lines.push(b);
  }
  const blocks=lines.filter(b=>hasLetters(b.source));
  await allowRoom(page,blocks,signal);
  return {blocks,plan,skipped,images:plan.images||[]};
}

export async function readLayout(file,{source,signal,ocr=true,onProgress=()=>{}}) {
  if((file.size??file.bytes?.byteLength)>maxFile)throw Error('limit');
  const bytes=file.bytes instanceof Uint8Array?file.bytes:new Uint8Array(await file.arrayBuffer());
  if(bytes.length>maxFile)throw Error('limit');
  signal?.throwIfAborted();onProgress(0,'analysing');
  const pdf=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false});
  const total=pdf.getPageCount();
  if(!total||total>200)throw Error('limit');
  const doc=await PDFTools.renderDocument(bytes);
  const pages=[];
  let count=0,chars=0;
  try{
    if(doc.numPages!==total)throw Error('pages');
    for(let i=0;i<total;i++){
      signal?.throwIfAborted();
      let view,scan=false,layout={blocks:[],skipped:1};
      try{
        view=await doc.getPage(i+1);
        const {items}=await view.getTextContent();
        chars+=items.reduce((n,t)=>n+(t.str?.length||0),0);
        if(chars>limit||items.length>40000)throw Error('limit');
        if(items.some(t=>t.str?.trim())){
          layout=await nativePage(view,pdf.getPage(i),items,signal);
        }else if(ocr&&view.rotate===0){
          scan=true;
          const result=await scanBlocks(view,{source,signal,onProgress:f=>onProgress((i+f)/total,'ocr')});
          const blocks=[];
          for(const b of result.blocks){
            chars+=b.text.length;
            if(hasLetters(b.text)&&!uncertain(b.text))blocks.push({...b,source:b.text});
            else if(uncertain(b.text))result.skipped++;
          }
          layout={blocks,skipped:result.skipped||Number(!blocks.length)};
        }
      }catch(e){
        signal?.throwIfAborted();
        if(e.message==='limit')throw e;
        // Page-level extraction errors must never erase the source page.
      }finally{view?.cleanup();}
      count+=layout.blocks.length;
      if(chars>limit||count>25000)throw Error('limit');
      const fallback=pdf.getPage(i).getCropBox();
      pages.push({page:i+1,ocr:scan,...layout,
        view:view?.view?.slice()||[fallback.x,fallback.y,right(fallback),top(fallback)],
        rotation:view?.rotate??pdf.getPage(i).getRotation().angle,userUnit:view?.userUnit||1});
      onProgress((i+1)/total,'analysing');await pause();
    }
  }finally{await doc.destroy();}
  signal?.throwIfAborted();
  return {bytes,pages};
}

// Positions passed to the editor are in the unrotated page coordinate system.
// An OCR selection is made on the rotated viewport, so its horizontal writing
// direction may be along either axis of the underlying PDF.
function frame(block,rotation) {
  const {x,y,width,height}=block;
  const [a,b,ox,oy]={
    0:[1,0,x,y],90:[0,1,x+width,y],
    180:[-1,0,x+width,y+height],270:[0,-1,x,y+height]
  }[rotation];
  const {dx=0,dy=0}=block.placement||{};
  return {a,b,ox:ox+dx,oy:oy+dy,width:b?height:width,height:b?width:height};
}

function initialSize(block,scan,height) {
  if(!block.manual)return height*(scan ? .88 : 1);
  const lines=block.translation?.trim().split(/\r\n?|\n/).length||1;
  return Math.min(96,.88*height/(1+1.18*(lines-1)));
}

// Use the same font runs as put(). Measure ink rather than advances alone:
// CJK top bearings and Latin descenders may extend beyond the nominal line.
function ink(rows,size,baseline,{a,b,ox,oy}) {
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(const [i,row] of rows.entries()){
    let x=0,j=0;
    const y=baseline-i*1.18*size;
    while(j<row.length){
      const font=row[j].font,embed=font.embedder;
      let text='';
      while(j<row.length&&row[j].font===font)text+=row[j++].text;
      const face=embed.font,scale=size/face.unitsPerEm;
      for(const glyph of face.layout(text,embed.fontFeatures).glyphs){
        const box=glyph.bbox;
        left=Math.min(left,x+box.minX*scale);
        right=Math.max(right,x+box.maxX*scale);
        bottom=Math.min(bottom,y+box.minY*scale);
        top=Math.max(top,y+box.maxY*scale);
        x+=glyph.advanceWidth*scale;
      }
    }
  }
  const x0=ox+a*left-b*bottom,y0=oy+b*left+a*bottom;
  const x1=ox+a*right-b*top,y1=oy+b*right+a*top;
  return {x:Math.min(x0,x1),y:Math.min(y0,y1),width:Math.abs(x1-x0),height:Math.abs(y1-y0),size,changed:true};
}

function inside(box,view){
  return box.width>0&&box.height>0&&box.x>=view[0]-.001&&box.y>=view[1]-.001&&
    right(box)<=view[2]+.001&&top(box)<=view[3]+.001;
}

function fit(block,style,scan,rotation,view) {
  const text=block.translation?.trim().normalize('NFC');
  if(block.keep||!text||text.length>3000||/[\uFFFD\p{Co}\p{Cs}]/u.test(text))return;
  if(!block.manual&&!block.placement&&text===block.source.trim())return;
  const local=frame(block,rotation),{height}=local;
  if(![local.ox,local.oy].every(Number.isFinite)||(block.manual&&!inside(block,view)))return;
  const explicit=block.placement?.size!=null;
  const width=explicit?Infinity:block.room||local.width;
  const max=explicit?block.placement.size:initialSize(block,scan,height);
  if(!Number.isFinite(max)||max<=0||max>14400)return;
  const min=explicit?max:Math.min(max,Math.max(6,max*(block.manual ? .33 : .66)));
  const step=Math.max(.5,(max-min)/64);
  for(let size=max;size>=min-.001;size=Math.max(min,size-step)){
    const rows=[...style.wrap(text,width/size)];
    const lines=explicit?Infinity:block.manual?Math.floor(1+(height/size-1)/1.18):block.twoLines?2:1;
    if(rows.length<=lines&&rows.every(row=>row.every(g=>g.char===g.text)&&
        row.reduce((n,g)=>n+g.width*size,0)<=width+.01)){
      const baseline=scan?(height-size)*.5+size*(.19+.59*(rows.length-1)):block.baseline-block.y;
      const box=ink(rows,size,baseline,local);
      if(!inside(box,view))return;
      return {block,rows,size,baseline,box,local,scan};
    }
    if(size<=min)break;
  }
}

function draw(page,{block,rows,size,baseline,local}) {
  const {a,b,ox,oy}=local;
  const color=PDFLib.rgb(...(block.color||[.08,.08,.08]));
  page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(a,b,-b,a,ox,oy));
  for(const [j,row] of rows.entries())put(page,row,0,baseline-size*1.18*j,size,color);
  page.pushOperators(PDFLib.popGraphicsState());
}

// The editor reuses the PDF typesetter, including its glyph bearings and wrap
// decisions. Only interactive previews keep a measurement function alive.
function measureWith(style) {
  return (block,page)=>fit(block,style,page.ocr||!!block.manual,block.manual?page.rotation:0,
    [-Infinity,-Infinity,Infinity,Infinity])?.box;
}

export async function preservePdf(pages,{original,target,signal,loadJapaneseFont,interactive=false,onProgress=()=>{}}) {
  const blocks=pages.flatMap(p=>p.blocks);
  if(blocks.reduce((n,b)=>n+(b.translation?.length||0),0)>limit*3)throw Error('limit');
  const pdf=await PDFLib.PDFDocument.load(original,{updateMetadata:false});
  if(pdf.getPageCount()!==pages.length)throw Error('pages');
  const style=blocks.length||interactive?(await translationFonts(pdf,blocks,{target,signal,loadJapaneseFont,bilingual:false}))(target):null;
  const report={changed:0,kept:0,pages:[]};
  for(const [i,p] of pages.entries()){
    signal?.throwIfAborted();
    const page=pdf.getPage(i);
    const kept=[],boxes=[],changes=[];
    const crop=page.getCropBox();
    const view=p.view||[crop.x,crop.y,right(crop),top(crop)],rotation=p.rotation??page.getRotation().angle;
    for(const [index,b] of p.blocks.entries()){
      const scan=p.ocr||!!b.manual;
      const angle=b.manual?rotation:0;
      const plan=fit(b,style,scan,angle,view);
      const {x,y,width,height}=b;
      boxes.push({x,y,width,height,size:initialSize(b,scan,frame(b,angle).height),changed:false});
      if(plan)changes.push({...plan,index});
      else kept.push(index+1);
    }
    const groups=new Set(changes.filter(c=>!c.scan).flatMap(c=>c.block.groups));
    if(groups.size&&!await applyNative(page,p.plan,groups,signal)){
      for(let j=changes.length-1;j>=0;j--){
        if(changes[j].scan)continue;
        kept.push(changes[j].index+1);changes.splice(j,1);
      }
      kept.sort((a,b)=>a-b);
    }
    // A moved caption must not disappear behind a later scan patch.
    for(const c of changes)if(c.scan)clearScan(page,c.block);
    for(const c of changes){
      draw(page,c);
      boxes[c.index]=c.box;
    }
    const unchanged=kept.length+p.skipped;
    report.pages.push({page:p.page,changed:changes.length,kept:unchanged,indices:kept,skipped:p.skipped,boxes});
    report.changed+=changes.length;report.kept+=unchanged;
    onProgress(.9*(i+1)/pages.length,'export');await pause();
  }
  signal?.throwIfAborted();
  if(report.changed)pruneNative(pdf);
  const bytes=report.changed?await pdf.save({updateFieldAppearances:false}):original.slice();
  signal?.throwIfAborted();onProgress(1,'export');
  return interactive?{bytes,report,measure:measureWith(style)}:{bytes,report};
}
