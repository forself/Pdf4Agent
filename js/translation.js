import './translation-worker.js';
import {readLayout,preservePdf} from './translation-layout.js';
export {readLayout};
import {translationPack as pack} from './translation-pins.js';
import {readPages,makeTranslationPdf} from './translation-document.js';
export {readPages,pack};
export const languages=['zh-Hant','en','ja'];
export const pivoted=(a,b)=>a!=='en'&&b!=='en'&&a!==b;

async function digest(bytes){
  const result=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(result,b=>b.toString(16).padStart(2,'0')).join('');
}
const verified=new WeakSet();
export async function verifyPack(blob,{signal,onProgress=()=>{}}={}){
  signal?.throwIfAborted();
  if(!(blob instanceof Blob)||blob.size!==pack.size)throw Error('pack');
  if(verified.has(blob)){onProgress(1);return;}
  // Check the entire archive in small slices, including the license files.
  // Each chosen member is verified again after decompression.
  for(let i=0;i<pack.hashes.length;i++){
    signal?.throwIfAborted();
    const bytes=await blob.slice(i*pack.chunk,(i+1)*pack.chunk).arrayBuffer();
    if(await digest(bytes)!==pack.hashes[i])throw Error('pack');
    onProgress((i+1)/pack.hashes.length);
  }
  signal?.throwIfAborted();
  verified.add(blob);
}
async function member(blob,entry,signal){
  signal?.throwIfAborted();
  const part=await blob.slice(entry.offset,entry.offset+entry.packed).arrayBuffer();
  if(await digest(part)!==entry.compressedSha256)throw Error('pack');
  signal?.throwIfAborted();
  const stream=new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const data=await new Response(stream).arrayBuffer();
  if(data.byteLength!==entry.bytes||await digest(data)!==entry.sha256)throw Error('pack');
  signal?.throwIfAborted();
  return data;
}
function workerForTranslation(){
  if(location.protocol!=='file:')return new Worker(new URL('./translation-worker.js',import.meta.url));
  const url=URL.createObjectURL(new Blob(['(',globalThis.Pdf4AgentTranslationWorker.toString(),')()'],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
function request(worker,message,signal){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const finish=(error,result)=>{
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      clearTimeout(timer);signal?.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(result);
    };
    const failed=()=>finish(Error('engine'));
    const abort=()=>finish(signal.reason);
    const timer=setTimeout(failed,180000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=worker.onmessageerror=failed;
    worker.onmessage=({data})=>{
      if(message.type==='init' && data?.type==='ready')return finish();
      if(message.type==='translate' && data?.type==='result' && Array.isArray(data.translations)
          && data.translations.length===message.sentences.length && data.translations.every(x=>(message.partial&&x===null)||(typeof x==='string'&&x.trim())))
        return finish(null,data.translations);
      failed();
    };
    try{worker.postMessage(message,Object.values(message.assets||{}));}
    catch{failed();}
  });
}

// Never join text across a page or explicit line break. Split long sentences
// at a word boundary when possible, without breaking a Unicode code point.
function units(text,locale){
  const parts=[],max=locale==='en'?450:136;
  const segmenter=Intl.Segmenter?new Intl.Segmenter(locale,{granularity:'sentence'}):null;
  function piece(str){
    const value=str.trim(),start=str.indexOf(value);
    if(!value || !/\p{L}/u.test(value)){parts.push({literal:str});return;}
    if(start>0)parts.push({literal:str.slice(0,start)});
    parts.push({text:value});
    const rest=str.slice(start+value.length);
    if(rest)parts.push({literal:rest});
  }
  for(const line of text.replace(/\r\n?/g,'\n').split(/(\n+)/)){
    if(!line.trim()){parts.push({literal:line});continue;}
    for(const {segment} of segmenter?.segment(line)||[{segment:line}]){
      let rest=segment;
      while(rest.length>max){
        const last=Math.max(rest.lastIndexOf(' ',max-1),rest.lastIndexOf('，',max-1),rest.lastIndexOf('、',max-1));
        let cut=last>max/2?last+1:max;
        if(/[\uD800-\uDBFF]/.test(rest[cut-1]))cut--;
        piece(rest.slice(0,cut));rest=rest.slice(cut);
      }
      piece(rest);
    }
  }
  return parts;
}
async function stage(blob,input,from,to,{signal,report,partial}){
  const direction=from+'-'+to;
  report(0,'loading');
  const entries=pack.entries.filter(e=>e.group===direction||e.group==='runtime');
  const assets={};
  for(const [i,e] of entries.entries()){
    assets[e.type]=await member(blob,e,signal);
    report(.12*(i+1)/entries.length,'loading');
  }
  const worker=workerForTranslation();
  try{
    await request(worker,{type:'init',direction,assets},signal);
    const pages=input.map(text=>units(text??'',from));
    const work=pages.flat().filter(s=>s.text);
    report(.18,'translating');
    for(let i=0;i<work.length;i+=6){
      const group=work.slice(i,i+6);
      const values=await request(worker,{type:'translate',partial,sentences:group.map(u=>u.text)},signal);
      group.forEach((s,j)=>s.result=values[j]?.trim()??null);
      report(.18+.82*(i+group.length)/work.length,'translating');
    }
    return pages.map((parts,index)=>input[index]===null||parts.some(part=>part.result===null)?null:parts.map((s,i)=>{
      const separator=to==='en' && s.result && parts[i-1]?.result?' ':'';
      return separator+(s.result??s.literal);
    }).join(''));
  }finally{worker.terminate();}
}

export async function translatePages(pages,options){
  if(options.layout!=='preserve')return translateUnits(pages,options);
  if(pages.length>200)throw Error('limit');
  const blocks=pages.flatMap(p=>p.blocks);
  const pending=blocks.filter(b=>!b.keep&&!b.edited&&b.source.trim());
  const values=pending.length?await translateUnits(pending,options,true):[];
  let index=0;
  return pages.map(p=>({...p,blocks:p.blocks.map(b=>{
    if(b.keep||b.edited||!b.source.trim())return b;
    const {translation,pivot}=values[index++];
    return {...b,translation:translation??'',pivot:pivot??undefined};
  })}));
}

async function translateUnits(pages,{source,target,translationPack,signal,onProgress=()=>{}},partial=false){
  if(!languages.includes(source)||!languages.includes(target)||target===source)throw Error('language');
  const input=pages.map(p=>p.source.replace(/\0/g,''));
  if(!input.some(t=>t.trim()))throw Error('empty');
  if(pages.length>(partial?25000:200)||input.reduce((n,t)=>n+t.length,0)>500000)throw Error('limit');
  await verifyPack(translationPack,{signal,onProgress:f=>onProgress(.08*f,'verify')});
  const route=pivoted(source,target)?[source,'en',target]:[source,target];
  let current=input,pivot;
  for(let i=0;i<route.length-1;i++){
    const from=route[i],to=route[i+1];
    current=await stage(translationPack,current,from,to,{signal,partial,
      report:(f,phase)=>onProgress(.08+.92*(i+f)/(route.length-1),phase,{from,to,step:i+1,steps:route.length-1})});
    if(i===0&&route.length===3)pivot=current;
  }
  signal?.throwIfAborted();
  onProgress(1,'done');
  return pages.map(({page,source,ocr},i)=>({page,source,ocr:!!ocr,...(pivot?{pivot:pivot[i]}:{}),translation:current[i]}));
}

export function asText(pages,bilingual){
  return pages.map(p=>bilingual?[p.source,p.translation].join('\n\n'):p.translation).join('\n\f\n');
}
export async function exportTranslation(pages,{format,source,target,translationPack,signal,bilingual=true,onProgress,layout,original,interactive=false}){
  signal?.throwIfAborted();
  const name='translation-'+source+'-'+target+'.'+format;
  if(format==='pdf'){
    const loadJapaneseFont=async()=>{
      await verifyPack(translationPack,{signal});
      return new Uint8Array(await member(translationPack,pack.entries.find(e=>e.type==='font'),signal));
    };
    if(layout==='preserve'){
      const preview=interactive&&(target!=='ja'||!!translationPack);
      const result=await preservePdf(pages,{original,target,signal,loadJapaneseFont,onProgress,interactive:preview});
      return {name,mime:'application/pdf',...result};
    }
    const bytes=await makeTranslationPdf(pages,{source,target,bilingual,signal,loadJapaneseFont,onProgress});
    return {name,mime:'application/pdf',bytes};
  }
  if(layout==='preserve'||!['json','txt'].includes(format))throw Error('format');
  const json=format==='json';
  const value=json?JSON.stringify({source,target,pages},null,2):asText(pages,bilingual);
  return {name,mime:json?'application/json':'text/plain',bytes:new TextEncoder().encode(value)};
}

export async function process({files,options,signal,onProgress}){
  const progress=(ratio,phase)=>onProgress?.({phase,current:Math.round(1000*ratio),total:1000});
  const {source,target,ocr,translationPack}=options;
  await verifyPack(translationPack,{signal,onProgress:f=>progress(.08*f,'verify')});
  const read={source,ocr,signal,onProgress:(f,k)=>progress(.08+.27*f,k)};
  const layout=options.layout==='preserve'?await readLayout(files[0],read):null;
  const input=layout?.pages||await readPages(files[0],read);
  const pages=await translatePages(input,{...options,signal,onProgress:(f,k)=>progress(.35+.5*f,k)});
  const result=await exportTranslation(pages,{...options,original:layout?.bytes,signal,onProgress:f=>progress(.85+.15*f,'export')});
  result.ocrPages=pages.filter(p=>p.ocr).map(p=>p.page);
  result.skippedPages=pages.filter(p=>layout?!p.blocks.length:!p.source.trim()).map(p=>p.page);
  result.warnings=[];
  if(result.report){
    const {changed,kept,pages:details}=result.report;
    const list=details.filter(p=>p.kept).map(p=>p.page);
    result.warnings.push('Preserved layout: '+changed+' replacements, '+kept+' retained regions.'+
      (list.length?' Review page(s): '+list.join(', '):''));
    if(result.ocrPages.length)result.warnings.push('Scan text is covered on the original image. This is not redaction.');
    delete result.report;
  }
  if(result.skippedPages.length)result.warnings.push('No readable text on page(s): '+result.skippedPages.join(', '));
  if(pivoted(source,target))result.warnings.push('Translated through English. Verify the intermediate English and final text.');
  progress(1,'done');
  return [result];
}
