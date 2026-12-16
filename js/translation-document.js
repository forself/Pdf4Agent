// File and HTTP editions use the same extraction, print OCR and embedded PDF fonts.
const ocrCodes = Object.freeze({'zh-Hant':'chi_tra', en:'eng', ja:'jpn'});
const maxFile = 64 * 1024 * 1024, maxPages = 200, maxText = 500000;
const tick = () => new Promise(resolve=>setTimeout(resolve,0));
function checkLanguage(lang) {
  if (!Object.hasOwn(ocrCodes,lang)) throw Error('language');
}
function progress(signal,notify,value,phase) {
  signal?.throwIfAborted();
  notify(value,phase);
  signal?.throwIfAborted();
}

// Keep headings, lists and paragraph breaks. Join likely line wraps without
// introducing spaces between Han or kana characters in the same sentence.
const eastAsian = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]/u;
function reflow(text,ocr) {
  const lines = text.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f\x7f\u200b\ufeff]/g,'').split('\n');
  const result = [];
  let last = '';
  for (const row of lines) {
    let line = row.trim();
    if (ocr) line = line.replace(/([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}])\s+(?=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}])/gu,'$1');
    if (!line) {
      if (last) result.push('\n');
      last = '';
      continue;
    }
    if (last) {
      const join = !/[。！？.!?:：]$/u.test(last) && !/^([-•·*●▪]|\d+[.)、]\s*|[（(]\d+[）)])/u.test(line) &&
        (last.length >= (eastAsian.test(last) ? 18 : 38) || /[,，、]$/u.test(last));
      if (/[a-z]-$/i.test(last) && /^[a-z]/.test(line)) result[result.length-1]=last.slice(0,-1);
      else if (!join) result.push('\n');
      else if (!eastAsian.test(last.at(-1)) && !eastAsian.test(line[0]) && !/[，、]$/.test(last)) result.push(' ');
    } else if (result.length) result.push('\n');
    result.push(line);
    last=line;
  }
  return result.join('').trim();
}

// Bound the rendered pixels per OCR job. Copy only pages with no usable text
// layer, so a mixed PDF does not trigger OCR of every page or a worker per page.
function batches(blank,dimensions) {
  const jobs=[];
  let job;
  for (const index of blank) {
    const {width,height}=dimensions[index];
    const scale=Math.min(2,Math.sqrt(15000000/(width*height)),14000/Math.max(width,height));
    if (!Number.isFinite(scale) || scale<.5) throw Error('limit');
    const pixels=Math.ceil(width*scale)*Math.ceil(height*scale);
    if (!job || job.scale!==scale || job.pixels+pixels>64000000) {
      job={scale,indices:[],pixels:0};
      jobs.push(job);
    }
    job.indices.push(index);
    job.pixels+=pixels;
  }
  return jobs;
}

export async function readPages(file,{source,signal,onProgress=()=>{},ocr=true}={}) {
  checkLanguage(source);
  progress(signal,onProgress,0,'reading');
  if ((file?.size??file?.bytes?.byteLength)>maxFile) throw Error('limit');
  const bytes=file?.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(await file.arrayBuffer());
  if (bytes.length>maxFile) throw Error('limit');
  signal?.throwIfAborted();
  const {pageCount,pages:dimensions}=await globalThis.PDFTools.inspectPDF(bytes);
  if (pageCount>maxPages) throw Error('limit');
  const input={name:file.name||'document.pdf',bytes},readShare=ocr ? .45 : 1;
  const locale=globalThis.document?.documentElement.lang || 'zh-TW';
  const [result]=await globalThis.PDFAdvanced.process({
    tool:'extract-text',files:[input],options:{locale},signal,
    onProgress:({current,total})=>progress(signal,onProgress,readShare*current/total,'reading')
  });
  signal?.throwIfAborted();
  const sections=new TextDecoder().decode(result.bytes).split('\n\f\n');
  if (sections.length!==pageCount) throw Error('pages');
  let count=0;
  const blank=[];
  const pages=sections.map((raw,i)=>{
    const text=reflow(raw,false);
    count+=text.length;
    if (count>maxText) throw Error('limit');
    if (!text && ocr) blank.push(i);
    return {page:i+1,source:text,ocr:false};
  });
  if (!blank.length) {
    progress(signal,onProgress,1,'reading');
    return pages;
  }

  const jobs=batches(blank,dimensions),whole=blank.length===pageCount && jobs.length===1;
  const {PDFDocument}=globalThis.PDFLib;
  const original=whole?null:await PDFDocument.load(bytes,{updateMetadata:false});
  let done=0;
  for (const {indices,scale} of jobs) {
    signal?.throwIfAborted();
    let part=input;
    if (!whole) {
      const subset=await PDFDocument.create();
      for (const page of await subset.copyPages(original,indices)) subset.addPage(page);
      part={name:'scans.pdf',bytes:await subset.save()};
    }
    const [recognized]=await globalThis.PDFOCR.process({
      files:[part],options:{locale,ocrMode:'print',language:ocrCodes[source],scale,layout:'auto'},signal,
      onProgress:({current,total})=>progress(signal,onProgress,
        readShare+(1-readShare)*(done+indices.length*current/total)/blank.length,'ocr')
    });
    signal?.throwIfAborted();
    if (recognized.ocrTextPages?.length!==indices.length) throw Error('pages');
    indices.forEach((index,j)=>{
      const text=reflow(recognized.ocrTextPages[j],true);
      count+=text.length;
      if (count>maxText) throw Error('limit');
      pages[index]={page:index+1,source:text,ocr:true};
    });
    done+=indices.length;
  }
  progress(signal,onProgress,1,'ocr');
  return pages;
}

