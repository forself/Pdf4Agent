// Only load the user-selected, pinned UVDoc release. No network fallback.
(() => {
  'use strict';
  const bytes = 29412653;
  const sha256 = '9582b0eaa3ae558bd2221f9cabd645f3a4dc10a08914599bbc2fa1db98a099ee';
  const modelBytes = 31684150;
  const modelSha256 = '54cab30dc2cf347b4f3d6971c833b1c3d84f5ef17280f1f6d15796bff20e63d6';
  const invalid = () => Object.assign(Error('Invalid UVDoc pack'), {code:'UV_PACK_INVALID'});
  const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    v => v.toString(16).padStart(2,'0')).join('');

  // Incremental inflation avoids a second model-sized output allocation. Stop
  // the stream promptly when switching tools or cancelling a pending load.
  function extract(entry, signal, progress) {
    signal?.throwIfAborted();
    return new Promise((resolve,reject) => {
      const stream = entry.internalStream('uint8array');
      const model = new Uint8Array(modelBytes);
      let offset = 0, percent = -1, done = false;
      const finish = (fn,value) => {
        if (done) return;
        done = true;
        stream.pause();
        signal?.removeEventListener('abort',abort);
        fn(value);
      };
      const abort = () => finish(reject,signal.reason);
      signal?.addEventListener('abort',abort,{once:true});
      stream.on('data',chunk => {
        if (done) return;
        if (chunk.length > model.length - offset) return finish(reject,invalid());
        model.set(chunk,offset);
        offset += chunk.length;
        const pct = Math.floor(100 * offset / model.length);
        if (pct > percent) {
          percent = pct;
          try { progress(0.5 + 0.45 * pct / 100); }
          catch (error) { finish(reject,error); }
        }
      });
      stream.on('error',() => finish(reject,invalid()));
      stream.on('end',() => offset === model.length ? finish(resolve,model.buffer) : finish(reject,invalid()));
      stream.resume();
    });
  }

  async function load(blob,{signal,onProgress = () => {}} = {}) {
    signal?.throwIfAborted();
    if (!blob || blob.size !== bytes || typeof blob.slice !== 'function') throw invalid();
    onProgress(0);
    signal?.throwIfAborted();
    const archive = new Uint8Array(bytes);
    const step = 1024 ** 2;
    for (let i = 0; i < bytes; i += step) {
      const chunk = await blob.slice(i,i + step).arrayBuffer();
      signal?.throwIfAborted();
      archive.set(new Uint8Array(chunk),i);
      onProgress(0.4 * (i + chunk.byteLength) / bytes);
      signal?.throwIfAborted();
    }
    // Authenticate before ZIP parsing, including for same-size substitutions.
    if (await digest(archive) !== sha256) throw invalid();
    signal?.throwIfAborted();
    onProgress(0.5);
    const zip = await globalThis.JSZip.loadAsync(archive);
    const entry = zip.file('inference.onnx');
    if (!entry) throw invalid();
    const model = await extract(entry,signal,onProgress);
    signal?.throwIfAborted();
    if (await digest(model) !== modelSha256) throw invalid();
    signal?.throwIfAborted();
    onProgress(1);
    return model;
  }
  globalThis.PdfUVPack = Object.freeze({filename:'Pdf4Agent-uvdoc.zip', bytes, sha256, modelBytes, modelSha256, load});
})();
