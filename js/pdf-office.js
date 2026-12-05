/* Small dispatcher. Neither Office engine is loaded before an explicit run. */
(function(global){
 'use strict';
 const base=document.currentScript.src,engines=new Map();
 const labels={
  'zh-TW':{light:'載入輕量 Office 轉換元件',full:'載入完整 Office 轉換元件'},
  en:{light:'Loading the lightweight Office converter',full:'Loading the full Office converter'},
  ja:{light:'軽量 Office 変換エンジンを読み込み中',full:'完全版 Office 変換エンジンを読み込み中'}
 };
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
  const mode=options.officeMode,ready=mode==='full'?global.PDFOfficeFull:global.PDFOfficeLite;
  const locale=String(options.locale||'zh-TW');
  const formatMessage=code=>labels[code.startsWith('ja')?'ja':code.startsWith('en')?'en':'zh-TW'][mode];
  const report=loaded=>onProgress?.({current:0,total:1,message:formatMessage(locale),formatMessage,resource:{phase:'office-engine',loaded,total:1,unit:'items'}});
  if(!ready)report(0);
  const engine=await load(mode);if(signal?.aborted)throw new DOMException('','AbortError');
  if(!ready)report(1);
  const result=await engine.process({format:tool.split('-')[0],file:files[0],options,onProgress,signal});
  await offlineReady;return result;
 }
 global.PDFOffice=Object.freeze({process});
})(window);
