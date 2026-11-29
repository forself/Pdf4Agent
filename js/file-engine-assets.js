/* Local-file adapters for the unchanged PDF.js and Tesseract distributions. */
(() => {
  'use strict';
  const assets = globalThis.Pdf4AgentAssets;
  if (!assets || location.protocol !== 'file:') return;

  let pdfModule, ocrWorkerURL, qpdfWorkerURL;
  function pdfjs() {
    return pdfModule ||= assets.prepare('pdfjs').then(async () => {
      const library = await import(assets.url('vendor/pdfjs/pdf.mjs'));
      // File URLs use an opaque origin. A bundled classic worker avoids
      // cross-origin ES module imports from the worker's separate realm.
      const port = new Worker(assets.url('portable/pdf.worker.classic.js'));
      pdfOptions.worker = new library.PDFWorker({port});
      library.GlobalWorkerOptions.workerSrc = assets.url('vendor/pdfjs/pdf.worker.mjs');
      return library;
    }).catch(error => { pdfModule = null; throw error; });
  }

  // PDF.js normally appends filenames to HTTP directory URLs. Its public
  // factories let each request read the same named resource from the ZIP.
  const pdfOptions = {
    useWorkerFetch: false,
    useSystemFonts: false,
    CMapReaderFactory: class {
      async fetch({name}) {
        return {cMapData:assets.bytes('vendor/pdfjs/cmaps/' + name + '.bcmap'), isCompressed:true};
      }
    },
    StandardFontDataFactory: class {
      async fetch({filename}) { return assets.bytes('vendor/pdfjs/standard_fonts/' + filename); }
    },
    WasmFactory: class {
      async fetch({filename}) { return assets.bytes('vendor/pdfjs/wasm/' + filename); }
    }
  };

  function qpdfWorker() {
    return qpdfWorkerURL ||= URL.createObjectURL(new Blob([
      assets.bytes('vendor/qpdf/qpdf.js'), '\n;', assets.bytes('js/security-worker.js')
    ], {type:'text/javascript'}));
  }

  function base64(bytes) {
    if (bytes.toBase64) return bytes.toBase64();
    // Each block except the last contains a multiple of 3 bytes.
    const parts = [];
    for (let i = 0; i < bytes.length; i += 24576) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
    return parts.join('');
  }

  function ocrWorker() {
    if (ocrWorkerURL) return ocrWorkerURL;
    // Tesseract creates the worker internally and loads its core before any
    // language data. Give that worker a self-contained local core. Its language
    // bytes arrive via structured clone from createWorker's language argument.
    const wasm = base64(assets.bytes('vendor/tesseract/tesseract-core-lstm.wasm'));
    const setup = [
      'const fileCore = self.TesseractCore;',
      'const encoded = ' + JSON.stringify(wasm) + ';',
      'const wasmBinary = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c => c.charCodeAt(0));',
      'self.TesseractCore = options => fileCore({...options, wasmBinary});',
      // The upstream worker accepts objects for loading model bytes, but
      // expects language names when initializing Tesseract.
      "self.addEventListener('message', ({data}) => {",
      "  if (data.action === 'initialize' && Array.isArray(data.payload.langs)) {",
      "    data.payload.langs = data.payload.langs.map(lang => typeof lang === 'string' ? lang : lang.code).join('+');",
      '  }',
      '});'
    ];
    ocrWorkerURL = URL.createObjectURL(new Blob([
      assets.bytes('vendor/tesseract/tesseract-core-lstm.wasm.js'), '\n;', setup.join('\n'), '\n;',
      assets.bytes('vendor/tesseract/worker.min.js')
    ], {type:'text/javascript'}));
    return ocrWorkerURL;
  }

  globalThis.Pdf4AgentFileEngines = Object.freeze({pdfjs, pdfOptions, ocrWorker, qpdfWorker});
})();
