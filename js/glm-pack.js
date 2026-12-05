/* Verify each ZIP range before exposing any model or executable bytes to the worker. */
(function (global) {
  'use strict';
  async function read(pack, signal, t, resourceProgress) {
    const info = global.Pdf4AgentGlmPackInfo;
    const invalid = () => Error(t('glmIncorrect'));
    const size = pack?.size ?? pack?.byteLength;
    if (!info || size !== info.bytes || !Array.isArray(info.files) ||
        info.chunkSHA256?.length !== Math.ceil(size / info.chunkBytes)) throw invalid();
    const view = pack instanceof Blob ? null : pack instanceof ArrayBuffer ? new Uint8Array(pack)
      : ArrayBuffer.isView(pack) ? new Uint8Array(pack.buffer, pack.byteOffset, pack.byteLength) : null;
    if (!view && !(pack instanceof Blob)) throw invalid();
    const files = Object.create(null);
    const report = (phase, loaded) => resourceProgress(0.025 + 0.06 * loaded / size,
      phase, phase, undefined, {loaded, total:size, unit:'bytes'});
    report('glmRead', 0);
    for (let i = 0; i < info.chunkSHA256.length; i++) {
      signal?.throwIfAborted();
      const start = i * info.chunkBytes, end = Math.min(start + info.chunkBytes, size);
      const chunk = view ? view.slice(start, end) : new Uint8Array(await pack.slice(start, end).arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', chunk));
      const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      if (hex !== info.chunkSHA256[i]) throw invalid();
      signal?.throwIfAborted();
      for (const {path, offset, bytes} of info.files) {
        const left = Math.max(start, offset), right = Math.min(end, offset + bytes);
        if (right <= left) continue;
        files[path] ||= new Uint8Array(bytes);
        files[path].set(chunk.subarray(left - start, right - start), left - offset);
      }
      report('glmVerify', end);
    }
    return files;
  }
  global.Pdf4AgentGlmPack = Object.freeze({read});
})(globalThis);
