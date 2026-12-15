// Real browser checks for large selections, preview reuse and both compression paths.
async page => {
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const ready = async () => {
    await page.locator('#runBtn:enabled').waitFor();
    await page.locator('#resultPreviewImg:visible').waitFor();
  };
  const source = await page.evaluate(async () => {
    if (window.fontkit) throw Error('Fontkit was loaded before use');
    const original = window.PDFTools;
    const stats = window.previewStats = {opens:0, renders:0, closes:0};
    window.PDFTools = {...original, async openPreview(...args) {
      stats.opens++;
      const doc = await original.openPreview(...args);
      return {...doc,
        render(...args) { stats.renders++; return doc.render(...args); },
        close() { stats.closes++; return doc.close(); }
      };
    }};
    const doc = await PDFLib.PDFDocument.create();
    for (let i = 1; i <= 33; i++) doc.addPage([150+i,210]).drawText('Page '+i, {x:25,y:100});
    return Array.from(await doc.save());
  });
  await page.locator('[data-tool="extract"]').click();
  await page.locator('#fileInput').setInputFiles({name:'pages.pdf',mimeType:'application/pdf',buffer:Buffer.from(source)});
  await ready();
  await page.waitForFunction(() => document.querySelectorAll('#pageGrid img[src]').length === 24);
  await page.locator('#morePagesBtn').click();
  await page.waitForFunction(() => document.querySelectorAll('#pageGrid img[src]').length === 33);
  await page.locator('#previewNextBtn').click();
  await page.waitForFunction(async () => (await window.pdfToolboxDiagnostics()).rendered?.pageIndex === 1);
  const counts = await page.evaluate(() => window.previewStats);
  assert(counts.opens === 2 && counts.renders === 35, 'Expected one source and one result document, without repeated thumbnails');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Page selector overflow');
  const select = async key => page.locator('[data-select-pages="'+key+'"]').click();
  await select('oddPages');
  await ready();
  assert(await page.locator('#pageGrid input:checked').count() === 17, 'Odd selection across grid batches');
  await select('invertPages');
  await ready();
  assert(await page.locator('#pageGrid input:checked').count() === 16, 'Inverse selection');
  await select('noPages');
  await page.waitForSelector('#status.error');
  assert(await page.locator('#runBtn').isDisabled(), 'Empty extract cannot export everything');
  await select('allPages');
  assert(await page.locator('#range').inputValue() === '1-33', 'Expected compact range');
  await page.locator('#range').fill('5-');
  await page.locator('#pageGrid label:has(input[data-page="2"])').click();
  await ready();
  assert(await page.locator('#range').inputValue() === '3', 'A checkbox repairs an invalid draft');
  await page.locator('#clearBtn').click();
  await page.waitForFunction(() => window.previewStats.opens === window.previewStats.closes);
  await page.locator('#backBtn').click();
  await page.locator('[data-tool="compress"]').click();
  await page.locator('#select-compressionMode').click();
  await page.locator('.dropdown__menu:visible [data-value="lossless"]').click();
  assert(await page.locator('[data-field="quality"]').isHidden(), 'JPEG quality should be hidden');
  await page.evaluate(() => document.querySelector('#fileInput').addEventListener('change',event => {
    window.originalForm = event.target.files[0];
  }, {capture:true,once:true}));
  await page.locator('#fileInput').setInputFiles('tests/fixtures/advanced-form.pdf');
  await ready();
  const summary = await page.locator('#resultWarnings').textContent();
  assert(summary.includes('→'), 'Missing compression sizes: '+summary+' / '+await page.locator('#status').innerText());
  const compression = await page.evaluate(async () => {
    const original = new Uint8Array(await window.originalForm.arrayBuffer());
    const compress = async bytes => (await PDFAdvanced.process({tool:'compress',
      options:{compressionMode:'lossless'},files:[{name:'fields.pdf',bytes}]}))[0];
    const result = await compress(original);
    if (result.bytes.length >= original.length) throw Error('Test form should shrink');
    const pdf = await PDFLib.PDFDocument.load(result.bytes);
    if (!pdf.getForm().getField('FullName')) throw Error('Form lost');
    const before = await PDFTools.thumbnail(original,0,1);
    const after = await PDFTools.thumbnail(result.bytes,0,1);
    if (before.url !== after.url || after.url !== document.querySelector('#resultPreviewImg').src) throw Error('Visual change');
    const small = await PDFLib.PDFDocument.create({updateMetadata:false});
    small.addPage([72,72]);
    let input = await small.save();
    for (let i=0; i<4; i++) {
      const next = await compress(input);
      if (next.compression.keptOriginal) {
        if (!next.warnings?.length || next.bytes.length !== input.length || !next.bytes.every((v,i) => v === input[i])) throw Error('Fallback re-encoded original');
        return result.compression;
      }
      input = next.bytes;
    }
    throw Error('No fallback on tiny document');
  });
  assert(!errors.length, errors.join('\n'));
  return {suite:'workflow-ui', protocol:new URL(page.url()).protocol, pass:true, counts, compression};
}
