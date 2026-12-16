async (page) => {
  page.setDefaultTimeout(20000);
  const report = { suite:'all-12-tools-real-ui', started:new Date().toISOString(), tools:[], checks:[], errors:[], requests:[] };
  const directory='output/playwright/all-tools/run-'+new Date().toISOString().replace(/[:.]/g,'-');
  report.artifactDirectory=directory;
  const fixture='tests/fixtures/sample-three-pages.pdf';
  const password='UI Secret 2026!';
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const equal=(actual,expected,message)=>assert(JSON.stringify(actual)===JSON.stringify(expected),`${message}: ${JSON.stringify(actual)}`);
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('request',request=>{if(!request.url().startsWith('data:')&&!request.url().startsWith('blob:'))report.requests.push(request.url());});
  await page.context().route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.setViewportSize({width:1440,height:1000});
  if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();
  report.availableToolCount=await page.locator('[data-tool]').count();
  async function ready(){await page.waitForFunction(()=>{const e=document.getElementById('runBtn');return e&&!e.disabled;});}
  async function open(tool){if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();await page.locator(`[data-tool="${tool}"]`).click();}
  async function upload(files=fixture){await page.locator('#fileInput').setInputFiles(files);await page.waitForFunction(()=>document.querySelector('#fileList .file-row')&&!document.getElementById('fileInput').disabled);}
  async function field(name,value){
    const visibleSelect=page.locator('#select-'+name);
    if(await visibleSelect.count()){
      await visibleSelect.click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${value}"]`).click();
    }else{
      const input=page.locator(`[name="${name}"]`).first();
      if(await input.evaluate(e=>e.tagName==='SELECT'))await input.selectOption(String(value));else await input.fill(String(value));
      await input.dispatchEvent('change');
    }
  }
  async function diagnostic(){return page.evaluate(()=>typeof window.pdfToolboxDiagnostics==='function'?window.pdfToolboxDiagnostics():null);}
  async function previewReady(){
    return page.evaluate(async()=>{const deadline=Date.now()+45000;while(Date.now()<deadline){if(typeof window.pdfToolboxDiagnostics!=='function')throw Error('Result preview diagnostics unavailable');const snapshot=await window.pdfToolboxDiagnostics();if(snapshot.previewReady&&snapshot.previewRevision===snapshot.revision&&snapshot.previewResults.length)return snapshot;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Result preview did not become current and ready');});
  }
  async function run(){await page.locator('#runBtn').click();await page.locator('#resultPanel').waitFor({state:'visible',timeout:45000});await ready();}
  async function download(index,name){const event=page.waitForEvent('download');await page.locator(`[data-save="${index}"]`).click();const file=await event;const target=`${directory}/${name}`;await file.saveAs(target);return {path:target,name:file.suggestedFilename()};}
  async function read(path){return page.evaluate(async path=>{
    for(let attempt=0;attempt<25;attempt++){
      const response=await (window.__testAsset || fetch)('/'+path+'?read='+attempt);
      if(response.ok){const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>40)return Array.from(bytes);}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error('Could not read downloaded artifact '+path);
  },path);}
  async function inspect(path){const data=await read(path);return page.evaluate(async data=>{
    const bytes=new Uint8Array(data);const doc=await PDFLib.PDFDocument.load(bytes);
    const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
    const task=pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false,cMapUrl:'/vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/vendor/pdfjs/standard_fonts/'});const rendered=await task.promise;
    const text=[];try{for(let i=1;i<=rendered.numPages;i++)text.push((await(await rendered.getPage(i)).getTextContent()).items.map(item=>item.str).join(' '));}finally{await rendered.destroy();}
    return {count:doc.getPageCount(),widths:doc.getPages().map(p=>Math.round(p.getWidth())),heights:doc.getPages().map(p=>Math.round(p.getHeight())),rotations:doc.getPages().map(p=>((p.getRotation().angle%360)+360)%360),text,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('')};
  },data);}
  async function verifyPreview(path,before){
    assert(before,'Result preview diagnostics missing');
    const data=await read(path);
    return page.evaluate(async ({data,before})=>{
      const bytes=new Uint8Array(data);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
      const expected=before.previewResults.find(r=>r.sha256===hash);
      if(!expected){const current=await window.pdfToolboxDiagnostics();throw Error('Downloaded bytes differ from preview candidate: before='+before.previewResults.map(r=>r.sha256).join(',')+' downloaded='+hash+' current='+current.previewResults.map(r=>r.sha256).join(',')+' revisions='+before.revision+'/'+current.revision);}
      const current=await window.pdfToolboxDiagnostics();
      const image=document.getElementById('resultPreviewImg');
      const rendered=current.rendered;
      if(image&&rendered&&image.src&&expected.mime==='application/pdf'&&Number.isFinite(rendered.scale)){
        await image.decode();const independent=await PDFTools.thumbnail(bytes,rendered.pageIndex,rendered.scale);
        if(independent.url!==image.src)throw Error('Independent rendering of downloaded PDF differs from displayed result preview');
        return {supported:true,byteHash:hash,pixelsEqual:true,page:rendered.pageIndex};
      }
      if(expected.mime==='application/pdf')throw Error('A PDF result was exported without a verifiable rendered result preview');
      if(image&&rendered&&expected.mime.startsWith('image/')){await image.decode();const independent=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(new Blob([bytes],{type:expected.mime}));});if(independent!==image.src)throw Error('Downloaded image differs from displayed image result');return {supported:true,byteHash:hash,pixelsEqual:true};}
      throw Error('Result preview image missing');
    },{data,before});
  }
  async function screenshot(tool){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`${directory}/${tool}-desktop.png`,fullPage:true,animations:'disabled'});await page.setViewportSize({width:390,height:844});const width=await page.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));assert(width.sw<=width.w,tool+' mobile horizontal overflow');await page.screenshot({path:`${directory}/${tool}-mobile.png`,fullPage:true,animations:'disabled'});await page.setViewportSize({width:1440,height:1000});}
  async function test(tool,execute){const result={tool,pass:false};report.tools.push(result);try{await open(tool);result.components=await page.evaluate(async tool=>{const ui=await import('/js/bricks-ui.js'),library=await import('/lib/ui_components/index.js'),config=await import('/js/tool-config.js');const records=ui.getComponentDiagnostics().filter(r=>r.connected);if(records.some(r=>typeof library[r.type]!=='function'||!(r.instance instanceof library[r.type])))throw Error('Non-library component instance');const mounted=records.filter(r=>document.getElementById('toolOptions').contains(r.element)).map(r=>r.type);const expected=(config.toolSchemas[tool]||[]).filter(field=>!['File','Text'].includes(field.component)).map(field=>field.component);for(const type of expected)if(!mounted.includes(type))throw Error('Tool setting does not mount '+type);return {mounted:records.map(r=>r.type),form:mounted,expected};},tool);result.details=await execute();await screenshot(tool);result.pass=true;}catch(error){result.error=error.stack||String(error);await page.screenshot({path:`${directory}/${tool}-FAIL.png`,fullPage:true}).catch(()=>{});}await page.evaluate(value=>window.__allToolsProgress=value,report);}

  await test('merge',async()=>{await upload([fixture,'tests/fixtures/sample-two-pages.pdf']);await page.locator('[data-range]').nth(0).fill('3,1');await page.locator('[data-range]').nth(1).fill('2');await field('outputName','merge.v2');const candidate=await previewReady();await run();const file=await download(0,'merge.pdf');const doc=await inspect(file.path);equal(doc.widths,[540,320,620],'merge source-page order');assert(doc.text[0].includes('A3')&&doc.text[1].includes('A1')&&doc.text[2].includes('B2'),'merge original labels');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('split',async()=>{await upload();await field('splitMode','every');await field('every',2);const candidate=await previewReady();await run();assert(await page.locator('[data-save]').count()===2,'split two outputs');const files=[await download(0,'split-1.pdf'),await download(1,'split-2.pdf')];const docs=[];for(const file of files)docs.push(await inspect(file.path));equal(docs.map(d=>d.count),[2,1],'split counts');equal(docs[1].widths,[540],'split tail');const preview=await verifyPreview(files[0].path,candidate);const zipEvent=page.waitForEvent('download');await page.locator('#zipBtn').click();const zipped=await zipEvent;const zipPath=`${directory}/split.zip`;await zipped.saveAs(zipPath);const zipBytes=await read(zipPath);const zip=await page.evaluate(async data=>{const zip=await JSZip.loadAsync(new Uint8Array(data));return Object.keys(zip.files);},zipBytes);assert(zip.length===2,'ZIP member count');return {files,counts:docs.map(d=>d.count),zip,preview};});
  await test('images',async()=>{await upload(['tests/fixtures/sample.png','tests/fixtures/sample.jpg']);await field('paper','A5');await field('orientation','landscape');await field('margin',12);await field('fit','contain');const candidate=await previewReady();await run();const file=await download(0,'images.pdf');const doc=await inspect(file.path);equal(doc.widths,[595,595],'A5 landscape widths');equal(doc.heights,[420,420],'A5 landscape heights');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('pdf-images',async()=>{await upload();await field('range','2');await field('format','png');await field('scale',1);const pngCandidate=await previewReady();await run();const png=await download(0,'page2.png');const pngBytes=await read(png.path);const image=await page.evaluate(async data=>{const bytes=new Uint8Array(data);const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));const result={width:bitmap.width,height:bitmap.height,signature:Array.from(bytes.slice(0,8))};bitmap.close();return result;},pngBytes);equal(image.signature,[137,80,78,71,13,10,26,10],'PNG bytes');equal([image.width,image.height],[550,430],'PNG respects source rotation');const pngPreview=await verifyPreview(png.path,pngCandidate);await field('format','jpeg');await field('quality',0.65);await field('scale',1);const jpgCandidate=await previewReady();await run();const jpg=await download(0,'page2.jpg');const jpgBytes=await read(jpg.path);equal(jpgBytes.slice(0,2),[255,216],'JPG signature');return {png,jpg,image,pngPreview,jpgPreview:await verifyPreview(jpg.path,jpgCandidate)};});
  await test('extract',async()=>{await upload();await field('range','3,1');const candidate=await previewReady();await run();const file=await download(0,'extract.pdf');const doc=await inspect(file.path);equal(doc.widths,[540,320],'extract order');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('reorder',async()=>{await upload();await page.locator('#reverseBtn').click();const candidate=await previewReady();await run();const file=await download(0,'reorder.pdf');const doc=await inspect(file.path);equal(doc.widths,[540,430,320],'reverse page order');assert(doc.text[0].includes('A3')&&doc.text[2].includes('A1'),'reordered labels');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('delete',async()=>{await upload();await field('range','2');const candidate=await previewReady();await run();const file=await download(0,'delete.pdf');const doc=await inspect(file.path);equal(doc.widths,[320,540],'deleted middle page');assert(doc.text.every(s=>!s.includes('A2')),'deleted page label absent');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('rotate',async()=>{await upload();await field('range','2');await field('rotation',90);const candidate=await previewReady();await run();const file=await download(0,'rotate.pdf');const doc=await inspect(file.path);equal(doc.rotations,[0,180,180],'selected page rotation');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('watermark',async()=>{await upload();await field('range','1');await field('text','VISIBLE TEST');await field('angle',0);await field('size',22);await field('opacity',0.5);await field('position','top');const candidate=await previewReady();await run();const file=await download(0,'watermark.pdf');const doc=await inspect(file.path);assert(doc.text[0].includes('VISIBLE TEST'),'watermark text in saved PDF');assert(doc.text[0].includes('A1'),'original text retained');assert(!doc.text[1].includes('VISIBLE TEST'),'unselected page not watermarked');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('page-numbers',async()=>{await upload();await field('start',7);await field('format','P{page}/{total}');await field('position','bottom-right');const candidate=await previewReady();await run();const file=await download(0,'numbers.pdf');const doc=await inspect(file.path);assert(doc.text.every((s,i)=>s.includes('P'+(7+i)+'/3')),'all page numbers correct');return {file,...doc,preview:await verifyPreview(file.path,candidate)};});
  await test('encrypt',async()=>{await upload();await field('password',password);await field('confirmPassword',password);await run();const file=await download(0,'encrypted.pdf');const data=await read(file.path);const encryption=await page.evaluate(async ({data,password})=>{const bytes=new Uint8Array(data);const raw=new TextDecoder('latin1').decode(bytes);let rejected=false;try{await PDFLib.PDFDocument.load(bytes);}catch(error){rejected=/encrypt/i.test(error.message);}const lib=await import('/vendor/pdfjs/pdf.mjs');lib.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';const task=lib.getDocument({data:bytes.slice(),password,isEvalSupported:false});const doc=await task.promise;try{return {rejected,aes256:/\/Length\s+256\b/.test(raw)&&/\/R\s+6\b/.test(raw),count:doc.numPages,text:(await(await doc.getPage(1)).getTextContent()).items.map(i=>i.str).join(' ')};}finally{await doc.destroy();}},{data,password});assert(encryption.rejected&&encryption.aes256&&encryption.count===3&&encryption.text.includes('A1'),'real AES256 and correct-password content');return {file,encryption};});
  await test('decrypt',async()=>{await upload(`${directory}/encrypted.pdf`);await field('password','wrong password');await page.locator('#runBtn').click();await page.waitForFunction(()=>document.querySelector('#status').classList.contains('error'));assert(await page.locator('[data-save]').count()===0,'wrong password creates no output');await field('password',password);await run();const file=await download(0,'decrypted.pdf');const doc=await inspect(file.path);equal(doc.widths,[320,430,540],'decrypted original pages');assert(doc.text[0].includes('A1')&&doc.text[2].includes('A3'),'decrypted labels');return {file,...doc,wrongPasswordRejected:true};});

  if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();
  try{
    const diagnostics=await page.evaluate(async()=>{const ui=await import('/js/bricks-ui.js');const lib=await import('/lib/ui_components/index.js');const records=ui.getComponentDiagnostics();return records.filter(r=>r.connected).map(r=>({type:r.type,real:typeof lib[r.type]==='function'&&r.instance instanceof lib[r.type],element:r.element.tagName}));});
    assert(diagnostics.length>=12&&diagnostics.every(r=>r.real),'real constructor instances for mounted components');report.checks.push({name:'genuine-Bricks4Agent-instances',pass:true,diagnostics});
  }catch(error){report.checks.push({name:'genuine-Bricks4Agent-instances',pass:false,error:String(error)});}
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:width===1440?1000:844});for(const theme of ['light','dark']){const current=await page.evaluate(()=>document.documentElement.dataset.theme||'light');if(current!==theme)await page.locator('#themeBtn').click();const measure=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,svg:document.querySelectorAll('svg').length}));report.checks.push({name:`layout-${width}-${theme}`,pass:measure.scrollWidth<=width&&measure.svg===0,...measure});await page.screenshot({path:`${directory}/home-${width}-${theme}.png`,fullPage:true,animations:'disabled'});}}
  if(await page.locator('#language-select').count()){
    for(const language of ['en','ja','zh-TW']){try{await page.locator('#language-select').click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${language}"]`).click();await page.waitForFunction(expected=>document.documentElement.lang===expected,language==='zh-TW'?'zh-Hant':language);const titles=await page.locator('[data-tool] h3').allTextContents();const translated=language==='en'?/Merge/i.test(titles[0]):language==='ja'?/結合/.test(titles[0]):/合併/.test(titles[0]);report.checks.push({name:'language-'+language,pass:titles.length===report.availableToolCount&&translated,titles});await page.screenshot({path:`${directory}/language-${language}.png`,fullPage:true,animations:'disabled'});}catch(error){report.checks.push({name:'language-'+language,pass:false,error:String(error)});}}
  }else report.checks.push({name:'language-selector',pass:false,error:'language-select missing'});
  try{
    await page.setViewportSize({width:1440,height:1000});await open('rotate');await upload();await field('range','1');await field('rotation',90);const first=await previewReady();
    await field('rotation',180);const second=await previewReady();assert(second.revision>first.revision&&second.previewResults[0].sha256!==first.previewResults[0].sha256,'changing rotation must replace candidate bytes');assert(second.rendered.url!==first.rendered.url,'changing rotation must update visible result image');
    await field('range','99');await page.waitForFunction(()=>document.getElementById('runBtn').disabled&&document.getElementById('status').classList.contains('error'));assert(await page.locator('#resultPreviewImg').isHidden(),'invalid edits must remove obsolete preview');
    report.checks.push({name:'live-edit-invalidation-and-invalid-range',pass:true,revisionBefore:first.revision,revisionAfter:second.revision});
  }catch(error){report.checks.push({name:'live-edit-invalidation-and-invalid-range',pass:false,error:String(error)});}
  try{
    await open('watermark');await upload();await field('text','Keep my data 中文');await field('size',27);const before=await previewReady();
    for(const language of ['en','ja','zh-TW']){await page.locator('#language-select').click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${language}"]`).click();await page.waitForFunction(expected=>document.documentElement.lang===expected,language==='zh-TW'?'zh-Hant':language);assert(await page.locator('[name=text]').inputValue()==='Keep my data 中文','language switch changed user text');assert(await page.locator('[name=size]').inputValue()==='27','language switch changed numeric option');assert(await page.locator('#fileList .file-row').count()===1,'language switch discarded source');const after=await previewReady();equal(after.previewResults.map(r=>r.sha256),before.previewResults.map(r=>r.sha256),'language switch changed rendered result bytes');const leaked=await page.locator('body').innerText();assert(!/\b(?:work|common|fields|tools)\.[a-z][\w.-]*/.test(leaked),'untranslated message key visible');}
    report.checks.push({name:'language-preserves-files-options-preview',pass:true});
  }catch(error){report.checks.push({name:'language-preserves-files-options-preview',pass:false,error:String(error)});}
  try{
    await open('page-numbers');await upload();
    for(const draft of ['-','','999999999','1.5']){
      await page.locator('[name=start]').fill(draft);await page.locator('[name=start]').press('Tab');
      await page.waitForFunction(()=>document.getElementById('runBtn').disabled&&document.getElementById('status').classList.contains('error'));
      equal(await page.locator('[name=start]').inputValue(),draft,'invalid number draft was silently rewritten');
      assert(await page.locator('#resultPreviewImg').isHidden(),'invalid number left an obsolete result image visible');
    }
    await field('start',7);const snapshot=await previewReady();assert(snapshot.previewReady,'corrected numeric value did not restore a current preview');
    equal(await page.locator('[name=start]').inputValue(),'7','valid numeric draft not retained');
    report.checks.push({name:'number-draft-and-validation',pass:true,drafts:['-','','999999999','1.5']});
  }catch(error){report.checks.push({name:'number-draft-and-validation',pass:false,error:String(error)});}
  report.finished=new Date().toISOString();report.pass=report.tools.length===12&&report.tools.every(r=>r.pass)&&report.checks.every(r=>r.pass)&&report.errors.length===0;
  report.remoteRequests=report.requests.filter(url=>new URL(url).hostname!=='127.0.0.1');report.pass=report.pass&&report.remoteRequests.length===0;
  const downloadEvent=page.waitForEvent('download');await page.evaluate(report=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='all-tools-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},report);const reportDownload=await downloadEvent;await reportDownload.saveAs(`${directory}/report.json`);await reportDownload.saveAs('output/playwright/all-tools/report.json');
  await page.evaluate(value=>window.__allToolsReport=value,report);
  return {pass:report.pass,tools:report.tools.map(r=>({tool:r.tool,pass:r.pass,error:r.error})),checks:report.checks.map(r=>({name:r.name,pass:r.pass,error:r.error})),errors:report.errors,report:`${directory}/report.json`};
}
