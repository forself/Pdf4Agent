async (page) => {
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!/^(data:|blob:)/.test(request.url())) requests.push(request.url()); });
  await page.context().route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const report = await page.evaluate(async () => {
    const assert = (value, message) => { if (!value) throw Error(message); };
    if (!window.PDFOCR) await new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = '/js/pdf-ocr.js'; script.onload = resolve; script.onerror = reject; document.head.append(script); });
    const pdfjs = await import('/vendor/pdfjs/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.mjs';
    const source = await PDFLib.PDFDocument.create(), canvas = document.createElement('canvas');
    canvas.width = 1600; canvas.height = 420;
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000'; context.font = 'bold 78px Arial'; context.fillText('OFFLINE OCR TEST 2026', 90, 180); context.font = '48px Arial'; context.fillText('Searchable PDF stays on this device.', 90, 300);
    const image = await source.embedPng(canvas.toDataURL('image/png')); source.addPage([800, 210]).drawImage(image, { x: 0, y: 0, width: 800, height: 210 });
    const input = await source.save(), checks = [], timings = [], outputs = [];
    const inspect = async bytes => { const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; try { const page = await doc.getPage(1); return { count: doc.numPages, size: [page.view[2], page.view[3]], text: (await page.getTextContent()).items.map(item => item.str).join(' ') }; } finally { await doc.destroy(); } };
    const render = async bytes => { const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; try { const page = await doc.getPage(1), view = page.getViewport({ scale: 2 }), canvas = document.createElement('canvas'); canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height); const context = canvas.getContext('2d', { willReadFrequently: true }); await page.render({ canvasContext: context, viewport: view }).promise; return context.getImageData(0, 0, canvas.width, canvas.height).data; } finally { await doc.destroy(); } };
    const initial = await inspect(input); assert(!initial.text.trim(), 'Fixture has text before OCR'); checks.push({ name: 'image-only-source', pass: true });
    const originalPixels = await render(input);
    for (const language of ['eng', 'chi_tra', 'jpn']) {
      const started = performance.now(), progress = [];
      const result = await PDFOCR.process({ tool: 'ocr', files: [{ bytes: input, name: 'scan.pdf' }], options: { language, locale: 'en', scale: 2, outputName: 'OCR-' + language }, onProgress: value => progress.push(value.current) });
      timings.push({ language, milliseconds: Math.round(performance.now() - started) });
      assert(result.length === 1 && result[0].mime === 'application/pdf' && result[0].name === 'OCR-' + language + '.pdf', language + ': output contract');
      const output = await inspect(result[0].bytes); assert(output.count === 1, language + ': page count'); assert(output.size[0] === 800 && output.size[1] === 210, language + ': original geometry');
      const pixels = await render(result[0].bytes); let difference = 0;
      assert(pixels.length === originalPixels.length, language + ': rendered dimensions');
      for (let index = 0; index < pixels.length; index += 4) difference += Math.abs(pixels[index] - originalPixels[index]) + Math.abs(pixels[index + 1] - originalPixels[index + 1]) + Math.abs(pixels[index + 2] - originalPixels[index + 2]);
      const meanPixelDifference = difference / (pixels.length / 4 * 3); assert(meanPixelDifference < 8, language + ': source appearance changed (' + meanPixelDifference + ')');
      assert(/OFFLINE\s+OCR\s+TEST\s+2026/i.test(output.text), language + ': text missing: ' + output.text);
      assert(progress[0] === 0 && progress.at(-1) === 1 && progress.every((value, index) => index === 0 || value >= progress[index - 1]), language + ': progress');
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', result[0].bytes))).map(n => n.toString(16).padStart(2, '0')).join('');
      const url = URL.createObjectURL(new Blob([result[0].bytes], { type: result[0].mime })); outputs.push({ language, url, name: result[0].name, bytes: result[0].bytes.length, hash, text: output.text, meanPixelDifference });
      checks.push({ name: language + '-searchable-geometry-output', pass: true });
    }
    const controller = new AbortController(); controller.abort();
    try { await PDFOCR.process({ files: [{ bytes: input, name: 'scan.pdf' }], signal: controller.signal }); throw Error('Aborted OCR returned a result'); }
    catch (error) { assert(error.name === 'AbortError', 'Cancellation contract'); checks.push({ name: 'abort-before-start', pass: true }); }
    const active = new AbortController(); let enteredOCR = false;
    try { await PDFOCR.process({ files: [{ bytes: input, name: 'scan.pdf' }], options: { language: 'eng' }, signal: active.signal, onProgress: value => { if (value.current >= 0.12) { enteredOCR = true; active.abort(); } } }); throw Error('Active cancellation returned a result'); }
    catch (error) { assert(enteredOCR && error.name === 'AbortError', 'Active cancellation contract'); checks.push({ name: 'abort-active-worker', pass: true }); }
    const twoPages = await PDFLib.PDFDocument.load(input); const [copied] = await twoPages.copyPages(twoPages, [0]); copied.scale(0.75, 0.75); twoPages.addPage(copied);
    const result = await PDFOCR.process({ files: [{ bytes: await twoPages.save(), name: 'two-pages.pdf' }], options: { language: 'eng' } });
    const multiple = await pdfjs.getDocument({ data: result[0].bytes.slice(), isEvalSupported: false }).promise;
    try { assert(multiple.numPages === 2, 'Multipage output lost a page'); for (let number = 1; number <= 2; number++) { const page = await multiple.getPage(number); assert(/OFFLINE\s+OCR\s+TEST/.test((await page.getTextContent()).items.map(item => item.str).join(' ')), 'Missing OCR text on page ' + number); const size = number === 1 ? [800, 210] : [600, 157.5]; assert(page.view[2] === size[0] && page.view[3] === size[1], 'Multipage geometry changed on page ' + number); } checks.push({ name: 'two-page-searchable-output-distinct-sizes', pass: true }); } finally { await multiple.destroy(); }
    const font = new FontFace('OCRFixture', 'url(/fonts/NotoSansTC-Regular.otf)'); await font.load(); document.fonts.add(font);
    const characterRecognition = [];
    function editDistance(first, second) { const row = Array.from({ length: second.length + 1 }, (_, index) => index); for (let i = 1; i <= first.length; i++) { let prior = row[0]; row[0] = i; for (let j = 1; j <= second.length; j++) { const saved = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prior + (first[i - 1] === second[j - 1] ? 0 : 1)); prior = saved; } } return row[second.length]; }
    for (const [language, text] of [['chi_tra', '繁體中文離線文件測試'], ['jpn', '日本語の文字認識テスト']]) {
      context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.fillStyle = '#000'; context.font = '76px OCRFixture'; context.fillText(text, 90, 230);
      const source = await PDFLib.PDFDocument.create(), image = await source.embedPng(canvas.toDataURL('image/png')); source.addPage([800, 210]).drawImage(image, { x: 0, y: 0, width: 800, height: 210 });
      const input = await source.save();
      const auto = await PDFOCR.process({ files: [{ bytes: input, name: 'scan-' + language + '.pdf' }], options: { language, layout: 'auto', scale: 2 } });
      const autoRecognized = (await inspect(auto[0].bytes)).text.replace(/\s+/g, '');
      const output = await PDFOCR.process({ files: [{ bytes: input, name: 'scan-' + language + '.pdf' }], options: { language, layout: 'line', scale: 2 } });
      const recognized = (await inspect(output[0].bytes)).text.replace(/\s+/g, ''); const distance = editDistance(text, recognized), errorRate = distance / text.length;
      characterRecognition.push({ language, source: text, auto: { recognized: autoRecognized, editDistance: editDistance(text, autoRecognized), characterErrorRate: editDistance(text, autoRecognized) / text.length }, line: { recognized, editDistance: distance, characters: text.length, characterErrorRate: errorRate }, limitation: 'A clean synthetic scan fixture; this is not a general document accuracy benchmark. Auto segmentation and recognition can misread or omit characters.' });
      assert(errorRate <= 0.3 && /[\u3400-\u9fff]/.test(recognized), language + ': CJK recognition poor: ' + recognized);
      checks.push({ name: language + '-actual-CJK-characters', pass: true });
      const url = URL.createObjectURL(new Blob([output[0].bytes], { type: output[0].mime })); outputs.push({ language, url, name: 'OCR-' + language + '-characters.pdf', bytes: output[0].bytes.length, text: recognized });
    }
    return { suite: 'offline-ocr-three-local-fast-models', checks, timings, outputs, characterRecognition };
  });
  for (const output of report.outputs) {
    const pending = page.waitForEvent('download');
    await page.evaluate(output => { const link = document.createElement('a'); link.href = output.url; link.download = output.name; document.body.append(link); link.click(); link.remove(); }, output);
    const download = await pending; output.path = 'output/playwright/ocr-engine/' + output.name; await download.saveAs(output.path);
    await page.evaluate(url => URL.revokeObjectURL(url), output.url); delete output.url;
  }
  report.errors = errors; report.externalRequests = requests.filter(url => !url.startsWith('http://127.0.0.1:8080/')); report.runtimeRequests = requests;
  if (errors.length || report.externalRequests.length) throw Error(JSON.stringify({ errors, externalRequests: report.externalRequests }));
  const pending = page.waitForEvent('download');
  await page.evaluate(value => { const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })), link = document.createElement('a'); link.href = url; link.download = 'ocr-engine-report.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, report);
  await (await pending).saveAs('output/playwright/ocr-engine/report.json');
  return report;
}
