/** Versioned form templates. Regions use fractions of the visible page,
 * measured from the top left after CropBox, UserUnit and page rotation.
 * No source PDF or recognized values are embedded in the template.
 */
import {write as writeOffice} from './office-export-writers.js';

const messages = {
  template:['欄位範本無效，請檢查版本與格式。','Invalid field template or version.','フィールドテンプレートの形式またはバージョンが不正です。'],
  fields:['請設定 1 至 100 個欄位。','Set up 1–100 fields.','項目は 1～100 件で設定してください。'],
  name:['欄位名稱不可空白、重複或使用保留字。','Field names must be unique, nonempty and not reserved.','項目名は空欄、重複、予約語を避けてください。'],
  region:['頁碼或欄位範圍無效。','Invalid page number or region.','ページ番号または範囲が無効です。'],
  missing:['找不到可擷取的 AcroForm 欄位，請改用框選範本。','No readable AcroForm fields. Try a region template.','読み取れる AcroForm 項目がありません。範囲指定をお試しください。'],
  file:['無法讀取 PDF，請確認檔案完整且未加密。','Select an intact, unlocked PDF.','暗号化されていない有効な PDF を選択してください。'],
  blank:['欄位沒有文字，請確認範圍或使用 OCR','No text. Check the region or enable OCR','文字がありません。範囲を確認するか OCR を有効にしてください'],
  invalid:['格式不符，已保留原文供核對','Unexpected format. Original value kept for review','書式が一致しないため元の文字を保持しました'],
  keyword:['範圍內找不到關鍵字','Keyword not found in this region','範囲内にキーワードがありません'],
  limit:['超過欄位擷取上限，請縮小選取範圍或分批處理。','Field extraction limit exceeded. Use smaller regions or batches.','項目抽出の上限を超えました。範囲またはバッチを小さくしてください。'],
  format:['請選擇 JSON、CSV 或 XLSX。','Choose JSON, CSV or XLSX.','JSON、CSV または XLSX を選択してください。'],
  reading:['正在讀取欄位…','Reading fields…','項目を読み込み中…'],
};
const tr = (locale,key) => messages[key][locale==='zh-TW'?0:locale==='ja'?2:1];
const fail = (locale,key) => {throw Object.assign(new Error(tr(locale,key)),{code:'VALIDATION_ERROR'});};
const validKeys = (value,keys) => value && typeof value==='object' && !Array.isArray(value) &&
  [Object.prototype,null].includes(Object.getPrototypeOf(value)) && Object.keys(value).every(k=>keys.includes(k));
const isName = s => typeof s==='string' && s.length<=128 && s.trim() && !/[\x00-\x1f\x7f]/.test(s) &&
  !['__proto__','constructor','prototype'].includes(s.trim());

export const fieldTypes = Object.freeze(['text','number','date','phone']);
export const fieldOcr = Object.freeze(['off','chi_tra','eng','jpn']);

export function validateTemplate(template,locale='en') {
  if (template==null) template={version:1,mode:'acroform'};
  if (!validKeys(template,['version','mode','fields','ocr']) || template.version!==1 ||
      !['acroform','regions'].includes(template.mode)) fail(locale,'template');
  const {mode,fields=[],ocr='off'}=template;
  if (!fieldOcr.includes(ocr) || !Array.isArray(fields) || fields.length>100 ||
      (mode==='acroform' && (fields.length || ocr!=='off'))) fail(locale,'template');
  const names=new Set();
  const normalized=fields.map(field=>{
    if (!validKeys(field,['name','type','page','x','y','width','height','after'])) fail(locale,'template');
    const {name,type='text',page=1,x,y,width,height,after=''}=field;
    if (!isName(name) || names.has(name.trim())) fail(locale,'name');
    names.add(name.trim());
    if (!fieldTypes.includes(type) || typeof after!=='string' || after.length>80 || /[\x00-\x1f\x7f]/.test(after)) fail(locale,'template');
    if (!Number.isInteger(page) || page<1 || page>10000 || ![x,y,width,height].every(Number.isFinite) ||
        x<0 || y<0 || width<=0 || height<=0 || x+width>1.00000001 || y+height>1.00000001) fail(locale,'region');
    return {name:name.trim(),type,page,x,y,width,height,...(after.trim()?{after:after.trim()}:{})};
  });
  return {version:1,mode,fields:normalized,ocr};
}

