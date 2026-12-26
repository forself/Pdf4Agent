/* PDF rendering, searchable overlays, and review of Model4Agent handwriting results. */
(function (global) {
  'use strict';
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
          // Type 3 fallback can leave a CJK subset with no glyphs at all.
          // Keep a valid font subset without adding text to the page.
          font.encodeText('中');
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

  async function process({source, sourceBytes, dimensions, scale, pack, mode, runtime, signal, t, progress, resourceProgress, smartCorrection, interactive, personalTerms, allowLearning}) {
    const glm = mode === 'glm';
    let session, renderTask, original;
    const stop = () => renderTask?.cancel();
    signal?.addEventListener('abort', stop, {once:true});
    try {
      session = await runtime.handwriting({pack, mode, pageCount:dimensions.length,
          documentPixels:dimensions.reduce((sum, p) => sum + Math.ceil(p.width*scale)*Math.ceil(p.height*scale), 0),
          signal, resourceProgress, smartCorrection, personalTerms});
      signal?.throwIfAborted();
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
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          const pageProgress = (_stage, detail) => resourceProgress(0.12 + 0.85 * i / dimensions.length,
            'glmRecognize', 'glmRecognize', {current:i + 1, total:dimensions.length},
            detail?.total > 0 ? {loaded:detail.loaded, total:detail.total, unit:'items'} : undefined);
          if (glm) pageProgress();
          const lines = await session.recognize(pixels, {scale, onProgress:pageProgress});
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
          pages.push({lines,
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
      session?.close();
    }
  }
  global.Pdf4AgentHandwriting = Object.freeze({process, revise, amend});
})(globalThis);