const labels={
  'zh-Hant':{title:'翻譯文件',original:'原文',translation:'譯文',empty:'此頁沒有文字',page:n=>'原稿第 '+n+' 頁',
    'zh-Hant':'繁體中文',ja:'日文',en:'英文'},
  en:{title:'Translation',original:'Original',translation:'Translation',empty:'No text on this page',page:n=>'Source page '+n,
    'zh-Hant':'Traditional Chinese',ja:'Japanese',en:'English'},
  ja:{title:'翻訳文書',original:'原文',translation:'訳文',empty:'このページには文字がありません',page:n=>'原稿 '+n+' ページ',
    'zh-Hant':'繁体字中国語',ja:'日本語',en:'英語'}
};

const width=595.28,height=841.89,margin=46,area=width-margin*2;
const bodySize=11.5,leading=18;

// Keep glyph selection synchronized with wrapping. A rare symbol missing
// from both bundled fonts is represented by an explicit Unicode escape.
function typesetter(fonts) {
  const cache=new Map();
  function glyph(char) {
    let result=cache.get(char);
    if (result) return result;
    const cp=char.codePointAt(0);
    const match=fonts.find(f=>f.codes.has(cp));
    const font=(match||fonts[0]).font;
    const text=match?char:'[U+'+cp.toString(16).toUpperCase().padStart(4,'0')+']';
    result={char,font,text,width:font.widthOfTextAtSize(text,1)};
    cache.set(char,result);
    return result;
  }
  function* wrap(text,max=area/bodySize) {
    for (const raw of text.normalize('NFC').replace(/\r\n?/g,'\n').split('\n')) {
      let row=[],total=0;
      for (const char of raw.replace(/\t/g,'    ').trimEnd()) {
        const item=glyph(char);
        if (row.length && total+item.width>max) {
          let end=row.length;
          // Prefer breaking between words and avoid stranded punctuation.
          while(end>0) {
            const l=row[end-1].char,r=row[end]?.char??char;
            if (!(/[A-Za-z0-9]/.test(l) && /[A-Za-z0-9]/.test(r)) &&
                !/[“‘《〈（「『【[(]/u.test(l) && !/[、。，；：！？）》〉」』】.!?,;:)\]]/u.test(r)) break;
            end--;
          }
          if (!end) end=row.length;
          yield row.splice(0,end);
          while(row[0]?.char===' ') row.shift();
          total=row.reduce((n,g)=>n+g.width,0);
          if (!row.length && char===' ') continue;
        }
        row.push(item);
        total+=item.width;
      }
      yield row;
    }
  }
  return {glyph,wrap};
}

export function put(page,row,x,y,size,color) {
  let i=0;
  while(i<row.length) {
    const font=row[i].font;
    let text='';
    while(i<row.length && row[i].font===font) text+=row[i++].text;
    page.drawText(text,{x,y,font,size,color});
    x+=font.widthOfTextAtSize(text,size);
  }
}

