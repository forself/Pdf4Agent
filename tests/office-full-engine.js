(async()=>{
 const results=window.__OFFICE_FULL_RESULTS__=[],output=document.getElementById('results');
 function assert(value,message){if(!value)throw Error(message);}
 async function test(name,run){try{const detail=await run();results.push({name,pass:true,...detail});}catch(error){results.push({name,pass:false,error:error.stack||String(error)});}output.textContent=results.map(item=>(item.pass?'PASS ':'FAIL ')+item.name+(item.error?'\n'+item.error:'')).join('\n');}
 window.__OFFICE_FULL_OUTPUTS__={};
 const pdfjs=await import('../vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdfjs/pdf.worker.mjs',location.href).href;
 for(const format of ['docx','xlsx','pptx'])await test(format+' original document → PDF',async()=>{
  const input=new Uint8Array(await(await fetch('tests/fixtures/office-sample.'+format)).arrayBuffer()),before=input.slice(),phases=[];
  const started=performance.now();
  const files=await PDFOfficeFull.process({format,file:{name:'office-sample.'+format,bytes:input},options:{locale:'en'},onProgress:progress=>{phases.push(progress.current);output.textContent='Running '+format+': '+progress.message;}});
  assert(files.length===1&&files[0].mime==='application/pdf','actual PDF output');
  const file=files[0];window.__OFFICE_FULL_OUTPUTS__[format]=file;
  const doc=await pdfjs.getDocument({data:file.bytes.slice(),isEvalSupported:false,standardFontDataUrl:new URL('../vendor/pdfjs/standard_fonts/',location.href).href,cMapUrl:new URL('../vendor/pdfjs/cmaps/',location.href).href,cMapPacked:true}).promise;
  const text=[],pages=[];
  try{for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);text.push((await page.getTextContent()).items.map(item=>item.str||'').join(' '));const viewport=page.getViewport({scale:.6});pages.push({width:viewport.width/.6,height:viewport.height/.6});const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'rgb(255,255,255)'}).promise;canvas.dataset.format=format;document.getElementById('previews').append(canvas);}}
  finally{await doc.destroy();}
  const all=text.join(' ');assert(pages.length===2,'both original pages/sheets/slides preserved');assert(all.includes('繁體中文'),'CJK source text preserved');
  if(format==='docx')assert(all.includes('DOCX ORIGINAL TEST 2026')&&text[1].includes('SECOND DOCUMENT PAGE'),'DOCX original content and page break');
  if(format==='xlsx')assert(all.includes('OFFLINE WORKBOOK 2026')&&all.includes('126')&&pages[0].width>pages[0].height&&pages[1].height>pages[1].width,'XLSX values, formula and distinct sheet orientations');
  if(format==='pptx')assert(text[0].includes('SLIDE ONE')&&text[1].includes('SLIDE TWO')&&Math.abs(pages[0].width/pages[0].height-16/9)<.001,'PPTX slide order and widescreen geometry');
  assert(file.runtimeCached&&file.offlineReady&&file.warnings.length===0,'all four native assets completely cached');
  assert(input.length===before.length&&input.every((value,index)=>value===before[index]),'input buffer preserved');
  assert(document.querySelectorAll('iframe').length===0,'runtime frame must be disposed');
  return{bytes:file.bytes.length,milliseconds:Math.round(performance.now()-started),text,pages,runtimeCached:file.runtimeCached,warnings:file.warnings,phases:[...new Set(phases)]};
 });
 await test('active cancellation disposes the full runtime',async()=>{const input=new Uint8Array(await(await fetch('tests/fixtures/office-sample.docx')).arrayBuffer()),controller=new AbortController();setTimeout(()=>controller.abort(),50);let stopped=false;try{await PDFOfficeFull.process({format:'docx',file:{name:'x.docx',bytes:input},signal:controller.signal,options:{locale:'en'}});}catch(error){stopped=error.name==='AbortError';}assert(stopped&&document.querySelectorAll('iframe').length===0,'abort cleanup');return{};});
 window.__OFFICE_FULL_DONE__=true;document.title=results.every(item=>item.pass)?'PASS — full Office engine':'FAIL — full Office engine';
})().catch(error=>{window.__OFFICE_FULL_DONE__=true;document.getElementById('results').textContent=error.stack||String(error);});
