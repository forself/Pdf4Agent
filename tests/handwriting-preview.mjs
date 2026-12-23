/** Run in the repository with Playwright, Chrome and Python/PyMuPDF/Pillow.
 * node tests/handwriting-preview.mjs --pack path/to/Pdf4Agent-handwriting.zip
 * Optional: --root <extracted toolkit>, --url <deployed site>, --record.
 * --fixtures <directory> also evaluates real scans. The directory contains
 * evaluation-set.json with pdfs.{zh,en}.{file,rows:[{text}]} and origins[].source.
 * Rebuild the real scans from Wikimedia Commons and run the complete test:
 *   node tests/handwriting-preview.mjs --public
 * This explicitly downloads three original images once, verifies the published
 * hashes and reconstructs the test PDFs in output/public-handwriting-fixtures.
 * Repeat offline using --fixtures output/public-handwriting-fixtures.
 * 重建真實手寫測例請加 --public。第一次會下載三張原圖並驗證雜湊，之後可用
 * --fixtures output/public-handwriting-fixtures 斷網重跑。公開版僅附座標與轉錄文字。
 */
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  assert.ok(args[index + 1] && !args[index + 1].startsWith('--'), 'Missing value for ' + name);
  return args[index + 1];
}
const root = path.resolve(option('--root', repo));
const pack = path.resolve(option('--pack', path.join(repo, 'dist/Pdf4Agent-handwriting.zip')));
let fixtures = option('--fixtures');
const publicScans = args.includes('--public');
const deployed = option('--url');
const record = args.includes('--record');
assert.ok(!record || !deployed, '--record covers both local HTTP and offline file access');
assert.ok(!record || publicScans || fixtures, '--record requires the real samples from --fixtures or --public');
assert.ok(!publicScans || !fixtures, 'Choose either --public or --fixtures');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const words = text => text.normalize('NFC').replace(/\s+/gu, '');
const scoreText = text => words(text).toLowerCase();
function distance(left, right) {
  const a = Array.from(left), b = Array.from(right);
  let previous = Array.from({length:b.length + 1}, (_, i) => i);
  for (const letter of a) {
    const next = [previous[0] + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(next[j] + 1, previous[j + 1] + 1, previous[j] + Number(letter !== b[j])));
    }
    previous = next;
  }
  return previous.at(-1);
}
function python(code, input, ...extra) {
  const run = spawnSync(process.env.PYTHON || 'python', ['-X', 'utf8', '-c', code, ...extra],
    {input, maxBuffer:64*1024*1024, windowsHide:true});
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr.toString());
  return run.stdout;
}

// This functional fixture uses the shipped font, a blank page and a rotated,
// cropped scan with a nondefault PDF UserUnit. Real handwriting is tested separately.
const reference = ['中文文件', 'OPEN DATA'];
const synthetic = python(`
import fitz, io, json, sys
from PIL import Image, ImageDraw, ImageFont
labels=json.load(sys.stdin)
surface=Image.new('RGB',(680,344),'white')
draw=ImageDraw.Draw(surface)
font=ImageFont.truetype(sys.argv[1],64)
for i,line in enumerate(labels):
    draw.text((40,110+i*148),line,fill='black',font=font,anchor='ls')
png=io.BytesIO()
surface.save(png,format='PNG')
with fitz.open() as scan:
    target=scan.new_page(width=340,height=172)
    target.insert_image(target.rect,stream=png.getvalue())
    scan.new_page(width=340,height=172)
    rotated=scan.new_page(width=210,height=380)
    crop=fitz.Rect(19,20,191,360)
    rotated.insert_image(crop,stream=png.getvalue(),rotate=90)
    rotated.set_cropbox(crop)
    rotated.set_rotation(90)
    scan.xref_set_key(rotated.xref,'UserUnit','1.25')
    sys.stdout.buffer.write(scan.tobytes(deflate=True,no_new_id=True))
`, Buffer.from(JSON.stringify(reference)), path.join(root,'fonts/NotoSansTC-Regular.otf'));

