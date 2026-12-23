/** With the PP pack in dist/ and local form crops per handwriting-corpus.md,
 * run node tests/handwriting-correction-cache.mjs [deployed-base-url].
 * A fresh browser caches only static assets before going offline for OCR.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
let url=process.argv[2], server, browser;
try {
  if (!url) {
    server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:'0'},windowsHide:true});
    const [message]=await once(server.stdout,'data');
    url=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  }
  browser=await chromium.launch({channel:'chrome'});
  const context=await browser.newContext({locale:'zh-TW',hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:180000});
  const cached=()=>page.evaluate(async()=>{
    const [cache]=await caches.keys();
    return (await (await caches.open(cache)).keys()).map(request=>request.url).sort();
  });
  const scripts=['handwriting-worker','handwriting-correction','handwriting-correction-data']
    .map(file=>new URL('js/'+file+'.js',url).href);
  const before=await cached();
  for (const file of scripts) assert.ok(!before.includes(file),file);
  await page.locator('#cacheBtn').tap();
  await page.locator('#offlineCacheProgress[data-state=ready]').waitFor({state:'attached',timeout:180000});
  const initial=await cached();
  for (const file of scripts) assert.ok(initial.includes(file),file);
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.locator('[data-tool="ocr"][data-bricks-mounted]').tap();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles('output/handwriting-corpus/pangchisang-sector.pdf');
  await page.locator('#select-ocrMode').tap();
  await page.locator('.dropdown__menu:visible [data-value="handwriting"]').tap();
  assert.equal(await page.locator('#smartCorrection').isChecked(),true);
  await page.locator('#handwritingPack').setInputFiles('dist/Pdf4Agent-handwriting.zip');
  await page.locator('#ocrStartBtn').tap();
  const expectText=async text=>{
    await page.waitForFunction(value=>document.querySelector('#resultPreviewText').textContent===value ||
      document.querySelector('#status.error'),text,{timeout:90000});
    assert.equal(await page.locator('#resultPreviewText').textContent(),text,await page.locator('#status').innerText());
  };
  await expectText('設計');
  await page.locator('[data-ocr-change]').tap();
  await expectText('設社');
  await page.locator('#ocrApplyAll').tap();
  await expectText('設計');
  assert.deepEqual(await cached(),initial);
  assert.deepEqual(errors,[]);
  console.log('PASS cached mobile page, offline PP correction, undo and reapply. Cache entries unchanged.');
} finally {
  await browser?.close();
  server?.kill();
}
