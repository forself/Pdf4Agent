/** Offline privacy regression with the shipped fixtures and a fresh browser profile.
 * node tests/privacy-processing.mjs [--root <extracted ZIP folder>] [--channel chrome|msedge] [--handwriting]
 * If present, dist/Pdf4Agent-handwriting.zip and the scan from tests/handwriting-corpus.md
 * are used automatically. --handwriting requires both. No outbound requests are allowed.
 */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import JSZip from 'jszip';

const repo=fileURLToPath(new URL('../',import.meta.url));
const option=key=>process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:undefined;
const root=path.resolve(option('--root')??repo);
const channel=option('--channel')??'chrome';
const pack=path.join(repo,'dist/Pdf4Agent-handwriting.zip');
const handwriting=path.join(repo,'output/handwriting-corpus/pangchisang-sector.pdf');
const withPP=existsSync(pack)&&existsSync(handwriting);
if(process.argv.includes('--handwriting'))assert.ok(withPP,'Prepare the handwriting pack and scan first');
const entry=pathToFileURL(path.join(root,'index.html')).href;
const fixture=name=>path.join(root,'tests/fixtures',name+'.pdf');
const dictionary={kind:'pdf4agent-personal-dictionary',version:1,
  entries:[{from:'社',to:'師',left:'設',right:'',count:1}]};
