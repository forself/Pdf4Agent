// User-initiated check. Compare static bytes with the build's bundled SHA-256
// baseline. This does not attest to executing memory or authenticate that baseline.
(() => {
  'use strict';
  const pins = globalThis.Pdf4AgentPins;
  if (!pins) return;
  const paths = Object.freeze(Object.keys(pins.hashes));
  const root = new URL('./', location.href);
  // Match the installed web edition's core. A check must not cause optional
  // OCR/Office engines or file-only bundles to download in a hosted session.
  const web = paths.filter(name => name==='portable/app.js' || !/^(?:portable\/|vendor\/(?:tesseract|office-full)\/|js\/office-(?:lite|full)\.js$)/.test(name));

  function directory(files) {
    const selected = new Map();
    let folder;
    for (const file of files) {
      const path = file.webkitRelativePath;
      if (!path || /[\\\x00]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
        throw Error('Invalid directory selection');
      }
      const slash = path.indexOf('/');
      if (slash < 1) throw Error('Select an extracted release directory');
      const prefix = path.slice(0, slash);
      folder ??= prefix;
      if (prefix !== folder) throw Error('Multiple directories selected');
      const name = path.slice(slash + 1);
      if (!Object.hasOwn(pins.hashes, name)) continue;
      if (selected.has(name)) throw Error('Duplicate code file');
      selected.set(name, file);
    }
    if (!selected.size) throw Error('No release code files found');
    return selected;
  }

  async function webBytes(name, size, signal) {
    const response = await fetch(new URL(name, root), {
      mode:'same-origin', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
      cache:'force-cache', signal
    });
    if (!response.ok || !response.body) return null;
    // Bound memory even when the server sends an oversized or compressed response.
    const reader = response.body.getReader(), bytes = new Uint8Array(size);
    let used = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return used === size ? bytes : false;
      if (used + value.length > size) {
        await reader.cancel();
        return false;
      }
      bytes.set(value, used);
      used += value.length;
    }
  }

  async function check({files, signal, onProgress} = {}) {
    signal?.throwIfAborted();
    if (!globalThis.crypto?.subtle || !paths.length || !web.length) throw Error('SHA-256 unavailable');
    const selected = files == null ? null : directory(files);
    if (!selected && !['https:', 'http:'].includes(root.protocol)) throw Error('Select an extracted release directory');
    const targets = selected ? paths : web;
    const total = targets.length, failed = [], missing = [];
    let checked = 0, percent = -1;
    function progress() {
      // File reads and Web Crypto digests may finish after cancellation.
      signal?.throwIfAborted();
      const next = Math.floor(100 * checked / total);
      if (next !== percent) { percent = next; onProgress?.({checked, total}); }
      signal?.throwIfAborted();
    }
    async function verify(name) {
      signal?.throwIfAborted();
      const size = pins.sizes[name];
      let bytes;
      try {
        if (selected) {
          const file = selected.get(name);
          bytes = !file ? null : file.size === size ? await file.arrayBuffer() : false;
        } else {
          bytes = await webBytes(name, size, signal);
        }
      } catch {
        signal?.throwIfAborted();
        bytes = null;
      }
      if (bytes === null) missing.push(name);
      else if (bytes === false) failed.push(name);
      else {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== pins.hashes[name]) failed.push(name);
      }
      checked++;
      progress();
    }
    progress();
    const batch = selected ? 2 : 8;
    for (let i = 0; i < total; i += batch) await Promise.all(targets.slice(i, i + batch).map(verify));
    return {total, checked, failed:failed.sort(), missing:missing.sort()};
  }

  Object.defineProperty(globalThis, 'Pdf4AgentIntegrity', {value:Object.freeze({paths, check})});
})();
