/* PDF encryption runs in a disposable, local Web Worker. Passwords are never persisted. */
(function (global) {
  'use strict';
  const scriptURL = document.currentScript.src;
  function abortError() { return new DOMException('已取消處理。', 'AbortError'); }
  function stem(name) { return String(name || 'document').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document'; }
  function outputName(value) { return (String(value).replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document') + '.pdf'; }
  function checkedPassword(value, label, required) {
    const password = String(value == null ? '' : value);
    if (required && !password.length) throw new Error('請輸入' + label + '。');
    if (password.includes('\0')) throw new Error(label + '不可包含空字元。');
    if (new TextEncoder().encode(password).length > 127) throw new Error(label + '不可超過 127 個 UTF-8 位元組（繁體中文字通常每字 3 位元組）。');
    return password;
  }
  async function process({ tool, files = [], options = {}, onProgress, signal }) {
    if (signal && signal.aborted) throw abortError();
    if (!['encrypt', 'decrypt', 'repair', 'optimize'].includes(tool)) throw new Error('未知的 PDF 密碼工具。');
    if (files.length !== 1) throw new Error('一次請選取一份 PDF。');
    if (!global.Worker || !global.WebAssembly) throw new Error('此瀏覽器不支援離線加解密，請使用支援 Web Worker 與 WebAssembly 的近期瀏覽器。');
    // An empty user password is valid for owner-only protected PDFs. This is one
    // supplied value, never a password search or a retry with guessed values.
    const keyed = tool === 'encrypt' || tool === 'decrypt';
    const password = keyed ? checkedPassword(options.password, tool === 'encrypt' ? '開啟密碼' : '原始密碼', tool === 'encrypt') : '';
    const ownerPassword = keyed ? checkedPassword(options.ownerPassword, '擁有者密碼', false) : '';
    const permissions = tool === 'encrypt' ? { print: options.allowPrint, modify: options.allowModify, extract: options.allowCopy == null || options.allowCopy === true || options.allowCopy === 'true' ? 'y' : 'n' } : {};
    const optimize = { linearize: options.linearize === true || options.linearize === 'true' };
    const value = files[0].bytes;
    const input = value instanceof Uint8Array ? value.slice() : value instanceof ArrayBuffer ? new Uint8Array(value.slice(0)) : null;
    if (!input || !input.length) throw new Error('檔案沒有可處理的資料。');
    if (onProgress) onProgress({ current: 0, total: 4, message: '正在啟動本機加解密引擎…' });
    const name = options.outputName ? outputName(options.outputName) : stem(files[0].name) + (tool==='repair'?'_repaired.pdf':tool==='optimize'?'_optimized.pdf':tool === 'encrypt' ? '_已加密.pdf' : '_已解密.pdf');
    const originalSize = input.length, original = tool === 'optimize' ? input.slice() : null;
    const assets = global.Pdf4AgentAssets;
    if (assets) await assets.prepare('qpdf');
    if (signal?.aborted) throw abortError();
    return new Promise((resolve, reject) => {
      let worker;
      const cleanup = () => { if (signal) signal.removeEventListener('abort', cancel); if (worker) worker.terminate(); };
      const cancel = () => { cleanup(); reject(abortError()); };
      try {
        worker = new Worker(assets ? global.Pdf4AgentFileEngines.qpdfWorker() : new URL('security-worker.js', scriptURL));
        if (signal) { signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) { cancel(); return; } }
        worker.onmessage = event => {
          const message = event.data;
          if (message.type === 'progress') { if (onProgress) onProgress(message.progress); return; }
          cleanup();
          if (message.type === 'result') {
            const output = new Uint8Array(message.bytes);
            if (tool !== 'optimize') { resolve([{ name, bytes: output, mime: 'application/pdf' }]); return; }
            // Lossless only. When nothing got smaller (and no fast web view was asked for), keep the original.
            const keep = output.length >= originalSize && !optimize.linearize, finalBytes = keep ? original : output;
            const lang = String(options.locale || options.language || 'zh-TW'), ja = lang.startsWith('ja'), en = lang.startsWith('en');
            const kb = value => (value / 1024).toFixed(1) + ' KB';
            const warning = keep
              ? (ja ? `無損最適化ではサイズが減らなかったため、元のファイルを返しました（${kb(originalSize)}）。画像の圧縮には「圧縮」ツールを使ってください。` : en ? `Lossless optimization did not reduce the size, so the original was returned (${kb(originalSize)}). Use the Compress tool to shrink images.` : `無損最佳化未能縮小檔案，已保留原檔（${kb(originalSize)}）。若要壓縮圖片，請使用「壓縮」工具。`)
              : (ja ? `${kb(originalSize)} → ${kb(output.length)}（画質は変わりません）` : en ? `${kb(originalSize)} → ${kb(output.length)} (no quality change)` : `${kb(originalSize)} → ${kb(output.length)}（畫質不變）`);
            resolve([{ name, bytes: finalBytes, mime: 'application/pdf', warnings: [warning], report: { originalBytes: originalSize, outputBytes: finalBytes.length, linearized: optimize.linearize, keptOriginal: keep } }]);
            return;
          }
          else reject(new Error(message.message || 'PDF 加解密失敗，請確認檔案與密碼。'));
        };
        worker.onerror = event => { event.preventDefault(); cleanup(); reject(new Error('離線加解密元件無法執行。請確認瀏覽器支援 WebAssembly，且 qpdf.js 與 qpdf.wasm 已完整打包。')); };
        const wasm = assets ? new Blob([assets.bytes('vendor/qpdf/qpdf.wasm')], {type:'application/wasm'}) : null;
        worker.postMessage({ tool, bytes: input.buffer, password, ownerPassword, permissions, optimize, wasm }, [input.buffer]);
      } catch (error) { cleanup(); reject(error); }
    });
  }
  global.PDFSecurity = Object.freeze({ process });
})(window);
