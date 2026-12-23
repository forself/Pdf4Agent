async (page) => {
  page.setDefaultTimeout(20000);
  const checks=[],errors=[];
  const output='output/playwright/i18n-state';
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  page.on('pageerror',error=>errors.push(error.message));
  async function language(value){
    if(await page.evaluate(async value=>(await import('/js/bricks-ui.js')).getLanguage()===value,value))return;
    await page.locator('#language-select').click();
    await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${value}"]`).click();
    await page.waitForFunction(async value=>(await import('/js/bricks-ui.js')).getLanguage()===value,value);
  }
  async function select(name,value){await page.locator('#select-'+name).click();await page.locator(`.dropdown__menu:visible .dropdown__option[data-value="${value}"]`).click();}
  async function open(tool){
    if(await page.locator('#workspace').isVisible())await page.locator('#backBtn').click();
    await page.locator(`[data-tool="${tool}"]`).click();
    await page.locator('#workspace').waitFor();
    await page.waitForFunction(async expected=>(await pdfToolboxDiagnostics()).tool===expected,tool);
  }
  async function upload(){await page.locator('#fileInput').setInputFiles('tests/fixtures/sample-three-pages.pdf');await page.waitForFunction(()=>document.querySelector('#fileList .file-name')&&!document.querySelector('#fileInput').disabled);}
  async function ready(){const result=await page.waitForFunction(async()=>{const d=await window.pdfToolboxDiagnostics();return d.previewReady&&d.rendered&&document.querySelector('#resultPreviewImg').src===d.rendered.url?d:false;},{},{timeout:45000});const value=await result.jsonValue();await result.dispose();return value;}
  async function snapshot(){for(let attempt=0;attempt<100;attempt++){await ready();const captured=await page.evaluate(async()=>{
    const ui=await import('/js/bricks-ui.js');
    const options=ui.readToolOptions(document.getElementById('toolOptions'));
    const file=options.watermarkImage||options.imageFile;
    const diagnostic=await window.pdfToolboxDiagnostics();if(!diagnostic.previewReady||!diagnostic.previewResults.length||!diagnostic.rendered)return null;
    return {diagnostic,files:Array.from(document.querySelectorAll('#fileList .file-name'),node=>node.textContent),pageOrder:Array.from(document.querySelectorAll('#pageGrid [data-page]'),node=>node.dataset.page),options:Object.fromEntries(Object.entries(options).filter(([key])=>!['watermarkImage','imageFile'].includes(key))),image:file?{name:file.name,size:file.size,type:file.type,sameReference:window.__i18nImageReference===file}:null};
  });if(captured)return captured;await page.waitForTimeout(100);}throw Error('Could not capture an atomic ready preview');}
  async function assertSwitches(baseline,name){
    for(const lang of ['en','ja','zh-TW']){
      await language(lang);await ready();const current=await snapshot();
      assert(JSON.stringify(current.files)===JSON.stringify(baseline.files),name+': source files changed for '+lang);
      assert(JSON.stringify(current.pageOrder)===JSON.stringify(baseline.pageOrder),name+': page order changed for '+lang);
      assert(JSON.stringify(current.options)===JSON.stringify(baseline.options),name+': options changed for '+lang);
      assert(JSON.stringify(current.diagnostic.previewResults)===JSON.stringify(baseline.diagnostic.previewResults),name+': candidate bytes/name changed for '+lang+'; revisions '+baseline.diagnostic.revision+'/'+current.diagnostic.revision+'; before='+JSON.stringify(baseline.diagnostic.previewResults)+'; after='+JSON.stringify(current.diagnostic.previewResults));
      if(baseline.image)assert(current.image?.sameReference&&current.image.name===baseline.image.name&&current.image.size===baseline.image.size,name+': image File reference changed for '+lang);
      checks.push({name:name+'-'+lang,pass:true,hashes:current.diagnostic.previewResults.map(result=>result.sha256)});
    }
  }
  async function confirmAndCheck(baseline,name){
    await page.locator('#runBtn').click();await page.locator('#resultPanel').waitFor({state:'visible'});
    const pending=page.waitForEvent('download');await page.locator('[data-save="0"]').click();const downloaded=await pending;
    const path=output+'/'+name+'.pdf';await downloaded.saveAs(path);
    const hash=await page.evaluate(async path=>{for(let attempt=0;attempt<25;attempt++){const response=await fetch('/'+path+'?read='+attempt);if(response.ok){const bytes=await response.arrayBuffer();if(bytes.byteLength>100)return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(value=>value.toString(16).padStart(2,'0')).join('');}await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Unable to read downloaded PDF');},path);
    assert(hash===baseline.diagnostic.previewResults[0].sha256,name+': confirmed download differs from preview');
    checks.push({name:name+'-first-confirm-download',pass:true,hash,path});
  }

  await language('zh-TW');await open('watermark');await upload();
  await page.locator('#text').fill('#Stable 版本');await page.locator('#outputName').fill('I18N.Stable');
  await ready();const text=await snapshot();assert(text.options.text==='#Stable 版本','Initial custom document text lost');
  await assertSwitches(text,'text-watermark');await confirmAndCheck(text,'text-watermark');

  await select('watermarkType','image');await page.locator('#watermarkImage').setInputFiles('tests/fixtures/sample.png');
  await page.evaluate(async()=>{const ui=await import('/js/bricks-ui.js');window.__i18nImageReference=ui.readToolOptions(document.getElementById('toolOptions')).watermarkImage;});
  await ready();const image=await snapshot();assert(image.image?.sameReference,'Initial image File reference missing');
  await assertSwitches(image,'image-watermark');await confirmAndCheck(image,'image-watermark');

  await open('page-numbers');await upload();await ready();
  await page.locator('#start').fill('7');
  // Keep focus in NumberInput: this proves live input, rather than blur-only commit.
  await ready();let numeric=await snapshot();assert(numeric.options.start===7,'Visible numeric draft did not enter live preview options');
  await page.locator('#format').fill('P{page}/{total}');await ready();numeric=await snapshot();
  await confirmAndCheck(numeric,'numeric-live');
  const numbers=await page.evaluate(async()=>{const response=await fetch('/output/playwright/i18n-state/numeric-live.pdf');const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';const document=await pdfjs.getDocument({data:new Uint8Array(await response.arrayBuffer()),isEvalSupported:false}).promise;try{const text=[];for(let page=1;page<=document.numPages;page++)text.push((await(await document.getPage(page)).getTextContent()).items.map(item=>item.str).join(' '));return text;}finally{await document.destroy();}});
  assert(numbers.every((text,index)=>text.includes('P'+(7+index)+'/3')),'Exported page numbers did not match the visible live value');checks.push({name:'numeric-live-value-export',pass:true,numbers});
  for(const invalid of ['-','','1000000','1.5']){
    await page.locator('#start').fill(invalid);await page.locator('#workTitle').click();
    await page.waitForFunction(expected=>document.getElementById('start').value===expected&&document.getElementById('runBtn').disabled&&!document.getElementById('resultPreviewImg').getAttribute('src'),invalid);
    assert(await page.locator('#start').inputValue()===invalid,'Invalid numeric draft was silently replaced');
    assert(!await page.locator('#resultPanel').isVisible(),'Invalid numeric input retained a saveable stale result');
    checks.push({name:'numeric-invalid-draft-'+JSON.stringify(invalid),pass:true});
  }
  assert(errors.length===0,'Browser errors: '+errors.join('; '));
  await page.evaluate(()=>{delete window.__i18nImageReference;});
  const report={pass:true,checks,errors};
  const pending=page.waitForEvent('download');
  await page.evaluate(report=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='i18n-state-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},report);
  const saved=await pending;await saved.saveAs(output+'/report.json');await saved.saveAs('tests/i18n-state-verification-report.json');
  return report;
}
