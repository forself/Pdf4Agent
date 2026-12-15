// Classic engine scripts also run in the file:// bundle. Load the local
// UMD build only when an engine actually needs a non-standard font.
let pending;
globalThis.Pdf4AgentLoadFontkit = function loadFontkit() {
  if (globalThis.fontkit) return Promise.resolve(globalThis.fontkit);
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('../vendor/fontkit.umd.min.js', import.meta.url).href;
      script.onerror = script.onload = () => {
        script.remove();
        if (globalThis.fontkit) resolve(globalThis.fontkit);
        else reject(new Error('Could not load the bundled font engine.'));
      };
      document.head.append(script);
    }).catch(error => { pending = null; throw error; });
  }
  return pending;
};