export async function translationFonts(pdf,pages,{source,target,signal,bilingual,japaneseFont,loadJapaneseFont}) {
  const needJP=target==='ja'||(bilingual&&source==='ja');
  const fonts=[];
  const register=font=>{
    // The shipped CFF subset writer requires a non-empty character set even
    // for a fallback font that receives no text in a monolingual document.
    font.encodeText(' ');
    fonts.push({font,codes:new Set(font.getCharacterSet())});
  };
  register(await globalThis.PDFTools.fontFor(pdf,'漢'));
  // Even a Chinese ↔ English document can contain Japanese names. Read the
  // optional font only if the language or a missing character calls for it.
  function missing(text) {
    for (const c of text||'') if (c>' ' && !fonts[0].codes.has(c.codePointAt(0))) return true;
    return false;
  }
  if (needJP || pages.some(p=>missing(p.translation)||(bilingual&&missing(p.source)))) {
    if (!japaneseFont && loadJapaneseFont) japaneseFont=await loadJapaneseFont();
    signal?.throwIfAborted();
    if (!(japaneseFont instanceof Uint8Array) || !japaneseFont.length) throw Error('japaneseFont');
    pdf.registerFontkit(globalThis.fontkit);
    register(await pdf.embedFont(japaneseFont,{subset:true}));
  }
  const normal=typesetter(fonts),jp=needJP?typesetter([...fonts].reverse()):normal;
  const style=lang=>lang==='ja'?jp:normal;
  return style;
}

export async function makeTranslationPdf(pages,{source,target,signal,onProgress=()=>{},bilingual=true,japaneseFont,loadJapaneseFont}={}) {
  checkLanguage(source);checkLanguage(target);
  if (!Array.isArray(pages)||!pages.length) throw Error('pages');
  if (pages.length>maxPages || pages.reduce((n,p)=>n+(bilingual?p.source?.length||0:0)+(p.translation?.length||0),0)>maxText*3)
    throw Error('limit');
  progress(signal,onProgress,0,'export');
  const {PDFDocument,rgb}=globalThis.PDFLib;
  const pdf=await PDFDocument.create(),copy=labels[target];
  pdf.setTitle(copy.title);pdf.setCreator('Pdf4Agent');pdf.setLanguage(target);
  const ink=rgb(.09,.17,.19),teal=rgb(.02,.37,.33),muted=rgb(.32,.39,.42),rule=rgb(.8,.86,.85);
  const style=await translationFonts(pdf,pages,{source,target,signal,bilingual,japaneseFont,loadJapaneseFont});
  const heading=style(target);
  let sheet,y,pageIndex;
  function label(text,x,y,size,color,right=false) {
    const row=Array.from(text,heading.glyph);
    if (right) x-=size*row.reduce((n,g)=>n+g.width,0);
    put(sheet,row,x,y,size,color);
  }
  function line(yPos) {
    sheet.drawLine({start:{x:margin,y:yPos},end:{x:width-margin,y:yPos},color:rule,thickness:.65});
  }
  function next() {
    signal?.throwIfAborted();
    if (pdf.getPageCount()>=1500) throw Error('limit');
    sheet=pdf.addPage([width,height]);
    label(copy.title,margin,height-50,17,ink);
    label(copy.page(pageIndex),width-margin,height-49,10,muted,true);
    line(height-65);
    y=height-92;
  }
  function section(key,language) {
    label(copy[key]+'   /   '+copy[language],margin,y,10,teal);
    y-=24;
  }
  for (let i=0;i<pages.length;i++) {
    const p=pages[i];
    pageIndex=Number.isSafeInteger(p.page)&&p.page>0?p.page:i+1;
    next();
    const entries=[['translation',target,p.translation]];
    if (bilingual) entries.push(['original',source,p.source]);
    for (const [key,language,text] of entries) {
      if (y<122) next();
      section(key,language);
      if (text?.trim()) {
        for (const row of style(language).wrap(text)) {
          if (y<62) {next();section(key,language);}
          put(sheet,row,margin,y,bodySize,ink);
          y-=leading;
        }
      } else {
        label(copy.empty,margin,y,bodySize,muted);
        y-=leading;
      }
      y-=20;
    }
    progress(signal,onProgress,.8*(i+1)/pages.length,'export');
    await tick();
  }
  const total=pdf.getPageCount();
  for (const [i,page] of pdf.getPages().entries()) {
    sheet=page;
    line(46);
    label('Pdf4Agent',margin,28,9,muted);
    label((i+1)+' / '+total,width-margin,28,9,muted,true);
  }
  signal?.throwIfAborted();
  const bytes=await pdf.save();
  progress(signal,onProgress,1,'export');
  return bytes;
}
