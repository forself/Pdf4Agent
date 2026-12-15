/* Additional local PDF operations. No document data leaves this browser. */
(function (global) {
  'use strict';

  const PDF_MIME = 'application/pdf';
  const scriptURL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  const MAX_PAGE_PIXELS = 20000000;
  const MAX_DOCUMENT_PIXELS = 160000000;
  const documentFonts = new WeakMap();
  let pdfjsPromise, cjkFontPromise;
  const messages = {
    'zh-TW': {
      optimizeError: '無法無損壓縮此 PDF。請確認檔案完整並可正常開啟。',
      originalKept: '壓縮後沒有變小，已保留原始 PDF。',
      cancelled: '已取消處理。', invalidBytes: '檔案資料格式不正確。', noLibrary: '離線 PDF 元件尚未載入。',
      onePDF: '一次請選取一份 PDF。', twoPDFs: '請選取兩份 PDF 進行比較。', noPages: 'PDF 沒有可處理的頁面。',
      number: '{name}必須介於 {min} 至 {max}。', range: '頁碼格式不正確，請使用 1-3,5 等格式且勿超出頁數。',
      password: '此 PDF 有密碼保護，請先使用解除加密工具。', load: '無法讀取 PDF，檔案可能損壞或格式不相容。',
      size: '頁面或文件的輸出尺寸過大，請降低解析度或分割文件。', image: '無法讀取圖片，請使用 PNG 或 JPG。',
      imageRequired: '請選取要加入的圖片或簽名。', rectangle: '位置與大小必須在頁面範圍內，且寬高須大於零。',
      crop: '裁切邊距總和必須小於頁面的寬度與高度。', text: '請輸入要加入的文字。', textFit: '文字超出指定區域，請縮小字級或加大寬度與高度。', color: '請使用六位數十六進位色碼。',
      kind: '不支援的編輯類型。', formJSON: '表單值必須是有效的 JSON 物件。', formMissing: '找不到表單欄位：{name}',
      formReadonly: '欄位為唯讀：{name}', formUnsupported: '不支援此表單欄位：{name}', formCheck: '核取欄位須使用 true 或 false：{name}',
      formChoice: '欄位值不在可選項目中：{name}', noForms: '此 PDF 沒有可編輯的 AcroForm 欄位（不支援 XFA）。',
      font: '無法載入離線中文字型。', unknown: '未知的 PDF 工具。', repair: '離線修復引擎尚未載入。',
      progress: '正在處理第 {current} / {total} 頁…', preparing: '正在準備本機 PDF 引擎…', complete: '處理完成。',
      compare: 'PDF 視覺比較', original: '原始 A', other: '比較 B', difference: '差異',
      page: '第 {page} 頁', absent: '缺少此頁', metrics: '差異像素：{changed} / {total}（{ratio}%）',
      threshold: '像素通道門檻：{threshold}/255；以目前呈現結果比較，非語意比較。'
    },
    en: {
      optimizeError: 'Lossless compression failed. Check that the PDF opens without errors.',
      originalKept: 'Compression did not reduce the size. The original PDF was kept.',
      cancelled: 'Processing cancelled.', invalidBytes: 'Invalid file data.', noLibrary: 'The offline PDF library has not loaded.',
      onePDF: 'Select one PDF.', twoPDFs: 'Select exactly two PDFs to compare.', noPages: 'The PDF has no pages.',
      number: '{name} must be between {min} and {max}.', range: 'Use page ranges such as 1-3,5 within the document bounds.',
      password: 'This PDF is encrypted. Use Unlock PDF first.', load: 'The PDF could not be read. It may be damaged or unsupported.',
      size: 'The rendered page or document is too large. Lower the resolution or split the document.', image: 'Cannot read this image. Use PNG or JPG.',
      imageRequired: 'Choose an image or signature.', rectangle: 'The placement must fit within the page and have a positive width and height.',
      crop: 'Combined crop margins must be smaller than the page width and height.', text: 'Enter the text to add.', textFit: 'The text does not fit. Use a smaller font or a larger placement area.', color: 'Use a six-digit hexadecimal color.',
      kind: 'Unsupported edit type.', formJSON: 'Form values must be a valid JSON object.', formMissing: 'Unknown form field: {name}',
      formReadonly: 'This field is read-only: {name}', formUnsupported: 'Unsupported form field: {name}', formCheck: 'Use true or false for this checkbox: {name}',
      formChoice: 'The value is not an available option: {name}', noForms: 'This PDF has no editable AcroForm fields (XFA is not supported).',
      font: 'The offline CJK font could not be loaded.', unknown: 'Unknown PDF tool.', repair: 'The offline repair engine has not loaded.',
      progress: 'Processing page {current} / {total}…', preparing: 'Preparing the local PDF engine…', complete: 'Complete.',
      compare: 'Visual PDF comparison', original: 'Original A', other: 'Comparison B', difference: 'Difference',
      page: 'Page {page}', absent: 'Page missing', metrics: 'Changed pixels: {changed} / {total} ({ratio}%)',
      threshold: 'Channel threshold: {threshold}/255; compares rendered appearance, not meaning.'
    },
    ja: {
      optimizeError: '可逆圧縮できません。PDF が正常に開くことを確認してください。',
      originalKept: '圧縮しても小さくならなかったため、元の PDF を保持しました。',
      cancelled: '処理をキャンセルしました。', invalidBytes: 'ファイルデータが無効です。', noLibrary: 'オフライン PDF ライブラリが読み込まれていません。',
      onePDF: 'PDF を1件選択してください。', twoPDFs: '比較する PDF を2件選択してください。', noPages: 'PDF にページがありません。',
      number: '{name}は {min} ～ {max} の範囲で指定してください。', range: '文書内のページを 1-3,5 のように指定してください。',
      password: 'この PDF は暗号化されています。先に暗号化解除を実行してください。', load: 'PDF を読み込めません。破損または未対応の形式の可能性があります。',
      size: 'ページまたは文書が大きすぎます。解像度を下げるか、文書を分割してください。', image: '画像を読み込めません。PNG または JPG を使用してください。',
      imageRequired: '画像または署名を選択してください。', rectangle: '位置とサイズはページ内に収め、幅と高さを正の値にしてください。',
      crop: '余白の合計はページの幅と高さより小さくしてください。', text: '追加する文字を入力してください。', textFit: '文字が領域に収まりません。文字を小さくするか領域を広げてください。', color: '6桁の16進数カラーを指定してください。',
      kind: '未対応の編集形式です。', formJSON: 'フォーム値には有効な JSON オブジェクトを指定してください。', formMissing: 'フォーム項目がありません：{name}',
      formReadonly: '読み取り専用の項目です：{name}', formUnsupported: '未対応のフォーム項目です：{name}', formCheck: 'チェックボックスは true または false を指定してください：{name}',
      formChoice: '選択肢にない値です：{name}', noForms: '編集可能な AcroForm 項目がありません（XFA は未対応）。',
      font: 'オフライン CJK フォントを読み込めません。', unknown: '不明な PDF ツールです。', repair: 'オフライン修復エンジンが読み込まれていません。',
      progress: '{current} / {total} ページを処理中…', preparing: 'ローカル PDF エンジンを準備中…', complete: '処理完了。',
      compare: 'PDF の外観比較', original: '元の A', other: '比較 B', difference: '差分',
      page: '{page} ページ', absent: 'ページなし', metrics: '差分ピクセル：{changed} / {total}（{ratio}%）',
      threshold: 'チャンネルしきい値：{threshold}/255。描画結果の比較であり、意味の比較ではありません。'
    }
  };
  function translator(options = {}) {
    const code = options.locale || options.language || 'zh-TW';
    const dictionary = messages[code] || messages[code.startsWith('ja') ? 'ja' : code.startsWith('en') ? 'en' : 'zh-TW'];
    return (key, values = {}) => String(dictionary[key] || messages.en[key] || key).replace(/\{(\w+)\}/g, (_, name) => values[name] == null ? '' : String(values[name]));
  }
  function ensure(condition, message) { if (!condition) throw new Error(message); }
  function cancelled(signal, t) { if (signal && signal.aborted) throw new DOMException(t('cancelled'), 'AbortError'); }
  function bytes(value, t) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new Error(t('invalidBytes'));
  }
  function finite(value, fallback, min, max, name, t) {
    const number = value == null || value === '' ? fallback : Number(value);
    ensure(Number.isFinite(number) && number >= min && number <= max, t('number', { name, min, max }));
    return number;
  }
  function assetURL(path) { return scriptURL ? new URL('../' + path, scriptURL).href : path; }
  function stem(name) { return String(name || 'document').replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 100) || 'document'; }
  function outputName(options, original, suffix, extension = 'pdf') {
    const requested = options.outputName ? String(options.outputName).replace(new RegExp('\\.' + extension + '$', 'i'), '') : stem(original) + '_' + suffix;
    return (requested.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document') + '.' + extension;
  }
  function result(options, original, suffix, data, mime = PDF_MIME, extension = 'pdf') {
    return { name: outputName(options, original, suffix, extension), bytes: data instanceof Uint8Array ? data : new Uint8Array(data), mime };
  }
  function selection(options, total, t) {
    ensure(Number.isInteger(total) && total > 0, t('noPages'));
    if (options.indices != null) {
      ensure(Array.isArray(options.indices) && options.indices.length > 0, t('range'));
      const selected = options.indices.map(Number);
      ensure(selected.every(index => Number.isInteger(index) && index >= 0 && index < total) && new Set(selected).size === selected.length, t('range'));
      return selected;
    }
    const value = String(options.range || '').trim();
    if (!value) return Array.from({ length: total }, (_, index) => index);
    const selected = [], seen = new Set();
    for (const part of value.split(/[,，]/)) {
      const match = part.trim().match(/^(\d+)\s*(?:[-－–]\s*(\d+))?$/);
      ensure(match, t('range'));
      const first = Number(match[1]), last = match[2] == null ? first : Number(match[2]);
      ensure(Number.isSafeInteger(first) && Number.isSafeInteger(last) && first >= 1 && first <= last && last <= total, t('range'));
      for (let index = first - 1; index < last; index++) {
        ensure(!seen.has(index), t('range')); seen.add(index); selected.push(index);
      }
    }
    return selected;
  }
  async function loadPDF(data, t) {
    ensure(global.PDFLib, t('noLibrary'));
    try {
      const doc = await global.PDFLib.PDFDocument.load(bytes(data, t).slice(), { ignoreEncryption: false, updateMetadata: false });
      ensure(doc.getPageCount() > 0, t('noPages')); return doc;
    } catch (error) {
      if (/password|encrypt/i.test(error.name + ' ' + error.message)) throw new Error(t('password'));
      throw new Error(t('load'));
    }
  }
  async function pdfjs() {
    if (global.Pdf4AgentFileEngines) return global.Pdf4AgentFileEngines.pdfjs();
    if (global.pdfjsLib) return global.pdfjsLib;
    if (!pdfjsPromise) pdfjsPromise = import(assetURL('vendor/pdfjs/pdf.mjs')).then(library => {
      library.GlobalWorkerOptions.workerSrc = assetURL('vendor/pdfjs/pdf.worker.mjs'); return library;
    }).catch(error => { pdfjsPromise = null; throw error; });
    return pdfjsPromise;
  }
  async function renderDocument(data, signal, t) {
    cancelled(signal, t);
    const library = await pdfjs();
    const task = library.getDocument({ data: bytes(data, t).slice(), isEvalSupported: false, useSystemFonts: true,
      cMapUrl: assetURL('vendor/pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: assetURL('vendor/pdfjs/standard_fonts/'), wasmUrl: assetURL('vendor/pdfjs/wasm/'), ...global.Pdf4AgentFileEngines?.pdfOptions });
    let passwordRequired = false;
    const stop = () => { task.destroy().catch(() => {}); };
    task.onPassword = () => { passwordRequired = true; stop(); };
    if (signal) { signal.addEventListener('abort', stop, { once: true }); if (signal.aborted) stop(); }
    try { const doc = await task.promise; cancelled(signal, t); return doc; }
    catch (error) { await task.destroy().catch(() => {}); cancelled(signal, t); throw new Error(t(passwordRequired ? 'password' : 'load')); }
    finally { if (signal) signal.removeEventListener('abort', stop); }
  }
  async function renderPage(doc, index, scale, signal, t, pixelLimit = MAX_PAGE_PIXELS) {
    cancelled(signal, t);
    const page = await doc.getPage(index + 1);
    let canvas, task;
    const stop = () => { if (task) task.cancel(); };
    try {
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.ceil(viewport.width)), height = Math.max(1, Math.ceil(viewport.height));
      ensure(width <= 16384 && height <= 16384 && width * height <= pixelLimit, t('size'));
      canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      task = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' });
      if (signal) { signal.addEventListener('abort', stop, { once: true }); if (signal.aborted) stop(); }
      await task.promise; cancelled(signal, t);
      return { canvas, width: viewport.width / scale, height: viewport.height / scale };
    } catch (error) { if (canvas) canvas.width = canvas.height = 0; cancelled(signal, t); throw error; }
    finally { if (signal) signal.removeEventListener('abort', stop); page.cleanup(); }
  }
  function canvasBytes(canvas, mime, quality, t) {
    return new Promise((resolve, reject) => canvas.toBlob(async blob => {
      if (!blob) { reject(new Error(t('image'))); return; }
      try { resolve(new Uint8Array(await blob.arrayBuffer())); } catch (error) { reject(error); }
    }, mime, quality));
  }
  async function yieldPage(signal, t) { await new Promise(resolve => setTimeout(resolve, 0)); cancelled(signal, t); }
  function notify(context, current, total) {
    if (context.onProgress) context.onProgress({ current, total, message: context.t('progress', { current, total }) });
  }
  function geometry(page) {
    const box = page.getCropBox(), rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const sideways = rotation === 90 || rotation === 270;
    return { width: sideways ? box.height : box.width, height: sideways ? box.width : box.height, rotation,
      point(x, y) {
        if (rotation === 90) return { x: box.x + box.width - y, y: box.y + x };
        if (rotation === 180) return { x: box.x + box.width - x, y: box.y + box.height - y };
        if (rotation === 270) return { x: box.x + y, y: box.y + box.height - x };
        return { x: box.x + x, y: box.y + y };
      }
    };
  }
  function rectangle(options, t) {
    const rect = {
      x: finite(options.x, 10, 0, 100, 'x', t), y: finite(options.y, 10, 0, 100, 'y', t),
      width: finite(options.width, 40, 0.01, 100, 'width', t), height: finite(options.height, 15, 0.01, 100, 'height', t)
    };
    ensure(rect.x + rect.width <= 100.000001 && rect.y + rect.height <= 100.000001, t('rectangle'));
    return rect;
  }
  function color(value, t) {
    const text = String(value || '#1a1a2e'); ensure(/^#[0-9a-f]{6}$/i.test(text), t('color'));
    return global.PDFLib.rgb(parseInt(text.slice(1, 3), 16) / 255, parseInt(text.slice(3, 5), 16) / 255, parseInt(text.slice(5, 7), 16) / 255);
  }
  async function fontFor(doc, text, t) {
    let fonts = documentFonts.get(doc);
    if (!fonts) { fonts = {}; documentFonts.set(doc, fonts); }
    const standard = fonts.standard || (fonts.standard = await doc.embedFont(global.PDFLib.StandardFonts.Helvetica));
    try { standard.encodeText(text); return standard; } catch (_) { /* Use the bundled font for CJK and other supported glyphs. */ }
    await global.Pdf4AgentLoadFontkit?.();
    ensure(global.fontkit, t('font'));
    if (!cjkFontPromise && global.Pdf4AgentAssets) cjkFontPromise = global.Pdf4AgentAssets.prepare('font').then(() => global.Pdf4AgentAssets.bytes('fonts/NotoSansTC-Regular.otf')).catch(error => { cjkFontPromise = null; throw error; });
    if (!cjkFontPromise) cjkFontPromise = fetch(assetURL('fonts/NotoSansTC-Regular.otf')).then(response => {
      ensure(response.ok, t('font')); return response.arrayBuffer();
    }).then(buffer => new Uint8Array(buffer)).catch(error => { cjkFontPromise = null; throw error; });
    doc.registerFontkit(global.fontkit);
    // Static OTF subsetting preserves both outlines and mixed-digit Unicode.
    if (!fonts.cjk) fonts.cjk = await doc.embedFont((await cjkFontPromise).slice(), { subset: true });
    return fonts.cjk;
  }
  async function embeddedImage(doc, data, type, t) {
    ensure(data, t('imageRequired'));
    const value = bytes(data, t);
    try {
      if (/jpe?g/i.test(type || '') || (value[0] === 255 && value[1] === 216)) return await doc.embedJpg(value);
      return await doc.embedPng(value);
    } catch (_) { throw new Error(t('image')); }
  }
  function wrapText(text, font, size, maxWidth) {
    const lines = [];
    for (const paragraph of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      let line = '';
      for (const character of Array.from(paragraph.replace(/\t/g, '    '))) {
        if (line && font.widthOfTextAtSize(line + character, size) > maxWidth) { lines.push(line); line = character; }
        else line += character;
      }
      lines.push(line);
    }
    return lines;
  }
  async function crop(context) {
    const { options, files, t, signal } = context, doc = await loadPDF(files[0].bytes, t);
    const selected = selection(options, doc.getPageCount(), t);
    const left = finite(options.left, 0, 0, 14400, 'left', t), right = finite(options.right, 0, 0, 14400, 'right', t);
    const top = finite(options.top, 0, 0, 14400, 'top', t), bottom = finite(options.bottom, 0, 0, 14400, 'bottom', t);
    for (let index = 0; index < selected.length; index++) {
      cancelled(signal, t);
      const page = doc.getPage(selected[index]), g = geometry(page);
      ensure(left + right < g.width && top + bottom < g.height, t('crop'));
      const corners = [g.point(left, bottom), g.point(g.width - right, bottom), g.point(left, g.height - top), g.point(g.width - right, g.height - top)];
      const minX = Math.min(...corners.map(p => p.x)), minY = Math.min(...corners.map(p => p.y));
      page.setCropBox(minX, minY, Math.max(...corners.map(p => p.x)) - minX, Math.max(...corners.map(p => p.y)) - minY);
      notify(context, index + 1, selected.length); await yieldPage(signal, t);
    }
    return [result(options, files[0].name, 'cropped', await doc.save())];
  }
  async function edit(context, signature = false) {
    const { options, files, t, signal } = context, doc = await loadPDF(files[0].bytes, t);
    const selected = selection(options, doc.getPageCount(), t), rect = rectangle(options, t);
    const kind = signature ? 'image' : options.kind || 'text';
    ensure(['text', 'image', 'rectangle'].includes(kind), t('kind'));
    const opacity = finite(options.opacity, 1, 0, 1, 'opacity', t);
    let font, image, text, size, fill;
    if (kind === 'text') {
      text = String(options.text == null ? '' : options.text); ensure(text.trim(), t('text'));
      font = await fontFor(doc, text, t); size = finite(options.fontSize, 20, 4, 500, 'fontSize', t); fill = color(options.color, t);
    } else if (kind === 'image') image = await embeddedImage(doc, signature ? options.signatureBytes : options.imageBytes, signature ? options.signatureType : options.imageType, t);
    else fill = color(options.color, t);
    for (let index = 0; index < selected.length; index++) {
      cancelled(signal, t);
      const page = doc.getPage(selected[index]), g = geometry(page);
      const x = rect.x / 100 * g.width, top = rect.y / 100 * g.height, width = rect.width / 100 * g.width, height = rect.height / 100 * g.height;
      if (kind === 'text') {
        const lineHeight = size * 1.2, lines = wrapText(text, font, size, width);
        ensure(size + (lines.length - 1) * lineHeight <= height && lines.every(line => font.widthOfTextAtSize(line, size) <= width + .001), t('textFit'));
        for (let line = 0; line < lines.length; line++) {
          const point = g.point(x, g.height - top - size - line * lineHeight);
          if (lines[line]) page.drawText(lines[line], { ...point, font, size, color: fill, opacity, rotate: global.PDFLib.degrees(g.rotation) });
        }
      } else if (kind === 'image') {
        const scale = Math.min(width / image.width, height / image.height), w = image.width * scale, h = image.height * scale;
        const point = g.point(x + (width - w) / 2, g.height - top - height + (height - h) / 2);
        page.drawImage(image, { ...point, width: w, height: h, opacity, rotate: global.PDFLib.degrees(g.rotation) });
      } else {
        const point = g.point(x, g.height - top - height);
        page.drawRectangle({ ...point, width, height, color: fill, opacity, rotate: global.PDFLib.degrees(g.rotation) });
      }
      notify(context, index + 1, selected.length); await yieldPage(signal, t);
    }
    return [result(options, files[0].name, signature ? 'signed' : 'edited', await doc.save())];
  }
  async function rasterize(context, redact = false) {
    const { options, files, t, signal } = context;
    const scale = finite(options.scale, 1.5, .25, 4, 'scale', t), quality = finite(options.quality, .75, .1, 1, 'quality', t);
    const source = await renderDocument(files[0].bytes, signal, t);
    const target = await global.PDFLib.PDFDocument.create();
    let totalPixels = 0;
    try {
      const selected = new Set(selection(options, source.numPages, t));
      const rects = redact ? (Array.isArray(options.rectangles) ? options.rectangles : [options]).map(item => rectangle(item, t)) : [];
      if (redact) ensure(rects.length > 0, t('rectangle'));
      // Every page is rebuilt, including unselected pages. No source objects,
      // text layers, annotations, attachments, form values, or metadata are copied.
      for (let index = 0; index < source.numPages; index++) {
        let rendered;
        try {
          rendered = await renderPage(source, index, scale, signal, t);
          const { canvas, width, height } = rendered;
          totalPixels += canvas.width * canvas.height; ensure(totalPixels <= MAX_DOCUMENT_PIXELS, t('size'));
          if (redact && selected.has(index)) {
            const ctx = canvas.getContext('2d'); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000000';
            for (const rect of rects) {
              // Round outward: no partially covered edge pixels survive.
              const x = Math.floor(rect.x / 100 * canvas.width), y = Math.floor(rect.y / 100 * canvas.height);
              const endX = Math.ceil((rect.x + rect.width) / 100 * canvas.width), endY = Math.ceil((rect.y + rect.height) / 100 * canvas.height);
              ctx.fillRect(x, y, endX - x, endY - y);
            }
          }
          const data = await canvasBytes(canvas, redact ? 'image/png' : 'image/jpeg', quality, t);
          cancelled(signal, t);
          const image = redact ? await target.embedPng(data) : await target.embedJpg(data);
          const page = target.addPage([width, height]); page.drawImage(image, { x: 0, y: 0, width, height });
        } finally { if (rendered) rendered.canvas.width = rendered.canvas.height = 0; }
        notify(context, index + 1, source.numPages); await yieldPage(signal, t);
      }
      target.setProducer('Offline PDF Toolbox'); target.setCreator('Offline PDF Toolbox');
      const data = await target.save(); cancelled(signal, t);
      return [result(options, files[0].name, redact ? 'redacted' : 'compressed', data)];
    } finally { await source.destroy(); }
  }
  async function compress(context) {
    const {files, options, signal, onProgress, t} = context;
    const original = bytes(files[0].bytes, t);
    const mode = options.compressionMode ?? 'raster';
    let output, keptOriginal = false;
    if (mode === 'raster') {
      [output] = await rasterize(context);
    } else {
      ensure(mode === 'lossless' && global.PDFSecurity, t('optimizeError'));
      // Apply the same protected-document policy as the editor. A warning
      // from QPDF is a failure here. Only the repair tool accepts recovery.
      const count = (await loadPDF(original, t)).getPageCount();
      cancelled(signal, t);
      try {
        [output] = await global.PDFSecurity.process({tool:'optimize', files, options, signal,
          onProgress: ({current, total}) => onProgress?.({current, total, message:t('preparing')})});
      } catch (error) {
        cancelled(signal, t);
        throw new Error(t('optimizeError'), {cause:error});
      }
      cancelled(signal, t);
      if (output.bytes.length >= original.length) {
        keptOriginal = true;
        output.bytes = original.slice();
        output.warnings = [t('originalKept')];
      } else {
        ensure((await loadPDF(output.bytes, t)).getPageCount() === count, t('optimizeError'));
      }
    }
    output.compression = {mode, inputBytes:original.length, outputBytes:output.bytes.length, keptOriginal};
    return [output];
  }
  async function compare(context) {
    const { options, files, t, signal } = context;
    const scale = finite(options.scale, 1, .25, 3, 'scale', t), threshold = finite(options.threshold, 20, 0, 255, 'threshold', t);
    let first, second;
    const target = await global.PDFLib.PDFDocument.create(), comparisons = [];
    const headerText = [t('compare'), t('original'), t('other'), t('difference'), t('page', { page: '1234567890' }), t('absent'), t('metrics', { changed: 0, total: 0, ratio: 0 }), t('threshold', { threshold })].join(' ');
    const font = await fontFor(target, headerText, t);
    try {
      first = await renderDocument(files[0].bytes, signal, t); second = await renderDocument(files[1].bytes, signal, t);
      const total = Math.max(first.numPages, second.numPages); let totalPixels = 0;
      for (let index = 0; index < total; index++) {
        let a, b, left, right, diff;
        try {
          if (index < first.numPages) a = await renderPage(first, index, scale, signal, t, 4000000);
          if (index < second.numPages) b = await renderPage(second, index, scale, signal, t, 4000000);
          const width = Math.max(a ? a.canvas.width : 0, b ? b.canvas.width : 0), height = Math.max(a ? a.canvas.height : 0, b ? b.canvas.height : 0);
          ensure(width * height <= 4000000, t('size')); totalPixels += width * height; ensure(totalPixels <= MAX_DOCUMENT_PIXELS, t('size'));
          const makeCanvas = () => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height); return canvas; };
          left = makeCanvas(); right = makeCanvas(); diff = makeCanvas();
          if (a) left.getContext('2d').drawImage(a.canvas, 0, 0);
          if (b) right.getContext('2d').drawImage(b.canvas, 0, 0);
          const leftPixels = left.getContext('2d').getImageData(0, 0, width, height).data;
          const rightPixels = right.getContext('2d').getImageData(0, 0, width, height).data;
          const diffContext = diff.getContext('2d'), heatmap = diffContext.createImageData(width, height);
          let changedPixels = 0;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const offset = (y * width + x) * 4;
              const outsideA = !a || x >= a.canvas.width || y >= a.canvas.height;
              const outsideB = !b || x >= b.canvas.width || y >= b.canvas.height;
              const changed = outsideA !== outsideB || Math.max(Math.abs(leftPixels[offset] - rightPixels[offset]), Math.abs(leftPixels[offset + 1] - rightPixels[offset + 1]), Math.abs(leftPixels[offset + 2] - rightPixels[offset + 2])) > threshold;
              if (changed) { changedPixels++; heatmap.data[offset] = 225; heatmap.data[offset + 1] = 40; heatmap.data[offset + 2] = 65; }
              else { const gray = Math.round((leftPixels[offset] + leftPixels[offset + 1] + leftPixels[offset + 2]) / 3 * .18 + 205); heatmap.data[offset] = heatmap.data[offset + 1] = heatmap.data[offset + 2] = gray; }
              heatmap.data[offset + 3] = 255;
            }
            if (y % 128 === 0) await yieldPage(signal, t);
          }
          diffContext.putImageData(heatmap, 0, 0);
          const metric = { page: index + 1, changedPixels, totalPixels: width * height, ratio: changedPixels / (width * height), missingA: !a, missingB: !b };
          comparisons.push(metric);
          const page = target.addPage([841.89, 595.28]);
          const ink = global.PDFLib.rgb(.1, .1, .16);
          page.drawText(t('compare') + ' · ' + t('page', { page: index + 1 }), { x: 24, y: 568, font, size: 15, color: ink });
          page.drawText(t('metrics', { changed: changedPixels, total: width * height, ratio: (metric.ratio * 100).toFixed(3) }), { x: 24, y: 546, font, size: 10, color: ink });
          page.drawText(t('threshold', { threshold }), { x: 24, y: 22, font, size: 8, color: ink });
          const images = [left, right, diff], labels = [t('original'), t('other'), t('difference')];
          const columnWidth = (841.89 - 64) / 3, availableHeight = 478;
          for (let column = 0; column < 3; column++) {
            const x = 24 + column * (columnWidth + 8);
            page.drawText(labels[column] + ((column === 0 && !a) || (column === 1 && !b) ? ' (' + t('absent') + ')' : ''), { x, y: 522, font, size: 10, color: ink });
            const image = await target.embedPng(await canvasBytes(images[column], 'image/png', 1, t));
            const ratio = Math.min(columnWidth / width, availableHeight / height), w = width * ratio, h = height * ratio;
            page.drawImage(image, { x: x + (columnWidth - w) / 2, y: 36 + (availableHeight - h), width: w, height: h });
          }
        } finally {
          for (const item of [a && a.canvas, b && b.canvas, left, right, diff]) if (item) item.width = item.height = 0;
        }
        notify(context, index + 1, total); await yieldPage(signal, t);
      }
      target.setTitle(t('compare'));
      target.setSubject(JSON.stringify({ format: 'pdf-toolbox-visual-comparison-v1', threshold, scale, comparisons }));
      const output = result(options, files[0].name, 'comparison', await target.save()); output.comparisons = comparisons;
      return [output];
    } finally { if (first) await first.destroy(); if (second) await second.destroy(); }
  }
  function textFromContent(content) {
    const lines = []; let line = '', lastY, lastEndX;
    for (const item of content.items) {
      if (typeof item.str !== 'string') continue;
      const x = item.transform[4], y = item.transform[5], height = Math.abs(item.height || item.transform[3] || 10);
      if (line && lastY != null && Math.abs(y - lastY) > Math.max(2, height * .45)) { lines.push(line.trimEnd()); line = ''; }
      if (line && item.str && !/\s$/.test(line) && !/^\s/.test(item.str) && x > (lastEndX == null ? x : lastEndX) + Math.max(1, height * .12)) line += ' ';
      line += item.str; lastY = y; lastEndX = x + item.width;
      if (item.hasEOL) { lines.push(line.trimEnd()); line = ''; lastY = lastEndX = undefined; }
    }
    if (line) lines.push(line.trimEnd());
    return lines.join('\n');
  }
  async function extractText(context, markdown = false) {
    const { options, files, t, signal } = context, doc = await renderDocument(files[0].bytes, signal, t);
    try {
      const selected = selection(options, doc.numPages, t), sections = [];
      for (let index = 0; index < selected.length; index++) {
        cancelled(signal, t);
        const page = await doc.getPage(selected[index] + 1);
        try {
          const text = textFromContent(await page.getTextContent());
          if (markdown) {
            // Plain text is escaped, so document text cannot inject Markdown HTML.
            const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\\`*_{}\[\]#!|])/g, '\\$1');
            sections.push('## ' + t('page', { page: selected[index] + 1 }) + '\n\n' + escaped);
          } else sections.push(text);
        } finally { page.cleanup(); }
        notify(context, index + 1, selected.length); await yieldPage(signal, t);
      }
      const data = new TextEncoder().encode(sections.join(markdown ? '\n\n---\n\n' : '\n\f\n') + '\n');
      return [result(options, files[0].name, markdown ? 'text' : 'text', data, markdown ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8', markdown ? 'md' : 'txt')];
    } finally { await doc.destroy(); }
  }
  function formInfo(field) {
    const P = global.PDFLib;
    let type = 'unsupported', value = null, options;
    if (field instanceof P.PDFTextField) { type = 'text'; value = field.getText() || ''; }
    else if (field instanceof P.PDFCheckBox) { type = 'checkbox'; value = field.isChecked(); }
    else if (field instanceof P.PDFDropdown) { type = 'dropdown'; value = field.getSelected(); options = field.getOptions(); }
    else if (field instanceof P.PDFOptionList) { type = 'option-list'; value = field.getSelected(); options = field.getOptions(); }
    else if (field instanceof P.PDFRadioGroup) { type = 'radio'; value = field.getSelected() || ''; options = field.getOptions(); }
    else if (P.PDFSignature && field instanceof P.PDFSignature) type = 'signature';
    return { name: field.getName(), type, value, ...(options ? { options } : {}), readOnly: field.isReadOnly() };
  }
  async function inspectForms(data, options = {}) {
    const t = translator(options), doc = await loadPDF(data, t);
    return doc.getForm().getFields().map(formInfo);
  }
  function flattenForm(doc, form, fields) {
    // pdf-lib 1.17.1 removes an appearance-stream reference from /Annots
    // instead of the widget reference before deleting the widget object.
    // Snapshot the actual widget entries, so that no dangling annotation
    // references remain after flattening. Other annotations stay intact.
    const widgetDictionaries = new Set(fields.flatMap(field => field.acroField.getWidgets().map(widget => widget.dict)));
    const pages = doc.getPages().map(page => {
      const entries = new Set(), annotations = page.node.Annots();
      if (annotations) for (let index = 0; index < annotations.size(); index++) {
        const entry = annotations.get(index);
        if (widgetDictionaries.has(doc.context.lookup(entry))) entries.add(entry);
      }
      return { page, entries };
    });
    form.flatten({ updateFieldAppearances: false });
    for (const { page, entries } of pages) {
      const annotations = page.node.Annots();
      if (!annotations) continue;
      for (let index = annotations.size() - 1; index >= 0; index--) {
        if (entries.has(annotations.get(index))) annotations.remove(index);
      }
      if (annotations.size() === 0) page.node.delete(global.PDFLib.PDFName.of('Annots'));
    }
    // No interactive fields remain. Drop the obsolete form dictionary too,
    // including calculation-order entries that can still reference old fields.
    doc.catalog.delete(global.PDFLib.PDFName.of('AcroForm'));
  }
  async function forms(context) {
    const { options, files, t, signal } = context, doc = await loadPDF(files[0].bytes, t), form = doc.getForm(), fields = form.getFields();
    ensure(fields.length > 0, t('noForms'));
    let values = options.formValues == null || options.formValues === '' ? {} : options.formValues;
    if (typeof values === 'string') { try { values = JSON.parse(values); } catch (_) { throw new Error(t('formJSON')); } }
    ensure(values && typeof values === 'object' && !Array.isArray(values), t('formJSON'));
    const entries = Object.entries(values), P = global.PDFLib;
    for (let index = 0; index < entries.length; index++) {
      cancelled(signal, t);
      const [name, value] = entries[index], field = fields.find(item => item.getName() === name);
      ensure(field, t('formMissing', { name })); ensure(!field.isReadOnly(), t('formReadonly', { name }));
      if (field instanceof P.PDFTextField) field.setText(value == null ? '' : String(value));
      else if (field instanceof P.PDFCheckBox) { ensure(typeof value === 'boolean', t('formCheck', { name })); if (value) field.check(); else field.uncheck(); }
      else if (field instanceof P.PDFDropdown || field instanceof P.PDFOptionList || field instanceof P.PDFRadioGroup) {
        if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) field.clear();
        else {
          const selected = Array.isArray(value) ? value.map(String) : [String(value)], available = field.getOptions();
          ensure(selected.every(item => available.includes(item)), t('formChoice', { name }));
          if (field instanceof P.PDFRadioGroup) { ensure(selected.length === 1, t('formChoice', { name })); field.select(selected[0]); }
          else { ensure(selected.length <= 1 || field.isMultiselect(), t('formChoice', { name })); field.select(selected); }
        }
      } else throw new Error(t('formUnsupported', { name }));
      notify(context, index + 1, Math.max(1, entries.length)); await yieldPage(signal, t);
    }
    for (const field of fields) {
      cancelled(signal, t);
      if (!field.needsAppearancesUpdate()) continue;
      if (field instanceof P.PDFTextField || field instanceof P.PDFDropdown || field instanceof P.PDFOptionList) {
        const info = formInfo(field), value = Array.isArray(info.value) ? info.value.join(' ') : String(info.value || '');
        const font = await fontFor(doc, value + ' ' + (info.options || []).join(' '), t);
        // Refit changed values rather than retaining a size measured with the
        // original field's font. Keep ASCII fields in Helvetica independently
        // of other fields that need the bundled CJK font.
        try { field.setFontSize(0); }
        catch (_) {
          // PDF fields without their own /DA need a first public appearance
          // update to establish it before the public font-size API can run.
          field.updateAppearances(font); field.setFontSize(0);
        }
        field.updateAppearances(font);
      } else field.defaultUpdateAppearances();
    }
    if (options.flatten === true || options.flatten === 'true') flattenForm(doc, form, fields);
    const data = await doc.save({ updateFieldAppearances: false }); cancelled(signal, t);
    return [result(options, files[0].name, options.flatten === true || options.flatten === 'true' ? 'form_flattened' : 'form_filled', data)];
  }
  async function process({ tool, files = [], options = {}, onProgress, signal } = {}) {
    const t = translator(options); cancelled(signal, t);
    ensure(global.PDFLib, t('noLibrary'));
    ensure(files.length === (tool === 'compare' ? 2 : 1), t(tool === 'compare' ? 'twoPDFs' : 'onePDF'));
    for (const file of files) ensure(file && bytes(file.bytes, t).length > 0, t('invalidBytes'));
    const context = { tool, files, options, onProgress, signal, t };
    if (onProgress) onProgress({ current: 0, total: 1, message: t('preparing') });
    let outputs;
    if (tool === 'crop') outputs = await crop(context);
    else if (tool === 'compress') outputs = await compress(context);
    else if (tool === 'edit') outputs = await edit(context);
    else if (tool === 'sign') outputs = await edit(context, true);
    else if (tool === 'redact-raster') outputs = await rasterize(context, true);
    else if (tool === 'compare') outputs = await compare(context);
    else if (tool === 'extract-text') outputs = await extractText(context);
    else if (tool === 'pdf-markdown') outputs = await extractText(context, true);
    else if (tool === 'forms') outputs = await forms(context);
    else if (tool === 'repair') {
      ensure(global.PDFSecurity, t('repair'));
      outputs = await global.PDFSecurity.process({ tool: 'repair', files, options, onProgress, signal });
    } else throw new Error(t('unknown'));
    cancelled(signal, t);
    if (onProgress) onProgress({ current: 1, total: 1, message: t('complete') });
    return outputs;
  }
  global.PDFAdvanced = Object.freeze({ process, inspectForms });
})(window);
