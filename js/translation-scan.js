// Image-only pages. Keep the scan intact and cover only confidently read
// horizontal lines on a plain light background. This is not redaction.
const languages = {'zh-Hant':'chi_tra',en:'eng',ja:'jpn'};

function candidate(line, canvas) {
  const text = line.text?.trim().replace(/(\p{sc=Han}|\p{sc=Katakana}|\p{sc=Hiragana})\s+(?=\p{sc=Han}|\p{sc=Katakana}|\p{sc=Hiragana})/gu,'$1');
  const {bbox,confidence,words,baseline}=line;
  if (!bbox || !text || !/\p{L}/u.test(text) || /[\u0000-\u001f\ufffd]/u.test(text) ||
      !(confidence>=83) || !words?.length || words.some(w=>!(w.confidence>=60) || !w.bbox)) return;
  const {x0,y0,x1,y1}=bbox, width=x1-x0, height=y1-y0;
  if (![x0,x1,y0,y1].every(Number.isSafeInteger) || height<10 || width<height*.65 ||
      width*height>2000000 || !baseline || Math.abs(baseline.y1-baseline.y0)>.22*height) return;
  // Don't combine labels across a column break into a single opaque block.
  for (let i=1;i<words.length;i++)
    if (words[i].bbox.x0-words[i-1].bbox.x1>height*1.3) return;
  const pad=Math.max(3,Math.min(10,Math.ceil(height*.15)));
  if (x0<pad || y0<pad || x1+pad>canvas.width || y1+pad>canvas.height) return;
  return {text,confidence,x0:x0-pad,y0:y0-pad,x1:x1+pad,y1:y1+pad};
}

// Inspect the entire outer ring. Even a single rule crossing the patch,
// a clipped letter or a colored illustration should keep the original.
function plainBackground(ctx, box) {
  const width=box.x1-box.x0, height=box.y1-box.y0;
  const data=ctx.getImageData(box.x0,box.y0,width,height).data;
  const color=[0,0,0];
  for (let i=0;i<width;i++) for (let c=0;c<3;c++)
    color[c]+=data[i*4+c]+data[((height-1)*width+i)*4+c];
  for (let i=0;i<3;i++) color[i]=Math.round(color[i]/(width*2));
  if (Math.min(...color)<200) return;
  let ink=0;
  for (let y=0;y<height;y++) {
    let run=0;
    for (let x=0;x<width;x++) {
      const i=(y*width+x)*4;
      const r=color[0]-data[i], g=color[1]-data[i+1], b=color[2]-data[i+2];
      const delta=Math.max(Math.abs(r),Math.abs(g),Math.abs(b));
      if (delta>25 && (x<2 || x>=width-2 || y<2 || y>=height-2)) return;
      if (delta>45 && Math.max(r,g,b)-Math.min(r,g,b)>70) return;
      if (Math.min(r,g,b)>65) {
        if (++run>height*1.5) return;
        ink++;
      } else run=0;
    }
  }
  const density=ink/(width*height);
  if (density>.025 && density<.55) return color;
}

function overlaps(a,b) {
  return a.x0<b.x1 && b.x0<a.x1 && a.y0<b.y1 && b.y0<a.y1;
}

export async function scanBlocks(page,{source,signal,onProgress=()=>{}}) {
  if (!Object.hasOwn(languages,source)) throw Error('language');
  const language=languages[source];
  const report=f=>{signal?.throwIfAborted();onProgress(f,'ocr');signal?.throwIfAborted();};
  report(0);
  const view=page.getViewport({scale:1});
  const scale=Math.min(3,Math.sqrt(12000000/(view.width*view.height)),12000/Math.max(view.width,view.height));
  // A turned page or a very large scan cannot be safely patched using a
  // horizontal baseline at this resolution.
  if (view.rotation || !Number.isFinite(scale) || scale<.75 || view.width<1 || view.height<1) {
    report(1);return {blocks:[],skipped:1};
  }
  const viewport=page.getViewport({scale});
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  try {
    const task=page.render({canvasContext:ctx,viewport,background:'#fff',annotationMode:0});
    const stop=()=>task.cancel();
    signal?.addEventListener('abort',stop,{once:true});
    try {await task.promise;}
    finally {signal?.removeEventListener('abort',stop);signal?.throwIfAborted();}
    report(.08);
    const png=await new Promise(resolve=>canvas.toBlob(resolve));
    if (!png) throw Error('engine');
    const bytes=await png.arrayBuffer();
    report(.1);
    const result=await globalThis.PDFOCR.recognizeLines(bytes,{language,signal,
      onProgress:f=>{if(!signal?.aborted)onProgress(.1+.8*f,'ocr');}});
    report(.9);
    const lines=result.flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[]));
    if (lines.length>2000) {report(1);return {blocks:[],skipped:lines.length};}
    const candidates=lines.map(line=>candidate(line,canvas));
    const blocks=[];
    for (const [i,box] of candidates.entries()) {
      // If another detected line would be covered, leave both in place.
      if (!box || lines.some((line,j)=>j!==i && line.bbox && overlaps(box,candidates[j]||line.bbox))) continue;
      const background=plainBackground(ctx,box);
      if (!background) continue;
      // Inverting the actual PDF.js viewport handles user units and CropBox offsets.
      const [x,y]=viewport.convertToPdfPoint(box.x0,box.y1);
      const [right,top]=viewport.convertToPdfPoint(box.x1,box.y0);
      blocks.push({text:box.text,confidence:box.confidence,x,y,width:right-x,height:top-y,background});
    }
    report(1);
    return {blocks,skipped:Math.max(1,lines.length)-blocks.length};
  } finally {canvas.width=canvas.height=1;}
}

// Called only after the translated text and its glyphs have passed fit checks.
export function clearScan(page,{x,y,width,height,background}) {
  page.drawRectangle({x,y,width,height,borderWidth:0,
    color:globalThis.PDFLib.rgb(...background.map(c=>c/255))});
}
