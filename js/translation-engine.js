import './document-resources.js';
import './translation-worker.js';
import {translationPack as pack} from './translation-pins.js';
export {pack};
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
async function workerForTranslation(signal,onRetry){
  signal?.throwIfAborted();
  if(location.protocol!=='file:')return globalThis.Model4AgentResources.worker(
    new URL('./translation-worker.js',import.meta.url),signal,onRetry);
  const url=URL.createObjectURL(new Blob(['(',globalThis.Pdf4AgentTranslationWorker.toString(),')()'],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
function request(worker,message,signal,notify){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const finish=(error,result)=>{
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      clearTimeout(timer);signal?.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(result);
    };
    const failed=(reason='gpu-worker')=>finish(Object.assign(Error('engine'),{reason}));
    const abort=()=>finish(signal.reason);
    const timer=setTimeout(()=>failed('gpu-timeout'),180000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=worker.onmessageerror=()=>failed();
    worker.onmessage=({data})=>{
      if(message.type==='init' && data?.type==='ready')return finish();
      if(message.type==='translate' && data?.type==='result' && Array.isArray(data.translations)
          && data.translations.length===message.sentences.length && data.translations.every(x=>(message.partial&&x===null)||(typeof x==='string'&&x.trim()))) {
        notify?.(data.status);
        return finish(null,data.translations);
      }
      failed(message.type==='init'?'gpu-session':'gpu-run');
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
async function stage(blob,input,from,to,{signal,report,partial,backend,notify}){
  const direction=from+'-'+to;
  report(0,'loading');
  const entries=pack.entries.filter(e=>e.group===direction||e.group==='runtime');
  const assets={};
  for(const [i,e] of entries.entries()){
    assets[e.type]=await member(blob,e,signal);
    report(.12*(i+1)/entries.length,'loading');
  }
  let retried=false;
  const worker=await workerForTranslation(signal,()=>{retried=true;});
  try{
    await request(worker,{type:'init',direction,assets,backend},signal);
    const pages=input.map(text=>units(text??'',from));
    const work=pages.flat().filter(s=>s.text);
    report(.18,'translating');
    for(let i=0;i<work.length;i+=6){
      const group=work.slice(i,i+6);
      const values=await request(worker,{type:'translate',partial,sentences:group.map(u=>u.text)},signal,state=>notify(state,retried));
      group.forEach((s,j)=>s.result=values[j]?.trim()??null);
      report(.18+.82*(i+group.length)/work.length,'translating');
    }
    return pages.map((parts,index)=>input[index]===null||parts.some(part=>part.result===null)?null:parts.map((s,i)=>{
      const separator=to==='en' && s.result && parts[i-1]?.result?' ':'';
      return separator+(s.result??s.literal);
    }).join(''));
  }finally{worker.terminate();}
}

export async function translateUnits(pages,{source,target,translationPack,signal,onProgress=()=>{},backend='auto',onBackend},partial=false){
  if(!languages.includes(source)||!languages.includes(target)||target===source)throw Error('language');
  if(!['auto','cpu','gpu','webgpu'].includes(backend))throw Error('mode');
  const input=pages.map(p=>p.source.replace(/\0/g,''));
  if(!input.some(t=>t.trim()))throw Error('empty');
  if(pages.length>(partial?25000:200)||input.reduce((n,t)=>n+t.length,0)>500000)throw Error('limit');
  await verifyPack(translationPack,{signal,onProgress:f=>onProgress(.08*f,'verify')});
  const route=pivoted(source,target)?[source,'en',target]:[source,target];
  let current=input,pivot;
  for(let i=0;i<route.length-1;i++){
    const from=route[i],to=route[i+1];

    // For these int8 packs, transferring the matrices back to WASM dominates
    // end-to-end time. Only explicitly selected WebGPU uses the JSPI bridge.
    const prefer=backend==='gpu'||backend==='webgpu';
    let highWater=0;
    const reasons=['int8-cpu','hybrid','small-batch','gpu-unavailable','gpu-adapter','gpu-device','gpu-validation','gpu-lost',
      'gpu-session','gpu-run','gpu-timeout','gpu-worker'];
    let resourceRetried=false;
    const run=(device,retry)=>stage(translationPack,current,from,to,{signal,partial,backend:device,
      report:(f,phase)=>{
        highWater=Math.max(highWater,f);
        onProgress(.08+.92*(i+highWater)/(route.length-1),phase,{from,to,step:i+1,steps:route.length-1});
      },
      notify:(state,retried)=>{
        resourceRetried ||= retried;
        const reason=retry || (backend==='cpu'?'requested':reasons.includes(state?.reason)?state.reason:'int8-cpu');
        const detail=Object.freeze({backend:state?.backend==='webgpu'?'webgpu':'cpu',requested:prefer?'gpu':backend==='cpu'?'cpu':'auto',
          reason,...(resourceRetried?{resourceRetried:true}:{}),
          dispatch:Number.isSafeInteger(state?.dispatch)?state.dispatch:0,from,to});
        try{onBackend?.(detail);}catch{}
      }});
    try{current=await run(prefer?'gpu':'cpu');}
    catch(error){
      signal?.throwIfAborted();
      if(!prefer||error?.message!=='engine')throw error;
      current=await run('cpu',reasons.includes(error.reason)?error.reason:'gpu-run');
    }
    if(i===0&&route.length===3)pivot=current;
  }
  signal?.throwIfAborted();
  onProgress(1,'done');
  return pages.map(({page,source,ocr},i)=>({page,source,ocr:!!ocr,...(pivot?{pivot:pivot[i]}:{}),translation:current[i]}));
}

export async function japaneseFont(translationPack,signal){
  await verifyPack(translationPack,{signal});
  return new Uint8Array(await member(translationPack,pack.entries.find(e=>e.type==='font'),signal));
}
