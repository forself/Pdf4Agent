/* One QPDF instance per request; termination also clears the virtual filesystem and secrets. */
'use strict';
self.onmessage = async function (event) {
  const { tool, bytes, password, ownerPassword } = event.data;
  const lines = [];
  // Emscripten's bundled loader writes through console rather than print callbacks.
  // Keep diagnostics inside this disposable worker; never log password arguments.
  const capture = (...parts) => { if (lines.length < 60) lines.push(parts.map(String).join(' ')); };
  console.log = capture; console.error = capture;
  let qpdf;
  const progress = (current, message) => self.postMessage({ type: 'progress', progress: { current, total: 4, message } });
  try {
    const embedded = self.location.protocol === 'blob:' && event.data.wasm instanceof Blob;
    if (!embedded) importScripts('../vendor/qpdf/qpdf.js');
    const wasmURL = embedded ? URL.createObjectURL(event.data.wasm) : new URL('../vendor/qpdf/qpdf.wasm', self.location.href).href;
    qpdf = await Module({ noInitialRun: true, locateFile: () => wasmURL });
    progress(1, '正在讀取 PDF…');
    qpdf.FS.writeFile('/input.pdf', new Uint8Array(bytes));
    let owner = ownerPassword;
    if (tool === 'encrypt' && !owner) {
      const random = crypto.getRandomValues(new Uint8Array(32));
      owner = Array.from(random, value => value.toString(16).padStart(2, '0')).join('');
    }
    let args;
    switch (tool) {
      case 'optimize':
        // Recompress Flate streams without resampling images or converting to JPEG.
        args = ['/input.pdf', '--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9', '/output.pdf'];
        progress(2, '正在壓縮 PDF 結構…');
        break;
      case 'repair':
        args = ['/input.pdf','--object-streams=generate','/output.pdf'];
        progress(2, '正在修復 PDF 結構…');
        break;
      case 'encrypt':
        args = ['/input.pdf', '--encrypt', '--user-password=' + password, '--owner-password=' + owner, '--bits=256', '--', '/output.pdf'];
        progress(2, '正在使用 AES-256 加密…');
        break;
      case 'decrypt':
        args = ['--password=' + password, '--decrypt', '/input.pdf', '/output.pdf'];
        progress(2, '正在以提供的密碼解密…');
        break;
      default: throw Error('Unknown QPDF operation');
    }
    let code;
    try { code = qpdf.callMain(args); }
    catch (error) { code = Number.isInteger(error.status) ? error.status : 2; }
    if (code !== 0 && (code !== 3 || tool === 'optimize')) {
      const details = lines.join('\n');
      if (/invalid password|incorrect password|password is incorrect/i.test(details)) throw new Error(tool === 'decrypt' ? '密碼不正確，無法解密此 PDF。' : '此 PDF 已有密碼保護，請先使用解密工具處理。');
      throw new Error(tool==='repair'?'PDF 修復失敗：此檔案無法由本機引擎恢復。':'PDF 加解密失敗：檔案可能損壞、不相容，或記憶體不足。');
    }
    progress(3, '正在產生結果檔案…');
    const output = qpdf.FS.readFile('/output.pdf');
    if (!output.length) throw new Error('加解密結果為空白，請確認原始 PDF。');
    // Clear the transferred input and unlink files; termination releases the whole WASM heap.
    // Avoid another input-sized allocation on memory-constrained phones.
    new Uint8Array(bytes).fill(0);
    try { qpdf.FS.unlink('/input.pdf'); qpdf.FS.unlink('/output.pdf'); } catch (_) { /* worker termination clears all memory */ }
    progress(4, '處理完成。');
    self.postMessage({ type: 'result', bytes: output.buffer }, [output.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error && /^(密碼不正確|此 PDF 已有密碼保護|PDF 加解密失敗|PDF 修復失敗|加解密結果)/.test(error.message) ? error.message : '無法啟動離線加解密引擎，請確認本機資源完整且瀏覽器支援 WebAssembly。' });
  }
};
