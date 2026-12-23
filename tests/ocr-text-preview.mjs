/** Real OCR UI regression. Development tools: Playwright, Chrome and Python with PyMuPDF.
 * node tests/ocr-text-preview.mjs [--root <extracted directory>] [--record]
 * node tests/ocr-text-preview.mjs --url <deployed website>
 */
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url));
const rootFlag = process.argv.indexOf('--root');
const root = rootFlag === -1 ? repo : path.resolve(process.argv[rootFlag + 1]);
const urlFlag = process.argv.indexOf('--url');
const deployed = urlFlag === -1 ? undefined : new URL(process.argv[urlFlag + 1]);
const record = process.argv.includes('--record');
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
function readText(pdf) {
  return JSON.parse(python(`
import fitz, json, sys
with fitz.open(stream=sys.stdin.buffer.read(), filetype='pdf') as doc:
    print(json.dumps([page.get_text() for page in doc]))
`, pdf).toString());
}
async function visibleOCRText(page) {
  const preview = page.locator('#resultPreviewText');
  await preview.waitFor({timeout:180000});
  // A visible DOM element can still be a full screen above the download button.
  // Sample both ends of a settled scroll so passing through the text does not count.
  await page.waitForFunction(async () => {
    const text = document.getElementById('resultPreviewText');
    if (!text.firstChild) return false;
    const line = document.createRange();
    line.selectNodeContents(text.firstChild);
    const first = line.getClientRects()[0];
    if (!first || first.top < 0 || first.bottom > innerHeight) return false;
    await new Promise(resolve => setTimeout(resolve, 230));
    const final = line.getClientRects()[0];
    return final && Math.abs(final.top - first.top) < 1 && final.bottom <= innerHeight;
  }, null, {timeout:8000});
  return preview.textContent();
}
assert.deepEqual(readText(source), ['', '', '']);
const server = deployed ? undefined : spawn(process.execPath, [path.join(root,'scripts/serve.mjs')], {cwd:root, env:{...process.env, PORT:'0'}, stdio:['ignore','pipe','inherit'], windowsHide:true});
let browser;
const report = {suite:'recognized-text-preview', version:JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version, cases:[]};
try {
  let entries = deployed ? [deployed.href] : [];
  if (server) {
    const [started] = await once(server.stdout,'data');
    const local = started.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    entries = [local+'/', pathToFileURL(path.join(root,'index.html')).href];
  }
  browser = await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome', ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser = browser.version();
  for (const entry of entries) {
    const {protocol,origin} = new URL(entry);
    const disk = protocol === 'file:';
    const context = await browser.newContext({offline:disk,serviceWorkers:'block',viewport:{width:390,height:844}});
    try {
      const external = [], errors = [];
      await context.route(/^https?:/, route => {
        if (!disk && new URL(route.request().url()).origin === origin) return route.continue();
        external.push(route.request().url()); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', err => errors.push(err.message));
      await page.goto(entry,{waitUntil:'domcontentloaded'});
      await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
      await page.locator('#workspace').waitFor();
      assert.equal(await page.evaluate(()=>navigator.onLine),!disk);
      await page.locator('#fileInput').setInputFiles({name:'three-scanned-pages.pdf',mimeType:'application/pdf',buffer:source});
      await page.locator('#select-language').click();
      await page.locator('.dropdown__menu:visible [data-value="eng"]').click();
      await page.locator('#showPreviewBtn').click();
      const firstPreview = await visibleOCRText(page);
      assert.equal(compact(firstPreview),compact(fixtureLines[0].join(' ')));
      await page.locator('[data-save="0"]').waitFor({timeout:180000});

      const preview = page.locator('#resultPreviewText');
      const previous = page.locator('#previewPrevBtn'), next = page.locator('#previewNextBtn');
      const visible = [];
      for (let i=0;i<fixtureLines.length;i++) {
        if (i) await next.click();
        const blank = fixtureLines[i].length === 0;
        if (blank) {
          await page.getByText('此頁未辨識出文字。',{exact:true}).waitFor();
          visible.push('');
        } else {
          await preview.waitFor();
          const text = await preview.textContent();
          assert.equal(compact(text),compact(fixtureLines[i].join(' ')));
          assert.match(text.trim(),/\n/, 'Recognized line breaks are preserved');
          visible.push(text);
        }
        assert.equal(await page.locator('#resultPreviewImg').isVisible(), false);
        assert.equal(await previous.isDisabled(), i===0);
        assert.equal(await next.isDisabled(), i===fixtureLines.length-1);
        assert.match(await page.locator('#previewPageLabel').innerText(),new RegExp((i+1)+'\\D+3'));
      }
      await previous.click();
      await page.getByText('此頁未辨識出文字。',{exact:true}).waitFor();
      await previous.click();
      assert.equal(await preview.textContent(),visible[0]);
      // Preserve OCR line breaks and blank page positions without rerunning OCR.
      await page.locator('#translateOcr').click();
      const sourceArea=page.locator('#mtSource');
      assert.equal(await sourceArea.getAttribute('lang'),'en');
      for(const [i,text] of visible.entries()){
        if(i)await page.locator('[data-mt=next]:visible').click();
        assert.equal(compact(await sourceArea.inputValue()),compact(text));
        if(text)assert.equal((await sourceArea.inputValue()).trim(),text.trim());
      }
      await page.locator('[data-mt=close]').click();
      assert.equal(await preview.textContent(),visible[0]);
      const [download] = await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
      assert.match(download.suggestedFilename(),/\.pdf$/i);
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const pdf = Buffer.concat(chunks), layer = readText(pdf);
      assert.deepEqual(layer.map(compact),visible.map(compact));
      await page.locator('#showPreviewBtn').click();
      assert.equal(await visibleOCRText(page),firstPreview);
      const downloadSHA256 = createHash('sha256').update(pdf).digest('hex');
      const snapshot = await page.evaluate(() => window.pdfToolboxDiagnostics());
      assert.equal(snapshot.previewResults[0].sha256, downloadSHA256);

      await page.locator('#select-scale').click();
      await page.locator('.dropdown__menu:visible [data-value="2"]').click();
      assert.equal(await preview.isVisible(),false);
      assert.equal(await page.locator('#translateOcr').isVisible(),false);
      assert.equal(await page.locator('[data-save]').count(),0);
      await page.locator('#runBtn').click();
      assert.equal(compact(await visibleOCRText(page)),compact(firstPreview));
      await page.locator('[data-save="0"]').waitFor();
      await page.locator('#select-scale').click();
      await page.locator('.dropdown__menu:visible [data-value="1.5"]').click();
      // Attach before clicking so fast recognition cannot hide intermediate page progress.
      const stages = page.evaluate(() => new Promise(resolve => {
        const status = document.getElementById('previewStatus');
        const pages = new Set();
        const observer = new MutationObserver(() => {
          const match = status.textContent.match(/(\d+)\s*\/\s*3\s*頁/);
          if (match) pages.add(Number(match[1]));
          if (document.getElementById('resultPreviewText').getClientRects().length) {
            observer.disconnect();
            resolve(Array.from(pages));
          }
        });
        observer.observe(document.getElementById('previewPanel'),{childList:true,subtree:true,characterData:true,attributes:true});
      }));
      const inPanel = page.locator('#previewPanel #ocrStartBtn[data-bricks-mounted="BasicButton"]');
      await inPanel.click();
      assert.equal(compact(await visibleOCRText(page)),compact(firstPreview));
      const progressPages = await stages;
      assert.deepEqual(progressPages,[1,2,3]);
      await page.locator('#clearBtn').click();
      assert.equal(await preview.textContent(),'');
      assert.equal(await preview.isVisible(),false);
      assert.equal(await page.locator('[data-save]').count(),0);
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      report.cases.push({protocol,offline:disk,viewport:page.viewportSize(),sourceTextLayer:['','',''],previewText:visible,pdfTextLayer:layer,downloadSHA256,previewActionShowsTextInViewport:true,repeatPreview:true,changedSettingsAndRanInViewport:true,inPanelActionShowsTextInViewport:true,progressPages,blankPage:true,backNavigation:true,cleared:true,networkOutsideOrigin:external,pass:true});
      console.log('PASS '+protocol+' all three OCR buttons show recognized text in the viewport, page progress, three page PDF download, settings reset and clearing');
    } finally { await context.close(); }
  }
  report.pass=true;
  const destination=record ? path.join(repo,'tests') : path.join(repo,'output');
  await mkdir(destination,{recursive:true});
  await writeFile(path.join(destination,'ocr-text-preview-report.json'),JSON.stringify(report,null,2)+'\n');
} finally {
  await browser?.close();
  if (server && server.exitCode===null && !server.signalCode) {const closed=once(server,'close');server.kill();await closed;}
}
