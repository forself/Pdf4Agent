/* The optional pack is selected by the user. Only bytes from the pinned release
   may be passed to the worker, including its JavaScript and WebAssembly. */
(function (global) {
  'use strict';
  function readPackFile(file, signal, report) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const abort = () => reader.abort();
      reader.onprogress = event => report(event.loaded);
      reader.onloadend = () => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) reject(signal.reason);
        else if (reader.error) reject(reader.error);
        else resolve(reader.result);
      };
      signal?.addEventListener('abort', abort, {once:true});
      reader.readAsArrayBuffer(file);
    });
  }

  async function unpack(pack, t, signal, resourceProgress) {
    const info = global.Pdf4AgentHandwritingPackInfo;
    const size = pack?.size ?? pack?.byteLength;
    if (!(size > 0 && size <= 64 * 1048576)) throw Error(t('packIncorrect'));
    const read = loaded => resourceProgress(0.025 + 0.02 * loaded / size, 'packRead', 'packRead',
      undefined, {loaded, total:size, unit:'bytes'});
    let bytes = pack;
    if (pack instanceof Blob) {
      read(0);
      bytes = await readPackFile(pack, signal, read);
    }
    read(bytes.byteLength);
    signal?.throwIfAborted();
    resourceProgress(0.045, 'packVerify', 'packVerify');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, item => item.toString(16).padStart(2, '0')).join('');
    if (hex !== info.sha256) throw Error(t('packIncorrect'));
    signal?.throwIfAborted();
    const paths = Object.entries(info.files), total = paths.length;
    const parts = {};
    const unpacked = (name, loaded) => resourceProgress(0.05 + 0.04 * loaded / total,
      'packUnpack', 'packUnpack', {name}, {loaded, total, unit:'items'});
    const zip = await global.JSZip.loadAsync(bytes);
    for (const [index, [key, path]] of paths.entries()) {
      signal?.throwIfAborted();
      const name = path.split('/').pop();
      unpacked(name, index);
      parts[key] = await zip.file(path).async('uint8array');
      if (index + 1 === total) unpacked(name, total);
    }
    const {ortJS, wasmLoader, wasmBinary, ...models} = parts;
    return {runtime:{ortJS, wasmLoader, wasmBinary}, models};
  }

  function request(worker, message, transfers, signal, t, onStage, errorKey = 'handFailure') {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        worker.removeEventListener('message', reply);
        worker.removeEventListener('error', failure);
        worker.removeEventListener('messageerror', failure);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const failure = () => finish(reject, Error(t(errorKey)));
      const reply = ({data}) => {
        if (data.type === 'progress' || data.type === 'stage') onStage?.(data.stage, data);
        else if (data.type === 'error') {
          const key = data.code === 'PACK_INVALID' ? 'glmIncorrect'
            : ['glmUnsupported','glmMemory','glmLimit','correctionUnavailable'].includes(data.code) ? data.code : errorKey;
          finish(reject, Error(t(key)));
        }
        else finish(resolve, data);
      };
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

  // The CJK font lacks some recognized characters. Its .notdef glyph cannot
  // distinguish them on copy/search. For those lines, map each Unicode scalar
  // to a code in an invisible Type 3 font with its own exact ToUnicode CMap.
  function unicodeRuns(page, text) {
    const pdf = global.PDFLib, ctx = page.doc.context;
    const chars = Array.from(text), runs = [];
    for (let first = 0; first < chars.length;) {
      const alphabet = new Map(), codes = [], widths = [], mappings = [];
      const differences = [1], procs = {}, streams = new Map();
      let advance = 0;
      while (first < chars.length) {
        const ch = chars[first];
        if (!alphabet.has(ch) && alphabet.size === 255) break;
        if (!alphabet.has(ch)) {
          const code = alphabet.size + 1, name = 'g' + code;
          const width = ch.codePointAt(0) < 256 ? 550 : 1000;
          alphabet.set(ch, code); widths.push(width); differences.push(name);
          if (!streams.has(width)) streams.set(width, ctx.register(ctx.flateStream(width + ' 0 0 0 ' + width + ' 1000 d1\n')));
          procs[name] = streams.get(width);
          const utf16 = pdf.PDFHexString.fromText(ch).asString().slice(4);
          mappings.push('<' + code.toString(16).padStart(2,'0') + '> <' + utf16 + '>');
        }
        const code = alphabet.get(ch);
        codes.push(code.toString(16).padStart(2,'0')); advance += widths[code - 1]/1000;
        first++;
      }
      const cmap = ['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap',
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
        '/CMapName /Pdf4AgentUnicode def','/CMapType 2 def','1 begincodespacerange','<01> <FF>','endcodespacerange'];
      for (let i=0; i<mappings.length; i+=100) {
        const chunk = mappings.slice(i,i+100);
        cmap.push(chunk.length + ' beginbfchar', ...chunk, 'endbfchar');
      }
      cmap.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');
      const ref = ctx.register(ctx.obj({Type:'Font',Subtype:'Type3',FontBBox:[0,0,1000,1000],
        FontMatrix:[0.001,0,0,0.001,0,0],Resources:{},CharProcs:procs,FirstChar:1,LastChar:widths.length,
        Widths:widths,Encoding:{Type:'Encoding',Differences:differences},ToUnicode:ctx.register(ctx.flateStream(cmap.join('\n')))}));
      runs.push({key:page.node.newFontDictionary('OCRUnicode',ref), bytes:pdf.PDFHexString.of(codes.join('')), advance});
    }
    return runs;
  }

  function addText(page, font, charset, lines, scaleX, scaleY, pageHeight, matrix) {
    const pdf = global.PDFLib;
    const key = page.node.newFontDictionary('OCR', font.ref);
    page.pushOperators(pdf.pushGraphicsState(), pdf.concatTransformationMatrix(...matrix));
    for (const {text, box} of lines) {
      const [left, top, right, bottom] = box;
      const runs = Array.from(text).every(ch=>charset.has(ch.codePointAt(0)))
        ? [{key, bytes:font.encodeText(text), advance:font.widthOfTextAtSize(text, 1)}] : unicodeRuns(page,text);
      const units = runs.reduce((sum,run)=>sum + run.advance,0);
      if (!units) continue;
      const height = (bottom - top) * scaleY;
      page.pushOperators(pdf.pushGraphicsState(), pdf.beginText(),
        pdf.setTextRenderingMode(pdf.TextRenderingMode.Invisible),
        pdf.setTextMatrix((right - left) * scaleX / units, 0, 0, height * 0.85,
          left * scaleX, pageHeight - bottom * scaleY + height * 0.15),
        ...runs.flatMap(run=>[pdf.setFontAndSize(run.key,1),pdf.showText(run.bytes)]), pdf.endText(), pdf.popGraphicsState());
    }
    page.pushOperators(pdf.popGraphicsState());
  }

  // Apply only explicitly supplied user rules. Match the immutable raw PP
  // spelling so that accepted terms do not cascade or jump between lines.
  function buildTermIndex(terms) {
    if (!terms?.length) return;
    const byInitial = new Map();
    for (const term of terms) {
      const spelling = Array.from(term.from);
      const key = spelling[0];
      if (!byInitial.has(key)) byInitial.set(key,[]);
      byInitial.get(key).push({...term,spelling});
    }
    return byInitial;
  }
  function personalizeLine(line, index) {
    const raw = line.originalText ?? line.text;
    const chars = Array.from(raw), output = Array.from(line.text);
    for (let i=0; i<chars.length; i++) {
      const rules = index.get(chars[i]);
      if (!rules) continue;
      let preferred, priority = 0, votes = 0, ambiguous = false;
      for (const {spelling,left,right,to,count} of rules) {
        if (left && left !== chars[i-1] || right && right !== chars[i+spelling.length] ||
            !spelling.every((c,j) => chars[i+j] === c)) continue;
        // Prefer longer and more contextual matches. Within that group
        // weigh alternatives by observed confirmations, keeping PP on ties.
        const score = spelling.length * 3 + Number(Boolean(left)) + Number(Boolean(right));
        if (score > priority || score === priority && count > votes) {
          preferred = to;
          priority = score;
          votes = count;
          ambiguous = false;
        } else if (score === priority && count === votes && preferred !== to) ambiguous = true;
      }
      if (preferred && !ambiguous) {
        const replacement = Array.from(preferred);
        replacement.forEach((c,j) => { output[i+j] = c; });
        i += replacement.length - 1;
      }
    }
    return {...line,originalText:raw,text:output.join('')};
  }

  function pageChanges({lines}, pageIndex) {
    const changes = [];
    lines.forEach(({text, originalText}, row) => {
      if (!originalText) return;
      const corrected = Array.from(text);
      Array.from(originalText).forEach((original, column) => {
        if (corrected[column] !== original) changes.push({
          id:[pageIndex, row, column].join(':'), row, column, original, corrected:corrected[column]
        });
      });
    });
    return changes;
  }

  function reviewedLines(lines, changes, skipped) {
    if (!skipped?.size || !changes.length) return lines;
    const edits = new Map();
    for (const {id, row, column, original} of changes) {
      if (!skipped.has(id)) continue;
      if (!edits.has(row)) edits.set(row, Array.from(lines[row].text));
      edits.get(row)[column] = original;
    }
    return lines.map((line, row) => edits.has(row) ? {...line, text:edits.get(row).join('')} : line);
  }

  async function saveWithText(output, pages, review, signal, progress) {
    const ocrTextPages = [];
    let font, charset;
    for (const [i, page] of pages.entries()) {
      signal?.throwIfAborted();
      const lines = reviewedLines(page.lines, review?.changes[i], review?.skipped);
      if (lines.length) {
        if (!font) {
          progress?.(0.97, 'font', 'font');
          font = await global.PDFTools.fontFor(output, '繁體中文');
          charset = new Set(font.getCharacterSet());
        }
        addText(output.getPage(i), font, charset, lines, page.scaleX, page.scaleY, page.height, page.matrix);
      }
      ocrTextPages.push(lines.map(line => line.text).join('\n'));
    }
    signal?.throwIfAborted();
    progress?.(0.98, 'export', 'export');
    const bytes = await output.save();
    signal?.throwIfAborted();
    return review ? {bytes, ocrTextPages, ocrReview:review} : {bytes, ocrTextPages};
  }

  function amend(review, pageIndex, row, column, replacement) {
    const pages = review.pages.slice(), lines = pages[pageIndex].lines.slice();
    const line = lines[row], originalText = line.originalText ?? line.text;
    const text = Array.from(line.text);
    text[column] = replacement;
    lines[row] = {...line,originalText,text:text.join('')};
    pages[pageIndex] = {...pages[pageIndex],lines};
    const changes = review.changes.slice();
    changes[pageIndex] = pageChanges(pages[pageIndex],pageIndex);
    const total = review.total - review.changes[pageIndex].length + changes[pageIndex].length;
    const skipped = new Set(review.skipped);
    skipped.delete([pageIndex,row,column].join(':'));
    return {...review,pages,changes,total,skipped};
  }

  async function revise(review, skipped, signal) {
    signal?.throwIfAborted();
    const output = await global.PDFLib.PDFDocument.load(review.baseBytes);
    return saveWithText(output, review.pages, {...review, skipped}, signal);
  }

  async function process({source, sourceBytes, dimensions, scale, pack, mode, asset, signal, t, progress, resourceProgress, smartCorrection, interactive, personalTerms, allowLearning}) {
    const glm = mode === 'glm', errorKey = glm ? 'glmFailure' : 'handFailure';
    const index = !glm && smartCorrection && buildTermIndex(personalTerms);
    let worker, workerURL, renderTask, original;
    const stop = () => { worker?.terminate(); renderTask?.cancel(); };
    signal?.addEventListener('abort', stop, {once:true});
    try {
      const parts = glm ? {files:await global.Pdf4AgentGlmPack.read(pack, signal, t, resourceProgress)}
        : await unpack(pack, t, signal, resourceProgress);
      signal?.throwIfAborted();
      resourceProgress(0.09, glm ? 'glmRuntime' : 'runtime', glm ? 'glmRuntime' : 'handRuntime');
      if (global.location.protocol === 'file:') {
        const sources = glm ? [global.Pdf4AgentGlmWorkerSource]
          : [global.ppPreprocess.toString(), '\n', global.Pdf4AgentHandwritingWorkerSource];
        if (smartCorrection) {
          sources.unshift(global.createHandwritingCorrection.toString(), '\n');
          parts.correctionData = global.Pdf4AgentCorrectionData;
        }
        workerURL = URL.createObjectURL(new Blob(sources, {type:'text/javascript'}));
      }
      worker = new Worker(workerURL || asset(glm ? 'js/glm-worker.js' : 'js/handwriting-worker.js'));
      const assets = glm ? Object.values(parts.files) : [...Object.values(parts.runtime), ...Object.values(parts.models)];
      const buffers = [...new Set(assets.map(data => data.buffer))];
      await request(worker, {type:'init', ...parts, smartCorrection, reportProgress:true}, buffers, signal, t, stage => {
        if (glm && stage === 'model') resourceProgress(0.10, 'glmModel', 'glmModel');
        if (stage === 'detector') resourceProgress(0.10, stage, stage);
        if (stage === 'recognizer') resourceProgress(0.11, stage, stage);
        if (stage === 'correction') resourceProgress(0.115, stage, stage);
      }, errorKey);
      const output = await global.PDFLib.PDFDocument.create(), pages = [];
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
          const pageProgress = (_stage, detail) => resourceProgress(0.12 + 0.85 * i / dimensions.length,
            'glmRecognize', 'glmRecognize', {current:i + 1, total:dimensions.length},
            detail?.total > 0 ? {loaded:detail.loaded, total:detail.total, unit:'items'} : undefined);
          if (glm) pageProgress();
          const {lines} = await request(worker, {type:'page', rgba, width:canvas.width, height:canvas.height, scale},
            [rgba.buffer], signal, t, glm ? pageProgress : undefined, errorKey);
          const {width, height} = dimensions[i];
          const [content, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
          let matrix;
          if (!content.items.some(item => item.str?.trim()) && !annotations.length) {
            // Preserve the original scan, including its native resolution and compression.
            original ||= await global.PDFLib.PDFDocument.load(sourceBytes);
            const [copy] = await output.copyPages(original, [i]);
            output.addPage(copy);
            matrix = overlayMatrix(page.getViewport({scale:1}));
          } else {
            // Flatten prior text layers and annotations so text extraction matches the preview.
            const png = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('failed'))), 'image/png'));
            const image = await output.embedPng(await png.arrayBuffer());
            const result = output.addPage([width, height]);
            result.drawImage(image, {x:0, y:0, width, height});
            matrix = [1,0,0,1,0,0];
          }
          pages.push({lines:index ? lines.map(line=>personalizeLine(line,index)) : lines,
            scaleX:width / canvas.width, scaleY:height / canvas.height, height, matrix});
        } finally {
          canvas.width = canvas.height = 1;
          page.cleanup();
        }
      }
      signal?.throwIfAborted();
      output.setCreator(glm ? 'Pdf4Agent / GLM-OCR' : 'Pdf4Agent / PaddleOCR');
      let review;
      if (interactive && smartCorrection && !glm) {
        const changes = pages.map(pageChanges);
        const total = changes.reduce((sum, list) => sum + list.length, 0);
        // Retain a clean scan for review or explicitly enabled teaching only.
        // Each edit replaces the text layer instead of stacking OCR passes.
        if (total || allowLearning && pages.some(page=>page.lines.length)) {
          review = {baseBytes:await output.save(), pages, changes, total, skipped:new Set(),allowLearning};
        }
      }
      return saveWithText(output, pages, review, signal, resourceProgress);
    } finally {
      signal?.removeEventListener('abort', stop);
      worker?.terminate();
      if (workerURL) URL.revokeObjectURL(workerURL);
    }
  }
  global.Pdf4AgentHandwriting = Object.freeze({process, revise, amend});
})(globalThis);
