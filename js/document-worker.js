// Same-origin bootstrap for verified browser assets. Do not process a document
// until the packaged library bytes have passed the worker's own release pins.
'use strict';
importScripts('privacy-hashes.js');
const urlFor=source=>URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
async function checked(path,bytes){
  const pin=self.Pdf4AgentPins;
  if(bytes.length!==pin.sizes[path])throw Error('Length mismatch');
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==pin.hashes[path])throw Error('Integrity mismatch');
  return bytes;
}
async function startOCR(message){
  const source=new URL(message.payload.options.corePath);
  if(source.protocol!=='blob:'||source.origin!==self.location.origin)throw Error('Origin mismatch');
  const bundle=new Uint8Array(await (await fetch(source)).arrayBuffer());
  let offset=0;
  const [core,wasmBinary,worker]=await Promise.all([
    'tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','worker.min.js'
  ].map(file=>{
    const path='vendor/tesseract/'+file,start=offset;
    offset+=self.Pdf4AgentPins.sizes[path];
    return checked(path,bundle.subarray(start,offset));
  }));
  if(offset!==bundle.length)throw Error('Length mismatch');
  const runtime=urlFor(core),entry=urlFor(worker);
  try{
    importScripts(runtime);
    const original=self.TesseractCore;
    self.TesseractCore=opts=>original({...opts,wasmBinary});
    self.addEventListener('message',({data})=>{
      if(data.action==='initialize'&&Array.isArray(data.payload.langs)){
        data.payload.langs=data.payload.langs.map(lang=>typeof lang==='string'?lang:lang.code).join('+');
      }
    });
    importScripts(entry);
    self.dispatchEvent(new MessageEvent('message',{data:message}));
  }finally{URL.revokeObjectURL(runtime);URL.revokeObjectURL(entry);}
}
self.addEventListener('message',async({data})=>{
  if(self.name==='pdf4agent-pdfjs'&&data.type==='pdfjs'){
    let src;
    try{
      src=urlFor(await checked('vendor/pdfjs/pdf.worker.mjs',data.bytes));
      await import(src);
      self.postMessage({type:'ready'});
    }catch{self.postMessage({type:'failed'});}
    finally{if(src)URL.revokeObjectURL(src);}
  }else if(data.action==='load'){
    try{await startOCR(data);}
    catch{
      self.postMessage({workerId:data.workerId,jobId:data.jobId,action:'load',status:'reject',data:'gpu-worker'});
      self.close();
    }
  }
},{once:true});
