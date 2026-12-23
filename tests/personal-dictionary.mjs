/** Real PP scan as in tests/handwriting-corpus.md, existing model pack in dist/.
 * Exercise explicit teaching with an artificial replacement, not an accuracy sample.
 * Run after node scripts/build-portable.mjs. --record writes a sanitized report.
 */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {validateDictionary,dictionaryKind} from '../js/personal-state.js';

const repo=fileURLToPath(new URL('../',import.meta.url));
process.chdir(repo);
const out='output/playwright/personal';
await mkdir(out,{recursive:true});
const pack='dist/Pdf4Agent-handwriting.zip',scan='output/handwriting-corpus/pangchisang-sector.pdf';
const expected={kind:dictionaryKind,version:1,entries:[{from:'社',to:'師',left:'設',right:'',count:1}]};
for(const invalid of [
  {...expected,version:2}, {...expected, entries:Array(2001).fill(expected.entries[0])},
  {...expected,entries:expected.entries.concat(expected.entries)},
  {...expected, bad:true},
  ...[{to:'xx'},{to:'<'},{count:-1},{left:'ABC'},{count:null},{file:'sample.pdf'}]
    .map(change=>({...expected,entries:[{...expected.entries[0],...change}]}))
]) assert.throws(()=>validateDictionary(invalid));
const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const report={version:JSON.parse(await readFile('package.json','utf8')).version,browser:browser.version(),
  entry:'file:',offline:true,webRequests:[],pageErrors:[],pass:false};
