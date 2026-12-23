async (page)=>{
 const report={suite:'service-worker-offline-browser',checks:[],errors:[],requests:[]};
 const assert=(value,message)=>{if(!value)throw Error(message);};
 page.on('pageerror',error=>report.errors.push(error.message));
 page.on('request',request=>report.requests.push(request.url()));
 await page.evaluate(async()=>{
  await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Offline installation timeout')),120000))]);
  if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
 });
 await page.locator('#cacheBtn[data-bricks-mounted="BasicButton"]').click();
 await page.locator('#offlineCacheProgress[data-state="ready"]').waitFor({state:'attached',timeout:180000});
 report.manifest=await page.evaluate(async()=>{
  const info=await(await fetch('/offline-manifest.json')).json(),keys=await caches.keys(),cache=await caches.open(keys.find(key=>key.endsWith(info.version))),stored=(await cache.keys()).map(request=>new URL(request.url).pathname);
  const workerURL=new URL(navigator.serviceWorker.controller.scriptURL),workerVersion=workerURL.searchParams.get('v');if(workerVersion!==info.version)throw Error('Active worker version does not match the current resource manifest');
  const optional=file=>file.startsWith('vendor/tesseract/')||file.startsWith('vendor/office-full/')||file==='js/office-lite.js'||file==='js/office-full.js';
  const missing=info.files.filter(file=>!optional(file)&&!stored.includes('/'+file));
  if(missing.length)throw Error('Missing base cache: '+missing.slice(0,3));
  if(stored.some(path=>path.startsWith('/vendor/tesseract/')))throw Error('OCR downloaded before it was selected');
  if(stored.some(path=>path.startsWith('/vendor/office-full/')||path==='/js/office-lite.js'||path==='/js/office-full.js'))throw Error('Office engine downloaded before it was selected');
  return {version:info.version,resources:info.files.length,cached:stored.length,bytes:info.bytes,workerURL:workerURL.href,workerVersion};
 });
 report.checks.push({name:'complete-base-cache-ocr-lazy',pass:true});
 async function prime(tool,fixture,select,value) {
  await page.locator('[data-tool="'+tool+'"]').click();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles('tests/fixtures/'+fixture);
  await page.locator('#select-'+select).click();
  await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
  await page.locator(tool==='ocr'?'#ocrStartBtn':'#runBtn').click();
  await page.locator('[data-save="0"]').waitFor({timeout:180000});
  const outputs=await page.evaluate(async()=>(await window.pdfToolboxDiagnostics()).previewResults);
  assert(outputs.length===1 && outputs[0].sha256,tool+' priming failed');
  await page.locator('#backBtn').click();
 }
 await prime('ocr','advanced-scan.pdf','language','eng');
 report.ocrCached=await page.evaluate(async()=>{const all=[];for(const name of await caches.keys())for(const request of await(await caches.open(name)).keys())if(request.url.includes('/vendor/tesseract/'))all.push(new URL(request.url).pathname);return all;});
 assert(report.ocrCached.some(path=>path.endsWith('/eng.traineddata.gz')),'English model was not cached');
 assert(!report.ocrCached.some(path=>/chi_tra|jpn/.test(path)),'Unused language models were fetched');
 report.checks.push({name:'selected-ocr-model-cache-only',pass:true});
 await prime('xlsx-pdf','office-sample.xlsx','officeMode','light');
 report.officeCached=await page.evaluate(async()=>{const paths=[];for(const name of await caches.keys())for(const request of await(await caches.open(name)).keys())if(/\/js\/office-(?:lite|full)\.js$|\/vendor\/office-full\//.test(new URL(request.url).pathname))paths.push(new URL(request.url).pathname);return paths;});
 assert(JSON.stringify(report.officeCached)===JSON.stringify(['/js/office-lite.js']),'Office selected-mode cache mismatch');report.checks.push({name:'office-only-selected-light-engine-loads',pass:true});
 await page.context().setOffline(true);
 try{
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-tool=ocr]').click();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles('tests/fixtures/advanced-scan.pdf');
  await page.locator('#select-language').waitFor();
  await page.locator('#select-language').click();await page.locator('.dropdown__menu:visible .dropdown__option[data-value="eng"]').click();
  await page.locator('#ocrStartBtn').click();await page.locator('#resultPanel').waitFor({state:'visible',timeout:180000});
  report.output=await page.evaluate(async()=>{const value=await window.pdfToolboxDiagnostics();const text=document.getElementById('resultPreviewText');if(!value.previewReady||!text.getClientRects().length||!/OFFLINE\s+OCR\s+TEST/i.test(text.textContent)||document.getElementById('resultPreviewImg').getClientRects().length)throw Error('No offline recognized-text preview');return value.previewResults;});
  report.checks.push({name:'offline-reload-ui-ocr-pdf-preview',pass:true});
  const fileEvent=page.waitForEvent('download');await page.locator('[data-save="0"]').click();const file=await fileEvent;await file.saveAs('output/playwright/offline/searchable-offline.pdf');
  report.download=file.suggestedFilename();report.checks.push({name:'offline-real-result-download',pass:true});
  await page.locator('#backBtn').click();await page.locator('[data-tool="xlsx-pdf"]').click();await page.locator('#workspace').waitFor();await page.locator('#fileInput').setInputFiles('tests/fixtures/office-sample.xlsx');
  await page.locator('#select-officeMode').click();await page.locator('.dropdown__menu:visible .dropdown__option[data-value="light"]').click();
  await page.locator('#runBtn').click();await page.locator('#resultPanel').waitFor({state:'visible',timeout:90000});
  report.officeOutput=await page.evaluate(async()=>{const state=await window.pdfToolboxDiagnostics();if(!state.previewReady||!document.getElementById('resultPreviewImg').src.startsWith('data:image'))throw Error('No offline Office result preview');return state.previewResults;});
  const officeEvent=page.waitForEvent('download');await page.locator('[data-save="0"]').click();const officeFile=await officeEvent;await officeFile.saveAs('output/playwright/offline/office-light-offline.pdf');report.officeDownload=officeFile.suggestedFilename();report.checks.push({name:'offline-light-office-pdf-preview-download',pass:true});
  await page.locator('#language-select').click();await page.locator('.dropdown__menu:visible .dropdown__option[data-value="en"]').click();
  report.officeTranslated=await page.evaluate(async()=>({output:(await window.pdfToolboxDiagnostics()).previewResults,warnings:document.getElementById('resultWarnings').textContent}));
  assert(JSON.stringify(report.officeTranslated.output)===JSON.stringify(report.officeOutput)&&/Light mode/.test(report.officeTranslated.warnings),'Office language switch lost output or warning translation');report.checks.push({name:'offline-office-language-preserves-result-bytes',pass:true});
 }finally{await page.context().setOffline(false);}
 report.independentRead=await page.evaluate(async()=>{
  const response=await fetch('/output/playwright/offline/searchable-offline.pdf');if(!response.ok)throw Error('Cannot reopen saved offline result');
  const bytes=new Uint8Array(await response.arrayBuffer()),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(value=>value.toString(16).padStart(2,'0')).join('');
  const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
  const document=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;
  try{const page=await document.getPage(1);return {bytes:bytes.length,sha256,pageCount:document.numPages,size:[page.view[2],page.view[3]],text:(await page.getTextContent()).items.map(item=>item.str).join(' ')};}finally{await document.destroy();}
 });
 assert(report.independentRead.sha256===report.output[0].sha256,'Offline downloaded file differs from actual preview');
 assert(report.independentRead.pageCount===1&&JSON.stringify(report.independentRead.size)==='[900,500]','Offline downloaded page geometry changed');
 assert(/OFFLINE\s+OCR\s+TEST/.test(report.independentRead.text)&&/2026/.test(report.independentRead.text)&&/HELLO\s+WORLD/.test(report.independentRead.text),'Offline downloaded PDF lacks recognized searchable text');
 report.checks.push({name:'saved-file-independent-sha-geometry-searchable-text',pass:true});
 report.officeIndependentRead=await page.evaluate(async()=>{const response=await fetch('/output/playwright/offline/office-light-offline.pdf');if(!response.ok)throw Error('Cannot reopen saved Office result');const bytes=new Uint8Array(await response.arrayBuffer()),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(value=>value.toString(16).padStart(2,'0')).join('');const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';const doc=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;try{const text=[];for(let number=1;number<=doc.numPages;number++)text.push((await(await doc.getPage(number)).getTextContent()).items.map(item=>item.str).join(' '));return{bytes:bytes.length,sha256,pageCount:doc.numPages,text};}finally{await doc.destroy();}});
 assert(report.officeIndependentRead.sha256===report.officeOutput[0].sha256&&report.officeIndependentRead.pageCount===2&&/126/.test(report.officeIndependentRead.text[0])&&/GAMMA/.test(report.officeIndependentRead.text[1]),'Office downloaded result differs from expected actual preview/content');report.checks.push({name:'office-saved-file-independent-hash-and-content',pass:true});
 report.cachedUserDocuments=await page.evaluate(async()=>{const paths=[];for(const key of await caches.keys())for(const request of await(await caches.open(key)).keys())if(/\/tests\/fixtures\/|\/output\//.test(new URL(request.url).pathname))paths.push(request.url);return paths;});
 assert(!report.cachedUserDocuments.length,'Input/result files entered the static cache');report.checks.push({name:'no-document-result-cache',pass:true});
 report.pass=report.checks.every(item=>item.pass)&&report.errors.length===0;
 const event=page.waitForEvent('download');await page.evaluate(data=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download='offline-report.json';a.click();},report);const downloaded=await event;await downloaded.saveAs('output/playwright/offline/report.json');await downloaded.saveAs('tests/offline-verification-report.json');
 return report;
}
