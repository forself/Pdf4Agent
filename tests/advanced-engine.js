(async () => {
  'use strict';
  const results = window.__ADVANCED_RESULTS__ = [], artifacts=window.__ADVANCED_ARTIFACTS__=[], output = document.getElementById('results');
  let currentCase='';
  function assert(value, message) { if (!value) throw new Error(message); }
  async function test(name, run) {
    currentCase=name;
    try { await run(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.stack || String(error) }); }
    output.textContent = results.map(item => (item.pass ? 'PASS ' : 'FAIL ') + item.name + (item.error ? '\n' + item.error : '')).join('\n');
  }
  const P = PDFLib;
  const library = await import('../vendor/pdfjs/pdf.mjs');
  library.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', location.href).href;
  async function rendered(data) {
    return library.getDocument({ data: data.slice(), isEvalSupported: false,
      cMapUrl: new URL('../vendor/pdfjs/cmaps/', location.href).href, cMapPacked: true,
      standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', location.href).href,
      wasmUrl: new URL('../vendor/pdfjs/wasm/', location.href).href }).promise;
  }
  async function textOf(data) {
    const doc = await rendered(data), pages = [];
    try { for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(item => item.str || '').join(' ')); }
    finally { await doc.destroy(); }
    return pages;
  }
  async function pixels(data, index = 0) {
    const doc = await rendered(data);
    try {
      const page = await doc.getPage(index + 1), viewport = page.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport, background: 'rgb(255,255,255)' }).promise;
      return canvas;
    } finally { await doc.destroy(); }
  }
  async function run(tool, data, options = {}, extra = {}) {
    const result=(await PDFAdvanced.process({ tool, files: [{ name: 'source.v1.pdf', bytes: data }], options: { locale: 'en', ...options }, ...extra }))[0];
    artifacts.push({name:tool+'-'+String(artifacts.length+1).padStart(2,'0')+'.'+(result.mime.startsWith('text/')?'txt':'pdf'),tool,case:currentCase,bytes:result.bytes,mime:result.mime});return result;
  }
  const sourceDoc = await P.PDFDocument.create(); sourceDoc.setTitle('CONFIDENTIAL SOURCE METADATA');
  for (const angle of [0, 90, 180, 270]) {
    const page = sourceDoc.addPage([300, 400]); page.setCropBox(10, 20, 280, 360); page.setRotation(P.degrees(angle));
    page.drawText('SECRET ALPHA ' + angle, { x: 25, y: 325, size: 18 });
    page.drawRectangle({ x: 140, y: 100, width: 50, height: 80, color: P.rgb(.1, .7, .3) });
  }
  const source = await sourceDoc.save(), sourceCopy = source.slice();
  let signature;
  {
    const canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 40;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e00000'; ctx.fillRect(0, 0, 120, 40);
    signature = new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))).arrayBuffer());
  }
  await test('crop: displayed margins on all four rotations, content retained', async () => {
    const output = await run('crop', source, { left: 10, right: 20, top: 30, bottom: 40 });
    const doc = await P.PDFDocument.load(output.bytes), expected = [[20, 60, 250, 290], [40, 30, 210, 330], [30, 50, 250, 290], [50, 40, 210, 330]];
    doc.getPages().forEach((page, index) => { const box = page.getCropBox(); assert([box.x, box.y, box.width, box.height].every((value, n) => Math.abs(value - expected[index][n]) < .001), 'crop geometry rotation ' + index + ': ' + JSON.stringify(box)); });
    // PDF.js correctly omits content outside the CropBox. Restoring the box
    // proves the underlying original content is retained rather than erased.
    doc.getPages().forEach(page => page.setCropBox(10, 20, 280, 360));
    assert((await textOf(await doc.save())).every(text => text.includes('SECRET ALPHA')), 'crop must not claim to erase original content');
  });
  await test('compress: real JPEG reconstruction, flattened rotation, no text layer', async () => {
    const output = await run('compress', source, { compressMode: 'raster', scale: .75, quality: .45 });
    const doc = await P.PDFDocument.load(output.bytes);
    assert(doc.getPageCount() === 4, 'page count');
    assert(doc.getPage(1).getWidth() === 360 && doc.getPage(1).getHeight() === 280 && doc.getPage(1).getRotation().angle === 0, 'displayed rotated dimensions preserved');
    assert((await textOf(output.bytes)).every(text => !text), 'rasterized output must not retain searchable text');
    const raw = new TextDecoder('latin1').decode(output.bytes); assert(raw.includes('/DCTDecode'), 'JPEG filter required');
  });
  await test('edit text: CJK Unicode and existing text preserved, selected pages only', async () => {
    const output = await run('edit', source, { kind: 'text', range: '2', text: '繁體中文・日本語', x: 10, y: 30, width: 80, height: 40, fontSize: 20 });
    const texts = await textOf(output.bytes);
    assert(texts[1].includes('繁體中文') && texts[1].includes('日本語'), 'Unicode text missing: ' + texts[1]);
    assert(!texts[0].includes('繁體'), 'unselected page changed');
    assert(texts.every(text => text.includes('SECRET')), 'source text lost');
  });
  await test('edit rectangle: rotation-aware top-left percentage placement', async () => {
    const output = await run('edit', source, { kind: 'rectangle', x: 10, y: 10, width: 20, height: 20, color: '#0000ff' });
    for (let index = 0; index < 4; index++) {
      const canvas = await pixels(output.bytes, index), pixel = canvas.getContext('2d').getImageData(Math.floor(canvas.width * .2), Math.floor(canvas.height * .2), 1, 1).data;
      assert(pixel[2] > 240 && pixel[0] < 10, 'blue rectangle misplaced on rotation ' + index + ': ' + pixel); canvas.width = canvas.height = 0;
    }
  });
  await test('sign image: visible signature embedded without replacing source text', async () => {
    const output = await run('sign', source, { signatureBytes: signature, signatureType: 'image/png', range: '1', x: 10, y: 50, width: 60, height: 20 });
    const canvas = await pixels(output.bytes), pixel = canvas.getContext('2d').getImageData(Math.floor(canvas.width * .4), Math.floor(canvas.height * .6), 1, 1).data;
    assert(pixel[0] > 200 && pixel[1] < 10, 'signature must be visible');
    assert((await textOf(output.bytes))[0].includes('SECRET'), 'source text preserved'); canvas.width = canvas.height = 0;
  });
  await test('redact: opaque pixels, all text layers and original metadata removed', async () => {
    const output = await run('redact-raster', source, { range: '1', rectangles: [{ x: 0, y: 0, width: 100, height: 35 }], scale: 1 });
    assert((await textOf(output.bytes)).every(text => !text), 'no original text layer may survive on any page');
    const doc = await P.PDFDocument.load(output.bytes); assert(!doc.getTitle() && !doc.getSubject(), 'source metadata must be discarded');
    const canvas = await pixels(output.bytes), pixel = canvas.getContext('2d').getImageData(30, 30, 1, 1).data;
    assert(pixel[0] === 0 && pixel[1] === 0 && pixel[2] === 0 && pixel[3] === 255, 'redaction must be opaque black');
    const unselected = await pixels(output.bytes, 1), unselectedPixel = unselected.getContext('2d').getImageData(30, 30, 1, 1).data;
    assert(unselectedPixel[0] > 240, 'range must leave unselected visual content unmasked');
    const raw = new TextDecoder('latin1').decode(output.bytes); assert(!raw.includes('CONFIDENTIAL SOURCE METADATA') && !raw.includes('SECRET ALPHA'), 'original plaintext cannot be included');
    canvas.width = canvas.height = unselected.width = unselected.height = 0;
  });
  await test('compare: identical zero, changed positive, exported metrics transparent', async () => {
    const first = { name: 'A.pdf', bytes: source };
    const identical = (await PDFAdvanced.process({ tool: 'compare', files: [first, { name: 'B.pdf', bytes: source.slice() }], options: { scale: .5, locale: 'en' } }))[0];
    assert(identical.comparisons.length === 4 && identical.comparisons.every(item => item.changedPixels === 0), 'identical must yield zero');
    const changed = await run('edit', source, { kind: 'rectangle', range: '1', x: 20, y: 50, width: 20, height: 20, color: '#ff0000' });
    const compared = (await PDFAdvanced.process({ tool: 'compare', files: [first, { name: 'changed.pdf', bytes: changed.bytes }], options: { scale: .5, locale: 'en' } }))[0];
    assert(compared.comparisons[0].changedPixels > 0 && compared.comparisons.slice(1).every(item => item.changedPixels === 0), 'selected page metrics');
    const doc = await P.PDFDocument.load(compared.bytes), subject = JSON.parse(doc.getSubject());
    assert(subject.comparisons[0].changedPixels === compared.comparisons[0].changedPixels, 'exported Subject JSON must contain metrics');
    assert((await textOf(compared.bytes))[0].includes('Changed pixels'), 'visible caption missing');
    const preview = await PDFTools.thumbnail(compared.bytes, 0, .6); const image = new Image(); image.src = preview.url; await image.decode(); document.getElementById('previews').appendChild(image);
  });
  await test('compare: a missing blank page is a real difference', async () => {
    const one = await P.PDFDocument.create(); one.addPage([100, 100]);
    const two = await P.PDFDocument.create(); two.addPage([100, 100]); two.addPage([100, 100]);
    const output = (await PDFAdvanced.process({ tool: 'compare', files: [{ name: 'one.pdf', bytes: await one.save() }, { name: 'two.pdf', bytes: await two.save() }], options: { locale: 'en' } }))[0];
    assert(output.comparisons[0].changedPixels === 0 && output.comparisons[1].changedPixels === 10000 && output.comparisons[1].missingA, 'missing blank page cannot be called equal');
  });
  await test('extract-text and Markdown: selected source text exported as real UTF-8 files', async () => {
    const txt = await run('extract-text', source, { range: '2' }), md = await run('pdf-markdown', source, { range: '3' });
    const plain = new TextDecoder().decode(txt.bytes), markdown = new TextDecoder().decode(md.bytes);
    assert(txt.name.endsWith('.txt') && txt.mime.startsWith('text/plain') && plain.includes('SECRET ALPHA 90') && !plain.includes('SECRET ALPHA 0'), 'selected TXT contents');
    assert(md.name.endsWith('.md') && markdown.includes('## Page 3') && markdown.includes('SECRET ALPHA 180'), 'Markdown page and text');
  });
  let formBytes;
  await test('forms: public inspection, text/check/dropdown/radio/list filled', async () => {
    const doc = await P.PDFDocument.create(), page = doc.addPage([400, 500]), form = doc.getForm();
    form.createTextField('name').addToPage(page, { x: 20, y: 430, width: 200, height: 30 });
    form.createCheckBox('consent').addToPage(page, { x: 20, y: 380, width: 20, height: 20 });
    const dropdown = form.createDropdown('choice'); dropdown.addOptions(['Alpha', 'Beta']); dropdown.addToPage(page, { x: 20, y: 330, width: 200, height: 25 });
    const radio = form.createRadioGroup('radio'); radio.addOptionToPage('Yes', page, { x: 20, y: 280, width: 20, height: 20 }); radio.addOptionToPage('No', page, { x: 80, y: 280, width: 20, height: 20 });
    const list = form.createOptionList('list'); list.addOptions(['First', 'Second']); list.enableMultiselect(); list.addToPage(page, { x: 20, y: 180, width: 200, height: 60 });
    formBytes = await doc.save(); const info = await PDFAdvanced.inspectForms(formBytes, { locale: 'en' });
    assert(info.length === 5 && info.find(item => item.name === 'choice').options.includes('Beta'), 'public inspection field data');
    const output = await run('forms', formBytes, { formValues: { name: '繁體中文', consent: true, choice: 'Beta', radio: 'No', list: ['First', 'Second'] } });
    const reopened = await P.PDFDocument.load(output.bytes), updated = reopened.getForm();
    assert(updated.getTextField('name').getText() === '繁體中文' && updated.getCheckBox('consent').isChecked(), 'field values');
    assert(updated.getDropdown('choice').getSelected()[0] === 'Beta' && updated.getRadioGroup('radio').getSelected() === 'No' && updated.getOptionList('list').getSelected().length === 2, 'choice values');
    const renderedDoc = await rendered(output.bytes); let fittedSize;
    try {
      const annotations = await (await renderedDoc.getPage(1)).getAnnotations();
      assert(annotations.some(item => item.fieldName === 'name' && item.fieldValue === '繁體中文' && item.hasAppearance), 'updated annotation value and appearance');
      fittedSize = annotations.find(item => item.fieldName === 'name').defaultAppearanceData.fontSize;
    } finally { await renderedDoc.destroy(); }
    const canvas = await pixels(output.bytes), pixelsData = canvas.getContext('2d').getImageData(25, 45, 190, 20).data;
    let ink = 0; for (let offset = 0; offset < pixelsData.length; offset += 4) if (pixelsData[offset] < 150 && pixelsData[offset + 1] < 150 && pixelsData[offset + 2] < 150) ink++;
    assert(ink > 30, 'updated CJK form appearance must be visibly rendered inside the field');
    for (let character = 0; character < 4; character++) {
      const cell = canvas.getContext('2d').getImageData(Math.ceil(22 + character * fittedSize), 43, Math.max(1, Math.floor(fittedSize) - 1), 25).data; let visible = 0;
      for (let offset = 0; offset < cell.length; offset += 4) if (cell[offset] < 170 && cell[offset + 1] < 170 && cell[offset + 2] < 170) visible++;
      assert(visible > 5, 'each CJK glyph must have visible outlines, missing character ' + character);
    }
    const preview = new Image(); preview.src = canvas.toDataURL('image/png'); await preview.decode(); document.getElementById('previews').appendChild(preview); canvas.width = canvas.height = 0;
  });
  await test('forms: flatten removes editable fields but retains visible appearance', async () => {
    const output = await run('forms', formBytes, { formValues: JSON.stringify({ name: 'Flattened name' }), flatten: true });
    const doc = await P.PDFDocument.load(output.bytes); assert(doc.getForm().getFields().length === 0, 'flattened fields');
    assert((await textOf(output.bytes))[0].includes('Flattened name'), 'flattened visible text');
  });
  await test('repair: QPDF restores a missing EOF marker and preserves text', async () => {
    const input = new Uint8Array(await (await fetch('tests/fixtures/advanced-missing-eof.pdf')).arrayBuffer());
    const output = await run('repair', input); const doc = await P.PDFDocument.load(output.bytes);
    assert(doc.getPageCount() > 0 && (await textOf(output.bytes)).join(' ').length > 0, 'repaired document needs actual readable content');
    assert(/%%EOF\s*$/.test(new TextDecoder('latin1').decode(output.bytes)), 'missing EOF must actually be restored');
    const broken = new Uint8Array(await (await fetch('tests/fixtures/advanced-bad-xref.pdf')).arrayBuffer());
    let rejected = false; try { await run('repair', broken); } catch (_) { rejected = true; }
    assert(rejected, 'unrecoverable damaged xref must not return a false success');
  });
  await test('validation: out-of-page placement and unknown form field reject', async () => {
    let rejected = 0;
    try { await run('crop', source, { left: 1000 }); } catch (_) { rejected++; }
    try { await run('sign', source, { signatureBytes: signature, x: 95, width: 20 }); } catch (_) { rejected++; }
    try { await run('forms', formBytes, { formValues: { missing: 'x' } }); } catch (_) { rejected++; }
    assert(rejected === 3, 'invalid configurations cannot report success');
  });
  await test('cancellation: preflight and active rendering produce AbortError', async () => {
    let rejected = 0; const pre = new AbortController(); pre.abort();
    try { await run('compress', source, {}, { signal: pre.signal }); } catch (error) { if (error.name === 'AbortError') rejected++; }
    const active = new AbortController();
    try { await run('redact-raster', source, {}, { signal: active.signal, onProgress: progress => { if (progress.current === 1) active.abort(); } }); } catch (error) { if (error.name === 'AbortError') rejected++; }
    assert(rejected === 2, 'both cancellations rejected');
  });
  await test('core watermark regression: all four CJK glyph outlines are visible', async () => {
    const doc = await P.PDFDocument.create(); doc.addPage([400, 400]);
    const output = (await PDFTools.process({ tool: 'watermark', files: [{ name: 'blank.pdf', bytes: await doc.save() }], options: { text: '繁體中文', size: 32, angle: 0, opacity: 1, position: 'center' } }))[0];
    const canvas = await pixels(output.bytes);
    for (let character = 0; character < 4; character++) {
      const cell = canvas.getContext('2d').getImageData(136 + character * 32, 174, 31, 36).data; let ink = 0;
      for (let offset = 0; offset < cell.length; offset += 4) if (cell[offset] < 200 && cell[offset + 1] < 200 && cell[offset + 2] < 200) ink++;
      assert(ink > 10, 'watermark glyph outline missing at position ' + character);
    }
    const image = new Image(); image.src = canvas.toDataURL('image/png'); await image.decode(); document.getElementById('previews').appendChild(image); canvas.width = canvas.height = 0;
  });
  await test('static font: mixed CJK, Latin and digits remain searchable in overlays and flattened forms', async () => {
    const blank = await P.PDFDocument.create(); blank.addPage([500, 500]); const data = await blank.save();
    const phrase = '繁體中文 2026 ABC123';
    const watermarked = (await PDFTools.process({tool:'watermark',files:[{name:'font.pdf',bytes:data}],options:{text:phrase,size:24,angle:0,opacity:1,position:'center'}}))[0];
    assert((await textOf(watermarked.bytes)).join(' ').includes(phrase), 'watermark Unicode mapping corrupted mixed digits');
    const numbered = (await PDFTools.process({tool:'page-numbers',files:[{name:'font.pdf',bytes:data}],options:{format:'頁 {page}／{total} 2026',size:14,start:1,position:'bottom-center'}}))[0];
    assert((await textOf(numbered.bytes)).join(' ').includes('頁 1／1 2026'), 'page number Unicode mapping corrupted digits');
    const edited = await run('edit',data,{text:phrase,fontSize:22,x:5,y:10,width:90,height:20});
    assert((await textOf(edited.bytes)).join(' ').includes(phrase), 'edit Unicode mapping corrupted digits');
    const filled = await run('forms',formBytes,{formValues:{name:'中文2026ABC123'},flatten:true});
    assert((await textOf(filled.bytes)).join(' ').includes('中文2026ABC123'), 'flattened field Unicode mapping corrupted digits');
    for(const result of [watermarked,numbered,edited,filled])assert(result.bytes.length<300000,'static font was not subset into a compact PDF');
  });
  await test('input buffers remain intact after all engines', async () => {
    assert(source.length === sourceCopy.length && source.every((value, index) => value === sourceCopy[index]), 'source PDF bytes were mutated or detached');
  });
  window.__ADVANCED_DONE__ = true;
  const passed = results.filter(item => item.pass).length;
  output.textContent += '\n\n' + passed + '/' + results.length + ' checks passed.';
  document.title = passed === results.length ? 'PASS — PDF 進階引擎驗證' : 'FAIL — PDF 進階引擎驗證';
})().catch(error => {
  window.__ADVANCED_DONE__ = true;
  window.__ADVANCED_RESULTS__ = [{ name: 'harness', pass: false, error: error.stack || String(error) }];
  document.getElementById('results').textContent = error.stack || String(error);
});
