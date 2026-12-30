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
      threshold: '像素通道門檻：{threshold}/255；以目前呈現結果比較，非語意比較。',
      compressMode: '不支援的壓縮方式。', compressImage: '正在壓縮第 {current} / {total} 張圖片…', compressKept: '沒有可再縮小的內容，已保留原檔。若要更小，可降低解析度或品質，或改用整頁轉成圖片。', compressDone: '{before} KB → {after} KB。重新壓縮 {count} / {total} 張圖片，文字、向量與連結保留。'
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
      threshold: 'Channel threshold: {threshold}/255; compares rendered appearance, not meaning.',
      compressMode: 'Unsupported compression mode.', compressImage: 'Compressing image {current} / {total}…', compressKept: 'Nothing could be made smaller, so the original file was kept. Lower the resolution or quality, or turn pages into images.', compressDone: '{before} KB → {after} KB. Recompressed {count} of {total} images; text, vectors and links are kept.'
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
      threshold: 'チャンネルしきい値：{threshold}/255。描画結果の比較であり、意味の比較ではありません。',
      compressMode: '未対応の圧縮方法です。', compressImage: '画像 {current} / {total} を圧縮中…', compressKept: 'これ以上小さくできないため、元のファイルを返しました。解像度か品質を下げるか、ページ全体の画像化をお試しください。', compressDone: '{before} KB → {after} KB。画像 {total} 点中 {count} 点を再圧縮しました。文字、ベクトル、リンクは残ります。'
    }
  };
  // Document-level tools (metadata, sanitize, bookmarks, attachments, layout, size, blank pages, PDF/A).
  Object.assign(messages['zh-TW'], {
    asset: '無法載入離線資源檔。',
    metaXmpRewritten: '已同步重寫 XMP 中繼資料，使其與文件資訊一致。', metaXmpRemoved: '已一併移除 XMP 中繼資料。',
    metaPdfaLost: '原檔宣告為 PDF/A，清除中繼資料後已不再符合 PDF/A。',
    sanitizeRemoved: '已移除：{items}。', sanitizeNone: '沒有找到需要移除的內容。',
    sanitizeLeft: '清除後自我檢查仍發現：{items}，未產生檔案。',
    outlineEmpty: '請輸入書籤，例如「1:封面; 2:第一章; >3:1.1 節」。', outlineSyntax: '書籤格式不正確：{item}',
    outlinePage: '書籤頁碼超出範圍：{page}', outlineLevel: '書籤層級不連續（子層需緊接在上一層之後）：{item}',
    noAttachments: '此 PDF 沒有附件。', attachmentUnreadable: '附件無法解碼，已略過：{name}', attachmentRequired: '請選取要附加的檔案。',
    layoutAnnots: '註解與表單欄位不會帶到排版後的頁面，連結也會失效。', bookletPadded: '頁數不是 4 的倍數，已在最後補上 {count} 張空白頁。',
    bookletPrint: '請以雙面列印、沿短邊翻頁，對折後即為小冊子。', resizeLinks: '已同步調整註解與連結位置；部分特殊註解的外觀可能需要重新產生。',
    blankRemoved: '已移除空白頁：第 {pages} 頁。', blankNone: '沒有找到空白頁，檔案內容未變。', blankAll: '所有頁面都被判定為空白，未產生檔案。',
    pdfaFont: '字型未內嵌且無法自動替換：{font}', pdfaPostScript: '文件含 PostScript 物件，PDF/A 不允許。', pdfaLzw: '有 LZW 壓縮資料無法轉換。',
    pdfaIntent: '文件已有非 PDF/A 用途的輸出意圖。', pdfaPageSize: '頁面尺寸超出 PDF/A 允許範圍。', pdfaFormAppearance: '無法重新產生表單欄位外觀。',
    pdfaBlocked: '無法轉成 PDF/A：{items}', pdfaSelfCheck: 'PDF/A 自我檢查未通過（{items}），未產生檔案。',
    pdfaSelfOnly: '已通過本機的 PDF/A-2b 自我檢查；正式驗證（例如 veraPDF）未在本機執行。'
  });
  Object.assign(messages.en, {
    asset: 'An offline resource file could not be loaded.',
    metaXmpRewritten: 'The XMP metadata was rewritten to match the document information.', metaXmpRemoved: 'The XMP metadata was removed too.',
    metaPdfaLost: 'The original declared PDF/A; after clearing metadata it no longer conforms.',
    sanitizeRemoved: 'Removed: {items}.', sanitizeNone: 'Nothing needed removing.',
    sanitizeLeft: 'The self-check still found {items} after cleaning, so no file was produced.',
    outlineEmpty: 'Enter bookmarks, for example "1:Cover; 2:Chapter 1; >3:Section 1.1".', outlineSyntax: 'Invalid bookmark: {item}',
    outlinePage: 'Bookmark page out of range: {page}', outlineLevel: 'Bookmark levels must not skip a level: {item}',
    noAttachments: 'This PDF has no attachments.', attachmentUnreadable: 'An attachment could not be decoded and was skipped: {name}', attachmentRequired: 'Choose a file to attach.',
    layoutAnnots: 'Annotations and form fields are not carried to the new sheets, and links stop working.', bookletPadded: 'The page count is not a multiple of 4, so {count} blank page(s) were added at the end.',
    bookletPrint: 'Print double-sided, flipping on the short edge, then fold in half.', resizeLinks: 'Annotations and links were moved with the content; some special annotations may need their appearance regenerated.',
    blankRemoved: 'Removed blank pages: {pages}.', blankNone: 'No blank pages were found; the file is unchanged.', blankAll: 'Every page looks blank, so no file was produced.',
    pdfaFont: 'A font is not embedded and cannot be replaced automatically: {font}', pdfaPostScript: 'The document contains PostScript, which PDF/A forbids.', pdfaLzw: 'Some LZW-compressed data could not be converted.',
    pdfaIntent: 'The document already has an output intent that is not for PDF/A.', pdfaPageSize: 'A page size is outside the PDF/A limits.', pdfaFormAppearance: 'Form field appearances could not be regenerated.',
    pdfaBlocked: 'Cannot convert to PDF/A: {items}', pdfaSelfCheck: 'The PDF/A self-check failed ({items}), so no file was produced.',
    pdfaSelfOnly: 'Passed the local PDF/A-2b self-check; formal validation (such as veraPDF) was not run here.'
  });
  Object.assign(messages.ja, {
    asset: 'オフラインのリソースファイルを読み込めませんでした。',
    metaXmpRewritten: 'XMP メタデータを文書情報に合わせて書き直しました。', metaXmpRemoved: 'XMP メタデータも削除しました。',
    metaPdfaLost: '元のファイルは PDF/A を宣言していましたが、メタデータ消去後は PDF/A に適合しません。',
    sanitizeRemoved: '削除しました：{items}。', sanitizeNone: '削除が必要な内容は見つかりませんでした。',
    sanitizeLeft: '消去後の自己チェックで {items} が残っていたため、ファイルは作成されていません。',
    outlineEmpty: 'しおりを入力してください（例：「1:表紙; 2:第1章; >3:1.1 節」）。', outlineSyntax: 'しおりの形式が正しくありません：{item}',
    outlinePage: 'しおりのページ番号が範囲外です：{page}', outlineLevel: 'しおりの階層を飛ばすことはできません：{item}',
    noAttachments: 'この PDF には添付ファイルがありません。', attachmentUnreadable: '添付ファイルを復号できないためスキップしました：{name}', attachmentRequired: '添付するファイルを選択してください。',
    layoutAnnots: '注釈とフォームフィールドは新しい用紙に引き継がれず、リンクも無効になります。', bookletPadded: 'ページ数が 4 の倍数でないため、末尾に空白ページを {count} 枚追加しました。',
    bookletPrint: '短辺とじの両面印刷で印刷し、半分に折ってください。', resizeLinks: '注釈とリンクの位置も合わせて調整しました。一部の特殊な注釈は外観の再生成が必要な場合があります。',
    blankRemoved: '空白ページを削除しました：{pages} ページ。', blankNone: '空白ページは見つからず、ファイルは変更されていません。', blankAll: 'すべてのページが空白と判定されたため、ファイルは作成されていません。',
    pdfaFont: '埋め込まれておらず自動で置き換えられないフォントがあります：{font}', pdfaPostScript: '文書に PostScript が含まれており、PDF/A では使用できません。', pdfaLzw: '一部の LZW 圧縮データを変換できませんでした。',
    pdfaIntent: '文書には PDF/A 用ではない出力インテントがあります。', pdfaPageSize: 'ページサイズが PDF/A の制限を超えています。', pdfaFormAppearance: 'フォームフィールドの外観を再生成できませんでした。',
    pdfaBlocked: 'PDF/A に変換できません：{items}', pdfaSelfCheck: 'PDF/A 自己チェックに失敗したため（{items}）、ファイルは作成されていません。',
    pdfaSelfOnly: 'ローカルの PDF/A-2b 自己チェックに合格しました。正式な検証（veraPDF など）はここでは実行していません。'
  });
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
    if (global.Pdf4AgentResources) return global.Pdf4AgentResources.pdfjs();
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
    if (!fonts.cjk) {
      fonts.cjk = await doc.embedFont((await cjkFontPromise).slice(), { subset: true });
      // An unselected choice field asks for this font but draws nothing with it.
      // The CFF subset writer needs at least one glyph, or saving never finishes.
      fonts.cjk.encodeText(' ');
    }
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
  // ---- Document-level tools: metadata, sanitize, bookmarks, attachments,
  // page layout (N-up / booklet), page size, blank pages and PDF/A-2b. ----
  const PN = key => global.PDFLib.PDFName.of(key);
  const pdfText = value => global.PDFLib.PDFHexString.fromText(String(value));
  function textOf(value) { try { return value && typeof value.decodeText === 'function' ? value.decodeText() : ''; } catch (_) { return ''; } }
  function nameOfObject(value) { return value instanceof global.PDFLib.PDFName ? value.decodeText() : null; }
  async function assetBytes(path, group, t) {
    if (global.Pdf4AgentAssets) { await global.Pdf4AgentAssets.prepare(group); return global.Pdf4AgentAssets.bytes(path); }
    const response = await fetch(assetURL(path)); ensure(response.ok, t('asset'));
    return new Uint8Array(await response.arrayBuffer());
  }
  async function saveDocument(doc, options) {
    collectGarbage(doc);
    return doc.save({ useObjectStreams: options.objectStreams !== false, updateFieldAppearances: false });
  }
  // Every dictionary reachable from the trailer, with streams' dictionaries.
  function* reachable(doc) {
    const P = global.PDFLib, seen = new Set(), pending = Object.values(doc.context.trailerInfo).filter(Boolean);
    while (pending.length) {
      let object = pending.pop();
      if (object instanceof P.PDFRef) { const key = object.toString(); if (seen.has(key)) continue; seen.add(key); object = doc.context.lookup(object); }
      if (object instanceof P.PDFStream) { yield object; pending.push(object.dict); }
      else if (object instanceof P.PDFDict) { yield object; pending.push(...object.values()); }
      else if (object instanceof P.PDFArray) pending.push(...object.asArray());
    }
  }
  const dictOf = object => object instanceof global.PDFLib.PDFStream ? object.dict : object;

  // Dates: PDF "D:YYYYMMDDHHmmSS+HH'mm'" <-> XMP ISO 8601.
  function pdfDate(date) { return 'D:' + date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; }
  function isoFromPdfDate(value) {
    const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:([Zz+-])(?:(\d{2})'?(\d{2})?'?)?)?/.exec(String(value || '').trim());
    if (!m) return null;
    const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', sign, oh = '00', om = '00'] = m;
    const zone = !sign || sign === 'Z' || sign === 'z' ? 'Z' : sign + oh + ':' + om;
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${zone}`;
    return Number.isNaN(Date.parse(iso)) ? null : iso;
  }
  const xmlEscape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  // XMP that mirrors the Info dictionary, as PDF/A requires.
  function xmpPacket(info, pdfa) {
    const lines = [];
    const alt = (tag, value) => lines.push(`   <${tag}><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(value)}</rdf:li></rdf:Alt></${tag}>`);
    if (info.Title) alt('dc:title', info.Title);
    if (info.Author) lines.push(`   <dc:creator><rdf:Seq><rdf:li>${xmlEscape(info.Author)}</rdf:li></rdf:Seq></dc:creator>`);
    if (info.Subject) alt('dc:description', info.Subject);
    if (info.Keywords) lines.push(`   <pdf:Keywords>${xmlEscape(info.Keywords)}</pdf:Keywords>`);
    if (info.Producer) lines.push(`   <pdf:Producer>${xmlEscape(info.Producer)}</pdf:Producer>`);
    if (info.Creator) lines.push(`   <xmp:CreatorTool>${xmlEscape(info.Creator)}</xmp:CreatorTool>`);
    const created = isoFromPdfDate(info.CreationDate), modified = isoFromPdfDate(info.ModDate);
    if (created) lines.push(`   <xmp:CreateDate>${created}</xmp:CreateDate>`);
    if (modified) lines.push(`   <xmp:ModifyDate>${modified}</xmp:ModifyDate>`, `   <xmp:MetadataDate>${modified}</xmp:MetadataDate>`);
    if (pdfa) lines.push(`   <pdfaid:part>${pdfa.part}</pdfaid:part>`, `   <pdfaid:conformance>${pdfa.conformance}</pdfaid:conformance>`);
    const text = '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/">\n <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n  <rdf:Description rdf:about=""'
      + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"'
      + (pdfa ? ' xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"' : '') + '>\n' + lines.join('\n') + '\n  </rdf:Description>\n </rdf:RDF>\n</x:xmpmeta>\n'
      + ' '.repeat(2000) + '\n<?xpacket end="w"?>';
    return new TextEncoder().encode(text);
  }
  const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate'];
  function readInfo(doc) {
    const P = global.PDFLib, ref = doc.context.trailerInfo.Info, dict = ref ? doc.context.lookup(ref) : null, info = {};
    if (dict instanceof P.PDFDict) for (const [key, value] of dict.entries()) { const text = textOf(value); if (text) info[key.decodeText()] = text; }
    return info;
  }
  function writeInfo(doc, info) {
    const dict = doc.context.obj({});
    for (const [key, value] of Object.entries(info)) if (value) dict.set(PN(key), /Date$/.test(key) ? global.PDFLib.PDFString.of(value) : pdfText(value));
    doc.context.trailerInfo.Info = doc.context.register(dict);
  }
  function pdfaClaim(doc) {
    const P = global.PDFLib, stream = doc.catalog.lookup(PN('Metadata'));
    if (!(stream instanceof P.PDFRawStream)) return null;
    let xml = ''; try { xml = new TextDecoder('utf-8').decode(P.decodePDFRawStream(stream).decode()); } catch (_) { return null; }
    const part = /pdfaid:part\s*(?:=\s*["']|>)\s*(\d)/.exec(xml), conformance = /pdfaid:conformance\s*(?:=\s*["']|>)\s*([ABUabu])/.exec(xml);
    return part ? { part: Number(part[1]), conformance: (conformance ? conformance[1] : 'B').toUpperCase() } : null;
  }
  function writeXmp(doc, info, pdfa) {
    const stream = doc.context.stream(xmpPacket(info, pdfa), { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PN('Metadata'), doc.context.register(stream));
  }

  async function metadata(context) {
    const { options, files, t } = context, doc = await loadPDF(files[0].bytes, t), P = global.PDFLib;
    const mode = options.metadataMode || 'update';
    ensure(['update', 'clear'].includes(mode), t('unknown'));
    const before = readInfo(doc), hadXmp = doc.catalog.has(PN('Metadata')), claim = pdfaClaim(doc);
    const info = mode === 'clear' ? {} : { ...before };
    for (const key of ['title', 'author', 'subject', 'keywords', 'creator', 'producer']) {
      const value = options[key] == null ? '' : String(options[key]).trim();
      ensure(value.length <= 1000, t('number', { name: key, min: 0, max: 1000 }));
      if (value) info[key[0].toUpperCase() + key.slice(1)] = value;
    }
    if (mode === 'update' && options.removeFields) for (const key of String(options.removeFields).split(/[,，\s]+/).filter(Boolean)) {
      const match = Object.keys(info).find(name => name.toLowerCase() === key.toLowerCase()); if (match) delete info[match];
    }
    if (mode === 'update' || Object.keys(info).length) info.ModDate = pdfDate(new Date());
    writeInfo(doc, info);
    const warnings = [];
    if (mode === 'clear') {
      doc.catalog.delete(PN('Metadata'));
      for (const page of doc.getPages()) page.node.delete(PN('Metadata'));
      if (hadXmp) warnings.push(t('metaXmpRemoved'));
      if (claim) warnings.push(t('metaPdfaLost'));
    } else if (hadXmp) { writeXmp(doc, info, claim); warnings.push(t('metaXmpRewritten')); }
    const data = await saveDocument(doc, options);
    return [{ ...result(options, files[0].name, 'metadata', data), warnings, report: { before, after: readInfo(await P.PDFDocument.load(data, { updateMetadata: false })) } }];
  }

  // Active content and hidden data. Scripts first: they are the main risk.
  const RISKY_ACTIONS = new Set(['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'Rendition', 'GoToE', 'Sound', 'Movie', 'RichMediaExecute', 'Hide', 'SetOCGState', 'Trans', 'GoTo3DView', 'ResetForm']);
  const MEDIA_ANNOTS = new Set(['Screen', 'RichMedia', 'Movie', 'Sound', '3D']);
  function stripActions(doc, report, allowed = () => false) {
    const P = global.PDFLib;
    const risky = value => { const action = value instanceof P.PDFRef ? doc.context.lookup(value) : value; const kind = action instanceof P.PDFDict ? nameOfObject(action.get(PN('S'))) : null; return kind && RISKY_ACTIONS.has(kind) && !allowed(kind, action) ? kind : null; };
    for (const object of Array.from(reachable(doc))) {
      const dict = dictOf(object); if (!(dict instanceof P.PDFDict)) continue;
      if (dict.has(PN('AA'))) { dict.delete(PN('AA')); report.push('AA'); }
      for (const key of ['A', 'OpenAction', 'Next']) {
        if (!dict.has(PN(key))) continue;
        const value = dict.get(PN(key));
        if (value instanceof P.PDFArray && key === 'Next') { const left = value.asArray().filter(item => !risky(item)); if (left.length !== value.size()) { dict.set(PN(key), doc.context.obj(left)); report.push('Next'); } continue; }
        const kind = risky(value); if (kind) { dict.delete(PN(key)); report.push(kind); }
      }
    }
    const names = doc.catalog.lookup(PN('Names'));
    if (names instanceof P.PDFDict && names.has(PN('JavaScript'))) { names.delete(PN('JavaScript')); report.push('JavaScript'); }
  }
  function removeAnnotationsWhere(doc, test, report, label) {
    const P = global.PDFLib; let count = 0;
    for (const page of doc.getPages()) {
      const annots = page.node.lookup(PN('Annots')); if (!(annots instanceof P.PDFArray)) continue;
      const kept = [], removed = new Set();
      for (const ref of annots.asArray()) { const dict = doc.context.lookup(ref); if (dict instanceof P.PDFDict && test(nameOfObject(dict.get(PN('Subtype'))), dict)) removed.add(String(ref)); else kept.push(ref); }
      for (const ref of annots.asArray()) { const dict = doc.context.lookup(ref); if (dict instanceof P.PDFDict && removed.has(String(dict.get(PN('Parent')))) && !removed.has(String(ref))) { removed.add(String(ref)); kept.splice(kept.indexOf(ref), 1); } }
      if (removed.size) { page.node.set(PN('Annots'), doc.context.obj(kept)); count += removed.size; }
    }
    if (count) report.push(label + ' ×' + count);
    return count;
  }
  function removeAttachments(doc, report) {
    const P = global.PDFLib, catalog = doc.catalog, names = catalog.lookup(PN('Names'));
    if (names instanceof P.PDFDict && names.has(PN('EmbeddedFiles'))) { names.delete(PN('EmbeddedFiles')); report.push('EmbeddedFiles'); }
    for (const key of ['AF', 'Collection']) if (catalog.has(PN(key))) { catalog.delete(PN(key)); report.push(key); }
    for (const page of doc.getPages()) if (page.node.has(PN('AF'))) { page.node.delete(PN('AF')); report.push('page AF'); }
    removeAnnotationsWhere(doc, subtype => subtype === 'FileAttachment', report, 'FileAttachment');
  }
  async function sanitize(context) {
    const { options, files, t } = context, doc = await loadPDF(files[0].bytes, t), P = global.PDFLib, removed = [];
    const on = (key, fallback = true) => options[key] == null ? fallback : options[key] === true || options[key] === 'true';
    if (on('removeScripts')) {
      stripActions(doc, removed);
      removeAnnotationsWhere(doc, subtype => MEDIA_ANNOTS.has(subtype), removed, 'media');
    }
    if (on('removeAttachments')) removeAttachments(doc, removed);
    if (on('removeXfa')) { const form = doc.catalog.lookup(PN('AcroForm')); if (form instanceof P.PDFDict && form.has(PN('XFA'))) { form.delete(PN('XFA')); removed.push('XFA'); } }
    if (on('removeMetadata')) {
      if (Object.keys(readInfo(doc)).length) removed.push('Info');
      delete doc.context.trailerInfo.Info;
      if (doc.catalog.has(PN('Metadata'))) { doc.catalog.delete(PN('Metadata')); removed.push('XMP'); }
      for (const object of Array.from(reachable(doc))) { const dict = dictOf(object); if (dict instanceof P.PDFDict && dict !== doc.catalog && dict.has(PN('Metadata'))) { dict.delete(PN('Metadata')); removed.push('object XMP'); } }
      for (const key of ['PieceInfo']) for (const object of Array.from(reachable(doc))) { const dict = dictOf(object); if (dict instanceof P.PDFDict && dict.has(PN(key))) { dict.delete(PN(key)); removed.push('PieceInfo'); } }
      for (const page of doc.getPages()) if (page.node.has(PN('Thumb'))) { page.node.delete(PN('Thumb')); removed.push('Thumb'); }
    }
    if (on('removeLinks', false)) removeAnnotationsWhere(doc, subtype => subtype === 'Link', removed, 'Link');
    if (on('removeAnnotations', false)) removeAnnotationsWhere(doc, subtype => !['Link', 'Widget'].includes(subtype), removed, 'annotations');
    const items = Array.from(new Set(removed));
    const data = await saveDocument(doc, options);
    const check = await P.PDFDocument.load(data, { updateMetadata: false }), left = [];
    if (on('removeScripts')) { const again = []; stripActions(check, again); if (again.length) left.push(...again); }
    ensure(!left.length, t('sanitizeLeft', { items: Array.from(new Set(left)).join(', ') }));
    return [{ ...result(options, files[0].name, 'sanitized', data), warnings: [items.length ? t('sanitizeRemoved', { items: items.join(', ') }) : t('sanitizeNone')], report: { removed: items } }];
  }

  // Outline syntax for one-line UI input: "1:Cover; 2:Chapter 1; >3:Section 1.1".
  function parseOutline(options, total, t) {
    let items = options.bookmarks;
    if (!Array.isArray(items)) {
      const text = String(options.outline || '').trim(); ensure(text, t('outlineEmpty'));
      items = text.split(/[;；\n]+/).map(part => part.trim()).filter(Boolean).map(part => {
        const m = /^(>*)\s*(\d+)\s*[:：]\s*(.+)$/.exec(part); ensure(m, t('outlineSyntax', { item: part.slice(0, 40) }));
        return { level: m[1].length + 1, page: Number(m[2]), title: m[3].trim() };
      });
    } else {
      const flat = [], walk = (list, level) => { for (const item of list) { ensure(item && typeof item === 'object', t('outlineSyntax', { item: '' })); const own = item.level == null ? level : Number(item.level); flat.push({ title: String(item.title || '').trim(), page: Number(item.page), level: own }); if (Array.isArray(item.children)) walk(item.children, own + 1); } };
      walk(items, 1); items = flat;
    }
    ensure(items.length && items.length <= 5000, t('outlineEmpty'));
    let previous = 0;
    for (const item of items) {
      ensure(item.title && item.title.length <= 500, t('outlineSyntax', { item: item.title.slice(0, 40) }));
      ensure(Number.isInteger(item.page) && item.page >= 1 && item.page <= total, t('outlinePage', { page: item.page }));
      ensure(Number.isInteger(item.level) && item.level >= 1 && item.level <= previous + 1 && item.level <= 16, t('outlineLevel', { item: item.title.slice(0, 40) }));
      previous = item.level;
    }
    return items;
  }
  function writeOutline(doc, items) {
    const P = global.PDFLib, pages = doc.getPages(), root = doc.context.obj({ Type: 'Outlines' }), rootRef = doc.context.register(root);
    const nodes = items.map(item => ({ item, dict: doc.context.obj({}), children: [] }));
    nodes.forEach(node => { node.ref = doc.context.register(node.dict); });
    const stack = [{ node: { dict: root, ref: rootRef, children: [] }, level: 0 }];
    for (const node of nodes) {
      while (stack[stack.length - 1].level >= node.item.level) stack.pop();
      const parent = stack[stack.length - 1].node; parent.children.push(node); node.parent = parent;
      stack.push({ node, level: node.item.level });
    }
    const link = parent => {
      const kids = parent.children; if (!kids.length) return 0;
      parent.dict.set(PN('First'), kids[0].ref); parent.dict.set(PN('Last'), kids[kids.length - 1].ref);
      let count = kids.length;
      kids.forEach((node, i) => {
        node.dict.set(PN('Title'), pdfText(node.item.title)); node.dict.set(PN('Parent'), parent.ref);
        if (i) node.dict.set(PN('Prev'), kids[i - 1].ref);
        if (i < kids.length - 1) node.dict.set(PN('Next'), kids[i + 1].ref);
        node.dict.set(PN('Dest'), doc.context.obj([pages[node.item.page - 1].ref, PN('XYZ'), P.PDFNull, P.PDFNull, P.PDFNull]));
        const inner = link(node); if (inner) { node.dict.set(PN('Count'), P.PDFNumber.of(node.item.level === 1 ? inner : -inner)); if (node.item.level === 1) count += inner; }
      });
      if (parent.dict === root) root.set(PN('Count'), P.PDFNumber.of(count));
      return kids.length;
    };
    link(stack[0].node);
    doc.catalog.set(PN('Outlines'), rootRef);
    doc.catalog.set(PN('PageMode'), PN('UseOutlines'));
  }
  async function bookmarks(context) {
    const { options, files, t } = context, doc = await loadPDF(files[0].bytes, t);
    const mode = options.bookmarkMode || 'replace'; ensure(['replace', 'remove'].includes(mode), t('unknown'));
    doc.catalog.delete(PN('Outlines'));
    if (String(doc.catalog.lookup(PN('PageMode'))) === '/UseOutlines') doc.catalog.delete(PN('PageMode'));
    let items = [];
    if (mode === 'replace') { items = parseOutline(options, doc.getPageCount(), t); writeOutline(doc, items); }
    return [{ ...result(options, files[0].name, mode === 'remove' ? 'no_bookmarks' : 'bookmarks', await saveDocument(doc, options)), report: { bookmarks: items.length } }];
  }

  // Attachments: document-level (EmbeddedFiles name tree) and FileAttachment annotations.
  function listAttachments(doc) {
    const P = global.PDFLib, found = [];
    const fileOf = (spec, fallback, source) => {
      if (!(spec instanceof P.PDFDict)) return;
      const ef = spec.lookup(PN('EF')), stream = ef instanceof P.PDFDict ? ef.lookup(PN('UF')) || ef.lookup(PN('F')) : null;
      if (!(stream instanceof P.PDFRawStream)) return;
      let data; try { data = P.decodePDFRawStream(stream).decode(); } catch (_) { data = null; }
      const subtype = nameOfObject(stream.dict.get(PN('Subtype')));
      found.push({ name: textOf(spec.lookup(PN('UF'))) || textOf(spec.lookup(PN('F'))) || fallback || 'attachment', description: textOf(spec.lookup(PN('Desc'))), mime: subtype ? subtype.replace(/#2F/gi, '/') : 'application/octet-stream', data, source });
    };
    const names = doc.catalog.lookup(PN('Names'));
    const walk = (node, depth = 0) => {
      if (!(node instanceof P.PDFDict) || depth > 32) return;
      const pairs = node.lookup(PN('Names'));
      if (pairs instanceof P.PDFArray) for (let i = 0; i + 1 < pairs.size(); i += 2) fileOf(pairs.lookup(i + 1), textOf(pairs.lookup(i)), 'document');
      const kids = node.lookup(PN('Kids')); if (kids instanceof P.PDFArray) kids.asArray().forEach(kid => walk(doc.context.lookup(kid), depth + 1));
    };
    if (names instanceof P.PDFDict) walk(names.lookup(PN('EmbeddedFiles')));
    doc.getPages().forEach((page, index) => {
      const annots = page.node.lookup(PN('Annots')); if (!(annots instanceof P.PDFArray)) return;
      for (const ref of annots.asArray()) { const dict = doc.context.lookup(ref); if (dict instanceof P.PDFDict && nameOfObject(dict.get(PN('Subtype'))) === 'FileAttachment') fileOf(dict.lookup(PN('FS')), '', 'page ' + (index + 1)); }
    });
    return found;
  }
  function safeFileName(name, used) {
    let base = String(name || 'attachment').split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'attachment';
    let candidate = base, n = 2;
    while (used.has(candidate.toLowerCase())) { const dot = base.lastIndexOf('.'); candidate = dot > 0 ? base.slice(0, dot) + '_' + n + base.slice(dot) : base + '_' + n; n++; }
    used.add(candidate.toLowerCase()); return candidate;
  }
  async function attachments(context) {
    const { options, files, t } = context, doc = await loadPDF(files[0].bytes, t);
    const mode = options.attachmentMode || 'extract'; ensure(['extract', 'remove', 'add'].includes(mode), t('unknown'));
    if (mode === 'extract') {
      const list = listAttachments(doc); ensure(list.length, t('noAttachments'));
      const used = new Set(), warnings = [], outputs = [];
      for (const item of list) {
        if (!item.data) { warnings.push(t('attachmentUnreadable', { name: item.name })); continue; }
        outputs.push({ name: safeFileName(item.name, used), bytes: item.data, mime: item.mime || 'application/octet-stream' });
      }
      ensure(outputs.length, t('noAttachments'));
      if (warnings.length) outputs[0].warnings = warnings;
      outputs[0].report = { attachments: list.map(({ name, description, mime, source, data }) => ({ name, description, mime, source, size: data ? data.length : null })) };
      return outputs;
    }
    if (mode === 'remove') {
      const removed = []; removeAttachments(doc, removed);
      return [{ ...result(options, files[0].name, 'no_attachments', await saveDocument(doc, options)), warnings: [removed.length ? t('sanitizeRemoved', { items: removed.join(', ') }) : t('noAttachments')] }];
    }
    ensure(options.attachmentBytes && bytes(options.attachmentBytes, t).length, t('attachmentRequired'));
    const name = String(options.attachmentName || 'attachment').split(/[\\/]/).pop().slice(0, 200) || 'attachment';
    await doc.attach(bytes(options.attachmentBytes, t).slice(), name, { mimeType: options.attachmentMime || 'application/octet-stream', description: options.attachmentDescription ? String(options.attachmentDescription).slice(0, 1000) : undefined, creationDate: new Date(), modificationDate: new Date() });
    return [{ ...result(options, files[0].name, 'attached', await saveDocument(doc, options)) }];
  }

  // Paper sizes in PDF points, portrait.
  const PAPER = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224] };
  function displayed(page) {
    const box = page.getCropBox(), rotation = ((page.getRotation().angle % 360) + 360) % 360;
    return { box, rotation, width: rotation % 180 ? box.height : box.width, height: rotation % 180 ? box.width : box.height };
  }
  // Draw an embedded page so that it appears as it is displayed (rotation applied).
  function drawDisplayed(target, embedded, info, x, y, scale) {
    const w = info.box.width * scale, h = info.box.height * scale, { degrees } = global.PDFLib;
    const at = { 0: [x, y, 0], 90: [x, y + w, -90], 180: [x + w, y + h, 180], 270: [x + h, y, 90] }[info.rotation] || [x, y, 0];
    target.drawPage(embedded, { x: at[0], y: at[1], xScale: scale, yScale: scale, rotate: degrees(at[2]) });
  }
  function sheetSize(options, first, landscape, t) {
    const paper = options.paper || 'A4';
    let [w, h] = paper === 'auto' ? [first.width, first.height].sort((a, b) => a - b) : PAPER[paper] || [];
    ensure(w && h, t('unknown'));
    return landscape ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
  }
  async function layout(context) {
    const { options, files, t, signal } = context, P = global.PDFLib, source = await loadPDF(files[0].bytes, t);
    const mode = options.layoutMode || 'nup'; ensure(['nup', 'booklet'].includes(mode), t('unknown'));
    const indices = selection(options, source.getPageCount(), t), out = await P.PDFDocument.create();
    const pages = indices.map(index => source.getPage(index)), infos = pages.map(displayed);
    const margin = finite(options.margin, 18, 0, 144, 'margin', t), gap = finite(options.gap, 6, 0, 144, 'gap', t), border = options.border === true || options.border === 'true';
    const embedded = await out.embedPages(pages, pages.map((page, i) => ({ left: infos[i].box.x, bottom: infos[i].box.y, right: infos[i].box.x + infos[i].box.width, top: infos[i].box.y + infos[i].box.height })));
    const place = (sheet, slot, cell) => {
      if (slot == null || slot >= pages.length) return;
      const info = infos[slot], scale = Math.min(cell.w / info.width, cell.h / info.height);
      const x = cell.x + (cell.w - info.width * scale) / 2, y = cell.y + (cell.h - info.height * scale) / 2;
      drawDisplayed(sheet, embedded[slot], info, x, y, scale);
      if (border) sheet.drawRectangle({ x, y, width: info.width * scale, height: info.height * scale, borderColor: P.rgb(.6, .6, .6), borderWidth: .5 });
    };
    const warnings = [t('layoutAnnots')];
    if (mode === 'nup') {
      const per = Number(options.perSheet || 4); ensure([2, 4, 6, 8, 9, 16].includes(per), t('unknown'));
      const wide = { 2: true, 4: false, 6: true, 8: true, 9: false, 16: false }[per];
      const orientation = options.orientation || 'auto', landscape = orientation === 'auto' ? (infos[0].width > infos[0].height ? !wide : wide) : orientation === 'landscape';
      const [W, H] = sheetSize(options, infos[0], landscape, t);
      const grid = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3], 16: [4, 4] }[per];
      const [cols, rows] = W >= H ? grid : [grid[1], grid[0]];
      const cw = (W - 2 * margin - (cols - 1) * gap) / cols, chh = (H - 2 * margin - (rows - 1) * gap) / rows;
      ensure(cw > 10 && chh > 10, t('rectangle'));
      const order = options.order || 'ltr'; ensure(['ltr', 'rtl', 'column', 'column-rtl'].includes(order), t('unknown'));
      for (let start = 0; start < pages.length; start += per) {
        cancelled(signal, t);
        const sheet = out.addPage([W, H]);
        for (let k = 0; k < per; k++) {
          let col, row;
          if (order.startsWith('column')) { col = Math.floor(k / rows); row = k % rows; } else { row = Math.floor(k / cols); col = k % cols; }
          if (order.endsWith('rtl')) col = cols - 1 - col;
          place(sheet, start + k, { x: margin + col * (cw + gap), y: H - margin - (row + 1) * chh - row * gap, w: cw, h: chh });
        }
        notify(context, Math.min(start + per, pages.length), pages.length); await yieldPage(signal, t);
      }
    } else {
      const count = Math.ceil(pages.length / 4) * 4, padded = count - pages.length, rtl = options.binding === 'right';
      const [W, H] = sheetSize(options, infos[0], true, t), half = (W - 2 * margin - gap) / 2;
      const cells = [{ x: margin, y: margin, w: half, h: H - 2 * margin }, { x: margin + half + gap, y: margin, w: half, h: H - 2 * margin }];
      for (let i = 0; i < count / 4; i++) {
        cancelled(signal, t);
        const sides = [[count - 1 - 2 * i, 2 * i], [2 * i + 1, count - 2 - 2 * i]];
        for (const [left, right] of sides) {
          const sheet = out.addPage([W, H]), pair = rtl ? [right, left] : [left, right];
          place(sheet, pair[0], cells[0]); place(sheet, pair[1], cells[1]);
        }
        notify(context, i + 1, count / 4); await yieldPage(signal, t);
      }
      if (padded) warnings.push(t('bookletPadded', { count: padded }));
      warnings.push(t('bookletPrint'));
    }
    return [{ ...result(options, files[0].name, mode === 'booklet' ? 'booklet' : (options.perSheet || 4) + 'up', await out.save()), warnings }];
  }

  // Normalise page size in place: content, annotations and boxes are scaled together,
  // so links, form fields and the text layer survive.
  function transformAnnotation(dict, m) {
    const P = global.PDFLib, map = array => array.asArray().map((v, i) => P.PDFNumber.of(i % 2 ? m.s * v.asNumber() + m.ty : m.s * v.asNumber() + m.tx));
    for (const key of ['QuadPoints', 'Vertices', 'L', 'CL']) { const value = dict.lookup(PN(key)); if (value instanceof P.PDFArray && value.asArray().every(v => v instanceof P.PDFNumber)) dict.set(PN(key), dict.context.obj(map(value))); }
    const ink = dict.lookup(PN('InkList'));
    if (ink instanceof P.PDFArray) dict.set(PN('InkList'), dict.context.obj(ink.asArray().map(item => { const array = dict.context.lookup(item); return array instanceof P.PDFArray ? dict.context.obj(map(array)) : item; })));
    const rect = dict.lookup(PN('Rect'));
    if (rect instanceof P.PDFArray && rect.size() === 4 && rect.asArray().every(v => v instanceof P.PDFNumber)) dict.set(PN('Rect'), dict.context.obj(map(rect)));
  }
  async function resize(context) {
    const { options, files, t, signal } = context, P = global.PDFLib, doc = await loadPDF(files[0].bytes, t);
    const paper = PAPER[options.paper || 'A4']; ensure(paper, t('unknown'));
    const orientation = options.orientation || 'auto'; ensure(['auto', 'portrait', 'landscape'].includes(orientation), t('unknown'));
    const fit = options.fit || 'fit'; ensure(['fit', 'none'].includes(fit), t('unknown'));
    const selected = selection(options, doc.getPageCount(), t);
    for (let n = 0; n < selected.length; n++) {
      cancelled(signal, t);
      const page = doc.getPage(selected[n]), info = displayed(page), box = info.box;
      const landscape = orientation === 'auto' ? info.width > info.height : orientation === 'landscape';
      let [W, H] = landscape ? [paper[1], paper[0]] : paper;
      if (info.rotation % 180) [W, H] = [H, W];
      let s = fit === 'fit' ? Math.min(W / box.width, H / box.height) : 1;
      const m = { s, tx: (W - s * box.width) / 2 - s * box.x, ty: (H - s * box.height) / 2 - s * box.y };
      const start = doc.context.register(doc.context.contentStream([P.pushGraphicsState(), P.concatTransformationMatrix(s, 0, 0, s, m.tx, m.ty)]));
      const end = doc.context.register(doc.context.contentStream([P.popGraphicsState()]));
      page.node.wrapContentStreams(start, end);
      const annots = page.node.lookup(PN('Annots'));
      if (annots instanceof P.PDFArray) for (const ref of annots.asArray()) { const dict = doc.context.lookup(ref); if (dict instanceof P.PDFDict) transformAnnotation(dict, m); }
      for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(PN(key));
      page.setMediaBox(0, 0, W, H); page.setCropBox(0, 0, W, H);
      notify(context, n + 1, selected.length); await yieldPage(signal, t);
    }
    return [{ ...result(options, files[0].name, String(options.paper || 'A4'), await doc.save()), warnings: [t('resizeLinks')] }];
  }

  // A page is blank when nothing visible is painted: no visible glyphs, no
  // non-white fills or strokes, images (almost) entirely white, and no annotations.
  async function blankPage(jsPage, OPS, threshold) {
    const text = await jsPage.getTextContent();
    if (text.items.some(item => (item.str || '').trim())) return false;
    const annots = await jsPage.getAnnotations();
    if (annots.some(a => !['Link', 'Popup'].includes(a.subtype))) return false;
    const list = await jsPage.getOperatorList({ annotationMode: 0, intent: 'oplist' });
    let fill = 'black', stroke = 'black';
    const white = value => (typeof value === 'string' && /^#?f{6}$/i.test(value)) || (Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(v => v >= 254)) || value === 'white';
    const colorOf = args => args.length === 1 ? args[0] : Array.from(args);
    const paintFill = new Set([OPS.fill, OPS.eoFill, OPS.shadingFill]), paintStroke = new Set([OPS.stroke, OPS.closeStroke]);
    const paintBoth = new Set([OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    for (let k = 0; k < list.fnArray.length; k++) {
      const fn = list.fnArray[k], a = list.argsArray[k];
      if (fn === OPS.setFillRGBColor) fill = white(colorOf(a)) ? 'white' : 'ink';
      else if (fn === OPS.setStrokeRGBColor) stroke = white(colorOf(a)) ? 'white' : 'ink';
      else if (fn === OPS.setFillGray) fill = a[0] >= .99 ? 'white' : 'ink';
      else if (fn === OPS.setStrokeGray) stroke = a[0] >= .99 ? 'white' : 'ink';
      else if (fn === OPS.setFillCMYKColor) fill = Array.from(a).every(v => v <= .01) ? 'white' : 'ink';
      else if (fn === OPS.setStrokeCMYKColor) stroke = Array.from(a).every(v => v <= .01) ? 'white' : 'ink';
      else if ([OPS.setFillColorN, OPS.setFillColor, OPS.setFillColorSpace].includes(fn)) fill = 'ink';
      else if ([OPS.setStrokeColorN, OPS.setStrokeColor, OPS.setStrokeColorSpace].includes(fn)) stroke = 'ink';
      else if (fn === OPS.showText || fn === OPS.showSpacedText) { if (a[0]?.some?.(g => g && typeof g === 'object' && (g.unicode || '').trim())) return false; }
      else if (fn === OPS.constructPath) {
        const op = typeof a[0] === 'number' ? a[0] : null;
        if (op != null && (paintFill.has(op) && fill !== 'white' || paintStroke.has(op) && stroke !== 'white' || paintBoth.has(op) && (fill !== 'white' || stroke !== 'white'))) return false;
      }
      else if (paintFill.has(fn) && fill !== 'white' || paintStroke.has(fn) && stroke !== 'white' || paintBoth.has(fn) && (fill !== 'white' || stroke !== 'white')) return false;
      else if (fn === OPS.paintImageMaskXObject || fn === OPS.paintSolidColorImageMask || fn === OPS.paintImageMaskXObjectGroup || fn === OPS.paintImageMaskXObjectRepeat) { if (fill !== 'white') return false; }
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat || fn === OPS.paintInlineImageXObjectGroup) {
        let image;
        try { image = fn === OPS.paintInlineImageXObject ? a[0] : await imageData(jsPage, a[0]); } catch (_) { return false; }
        if (!image?.data) return false;
        const channels = image.channels || (image.kind === 3 ? 4 : image.kind === 2 ? 3 : 0);
        if (!channels) return false;
        const pixels = image.width * image.height, step = Math.max(1, Math.floor(pixels / 1000000)); let dark = 0, seen = 0;
        for (let p = 0; p < pixels; p += step) {
          const o = p * channels, alpha = channels === 4 ? image.data[o + 3] : 255; seen++;
          if (alpha > 16 && Math.min(image.data[o], image.data[o + 1], image.data[o + 2]) < 215) dark++;
        }
        if (dark / seen > threshold) return false;
      }
    }
    return true;
  }
  async function blankPages(context) {
    const { options, files, t, signal } = context, P = global.PDFLib, source = bytes(files[0].bytes, t).slice();
    const threshold = { strict: .0005, normal: .002, loose: .01 }[options.sensitivity || 'normal']; ensure(threshold, t('unknown'));
    const { library, doc: jsDoc } = await openForRedaction(source, signal, t), blank = [];
    try {
      for (let i = 1; i <= jsDoc.numPages; i++) {
        cancelled(signal, t); const page = await jsDoc.getPage(i);
        if (await blankPage(page, library.OPS, threshold)) blank.push(i);
        page.cleanup(); notify(context, i, jsDoc.numPages); await yieldPage(signal, t);
      }
    } finally { await jsDoc.destroy(); }
    const doc = await loadPDF(source, t);
    ensure(blank.length < doc.getPageCount(), t('blankAll'));
    for (const page of blank.slice().reverse()) doc.removePage(page - 1);
    return [{ ...result(options, files[0].name, 'no_blank', await doc.save()), warnings: [blank.length ? t('blankRemoved', { pages: blank.join(', ') }) : t('blankNone')], report: { removedPages: blank } }];
  }


  // ---- PDF/A-2b, best effort, with a self-check. Formal validation (veraPDF) is
  // not done here; the report says which rules were checked. ----
  function iccSRGB() {
    const parts = [], push = (sig, data) => parts.push({ sig, data });
    const be = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], s15 = v => be(Math.round(v * 65536) >>> 0);
    const ascii = s => Array.from(s, c => c.charCodeAt(0));
    const xyz = (x, y, z) => [...ascii('XYZ '), 0, 0, 0, 0, ...s15(x), ...s15(y), ...s15(z)];
    const desc = 'sRGB IEC61966-2.1 (Pdf4Agent)';
    push('desc', [...ascii('desc'), 0, 0, 0, 0, ...be(desc.length + 1), ...ascii(desc), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(67).fill(0)]);
    push('cprt', [...ascii('text'), 0, 0, 0, 0, ...ascii('No copyright, use freely'), 0]);
    push('wtpt', xyz(.9642, 1, .8249));
    push('rXYZ', xyz(.4361, .2225, .0139)); push('gXYZ', xyz(.3851, .7169, .0971)); push('bXYZ', xyz(.1431, .0606, .7141));
    const curve = [...ascii('curv'), 0, 0, 0, 0, ...be(1024)];
    for (let i = 0; i < 1024; i++) { const v = i / 1023, lin = v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4), q = Math.round(lin * 65535); curve.push(q >> 8, q & 255); }
    push('rTRC', curve);
    const tags = [...parts.map(p => ({ sig: p.sig, data: p.data })), { sig: 'gTRC', same: 'rTRC' }, { sig: 'bTRC', same: 'rTRC' }];
    let offset = 128 + 4 + tags.length * 12; const table = [], blobs = [], placed = {};
    for (const tag of tags) {
      if (tag.same) { table.push(...ascii(tag.sig), ...be(placed[tag.same][0]), ...be(placed[tag.same][1])); continue; }
      while (offset % 4) { blobs.push(0); offset++; }
      placed[tag.sig] = [offset, tag.data.length]; table.push(...ascii(tag.sig), ...be(offset), ...be(tag.data.length));
      blobs.push(...tag.data); offset += tag.data.length;
    }
    const size = 128 + 4 + table.length + blobs.length, header = new Array(128).fill(0);
    header.splice(0, 4, ...be(size)); header.splice(8, 4, 2, 0x10, 0, 0); header.splice(12, 4, ...ascii('mntr'));
    header.splice(16, 4, ...ascii('RGB ')); header.splice(20, 4, ...ascii('XYZ '));
    header.splice(24, 12, 0x07, 0xe2, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0); header.splice(36, 4, ...ascii('acsp'));
    header.splice(68, 12, ...s15(.9642), ...s15(1), ...s15(.8249));
    return Uint8Array.from([...header, ...be(tags.length), ...table, ...blobs]);
  }
  const WIN_ANSI_HIGH = { 128: 0x20AC, 130: 0x201A, 131: 0x0192, 132: 0x201E, 133: 0x2026, 134: 0x2020, 135: 0x2021, 136: 0x02C6, 137: 0x2030, 138: 0x0160, 139: 0x2039, 140: 0x0152, 142: 0x017D, 145: 0x2018, 146: 0x2019, 147: 0x201C, 148: 0x201D, 149: 0x2022, 150: 0x2013, 151: 0x2014, 152: 0x02DC, 153: 0x2122, 154: 0x0161, 155: 0x203A, 156: 0x0153, 158: 0x017E, 159: 0x0178 };
  const winAnsi = code => code >= 32 && code <= 126 || code >= 160 && code <= 255 ? code : WIN_ANSI_HIGH[code] || null;
  // The standard Helvetica family can be replaced by the metric-compatible
  // Liberation Sans that ships with pdf.js. Other non-embedded fonts are reported.
  const LIBERATION = { '': 'Regular', Bold: 'Bold', Oblique: 'Italic', Italic: 'Italic', BoldOblique: 'BoldItalic', BoldItalic: 'BoldItalic' };
  function liberationStyle(baseFont) {
    const m = /^(?:[A-Z]{6}\+)?(Helvetica|Arial|ArialMT|Arial,?)(?:[-,](Bold|Oblique|Italic|BoldOblique|BoldItalic|ItalicMT|BoldMT|BoldItalicMT))?$/.exec(baseFont || '');
    if (!m) return null;
    const style = (m[2] || '').replace(/MT$/, '');
    return LIBERATION[style] || null;
  }
  async function embedLiberation(doc, font, style, t, cache) {
    const P = global.PDFLib;
    const encoding = font.lookup(PN('Encoding'));
    if (encoding && nameOfObject(encoding) !== 'WinAnsiEncoding') return false;
    if (!cache[style]) {
      const data = await assetBytes('vendor/pdfjs/standard_fonts/LiberationSans-' + style + '.ttf', 'pdfjs', t);
      ensure(global.fontkit, t('font'));
      const program = global.fontkit.create(data), scale = 1000 / program.unitsPerEm;
      const widths = [];
      for (let code = 32; code <= 255; code++) { const cp = winAnsi(code), glyph = cp ? program.glyphForCodePoint(cp) : null; widths.push(Math.round((glyph && glyph.id ? glyph.advanceWidth : 0) * scale)); }
      const stream = doc.context.flateStream(data, { Length1: data.length });
      const name = 'LiberationSans' + (style === 'Regular' ? '' : '-' + style);
      const descriptor = doc.context.obj({
        Type: 'FontDescriptor', FontName: name, Flags: 32 + (/Italic/.test(style) ? 64 : 0),
        FontBBox: [program.bbox.minX, program.bbox.minY, program.bbox.maxX, program.bbox.maxY].map(v => Math.round(v * scale)),
        ItalicAngle: program.italicAngle || 0, Ascent: Math.round(program.ascent * scale), Descent: Math.round(program.descent * scale),
        CapHeight: Math.round((program.capHeight || program.ascent) * scale), StemV: /Bold/.test(style) ? 120 : 80
      });
      descriptor.set(PN('FontFile2'), doc.context.register(stream));
      cache[style] = { name, widths, descriptor: doc.context.register(descriptor) };
    }
    const entry = cache[style];
    font.set(PN('Subtype'), PN('TrueType')); font.set(PN('BaseFont'), PN(entry.name));
    font.set(PN('Encoding'), PN('WinAnsiEncoding')); font.set(PN('FirstChar'), P.PDFNumber.of(32)); font.set(PN('LastChar'), P.PDFNumber.of(255));
    font.set(PN('Widths'), doc.context.obj(entry.widths)); font.set(PN('FontDescriptor'), entry.descriptor);
    return true;
  }
  const PDFA_ANNOTS = new Set(['Text', 'Link', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'Popup', 'Widget', 'PrinterMark', 'TrapNet', 'Watermark', 'Redact']);
  const NAMED_OK = new Set(['NextPage', 'PrevPage', 'FirstPage', 'LastPage']);
  function fontEmbedded(doc, font) {
    const P = global.PDFLib, subtype = nameOfObject(font.get(PN('Subtype')));
    if (subtype === 'Type3') return true;
    let target = font;
    if (subtype === 'Type0') { const kids = font.lookup(PN('DescendantFonts')); target = kids instanceof P.PDFArray ? doc.context.lookup(kids.get(0)) : null; }
    const descriptor = target instanceof P.PDFDict ? target.lookup(PN('FontDescriptor')) : null;
    return descriptor instanceof P.PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some(key => descriptor.has(PN(key)));
  }
  const usesCMYK = text => /\/(?:DeviceCMYK|CMYK)\b/.test(text) || /(?:^|[\s\]>)])[kK](?=\s|$)/m.test(text);
  // One pass that fixes what can be fixed safely and lists the rest.
  async function pdfaFix(doc, t, fixes, problems, cache) {
    const P = global.PDFLib, catalog = doc.catalog;
    const fixed = label => fixes.push(label);
    // Actions, scripts and attachments.
    const removed = [];
    stripActions(doc, removed);
    for (const object of Array.from(reachable(doc))) {
      const dict = dictOf(object); if (!(dict instanceof P.PDFDict)) continue;
      for (const key of ['A', 'OpenAction']) {
        const action = dict.lookup(PN(key));
        if (action instanceof P.PDFDict && nameOfObject(action.get(PN('S'))) === 'Named' && !NAMED_OK.has(nameOfObject(action.get(PN('N'))))) { dict.delete(PN(key)); removed.push('Named'); }
      }
    }
    if (removed.length) fixed('actions: ' + Array.from(new Set(removed)).join(', '));
    const attachments = []; removeAttachments(doc, attachments); if (attachments.length) fixed('attachments');
    const form = catalog.lookup(PN('AcroForm'));
    if (form instanceof P.PDFDict) {
      if (form.has(PN('XFA'))) { form.delete(PN('XFA')); fixed('XFA'); }
    }
    for (const key of ['Perms', 'Requirements']) if (catalog.has(PN(key))) { catalog.delete(PN(key)); fixed(key); }
    // Annotations: allowed types, printable, with a normal appearance only.
    let widgetsWithoutAppearance = false;
    removeAnnotationsWhere(doc, subtype => !PDFA_ANNOTS.has(subtype), fixes, 'annotations not allowed in PDF/A');
    for (const page of doc.getPages()) {
      const annots = page.node.lookup(PN('Annots')); if (!(annots instanceof P.PDFArray)) continue;
      for (const ref of annots.asArray()) {
        const dict = doc.context.lookup(ref); if (!(dict instanceof P.PDFDict)) continue;
        const subtype = nameOfObject(dict.get(PN('Subtype')));
        let flags = dict.lookup(PN('F'))?.asNumber?.() || 0;
        const wanted = subtype === 'Popup' ? flags & ~(1 | 2 | 32 | 256) : ((flags | 4) & ~(1 | 2 | 32 | 256)) | (subtype === 'Text' ? 8 | 16 : 0);
        if (wanted !== flags) { dict.set(PN('F'), P.PDFNumber.of(wanted)); flags = wanted; }
        const ap = dict.lookup(PN('AP'));
        if (ap instanceof P.PDFDict && (ap.has(PN('R')) || ap.has(PN('D')))) { ap.delete(PN('R')); ap.delete(PN('D')); fixed('rollover/down appearances'); }
        if (['Popup', 'Link'].includes(subtype)) continue;
        const rect = annotationRect(dict), zero = rect && (rect[2] - rect[0] <= 0 || rect[3] - rect[1] <= 0);
        if (!(ap instanceof P.PDFDict) || !ap.has(PN('N'))) { if (zero) continue; if (subtype === 'Widget') widgetsWithoutAppearance = true; else removed.push('no-appearance ' + subtype); }
      }
    }
    removeAnnotationsWhere(doc, (subtype, dict) => !['Popup', 'Link', 'Widget'].includes(subtype) && !(dict.lookup(PN('AP')) instanceof P.PDFDict && dict.lookup(PN('AP')).has(PN('N'))) && !(annotationRect(dict) && (annotationRect(dict)[2] <= annotationRect(dict)[0] || annotationRect(dict)[3] <= annotationRect(dict)[1])), fixes, 'annotations without appearance');
    if (widgetsWithoutAppearance) {
      const data = await assetBytes('vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf', 'pdfjs', t);
      try {
        doc.registerFontkit(global.fontkit);
        doc.getForm().updateFieldAppearances(await doc.embedFont(data, { subset: false }));
        fixed('form appearances');
      } catch (_) { problems.push({ rule: '6.3.3', message: t('pdfaFormAppearance') }); }
    }
    if (form instanceof P.PDFDict && form.has(PN('NeedAppearances'))) { form.delete(PN('NeedAppearances')); fixed('NeedAppearances'); }
    // Objects: fonts, images, graphics states, LZW streams, PostScript.
    let cmyk = false;
    for (const object of Array.from(reachable(doc))) {
      const dict = dictOf(object); if (!(dict instanceof P.PDFDict)) continue;
      const type = nameOfObject(dict.get(PN('Type'))), subtype = nameOfObject(dict.get(PN('Subtype')));
      if (type === 'Font' || (!type && ['Type1', 'MMType1', 'TrueType', 'Type0', 'Type3'].includes(subtype) && dict.has(PN('BaseFont')))) {
        if (!fontEmbedded(doc, dict)) {
          const base = nameOfObject(dict.get(PN('BaseFont'))), style = ['Type1', 'TrueType'].includes(subtype) ? liberationStyle(base) : null;
          if (style && await embedLiberation(doc, dict, style, t, cache)) fixed('font ' + base + ' → Liberation Sans');
          else problems.push({ rule: '6.2.11.4', message: t('pdfaFont', { font: base || '?' }) });
        }
        continue;
      }
      if (subtype === 'Image') {
        if (dict.lookup(PN('Interpolate')) === P.PDFBool.True) { dict.set(PN('Interpolate'), P.PDFBool.False); fixed('image interpolation'); }
        for (const key of ['Alternates', 'OPI']) if (dict.has(PN(key))) { dict.delete(PN(key)); fixed('image ' + key); }
      }
      if (subtype === 'PS' || dict.has(PN('PS'))) { if (subtype === 'PS') problems.push({ rule: '6.2.9', message: t('pdfaPostScript') }); else { dict.delete(PN('PS')); fixed('PS'); } }
      if (type === 'ExtGState') {
        for (const key of ['TR', 'TR2']) { const value = dict.get(PN(key)); if (value && nameOfObject(value) !== 'Default') { dict.delete(PN(key)); fixed('transfer function'); } }
        if (dict.has(PN('HTO'))) { dict.delete(PN('HTO')); fixed('HTO'); }
      }
      if (subtype === 'Form' && dict.has(PN('OPI'))) { dict.delete(PN('OPI')); fixed('OPI'); }
      if (!cmyk && /\/DeviceCMYK\b/.test(dict.toString())) cmyk = true;
      if (object instanceof P.PDFRawStream) {
        const filter = dict.lookup(PN('Filter')), filters = filter instanceof P.PDFArray ? filter.asArray().map(nameOfObject) : [nameOfObject(filter)];
        if (filters.includes('LZWDecode')) {
          try {
            const decoded = P.decodePDFRawStream(object).decode(), replacement = doc.context.flateStream(decoded);
            for (const [key, value] of dict.entries()) if (!['Filter', 'DecodeParms', 'Length'].includes(key.decodeText())) replacement.dict.set(key, value);
            const ref = Array.from(doc.context.enumerateIndirectObjects()).find(([, value]) => value === object)?.[0];
            if (ref) { doc.context.assign(ref, replacement); fixed('LZW'); } else problems.push({ rule: '6.1.7', message: t('pdfaLzw') });
          } catch (_) { problems.push({ rule: '6.1.7', message: t('pdfaLzw') }); }
        }
        if (!cmyk && (subtype === 'Form' || dict.has(PN('PatternType')) || !subtype && !type && !dict.has(PN('Length1')) && !dict.has(PN('N')))) {
          try { if (usesCMYK((decoded => latin(decoded, 0, Math.min(decoded.length, 5e6)))(P.decodePDFRawStream(object).decode()))) cmyk = true; } catch (_) { /* unreadable stream: no colour evidence */ }
        }
      }
    }
    if (!cmyk) for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof P.PDFArray && /\/DeviceCMYK\b/.test(object.toString())) { cmyk = true; break; }
    for (const page of doc.getPages()) if (!cmyk) { try { const b = contentBytes(page); if (usesCMYK(latin(b, 0, b.length))) cmyk = true; } catch (_) { /* ignore */ } }
    // Colour: an sRGB output intent, plus a CMYK default space when DeviceCMYK is used.
    if (!catalog.has(PN('OutputIntents'))) {
      const profile = doc.context.flateStream(iccSRGB(), { N: 3 });
      catalog.set(PN('OutputIntents'), doc.context.obj([doc.context.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: P.PDFString.of('sRGB IEC61966-2.1'), Info: P.PDFString.of('sRGB IEC61966-2.1'), RegistryName: P.PDFString.of('http://www.color.org'), DestOutputProfile: doc.context.register(profile) })]));
      fixed('sRGB output intent');
    } else {
      const intents = catalog.lookup(PN('OutputIntents'));
      if (intents instanceof P.PDFArray) for (const item of intents.asArray()) { const intent = doc.context.lookup(item); if (intent instanceof P.PDFDict && nameOfObject(intent.get(PN('S'))) !== 'GTS_PDFA1') problems.push({ rule: '6.2.3', message: t('pdfaIntent') }); }
    }
    if (cmyk) {
      const profile = await assetBytes('vendor/pdfjs/iccs/CGATS001Compat-v2-micro.icc', 'pdfjs', t);
      const space = doc.context.obj([PN('ICCBased'), doc.context.register(doc.context.flateStream(profile, { N: 4 }))]), spaceRef = doc.context.register(space);
      const resources = new Set();
      for (const page of doc.getPages()) { const r = page.node.Resources(); if (r) resources.add(r); }
      for (const object of Array.from(reachable(doc))) { const dict = dictOf(object); const r = dict instanceof P.PDFDict ? dict.lookup(PN('Resources')) : null; if (r instanceof P.PDFDict) resources.add(r); }
      for (const r of resources) {
        let spaces = r.lookup(PN('ColorSpace'));
        if (!(spaces instanceof P.PDFDict)) { spaces = doc.context.obj({}); r.set(PN('ColorSpace'), spaces); }
        if (!spaces.has(PN('DefaultCMYK'))) spaces.set(PN('DefaultCMYK'), spaceRef);
      }
      fixed('DefaultCMYK');
    }
    // Optional content configurations need a name and no AS entry.
    const oc = catalog.lookup(PN('OCProperties'));
    if (oc instanceof P.PDFDict) {
      const configs = [oc.lookup(PN('D')), ...(oc.lookup(PN('Configs')) instanceof P.PDFArray ? oc.lookup(PN('Configs')).asArray().map(ref => doc.context.lookup(ref)) : [])];
      configs.forEach((config, i) => { if (!(config instanceof P.PDFDict)) return; if (!config.has(PN('Name'))) config.set(PN('Name'), P.PDFString.of(i ? 'Config ' + i : 'Default')); if (config.has(PN('AS'))) config.delete(PN('AS')); });
    }
    for (const page of doc.getPages()) {
      const box = page.getMediaBox();
      if (box.width < 3 || box.height < 3 || box.width > 14400 || box.height > 14400) problems.push({ rule: '6.1.13', message: t('pdfaPageSize') });
    }
  }
  // Rules re-read from the saved file. Problems here mean the output is not PDF/A.
  async function pdfaAudit(data) {
    const P = global.PDFLib, doc = await P.PDFDocument.load(data, { updateMetadata: false }), issues = [];
    const head = latin(data, 0, 16);
    if (!/^%PDF-1\.[0-7]/.test(head)) issues.push('header');
    if (!(data[data.indexOf(10) + 1] === 37 && [1, 2, 3, 4].every(i => data[data.indexOf(10) + 1 + i] > 127))) issues.push('binary comment');
    if (!doc.context.trailerInfo.ID) issues.push('trailer ID');
    if (doc.context.trailerInfo.Encrypt) issues.push('encryption');
    const claim = pdfaClaim(doc); if (!claim || claim.part !== 2) issues.push('XMP pdfaid');
    const info = readInfo(doc), stream = doc.catalog.lookup(PN('Metadata'));
    if (stream instanceof P.PDFRawStream && stream.dict.has(PN('Filter'))) issues.push('XMP filter');
    let xml = ''; try { xml = new TextDecoder().decode(P.decodePDFRawStream(stream).decode()); } catch (_) { issues.push('XMP'); }
    const has = (tag, value) => xml.includes(`<${tag}>${xmlEscape(value)}</${tag}>`) || xml.includes(`>${xmlEscape(value)}</rdf:li>`);
    for (const [key, tag] of [['Title', 'dc:title'], ['Author', 'dc:creator'], ['Subject', 'dc:description'], ['Keywords', 'pdf:Keywords'], ['Producer', 'pdf:Producer'], ['Creator', 'xmp:CreatorTool']]) if (info[key] && !has(tag, info[key])) issues.push('Info/XMP ' + key);
    for (const [key, tag] of [['CreationDate', 'xmp:CreateDate'], ['ModDate', 'xmp:ModifyDate']]) if (info[key] && !xml.includes(`<${tag}>${isoFromPdfDate(info[key])}</${tag}>`)) issues.push('Info/XMP ' + key);
    if (!doc.catalog.has(PN('OutputIntents'))) issues.push('OutputIntent');
    const names = doc.catalog.lookup(PN('Names'));
    if (names instanceof P.PDFDict && (names.has(PN('JavaScript')) || names.has(PN('EmbeddedFiles')))) issues.push('JavaScript/EmbeddedFiles');
    const form = doc.catalog.lookup(PN('AcroForm'));
    if (form instanceof P.PDFDict && (form.has(PN('XFA')) || form.lookup(PN('NeedAppearances')) === P.PDFBool.True)) issues.push('AcroForm');
    for (const object of reachable(doc)) {
      const dict = dictOf(object); if (!(dict instanceof P.PDFDict)) continue;
      if (dict.has(PN('AA'))) issues.push('AA');
      for (const key of ['A', 'OpenAction']) { const action = dict.lookup(PN(key)); const kind = action instanceof P.PDFDict ? nameOfObject(action.get(PN('S'))) : null; if (kind && (RISKY_ACTIONS.has(kind) || kind === 'Named' && !NAMED_OK.has(nameOfObject(action.get(PN('N')))))) issues.push('action ' + kind); }
      const type = nameOfObject(dict.get(PN('Type'))), subtype = nameOfObject(dict.get(PN('Subtype')));
      if (type === 'Font' && !fontEmbedded(doc, dict) && subtype !== 'CIDFontType0' && subtype !== 'CIDFontType2') issues.push('font ' + nameOfObject(dict.get(PN('BaseFont'))));
      if (subtype === 'Image' && dict.lookup(PN('Interpolate')) === P.PDFBool.True) issues.push('Interpolate');
      if (type === 'Annot' || dict.has(PN('Rect')) && subtype && PDFA_ANNOTS.has(subtype)) {
        if (!PDFA_ANNOTS.has(subtype)) issues.push('annotation ' + subtype);
        const flags = dict.lookup(PN('F'))?.asNumber?.() || 0;
        if (subtype !== 'Popup' && (!(flags & 4) || flags & 35)) issues.push('annotation flags');
      }
      const filter = dict.lookup(PN('Filter'));
      if (nameOfObject(filter) === 'LZWDecode' || filter instanceof P.PDFArray && filter.asArray().some(f => nameOfObject(f) === 'LZWDecode')) issues.push('LZW');
    }
    return Array.from(new Set(issues));
  }
  async function pdfa(context) {
    const { options, files, t } = context, P = global.PDFLib, doc = await loadPDF(files[0].bytes, t);
    const fixes = [], problems = [], cache = {};
    await pdfaFix(doc, t, fixes, problems, cache);
    if (problems.length) {
      const error = new Error(t('pdfaBlocked', { items: Array.from(new Set(problems.map(p => p.message))).join('; ') }));
      error.code = 'PDFA_UNSUPPORTED'; error.params = { problems }; throw error;
    }
    const info = Object.fromEntries(Object.entries(readInfo(doc)).filter(([key]) => INFO_KEYS.includes(key)));
    if (info.CreationDate && !isoFromPdfDate(info.CreationDate)) delete info.CreationDate;
    info.ModDate = pdfDate(new Date()); if (!info.CreationDate) info.CreationDate = info.ModDate;
    if (!info.Producer) info.Producer = 'Pdf4Agent';
    writeInfo(doc, info); writeXmp(doc, info, { part: 2, conformance: 'B' });
    for (const page of doc.getPages()) page.node.delete(PN('Metadata'));
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('');
    doc.context.trailerInfo.ID = doc.context.obj([P.PDFHexString.of(id), P.PDFHexString.of(id)]);
    collectGarbage(doc);
    const data = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
    const issues = await pdfaAudit(data);
    ensure(!issues.length, t('pdfaSelfCheck', { items: issues.join(', ') }));
    return [{ ...result(options, files[0].name, 'pdfa', data), warnings: [t('pdfaSelfOnly')], report: { conformance: 'PDF/A-2b', fixes: Array.from(new Set(fixes)), selfCheck: 'passed', formalValidation: 'not run (veraPDF)' } }];
  }

  // ---- Compression that keeps the text (tool "compress") ----
  // Only pictures change: each is redrawn alone at the resolution its largest
  // placement needs and stored as JPEG when that is clearly smaller. Text, vector
  // art, links and forms stay as they are. Anything uncertain is left untouched.
  function placedPictures(doc, t, signal) {
    const P = global.PDFLib, name = P.PDFName.of, context = doc.context, sizes = new Map(), blocked = new Set();
    const pictures = resources => {
      const xobjects = resources?.lookup(name('XObject'));
      return xobjects instanceof P.PDFDict ? xobjects : null;
    };
    const block = (resources, depth = 0) => {
      for (const [, ref] of pictures(resources)?.entries() || []) {
        const object = context.lookup(ref);
        if (!(object instanceof P.PDFRawStream) || blocked.has(ref)) continue;
        blocked.add(ref);
        const own = object.dict.lookup(name('Resources')); if (own instanceof P.PDFDict && depth < 8) block(own, depth + 1);
      }
    };
    const walk = (code, resources, start, unit, depth) => {
      let ctm = start; const stack = [], xobjects = pictures(resources);
      for (const { op, args } of tokenize(code)) {
        if (op === 'q') stack.push(ctm);
        else if (op === 'Q') { if (stack.length) ctm = stack.pop(); }
        else if (op === 'cm') { if (args.length !== 6 || args.some(arg => arg.type !== 'num')) unsupported('cm operands'); ctm = mul(args.map(arg => arg.v), ctm); }
        else if (op === 'Do') {
          const ref = xobjects?.get(name(nameOf(args[0]) || '')), object = ref && context.lookup(ref);
          if (!(object instanceof P.PDFRawStream) || !(ref instanceof P.PDFRef)) continue;
          const subtype = object.dict.lookup(name('Subtype'))?.toString();
          if (subtype === '/Image') {
            const width = Math.hypot(ctm[0], ctm[1]) * unit, height = Math.hypot(ctm[2], ctm[3]) * unit, last = sizes.get(ref);
            sizes.set(ref, { width: Math.max(width, last?.width || 0), height: Math.max(height, last?.height || 0) });
          } else if (subtype === '/Form') {
            if (depth > 7) unsupported('nested form objects');
            const matrix = object.dict.lookup(name('Matrix'))?.asArray?.().map(value => context.lookup(value).asNumber());
            walk(P.decodePDFRawStream(object).decode(), object.dict.lookup(name('Resources')) || resources, mul(matrix || IDENTITY, ctm), unit, depth + 1);
          }
        }
      }
    };
    for (const page of doc.getPages()) {
      cancelled(signal, t);
      try { walk(contentBytes(page), page.node.Resources(), IDENTITY, page.node.lookup(name('UserUnit'))?.asNumber?.() || 1, 0); }
      catch (_) { block(page.node.Resources()); }
    }
    for (const ref of blocked) sizes.delete(ref);
    return sizes;
  }
  /** One image object drawn alone, without its transparency. */
  async function drawnPicture(stream, width, height, signal, t) {
    const P = global.PDFLib, name = P.PDFName.of, single = await P.PDFDocument.create(), page = single.addPage([width, height]);
    const dict = stream.dict.clone(stream.dict.context);
    for (const key of ['SMask', 'Mask', 'Metadata', 'OC', 'Alternates', 'StructParent', 'StructParents', 'OPI']) dict.delete(name(key));
    const copy = P.PDFObjectCopier.for(stream.dict.context, single.context).copy(P.PDFRawStream.of(dict, stream.contents));
    page.node.setXObject(name('Picture'), single.context.register(copy));
    page.node.set(name('Contents'), single.context.register(single.context.flateStream(`${width} 0 0 ${height} 0 0 cm /Picture Do`)));
    const source = await renderDocument(await single.save(), signal, t);
    try { return (await renderPage(source, 0, 1, signal, t)).canvas; } finally { await source.destroy(); }
  }
  async function shrinkPicture(doc, ref, placed, dpi, quality, signal, t) {
    const P = global.PDFLib, name = P.PDFName.of, stream = doc.context.lookup(ref), { dict } = stream;
    const number = (source, key) => source.lookup(name(key))?.asNumber?.();
    const width = number(dict, 'Width'), height = number(dict, 'Height'), mask = dict.lookup(name('SMask'));
    // Stencils, two-level scans and colour-key masks need exact pixels.
    if (!width || !height || number(dict, 'BitsPerComponent') === 1 || dict.lookup(name('ImageMask')) === P.PDFBool.True ||
      dict.lookup(name('Mask')) instanceof P.PDFArray || number(dict, 'SMaskInData') || mask && (!(mask instanceof P.PDFRawStream) || mask.dict.has(name('Matte')))) return 0;
    const fit = (w, h) => {
      let share = Math.min(1, Math.max(placed.width / 72 * dpi / w, placed.height / 72 * dpi / h)); if (share > .9) share = 1;
      share = Math.min(share, Math.sqrt(MAX_PAGE_PIXELS / 1.01 / (w * h)), 16000 / w, 16000 / h);
      return [Math.max(1, Math.round(w * share)), Math.max(1, Math.round(h * share))];
    };
    const [newWidth, newHeight] = fit(width, height), canvas = await drawnPicture(stream, newWidth, newHeight, signal, t);
    let data; try { data = await canvasBytes(canvas, 'image/jpeg', quality, t); } finally { canvas.width = canvas.height = 0; }
    let saved = 0, maskRef = dict.get(name('SMask'));
    if (mask && number(mask.dict, 'BitsPerComponent') === 8 && !mask.dict.has(name('Decode'))) {
      const [w, h] = fit(number(mask.dict, 'Width'), number(mask.dict, 'Height')), drawn = await drawnPicture(mask, w, h, signal, t);
      const pixels = drawn.getContext('2d').getImageData(0, 0, w, h).data; drawn.width = drawn.height = 0;
      const alpha = new Uint8Array(w * h); for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4];
      const smaller = doc.context.flateStream(alpha, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
      if (smaller.contents.length < mask.contents.length * .9) { saved += mask.contents.length - smaller.contents.length; maskRef = smaller; }
    }
    if (data.length + stream.contents.length * .1 > stream.contents.length) return 0;
    const next = doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', Width: newWidth, Height: newHeight, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' });
    for (const key of ['Mask', 'OC', 'Intent', 'Interpolate', 'StructParent']) if (dict.has(name(key))) next.dict.set(name(key), dict.get(name(key)));
    if (maskRef) next.dict.set(name('SMask'), maskRef instanceof P.PDFRawStream ? doc.context.register(maskRef) : maskRef);
    doc.context.assign(ref, next);
    return saved + stream.contents.length - data.length;
  }
  async function compress(context) {
    const mode = context.options.compressMode || 'text'; ensure(['text', 'raster'].includes(mode), context.t('compressMode'));
    if (mode === 'raster') return rasterize(context);
    const { options, files, t, signal } = context, P = global.PDFLib;
    const scale = finite(options.scale, 1.5, .25, 4, 'scale', t), quality = finite(options.quality, .75, .1, 1, 'quality', t);
    const input = bytes(files[0].bytes, t), doc = await loadPDF(input, t), pictures = Array.from(placedPictures(doc, t, signal));
    let changed = 0, done = 0;
    for (const [ref, placed] of pictures) {
      cancelled(signal, t);
      try { if (await shrinkPicture(doc, ref, placed, scale * 72, quality, signal, t)) changed++; }
      catch (error) { cancelled(signal, t); /* An image that cannot be redrawn stays as it is. */ }
      if (context.onProgress) context.onProgress({ current: ++done, total: pictures.length, message: t('compressImage', { current: done, total: pictures.length }) });
      await yieldPage(signal, t);
    }
    for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
      if (object instanceof P.PDFRawStream && !object.dict.has(P.PDFName.of('Filter')) && object.contents.length > 128 && object.dict.lookup(P.PDFName.of('Type'))?.toString() !== '/Metadata') {
        const packed = doc.context.flateStream(object.contents); for (const [key, value] of object.dict.entries()) if (key.toString() !== '/Length') packed.dict.set(key, value);
        doc.context.assign(ref, packed);
      }
    }
    collectGarbage(doc);
    const saved = await doc.save({ updateFieldAppearances: false }); cancelled(signal, t);
    const keptOriginal = saved.length >= input.length, data = keptOriginal ? input.slice() : saved, size = value => (value / 1024).toFixed(1);
    const warnings = [keptOriginal ? t('compressKept') : t('compressDone', { before: size(input.length), after: size(data.length), count: changed, total: pictures.length })];
    return [{ ...result(options, files[0].name, 'compressed', data), warnings, report: { originalBytes: input.length, outputBytes: data.length, images: pictures.length, recompressedImages: keptOriginal ? 0 : changed, keptOriginal } }];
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
    else if (tool === 'redact') outputs = await redact(context);
    else if (tool === 'redact-raster') outputs = await rasterize(context, true);
    else if (tool === 'compare') outputs = await compare(context);
    else if (tool === 'extract-text') outputs = await extractText(context);
    else if (tool === 'pdf-markdown') outputs = await extractText(context, true);
    else if (tool === 'forms') outputs = await forms(context);
    else if (tool === 'metadata') outputs = await metadata(context);
    else if (tool === 'sanitize') outputs = await sanitize(context);
    else if (tool === 'bookmarks') outputs = await bookmarks(context);
    else if (tool === 'attachments') outputs = await attachments(context);
    else if (tool === 'layout') outputs = await layout(context);
    else if (tool === 'resize') outputs = await resize(context);
    else if (tool === 'blank-pages') outputs = await blankPages(context);
    else if (tool === 'pdfa') outputs = await pdfa(context);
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