function checkSize(rows,locale) {
  if (!Array.isArray(rows) || !rows.length || rows.length>10000) fail(locale,'limit');
  const keys=new Set();
  let total=0;
  for (const row of rows) {
    if (!row || typeof row!=='object' || Array.isArray(row)) fail(locale,'format');
    for (const [name,value] of Object.entries(row)) {
      if (!isName(name)) fail(locale,'name');
      if (value!=null && !['string','number','boolean'].includes(typeof value)) fail(locale,'format');
      if (typeof value==='number' && !Number.isFinite(value)) fail(locale,'format');
      const length=String(value??'').length;
      total+=length + name.length;
      keys.add(name);
      if (keys.size>1000 || length>32767 || total>16000000) fail(locale,'limit');
    }
  }
  if (!keys.size || rows.length*keys.size>500000) fail(locale,'limit');
  return Array.from(keys);
}
function csvCell(value) {
  let text=String(value??'');
  // Spreadsheets may interpret an untrusted CSV header or cell as a formula
  // even if the text is quoted. Prefix potentially active text as literal.
  if (typeof value==='string' && /^(?:[\t\r\n]|[\s\u200b-\u200f]*[=+\-@＝＋－＠])/u.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}

export async function exportRows(rows,format='json',locale='en') {
  const keys=checkSize(rows,locale);
  const utf8=new TextEncoder();
  if (format==='json') return utf8.encode(JSON.stringify(rows,null,2)+'\n');
  const matrix=[keys,...rows.map(row=>keys.map(key=>Object.hasOwn(row,key)?row[key]??'':''))];
  if (format==='csv') return utf8.encode('\uFEFF'+matrix.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n');
  if (format!=='xlsx') fail(locale,'format');
  const table={rows:matrix.map((row,i)=>row.map((value,j)=>({value,bold:i===0,x:j*150})))};
  const page={number:1,width:600,height:800,sheetName:'Fields',tables:[table]};
  return (await writeOffice('xlsx',{pages:[page]})).bytes;
}

export async function extractRows(bytes,template,context={}) {
  const {signal,language='en',onProgress,onWarning}=context;
  const spec=validateTemplate(template,language);
  signal?.throwIfAborted();
  onProgress?.(0,tr(language,'reading'));
  const row=Object.create(null);
  if (spec.mode==='acroform') {
    const fields=await globalThis.PDFAdvanced.inspectForms(bytes,{locale:language});
    signal?.throwIfAborted();
    for (const {name,type,value} of fields) {
      if (type==='unsupported' || type==='signature') continue;
      if (!isName(name) || Object.hasOwn(row,name)) fail(language,'name');
      row[name]=Array.isArray(value)?value.join('\n'):value;
    }
    if (!Object.keys(row).length) fail(language,'missing');
  } else {
    if (!spec.fields.length) fail(language,'fields');
    const text=await readRegions(bytes,spec,context);
    spec.fields.forEach((field,index)=>{
      let raw=text[index].trim();
      if (field.after) {
        // Literal labels only. An unknown label must not silently export
        // unrelated text from a larger search region.
        const line=raw.split(/\r?\n/).find(candidate=>candidate.includes(field.after));
        if (line===undefined) {
          onWarning?.(tr(language,'keyword')+' · '+field.name);
          row[field.name]='';
          return;
        }
        raw=line.slice(line.indexOf(field.after)+field.after.length).replace(/^\s*[:：]?\s*/u,'').trim();
      }
      const parsed=parseField(raw,field.type);
      if (!raw || parsed==null) onWarning?.(tr(language,raw?'invalid':'blank')+' · '+field.name);
      row[field.name]=parsed??raw;
    });
  }
  checkSize([row],language);
  onProgress?.(1,tr(language,'reading'));
  return [{...row}];
}

function parseField(raw,type) {
  if (!raw || type==='text') return raw;
  const clean=raw.normalize('NFKC').trim();
  if (type==='number') {
    const value=clean.replace(/^(?:NT\$|\$)\s*/i,'');
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) return;
    if (value.replace(/\D/g,'').length>15) return;
    return Number(value.replaceAll(',',''));
  }
  if (type==='phone') {
    const digits=clean.replace(/[ ()-]/g,'');
    if (/^\+?\d{7,15}(?:#\d{1,6})?$/.test(digits)) return raw;
    return;
  }
  const parts=/^(民國)?\s*(\d{1,4})\s*[./年-]\s*(\d{1,2})\s*[./月-]\s*(\d{1,2})日?$/.exec(clean);
  if (!parts || Number(parts[2])<1 || (parts[1] && parts[2].length>3)) return;
  const year=Number(parts[2])+(parts[2].length<=3?1911:0),month=Number(parts[3]),day=Number(parts[4]);
  const date=new Date(Date.UTC(year,month-1,day));
  if (date.getUTCFullYear()===year && date.getUTCMonth()+1===month && date.getUTCDate()===day) {
    return date.toISOString().slice(0,10);
  }
}

const pdfAsset = file=>new URL('../vendor/pdfjs/'+file,import.meta.url).href;
export async function openFieldPdf(bytes,signal,language='en') {
  signal?.throwIfAborted();
  const disk=globalThis.Pdf4AgentFileEngines;
  const pdfjs=disk?await disk.pdfjs():globalThis.Pdf4AgentResources?await globalThis.Pdf4AgentResources.pdfjs(signal):await import(pdfAsset('pdf.mjs'));
  if (!disk&&!globalThis.Pdf4AgentResources) pdfjs.GlobalWorkerOptions.workerSrc=pdfAsset('pdf.worker.mjs');
  signal?.throwIfAborted();
  const data=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes);
  const loading=pdfjs.getDocument({data,isEvalSupported:false,
    cMapUrl:pdfAsset('cmaps/'),cMapPacked:true,standardFontDataUrl:pdfAsset('standard_fonts/'),
    wasmUrl:pdfAsset('wasm/'),...disk?.pdfOptions});
  const stop=()=>loading.destroy().catch(()=>{});
  loading.onPassword=stop;
  signal?.addEventListener('abort',stop,{once:true});
  try {
    const doc=await loading.promise;
    signal?.throwIfAborted();
    return doc;
  } catch {
    await stop();
    signal?.throwIfAborted();
    fail(language,'file');
  } finally { signal?.removeEventListener('abort',stop); }
}

// Use the displayed PDF.js viewport for both drawing and selecting. This keeps
// rectangles aligned on rotated MediaBoxes and after cropping a page.
export async function paintFieldCanvas(page,canvas,{scale,region,signal}) {
  signal?.throwIfAborted();
  const viewport=page.getViewport({scale});
  const {width,height,x,y}=region||{width:1,height:1,x:0,y:0};
  canvas.width=Math.max(1,Math.ceil(viewport.width*width));
  canvas.height=Math.max(1,Math.ceil(viewport.height*height));
  const task=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport,
    background:'rgb(255,255,255)',transform:[1,0,0,1,-x*viewport.width,-y*viewport.height]});
  const stop=()=>task.cancel();
  signal?.addEventListener('abort',stop,{once:true});
  try { await task.promise; }
  finally { signal?.removeEventListener('abort',stop); signal?.throwIfAborted(); }
}