const ppPlan={version:1,steps:[{type:'ocr',ocrMode:'handwriting',smartCorrection:true},{type:'rename',pattern:'{firstLine}'}]};
const compact=text=>text.replace(/\s+/gu,'');
async function pdfText(bytes) {
  const document=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise;
  try{
    assert.equal(document.numPages,1);
    const text=await (await document.getPage(1)).getTextContent();
    return compact(text.items.map(item=>item.str).join(''));
  }finally{await document.destroy();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
  const ctx=await browser.newContext({serviceWorkers:'block',locale:'zh-TW',viewport:{width:1280,height:860}});
  await ctx.setOffline(true);
  const errors=[],requests=[];
  ctx.on('page',tab=>{
    tab.on('pageerror',error=>errors.push(error.message));
    tab.on('websocket',()=>requests.push('WebSocket'));
  });
  await ctx.route(/^https?:/i,route=>{
    requests.push(route.request().method());
    return route.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(15000);
  const f=id=>p.locator('[data-flow="'+id+'"]');
  async function save(button,ext) {
    const [download]=await Promise.all([p.waitForEvent('download'),button.click()]);
    assert.ok(download.suggestedFilename().toLowerCase().endsWith(ext));
    return readFile(await download.path());
  }
  async function checkDictionary(seed) {
    await p.goto(entry);
    await f('terms').click();
    await p.locator('#personalDictionary[open]').waitFor();
    if(seed){
      await p.locator('.checkbox:has(#personalEnabled)').click();
      await p.locator('#personalFrom').fill('社');
      await p.locator('#personalTo').fill('師');
      await p.locator('#personalLeft').fill('設');
      await p.locator('#personalRemember').click();
      await p.locator('[data-personal-remove]').waitFor();
    }
    assert.ok(await p.locator('#personalEnabled').isChecked());
    assert.equal(await p.locator('.personal-warning:visible').count(),0,'Expected persistent storage');
    assert.deepEqual(JSON.parse(await save(p.locator('#personalExport'),'.json')),dictionary);
    await p.locator('#personalDictionaryClose').click();
  }
  async function clean(stage){
    const state=await p.evaluate(()=>({
      offline:!navigator.onLine,sensitive:window.Pdf4AgentPrivacy.sensitive,
      gate:document.documentElement.dataset.privacyGate,
      bar:document.getElementById('privacyBar')?.dataset.level,
      dialog:!!document.querySelector('#privacyDialog[open]'),
      monitor:window.Pdf4AgentMonitor.snapshot(),
      dbAccesses:window.personalAccesses
    }));
    assert.deepEqual(state,{offline:true,sensitive:true,gate:'open',bar:'sensitive',dialog:false,
      monitor:{supported:true,scripts:0,connections:0,events:[]},dbAccesses:[]},stage);
    assert.equal(await p.locator('[data-flow="terms"],[data-flow="profile"],#personalOpen,#personalRerun,#personalTeach,#personalDictionary,a.field-download,a.flow-link,a[href^="http"]:visible').count(),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
  }
  async function batch(source){
    await p.locator('#flowFiles').setInputFiles(source);
    await f('run').click();
    await p.waitForFunction(()=>document.querySelector('[data-flow="download"],#flowStatus.flow-error,#privacyDialog[open]'),null,{timeout:180000});
    await clean('batch');
    assert.ok(await f('download').isVisible(),await p.locator('#flowStatus').innerText());
    return JSZip.loadAsync(await save(f('download'),'.zip'),{checkCRC32:true});
  }
  async function recognize(source){
    await p.locator('#fileInput').setInputFiles(source);
    await p.locator('#ocrStartBtn').click();
    await p.waitForFunction(()=>document.querySelector('[data-save="0"]:enabled,#status.error,#privacyDialog[open]'),null,{timeout:180000});
    await clean('OCR');
    assert.equal(await p.locator('#status.error').count(),0,await p.locator('#status').innerText());
    await p.locator('#resultPreviewText').waitFor();
    const visible=compact(await p.locator('#resultPreviewText').textContent());
    assert.ok(visible);
    const bytes=await save(p.locator('[data-save="0"]'),'.pdf');
    assert.equal(await pdfText(bytes),visible);
    const diagnostics=await p.evaluate(()=>window.pdfToolboxDiagnostics());
    assert.deepEqual(diagnostics.previewResults,[]);
    assert.equal(diagnostics.rendered,null);
    await p.locator('#clearBtn').click();
    return visible;
  }

  // Seed through the real opt-in controls. Observe the new document before startup,
  // allowing calls to proceed so a broken implementation cannot pass via fallback.
  await checkDictionary(true);
  await p.addInitScript(()=>{
    if(new URLSearchParams(location.search).get('sensitive')!=='1')return;
    window.personalAccesses=[];
    for(const method of ['open','deleteDatabase']){
      const original=IDBFactory.prototype[method];
      IDBFactory.prototype[method]=function(...args){
        if(args[0]==='Pdf4Agent.personal')window.personalAccesses.push(method);
        return Reflect.apply(original,this,args);
      };
    }
  });
  await p.goto(entry+'?sensitive=1');
  await f('new').waitFor();
  await p.waitForFunction(()=>document.documentElement.dataset.privacyGate==='open'||document.querySelector('#privacyDialog[open]'));
  await clean('startup');
  assert.ok(await p.locator('#privacyBar').isVisible());

  await f('new').click();
  await p.locator('#flowDialog[open]').waitFor();
  const upload=data=>p.locator('#planInput').setInputFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  const before=await save(f('save'),'.json');
  await upload({version:1,kind:'pdf4agent-profile',plan:ppPlan,dictionary});
  await p.locator('#flowStatus.flow-error').waitFor();
  assert.deepEqual(await save(f('save'),'.json'),before,'A refused profile must not change the workflow');
  await clean('profile refused');
  await p.locator('#planInput').setInputFiles(path.join(root,'api/examples/workflow.json'));
  await p.locator('[data-step="extract"]').waitFor();
  const example=await batch(fixture('workflow'));
  assert.deepEqual(JSON.parse(await example.file('data.json').async('string')),[{ID:'A704'},{ID:'R108'}]);
  for(const [file,id] of [['Invoices/A704-1.pdf','A704'],['Other/R108-2.pdf','R108']]){
    assert.ok((await pdfText(await example.file(file).async('uint8array'))).includes(id));
  }
  console.log('PASS '+channel+' sensitive workflow, blocked profile, ZIP and PDF readback');

  await f('reset').click();
  await upload(ppPlan);
  await p.locator('#flowPack').waitFor();
  await clean('PP plan');
  if(withPP){
    await p.locator('#flowPack').setInputFiles(pack);
    const result=await batch(handwriting);
    assert.ok(result.file('設計.pdf')&&!result.file('設師.pdf'));
    assert.equal(await pdfText(await result.file('設計.pdf').async('uint8array')),'設計');
  }
  await f('close').click();
  await p.locator('[data-tool="ocr"][data-bricks-mounted]').click();
  await p.locator('#workspace').waitFor();
  const choose=async(id,value)=>{
    await p.locator('#select-'+id).click();
    await p.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
  };
  await choose('language','eng');
  const print=fixture('advanced-scan');
  assert.equal(await pdfText(await readFile(print)),'');
  assert.match(await recognize(print),/OFFLINEOCRTEST.*2026.*HELLOWORLD/i);
  console.log('PASS print OCR, preview and downloaded searchable PDF');

  await choose('ocrMode','handwriting');
  await choose('handwritingModel','glm');
  assert.ok(await p.locator('#glmPack').isVisible());
  await clean('GLM file picker');
  await choose('handwritingModel','pp');
  assert.ok(await p.locator('#handwritingPack').isVisible());
  if(withPP){
    await p.locator('#handwritingPack').setInputFiles(pack);
    assert.equal(await recognize(handwriting),'設計','Personal correction would have changed the result to 設師');
    console.log('PASS PP model, built-in correction only in individual OCR and workflows');
  }else console.log('SKIP PP recognition (optional handwriting pack or corpus missing)');
  await clean('after processing');
  await checkDictionary(false);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('PASS no personal DB access, dictionary retained, no privacy warnings, network or page errors');
}finally{await browser.close();}
