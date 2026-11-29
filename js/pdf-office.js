/* Small dispatcher. Neither Office engine is loaded before an explicit run. */
(function(global){
 'use strict';
 const base=document.currentScript.src,engines=new Map();
 function load(mode){
  if(!engines.has(mode))engines.set(mode,new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=new URL(mode==='full'?'office-full.js':'office-lite.js',base).href;
   const unavailable=()=>{engines.delete(mode);const error=new Error('Office engine unavailable');error.code='OFFICE_ENGINE_UNAVAILABLE';reject(error);};
   script.onload=()=>{const engine=mode==='full'?global.PDFOfficeFull:global.PDFOfficeLite;if(engine?.process)resolve(engine);else unavailable();};
   script.onerror=()=>{script.remove();unavailable();};document.head.append(script);
  }));return engines.get(mode);
 }
 async function process({tool,files=[],options={},onProgress,signal}){
  if(!['docx-pdf','xlsx-pdf','pptx-pdf'].includes(tool)||files.length!==1)throw new Error('Invalid Office document');
  if(!['light','full'].includes(options.officeMode))throw new Error('Choose an Office conversion mode');
  if(signal?.aborted)throw new DOMException('','AbortError');
  const offlineReady=global.primeEarlyPdfAssets?.(options.officeMode);
  const engine=await load(options.officeMode);if(signal?.aborted)throw new DOMException('','AbortError');
  const result=await engine.process({format:tool.split('-')[0],file:files[0],options,onProgress,signal});
  await offlineReady;return result;
 }
 global.PDFOffice=Object.freeze({process});
})(window);
