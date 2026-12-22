import {registerMessages,t} from './bricks-ui.js';
import {readBlocks,removeBlocks,pruneNative} from './block-native.js';
import {translationFonts,put} from './translation-document.js';

const messages={
  load:['無法讀取 PDF，請先解除密碼保護並確認檔案完整。','Cannot open the PDF. Unlock it and check the file.','PDF を開けません。暗号化を解除してファイルを確認してください。'],
  invalid:['找不到原始區塊或位置超出頁面，請重新選取。','The source block is missing or outside the page. Select it again.','元のブロックが見つからないかページ外です。選択し直してください。'],
  size:['頁面或圖片過大，請降低解析度或分批處理。','The page or image is too large. Reduce the resolution or work in batches.','ページまたは画像が大きすぎます。解像度を下げるか分割してください。'],
  text:['請輸入文字。若要清除原內容，請刪除區塊。','Enter text, or delete the block to clear it.','文字を入力するか、ブロックを削除してください。'],
  font:['內附字型無法顯示部分字元，請修改文字。','The bundled font cannot display some characters. Revise the text.','内蔵フォントにない文字があります。文字を変更してください。'],
  fit:['文字放不進區塊，請放大區塊或縮短文字。','Enlarge the block or shorten the text to fit.','文字が収まりません。枠を広げるか文字を減らしてください。'],
  image:['無法讀取圖片，請選擇有效的 PNG 或 JPG。','Cannot read the image. Select a valid PNG or JPEG.','画像を読み取れません。PNG または JPEG を選択してください。'],
  save:['無法套用區塊修改，請檢查檔案或改用手動框選。','Cannot apply the edits. Check the file or select a region manually.','編集を適用できません。ファイルを確認するか範囲を手動で選択してください。']
};
for(const [i,lang] of ['zh-TW','en','ja'].entries()){
  registerMessages(lang,'blockWriter',Object.fromEntries(Object.entries(messages).map(([k,v])=>[k,v[i]])));
}
class EditError extends Error{
  constructor(key){super(t('blockWriter.'+key));}
}
function check(ok,key='invalid'){if(!ok)throw new EditError(key);}
function failure(error,signal,key){
  signal?.throwIfAborted();
  throw error instanceof EditError?error:new EditError(key);
}
const asBytes=data=>data instanceof Uint8Array?data:new Uint8Array(data);
const input=file=>asBytes(file.bytes);
async function open(file,signal){
  signal?.throwIfAborted();
  const data=input(file);
  check(data.length>0&&data.length<=128*1024*1024,'size');
  const pdf=await PDFLib.PDFDocument.load(data,{updateMetadata:false});
  signal?.throwIfAborted();
  const render=await PDFTools.renderDocument(data);
  let closing;
  const close=()=>{
    signal?.removeEventListener('abort',close);
    return closing??=render.destroy().catch(()=>{});
  };
  signal?.addEventListener('abort',close,{once:true});
  if(signal?.aborted||!render.numPages||render.numPages!==pdf.getPageCount()){
    await close();signal?.throwIfAborted();throw new EditError('load');
  }
  return {pdf,render,close};
}

export async function openBlockSource(file,signal){
  try{
    const {pdf,render,close}=await open(file,signal);
    return {pageCount:render.numPages,close,async read(number){
      let view;
      try{
        signal?.throwIfAborted();
        view=await render.getPage(number);
        const result=await readBlocks(pdf.getPage(number-1),view,signal);
        signal?.throwIfAborted();
        return result;
      }catch(error){failure(error,signal,'load');}
      finally{view?.cleanup();}
    }};
  }catch(error){failure(error,signal,'load');}
}

// A local box uses a lower-left origin and positive Y up. Use the actual
// PDF.js inverse transform to respect rotation, CropBox origin and UserUnit.
function frame(page,view,{x,y,width:w,height:h},angle=0){
  const a=((angle%360)+360)%360;
  const origin={0:[x,y+h],90:[x,y],180:[x+w,y],270:[x+w,y+h]}[a];
  check(origin);
  const [left,bottom]=origin;
  const [c,s]=[[1,0],[0,1],[-1,0],[0,-1]][a/90];
  const [ox,oy]=view.convertToPdfPoint(left,bottom);
  const [xx,xy]=view.convertToPdfPoint(left+c,bottom+s);
  const [yx,yy]=view.convertToPdfPoint(left+s,bottom-c);
  page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(xx-ox,xy-oy,yx-ox,yy-oy,ox,oy));
  return s?{w:h,h:w}:{w,h};
}

