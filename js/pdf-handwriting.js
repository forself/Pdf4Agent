/* The optional pack is selected by the user. Only bytes from the pinned release
   may be passed to the worker, including its JavaScript and WebAssembly. */
(function (global) {
  'use strict';
  async function unpack(pack, t, signal) {
    const info = global.Pdf4AgentHandwritingPackInfo;
    const size = pack?.size ?? pack?.byteLength;
    if (!(size > 0 && size <= 64 * 1048576)) throw Error(t('packIncorrect'));
    const bytes = pack instanceof Blob ? await pack.arrayBuffer() : pack;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, item => item.toString(16).padStart(2, '0')).join('');
    if (hex !== info.sha256) throw Error(t('packIncorrect'));
    signal?.throwIfAborted();
    const zip = await global.JSZip.loadAsync(bytes);
    const entries = await Promise.all(Object.entries(info.files).map(async ([key, path]) =>
      [key, await zip.file(path).async('uint8array')]));
    const {ortJS, wasmLoader, wasmBinary, ...models} = Object.fromEntries(entries);
    return {runtime:{ortJS, wasmLoader, wasmBinary}, models};
  }

  function request(worker, message, transfers, signal, t) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        worker.removeEventListener('message', reply);
        worker.removeEventListener('error', failure);
        worker.removeEventListener('messageerror', failure);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const failure = () => finish(reject, Error(t('handFailure')));
      const reply = ({data}) => data.type === 'error' ? failure() : finish(resolve, data);
      const abort = () => finish(reject, new DOMException(t('cancelled'), 'AbortError'));
      worker.addEventListener('message', reply);
      worker.addEventListener('error', failure);
      worker.addEventListener('messageerror', failure);
      signal?.addEventListener('abort', abort, {once:true});
      try { worker.postMessage(message, transfers); } catch (error) { finish(reject, error); }
    });
  }

  // Map the oriented, bottom-left OCR overlay back into the copied page's
  // original PDF coordinate system, including rotation, crop origin and UserUnit.
  function overlayMatrix(view) {
    const [a,b,c,d,e,f] = view.transform;
    const det = b*c - a*d;
    const y = view.height - f;
    return [-d/det, b/det, -c/det, a/det, (c*y + d*e)/det, (-b*e - a*y)/det];
  }

  function addText(page, font, lines, scaleX, scaleY, pageHeight, matrix) {
    const pdf = global.PDFLib;
    const key = page.node.newFontDictionary('OCR', font.ref);
    page.pushOperators(pdf.pushGraphicsState(), pdf.concatTransformationMatrix(...matrix));
    for (const {text, box} of lines) {
      const [left, top, right, bottom] = box;
      const units = font.widthOfTextAtSize(text, 1);
      if (!units) continue;
      const height = (bottom - top) * scaleY;
      page.pushOperators(pdf.pushGraphicsState(), pdf.beginText(), pdf.setFontAndSize(key, 1),
        pdf.setTextRenderingMode(pdf.TextRenderingMode.Invisible),
        pdf.setTextMatrix((right - left) * scaleX / units, 0, 0, height * 0.85,
          left * scaleX, pageHeight - bottom * scaleY + height * 0.15),
        pdf.showText(font.encodeText(text)), pdf.endText(), pdf.popGraphicsState());
    }
    page.pushOperators(pdf.popGraphicsState());
  }

  async function process({source, sourceBytes, dimensions, scale, pack, asset, signal, t, progress}) {
    let worker, workerURL, renderTask, font, original;
    const stop = () => { worker?.terminate(); renderTask?.cancel(); };
    signal?.addEventListener('abort', stop, {once:true});
    try {
      const parts = await unpack(pack, t, signal);
      signal?.throwIfAborted();
      if (global.location.protocol === 'file:') {
        workerURL = URL.createObjectURL(new Blob([global.Pdf4AgentHandwritingWorkerSource], {type:'text/javascript'}));
      }
      worker = new Worker(workerURL || asset('js/handwriting-worker.js'));
      const buffers = [...Object.values(parts.runtime), ...Object.values(parts.models)].map(data => data.buffer);
      await request(worker, {type:'init', ...parts}, buffers, signal, t);
      const output = await global.PDFLib.PDFDocument.create(), ocrTextPages = [];
      for (let i = 0; i < dimensions.length; i++) {
        signal?.throwIfAborted();
        progress(0.12 + 0.85 * i / dimensions.length, t('page', {current:i + 1, total:dimensions.length}));
        const page = await source.getPage(i + 1), viewport = page.getViewport({scale});
        const canvas = global.document.createElement('canvas');
        try {
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext('2d', {alpha:false, willReadFrequently:true});
          renderTask = page.render({canvasContext:context, viewport, background:'rgb(255,255,255)'});
          await renderTask.promise; renderTask = null;
          const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
          const {lines} = await request(worker, {type:'page', rgba, width:canvas.width, height:canvas.height}, [rgba.buffer], signal, t);
          const {width, height} = dimensions[i];
          const [content, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
          let result, matrix;
          if (!content.items.some(item => item.str?.trim()) && !annotations.length) {
            // Preserve the original scan, including its native resolution and compression.
            original ||= await global.PDFLib.PDFDocument.load(sourceBytes);
            const [copy] = await output.copyPages(original, [i]);
            result = output.addPage(copy);
            matrix = overlayMatrix(page.getViewport({scale:1}));
          } else {
            // Flatten prior text layers and annotations so text extraction matches the preview.
            const png = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('failed'))), 'image/png'));
            const image = await output.embedPng(await png.arrayBuffer());
            result = output.addPage([width, height]);
            result.drawImage(image, {x:0, y:0, width, height});
            matrix = [1,0,0,1,0,0];
          }
          if (lines.length) {
            font ||= await global.PDFTools.fontFor(output, '繁體中文');
            addText(result, font, lines, width / canvas.width, height / canvas.height, height, matrix);
          }
          ocrTextPages.push(lines.map(line => line.text).join('\n'));
        } finally {
          canvas.width = canvas.height = 1;
          page.cleanup();
        }
      }
      signal?.throwIfAborted();
      output.setCreator('Pdf4Agent / PaddleOCR');
      return {bytes:await output.save(), ocrTextPages};
    } finally {
      signal?.removeEventListener('abort', stop);
      worker?.terminate();
      if (workerURL) URL.revokeObjectURL(workerURL);
    }
  }
  global.Pdf4AgentHandwriting = Object.freeze({process});
})(globalThis);
