/* PDF 工具箱 — all document work stays on the device. */
(function (global) {
  'use strict';

  const PDF_MIME = 'application/pdf';
  const PAPERS = { A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792] };
  let chineseFontBytes;
  let pdfjsPromise;
  const scriptURL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  function assetURL(path) { return scriptURL ? new URL('../' + path, scriptURL).href : path; }
  async function pdfjs() {
    if (global.Pdf4AgentFileEngines) return global.Pdf4AgentFileEngines.pdfjs();
    if (global.Pdf4AgentResources) return global.Pdf4AgentResources.pdfjs();
    if (global.pdfjsLib) return global.pdfjsLib;
    if (!pdfjsPromise) pdfjsPromise = import(assetURL('vendor/pdfjs/pdf.mjs')).then(library => {
      library.GlobalWorkerOptions.workerSrc = assetURL('vendor/pdfjs/pdf.worker.mjs');
      return library;
    }).catch(error => { pdfjsPromise = null; throw new Error('無法載入離線 PDF 預覽元件：' + error.message); });
    return pdfjsPromise;
  }

  function assert(condition, message) { if (!condition) throw new Error(message); }
  function cancelled(signal) {
    if (signal && signal.aborted) throw new DOMException('已取消處理。', 'AbortError');
  }
  function bytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new Error('檔案資料格式不正確。請重新選取檔案。');
  }
  function finite(value, fallback, min, max, name) {
    const number = value == null || value === '' ? fallback : Number(value);
    assert(Number.isFinite(number) && number >= min && number <= max, `${name}必須介於 ${min} 至 ${max}。`);
    return number;
  }
  function stem(name) { return String(name || 'document').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'document'; }
  function outputName(value, extension) {
    const suffix = extension === 'jpg' ? /\.jpe?g$/i : new RegExp('\\.' + extension + '$', 'i');
    return (String(value).replace(suffix, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document') + '.' + extension;
  }
  function fileResult(name, data, mime = PDF_MIME) { return { name, bytes: bytes(data), mime }; }
  function rangeError() { return new Error('頁碼格式不正確。請使用例如 1-3,5,8 的格式，且不可超出頁數。'); }

  /** Empty means all; pages are one-based in text and zero-based in the result. */
  function parseRange(value, total, config = {}) {
    assert(Number.isInteger(total) && total > 0, 'PDF 沒有可處理的頁面。');
    const text = String(value == null ? '' : value).trim();
    if (!text) return Array.from({ length: total }, (_, index) => index);
    const result = [], seen = new Set();
    for (const part of text.split(/[,，]/)) {
      const match = part.trim().match(/^(\d+)\s*(?:[-－–]\s*(\d+))?$/);
      if (!match) throw rangeError();
      const first = Number(match[1]), last = match[2] == null ? first : Number(match[2]);
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last > total || last < first) throw rangeError();
      for (let page = first - 1; page < last; page++) {
        if (seen.has(page) && !config.allowDuplicates) throw new Error(`頁碼 ${page + 1} 重複，請調整頁碼範圍。`);
        seen.add(page); result.push(page);
      }
    }
    return result;
  }
  function selectedPages(options, total) {
    if (options.indices != null) {
      assert(Array.isArray(options.indices) && options.indices.length > 0, '請至少選取一頁。');
      const indices = options.indices.map(Number);
      assert(indices.every(index => Number.isInteger(index) && index >= 0 && index < total), '選取的頁碼超出文件範圍。');
      assert(new Set(indices).size === indices.length, '選取的頁碼不可重複。');
      return indices;
    }
    return parseRange(options.range, total);
  }
  async function loadPDF(data, name) {
    assert(global.PDFLib, 'PDF 處理程式庫尚未載入。請檢查離線資源。');
    try {
      const doc = await global.PDFLib.PDFDocument.load(bytes(data), { ignoreEncryption: false });
      assert(doc.getPageCount() > 0, 'PDF 沒有可處理的頁面。');
      return doc;
    } catch (error) {
      if (/encrypt|password/i.test(error.name + ' ' + error.message)) throw new Error(`「${name || 'PDF'}」有密碼保護，目前不支援編輯。請先使用其他工具移除密碼。`);
      throw new Error(`無法讀取「${name || 'PDF'}」：檔案可能損壞或格式不相容。${error.message === 'PDF 沒有可處理的頁面。' ? error.message : ''}`);
    }
  }
  // Document-level facts an agent needs before choosing a tool: metadata,
  // outline, attachments, scripts, forms, signatures and PDF/A claims.
  function documentFacts(doc) {
    const P = global.PDFLib, catalog = doc.catalog, name = key => P.PDFName.of(key);
    const text = value => { try { return value && typeof value.decodeText === 'function' ? value.decodeText() : value instanceof P.PDFName ? value.decodeText() : undefined; } catch (_) { return undefined; } };
    const infoRef = doc.context.trailerInfo.Info, infoDict = infoRef ? doc.context.lookup(infoRef) : null, info = {};
    if (infoDict instanceof P.PDFDict) for (const [key, value] of infoDict.entries()) { const decoded = text(value); if (decoded !== undefined) info[key.decodeText()] = decoded; }
    const pageIndex = new Map(doc.getPages().map((page, index) => [String(page.ref), index + 1]));
    const destPage = item => {
      let dest = item.lookup(name('Dest'));
      const action = item.lookup(name('A'));
      if (!dest && action instanceof P.PDFDict && String(action.get(name('S'))) === '/GoTo') dest = action.lookup(name('D'));
      if (dest instanceof P.PDFArray && dest.size()) return pageIndex.get(String(dest.get(0))) || null;
      return null;
    };
    const outline = [], seen = new Set();
    const walk = (first, level) => {
      for (let item = first; item instanceof P.PDFDict && outline.length < 10000; item = item.lookup(name('Next'))) {
        if (seen.has(item)) break; seen.add(item);
        outline.push({ title: text(item.lookup(name('Title'))) || '', page: destPage(item), level });
        walk(item.lookup(name('First')), level + 1);
      }
    };
    const outlines = catalog.lookup(name('Outlines'));
    if (outlines instanceof P.PDFDict) walk(outlines.lookup(name('First')), 1);
    const names = catalog.lookup(name('Names')), attachments = [];
    const tree = (node, visit, depth = 0) => {
      if (!(node instanceof P.PDFDict) || depth > 32) return;
      const pairs = node.lookup(name('Names'));
      if (pairs instanceof P.PDFArray) for (let i = 0; i + 1 < pairs.size(); i += 2) visit(text(pairs.lookup(i)), pairs.lookup(i + 1));
      const kids = node.lookup(name('Kids'));
      if (kids instanceof P.PDFArray) kids.asArray().forEach(kid => tree(doc.context.lookup(kid), visit, depth + 1));
    };
    if (names instanceof P.PDFDict) tree(names.lookup(name('EmbeddedFiles')), (key, spec) => {
      const file = spec instanceof P.PDFDict ? spec.lookup(name('EF')) : null, stream = file instanceof P.PDFDict ? file.lookup(name('F')) || file.lookup(name('UF')) : null;
      const params = stream instanceof P.PDFStream ? stream.dict.lookup(name('Params')) : null, size = params instanceof P.PDFDict ? params.lookup(name('Size')) : null;
      attachments.push({ name: text(spec?.lookup?.(name('UF'))) || text(spec?.lookup?.(name('F'))) || key || '', ...(size instanceof P.PDFNumber ? { size: size.asNumber() } : {}) });
    });
    let javascript = false;
    if (names instanceof P.PDFDict && names.has(name('JavaScript'))) javascript = true;
    const form = catalog.lookup(name('AcroForm'));
    let fields = 0, signatures = 0, signed = 0;
    if (form instanceof P.PDFDict) {
      const visit = (array, depth = 0) => { if (!(array instanceof P.PDFArray) || depth > 32) return; for (const ref of array.asArray()) { const field = doc.context.lookup(ref); if (!(field instanceof P.PDFDict)) continue; const kids = field.lookup(name('Kids')); const terminal = !(kids instanceof P.PDFArray) || kids.asArray().every(kid => doc.context.lookup(kid) instanceof P.PDFDict && doc.context.lookup(kid).has(name('Subtype'))); if (terminal) { fields++; if (String(field.get(name('FT'))) === '/Sig') { signatures++; if (field.lookup(name('V')) instanceof P.PDFDict) signed++; } } if (kids instanceof P.PDFArray && !terminal) visit(kids, depth + 1); } };
      visit(form.lookup(name('Fields')));
    }
    let annotations = 0, links = 0;
    for (const page of doc.getPages()) { const annots = page.node.lookup(name('Annots')); if (annots instanceof P.PDFArray) for (const ref of annots.asArray()) { const annot = doc.context.lookup(ref); if (!(annot instanceof P.PDFDict)) continue; const subtype = String(annot.get(name('Subtype'))); if (subtype === '/Widget') continue; if (subtype === '/Link') links++; else annotations++; if (annot.has(name('A')) && String(annot.lookup(name('A'))?.get?.(name('S'))) === '/JavaScript') javascript = true; } if (page.node.has(name('AA'))) javascript = true; }
    if (catalog.has(name('OpenAction')) || catalog.has(name('AA'))) { const action = catalog.lookup(name('OpenAction')); if (catalog.has(name('AA')) || action instanceof P.PDFDict && String(action.get(name('S'))) === '/JavaScript') javascript = true; }
    let xmp = null, pdfa = null;
    const metadata = catalog.lookup(name('Metadata'));
    if (metadata instanceof P.PDFRawStream) {
      try { xmp = new TextDecoder('utf-8').decode(P.decodePDFRawStream(metadata).decode()); } catch (_) { xmp = ''; }
      const part = /pdfaid:part\s*(?:=\s*["']|>)\s*(\d)/.exec(xmp), conformance = /pdfaid:conformance\s*(?:=\s*["']|>)\s*([ABUabu])/.exec(xmp);
      if (part) pdfa = 'PDF/A-' + part[1] + (conformance ? conformance[1].toLowerCase() : '');
    }
    return {
      info, xmpMetadata: xmp !== null, pdfaClaim: pdfa, outline, attachments, javascript,
      formFields: fields, signatureFields: signatures, signedSignatures: signed, xfa: form instanceof P.PDFDict && form.has(name('XFA')),
      annotations, links, pageLabels: catalog.has(name('PageLabels')), tagged: catalog.has(name('StructTreeRoot')),
      outputIntent: catalog.has(name('OutputIntents'))
    };
  }
  async function inspectPDF(data) {
    const doc = await loadPDF(data);
    return { pageCount: doc.getPageCount(), pages: doc.getPages().map(page => ({ ...page.getSize(), rotation: page.getRotation().angle })), document: documentFacts(doc) };
  }
  // {page}, {total}, and zero-padded {page:6} / {total:6} for Bates-style numbers.
  function pageLabel(format, page, total) {
    const pad = (value, width) => width ? String(value).padStart(Math.min(12, Number(width)), '0') : String(value);
    return format.replace(/\{page(?::(\d{1,2}))?\}/g, (_, width) => pad(page, width)).replace(/\{total(?::(\d{1,2}))?\}/g, (_, width) => pad(total, width));
  }
  async function renderDocument(data) {
    const library = await pdfjs();
    const loadingTask = library.getDocument({ data: bytes(data).slice(), isEvalSupported: false, useSystemFonts: true,
      cMapUrl: assetURL('vendor/pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: assetURL('vendor/pdfjs/standard_fonts/'), wasmUrl: assetURL('vendor/pdfjs/wasm/'), ...global.Pdf4AgentFileEngines?.pdfOptions });
    let passwordRequired = false;
    loadingTask.onPassword = function () { passwordRequired = true; loadingTask.destroy(); };
    try { return await loadingTask.promise; }
    catch (error) {
      await loadingTask.destroy().catch(() => {});
      if (passwordRequired || /password|encrypt/i.test(error.name + ' ' + error.message)) throw new Error('此 PDF 有密碼保護，目前無法預覽或轉換。');
      throw new Error('PDF 預覽失敗：' + error.message);
    }
  }
  async function canvasForPage(doc, index, scale, signal) {
    cancelled(signal);
    const page = await doc.getPage(index + 1);
    const viewport = page.getViewport({ scale });
    const width = Math.max(1, Math.ceil(viewport.width)), height = Math.max(1, Math.ceil(viewport.height));
    assert(width <= 16384 && height <= 16384 && width * height <= 32000000, '此頁的輸出尺寸過大，請降低解析度。');
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const task = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' });
    const stop = () => task.cancel();
    if (signal) signal.addEventListener('abort', stop, { once: true });
    try { await task.promise; cancelled(signal); return canvas; }
    catch (error) { canvas.width = canvas.height = 0; cancelled(signal); throw error; }
    finally { if (signal) signal.removeEventListener('abort', stop); page.cleanup(); }
  }
  async function thumbnail(data, pageIndex = 0, scale = 0.3) {
    const doc = await renderDocument(data);
    let canvas;
    try {
      assert(Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < doc.numPages, '預覽頁碼超出範圍。');
      canvas = await canvasForPage(doc, pageIndex, finite(scale, .3, .05, 2, '預覽倍率'));
      return { url: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
    } finally { if (canvas) canvas.width = canvas.height = 0; await doc.destroy(); }
  }
  function canvasBytes(canvas, mime, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(async blob => {
      if (!blob) return reject(new Error('圖片輸出失敗，請降低解析度後重試。'));
      try { resolve(new Uint8Array(await blob.arrayBuffer())); } catch (error) { reject(error); }
    }, mime, quality));
  }
  // Infer on an unrotated bounded thumbnail. Sample the untouched original
  // just once at export size, with the same grid used to display the preview.
  async function unwarpScan(source,{points,edges,model,signal,onProgress}) {
    const tile=await global.PdfScanImage.render(source,{points,edges,signal,maxEdge:1000});
    try {
      return await global.PdfScanUnwarp.infer(tile,{model,signal,onProgress});
    } finally { tile.width=tile.height=0; }
  }
  function checkCuts(ok, message = '圖片分割線設定無效。請依序放置分割線，避免重疊或超出邊界。') {
    if (!ok) throw Object.assign(new Error(message), {code:'VALIDATION_ERROR'});
  }

  // Compute each boundary once on the EXIF-oriented pixel grid. Neighbouring
  // regions share the same edge even for odd sizes or fractional offsets.
  function imageRegions(width, height, cuts) {
    checkCuts(Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0);
    if (cuts == null) return [{x:0, y:0, width, height}];
    checkCuts(typeof cuts === 'object' && !Array.isArray(cuts) &&
      Object.keys(cuts).every(key => ['x', 'y', 'order'].includes(key)));
    const {x = [], y = [], order = 'ltr'} = cuts;
    checkCuts(Array.isArray(x) && Array.isArray(y) && ['ltr', 'rtl', 'column', 'column-rtl'].includes(order));
    checkCuts((x.length + 1) * (y.length + 1) <= 100, '每張圖片最多可分割成 100 頁。');
    function edges(lines, size) {
      const points = [0];
      for (const offset of lines) {
        checkCuts(Number.isFinite(offset) && offset > 0 && offset < 1);
        const pixel = Math.round(offset * size);
        checkCuts(pixel > points[points.length - 1] && pixel < size);
        points.push(pixel);
      }
      points.push(size);
      return points;
    }
    const xs = edges(x, width), ys = edges(y, height);
    const columns = x.length + 1, rows = y.length + 1;
    const vertical = order.startsWith('column'), reverse = order.endsWith('rtl');
    return Array.from({length:columns * rows}, (_, index) => {
      const rank = vertical ? Math.floor(index / rows) : index % columns;
      const col = reverse ? columns - 1 - rank : rank;
      const row = vertical ? index % rows : Math.floor(index / columns);
      return {x:xs[col], y:ys[row], width:xs[col+1]-xs[col], height:ys[row+1]-ys[row]};
    });
  }

  // Keep one decoded bitmap and one tile canvas. Each PDF image contains
  // only its own source pixels, even when extracted outside the PDF viewer.
  async function processImage(data, type, {scan, signal, onMiss, cuts}, consume) {
    cancelled(signal);
    checkCuts(!scan || cuts == null);
    const blob = new Blob([bytes(data)], { type: type || 'image/png' });
    let drawable, objectURL, canvas;
    try {
      if (global.createImageBitmap) drawable = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      else {
        objectURL = URL.createObjectURL(blob);
        drawable = await new Promise((resolve, reject) => {
          const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('圖片格式無法讀取。請使用 PNG 或 JPG。')); img.src = objectURL;
        });
      }
      const width = drawable.width || drawable.naturalWidth, height = drawable.height || drawable.naturalHeight;
      assert(width > 0 && height > 0 && width * height <= 48000000, '圖片過大或無法讀取。請先縮小圖片。');
      cancelled(signal);
      const regions = imageRegions(width, height, cuts);
      const scale = scan ? Math.min(1, 3200 / Math.max(width,height)) : 1;
      const jpeg = /jpe?g/i.test(type || '');
      canvas = document.createElement('canvas');
      for (const [part, region] of regions.entries()) {
        cancelled(signal);
        canvas.width = Math.max(1, Math.round(region.width*scale));
        canvas.height = Math.max(1, Math.round(region.height*scale));
        const context = canvas.getContext('2d');
        assert(context, '圖片輸出失敗，請降低解析度後重試。');
        if (jpeg || scan) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.drawImage(drawable, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
        if (part + 1 === regions.length) {
          drawable.close?.(); drawable = null;
        }
        if (scan) {
          cancelled(signal);
          let points = scan.points;
          if (scan.autoCrop) {
            points = await global.PdfScanDetector.detect(canvas,{signal});
            if (!points || !global.PdfScanImage.valid(points)) { points = undefined; onMiss(); }
          }
          const {edges,rotation,filter,strength}=scan;
          let grid=scan.grid;
          if (scan.model && strength>0) {
            grid=await unwarpScan(canvas,{points,edges,model:scan.model,signal});
          }
          const corrected = await global.PdfScanImage.render(canvas, {points, edges, grid, strength, rotation, filter, signal, maxEdge:3200});
          canvas.width = canvas.height = 0; canvas = corrected;
          cancelled(signal);
        }
        const encoded = await canvasBytes(canvas, jpeg ? 'image/jpeg' : 'image/png', .94);
        cancelled(signal);
        await consume({width:canvas.width, height:canvas.height, jpeg, data:encoded}, part, regions.length);
      }
    } finally {
      if (drawable && drawable.close) drawable.close();
      if (objectURL) URL.revokeObjectURL(objectURL);
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  async function copyPages(doc, indices, signal) {
    const out = await global.PDFLib.PDFDocument.create();
    for (let offset = 0; offset < indices.length; offset += 25) {
      cancelled(signal);
      const pages = await out.copyPages(doc, indices.slice(offset, offset + 25));
      pages.forEach(page => out.addPage(page));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return out;
  }
  async function fontFor(doc, text) {
    try {
      const standard = await doc.embedFont(global.PDFLib.StandardFonts.Helvetica);
      standard.encodeText(text);
      return standard;
    } catch (_) {
      assert(global.fontkit, '中文字型處理程式庫尚未載入。');
      if (!chineseFontBytes && global.Pdf4AgentAssets) {
        await global.Pdf4AgentAssets.prepare('font');
        chineseFontBytes = global.Pdf4AgentAssets.bytes('fonts/NotoSansTC-Regular.otf');
      }
      if (!chineseFontBytes) {
        const response = await fetch(assetURL('fonts/NotoSansTC-Regular.otf'));
        assert(response.ok, '無法載入中文字型，請確認 fonts/NotoSansTC-Regular.otf 已隨程式打包。');
        chineseFontBytes = new Uint8Array(await response.arrayBuffer());
      }
      doc.registerFontkit(global.fontkit);
      // The pinned static OTF supports correct outlines and Unicode subsetting.
      return doc.embedFont(chineseFontBytes, { subset: true });
    }
  }
  function pageGeometry(page) {
    const box = page.getCropBox();
    // Work in display coordinates, then rotate back into PDF coordinates.
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const sideways = rotation === 90 || rotation === 270;
    return { x: 0, y: 0, width: sideways ? box.height : box.width, height: sideways ? box.width : box.height, rotation,
      point(x, y) {
        if (rotation === 90) return { x: box.x + box.width - y, y: box.y + x };
        if (rotation === 180) return { x: box.x + box.width - x, y: box.y + box.height - y };
        if (rotation === 270) return { x: box.x + y, y: box.y + box.height - x };
        return { x: box.x + x, y: box.y + y };
      } };
  }
  async function process(request) {
    const { tool, files = [], options = {}, signal } = request;
    const progress = (current, total, message) => { cancelled(signal); if (request.onProgress) request.onProgress({ current, total, message }); };
    assert(files.length > 0, '請先選取檔案。');
    const { PDFDocument, degrees, rgb } = global.PDFLib || {};
    assert(PDFDocument, 'PDF 處理程式庫尚未載入。');
    cancelled(signal);
    const sourceName = stem(files[0].name);
    const save = async (doc, name) => { cancelled(signal); progress(1, 1, '正在產生 PDF…'); const result = fileResult(name, await doc.save()); cancelled(signal); return result; };
    let results;

    if (tool === 'merge') {
      const doc = await PDFDocument.create(), order = options.order || 'append';
      assert(['append', 'alternate', 'alternate-reverse'].includes(order), '不支援的合併順序。');
      const copied = [];
      for (let i = 0; i < files.length; i++) {
        progress(i, files.length, `正在合併第 ${i + 1}／${files.length} 份文件…`);
        const src = await loadPDF(files[i].bytes, files[i].name);
        let indices = parseRange(files[i].range, src.getPageCount());
        // Duplex scans: the back sides are usually scanned last page first.
        if (order === 'alternate-reverse' && i > 0) indices = indices.slice().reverse();
        const pages = [];
        for (let offset = 0; offset < indices.length; offset += 25) {
          cancelled(signal);
          const batch = await doc.copyPages(src, indices.slice(offset, offset + 25));
          if (order === 'append') batch.forEach(page => doc.addPage(page)); else pages.push(...batch);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        copied.push(pages);
      }
      if (order !== 'append') {
        assert(files.length >= 2, '交錯合併至少需要兩份 PDF。');
        const longest = Math.max(...copied.map(pages => pages.length));
        for (let row = 0; row < longest; row++) for (const pages of copied) if (pages[row]) doc.addPage(pages[row]);
      }
      results = [await save(doc, '合併文件.pdf')];
    } else if (tool === 'images') {
      const doc = await PDFDocument.create(), warnings = [];
      const margin = finite(options.margin, 20, 0, 200, '邊界');
      checkCuts(options.imageCuts === undefined || (Array.isArray(options.imageCuts) && options.imageCuts.length === files.length));
      async function drawPage(image) {
        const embedded = image.jpeg ? await doc.embedJpg(image.data) : await doc.embedPng(image.data);
        cancelled(signal);
        let dimensions = options.paper === 'original' ? [image.width * .75 + margin * 2, image.height * .75 + margin * 2] : [...(PAPERS[options.paper] || PAPERS.A4)];
        if (options.paper !== 'original' && options.orientation === 'landscape') dimensions = [dimensions[1], dimensions[0]];
        assert(dimensions.every(size => size <= 14400), '原始圖片對應的 PDF 頁面過大，請改選 A4 紙張。');
        const page = doc.addPage(dimensions), [width, height] = dimensions;
        assert(width > 2 * margin && height > 2 * margin, '邊界過大，頁面沒有可放置圖片的空間。');
        const fit = options.fit === 'cover' ? Math.max : Math.min;
        const ratio = fit((width - margin * 2) / image.width, (height - margin * 2) / image.height);
        const drawWidth = image.width * ratio, drawHeight = image.height * ratio;
        if (options.fit === 'cover') {
          const { pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = global.PDFLib;
          page.pushOperators(pushGraphicsState(), rectangle(margin, margin, width - margin * 2, height - margin * 2), clip(), endPath());
          page.drawImage(embedded, { x: (width - drawWidth) / 2, y: (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
          page.pushOperators(popGraphicsState());
        } else page.drawImage(embedded, { x: (width - drawWidth) / 2, y: (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const type = file.type || (/\.jpe?g$/i.test(file.name) ? 'image/jpeg' : 'image/png');
        const message = `正在轉換第 ${i + 1}／${files.length} 張圖片…`;
        progress(i, files.length, message);
        const cuts = options.imageCuts ? options.imageCuts[i] : file.imageCuts;
        const onMiss = () => warnings.push('Page ' + (i+1) + ': no paper detected. Full frame kept.');
        await processImage(file.bytes, type, {scan:file.scan || options.scan, signal, cuts, onMiss}, async (image, part, total) => {
          if (part) progress(i + part / total, files.length, message);
          cancelled(signal);
          await drawPage(image);
        });
      }
      results = [await save(doc, '圖片文件.pdf')];
      if (warnings.length) results[0].warnings = warnings;
    } else if (tool === 'pdf-images') {
      assert(files.length === 1, 'PDF 轉圖片一次請選取一份 PDF。');
      const doc = await renderDocument(files[0].bytes);
      results = [];
      try {
        const indices = selectedPages(options, doc.numPages);
        const scale = finite(options.scale, 1.5, .25, 4, '輸出倍率');
        const quality = finite(options.quality, .85, .1, 1, '圖片品質');
        const jpeg = options.format === 'jpeg' || options.format === 'jpg', mime = jpeg ? 'image/jpeg' : 'image/png', ext = jpeg ? 'jpg' : 'png';
        for (let i = 0; i < indices.length; i++) {
          progress(i, indices.length, `正在輸出第 ${indices[i] + 1} 頁…`);
          const canvas = await canvasForPage(doc, indices[i], scale, signal);
          try { results.push(fileResult(`${sourceName}_第${String(indices[i] + 1).padStart(3, '0')}頁.${ext}`, await canvasBytes(canvas, mime, quality), mime)); }
          finally { canvas.width = canvas.height = 0; }
        }
      } finally { await doc.destroy(); }
    } else {
      assert(files.length === 1, '此工具一次請選取一份 PDF。');
      const doc = await loadPDF(files[0].bytes, files[0].name), count = doc.getPageCount();
      const indices = selectedPages(options, count);
      if (tool === 'split') {
        let groups;
        if (options.splitMode === 'ranges') {
          assert(String(options.ranges || '').trim(), '請填寫分割範圍，例如 1-3;4-6。');
          groups = String(options.ranges).split(/[;；\n]/).map(group => { assert(group.trim(), '分割範圍不可留白。'); return parseRange(group, count); });
        } else {
          const every = options.splitMode === 'every' ? finite(options.every, 1, 1, 100000, '每份頁數') : 1;
          assert(Number.isInteger(every), '每份頁數必須是整數。');
          groups = []; for (let i = 0; i < indices.length; i += every) groups.push(indices.slice(i, i + every));
        }
        results = [];
        for (let i = 0; i < groups.length; i++) {
          progress(i, groups.length, `正在分割第 ${i + 1}／${groups.length} 份…`);
          const out = await copyPages(doc, groups[i], signal);
          results.push(fileResult(`${sourceName}_分割${String(i + 1).padStart(3, '0')}.pdf`, await out.save()));
        }
      } else if (tool === 'extract' || tool === 'delete' || tool === 'reorder') {
        let keep = indices;
        if (tool === 'delete') { const remove = new Set(indices); keep = doc.getPageIndices().filter(index => !remove.has(index)); assert(keep.length > 0, '不能刪除所有頁面，請至少保留一頁。'); }
        if (tool === 'reorder') assert(keep.length === count && new Set(keep).size === count, '重新排序必須包含全部頁面，且每頁只能出現一次。');
        const out = await copyPages(doc, keep, signal);
        results = [await save(out, `${sourceName}_${tool === 'extract' ? '擷取' : tool === 'delete' ? '刪除頁面' : '重新排序'}.pdf`)];
      } else if (tool === 'rotate') {
        const angle = Number(options.rotation == null ? 90 : options.rotation);
        assert([90, 180, 270, -90].includes(angle), '旋轉角度必須為 90、180 或 270 度。');
        indices.forEach(index => { const page = doc.getPage(index); page.setRotation(degrees((page.getRotation().angle + angle + 360) % 360)); });
        results = [await save(doc, `${sourceName}_旋轉.pdf`)];
      } else if (tool === 'watermark' || tool === 'page-numbers') {
        const opacity = finite(options.opacity, tool === 'watermark' ? .25 : 1, .01, 1, '透明度');
        const size = finite(options.size, tool === 'watermark' ? 40 : 11, 4, 200, '字級');
        let image, font;
        const start = finite(options.start, 1, 0, 999999, '起始頁碼');
        assert(Number.isInteger(start), '起始頁碼必須是整數。');
        const format = String(options.format || '{page} / {total}');
        const text = String(options.text || '').trim();
        if (tool === 'watermark' && options.imageBytes) {
          await processImage(options.imageBytes, options.imageType || 'image/png', {signal}, async img => {
            image = img.jpeg ? await doc.embedJpg(img.data) : await doc.embedPng(img.data);
          });
        } else {
          assert(tool === 'page-numbers' || text, '請輸入浮水印文字，或選取浮水印圖片。');
          font = await fontFor(doc, tool === 'page-numbers' ? pageLabel(format, '0123456789', count) : text);
        }
        for (let i = 0; i < indices.length; i++) {
          progress(i, indices.length, `正在處理第 ${indices[i] + 1} 頁…`);
          const page = doc.getPage(indices[i]), box = pageGeometry(page);
          if (image) {
            const ratio = Math.min(box.width * .5 / image.width, box.height * .5 / image.height);
            const width = image.width * ratio, height = image.height * ratio;
            const y = options.position === 'top' ? box.y + box.height - height - 24 : options.position === 'bottom' ? box.y + 24 : box.y + (box.height - height) / 2;
            page.drawImage(image, { ...box.point((box.width - width) / 2, y), width, height, rotate: degrees(box.rotation), opacity });
          } else {
            const label = tool === 'page-numbers' ? pageLabel(format, start + i, count) : text;
            const labelWidth = font.widthOfTextAtSize(label, size);
            let x = box.x + (box.width - labelWidth) / 2, y = box.y + 20;
            if (tool === 'page-numbers') {
              const position = options.position || 'bottom-center';
              if (position.includes('top')) y = box.y + box.height - size - 20;
              if (position.includes('left')) x = box.x + 24;
              if (position.includes('right')) x = box.x + box.width - labelWidth - 24;
              page.drawText(label, { ...box.point(x, y), font, size, color: rgb(.2, .24, .3), rotate: degrees(box.rotation), opacity });
            } else {
              const angle = finite(options.angle, -35, -180, 180, '角度'), radians = angle * Math.PI / 180;
              const centerY = options.position === 'top' ? box.y + box.height - size - 30 : options.position === 'bottom' ? box.y + size + 30 : box.y + box.height / 2;
              x = box.x + box.width / 2 - labelWidth / 2 * Math.cos(radians) + size / 4 * Math.sin(radians);
              y = centerY - labelWidth / 2 * Math.sin(radians) - size / 4 * Math.cos(radians);
              page.drawText(label, { ...box.point(x, y), font, size, color: rgb(.35, .4, .48), rotate: degrees(angle + box.rotation), opacity });
            }
          }
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        results = [await save(doc, `${sourceName}_${tool === 'watermark' ? '浮水印' : '頁碼'}.pdf`)];
      } else throw new Error('尚未支援此工具：' + tool);
    }
    cancelled(signal);
    if (results.length === 1 && options.outputName) {
      const extension = results[0].name.split('.').pop();
      results[0].name = outputName(options.outputName, extension);
    }
    progress(1, 1, '處理完成。');
    return results;
  }

  global.PDFTools = Object.freeze({ parseRange, inspectPDF, pageLabel, renderDocument, pdfjs, thumbnail, fontFor, unwarpScan, imageRegions, process });
})(typeof window !== 'undefined' ? window : globalThis);
