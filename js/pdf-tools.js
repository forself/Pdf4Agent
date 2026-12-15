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
  async function inspectPDF(data) {
    const doc = await loadPDF(data);
    return { pageCount: doc.getPageCount(), pages: doc.getPages().map(page => ({ ...page.getSize(), rotation: page.getRotation().angle })) };
  }
  async function renderDocument(data, signal) {
    cancelled(signal);
    const library = await pdfjs();
    cancelled(signal);
    const loadingTask = library.getDocument({ data: bytes(data).slice(), isEvalSupported: false, useSystemFonts: true,
      cMapUrl: assetURL('vendor/pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: assetURL('vendor/pdfjs/standard_fonts/'), wasmUrl: assetURL('vendor/pdfjs/wasm/'), ...global.Pdf4AgentFileEngines?.pdfOptions });
    let passwordRequired = false;
    let destroying;
    const stop = () => destroying ||= loadingTask.destroy().catch(() => {});
    loadingTask.onPassword = () => { passwordRequired = true; stop(); };
    signal?.addEventListener('abort', stop, {once:true});
    try {
      const doc = await loadingTask.promise;
      cancelled(signal);
      return doc;
    }
    catch (error) {
      await stop();
      cancelled(signal);
      if (passwordRequired || /password|encrypt/i.test(error.name + ' ' + error.message)) throw new Error('此 PDF 有密碼保護，目前無法預覽或轉換。');
      throw new Error('PDF 預覽失敗：' + error.message);
    } finally { signal?.removeEventListener('abort', stop); }
  }
  async function canvasForPage(doc, index, scale, signal) {
    cancelled(signal);
    const page = await doc.getPage(index + 1);
    let canvas, task;
    const stop = () => task.cancel();
    try {
      cancelled(signal);
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.ceil(viewport.width)), height = Math.max(1, Math.ceil(viewport.height));
      assert(width <= 16384 && height <= 16384 && width * height <= 32000000, '此頁的輸出尺寸過大，請降低解析度。');
      canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      task = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' });
      signal?.addEventListener('abort', stop, { once: true });
      await task.promise;
      cancelled(signal);
      return canvas;
    } catch (error) { if (canvas) canvas.width = canvas.height = 0; cancelled(signal); throw error; }
    finally { signal?.removeEventListener('abort', stop); page.cleanup(); }
  }
  // A preview owns one PDF.js document. Page changes cancel only the render,
  // while replacing the file disposes the worker transport and parsed document.
  async function openPreview(data, signal) {
    const doc = await renderDocument(data, signal);
    let closing;
    async function render(pageIndex = 0, scale = .3, pageSignal) {
      cancelled(pageSignal);
      if (closing) throw new DOMException('已取消處理。', 'AbortError');
      assert(Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < doc.numPages, '預覽頁碼超出範圍。');
      const canvas = await canvasForPage(doc, pageIndex, finite(scale, .3, .05, 2, '預覽倍率'), pageSignal);
      try { return { url: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }; }
      finally { canvas.width = canvas.height = 0; }
    }
    return {pageCount:doc.numPages, render, close:() => closing ||= doc.destroy()};
  }
  async function thumbnail(data, pageIndex = 0, scale = 0.3) {
    const preview = await openPreview(data);
    try { return await preview.render(pageIndex, scale); }
    finally { await preview.close(); }
  }
  function canvasBytes(canvas, mime, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(async blob => {
      if (!blob) return reject(new Error('圖片輸出失敗，請降低解析度後重試。'));
      try { resolve(new Uint8Array(await blob.arrayBuffer())); } catch (error) { reject(error); }
    }, mime, quality));
  }
  async function normalizeImage(data, type) {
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
      canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const jpeg = /jpe?g/i.test(type || '');
      const context = canvas.getContext('2d');
      if (jpeg) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height); }
      context.drawImage(drawable, 0, 0);
      return { width, height, jpeg, data: await canvasBytes(canvas, jpeg ? 'image/jpeg' : 'image/png', .94) };
    } finally {
      if (drawable && drawable.close) drawable.close();
      if (objectURL) URL.revokeObjectURL(objectURL);
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  async function copyPages(doc, indices, signal, destination) {
    const { PDFDocument, PDFObjectCopier, PDFPage } = global.PDFLib;
    const out = destination || await PDFDocument.create();
    // Each pdf-lib copyPages call starts a new object map. Keep one per
    // source/destination pair so shared images and fonts survive batch yields.
    await doc.flush();
    const pages = doc.getPages();
    const copier = PDFObjectCopier.for(doc.context, out.context);
    for (let offset = 0; offset < indices.length; offset++) {
      cancelled(signal);
      const node = copier.copy(pages[indices[offset]].node);
      out.addPage(PDFPage.of(node, out.context.register(node), out));
      if ((offset + 1) % 25 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    return out;
  }
  async function fontFor(doc, text) {
    try {
      const standard = await doc.embedFont(global.PDFLib.StandardFonts.Helvetica);
      standard.encodeText(text);
      return standard;
    } catch (_) {
      await global.Pdf4AgentLoadFontkit?.();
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
    // Enforce the caller's cumulative bound before retaining the next output.
    let outputBytes = 0;
    const appendOutput = result => {
      outputBytes += result.bytes.byteLength;
      if (outputBytes > request.maxOutputBytes) {
        throw Object.assign(new Error('Combined output bytes exceed the result limit.'), {code:'RESOURCE_LIMIT'});
      }
      results.push(result);
    };

    if (tool === 'merge') {
      const doc = await PDFDocument.create();
      for (let i = 0; i < files.length; i++) {
        progress(i, files.length, `正在合併第 ${i + 1}／${files.length} 份文件…`);
        const src = await loadPDF(files[i].bytes, files[i].name);
        const indices = parseRange(files[i].range, src.getPageCount());
        await copyPages(src, indices, signal, doc);
        if (i % 8 === 7) await new Promise(resolve => setTimeout(resolve, 0));
      }
      results = [await save(doc, '合併文件.pdf')];
    } else if (tool === 'images') {
      const doc = await PDFDocument.create();
      const margin = finite(options.margin, 20, 0, 200, '邊界');
      for (let i = 0; i < files.length; i++) {
        progress(i, files.length, `正在轉換第 ${i + 1}／${files.length} 張圖片…`);
        const image = await normalizeImage(files[i].bytes, files[i].type || (/\.jpe?g$/i.test(files[i].name) ? 'image/jpeg' : 'image/png'));
        cancelled(signal);
        const embedded = image.jpeg ? await doc.embedJpg(image.data) : await doc.embedPng(image.data);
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
      results = [await save(doc, '圖片文件.pdf')];
    } else if (tool === 'pdf-images') {
      assert(files.length === 1, 'PDF 轉圖片一次請選取一份 PDF。');
      const doc = await renderDocument(files[0].bytes, signal);
      results = [];
      try {
        const indices = selectedPages(options, doc.numPages);
        const scale = finite(options.scale, 1.5, .25, 4, '輸出倍率');
        const quality = finite(options.quality, .85, .1, 1, '圖片品質');
        const jpeg = options.format === 'jpeg' || options.format === 'jpg', mime = jpeg ? 'image/jpeg' : 'image/png', ext = jpeg ? 'jpg' : 'png';
        for (let i = 0; i < indices.length; i++) {
          progress(i, indices.length, `正在輸出第 ${indices[i] + 1} 頁…`);
          const canvas = await canvasForPage(doc, indices[i], scale, signal);
          try { appendOutput(fileResult(`${sourceName}_第${String(indices[i] + 1).padStart(3, '0')}頁.${ext}`, await canvasBytes(canvas, mime, quality), mime)); }
          finally { canvas.width = canvas.height = 0; }
        }
      } finally { await doc.destroy(); }
    } else {
      assert(files.length === 1, '此工具一次請選取一份 PDF。');
      const doc = await loadPDF(files[0].bytes, files[0].name), count = doc.getPageCount();
      const indices = selectedPages(options, count);
      if (tool === 'split') {
        let groupCount, groupAt;
        if (options.splitMode === 'ranges') {
          assert(String(options.ranges || '').trim(), '請填寫分割範圍，例如 1-3;4-6。');
          const ranges = String(options.ranges).split(/[;；\n]/);
          assert(ranges.every(group => group.trim()), '分割範圍不可留白。');
          groupCount = ranges.length;
          groupAt = index => parseRange(ranges[index], count);
        } else {
          const every = options.splitMode === 'every' ? finite(options.every, 1, 1, 100000, '每份頁數') : 1;
          assert(Number.isInteger(every), '每份頁數必須是整數。');
          groupCount = Math.ceil(indices.length / every);
          groupAt = index => indices.slice(index * every, (index + 1) * every);
        }
        results = [];
        for (let i = 0; i < groupCount; i++) {
          progress(i, groupCount, `正在分割第 ${i + 1}／${groupCount} 份…`);
          const out = await copyPages(doc, groupAt(i), signal);
          cancelled(signal);
          appendOutput(fileResult(`${sourceName}_分割${String(i + 1).padStart(3, '0')}.pdf`, await out.save()));
          if (i % 8 === 7) await new Promise(resolve => setTimeout(resolve, 0));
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
          const img = await normalizeImage(options.imageBytes, options.imageType || 'image/png');
          image = img.jpeg ? await doc.embedJpg(img.data) : await doc.embedPng(img.data);
        } else {
          assert(tool === 'page-numbers' || text, '請輸入浮水印文字，或選取浮水印圖片。');
          font = await fontFor(doc, tool === 'page-numbers' ? format.replace(/\{page\}/g, '0123456789').replace(/\{total\}/g, String(count)) : text);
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
            const label = tool === 'page-numbers' ? format.replace(/\{page\}/g, String(start + i)).replace(/\{total\}/g, String(count)) : text;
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

  global.PDFTools = Object.freeze({ parseRange, inspectPDF, openPreview, thumbnail, fontFor, process });
})(typeof window !== 'undefined' ? window : globalThis);