function bounds(rect,{width,height}){
  check(rect&&[rect.x,rect.y,rect.width,rect.height].every(Number.isFinite));
  check(rect.width>0&&rect.height>0&&rect.x>=-.01&&rect.y>=-.01&&
    rect.x+rect.width<=width+.01&&rect.y+rect.height<=height+.01);
}
function color(hex){
  check(/^#[0-9a-f]{6}$/i.test(hex));
  return PDFLib.rgb(...hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255));
}

async function typeset(pdf,edits,signal){
  const texts=edits.filter(e=>e.kind==='text').map(e=>{
    check(typeof e.text==='string'&&e.text.trim()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(e.text),'text');
    return {translation:e.text.normalize('NFC')};
  });
  if(!texts.length)return;
  check(texts.reduce((n,e)=>n+e.translation.length,0)<=100000,'size');
  try{
    const style=await translationFonts(pdf,texts,{target:'zh-Hant',bilingual:false,signal});
    return style('zh-Hant');
  }catch(error){failure(error,signal,'font');}
}

function paintText(page,view,{edit,block},style){
  const {w,h}=frame(page,view,edit.box,edit.angle??block?.angle??0);
  const text=edit.text.normalize('NFC');
  const max=edit.fontSize??block?.fontSize??Math.min(h,16);
  check(Number.isFinite(max)&&max>0&&max<=14400,'fit');
  // Use the same embedded font and character wrapping as translation output.
  // Reject overflow instead of clipping text or silently dropping the last line.
  function fit(size){
    const rows=[];
    for(const row of style.wrap(text,w/size)){
      check(row.every(g=>g.char===g.text),'font');
      if((1+rows.length*1.2)*size>h+.001||row.reduce((n,g)=>n+g.width,0)*size>w+.001)return;
      rows.push(row);
    }
    return {size,rows};
  }
  let hi=Math.min(max,h),lo=Math.min(max,2);
  check(hi>=lo,'fit');
  let best=fit(hi);
  if(!best){
    best=fit(lo);check(best,'fit');
    for(let i=0;i<14;i++){
      const mid=(hi+lo)/2,trial=fit(mid);
      if(trial){best=trial;lo=mid;}else hi=mid;
    }
  }
  const {rows}=best;
  // Font advances alone omit side bearings, accents and descenders. Check
  // the final shaped rows in em units using the same Noto font as put().
  let left=0,right=0,top=-Infinity,bottom=Infinity;
  for(const [i,row] of rows.entries()){
    if(!row.length)continue;
    const {font,fontFeatures}=row[0].font.embedder;
    const unit=font.unitsPerEm;
    let x=0;
    for(const glyph of font.layout(row.map(g=>g.text).join(''),fontFeatures).glyphs){
      const b=glyph.bbox;
      left=Math.min(left,x+b.minX/unit);
      right=Math.max(right,x+b.maxX/unit);
      top=Math.max(top,b.maxY/unit-1.2*i);
      bottom=Math.min(bottom,b.minY/unit-1.2*i);
      x+=glyph.advanceWidth/unit;
    }
  }
  check(top>bottom&&right>left,'font');
  const size=Math.min(best.size,w/(right-left),h/(top-bottom));
  check(Number.isFinite(size)&&size>=Math.min(max,2)-.001,'fit');
  const lineHeight=1.2*size;
  // The extracted baseline is a viewport Y coordinate. It is meaningful
  // only for an unrotated single line in its original-height box.
  const keepBaseline=rows.length===1&&!block?.angle&&Number.isFinite(block?.baseline)&&Math.abs(h-block.height)<.01;
  const preferred=keepBaseline?block.y+h-block.baseline:(h+size+(rows.length-1)*lineHeight)/2-.84*size;
  const first=Math.max(-bottom*size,Math.min(h-top*size,preferred));
  const ink=color(edit.color??block?.color??'#111111');
  rows.forEach((row,i)=>put(page,row,-left*size,first-i*lineHeight,size,ink));
  page.pushOperators(PDFLib.popGraphicsState());
}