// PDF.js can group a label and its value in one item. Estimate character
// centres within a run from its total advance and relative glyph widths.
// Positioning is approximate for ligatures, unusual fonts or vertical text.
function textRuns(content,view,language) {
  const ctx=document.createElement('canvas').getContext('2d');
  const measures=new Map(),runs=[];
  const [a,b,c,d,e,f]=view.transform;
  let length=0;
  for (const item of content.items) {
    if (!item.str?.trim() || !item.transform?.every(Number.isFinite)) continue;
    length+=item.str.length;
    if (length>250000) fail(language,'limit');
    const [u,v,r,s,x,y]=item.transform;
    const angle=Math.atan2(b*u+d*v,a*u+c*v);
    const advance=Math.max(.1,Math.abs(item.width)*Math.hypot(a,b));
    const font=content.styles[item.fontName]||{};
    const height=Math.max(1,Math.hypot(a*r+c*s,b*r+d*s));
    const offset=Number.isFinite(font.ascent)?Math.max(.1,Math.min(.6,font.ascent-.5)):.32;
    const px=a*x+c*y+e+offset*(a*r+c*s),py=b*x+d*y+f+offset*(b*r+d*s);
    const family=/mono/i.test(font.fontFamily)?'monospace':/sans/i.test(font.fontFamily)?'sans-serif':'serif';
    ctx.font='48px '+family;
    const chars=Array.from(item.str),weights=[];
    let total=0;
    for (const char of chars) {
      const key=family+char;
      if (!measures.has(key)) measures.set(key,ctx.measureText(char).width||1);
      const width=measures.get(key);
      weights.push(total+width/2);
      total+=width;
    }
    runs.push({chars,weights,total,px,py,height,angle,advance,rtl:item.dir==='rtl'});
  }
  return runs;
}

