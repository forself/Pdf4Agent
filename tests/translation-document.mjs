// node tests/translation-document.mjs [chrome|msedge] [Japanese font or translation ZIP] [site root]
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument,PDFName,decodePDFRawStream} from 'pdf-lib';

const repo=fileURLToPath(new URL('../',import.meta.url));
const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[4]||repo);
const out=path.join(repo,'output','translation-document-'+channel);
await mkdir(out,{recursive:true});
const input=process.argv[3]||path.join(repo,'dist/Pdf4Agent-translation.zip');
const raw=await readFile(input);
const zip=/\.zip$/i.test(input)?await JSZip.loadAsync(raw):null;
const jp=zip?await zip.file('font/NotoSansJP-Regular.otf').async('nodebuffer'):raw;
const {font}=JSON.parse(await readFile(path.join(root,'licenses/translation-font/SOURCES.json')));
assert.equal(createHash('sha256').update(jp).digest('hex'),font.sha256);

// Run identical module source against the app's real PDF and OCR engines in
// both environments, including the opaque file origin without a localhost API.
const code=buildSync({entryPoints:[path.join(root,'js/translation-document.js')],bundle:true,format:'iife',
  write:false,globalName:'documentTest'}).outputFiles[0].text;


// These three Unicode characters have distinct TC and JP outlines. The last
// test string also uses kanji that have no glyph in the bundled TC font.
const examples={TC:'骨直曜。這是繁體中文。',JP:'骨直曜。「凪」「峠」「雫」を読みます。'};
const originals={
  TC:fontkit.create(await readFile(path.join(root,'fonts/NotoSansTC-Regular.otf'))),
  JP:fontkit.create(jp)
};
for(const ch of '凪峠雫') assert.equal(originals.TC.glyphForCodePoint(ch.codePointAt(0)).id,0);

// Inspect what the PDF actually paints. Follow each text run's Tf resource,
// decode its Tj codes through the embedded ToUnicode map, then compare the
// embedded CFF vector paths to the original OTF outlines for that language.
async function checkFonts(bytes){
  const doc=await PDFDocument.load(bytes);
  const page=doc.getPage(0).node;
  const field=(dict,key)=>dict.lookup(PDFName.of(key));
  const stream=obj=>Buffer.from(decodePDFRawStream(obj).decode());
  const resources=field(page.Resources(),'Font');
  const content=stream(page.Contents().lookup(0)).toString();
  const matches={};
  for(const [,key,codes] of content.matchAll(/\/(\S+) [\d.]+ Tf\s+[^<>]+<([\dA-F]+)> Tj/gi)){
    const font=field(resources,key);
    const unicode=stream(field(font,'ToUnicode')).toString();
    const map=new Map([...unicode.matchAll(/<([\dA-F]{4})> <([\dA-F]{4})>/gi)]
      .map(([,id,hex])=>[id,String.fromCodePoint(parseInt(hex,16))]));
    const ids=codes.match(/.{4}/g);
    const text=ids.map(id=>map.get(id)).join('');
    const lang=Object.keys(examples).find(code=>text===examples[code]);
    if(!lang) continue;
    const original=originals[lang];
    assert.equal(field(font,'Encoding').toString(),'/Identity-H');
    const child=field(font,'DescendantFonts').lookup(0);
    assert.equal(field(child,'Subtype').toString(),'/CIDFontType0');
    const file=field(field(child,'FontDescriptor'),'FontFile3');
    assert.equal(field(file.dict,'Subtype').toString(),'/CIDFontType0C');

    // fontkit's public create() accepts an OTF container. A PDF stores a
    // standalone CFF, so use its CFF table reader and glyph decoder directly.
    const template=original['CFF '];
    const cff=new template.constructor(new template.stream.constructor(stream(file)));
    assert.equal(cff.postscriptName,original.postscriptName);
    const glyphs=original.layout(text).glyphs;
    assert.equal(ids.length,glyphs.length);
    matches[lang]=ids.map((id,i)=>{
      const glyph=glyphs[i];
      const actual=new glyph.constructor(parseInt(id,16),glyph.codePoints,{'CFF ':cff,stream:cff.stream});
      const outline=actual.path.toSVG();
      assert.ok(glyph.id && outline.length>0,lang+' missing '+text[i]);
      assert.equal(outline,glyph.path.toSVG(),lang+' outline mismatch for '+text[i]);
      return outline;
    });
  }
  assert.ok(matches.JP && matches.TC,'Missing JP or TC text run, font or Unicode mapping');
  for(const [i,ch] of [...'骨直曜'].entries())assert.notEqual(matches.JP[i],matches.TC[i],'Same outline for '+ch);
  return {JP:matches.JP.length,TC:matches.TC.length};
}