async function png(pdf,canvas,signal){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  check(blob,'image');signal?.throwIfAborted();
  const image=await pdf.embedPng(await blob.arrayBuffer());
  // Release the raw RGBA planes before the next large page is rendered.
  await image.embed();
  return image;
}
async function loadImage(pdf,edit,signal){
  const bytes=asBytes(edit.imageBytes);
  check(bytes.length&&bytes.length<=64*1024*1024,'size');
  const jpeg=bytes[0]===255&&bytes[1]===216;
  check(jpeg||bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71,'image');
  const canvas=document.createElement('canvas');
  let bitmap;
  try{
    bitmap=await createImageBitmap(new Blob([bytes],{type:jpeg?'image/jpeg':'image/png'}));
    signal?.throwIfAborted();
    check(bitmap.width*bitmap.height<=48000000&&Math.max(bitmap.width,bitmap.height)<=16384,'size');
    // Normalize EXIF orientation exactly as the browser does for the picker.
    canvas.width=bitmap.width;canvas.height=bitmap.height;
    canvas.getContext('2d').drawImage(bitmap,0,0);
    if(!jpeg)return await png(pdf,canvas,signal);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.96));
    check(blob,'image');signal?.throwIfAborted();
    return await pdf.embedJpg(await blob.arrayBuffer());
  }catch(error){failure(error,signal,'image');}
  finally{bitmap?.close();canvas.width=canvas.height=0;}
}

function paintImage(page,view,{edit,block,image}){
  const {w,h}=frame(page,view,edit.box,edit.angle??0);
  const {fit='contain'}=edit;
  check(['contain','cover','stretch'].includes(fit));
  const original=image||block;
  const scale=fit==='cover'?Math.max(w/original.width,h/original.height):Math.min(w/original.width,h/original.height);
  const width=fit==='stretch'?w:original.width*scale,height=fit==='stretch'?h:original.height*scale;
  const x=(w-width)/2,y=(h-height)/2;
  page.pushOperators(PDFLib.rectangle(0,0,w,h),PDFLib.clip(),PDFLib.endPath());
  if(image)page.drawImage(image,{x,y,width,height});
  else{
    // Move a native XObject without rasterizing or changing its mask. Recover
    // the orientation of its unit square within the displayed source box.
    const [a,b,c,d,e,f]=block.matrix;
    const point=(px,py)=>{
      const [u,v]=view.convertToViewportPoint(px,py);
      return [x+(u-block.x)*width/block.width,y+height-(v-block.y)*height/block.height];
    };
    const [ox,oy]=point(e,f),[xx,xy]=point(e+a,f+b),[yx,yy]=point(e+c,f+d);
    const key=page.node.newXObject('MovedImage',block.imageRef);
    page.pushOperators(PDFLib.concatTransformationMatrix(xx-ox,xy-oy,yx-ox,yy-oy,ox,oy),PDFLib.drawObject(key));
  }
  page.pushOperators(PDFLib.popGraphicsState());
}