// Compare page size, visible pixels and the actual searchable text in the two
// PDF byte streams using an independent PDF renderer and text extractor.
function inspect(before, after) {
  const result = python(`
import base64, fitz, json, sys
from PIL import Image, ImageChops, ImageStat
payload=json.load(sys.stdin)
docs=[fitz.open(stream=base64.b64decode(payload[k]),filetype='pdf') for k in ('before','after')]
assert len(docs[0])==len(docs[1])
pages=[]
for original,output in zip(*docs):
    assert not original.get_text().strip(), 'Input already has a text layer'
    assert all(abs(x-y)<0.05 for x,y in zip(original.rect,output.rect)), 'Page size changed'
    def render(page):
        pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),colorspace=fitz.csRGB,alpha=False)
        return Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    left,right=render(original),render(output)
    assert left.size==right.size
    diff=ImageChops.difference(left,right)
    mean=sum(ImageStat.Stat(diff).mean)/3
    ink=ImageStat.Stat(ImageChops.invert(left)).mean
    relative=mean/max(1,sum(ink)/3)
    assert diff.getbbox() is None, ('Original scan pixels changed',mean,relative)
    # MuPDF words are given in unrotated, scaled units. Its rotation matrix
    # translation uses unscaled crop units, so account for PDF UserUnit there.
    rotation=output.rotation_matrix
    unit=output.rect.width/(output.cropbox.height if output.rotation in (90,270) else output.cropbox.width)
    rotation.e*=unit
    rotation.f*=unit
    wordBoxes=[dict(text=w[4],xyxy=[round(v,2) for v in fitz.Rect(w[:4])*rotation]) for w in output.get_text('words')]
    pages.append(dict(text=output.get_text(),words=wordBoxes,meanPixelDifference=round(mean,4),relativeInkDifference=round(relative,4)))
print(json.dumps(pages,ensure_ascii=True))
`, Buffer.from(JSON.stringify({before:before.toString('base64'),after:after.toString('base64')})));
  return JSON.parse(result);
}

const version = JSON.parse(await readFile(path.join(root,'package.json'))).version;
const report = {suite:'handwriting-preview-and-searchable-output', version, cases:[],
  characterErrorMetric:'Levenshtein edits / reference characters; NFC, case-insensitive, all whitespace removed.'};
const lines = [[15,15,168,61],[15,89,238,135]];
const scans = [{id:'synthetic', source:synthetic, truth:[reference.join('\n'),'',reference.join('\n')],
  lineBoxes:[lines,[],lines.map(box=>box.map(value=>value*1.25))]}];
if (publicScans) {
  const recipe = JSON.parse(await readFile(path.join(repo,'tests/handwriting-verification-report.json')));
  fixtures = path.join(repo,'output/public-handwriting-fixtures');
  await mkdir(fixtures,{recursive:true});
  const origins = [];
  for (const {id,source,sha256,license} of recipe.realSampleSources) {
    const title = decodeURIComponent(new URL(source).pathname.split('/wiki/File:')[1]);
    const digest = createHash('md5').update(title).digest('hex'); // Wikimedia file storage convention.
    const url = 'https://upload.wikimedia.org/wikipedia/commons/'+digest[0]+'/'+digest.slice(0,2)+'/'+encodeURIComponent(title);
    const file = 'commons-'+id+'.png';
    const cache = path.join(fixtures,file);
    let bytes;
    try { bytes = await readFile(cache); } catch (error) { if (error.code!=='ENOENT') throw error; }
    if (!bytes || sha(bytes)!==sha256) {
      const response = await fetch(url,{headers:{'user-agent':'Pdf4Agent handwriting fixture verifier/1.0'}});
      assert.ok(response.ok,'Wikimedia returned '+response.status+' for '+source);
      bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(sha(bytes),sha256,'Source image changed: '+source);
      await writeFile(cache,bytes);
    }
    origins.push({id,source,sha256,commonsLicenseTemplate:license,file});
  }
  const metadata = {origins,crops:recipe.realSampleCrops};
  metadata.pdfs = JSON.parse(python(`
import fitz, io, json, pathlib, sys
from PIL import Image
recipe=json.load(sys.stdin)
folder=pathlib.Path(sys.argv[1])
pages={}
for lang in ('zh','en'):
    crops=[item for item in recipe['crops'] if item['name'].startswith(lang+'-')]
    assert crops, 'Missing '+lang+' crop recipe'
    rows=[]
    with fitz.open() as doc:
        page=doc.new_page(width=550,height=30+68*len(crops))
        for i,crop in enumerate(crops):
            origin=next(item for item in recipe['origins'] if item['id']==crop['sourceId'])
            with Image.open(folder/origin['file']) as original:
                image=original.crop(crop['cropXYXY'])
                png=io.BytesIO()
                image.save(png,format='PNG')
            top=17+68*i
            box=[25,top,25+46*image.width/image.height,top+46]
            page.insert_image(fitz.Rect(box),stream=png.getvalue())
            rows.append(dict(text=crop['text'],xyxyPoints=box))
        filename=lang+'-real-handwriting.pdf'
        (folder/filename).write_bytes(doc.tobytes(deflate=True,no_new_id=True))
        pages[lang]=dict(file=filename,rows=rows)
print(json.dumps(pages,ensure_ascii=True))
`,Buffer.from(JSON.stringify(metadata)),fixtures));
  await writeFile(path.join(fixtures,'evaluation-set.json'),JSON.stringify(metadata,null,2)+'\n');
}
if (fixtures) {
  const metadata = JSON.parse(await readFile(path.join(fixtures,'evaluation-set.json')));
  report.realSampleSources = metadata.origins.map(({id,source,sha256,commonsLicenseTemplate}) => ({id,source,sha256,license:commonsLicenseTemplate}));
  report.realSampleCrops = metadata.crops?.map(({name,sourceId,cropXYXY,text}) => ({name,sourceId,cropXYXY,text}));
  for (const [lang, sample] of Object.entries(metadata.pdfs)) {
    const bytes = await readFile(path.join(fixtures,sample.file));
    const truth = sample.rows.map(row=>row.text).join('\n');
    scans.push({id:'real-'+lang, source:bytes, truth:[truth],lineBoxes:[sample.rows.map(row=>row.xyxyPoints)]});
  }
}
async function pdfDownload(page) {
  const [download] = await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
  assert.match(download.suggestedFilename(),/\.pdf$/i);
  const parts = [];
  for await (const part of await download.createReadStream()) parts.push(part);
  return Buffer.concat(parts);
}

