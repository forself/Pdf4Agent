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
      redactCanvas: '將頁面改以影像重建需要瀏覽器的 canvas。', redactCheck: '遮蔽自我檢查未通過（第 {page} 頁：{reason}），未產生檔案。', redactLeak: '遮蔽自我檢查發現已移除的文字仍留在檔案資料中，未產生檔案。',
      redactImagePages: '第 {pages} 頁無法在內容層處理，已改為影像重建；這些頁面的文字無法再搜尋。', redactResidual: '內嵌字型仍保留被移除字元的字形與字元對應，其餘文字的位置也可能透露被移除內容的長度。',
      redactEdge: '有 {count} 個只碰到框邊的字元被保留；若要一併移除，請把框放大。', redactElsewhere: '被移除的文字仍出現在框外：第 {pages} 頁。',
      redactImageColors: '部分被遮住的圖片已重新編碼為 RGB，顏色可能與原圖略有差異。', redactRemoved: '為安全起見已移除：{items}。',
      threshold: '像素通道門檻：{threshold}/255；以目前呈現結果比較，非語意比較。'
    },
    en: {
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
      redactCanvas: 'Rebuilding a page as an image needs a browser canvas.', redactCheck: 'The redaction self-check failed (page {page}: {reason}). No file was produced.', redactLeak: 'The redaction self-check found removed text still stored in the file. No file was produced.',
      redactImagePages: 'Pages {pages} could not be redacted at the content level and were rebuilt as images. Their text is no longer searchable.', redactResidual: 'Embedded fonts still contain the shapes and character mappings of removed characters, and the positions of the remaining text can hint at the length of what was removed.',
      redactEdge: '{count} characters that only touch a box edge were kept. Enlarge the box to remove them.', redactElsewhere: 'Removed text still appears outside the boxes on pages {pages}.',
      redactImageColors: 'Partly covered images were re-encoded as RGB. Colors may differ slightly from the original.', redactRemoved: 'Removed for safety: {items}.',
      threshold: 'Channel threshold: {threshold}/255; compares rendered appearance, not meaning.'
    },
    ja: {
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
      redactCanvas: 'ページを画像として再構築するにはブラウザーの canvas が必要です。', redactCheck: '墨消しの自己検査に失敗しました（{page} ページ：{reason}）。ファイルは作成されていません。', redactLeak: '墨消しの自己検査で、削除した文字がファイル内に残っていることが見つかりました。ファイルは作成されていません。',
      redactImagePages: '{pages} ページはコンテンツ単位で処理できず、画像として再構築しました。これらのページの文字は検索できません。', redactResidual: '埋め込みフォントには削除した文字の字形と文字対応が残り、残りの文字の位置から削除内容の長さが推測される可能性があります。',
      redactEdge: '枠の端に触れているだけの {count} 文字は残しました。削除するには枠を広げてください。', redactElsewhere: '削除した文字が枠の外にも残っています：{pages} ページ。',
      redactImageColors: '一部が覆われた画像は RGB で再エンコードしました。色が元の画像とわずかに異なる場合があります。', redactRemoved: '安全のため削除しました：{items}。',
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
  // ---- Content-level redaction (tool "redact") ----
  // Removes the glyphs, image pixels, vector paths and annotations under each box
  // from the page itself, scrubs document strings that repeat the removed text,
  // drops unreachable objects, then paints the boxes. A page the engine cannot
  // handle with certainty is rebuilt as an image instead (fail closed), and the
  // output is re-read and checked before it is returned.
  const REDACT_COVER = .3, REDACT_MAX_BOXES = 1000;
  const IDENTITY = [1, 0, 0, 1, 0, 0];
  function unsupported(reason) { throw Object.assign(new Error(reason), { unsupported: true }); }
  function mul(m, n) { return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]; }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  function bounds(m, x0, y0, x1, y1) {
    const p = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
    return [Math.min(...p.map(v => v[0])), Math.min(...p.map(v => v[1])), Math.max(...p.map(v => v[0])), Math.max(...p.map(v => v[1]))];
  }
  function overlap(b, r) { return [Math.min(b[2], r[2]) - Math.max(b[0], r[0]), Math.min(b[3], r[3]) - Math.max(b[1], r[1])]; }
  function touches(b, rects) { return rects.some(r => { const [x, y] = overlap(b, r); return x > 1e-3 && y > 1e-3; }); }
  // A glyph goes when a box covers at least 30% of its advance width and of its height.
  // A glyph that only grazes an edge stays and is counted in the report.
  function covered(b, rects) {
    const w = b[2] - b[0], h = b[3] - b[1];
    return rects.some(r => { const [x, y] = overlap(b, r); return x > 1e-3 && y > 1e-3 && x >= REDACT_COVER * w && y >= REDACT_COVER * h; });
  }
  function within(b, rects) { return rects.some(r => b[0] >= r[0] - 1e-6 && b[1] >= r[1] - 1e-6 && b[2] <= r[2] + 1e-6 && b[3] <= r[3] + 1e-6); }
  const WHITE = new Set([0, 9, 10, 12, 13, 32]), DELIMS = new Set(Array.from('()<>[]{}/%', c => c.charCodeAt(0)));
  const isWhite = c => WHITE.has(c), isDelim = c => WHITE.has(c) || DELIMS.has(c);
  function latin(b, start, end) { let out = ''; for (let i = start; i < end; i++) out += String.fromCharCode(b[i]); return out; }
  function concatBytes(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const encodeLatin = text => Uint8Array.from(text, c => c.charCodeAt(0) & 255);
  function hexBytes(bytesValue) { return Array.from(bytesValue, v => v.toString(16).padStart(2, '0')).join(''); }
  function includesBytes(hay, needle) {
    if (!needle.length) return false;
    outer: for (let i = hay.indexOf(needle[0]); i >= 0 && i <= hay.length - needle.length; i = hay.indexOf(needle[0], i + 1)) {
      for (let k = 1; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
      return true;
    }
    return false;
  }
  // Content-stream tokenizer. Operators keep the byte ranges of their operands so
  // edits replace exactly the original bytes. Inline images are skipped whole.
  function tokenize(b) {
    let i = 0; const ops = []; let operands = [];
    function skip() { for (;;) { while (i < b.length && isWhite(b[i])) i++; if (b[i] === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; } else return; } }
    function value() {
      skip(); const s = i, c = b[i];
      if (c === 40) { let depth = 1; i++; while (depth && i < b.length) { const x = b[i++]; if (x === 92) i++; else if (x === 40) depth++; else if (x === 41) depth--; } if (depth) unsupported('unterminated string'); return { type: 'str', start: s, end: i }; }
      if (c === 60 && b[i + 1] === 60) { i += 2; const items = []; for (;;) { skip(); if (b[i] === 62 && b[i + 1] === 62) { i += 2; break; } if (i >= b.length) unsupported('unterminated dictionary'); items.push(value()); } return { type: 'dict', start: s, end: i, items }; }
      if (c === 60) { const e = b.indexOf(62, i); if (e < 0) unsupported('unterminated hex string'); i = e + 1; return { type: 'str', start: s, end: i }; }
      if (c === 91) { i++; const items = []; for (;;) { skip(); if (b[i] === 93) { i++; break; } if (i >= b.length) unsupported('unterminated array'); items.push(value()); } return { type: 'arr', start: s, end: i, items }; }
      if (c === 47) { i++; while (i < b.length && !isDelim(b[i])) i++; return { type: 'name', start: s, end: i, v: latin(b, s + 1, i).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) }; }
      while (i < b.length && !isDelim(b[i])) i++;
      if (i === s) unsupported('unexpected byte ' + b[i]);
      const word = latin(b, s, i);
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { type: 'num', start: s, end: i, v: +word };
      if (word === 'true' || word === 'false' || word === 'null') return { type: 'kw', start: s, end: i, v: word };
      return { type: 'op', start: s, end: i, v: word };
    }
    for (;;) {
      skip(); if (i >= b.length) break;
      const token = value();
      if (token.type !== 'op') { operands.push(token); continue; }
      if (token.v === 'BI') {
        const start = token.start;
        for (;;) { skip(); if (i >= b.length) unsupported('unterminated inline image'); const t = value(); if (t.type === 'op' && t.v === 'ID') break; }
        i++; // one white-space byte follows ID
        let end = -1;
        for (let k = i; k + 1 < b.length; k++) if (b[k] === 69 && b[k + 1] === 73 && isWhite(b[k - 1]) && (k + 2 >= b.length || isDelim(b[k + 2]))) { end = k + 2; break; }
        if (end < 0) unsupported('unterminated inline image');
        i = end; ops.push({ op: 'BI', args: [], start, end }); operands = []; continue;
      }
      if (token.v === 'ID' || token.v === 'EI') unsupported('inline image syntax');
      ops.push({ op: token.v, args: operands, start: operands[0]?.start ?? token.start, end: token.end }); operands = [];
    }
    return ops;
  }
  function stringBytes(b, t) {
    if (b[t.start] === 60) {
      const hex = latin(b, t.start + 1, t.end - 1).replace(/[^0-9a-f]/gi, ''), even = hex.length % 2 ? hex + '0' : hex;
      return Uint8Array.from(even.match(/../g) || [], h => parseInt(h, 16));
    }
    const out = [], escapes = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12, 40: 40, 41: 41, 92: 92 };
    for (let i = t.start + 1; i < t.end - 1; i++) {
      let c = b[i]; if (c !== 92) { out.push(c); continue; }
      c = b[++i];
      if (escapes[c] !== undefined) out.push(escapes[c]);
      else if (c >= 48 && c <= 55) { let v = c - 48, n = 1; while (n < 3 && b[i + 1] >= 48 && b[i + 1] <= 55) { v = v * 8 + b[++i] - 48; n++; } out.push(v & 255); }
      else if (c === 13) { if (b[i + 1] === 10) i++; } else if (c !== 10) out.push(c);
    }
    return Uint8Array.from(out);
  }
  // pdf.js reports, for each top-level text-showing operator, its glyphs and font;
  // for each image painting operator, the decoded image id.
  async function pdfjsPlan(jsPage, OPS) {
    const list = await jsPage.getOperatorList({ annotationMode: 0, intent: 'oplist' });
    const shows = [], images = []; let depth = 0, font = null;
    const imageOps = new Set([OPS.paintImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask, OPS.paintInlineImageXObject,
      OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup]);
    for (let k = 0; k < list.fnArray.length; k++) {
      const fn = list.fnArray[k], a = list.argsArray[k];
      if (fn === OPS.paintFormXObjectBegin) depth++;
      else if (fn === OPS.paintFormXObjectEnd) depth--;
      else if (fn === OPS.setFont) font = jsPage.commonObjs.has(a[0]) ? jsPage.commonObjs.get(a[0]) : null;
      else if (depth) continue;
      else if (fn === OPS.showText) shows.push({ glyphs: a[0].filter(g => g && typeof g !== 'number'), font });
      else if (imageOps.has(fn)) {
        if (![OPS.paintImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask, OPS.paintInlineImageXObject].includes(fn)) unsupported('grouped image painting');
        images.push({ id: fn === OPS.paintImageXObject ? a[0] : null, width: a[1], height: a[2], mask: fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject });
      }
    }
    return { shows, images };
  }
  function contentBytes(page) {
    const P = global.PDFLib, contents = page.node.Contents();
    if (!contents) return new Uint8Array(0);
    const streams = contents instanceof P.PDFArray ? contents.asArray().map(item => page.doc.context.lookup(item)) : [contents];
    const parts = [];
    for (const stream of streams) {
      if (!(stream instanceof P.PDFRawStream)) unsupported('content stream type');
      let decoded; try { decoded = P.decodePDFRawStream(stream).decode(); } catch (_) { unsupported('content stream filter'); }
      parts.push(decoded, new Uint8Array([10]));
    }
    return concatBytes(parts);
  }
  async function imageData(jsPage, id) {
    const data = await new Promise(resolve => jsPage.objs.get(id, resolve));
    if (!data) unsupported('image data');
    if (data.bitmap) {
      const canvas = document.createElement('canvas'); canvas.width = data.width; canvas.height = data.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(data.bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, data.width, data.height).data; canvas.width = canvas.height = 0;
      return { width: data.width, height: data.height, channels: 4, data: pixels };
    }
    if (data.kind === 2 || data.kind === 3) return { width: data.width, height: data.height, channels: data.kind === 3 ? 4 : 3, data: data.data };
    if (data.kind === 1) {
      const rgb = new Uint8Array(data.width * data.height * 3), row = (data.width + 7) >> 3;
      for (let y = 0; y < data.height; y++) for (let x = 0; x < data.width; x++) rgb.fill(data.data[y * row + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0, (y * data.width + x) * 3, (y * data.width + x) * 3 + 3);
      return { width: data.width, height: data.height, channels: 3, data: rgb };
    }
    unsupported('image kind');
  }
  // Pixels whose footprint touches a box, given the image's placement matrix.
  function touchedPixels(ctm, width, height, rects, visit) {
    const hw = Math.abs(ctm[0]) / width + Math.abs(ctm[2]) / height, hh = Math.abs(ctm[1]) / width + Math.abs(ctm[3]) / height;
    for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
      const [ux, uy] = apply(ctm, (px + .5) / width, 1 - (py + .5) / height);
      if (touches([ux - hw / 2, uy - hh / 2, ux + hw / 2, uy + hh / 2], rects)) visit(py * width + px);
    }
  }
  const fmt = n => String(Math.round(n * 1000) / 1000);
  function nameOf(token) { return token?.type === 'name' ? token.v : null; }
  async function redactContent(doc, page, jsPage, rects, OPS, check) {
    const P = global.PDFLib, b = contentBytes(page), ops = tokenize(b), plan = await pdfjsPlan(jsPage, OPS);
    const resources = page.node.Resources(), xobjects = resources?.lookup(P.PDFName.of('XObject'));
    const edits = [], found = { removed: [], edgeKept: 0, images: [], replaced: [], violations: [] };
    let ctm = IDENTITY, tm = IDENTITY, tlm = IDENTITY, ts = { Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0, Tfs: 0 };
    const stack = [], marked = []; let showIndex = 0, imageIndex = 0, path = null;
    for (const show of plan.shows) if (show.font?.isType3Font || show.font?.vertical) unsupported(show.font.vertical ? 'vertical text' : 'Type 3 font');
    function showText(op, token, args, opEnd) {
      const js = plan.shows[showIndex++]; if (!js) unsupported('text alignment');
      const font = js.font, matrix = font?.fontMatrix || [.001, 0, 0, .001, 0, 0];
      if (Math.abs(matrix[1]) > 1e-9 || Math.abs(matrix[2]) > 1e-9) unsupported('skewed font matrix');
      const fm = matrix[0], ascent = Math.max(font?.ascent || 0, .8), descent = Math.min(font?.descent || 0, -.2);
      const elements = token.type === 'arr' ? token.items : [token];
      const strings = elements.filter(e => e.type === 'str').map(e => stringBytes(b, e));
      const total = strings.reduce((n, s) => n + s.length, 0), glyphs = js.glyphs;
      const width = total === glyphs.length ? 1 : total === glyphs.length * 2 ? 2 : unsupported('character code width');
      let g = 0, removedAny = false, removed = '', current = [], adjust = 0; const out = [];
      const flush = () => { if (current.length) { if (adjust) out.push(fmt(adjust)); adjust = 0; out.push('<' + hexBytes(current) + '>'); current = []; } };
      for (const element of elements) {
        if (element.type === 'num') { tm = mul([1, 0, 0, 1, -element.v / 1000 * ts.Tfs * ts.Th, 0], tm); flush(); adjust += element.v; continue; }
        if (element.type !== 'str') unsupported('text operand');
        const s = stringBytes(b, element);
        for (let p = 0; p < s.length; p += width) {
          const glyph = glyphs[g++], code = width === 1 ? s[p] : (s[p] << 8) | s[p + 1];
          if (!glyph || glyph.originalCharCode !== code) unsupported('character code mismatch');
          const w = glyph.width * fm, space = width === 1 && code === 32 ? ts.Tw : 0;
          const box = bounds(mul([ts.Tfs * ts.Th, 0, 0, ts.Tfs, 0, ts.Ts], mul(tm, ctm)), 0, descent, Math.max(w, .05), ascent);
          if (covered(box, rects)) {
            if (check) found.violations.push('text');
            if (!ts.Tfs) unsupported('zero font size');
            removedAny = true; removed += glyph.unicode || ''; flush();
            adjust -= (w * ts.Tfs + ts.Tc + space) * 1000 / ts.Tfs;
          } else {
            if (touches(box, rects) && (glyph.unicode || '').trim()) found.edgeKept++;
            if (removed && !/\s$/.test(removed)) removed += ' ';
            for (let k = 0; k < width; k++) current.push(s[p + k]);
          }
          tm = mul([1, 0, 0, 1, (w * ts.Tfs + ts.Tc + space) * ts.Th, 0], tm);
        }
      }
      if (g !== glyphs.length) unsupported('glyph count');
      flush(); if (adjust) out.push(fmt(adjust));
      if (!removedAny || check) return;
      const prefix = op === "'" ? 'T* ' : op === '"' ? `${fmt(ts.Tw)} Tw ${fmt(ts.Tc)} Tc T* ` : '';
      edits.push({ start: op === '"' ? args[0].start : token.start, end: opEnd, text: prefix + '[' + out.join(' ') + '] TJ' });
      if (removed.trim()) found.removed.push(removed.trim());
      for (const entry of marked) entry.touched = true;
    }
    async function paintImage(o, name) {
      const xobject = name && xobjects?.lookup(P.PDFName.of(name));
      const subtype = xobject?.dict?.lookup(P.PDFName.of('Subtype'))?.toString();
      const box = bounds(ctm, 0, 0, 1, 1);
      if (subtype === '/Form') { if (touches(box, rects)) { if (check) found.violations.push('form'); else unsupported('form object under a box'); } return; }
      if (subtype !== '/Image') return;
      const js = plan.images[imageIndex++]; if (!js) unsupported('image alignment');
      const dims = ['Width', 'Height'].map(key => xobject.dict.lookup(P.PDFName.of(key))?.asNumber?.());
      if (js.id && (js.width !== dims[0] || js.height !== dims[1])) unsupported('image alignment');
      if (!touches(box, rects)) return;
      if (check) {
        if (!name.startsWith('Redacted') || !js.id) { found.violations.push('image'); return; }
        const img = await imageData(jsPage, js.id); let bad = 0;
        touchedPixels(ctm, img.width, img.height, rects, p => { const q = p * img.channels; if (img.data[q] || img.data[q + 1] || img.data[q + 2]) bad++; });
        if (bad) found.violations.push('image pixels');
        return;
      }
      if (within(box, rects)) { edits.push({ start: o.start, end: o.end, text: '' }); found.images.push({ name, action: 'removed' }); found.replaced.push(name); return; }
      if (!js.id || js.mask) unsupported('partly covered image mask');
      const img = await imageData(jsPage, js.id), count = img.width * img.height;
      const rgb = new Uint8Array(count * 3), alpha = img.channels === 4 ? new Uint8Array(count) : null;
      for (let p = 0, q = 0; p < count; p++, q += img.channels) { rgb[p * 3] = img.data[q]; rgb[p * 3 + 1] = img.data[q + 1]; rgb[p * 3 + 2] = img.data[q + 2]; if (alpha) alpha[p] = img.data[q + 3]; }
      let blanked = 0;
      touchedPixels(ctm, img.width, img.height, rects, p => { rgb.fill(0, p * 3, p * 3 + 3); if (alpha) alpha[p] = 255; blanked++; });
      const dict = { Type: 'XObject', Subtype: 'Image', Width: img.width, Height: img.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 };
      if (alpha && alpha.some(v => v !== 255)) dict.SMask = doc.context.register(doc.context.flateStream(alpha, { Type: 'XObject', Subtype: 'Image', Width: img.width, Height: img.height, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
      const ref = doc.context.register(doc.context.flateStream(rgb, dict));
      const replacement = page.node.newXObject('Redacted', ref);
      edits.push({ start: o.args[0].start, end: o.args[0].end, text: replacement.toString() });
      found.images.push({ name, action: 'pixels blanked', blanked, of: count }); found.replaced.push(name);
    }
    for (const o of ops) {
      const a = o.args;
      if (path && !['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n'].includes(o.op)) path = null;
      switch (o.op) {
        case 'q': stack.push({ ctm, ts: { ...ts } }); break;
        case 'Q': if (stack.length) ({ ctm, ts } = stack.pop()); break;
        case 'cm': if (a.length !== 6 || a.some(x => x.type !== 'num')) unsupported('cm operands'); ctm = mul(a.map(x => x.v), ctm); break;
        case 'BT': tm = tlm = IDENTITY; break;
        case 'Tf': ts.Tfs = a[1]?.v ?? 0; break;
        case 'Tc': ts.Tc = a[0].v; break;
        case 'Tw': ts.Tw = a[0].v; break;
        case 'Tz': ts.Th = a[0].v / 100; break;
        case 'TL': ts.TL = a[0].v; break;
        case 'Ts': ts.Ts = a[0].v; break;
        case 'Td': tm = tlm = mul([1, 0, 0, 1, a[0].v, a[1].v], tlm); break;
        case 'TD': ts.TL = -a[1].v; tm = tlm = mul([1, 0, 0, 1, a[0].v, a[1].v], tlm); break;
        case 'Tm': tm = tlm = a.map(x => x.v); break;
        case 'T*': tm = tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); break;
        case 'Tj': case 'TJ': showText(o.op, a[0], a, o.end); break;
        case "'": tm = tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); showText(o.op, a[0], a, o.end); break;
        case '"': ts.Tw = a[0].v; ts.Tc = a[1].v; tm = tlm = mul([1, 0, 0, 1, 0, -ts.TL], tlm); showText(o.op, a[2], a, o.end); break;
        case 'BDC': case 'BMC': marked.push({ dict: a[1]?.type === 'dict' ? a[1] : null }); break;
        case 'EMC': {
          const entry = marked.pop();
          if (entry?.touched && entry.dict) for (let k = 0; k + 1 < entry.dict.items.length; k += 2) {
            const key = nameOf(entry.dict.items[k]), value = entry.dict.items[k + 1];
            if (['ActualText', 'Alt', 'E'].includes(key) && value.type === 'str') edits.push({ start: value.start, end: value.end, text: '()' });
          }
          if (entry?.touched) for (const outer of marked) outer.touched = true;
          break;
        }
        case 'Do': await paintImage(o, nameOf(a[0])); break;
        case 'BI': {
          const js = plan.images[imageIndex++]; if (!js) unsupported('image alignment');
          if (touches(bounds(ctm, 0, 0, 1, 1), rects)) { if (check) found.violations.push('inline image'); else unsupported('inline image under a box'); }
          break;
        }
        case 'm': case 're': if (!path) path = { start: o.start, points: [], clip: false }; // falls through
        case 'l': case 'c': case 'v': case 'y': case 'h':
          if (path) {
            const n = a.map(x => x.v);
            if (o.op === 're') path.points.push(apply(ctm, n[0], n[1]), apply(ctm, n[0] + n[2], n[1] + n[3]), apply(ctm, n[0], n[1] + n[3]), apply(ctm, n[0] + n[2], n[1]));
            else for (let k = 0; k + 1 < n.length; k += 2) path.points.push(apply(ctm, n[k], n[k + 1]));
          }
          break;
        case 'W': case 'W*': if (path) path.clip = true; break;
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n':
          if (path && !path.clip && o.op !== 'n' && !check && path.points.length) {
            const xs = path.points.map(p => p[0]), ys = path.points.map(p => p[1]);
            if (within([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], rects)) { edits.push({ start: path.start, end: o.end, text: '' }); found.paths = (found.paths || 0) + 1; }
          }
          path = null; break;
        case 'd0': case 'd1': unsupported('glyph procedure'); break;
      }
    }
    if (showIndex !== plan.shows.length) unsupported('text alignment');
    if (imageIndex !== plan.images.length) unsupported('image alignment');
    if (check) return found;
    edits.sort((x, y) => y.start - x.start);
    for (let k = 1; k < edits.length; k++) if (edits[k].end > edits[k - 1].start) unsupported('overlapping edits');
    const parts = []; let cursor = b.length;
    for (const edit of edits) { parts.unshift(encodeLatin(edit.text), b.subarray(edit.end, cursor)); cursor = edit.start; }
    parts.unshift(b.subarray(0, cursor));
    const boxes = rects.map(r => `${fmt(r[0])} ${fmt(r[1])} ${fmt(r[2] - r[0])} ${fmt(r[3] - r[1])} re f`).join(' ');
    // Close every graphics state the original left open so the boxes are drawn in page space.
    const content = concatBytes([encodeLatin('q\n'), ...parts, encodeLatin('\n' + 'Q\n'.repeat(stack.length + 1) + 'q 0 0 0 rg 0 0 0 RG ' + boxes + ' Q\n')]);
    page.node.set(P.PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)));
    if (found.replaced.length && xobjects) {
      // Give the page its own resource dictionaries so other pages that share them keep their images.
      const own = page.node.Resources().clone(doc.context), names = own.lookup(P.PDFName.of('XObject')).clone(doc.context);
      const text = latin(content, 0, content.length);
      for (const name of found.replaced) {
        const pattern = new RegExp('/' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![^\\s/\\[\\]<>(){}%])');
        if (!pattern.test(text)) names.delete(P.PDFName.of(name));
      }
      own.set(P.PDFName.of('XObject'), names); page.node.set(P.PDFName.of('Resources'), own);
    }
    return found;
  }
  async function renderUnrotated(jsPage, scale, signal, t) {
    const viewport = jsPage.getViewport({ scale, rotation: 0 });
    const width = Math.max(1, Math.ceil(viewport.width)), height = Math.max(1, Math.ceil(viewport.height));
    ensure(width <= 16384 && height <= 16384 && width * height <= MAX_PAGE_PIXELS, t('size'));
    ensure(typeof document !== 'undefined', t('redactCanvas'));
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    await jsPage.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' }).promise;
    cancelled(signal, t);
    return { canvas, viewport };
  }
  // Fail-closed fallback: the page keeps its size and rotation but its content
  // becomes one image of the rendered page with the boxes painted in.
  async function redactRaster(doc, page, jsPage, rects, scale, signal, t) {
    const P = global.PDFLib, { canvas, viewport } = await renderUnrotated(jsPage, scale, signal, t);
    try {
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#000000';
      for (const r of rects) {
        const corners = [viewport.convertToViewportPoint(r[0], r[1]), viewport.convertToViewportPoint(r[2], r[3])];
        const x = Math.floor(Math.min(corners[0][0], corners[1][0])), y = Math.floor(Math.min(corners[0][1], corners[1][1]));
        ctx.fillRect(x, y, Math.ceil(Math.max(corners[0][0], corners[1][0])) - x, Math.ceil(Math.max(corners[0][1], corners[1][1])) - y);
      }
      const image = await doc.embedPng(await canvasBytes(canvas, 'image/png', 1, t));
      const [x0, y0, x1, y1] = jsPage.view;
      const resources = doc.context.obj({ XObject: { RedactedPage: image.ref } });
      page.node.set(P.PDFName.of('Resources'), resources);
      page.node.set(P.PDFName.of('Contents'), doc.context.register(doc.context.flateStream(encodeLatin(`q ${fmt(x1 - x0)} 0 0 ${fmt(y1 - y0)} ${fmt(x0)} ${fmt(y0)} cm /RedactedPage Do Q\n`))));
      for (const key of ['Group', 'Tabs']) page.node.delete(P.PDFName.of(key));
    } finally { canvas.width = canvas.height = 0; }
  }
  function annotationRect(dict) {
    const P = global.PDFLib, rect = dict.lookup(P.PDFName.of('Rect'));
    if (!(rect instanceof P.PDFArray) || rect.size() !== 4) return null;
    const n = rect.asArray().map(v => v.asNumber?.() ?? NaN); if (n.some(v => !Number.isFinite(v))) return null;
    return [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])];
  }
  // Annotations under a box go whole: their appearance, /Contents and pop-ups can hold the text.
  function removeAnnotations(doc, page, rects, report, pageNo, all = false) {
    const P = global.PDFLib, annots = page.node.lookup(P.PDFName.of('Annots'));
    if (!(annots instanceof P.PDFArray)) return [];
    const removed = new Set(), entries = annots.asArray();
    for (const ref of entries) {
      const dict = doc.context.lookup(ref); if (!(dict instanceof P.PDFDict)) continue;
      const rect = annotationRect(dict), subtype = dict.lookup(P.PDFName.of('Subtype'))?.toString();
      if (all || subtype === '/FileAttachment' || !rect || touches(rect, rects)) removed.add(ref);
    }
    for (const ref of entries) {
      const dict = doc.context.lookup(ref);
      if (dict instanceof P.PDFDict && dict.lookup(P.PDFName.of('Subtype'))?.toString() === '/Popup' && removed.has(dict.get(P.PDFName.of('Parent')))) removed.add(ref);
    }
    if (!removed.size) return [];
    page.node.set(P.PDFName.of('Annots'), doc.context.obj(entries.filter(ref => !removed.has(ref))));
    const widgets = [];
    for (const ref of removed) {
      const dict = doc.context.lookup(ref), subtype = dict?.lookup?.(P.PDFName.of('Subtype'))?.toString();
      report.annotations.push({ page: pageNo, type: subtype ? subtype.slice(1) : 'unknown' });
      if (subtype === '/Widget') widgets.push(ref);
      if (ref instanceof P.PDFRef) doc.context.delete(ref);
    }
    return widgets;
  }
  // Remove form fields whose widgets were removed. XFA forms keep a second copy of
  // every value, so the XFA part is always dropped.
  function removeFields(doc, widgets, report) {
    const P = global.PDFLib, form = doc.catalog.lookup(P.PDFName.of('AcroForm'));
    if (!(form instanceof P.PDFDict)) return;
    if (form.has(P.PDFName.of('XFA'))) { form.delete(P.PDFName.of('XFA')); report.removed.push('XFA'); }
    if (!widgets.length) return;
    const gone = new Set(widgets.map(String));
    const prune = array => {
      const keep = [];
      for (const ref of array.asArray()) {
        if (gone.has(String(ref))) { report.fields++; continue; }
        const field = doc.context.lookup(ref), kids = field instanceof P.PDFDict ? field.lookup(P.PDFName.of('Kids')) : null;
        if (kids instanceof P.PDFArray && kids.size()) {
          const before = kids.size(), left = prune(kids);
          if (!left.length) { if (ref instanceof P.PDFRef) doc.context.delete(ref); continue; }
          if (left.length !== before) field.set(P.PDFName.of('Kids'), doc.context.obj(left));
        }
        keep.push(ref);
      }
      return keep;
    };
    const fields = form.lookup(P.PDFName.of('Fields'));
    if (fields instanceof P.PDFArray) form.set(P.PDFName.of('Fields'), doc.context.obj(prune(fields)));
  }
  function decodeString(value) { try { return value.decodeText(); } catch (_) { return ''; } }
  // Blank every PDF string (Info, outlines, annotations, form values, tags,
  // destinations) that still contains a removed word.
  function scrubStrings(doc, terms, report) {
    const P = global.PDFLib;
    if (!terms.length) return;
    const hit = value => (value instanceof P.PDFString || value instanceof P.PDFHexString) && terms.some(term => decodeString(value).includes(term));
    const seen = new Set();
    const visit = (object, path) => {
      if (!object || seen.has(object)) return; seen.add(object);
      if (object instanceof P.PDFDict) for (const [key, value] of object.entries()) {
        if (hit(value)) { object.set(key, P.PDFString.of('')); report.scrubbed.push(path + key.toString()); }
        else if (value instanceof P.PDFDict || value instanceof P.PDFArray) visit(value, path + key.toString());
      } else if (object instanceof P.PDFArray) object.asArray().forEach((value, i) => {
        if (hit(value)) { object.set(i, P.PDFString.of('')); report.scrubbed.push(path + '[' + i + ']'); }
        else if (value instanceof P.PDFDict || value instanceof P.PDFArray) visit(value, path + '[' + i + ']');
      });
    };
    for (const [ref, object] of doc.context.enumerateIndirectObjects()) visit(object instanceof P.PDFStream ? object.dict : object, ref.toString() + ' ');
    const info = doc.context.trailerInfo.Info;
    if (info) visit(info instanceof P.PDFRef ? doc.context.lookup(info) : info, 'Info ');
  }
  function metadataHit(stream, terms) {
    const P = global.PDFLib; if (!(stream instanceof P.PDFRawStream)) return false;
    let raw; try { raw = P.decodePDFRawStream(stream).decode(); } catch (_) { return true; }
    const text = new TextDecoder('utf-8').decode(raw);
    return terms.some(term => text.includes(term) || text.includes(term.replace(/&/g, '&amp;').replace(/</g, '&lt;')));
  }
  // Active and hidden content that can carry the original: scripts, open actions,
  // attachments, application private data and thumbnails.
  function removeActive(doc, pages, terms, report) {
    const P = global.PDFLib, catalog = doc.catalog;
    for (const key of ['OpenAction', 'AA', 'PieceInfo', 'AF', 'Collection']) if (catalog.has(P.PDFName.of(key))) { catalog.delete(P.PDFName.of(key)); report.removed.push(key); }
    const names = catalog.lookup(P.PDFName.of('Names'));
    if (names instanceof P.PDFDict) for (const key of ['JavaScript', 'EmbeddedFiles']) if (names.has(P.PDFName.of(key))) { names.delete(P.PDFName.of(key)); report.removed.push(key); }
    if (metadataHit(catalog.lookup(P.PDFName.of('Metadata')), terms)) { catalog.delete(P.PDFName.of('Metadata')); report.removed.push('XMP metadata'); }
    for (const page of pages) for (const key of ['Thumb', 'AA', 'PieceInfo', 'Metadata', 'AF']) if (page.node.has(P.PDFName.of(key))) { page.node.delete(P.PDFName.of(key)); report.removed.push('page ' + key); }
    report.removed = Array.from(new Set(report.removed));
  }
  // pdf-lib writes every object it holds, referenced or not. Keep only what the
  // trailer still reaches so replaced content and earlier revisions are gone.
  function collectGarbage(doc) {
    const P = global.PDFLib, seen = new Set(), pending = Object.values(doc.context.trailerInfo).filter(Boolean);
    while (pending.length) {
      const object = pending.pop();
      if (object instanceof P.PDFRef) { const key = object.toString(); if (seen.has(key)) continue; seen.add(key); pending.push(doc.context.lookup(object)); }
      else if (object instanceof P.PDFDict) pending.push(...object.values());
      else if (object instanceof P.PDFArray) pending.push(...object.asArray());
      else if (object instanceof P.PDFStream) pending.push(object.dict);
    }
    let dropped = 0;
    for (const [ref] of doc.context.enumerateIndirectObjects()) if (!seen.has(ref.toString())) { doc.context.delete(ref); dropped++; }
    return dropped;
  }
  function redactTerms(texts) {
    const parts = texts.flatMap(text => text.split(/[\s\u3000:：,，.。;；、()（）[\]【】「」『』"'“”‘’\-–—/\\|]+/));
    return Array.from(new Set(parts.filter(part => part.length >= 3 || part.length >= 2 && /[^\x00-\x7f]/.test(part))));
  }
  function redactBoxes(options, total, t) {
    const list = Array.isArray(options.rectangles) && options.rectangles.length ? options.rectangles : [options];
    ensure(list.length <= REDACT_MAX_BOXES, t('rectangle'));
    const selected = selection(options, total, t), perPage = new Map();
    for (const item of list) {
      ensure(item && typeof item === 'object', t('rectangle'));
      const box = rectangle(item, t);
      let pages = selected;
      if (item.page != null) { const page = Number(item.page); ensure(Number.isInteger(page) && page >= 1 && page <= total, t('range')); pages = [page - 1]; }
      for (const index of pages) { if (!perPage.has(index)) perPage.set(index, []); perPage.get(index).push(box); }
    }
    ensure(perPage.size > 0, t('rectangle'));
    return perPage;
  }
  async function openForRedaction(data, signal, t) {
    cancelled(signal, t);
    const library = await pdfjs();
    const task = library.getDocument({ data: data.slice(), isEvalSupported: false, useSystemFonts: false, isOffscreenCanvasSupported: false,
      cMapUrl: assetURL('vendor/pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: assetURL('vendor/pdfjs/standard_fonts/'),
      wasmUrl: assetURL('vendor/pdfjs/wasm/'), ...global.Pdf4AgentFileEngines?.pdfOptions });
    try { return { library, doc: await task.promise }; }
    catch (error) { if (/password/i.test(error.name + ' ' + error.message)) throw new Error(t('password')); throw new Error(t('load')); }
  }
  async function pageTexts(jsDoc) {
    const pages = [];
    for (let i = 1; i <= jsDoc.numPages; i++) { const page = await jsDoc.getPage(i); pages.push((await page.getTextContent()).items.map(item => item.str || '').join('').replace(/\s+/g, '')); page.cleanup(); }
    return pages;
  }
  async function redactOnce(context, source, boxes, rasterPages) {
    const { options, t, signal } = context, P = global.PDFLib;
    const doc = await loadPDF(source, t), { library, doc: jsDoc } = await openForRedaction(source, signal, t);
    const scale = finite(options.scale, 2, 1, 4, 'scale', t);
    const report = { pages: [], removedText: [], edgeKept: 0, images: [], paths: 0, annotations: [], fields: 0, scrubbed: [], removed: [], droppedObjects: 0 };
    const pages = doc.getPages(), widgets = [], indices = Array.from(boxes.keys()).sort((x, y) => x - y);
    const exact = new Map(); let done = 0;
    try {
      for (const index of indices) {
        cancelled(signal, t);
        const rects = boxes.get(index).map(box => {
          const viewport = boxes.viewports.get(index), w = viewport.width, h = viewport.height;
          const a = viewport.convertToPdfPoint(box.x / 100 * w, box.y / 100 * h), c = viewport.convertToPdfPoint((box.x + box.width) / 100 * w, (box.y + box.height) / 100 * h);
          return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
        });
        const page = pages[index], jsPage = await jsDoc.getPage(index + 1), entry = { page: index + 1, boxes: rects.map(r => r.map(v => Math.round(v * 100) / 100)), method: 'content' };
        if (!rasterPages.has(index)) {
          try {
            const found = await redactContent(doc, page, jsPage, rects, library.OPS, false);
            report.removedText.push(...found.removed.map(text => ({ page: index + 1, text })));
            report.edgeKept += found.edgeKept; report.paths += found.paths || 0;
            report.images.push(...found.images.map(image => ({ page: index + 1, ...image })));
          } catch (error) { if (!error.unsupported) throw error; rasterPages.set(index, error.message); }
        }
        if (rasterPages.has(index)) { entry.method = 'image'; entry.reason = rasterPages.get(index); await redactRaster(doc, page, jsPage, rects, scale, signal, t); }
        widgets.push(...removeAnnotations(doc, page, rects, report, index + 1, entry.method === 'image'));
        exact.set(index + 1, rects);
        report.pages.push(entry); jsPage.cleanup();
        notify(context, ++done, indices.length + 1); await yieldPage(signal, t);
      }
      const terms = redactTerms(report.removedText.map(item => item.text));
      removeFields(doc, widgets, report);
      scrubStrings(doc, terms, report);
      removeActive(doc, indices.map(index => pages[index]), terms, report);
      report.droppedObjects = collectGarbage(doc);
      const data = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
      return { data, report, terms, exact };
    } finally { await jsDoc.destroy(); }
  }
  // Re-read the output: no glyph may remain under a box on a content-redacted
  // page, partly covered images must be black under the box, and any removed
  // word that is no longer visible anywhere must be absent from the raw bytes.
  async function verifyRedaction(context, result) {
    const { t, signal } = context, P = global.PDFLib;
    const doc = await P.PDFDocument.load(result.data, { updateMetadata: false }), { library, doc: jsDoc } = await openForRedaction(result.data, signal, t);
    try {
      const failures = [];
      for (const entry of result.report.pages) {
        if (entry.method !== 'content') continue;
        const rects = result.exact.get(entry.page);
        const jsPage = await jsDoc.getPage(entry.page);
        try {
          const found = await redactContent(doc, doc.getPage(entry.page - 1), jsPage, rects, library.OPS, true);
          if (found.violations.length) failures.push({ page: entry.page, reason: Array.from(new Set(found.violations)).join(', ') });
        } catch (error) { if (!error.unsupported) throw error; failures.push({ page: entry.page, reason: error.message }); }
        jsPage.cleanup();
      }
      const visible = await pageTexts(jsDoc), elsewhere = new Set(), hidden = [];
      const raw = [result.data];
      for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof P.PDFRawStream) { try { raw.push(P.decodePDFRawStream(object).decode()); } catch (_) { raw.push(object.getContents()); } }
      for (const term of result.terms) {
        const pagesWith = visible.map((text, i) => text.includes(term.replace(/\s+/g, '')) ? i + 1 : 0).filter(Boolean);
        pagesWith.forEach(page => elsewhere.add(page));
        if (pagesWith.length) continue;
        const forms = [/^[\x00-\xff]*$/.test(term) ? encodeLatin(term) : null, Uint8Array.from(Array.from(term).flatMap(ch => { const c = ch.charCodeAt(0); return [c >> 8, c & 255]; }))].filter(Boolean);
        if (raw.some(part => forms.some(form => includesBytes(part, form)))) hidden.push(term);
      }
      return { failures, elsewhere: Array.from(elsewhere).sort((x, y) => x - y), hidden };
    } finally { await jsDoc.destroy(); }
  }
  async function redact(context) {
    const { options, files, t, signal } = context;
    const source = bytes(files[0].bytes, t).slice();
    const probe = await openForRedaction(source, signal, t), boxes = redactBoxes(options, probe.doc.numPages, t);
    boxes.viewports = new Map();
    try { for (const index of boxes.keys()) boxes.viewports.set(index, (await probe.doc.getPage(index + 1)).getViewport({ scale: 1 })); }
    finally { await probe.doc.destroy(); }
    const rasterPages = new Map();
    let outcome, check;
    for (let attempt = 0; attempt <= boxes.size; attempt++) {
      outcome = await redactOnce(context, source, boxes, rasterPages);
      check = await verifyRedaction(context, outcome);
      if (!check.failures.length) break;
      for (const failure of check.failures) rasterPages.set(failure.page - 1, 'self-check: ' + failure.reason);
    }
    ensure(!check.failures.length, t('redactCheck', { page: check.failures[0]?.page, reason: check.failures[0]?.reason }));
    ensure(!check.hidden.length, t('redactLeak'));
    const report = outcome.report, imagePages = report.pages.filter(p => p.method === 'image');
    report.method = 'content'; report.edgeCoverage = REDACT_COVER; report.removedTextElsewhere = check.elsewhere;
    report.residual = ['font-subset', 'glyph-positions'];
    const warnings = [];
    if (imagePages.length) warnings.push(t('redactImagePages', { pages: imagePages.map(p => p.page).join(', ') }));
    if (report.removedText.length) warnings.push(t('redactResidual'));
    if (report.edgeKept) warnings.push(t('redactEdge', { count: report.edgeKept }));
    if (check.elsewhere.length) warnings.push(t('redactElsewhere', { pages: check.elsewhere.join(', ') }));
    if (report.images.some(image => image.action !== 'removed')) warnings.push(t('redactImageColors'));
    if (report.removed.length) warnings.push(t('redactRemoved', { items: report.removed.join(', ') }));
    notify(context, 1, 1);
    return [{ ...result(options, files[0].name, 'redacted', outcome.data), warnings, redaction: report }];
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
    else if (tool === 'compress') outputs = await rasterize(context);
    else if (tool === 'edit') outputs = await edit(context);
    else if (tool === 'sign') outputs = await edit(context, true);
    else if (tool === 'redact') outputs = await redact(context);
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
