async (page) => {
  page.setDefaultTimeout(25000);
  const directory='output/playwright/office/run-'+new Date().toISOString().replace(/[:.]/g,'-');
  const report={suite:'office-6-mode-format-real-ui',started:new Date().toISOString(),artifactDirectory:directory,tools:[],checks:[],errors:[],cspViolations:[],expectedPolicyBlocks:[],requests:[]};
  const source='tests/fixtures/office-sample.docx';
  const params=new URL(page.url()).searchParams;
  const modes=(params.get('testModes')||'light,full').split(',');
  const formats=(params.get('testFormats')||'docx,xlsx,pptx').split(',');
  const skipOffline=params.get('skipOffline')==='1';
  let currentMode='',offlineStage=false;
  report.requestedModes=modes;report.requestedFormats=formats;report.network=[];report.unexpectedNetwork=[];
  const runtimeNames=new Set(['soffice.js','soffice.wasm','soffice.data','soffice.data.js.metadata']);
  const nativeAsset=url=>url.origin==='https://cdn.zetaoffice.net'&&url.pathname==='/zetaoffice_latest/'+url.pathname.split('/').pop()&&runtimeNames.has(url.pathname.split('/').pop())&&!url.search;

  const selected=new URL(page.url()).searchParams.get('testTools')?.split(',').filter(Boolean)||[];
  report.requestedToolIds=selected.length?selected:'all3-office-tools';
  const assert=(value,message)=>{if(!value)throw Error(message);};
  const equal=(actual,expected,message)=>assert(JSON.stringify(actual)===JSON.stringify(expected),message+': '+JSON.stringify(actual));
  page.on('pageerror',error=>report.errors.push(error.message));
  let hostileHtmlPhase=false;
  page.on('console',message=>{if(message.type()!=='error'||!/Content Security Policy|violates.*directive|Refused to/.test(message.text()))return;const value=message.text().slice(0,400);if(hostileHtmlPhase&&/^Executing inline event handler violates/.test(value))report.expectedPolicyBlocks.push({phase:'hostile-html-inline-event-attributes',message:value});else report.cspViolations.push(value);});
  page.context().on('request',request=>{if(/^(data:|blob:)/.test(request.url()))return;const url=new URL(request.url()),headers=request.headers();report.requests.push(request.url());const record={url:request.url(),method:request.method(),postBytes:(request.postData()||'').length,mode:currentMode,offline:offlineStage,referrer:headers.referer||'',cookie:Boolean(headers.cookie)};report.network.push(record);if(record.method!=='GET'&&record.method!=='HEAD')report.unexpectedNetwork.push(record);if(url.hostname!=='127.0.0.1'&&!(currentMode==='full'&&!offlineStage&&nativeAsset(url)&&record.method==='GET'&&record.postBytes===0&&!record.referrer&&!record.cookie))report.unexpectedNetwork.push(record);});
  await page.context().route('**/*',route=>{const request=route.request(),url=new URL(request.url());return url.hostname==='127.0.0.1'||(currentMode==='full'&&!offlineStage&&nativeAsset(url)&&request.method()==='GET'&&!request.postData())?route.continue():route.abort();});
  await page.setViewportSize({width:1440,height:1000});
  report.availableToolCount=await page.locator('[data-tool]').count();
  await page.evaluate(()=>{window.__advancedReadArtifact=async path=>{for(let attempt=0;attempt<30;attempt++){const response=await (window.__testAsset || fetch)('/'+path+'?artifact='+attempt);if(response.ok){const result=new Uint8Array(await response.arrayBuffer());if(result.length)return result;}await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Saved artifact unavailable: '+path);};});
  async function open(tool){if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();await page.locator(`[data-tool="${tool}"]`).click();}
  async function upload(files=source){await page.locator('#fileInput').setInputFiles(files);await page.waitForFunction(()=>document.querySelector('#fileList .file-row')&&!document.getElementById('fileInput').disabled);}
  async function field(name,value){
    const select=page.locator('#select-'+name);
    if(await select.count()){await select.click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${value}"]`).click();}
    else {const input=page.locator(`[name="${name}"]`).first();await input.fill(String(value));await input.dispatchEvent('change');}
  }
  async function previewReady(){return page.evaluate(async()=>{const deadline=Date.now()+90000;while(Date.now()<deadline){const value=await window.pdfToolboxDiagnostics();if(value.previewReady&&value.previewRevision===value.revision&&value.previewResults.length)return value;await new Promise(resolve=>setTimeout(resolve,80));}throw Error('Current result preview did not become ready: '+document.getElementById('status').textContent);});}
  async function run(timeout=360000){await page.locator('#runBtn').click();await page.waitForFunction(()=>!document.getElementById('resultPanel').classList.contains('hidden')||(document.getElementById('status').classList.contains('error')&&!document.getElementById('runBtn').disabled),null,{timeout});await page.waitForFunction(()=>!document.getElementById('runBtn').disabled,null,{timeout});if(await page.locator('#status').evaluate(element=>element.classList.contains('error')))throw Error(await page.locator('#status').innerText());}
  async function download(index,name){const event=page.waitForEvent('download');await page.locator(`[data-save="${index}"]`).click();const item=await event,path=`${directory}/${name}`;await item.saveAs(path);return {path,name:item.suggestedFilename()};}
  async function bytes(path){return page.evaluate(async path=>{for(let i=0;i<30;i++){const response=await (window.__testAsset || fetch)('/'+path+'?artifact='+i);if(response.ok){const result=new Uint8Array(await response.arrayBuffer());if(result.length)return Array.from(result);}await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Saved artifact unavailable: '+path);},path);}
  async function inspect(path){return page.evaluate(async path=>{
    const bytes=await window.__advancedReadArtifact(path),doc=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false});
    const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
    const parsed=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false,cMapUrl:'/vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/vendor/pdfjs/standard_fonts/'}).promise;
    const text=[];try{for(let i=1;i<=parsed.numPages;i++)text.push((await(await parsed.getPage(i)).getTextContent()).items.map(item=>item.str).join(' '));}finally{await parsed.destroy();}
    return {producer:doc.getProducer()||'',creator:doc.getCreator()||'',count:doc.getPageCount(),sizes:doc.getPages().map(p=>[p.getWidth(),p.getHeight()]),cropBoxes:doc.getPages().map(p=>p.getCropBox()),text,subject:doc.getSubject()||'',fields:doc.getForm().getFields().map(f=>({name:f.getName(),type:f.constructor.name,value:typeof f.getText==='function'?f.getText():typeof f.isChecked==='function'?f.isChecked():typeof f.getSelected==='function'?f.getSelected():null})),images:doc.getPages().map(page=>{const resources=page.node.Resources(),objects=resources&&resources.lookupMaybe(PDFLib.PDFName.of('XObject'),PDFLib.PDFDict);return objects?objects.entries().filter(([,ref])=>{const object=doc.context.lookup(ref);return object&&object.dict&&String(object.dict.get(PDFLib.PDFName.of('Subtype')))==='/Image';}).length:0;})};
  },path);}
  async function preview(path,before){return page.evaluate(async({path,before})=>{
    const bytes=await window.__advancedReadArtifact(path),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');
    const expected=before.previewResults.find(item=>item.sha256===hash);if(!expected)throw Error('Export differs from the actual preview candidate');
    const current=await window.pdfToolboxDiagnostics();
    if(expected.mime==='application/pdf'){
      const image=document.getElementById('resultPreviewImg');if(!image||!current.rendered)throw Error('PDF preview image missing');await image.decode();
      const independent=await PDFTools.thumbnail(bytes,current.rendered.pageIndex,current.rendered.scale);if(independent.url!==image.src)throw Error('Downloaded PDF rerender differs from visible result');
      return {sha256:hash,pixelsEqual:true};
    }
    const text=document.getElementById('resultPreviewText');if(!text||text.hidden||text.textContent!==new TextDecoder().decode(bytes))throw Error('Downloaded text differs from visible result text');
    return {sha256:hash,textEqual:true};
  },{path,before});}
  async function pixel(path,x,y){return page.evaluate(async({path,x,y})=>{const rendered=await PDFTools.thumbnail(await window.__advancedReadArtifact(path),0,1);const image=new Image();image.src=rendered.url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');context.drawImage(image,0,0);const value=Array.from(context.getImageData(x,y,1,1).data);return value;},{path,x,y});}
  async function changedRegion(path,box){return page.evaluate(async({path,box})=>{const rendered=await PDFTools.thumbnail(await window.__advancedReadArtifact(path),0,1);const image=new Image();image.src=rendered.url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');context.drawImage(image,0,0);const values=context.getImageData(...box).data;let dark=0,blue=0,red=0;for(let i=0;i<values.length;i+=4){if(values[i]<200&&values[i+1]<200&&values[i+2]<200)dark++;if(values[i+2]>values[i]+20&&values[i+2]>values[i+1]+20)blue++;if(values[i]>values[i+1]+50&&values[i]>values[i+2]+50)red++;}return {dark,blue,red,total:values.length/4};},{path,box});}
  async function screenshots(tool){await page.evaluate(async()=>{const {Notification}=await import('/lib/ui_components/index.js');Notification.closeAll();});for(const width of [1440,390,320]){await page.setViewportSize({width,height:width===1440?1000:844});await page.evaluate(()=>scrollTo(0,0));const measure=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(measure.scroll<=width,tool+' overflow at '+width);await page.screenshot({path:`${directory}/${tool}-${width}.png`,fullPage:true,animations:'disabled'});}await page.setViewportSize({width:1440,height:1000});}
  async function test(tool,execute){if(selected.length&&!selected.includes(tool))return;const row={tool,mode:currentMode,pass:false};report.tools.push(row);try{await open(tool);row.components=await page.evaluate(async tool=>{const ui=await import('/js/bricks-ui.js'),lib=await import('/lib/ui_components/index.js'),config=await import('/js/advanced-config.js');const mounted=ui.getComponentDiagnostics().filter(record=>record.connected);if(mounted.some(record=>typeof lib[record.type]!=='function'||!(record.instance instanceof lib[record.type])))throw Error('Control is not a real Bricks4Agent constructor instance');const form=mounted.filter(record=>document.getElementById('toolOptions').contains(record.element)).map(record=>record.type);for(const item of config.additionalSchemas[tool]||[])if(!['Text','File'].includes(item.component)&&!form.includes(item.component))throw Error('Missing real '+item.component);return {form,actualInstances:mounted.length};},tool);row.details=await execute();row.afterComponents=await page.evaluate(async()=>{const ui=await import('/js/bricks-ui.js'),lib=await import('/lib/ui_components/index.js');const records=ui.getComponentDiagnostics().filter(record=>record.connected);if(records.some(record=>typeof lib[record.type]!=='function'||!(record.instance instanceof lib[record.type])))throw Error('Dynamic field is not a genuine Bricks4Agent instance');return records.map(record=>record.type);});await screenshots(tool+'-'+currentMode);row.pass=true;}catch(error){row.error=error.stack||String(error);await page.screenshot({path:`${directory}/${tool}-${currentMode}-FAIL.png`,fullPage:true}).catch(()=>{});}await page.evaluate(value=>window.__advancedProgress=value,report);}


  const compact=value=>value.replace(/\s+/g,'');
  async function validate(format,mode,file,before){
    const doc=await inspect(file.path),text=compact(doc.text.join(' '));
    equal(doc.count,2,format+' preserves both pages/sheets/slides');
    assert(text.includes('繁體中文')&&text.includes('日本語'),format+' output loses Chinese or Japanese text');
    if(format==='docx'){
      assert(text.includes('DOCXORIGINALTEST2026')&&text.includes('SECONDDOCUMENTPAGE')&&text.includes('ALPHA')&&text.includes('42')&&text.includes('BETA84'),'DOCX body/table/page-break content missing');
      equal(doc.sizes.map(size=>size.map(Math.round)),[[595,842],[595,842]],'DOCX original A4 size');
      assert(doc.images[0]>0,'DOCX local PNG is absent');
    }else if(format==='xlsx'){
      assert(text.includes('OFFLINEWORKBOOK2026')&&text.includes('SECONDWORKSHEET')&&text.includes('ALPHA')&&text.includes('42')&&text.includes('BETA')&&text.includes('84')&&text.includes('126')&&text.includes('GAMMA'),'XLSX cells or cached formula value missing');
      assert(doc.sizes[0][0]>doc.sizes[0][1]&&doc.sizes[1][0]<doc.sizes[1][1],'XLSX recorded worksheet orientations lost');
    }else{
      assert(compact(doc.text[0]).includes('SLIDEONE')&&compact(doc.text[1]).includes('SLIDETWO')&&text.includes('PPTXORIGINALTEST2026')&&text.includes('ALPHA42')&&text.includes('BETA84'),'PPTX slide order/content missing');
      equal(doc.sizes.map(size=>size.map(Math.round)),[[960,540],[960,540]],'PPTX original16:9 page geometry');
      assert(doc.images[0]>0,'PPTX local PNG missing');
      const color=await pixel(file.path,700,220);assert(color[0]<100&&color[1]>80&&color[2]>150,'PPTX positioned blue rectangle missing');doc.rectanglePixel=color;
    }
    if(mode==='full')assert(/LibreOffice|ZetaOffice/i.test(doc.producer),'Full mode is not an actual native LibreOffice-produced PDF: '+doc.producer);
    return {file,...doc,preview:await preview(file.path,before)};
  }
  async function cacheInfo(){return page.evaluate(async()=>{const name='pdf-toolbox-office-full-v1';if(!(await caches.keys()).includes(name))return {name,count:0,keys:[]};const cache=await caches.open(name),keys=(await cache.keys()).map(request=>request.url);return {name,count:keys.length,keys};});}
  const configuredToolCount=await page.evaluate(async()=>(await import('/js/tool-config.js')).toolDefinitions.length);
  assert(report.availableToolCount===configuredToolCount,'Office integration is missing configured tool cards');
  report.crossOriginIsolated=await page.evaluate(()=>crossOriginIsolated);
  for(const mode of modes){
    currentMode=mode;
    for(const format of formats){
      await test(format+'-pdf',async()=>{
        await upload('tests/fixtures/office-sample.'+format);
        const initial=await page.locator('[name=officeMode]').inputValue();equal(initial,'','Office mode silently defaulted');
        if(await page.locator('#runBtn').isEnabled()){const requestCount=report.requests.length;await page.locator('#runBtn').click();await page.waitForFunction(()=>document.getElementById('status').classList.contains('error')&&!document.getElementById('runBtn').disabled);assert(await page.locator('[data-save]').count()===0,'Blank Office mode created output');assert(!report.requests.slice(requestCount).some(url=>runtimeNames.has(new URL(url).pathname.split('/').pop())),'Blank Office mode loaded a runtime');await open(format+'-pdf');await upload('tests/fixtures/office-sample.'+format);}
        if(mode==='light')assert(await page.evaluate(()=>typeof PDFOfficeFull==='undefined'),'Full engine loaded before a full-mode confirmation');
        await field('officeMode',mode);await run();const before=await previewReady(),file=await download(0,format+'-'+mode+'.pdf');
        const details=await validate(format,mode,file,before);
        if(format==='docx'&&mode==='light'){
          details.languageState=[];
          for(const language of ['en','ja','zh-TW']){await page.locator('#language-select').click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${language}"]`).click();await page.waitForFunction(expected=>document.documentElement.lang===expected,language==='zh-TW'?'zh-Hant':language);equal(await page.locator('[name=officeMode]').inputValue(),'light','Language switch changed Office mode');equal(await page.locator('#fileList .file-row').count(),1,'Language switch discarded Office input');const after=await previewReady();equal(after.previewResults.map(result=>result.sha256),before.previewResults.map(result=>result.sha256),'Language switch regenerated Office result');const warning=await page.locator('#resultWarnings').innerText();assert(warning.trim().length>0&&!/\b(?:office|officeLite|officeLight)\.[a-z]/.test(warning),'Missing translated Office limitations');details.languageState.push({language,warning,sha256:after.previewResults[0].sha256});}
          assert(new Set(details.languageState.map(state=>state.warning)).size===3,'Office warnings did not change with all3languages');
          await page.setViewportSize({width:390,height:844});await page.locator('#select-officeMode').click();const menu=await page.locator('.dropdown__menu:visible').boundingBox();assert(menu&&menu.x>=0&&menu.x+menu.width<=391,'Mobile mode menu extends outsideviewport');await page.locator('.dropdown__menu:visible .dropdown__option[data-value=light]').click();const mobile=await previewReady();equal(mobile.previewResults.map(result=>result.sha256),before.previewResults.map(result=>result.sha256),'Reselectingmobilemode invalidatedunchangedcandidate');details.mobileModeSelection=true;await page.setViewportSize({width:1440,height:1000});
        }
        if(mode==='light')assert(!report.requests.some(url=>new URL(url).hostname!=='127.0.0.1'||(url.includes('/vendor/office-full/')&&runtimeNames.has(new URL(url).pathname.split('/').pop()))),'Light mode requested native full-runtime assets');
        else {assert(report.crossOriginIsolated,'Native full engine is not cross-origin isolated');details.runtimeCache=await cacheInfo();assert(details.runtimeCache.count===4,'Full runtime cache is incomplete');}
        return details;
      });
    }
    if(mode==='light')report.checks.push({name:'full-runtime-not-loaded-during-light-mode',pass:!report.requests.some(url=>new URL(url).hostname!=='127.0.0.1'||(url.includes('/vendor/office-full/')&&runtimeNames.has(new URL(url).pathname.split('/').pop())))});
  }
  currentMode='';
  if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();
  for(const language of ['en','ja','zh-TW']){try{await page.locator('#language-select').click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${language}"]`).click();await page.waitForFunction(lang=>document.documentElement.lang===lang,language==='zh-TW'?'zh-Hant':language);const titles=await page.locator('[data-tool] h3').allTextContents();assert(titles.length===report.availableToolCount,'Missing localized Office tool cards');await open('docx-pdf');const text=await page.locator('body').innerText();assert(!/\b(?:office|advanced|fields|common|work)\.[a-z][\w.-]*/.test(text),'Office has untranslated message keys');await page.locator('#select-officeMode').click();const choices=await page.locator('.dropdown__menu:visible .dropdown__option[data-value=light],.dropdown__menu:visible .dropdown__option[data-value=full]').allTextContents();assert(choices.length===2&&choices.every(value=>value.trim()&&!value.includes('office.')),'Office mode choices not localized');await page.locator('#select-officeMode').click();await page.locator('#backBtn').click();report.checks.push({name:'all'+report.availableToolCount+'-language-'+language,pass:true,choices});}catch(error){report.checks.push({name:'all'+report.availableToolCount+'-language-'+language,pass:false,error:String(error)});}}
  if(!skipOffline){
    for(const mode of modes){
      currentMode=mode;const check={name:'offline-after-prime-'+mode,pass:false};report.checks.push(check);
      try{
        await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
        if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();
        const beforeNetwork=report.network.length;offlineStage=true;await page.context().setOffline(true);await page.reload();await page.locator('[data-tool="docx-pdf"]').waitFor();
        await page.evaluate(()=>{window.__advancedReadArtifact=async path=>{for(let attempt=0;attempt<30;attempt++){const response=await (window.__testAsset || fetch)('/'+path+'?artifact='+attempt);if(response.ok)return new Uint8Array(await response.arrayBuffer());await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Saved artifact unavailable');};});
        await open('docx-pdf');await upload('tests/fixtures/office-sample.docx');await field('officeMode',mode);await run();const before=await previewReady(),file=await download(0,'offline-docx-'+mode+'.pdf');
        const during=report.network.slice(beforeNetwork);assert(during.every(request=>new URL(request.url).hostname==='127.0.0.1'),'Offline conversion attempted an external download');
        check.convertedAndDownloadedWhileOffline=true;check.requests=during;await page.context().setOffline(false);offlineStage=false;check.details=await validate('docx',mode,file,before);check.pass=true;
      }catch(error){check.error=error.stack||String(error);await page.context().setOffline(false);offlineStage=false;}
    }
  }
  currentMode='';
  report.nativeAssetRequests=report.network.filter(request=>new URL(request.url).hostname!=='127.0.0.1');
  report.finished=new Date().toISOString();report.pass=report.tools.length===modes.length*formats.length&&report.tools.every(tool=>tool.pass)&&report.checks.every(check=>check.pass)&&report.errors.length===0&&report.cspViolations.length===0&&report.unexpectedNetwork.length===0;
  const event=page.waitForEvent('download');await page.evaluate(value=>{const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='office-ui-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},report);const item=await event;await item.saveAs(`${directory}/report.json`);await item.saveAs('output/playwright/office/report.json');
  return {pass:report.pass,cases:report.tools.map(({tool,mode,pass,error})=>({tool,mode,pass,error})),checks:report.checks.map(({name,pass,error})=>({name,pass,error})),errors:report.errors,cspViolations:report.cspViolations,unexpectedNetwork:report.unexpectedNetwork,nativeAssetRequests:report.nativeAssetRequests,report:`${directory}/report.json`};
}
