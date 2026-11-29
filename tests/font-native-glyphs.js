async (page) => {
  const warnings = []; let active = '';
  page.on('console', message => { if (message.text().startsWith('FONT_CASE:')) active = message.text().slice(10); else if (message.type() === 'warning' || message.type() === 'error') warnings.push({ case: active, message: message.text() }); });
  const output = await page.evaluate(async () => {
    const p = PDFLib, source = await p.PDFDocument.create();
    for (const angle of [0, 90, 180, 270]) { const page = source.addPage([300, 400]); page.setCropBox(10, 20, 280, 360); page.setRotation(p.degrees(angle)); page.drawText('SECRET ALPHA ' + angle, { x: 25, y: 325, size: 18 }); }
    const bytes = await source.save(), results = [];
    const pdfjs = await import('/vendor/pdfjs/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.mjs';
    for (const phrase of ['繁體中文・日本語', '繁體中文 2026 ABC123', '頁 1／1 2026']) {
      console.log('FONT_CASE:' + phrase);
      const [result] = await PDFAdvanced.process({ tool: 'edit', files: [{ name: 'source.pdf', bytes }], options: { kind: 'text', range: '2', text: phrase, x: 10, y: 30, width: 80, height: 40, fontSize: 20 } });
      const doc = await pdfjs.getDocument({ data: result.bytes.slice(), isEvalSupported: false }).promise;
      try { const sheet = await doc.getPage(2), viewport = sheet.getViewport({ scale: 1.5 }), canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height); await sheet.render({ canvasContext: canvas.getContext('2d'), viewport }).promise; results.push({ phrase, bytes: result.bytes.length, text: (await sheet.getTextContent()).items.map(item => item.str).join(' '), url: URL.createObjectURL(new Blob([result.bytes], { type: result.mime })) }); }
      finally { await doc.destroy(); }
    }
    return results;
  });
  for (let index = 0; index < output.length; index++) { const event = page.waitForEvent('download'); await page.evaluate(({ url, index }) => { const a = document.createElement('a'); a.href = url; a.download = 'glyph-case-' + index + '.pdf'; a.click(); }, { url: output[index].url, index }); await (await event).saveAs('output/font-probe/glyph-case-' + index + '.pdf'); delete output[index].url; }
  if (warnings.length || output.some(item => !item.text.includes(item.phrase))) throw Error('Font glyph regression: ' + JSON.stringify({ output, warnings }));
  const report = { pass: true, output, warnings }, event = page.waitForEvent('download');
  await page.evaluate(value => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })); a.download = 'font-glyph-report.json'; a.click(); }, report);
  await (await event).saveAs('tests/font-glyph-verification-report.json'); return report;
}
