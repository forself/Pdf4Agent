import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

// Exercise the hosted library for the first time only AFTER disconnecting.
import {PDFDocument} from 'pdf-lib';

// Only the explicitly opened library should instantiate the embedded panel.
// Loading the catalogue must never allocate a model or start a download.
async function checkModelCatalog(tab) {
  await tab.locator('body[data-ready=true]').waitFor({timeout:20000});
  const {kinds,active,inputs}=await tab.evaluate(()=>{
    const center=globalThis.Model4Agent;
    const kinds=[...new Set(center.catalog.map(item=>item.kind))].sort();
    return {kinds,active:kinds.filter(kind=>center.active(kind)),
      inputs:document.querySelectorAll('#modelPanel input[type=file]').length};
  });
  assert.deepEqual(kinds,['embedding','llm','reranker']);
  assert.deepEqual(active,[]);
  assert.equal(inputs,0,'Model controls must be deferred until the first question');
  const touch=await tab.evaluate(()=>navigator.maxTouchPoints>0);
  const connectorFrame='iframe[src*="bridge.html"]';
  assert.equal(await tab.locator(connectorFrame).count(),0,'connecting a model must require an explicit action');
  const click=target=>touch?target.tap():target.click();
  const options=await tab.evaluate(()=>Model4Agent.catalog.map(({id,url})=>({id,url})));
  await click(tab.locator('#ask'));
  await tab.locator('#modelPanel input[type=file]').first().waitFor({state:'attached'});
  const selector=tab.locator('#m4a-select[data-bricks-mounted="Dropdown"] [role=combobox]');
  for (const {id,url} of options){
    await selector.scrollIntoViewIfNeeded();
    await click(selector);
    await click(tab.locator('.dropdown__menu:visible [data-value="'+id+'"]'));
    assert.equal(await tab.locator('#m4a-download').getAttribute('href'),url);
    assert.equal(await tab.evaluate(()=>Model4Agent.catalog.some(m=>!!Model4Agent.active(m.kind))),false);
  }
  // The generic dropdown's empty option must not disconnect selection and download.
  const last=await selector.innerText();
  await click(selector);
  await click(tab.locator('.dropdown__menu:visible [data-value=""]'));
  assert.equal(await selector.innerText(),last);
  assert.equal(await tab.locator('#m4a-download').getAttribute('href'),options.at(-1).url);
  assert.equal(await tab.locator(connectorFrame).count(),0,'choosing an offline ZIP must not connect to a provider');
  await click(tab.locator('#qaClose'));
}
export async function checkOfflineLibrary(page,context,base){
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  const [tab]=await Promise.all([
    context.waitForEvent('page',{timeout:20000}),
    page.locator('#knowledgeOpen').click()
  ]);
  await tab.locator('body[data-ready=true]').waitFor({timeout:20000});
  assert.equal(tab.url(),new URL('knowledge/index.html',base).href);
  await checkModelCatalog(tab);
  assert.equal(await tab.evaluate(()=>navigator.onLine),false);
  const pdf=await PDFDocument.create();
  for(const title of ['First','RIVER'])pdf.addPage([240,160]).drawText(title,{x:21,y:96});
  await tab.locator('#files').setInputFiles({name:'two.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  await tab.locator('[data-result]').waitFor();
  await tab.locator('#query').fill('RIVER');
  await tab.locator('#search').click();
  await tab.waitForFunction(()=>document.querySelector('#results').textContent.includes('RIVER'));
  await tab.locator('[data-result]').click();
  await tab.locator('#paper').waitFor();
  assert.match(await tab.locator('#number').innerText(),/2/);
  assert.equal(await tab.locator('#excerpt mark').first().innerText(),'RIVER');
  await tab.close();
  console.log('PASS offline first library visit, PDF import, page 2 search and rendering');
}

if (path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)) {
const repo = fileURLToPath(new URL('../', import.meta.url));
const rootFlag = process.argv.indexOf('--root');
const root = rootFlag === -1 ? repo : path.resolve(process.argv[rootFlag + 1]);
const urlFlag = process.argv.indexOf('--url');
const deployed = urlFlag === -1 ? undefined : new URL(process.argv[urlFlag + 1]);
const touch=process.argv.includes('--mobile');
const channel=process.argv.includes('--edge')?'msedge':'chrome';
const fixtureLines = [['FIRST PAGE', 'ALPHA RIVER'], [], ['THIRD PAGE', 'BLUE OCEAN']];
const compact = text => text.replace(/\s+/gu, '');
function python(code, input) {
  const result = spawnSync(process.env.PYTHON || 'python', ['-c', code], {input, maxBuffer:16*1024*1024, windowsHide:true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr.toString());
  return result.stdout;
}
// Rasterize all three pages before embedding them, including an entirely white middle page.
const source = python(`
import fitz, json, sys
scan = fitz.open()
for lines in json.load(sys.stdin):
    with fitz.open() as original:
        page = original.new_page(width=480, height=220)
        for y, line in enumerate(lines):
            page.insert_text((30, 75 + 60*y), line, fontsize=35, fontname='hebo')
        image = page.get_pixmap(matrix=fitz.Matrix(2,2), alpha=False)
        target = scan.new_page(width=480, height=220)
        target.insert_image(target.rect, pixmap=image)
sys.stdout.buffer.write(scan.tobytes(deflate=True))
`, Buffer.from(JSON.stringify(fixtureLines)));
const url=deployed?.href || pathToFileURL(path.join(root,'index.html')).href;
const label=process.argv.includes('--label')?process.argv[process.argv.indexOf('--label')+1]:'';
assert.match(label,/^[a-zA-Z0-9_-]*$/);
const out='output/knowledge-'+(deployed?deployed.hostname:'file')+'-'+channel+(touch?'-mobile':'')+(label?'-'+label:'');
const browser=await chromium.launch({channel,headless:true});
const context=await browser.newContext({offline:!deployed,serviceWorkers:'block',viewport:touch?{width:390,height:844}:{width:1366,height:900},hasTouch:touch,isMobile:touch,locale:'zh-TW'});
const page=await context.newPage();
context.setDefaultTimeout(25000);
const errors=[],requests=[],blocked=[],cases=[];
function passed(test){cases.push(test);console.log('PASS',test)}
context.on('page',listen);
function listen(p){p.on('pageerror',error=>errors.push(error.message))}
listen(page);
await context.route(/^https?:/i,route=>{
  const r=route.request();
  if(deployed && r.url().startsWith(deployed.href) && r.method()==='GET')return route.continue();
  if(deployed && r.resourceType()==='script')blocked.push('non-site script');
  else requests.push(r.resourceType());
  return route.abort();
});
const click=(selector,p=page)=>touch?p.locator(selector).tap():p.locator(selector).click();
const fill=(selector,value,p=page)=>p.locator(selector).fill(value);
async function library(id){
  const [tab]=await Promise.all([context.waitForEvent('page'),click('#'+id)]);
  await tab.locator('#mode').waitFor();
  assert.equal(await tab.evaluate(()=>window.opener===null),true);
  assert.equal(new URL(tab.url()).pathname,new URL('knowledge/index.html',url).pathname);
  return tab;
}
const noOverflow=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
await mkdir(out,{recursive:true});
try{
  await page.goto(url);
  await page.locator('#knowledgeOpen').waitFor();
  await noOverflow(page);
  assert.equal(await page.evaluate(()=>!!globalThis.Knowledge4Agent),false,'initial load must not initialize the library');
  assert.equal(await page.evaluate(()=>!!globalThis.Model4Agent),false);
  const empty=await library('knowledgeOpen');
  await checkModelCatalog(empty);
  passed('embedded model panel and all three roles without eager model activation');
  assert.equal(await empty.locator('[data-result]').count(),0);
  await empty.close();
  passed('lazy library entry without an opener');
  await click('[data-tool="ocr"][data-bricks-mounted]');
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles({name:'three-scanned-pages.pdf',mimeType:'application/pdf',buffer:source});
  await click('#select-language');
  await click('.dropdown__menu:visible [data-value="eng"]');
  await click('#showPreviewBtn');
  await page.locator('[data-save="0"]').waitFor({timeout:180000});
  await click('#knowledgeSave');
  await click('#knowledgeCancel');
  assert.equal(await page.evaluate(()=>!!globalThis.Knowledge4Agent),false,'cancel should not initialize the library');
  await click('#knowledgeSave');
  await click('#knowledgeConfirm');
  await page.locator('#knowledgeView').waitFor();
  await noOverflow(page);
  passed('real three-page raster OCR, cancel then explicit save');
  const reader=await library('knowledgeView');
  await reader.locator('[data-result]').waitFor();
  const results=await reader.evaluate(async()=>{
    const db=await Knowledge4Agent.open({persistent:true});
    try {
      const items=await db.list(),doc=await db.get(items[0].id);
      return {size:items.length,pages:doc.pages,header:String.fromCharCode(...doc.bytes.slice(0,4))};
    }finally{db.close()}
  });
  assert.equal(results.size,1);assert.equal(results.header,'%PDF');
  assert.deepEqual(results.pages.map(compact),fixtureLines.map(lines=>compact(lines.join(''))));
  await fill('#query','OCEAN',reader);
  await click('#search',reader);
  await reader.waitForFunction(()=>document.querySelector('#results').textContent.includes('OCEAN'));
  await click('[data-result]',reader);
  await reader.locator('#paper').waitFor();
  assert.match(await reader.locator('#number').innerText(),/3/);
  assert.match(await reader.locator('#excerpt mark').first().innerText(),/OCEAN/i);
  await noOverflow(reader);
  await reader.screenshot({path:out+'/reader.png'});
  await click('#readerClose',reader);
  passed('PDF, text, blank page and page 3 highlight survive transfer');
  await click('#dictionary',reader);
  await fill('#from','辦工',reader);await fill('#to','辦公',reader);
  await click('#learn',reader);
  await reader.waitForFunction(()=>document.querySelector('#words').textContent.includes('辦工'));
  await reader.close();
  await page.reload();
  await click('[data-tool="ocr"][data-bricks-mounted]');
  await page.locator('#workspace').waitFor();
  await click('#select-ocrMode');
  await click('.dropdown__menu:visible [data-value="handwriting"]');
  await click('#personalOpen');
  if(!await page.locator('#personalEnabled').isChecked())await click('.checkbox:has(#personalEnabled)');
  await click('#personalKnowledgeImport');
  await click('#knowledgeCancel');
  assert.equal(await page.locator('[data-personal-remove]').count(),0);
  await click('#personalKnowledgeImport');
  await click('#knowledgeConfirm');
  await page.locator('[data-personal-remove]').waitFor();
  await fill('#personalFrom','工司');await fill('#personalTo','公司');
  await click('#personalRemember');
  await page.locator('[data-knowledge-learn]').nth(1).waitFor();
  await page.locator('[data-knowledge-learn][aria-label*="工司"]').click();
  await click('#knowledgeConfirm');
  await page.waitForFunction(async()=>{
    const db=await Knowledge4Agent.open({persistent:true});
    try{return await db.correct('工司辦工')==='公司辦公'}finally{db.close()}
  });
  await noOverflow(page);
  await page.screenshot({path:out+'/dictionary.png'});
  passed('confirmed dictionary exchange in both directions');
  if(!deployed){
    await page.goto(url+'?sensitive=1');
    await page.locator('#privacyBar[data-level=sensitive]').waitFor();
    assert.equal(await page.locator('#knowledgeOpen').isVisible(),false);
    const opened=context.pages().length;
    await page.evaluate(()=>{
      for(const id of ['knowledgeOpen','knowledgeView'])document.getElementById(id).click();
    });
    assert.equal(context.pages().length,opened);
    assert.equal(await page.locator('iframe[src*="bridge.html"]').count(),0);
    assert.equal(context.pages().length,1);
    assert.equal(await page.evaluate(()=>!!globalThis.Knowledge4Agent),false);
    assert.equal(await page.evaluate(()=>!!globalThis.Model4Agent),false);
    passed('sensitive session blocks launch and storage initialization');
  }
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
  await writeFile(out+'/report.json',JSON.stringify({pass:true,channel,browser:browser.version(),touch,local:!deployed,cases,errors,requests,blocked},null,2));
} catch(error){
  for (const [i,p] of context.pages().entries()){
    console.error(await p.evaluate(()=>document.body.innerText.slice(-282)).catch(()=>'-'));
    await p.screenshot({path:out+'/error'+i+'.png'}).catch(()=>{});
  }
  console.error({errors,requests,blocked});
  throw error;
}finally{await browser.close()}

}