async function exercise({encoded,examples}){
  const {readPages,makeTranslationPdf}=globalThis.documentTest;
  const japaneseFont=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const assert=(test,message)=>{if(!test)throw Error(message);};
  const compact=text=>text.replace(/\s/gu,'');
  const all={
    'zh-Hant':'今天我們到圖書館閱讀報紙。這本書的價格是 2158 元。',
    ja:'今日は図書館で新聞を読みます。この本の価格は 2158 円です。',
    en:'Today we read the newspaper at the library. This book costs 2158 yen.'
  };
  const sample='offline only';
  const cases=[];
  for (const [source,original] of Object.entries(all)) for (const [target,translation] of Object.entries(all)) {
    if (source===target) continue;
    const progress=[];
    const pdf=await makeTranslationPdf([{page:5,source:original,translation,pivot:sample}],
      {source,target,japaneseFont,onProgress:p=>progress.push(p)});
    assert(progress.at(-1)===1,'Export progress');
    const pages=await readPages({name:'test.pdf',bytes:pdf},{source:target,ocr:false});
    assert(pages.length===1,'Page count');
    const text=compact(pages[0].source);
    for(const t of [original,translation])assert(text.includes(compact(t)),source+' '+target+' expected '+t+' found '+text);
    assert(!text.includes(compact(sample)),'Pivot leaked');
    cases.push(source+'/'+target);
  }
  let loads=0;
  for(const name of ['阿里山','凪峠雫']){
    const bytes=await makeTranslationPdf([{page:1,source:name,translation:'A name'}],
      {source:'zh-Hant',target:'en',loadJapaneseFont:async()=>{loads++;return japaneseFont;}});
    const recovered=await readPages({name:'name.pdf',bytes},{source:'en',ocr:false});
    assert(compact(recovered[0].source).includes(name),'Mixed name lost in TC/EN');
    assert(loads===(name==='阿里山'?0:1),'Lazy Japanese font selection');
  }
  const many=Array.from({length:85},(_,i)=>all.ja+' '+i).join('\n');
  const long=await makeTranslationPdf([{page:1,source:'HIDDEN TEXT',translation:many+'\n'+'a'.repeat(210)+'Ω🚀'}],
    {source:'en',target:'ja',bilingual:false,japaneseFont});
  const proof=await readPages(new File([long],'test.pdf'),{source:'ja',ocr:false});
  const text=compact(proof.map(p=>p.source).join(''));
  assert(proof.length>=3 && !text.includes('HIDDENTEXT') && text.includes('84') && text.includes('[U+1F680]'),'Overflow or missing glyph');
  assert(text.includes('a'.repeat(210)),'Lost long word');
  const data=await makeTranslationPdf([{page:1,source:examples.TC,translation:examples.JP}],{source:'zh-Hant',target:'ja',japaneseFont});
  const thumbnail=await PDFTools.thumbnail(data,0,2);

  const doc=await PDFLib.PDFDocument.create();
  doc.addPage().drawText('Existing layer 1234',{x:50,y:545,size:18});
  const canvas=document.createElement('canvas');canvas.width=1150;canvas.height=560;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,1150,560);
  ctx.fillStyle='black';ctx.font='bold 60px Arial';
  for (const [i,s] of ['PROJECT REVIEW 9876','Our team meets on Friday.','Read the project notes.'].entries())
    ctx.fillText(s,60,130+i*100);
  const img=await doc.embedPng(canvas.toDataURL());
  doc.addPage([575,280]).drawImage(img,{x:0,y:0,width:575,height:280});
  doc.addPage([320,240]);
  const bytes=await doc.save(),before=bytes.slice();
  const skip=await readPages({bytes},{source:'en',ocr:false});
  assert(skip.length===3 && !skip[1].source && !skip[2].source && skip.every(p=>!p.ocr),'Non-OCR preservation');
  const progress=[];
  const mixed=await readPages({bytes},{source:'en',onProgress:(value,phase)=>progress.push({value,phase})});
  assert(progress.every(({value},i,a)=>value>=0 && value<=1 && (!i||value>=a[i-1].value)) &&
    progress.at(-1).value===1 && progress.some(({phase})=>phase==='ocr'),'Read progress');
  assert(mixed.length===3 && mixed[0].source==='Existing layer 1234' && !mixed[0].ocr &&
    mixed[1].ocr && mixed[1].source.includes('9876') && mixed[2].ocr && !mixed[2].source,JSON.stringify(mixed));
  assert(bytes.length===before.length && bytes.every((b,i)=>b===before[i]),'Input mutation');
  for (const run of [
    options=>readPages({bytes},{source:'en',...options}),
    options=>makeTranslationPdf([{page:1,source:all.en,translation:all.ja}],{source:'en',target:'ja',japaneseFont,...options})
  ]) {
    const stop=new AbortController();
    let error;
    try {await run({signal:stop.signal,onProgress:p=>{if(p>0)stop.abort();}});}
    catch(e){error=e.name;}
    assert(error==='AbortError','Cancellation');
  }
  let limited;
  try{await readPages({size:64*1024*1024+1},{source:'en'});}catch(e){limited=e.message;}
  assert(limited==='limit','Document size guard');
  return {cases,pages:proof.length,ocr:mixed[1].source,thumbnail:thumbnail.url.split(',')[1],
    pdf:await new Promise(resolve=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result.split(',')[1]);rd.readAsDataURL(new Blob([data]));})};
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
try {
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for (const offline of [true,false]) {
    const p=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    if(process.env.PDF4AGENT_DEBUG) {
      p.on('console',m=>console.log(m.type(),m.text().slice(0,120)));
      p.on('pageerror',e=>console.log(e.stack));
    }
    p.on('pageerror',e=>{errors.push(e.message);p.close().catch(()=>{});});
    await p.route(/^https?:/,route=>{
      const req=route.request();
      if (!offline && req.method()==='GET' && req.url().startsWith(site)) return route.continue();
      errors.push(req.resourceType());return route.abort();
    });
    await p.goto(offline?pathToFileURL(path.join(root,'index.html')).href:site);
    await p.locator('#translateOpen').click();
    await p.locator('#translationDialog[open]').waitFor();
    await p.waitForFunction(()=>globalThis.PDFTools && globalThis.PDFAdvanced && globalThis.PDFOCR);
    await p.evaluate(code);
    const {pdf,thumbnail,...results}=await p.evaluate(exercise,{encoded:jp.toString('base64'),examples});
    const tag=offline?'offline':'http';
    await writeFile(path.join(out,tag+'.png'),Buffer.from(thumbnail,'base64'));
    const bytes=Buffer.from(pdf,'base64');
    await writeFile(path.join(out,tag+'.pdf'),bytes);
    results.outlines=await checkFonts(bytes);
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,tag,results);
    await p.close();
  }
} finally {server.kill();await browser.close();}
