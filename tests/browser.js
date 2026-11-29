(async () => {
  'use strict';
  const results = window.__TEST_RESULTS__ = [];
  const output = document.getElementById('results');
  function assert(value, message) { if (!value) throw new Error(message); }
  async function test(name, run) {
    try { await run(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.stack || String(error) }); }
    output.textContent = results.map(r => (r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.error ? '\n' + r.error : '')).join('\n');
  }
  async function image(type, width, height) {
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = 'white'; ctx.fillRect(0, 0, width, height); }
    ctx.fillStyle = '#008d74'; ctx.fillRect(0, 0, width / 2, height);
    ctx.fillStyle = '#fba980'; ctx.fillRect(width / 2, 0, width / 2, height / 2);
    const blob = await new Promise(resolve => c.toBlob(resolve, type, 0.9));
    return { name: type === 'image/png' ? 'transparent.png' : 'photo.jpg', type, bytes: new Uint8Array(await blob.arrayBuffer()) };
  }
  async function load(result) { return PDFLib.PDFDocument.load(result.bytes); }
  let source;
  await test('PNG 與 JPG 混合轉 A4 PDF', async () => {
    const files = [await image('image/png', 80, 100), await image('image/jpeg', 120, 60)];
    const outputs = await PDFTools.process({ tool: 'images', files, options: { paper: 'A4', orientation: 'portrait', margin: 20, fit: 'contain' } });
    source = outputs[0];
    const doc = await load(source);
    assert(doc.getPageCount() === 2, 'two image pages expected');
    assert(Math.abs(doc.getPage(0).getWidth() - 595.28) < 1, 'A4 width expected');
    assert(doc.getPage(0).getHeight() > doc.getPage(0).getWidth(), 'portrait expected');
  });
  await test('JPG 轉橫向 Letter，填滿裁切', async () => {
    const outputs = await PDFTools.process({ tool: 'images', files: [await image('image/jpeg', 120, 60)], options: { paper: 'Letter', orientation: 'landscape', fit: 'cover', margin: 10 } });
    const doc = await load(outputs[0]);
    assert(Math.round(doc.getPage(0).getWidth()) === 792, 'landscape Letter width');
    assert(Math.round(doc.getPage(0).getHeight()) === 612, 'landscape Letter height');
  });
  await test('PDF 轉 PNG，指定第 2 頁並驗證檔案格式', async () => {
    assert(source, 'source PDF required');
    const outputs = await PDFTools.process({ tool: 'pdf-images', files: [{ ...source, type: 'application/pdf' }], options: { range: '2', format: 'png', scale: 1 } });
    assert(outputs.length === 1, 'one selected page expected');
    assert(outputs[0].mime === 'image/png', 'PNG MIME expected');
    assert(Array.from(outputs[0].bytes.slice(0, 8)).join(',') === '137,80,78,71,13,10,26,10', 'PNG signature expected');
    const bitmap = await createImageBitmap(new Blob([outputs[0].bytes], { type: 'image/png' }));
    assert(bitmap.width > 500 && bitmap.height > 800, 'rendered A4 dimensions'); bitmap.close();
  });
  await test('PDF 轉 JPG，全部頁面並驗證檔案格式', async () => {
    assert(source, 'source PDF required');
    const outputs = await PDFTools.process({ tool: 'pdf-images', files: [{ ...source, type: 'application/pdf' }], options: { format: 'jpeg', scale: 0.5, quality: 0.8 } });
    assert(outputs.length === 2, 'two pages expected');
    for (const o of outputs) assert(o.bytes[0] === 255 && o.bytes[1] === 216, 'JPEG signature');
  });
  await test('縮圖預覽：由 PDF.js 渲染並可顯示', async () => {
    assert(source, 'source PDF required');
    const preview = await PDFTools.thumbnail(source.bytes, 0, 0.3);
    assert(preview.url && preview.width > 0 && preview.height > 0, 'thumbnail dimensions expected');
    const img = new Image(); img.src = preview.url; await img.decode();
    document.getElementById('previews').appendChild(img);
  });
  await test('繁體中文浮水印：本機字型嵌入並成功渲染', async () => {
    assert(source, 'source PDF required');
    const outputs = await PDFTools.process({ tool: 'watermark', files: [{ ...source, type: 'application/pdf' }], options: { text: '內部文件・測試', size: 28, opacity: 0.3, angle: -30 } });
    assert((await load(outputs[0])).getPageCount() === 2, 'page count preserved');
    const preview = await PDFTools.thumbnail(outputs[0].bytes, 0, 0.3);
    const img = new Image(); img.src = preview.url; await img.decode();
    document.getElementById('previews').appendChild(img);
  });
  await test('ZIP 打包：輸出內容可完整讀回', async () => {
    assert(source, 'source PDF required');
    const zip = new JSZip(); zip.file('文件.pdf', source.bytes);
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const reopened = await JSZip.loadAsync(bytes);
    const pdf = await reopened.file('文件.pdf').async('uint8array');
    assert((await PDFLib.PDFDocument.load(pdf)).getPageCount() === 2, 'ZIP round trip PDF');
  });
  let plainSecurity, encryptedSecurity;
  const securityPassword = '離線測試密碼 2026';
  await test('PDF 加密：QPDF AES-256 輸出需要密碼', async () => {
    const doc = await PDFLib.PDFDocument.create();
    doc.addPage([320, 440]).drawText('SECURITY TEST', { x: 30, y: 350, size: 20 });
    doc.addPage([430, 550]).drawText('SECOND PAGE', { x: 30, y: 450, size: 20 });
    plainSecurity = new Uint8Array(await doc.save());
    const outputs = await PDFSecurity.process({ tool: 'encrypt', files: [{ name: 'security.pdf', bytes: plainSecurity }], options: { password: securityPassword, outputName: '保護文件.v1' } });
    assert(outputs.length === 1 && outputs[0].mime === 'application/pdf', 'one PDF output');
    assert(outputs[0].name === '保護文件.v1.pdf', 'custom filename must preserve a version-like suffix');
    encryptedSecurity = outputs[0];
    assert(plainSecurity.byteLength > 0 && plainSecurity[0] === 37, 'source buffer must remain available after worker transfer');
    const raw = new TextDecoder('latin1').decode(encryptedSecurity.bytes);
    assert(/\/Filter\s*\/Standard/.test(raw) && /\/Length\s+256\b/.test(raw) && /\/R\s+6\b/.test(raw), 'AES-256 encryption dictionary expected');
    let rejected = false;
    try { await PDFLib.PDFDocument.load(encryptedSecurity.bytes); }
    catch (error) { rejected = /encrypt/i.test(error.name + error.message); }
    assert(rejected, 'PDF must have a real encryption dictionary, not only an extension change');
    const pdfjs = await import('../vendor/pdfjs/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', location.href).href;
    const task = pdfjs.getDocument({ data: encryptedSecurity.bytes.slice(), password: securityPassword, isEvalSupported: false });
    let opened;
    try {
      opened = await task.promise;
      assert(opened.numPages === 2, 'correct password opens both pages');
      const content = await (await opened.getPage(1)).getTextContent();
      assert(content.items.some(item => item.str.includes('SECURITY TEST')), 'original text preserved');
    } finally { if (opened) await opened.destroy(); else await task.destroy(); }
  });
  await test('PDF 解密：錯誤密碼會拒絕且不產生假成功結果', async () => {
    assert(encryptedSecurity, 'encrypted source required');
    let rejected = false;
    try { await PDFSecurity.process({ tool: 'decrypt', files: [{ name: 'encrypted.pdf', bytes: encryptedSecurity.bytes }], options: { password: 'definitely-wrong-password' } }); }
    catch (error) { rejected = /密碼|password/i.test(error.message); }
    assert(rejected, 'wrong password must produce a clear error');
  });
  await test('PDF 解密：正確密碼還原成無密碼 PDF，保留順序與內容', async () => {
    assert(encryptedSecurity, 'encrypted source required');
    const outputs = await PDFSecurity.process({ tool: 'decrypt', files: [{ name: 'encrypted.pdf', bytes: encryptedSecurity.bytes }], options: { password: securityPassword } });
    const doc = await PDFLib.PDFDocument.load(outputs[0].bytes);
    assert(doc.getPageCount() === 2, 'both pages preserved');
    assert(Math.round(doc.getPage(0).getWidth()) === 320 && Math.round(doc.getPage(1).getWidth()) === 430, 'page order preserved');
    const pdfjs = await import('../vendor/pdfjs/pdf.mjs');
    const task = pdfjs.getDocument({ data: outputs[0].bytes.slice(), isEvalSupported: false });
    let opened;
    try {
      opened = await task.promise;
      const text = await (await opened.getPage(2)).getTextContent();
      assert(text.items.some(item => item.str.includes('SECOND PAGE')), 'decrypted page text intact');
    } finally { if (opened) await opened.destroy(); else await task.destroy(); }
  });
  await test('PDF 密碼工具：取消時中止運算', async () => {
    assert(plainSecurity, 'plain source required');
    const controller = new AbortController(); controller.abort();
    let rejected = false;
    try { await PDFSecurity.process({ tool: 'encrypt', files: [{ name: 'plain.pdf', bytes: plainSecurity }], options: { password: securityPassword }, signal: controller.signal }); }
    catch (error) { rejected = error.name === 'AbortError'; }
    assert(rejected, 'aborted job must not return encrypted output');
    const active = new AbortController();
    rejected = false;
    try {
      await PDFSecurity.process({ tool: 'encrypt', files: [{ name: 'plain.pdf', bytes: plainSecurity }], options: { password: securityPassword }, signal: active.signal,
        onProgress: progress => { if (progress.current === 1) active.abort(); } });
    } catch (error) { rejected = error.name === 'AbortError'; }
    assert(rejected, 'worker must stop when cancelled during startup');
  });
  await test('僅擁有者加密 PDF：接受明確提供的空開啟密碼', async () => {
    const response = await fetch('tests/fixtures/owner-only.pdf');
    assert(response.ok, 'owner-only fixture must be bundled');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const outputs = await PDFSecurity.process({ tool: 'decrypt', files: [{ name: 'owner-only.pdf', bytes }], options: { password: '', outputName: '解密文件.v1' } });
    assert(outputs[0].name === '解密文件.v1.pdf', 'decrypt output name preserves dot suffix');
    const doc = await PDFLib.PDFDocument.load(outputs[0].bytes);
    assert(doc.getPageCount() === 3, 'all owner-only fixture pages remain');
  });
  window.__TEST_DONE__ = true;
  const passed = results.filter(r => r.pass).length;
  output.textContent += `\n\n${passed}/${results.length} checks passed.`;
  document.title = passed === results.length ? 'PASS — 離線瀏覽器驗證' : 'FAIL — 離線瀏覽器驗證';
})().catch(error => {
  window.__TEST_DONE__ = true;
  window.__TEST_RESULTS__ = [{ name: 'harness', pass: false, error: String(error.stack || error) }];
  document.getElementById('results').textContent = String(error.stack || error);
});