async function open(width,blockStorage=false) {
  const context=await browser.newContext({locale:'zh-TW',offline:true,serviceWorkers:'block',
    viewport:{width,height:860},hasTouch:width<500,isMobile:width<500});
  if(blockStorage) await context.addInitScript(()=>Object.defineProperty(window,'indexedDB',{
    get(){throw new DOMException('Storage unavailable','SecurityError');}
  }));
  await context.route(/^https?:/,route=>{report.webRequests.push(route.request().url());return route.abort();});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>{console.error(e.message);report.pageErrors.push(e.message);});
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  return page;
}
async function loadPP(page) {
  await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles(scan);
  await page.locator('#select-ocrMode').click();
  await page.locator('.dropdown__menu:visible [data-value="handwriting"]').click();
  await page.locator('#handwritingPack').setInputFiles(pack);
}
async function exportJSON(page) {
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#personalExport').click()]);
  return JSON.parse(await readFile(await download.path(),'utf8'));
}
async function expectText(page,value) {
  await page.waitForFunction(value=>document.querySelector('#status.error') ||
    (document.querySelector('#resultPreviewText').textContent===value &&
     document.querySelector('#ocrReview').getAttribute('aria-busy')!=='true' &&
     !document.querySelector('[data-save="0"]')?.disabled),value,{timeout:75000});
  assert.equal(await page.locator('#resultPreviewText').textContent(),value,await page.locator('#status').textContent());
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
  const doc=await getDocument({data:new Uint8Array(await readFile(await download.path())),isEvalSupported:false}).promise;
  try {
    const {items}=await (await doc.getPage(1)).getTextContent();
    assert.equal(items.map(item=>item.str).join('').trim(),value);
  } finally { await doc.destroy(); }
}
const toggle=page=>page.locator('.checkbox:has(#personalEnabled)').click();
const close=page=>page.locator('#personalDictionaryClose').click();
async function upload(page,data) {
  await page.locator('#personalFile').setInputFiles({name:'rules.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
}
try {
  const page=await open(1280);
  await loadPP(page);
  await page.locator('#personalOpen').click();
  assert.equal(await page.locator('#personalEnabled').isChecked(),false);
  await toggle(page);
  await page.locator('#personalFrom').waitFor();
  await page.screenshot({path:out+'/desktop.png'});
  await close(page);
  await page.locator('#ocrStartBtn').click();
  await expectText(page,'設計');
  await page.locator('#personalOpen').click();
  assert.deepEqual((await exportJSON(page)).entries,[]);
  await close(page);
  await page.locator('#personalTeach').click();
  await page.locator('#personalReplacement').fill('師');
  await page.locator('#personalApply').click();
  await expectText(page,'設師');
  await page.locator('#ocrRevertAll').click();
  await expectText(page,'設社');
  await page.locator('#ocrApplyAll').click();
  await expectText(page,'設師');
  await page.locator('#personalOpen').click();
  assert.deepEqual(await exportJSON(page),expected);
  await close(page);
  await page.locator('#clearBtn').click();
  await page.reload();
  await loadPP(page);
  await page.locator('#ocrStartBtn').click();
  await expectText(page,'設師');
  await page.locator('#personalTeach').click();
  await page.locator('#personalApply').click();
  await page.locator('#personalLesson').waitFor({state:'detached'});
  await page.locator('#personalOpen').click();
  const saved=await exportJSON(page);
  assert.equal(saved.entries[0].count,2);
  await toggle(page);
  await page.locator('#personalFrom').waitFor({state:'hidden'});
  await close(page);
  await page.locator('#personalRerun').click();
  await expectText(page,'設計');
  await page.locator('#personalOpen').click();
  await page.locator('[data-personal-remove]').click();
  await page.locator('[data-personal-remove]').waitFor({state:'detached'});
  assert.deepEqual((await exportJSON(page)).entries,[]);
  report.explicitOnly=report.pdfMatchesPreview=report.reviewUndoRedo=report.counts=report.reloadPersisted=report.disabledIgnored=report.deleted=true;
  console.log('PASS default opt-out, explicit teaching, synchronized PDF, undo, redo, reload, counts, disable and delete.');
  await page.context().close();

  const mobile=await open(390,true);
  await loadPP(mobile);
  await mobile.locator('#personalOpen').tap();
  await mobile.locator('.personal-warning:visible').waitFor();
  await upload(mobile,{...saved,version:99});
  await mobile.locator('#personalDictionary [role="status"].personal-warning').waitFor();
  assert.deepEqual((await exportJSON(mobile)).entries,[]);
  mobile.once('dialog',d=>d.dismiss()); await upload(mobile,saved);
  assert.deepEqual((await exportJSON(mobile)).entries,[]);
  mobile.once('dialog',d=>d.accept()); await upload(mobile,saved);
  await mobile.locator('[data-personal-remove]').waitFor();
  assert.deepEqual(await exportJSON(mobile),saved);
  assert.equal(await mobile.locator('#personalEnabled').isChecked(),false);
  await toggle(mobile);
  await mobile.locator('#personalFrom').fill('辦公');
  await mobile.locator('#personalTo').fill('辦工');
  await mobile.locator('#personalRemember').tap();
  await mobile.locator('[data-personal-remove]').nth(1).waitFor();
  assert.equal((await exportJSON(mobile)).entries.length,2);
  assert.ok(await mobile.locator('#personalDictionary').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await mobile.screenshot({path:out+'/mobile.png'});
  mobile.once('dialog',d=>d.accept()); await mobile.locator('#personalClear').tap();
  await mobile.locator('[data-personal-remove]').waitFor({state:'detached'});
  assert.deepEqual((await exportJSON(mobile)).entries,[]);
  report.mobileWidth=390;
  report.memoryFallback=report.portableRoundTrip=report.invalidImportRejected=report.confirmBeforeReplace=report.clearAll=true;
  assert.deepEqual(report.webRequests,[]);assert.deepEqual(report.pageErrors,[]);
  report.pass=true;
  await writeFile(process.argv.includes('--record')?'tests/personal-dictionary-report.json':out+'/report.json',JSON.stringify(report,null,2)+'\n');
  console.log('PASS mobile capture, portable dictionary, fallback, clear, invalid import and no network.');
} finally {await browser.close();}