function regionText(runs,view,field) {
  const x0=field.x*view.width,y0=field.y*view.height;
  const x1=x0+field.width*view.width,y1=y0+field.height*view.height;
  const selected=[];
  for (const {chars,weights,total,px,py,angle,advance,height,rtl} of runs) {
    const dx=Math.cos(angle)*advance,dy=Math.sin(angle)*advance;
    if (Math.max(px,px+dx)<x0 || Math.min(px,px+dx)>x1 ||
        Math.max(py,py+dy)<y0 || Math.min(py,py+dy)>y1) continue;
    let text='';
    for (let index=0;index<chars.length;index++) {
      const ratio=rtl?1-weights[index]/total:weights[index]/total;
      const x=px+ratio*dx,y=py+ratio*dy;
      if (x>=x0 && x<=x1 && y>=y0 && y<=y1) text+=chars[index];
    }
    if (text.trim()) selected.push({text,px,py,angle,advance,height});
  }
  if (!selected.length) return '';
  // Sort in the dominant writing direction, including /Rotate 90 and 180.
  const axis=selected.reduce((a,b)=>a.advance>=b.advance?a:b).angle;
  const c=Math.cos(axis),s=Math.sin(axis);
  for (const item of selected) {
    item.x=c*item.px+s*item.py; item.y=c*item.py-s*item.px;
  }
  selected.sort((a,b)=>a.y-b.y);
  const lines=[];
  for (const item of selected) {
    const line=lines.at(-1);
    if (!line || Math.abs(line[0].y-item.y)>.5*Math.max(line[0].height,item.height)) lines.push([item]);
    else line.push(item);
  }
  return lines.map(line=>{
    line.sort((a,b)=>a.x-b.x);
    let result='',end;
    for (const item of line) {
      if (result && item.x-end>item.height*.15 && !/\s$/.test(result) && !/^\s/.test(item.text)) result+=' ';
      result+=item.text;
      end=item.x+item.advance;
    }
    return result.trim();
  }).join('\n');
}

async function readRegions(bytes,{fields,ocr},{signal,language='en',onProgress}) {
  const doc=await openFieldPdf(bytes,signal,language);
  const texts=fields.map(()=>''),pending=[];
  let crops,area=0;
  try {
    const pages=Array.from(new Set(fields.map(field=>field.page)));
    if (pages.some(n=>n>doc.numPages)) fail(language,'region');
    for (const [i,n] of pages.entries()) {
      signal?.throwIfAborted();
      const page=await doc.getPage(n);
      try {
        const view=page.getViewport({scale:1});
        if (![view.width,view.height].every(v=>Number.isFinite(v)&&v>0)) fail(language,'region');
        const runs=textRuns(await page.getTextContent(),view,language);
        for (const [index,field] of fields.entries()) {
          if (field.page!==n) continue;
          signal?.throwIfAborted();
          texts[index]=regionText(runs,view,field);
          if (texts[index] || ocr==='off') continue;
          // Only render empty regions. Put the crops in one temporary PDF
          // so the local OCR worker and language model initialize just once.
          const width=Math.ceil(view.width*field.width*3),height=Math.ceil(view.height*field.height*3);
          area+=width*height;
          if (width>16384 || height>16384 || width*height>16000000 || area>64000000) fail(language,'limit');
          const canvas=document.createElement('canvas');
          try {
            await paintFieldCanvas(page,canvas,{scale:3,region:field,signal});
            const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
            if (!png) fail(language,'limit');
            crops??=await globalThis.PDFLib.PDFDocument.create();
            const image=await crops.embedPng(await png.arrayBuffer());
            crops.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
            pending.push(index);
          } finally { canvas.width=canvas.height=0; }
        }
        onProgress?.((ocr==='off'?1:.3)*(i+1)/pages.length,tr(language,'reading'));
      } finally { page.cleanup(); }
    }
  } finally { await doc.destroy(); }
  if (pending.length) {
    signal?.throwIfAborted();
    const [output]=await globalThis.PDFOCR.process({files:[{name:'regions.pdf',bytes:await crops.save()}],
      options:{ocrMode:'print',layout:'block',scale:1,language:ocr,locale:language},signal,
      onProgress:event=>onProgress?.(.3+.7*event.current,event.message)});
    signal?.throwIfAborted();
    pending.forEach((index,i)=>{texts[index]=output.ocrTextPages[i]||'';});
  }
  return texts;
}
