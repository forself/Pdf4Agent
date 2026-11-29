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
      assert.equal(await page.evaluate(()=>navigator.onLine),!disk);
      await page.locator('#fileInput').setInputFiles({name:'three-scanned-pages.pdf',mimeType:'application/pdf',buffer:source});
      await page.locator('#select-language').click();
      await page.locator('.dropdown__menu:visible [data-value="eng"]').click();
      await page.locator('#runBtn').click();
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
      const [download] = await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
      assert.match(download.suggestedFilename(),/\.pdf$/i);
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const pdf = Buffer.concat(chunks), layer = readText(pdf);
      assert.deepEqual(layer.map(compact),visible.map(compact));
      await page.locator('#clearBtn').click();
      assert.equal(await preview.textContent(),'');
      assert.equal(await preview.isVisible(),false);
      assert.equal(await page.locator('[data-save]').count(),0);
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      report.cases.push({protocol,offline:disk,sourceTextLayer:['','',''],previewText:visible,pdfTextLayer:layer,downloadSHA256:createHash('sha256').update(pdf).digest('hex'),blankPage:true,backNavigation:true,cleared:true,networkOutsideOrigin:external,pass:true});
      console.log('PASS '+protocol+' three OCR pages, blank state, navigation, actual PDF text layer and clearing');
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