const packBytes = await readFile(pack);
report.packSHA256 = sha(packBytes);
let server, browser;
try {
  let entries = deployed ? [new URL(deployed).href] : [];
  if (!deployed) {
    server = spawn(process.execPath,[path.join(root,'scripts/serve.mjs')],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
    const [line] = await once(server.stdout,'data');
    const origin = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    entries = [origin+'/',pathToFileURL(path.join(root,'index.html')).href];
  }
  browser = await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser = browser.version();
  for (const entry of entries) {
    const {protocol,origin} = new URL(entry);
    const disk = protocol==='file:';
    const context = await browser.newContext({offline:disk,serviceWorkers:'block',viewport:{width:390,height:844}});
    try {
      const outside = [], errors = [];
      await context.route(/^https?:/,route=>{
        if (!disk && new URL(route.request().url()).origin===origin) return route.continue();
        outside.push(route.request().url()); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(entry,{waitUntil:'domcontentloaded'});
      await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
      await page.locator('#workspace').waitFor();
      assert.equal(await page.evaluate(()=>navigator.onLine),!disk);
      const baselines = new Map();
      for (const scan of scans.filter(scan => scan.id.startsWith('real-'))) {
        const language = { 'real-zh':'chi_tra', 'real-en':'eng' }[scan.id];
        assert.ok(language,'No print-model baseline for '+scan.id);
        await page.locator('#fileInput').setInputFiles({name:scan.id+'.pdf',mimeType:'application/pdf',buffer:scan.source});
        await page.locator('#select-language').click();
        await page.locator('.dropdown__menu:visible [data-value="'+language+'"]').click();
        await page.locator('#ocrStartBtn').click();
        await page.locator('[data-save="0"]').waitFor({timeout:240000});
        const text = await page.locator('#resultPreviewText').textContent();
        baselines.set(scan.id,{language,text,edits:distance(scoreText(scan.truth.join('\n')),scoreText(text))});
        await page.locator('#clearBtn').click();
      }
      await page.locator('#fileInput').setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:synthetic});
      await page.locator('#select-ocrMode').click();
      await page.locator('.dropdown__menu:visible [data-value="handwriting"]').click();
      const run = page.locator('#ocrStartBtn');
      const packInput = page.locator('#handwritingPack');
      const model = page.locator('#handwritingModel');
      if (await model.count() || (!deployed && root === path.resolve(repo))) {
        assert.equal(await model.inputValue(),'pp','Entering handwriting should preselect PP-OCRv6');
        assert.equal(await page.locator('#scale').inputValue(),'3');
        assert.equal(await packInput.isVisible(),true);
        assert.equal(await page.locator('#glmPack').isVisible(),false);
        await page.locator('#select-handwritingModel').click();
        await page.locator('.dropdown__menu:visible [data-value="glm"]').click();
        assert.equal(await page.locator('#glmPack').isVisible(),true);
        assert.equal(await page.locator('#scale').inputValue(),'1.5');
        assert.equal(await packInput.isVisible(),false);
        await run.click();
        await page.locator('#status.error').waitFor();
        assert.match(await page.locator('#status').innerText(),/GLM-OCR/);
        await page.locator('#select-handwritingModel').click();
        await page.locator('.dropdown__menu:visible [data-value="pp"]').click();
        assert.equal(await page.locator('#scale').inputValue(),'3');
        await page.locator('#select-scale').click();
        await page.locator('.dropdown__menu:visible [data-value="1.5"]').click();
        for(const value of ['glm','pp']){
          await page.locator('#select-handwritingModel').click();
          await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
          assert.equal(await page.locator('#scale').inputValue(),'1.5','Keep explicitly selected resolution');
        }
        // This page fits the pixel budget at 1.5× but exceeds it at the PP default of 3×.
        const rawErrors = await page.evaluate(async()=>{
          const doc = await PDFLib.PDFDocument.create(); doc.addPage([1400,1400]);
          const bytes=await doc.save(), failures=[];
          for(const scale of [undefined,1.5]){
            try {
              await PDFOCR.process({files:[{name:'large.pdf',bytes}],options:{ocrMode:'handwriting',locale:'en',scale,handwritingPack:new Blob(['invalid'])}});
            } catch(error) { failures.push(error.message); }
          }
          return failures;
        });
        assert.match(rawErrors[0],/too large/i);
        assert.match(rawErrors[1],/model pack does not match/i);
      }
      await run.click();
      const errorStatus = page.locator('#status.error');
      await errorStatus.waitFor();
      assert.match(await errorStatus.innerText(),/請選取手寫模型包/);
      assert.equal(await page.locator('[data-save]').count(),0);
      await packInput.setInputFiles({name:'broken.zip',mimeType:'application/zip',buffer:Buffer.from('invalid model pack')});
      await run.click();
      await errorStatus.waitFor();
      assert.match(await errorStatus.innerText(),/手寫模型包不符/);
      assert.equal(await page.locator('[data-save]').count(),0);
      await packInput.setInputFiles({name:'Pdf4Agent-handwriting.zip',mimeType:'application/zip',buffer:packBytes});
      await run.click();
      await page.locator('#cancelBtn').click();
      await run.waitFor();
      assert.match(await page.locator('#status').innerText(),/取消/);
      assert.equal(await page.locator('[data-save]').count(),0);
      const verified = [];
      for (const scan of scans) {
        await page.locator('#fileInput').setInputFiles({name:scan.id+'.pdf',mimeType:'application/pdf',buffer:scan.source});
        await run.click();
        await page.locator('[data-save="0"]').waitFor({timeout:240000});
        const visible = [];
        for (let i = 0; i < scan.truth.length; i++) {
          if (i) await page.locator('#previewNextBtn').click();
          if (!scan.truth[i]) {
            await page.getByText('此頁未辨識出文字。',{exact:true}).waitFor();
            visible.push('');
          } else {
            const text = page.locator('#resultPreviewText');
            await text.waitFor();
            visible.push(await text.textContent());
          }
        }
        const pdf = await pdfDownload(page);
        const pages = inspect(scan.source,pdf);
        assert.deepEqual(pages.map(p=>words(p.text)),visible.map(words),'Preview must equal the searchable PDF layer');
        for (const [pageIndex, boxes] of scan.lineBoxes.entries()) {
          for (const box of boxes.filter(Array.isArray)) {
            assert.ok(pages[pageIndex].words.some(({xyxy:[x1,y1,x2,y2]}) => {
              const x=(x1+x2)/2, y=(y1+y2)/2;
              return x>=box[0]-5 && x<=box[2]+5 && y>=box[1]-5 && y<=box[3]+5;
            }), 'Searchable text missing at source line '+JSON.stringify({box,page:pages[pageIndex]}));
          }
        }
        const expected = scoreText(scan.truth.join('\n')), actual = scoreText(visible.join('\n'));
        const edits = distance(expected,actual);
        if (scan.id==='synthetic') assert.equal(edits,0,'Synthetic text recognition regression');
        assert.ok(actual.length,'No recognized text on the scan');
        verified.push({scan:scan.id,fileSHA256:sha(scan.source),reference:scan.truth,preview:visible,downloadSHA256:sha(pdf),pages,
          edits,referenceCharacters:Array.from(expected).length,printBaseline:baselines.get(scan.id)});
      }
      const compare = verified.filter(scan => scan.printBaseline);
      if (compare.length) {
        const handwriting = compare.reduce((sum,scan) => sum+scan.edits,0);
        const printed = compare.reduce((sum,scan) => sum+scan.printBaseline.edits,0);
        assert.ok(handwriting<printed, 'Handwriting pack should improve the real sample set: '+handwriting+' vs '+printed+' errors');
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(outside,[]);
      report.cases.push({protocol, offline:disk, missingPack:true, invalidPack:true, cancelledAndRetried:true, outsideRequests:outside, pageErrors:errors, scans:verified, pass:true});
      console.log('PASS '+protocol+' imported pack, preview, PDF text and scan appearance');
    } finally {await context.close();}
  }
  report.pass = true;
  const dest=path.join(repo,record?'tests':'output','handwriting-verification-report.json');
  await mkdir(path.dirname(dest),{recursive:true});
  await writeFile(dest,JSON.stringify(report,null,2)+'\n');
} finally {
  await browser?.close();
  if (server && server.exitCode===null && !server.signalCode) {const closed=once(server,'close');server.kill();await closed;}
}