// A manually selected rectangle may be part of a scan or a shared form.
// Replace the entire affected background, excluding annotations, and repaint
// the edited blocks on top. Other pages retain their original PDF operators.
async function flatten(pdf,page,source,view,changes,signal){
  const {width,height}=view;
  const scale=Math.min(2,Math.sqrt(15000000/(width*height)),14000/Math.max(width,height));
  check(scale>=.25,'size');
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
  const sx=canvas.width/width,sy=canvas.height/height;
  const ctx=canvas.getContext('2d');
  check(ctx,'size');
  const task=source.render({canvasContext:ctx,viewport:view,transform:[sx,0,0,sy,0,0],annotationMode:0,background:'white'});
  const stop=()=>task.cancel();
  signal?.addEventListener('abort',stop,{once:true});
  try{
    await task.promise;signal?.throwIfAborted();
    // Capture any non-native image moves before masking overlapping sources.
    for(const change of changes){
      if(!change.capture)continue;
      const {x,y,width,height}=change.source;
      const cut=document.createElement('canvas');
      cut.width=Math.ceil(width*sx);cut.height=Math.ceil(height*sy);
      try{
        cut.getContext('2d').drawImage(canvas,x*sx,y*sy,width*sx,height*sy,0,0,cut.width,cut.height);
        change.image=await png(pdf,cut,signal);
      }finally{cut.width=cut.height=0;}
    }
    for(const {edit,source:rect} of changes){
      const {x,y,width:w,height:h}=rect;
      const left=Math.floor(x*sx),top=Math.floor(y*sy);
      const background=edit.background??'#ffffff';
      check(/^#[0-9a-f]{6}$/i.test(background));
      ctx.fillStyle=background;
      ctx.fillRect(left,top,Math.ceil((x+w)*sx)-left,Math.ceil((y+h)*sy)-top);
    }
    const backdrop=await png(pdf,canvas,signal);
    const key=PDFLib.PDFName.of;
    page.node.set(key('Contents'),pdf.context.obj([]));
    page.node.set(key('Resources'),pdf.context.obj({}));
    frame(page,view,{x:0,y:0,width,height});
    page.drawImage(backdrop,{x:0,y:0,width,height});
    page.pushOperators(PDFLib.popGraphicsState());
  }finally{signal?.removeEventListener('abort',stop);canvas.width=canvas.height=0;}
}

// pdf-lib saves every object in its context, including detached streams. Walk
// the trailer graph after embedding so unused images and old content are omitted
// while other pages' shared XObjects, annotations and links remain reachable.
async function compact(pdf,signal){
  await pdf.flush();
  signal?.throwIfAborted();
  pruneNative(pdf);
  const {PDFArray,PDFDict,PDFRef,PDFStream}=PDFLib,ctx=pdf.context;
  const reachable=new Set(),stack=Object.values(ctx.trailerInfo);
  while(stack.length){
    const object=stack.pop();
    if(!object||reachable.has(object))continue;
    reachable.add(object);
    if(object instanceof PDFRef)stack.push(ctx.lookup(object));
    else if(object instanceof PDFStream)stack.push(object.dict);
    else if(object instanceof PDFArray)for(const item of object.asArray())stack.push(item);
    else if(object instanceof PDFDict)for(const item of object.values())stack.push(item);
  }
  for(const [ref] of ctx.enumerateIndirectObjects())if(!reachable.has(ref))ctx.delete(ref);
}

async function applyPage(pdf,page,source,edits,style,signal){
  const view=source.getViewport({scale:1});
  const analysis=await readBlocks(page,source,signal);
  const byId=new Map(analysis.blocks.map(block=>[block.id,block]));
  const changes=[],ids=[];
  let raster=false;
  for(const edit of edits){
    signal?.throwIfAborted();
    const block=edit.manual?null:byId.get(edit.id);
    check(edit.manual||block);
    check(['image','text','delete'].includes(edit.kind));
    const rect=block||edit.source;
    bounds(rect,view);
    if(edit.kind!=='delete')bounds(edit.box,view);
    const change={edit,block,source:rect};
    if(!block?.native)raster=true;
    else ids.push(edit.id);
    if(edit.kind==='image'){
      if(edit.imageBytes)change.image=await loadImage(pdf,edit,signal);
      else{
        check(block?.kind==='image','image');
        if(!block.imageRef||!block.matrix||!pdf.context.lookup(block.imageRef)){
          change.capture=true;raster=true;
        }
      }
    }
    changes.push(change);
  }
  signal?.throwIfAborted();
  if(!raster)raster=!await removeBlocks(page,analysis,ids,signal);
  if(raster)await flatten(pdf,page,source,view,changes,signal);
  page.node.delete(PDFLib.PDFName.of('Thumb'));
  for(const change of changes){
    signal?.throwIfAborted();
    if(change.edit.kind==='text')paintText(page,view,change,style);
    if(change.edit.kind==='image')paintImage(page,view,change);
  }
  return raster;
}

export async function writeBlocks({file,edits,signal,onProgress}){
  let session;
  try{
    signal?.throwIfAborted();
    check(Array.isArray(edits)&&edits.length<=2000,'size');
    const flattened=[];
    if(!edits.length)return {bytes:input(file).slice(),flattened};
    session=await open(file,signal);
    const {pdf,render}=session;
    const pages=new Map();
    for(const edit of edits){
      const n=edit.page;
      check(Number.isInteger(n)&&n>0&&n<=render.numPages&&typeof edit.id==='string');
      if(!pages.has(n))pages.set(n,new Map());
      const changes=pages.get(n);
      check(!changes.has(edit.id));
      changes.set(edit.id,edit);
    }
    const style=await typeset(pdf,edits,signal);
    let current=0;
    for(const [n,changes] of pages){
      signal?.throwIfAborted();
      const source=await render.getPage(n);
      try{
        if(await applyPage(pdf,pdf.getPage(n-1),source,changes.values(),style,signal))flattened.push(n);
      }finally{source.cleanup();}
      onProgress?.({current:++current,total:pages.size});
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    signal?.throwIfAborted();
    await compact(pdf,signal);
    const bytes=await pdf.save({updateFieldAppearances:false});
    signal?.throwIfAborted();
    return {bytes,flattened:flattened.sort((a,b)=>a-b)};
  }catch(error){failure(error,signal,'save');}
  finally{await session?.close();}
}
