/* Searchable PDF OCR. Engine, WASM and selected fast model load locally on demand. */
(function (global) {
  'use strict';
  const scriptURL = document.currentScript && document.currentScript.src;
  const asset = path => new URL('../' + path, scriptURL || document.baseURI).href;
  const languages = new Set(['eng', 'chi_tra', 'jpn']);
  const pageLayouts = new Set(['auto','block','line']);
  const MAX_PAGE_PIXELS = 16000000, MAX_DOCUMENT_PIXELS = 120000000;
  const messages = {
    'zh-TW': { cancelled: '已取消文字辨識。', file: '請選取一份 PDF。', language: '請選擇英文、繁體中文或日文辨識模型。', scale: '辨識解析度必須介於 0.5 至 3。', library: '無法載入離線文字辨識元件。', pdf: '無法讀取 PDF；若有密碼，請先解除加密。', size: '文件或頁面過大，請降低解析度或先分割 PDF。', preparing: '正在載入本機文字辨識模型…', page: '正在辨識第 {current} / {total} 頁…', done: '文字辨識完成。', failed: '文字辨識失敗，請確認文件清晰且可讀取。' },
    en: { cancelled: 'OCR cancelled.', file: 'Select one PDF.', language: 'Choose the English, Traditional Chinese or Japanese model.', scale: 'OCR resolution must be between 0.5 and 3.', library: 'The offline OCR engine could not be loaded.', pdf: 'Cannot read the PDF. Unlock password-protected files first.', size: 'The page or document is too large. Lower the resolution or split the PDF.', preparing: 'Loading the local OCR model…', page: 'Recognizing page {current} / {total}…', done: 'OCR complete.', failed: 'OCR failed. Check that the document is clear and readable.' },
    ja: { cancelled: '文字認識をキャンセルしました。', file: 'PDF を1件選択してください。', language: '英語、繁体字中国語、日本語のモデルを選択してください。', scale: '認識解像度は 0.5 ～ 3 の範囲で指定してください。', library: 'オフライン文字認識エンジンを読み込めません。', pdf: 'PDF を読み込めません。パスワード付きの場合は先に暗号化を解除してください。', size: 'ページまたは文書が大きすぎます。解像度を下げるか PDF を分割してください。', preparing: 'ローカルの文字認識モデルを読み込み中…', page: '{current} / {total} ページを認識中…', done: '文字認識が完了しました。', failed: '文字認識に失敗しました。読み取り可能な鮮明な文書を使用してください。' }
  };
  messages['zh-TW'].layout = '請選擇自動版面、單一區塊或單行文字。';
  messages.en.layout = 'Choose automatic page layout, one text block or a single line.';
  messages.ja.layout = '自動レイアウト、単一ブロック、1行のいずれかを選択してください。';
  const handwritingMessages = {
    'zh-TW': { packMissing:'請選取手寫模型包 ZIP。', packIncorrect:'手寫模型包不符，請重新選取本版本提供的 ZIP。', mode:'請選擇有效的原稿類型。', handFailure:'手寫辨識無法執行。請使用支援 WebAssembly SIMD 與 OffscreenCanvas 的新版瀏覽器。' },
    en: { packMissing:'Select the handwriting model pack ZIP.', packIncorrect:'The handwriting model pack does not match. Select the ZIP supplied for this version.', mode:'Choose a valid document type.', handFailure:'Handwriting recognition could not run. Use a browser with WebAssembly SIMD and OffscreenCanvas.' },
    ja: { packMissing:'手書きモデルパックの ZIP を選択してください。', packIncorrect:'手書きモデルパックが一致しません。このバージョン用の ZIP を選んでください。', mode:'原稿の種類を選択してください。', handFailure:'手書き文字を認識できません。WebAssembly SIMD と OffscreenCanvas に対応したブラウザーを使用してください。' }
  };
  for (const [locale, copy] of Object.entries(handwritingMessages)) Object.assign(messages[locale], copy);
  const loadingMessages = {
    'zh-TW': {
      librariesPrint:'正在載入 PDF.js 與 Tesseract.js…', librariesHand:'正在載入 PDF.js…',
      document:'正在讀取 PDF 頁面…', handwritingScripts:'正在載入手寫辨識元件…',
      packRead:'正在讀取手寫模型包…', packVerify:'正在驗證手寫模型包的 SHA-256…',
      packUnpack:'正在解壓 {name}…', handRuntime:'正在啟動 ONNX Runtime 與讀取字典…',
      detector:'正在初始化 PP-OCRv6 文字行偵測模型…', recognizer:'正在初始化 PP-OCRv6 手寫文字辨識模型…',
      correctionLoad:'正在載入繁中校正字典…', correction:'正在驗證並建立繁中校正模型…',
      core:'正在載入 Tesseract WebAssembly 核心…', printRuntime:'正在啟動 Tesseract…',
      languageModel:'正在載入語言模型 {name}…', engineInit:'正在初始化 Tesseract 辨識器…',
      font:'正在載入文字層字型…', export:'正在寫入可搜尋的 PDF…'
    },
    en: {
      librariesPrint:'Loading PDF.js and Tesseract.js…', librariesHand:'Loading PDF.js…',
      document:'Reading PDF pages…', handwritingScripts:'Loading handwriting components…',
      packRead:'Reading the handwriting pack…', packVerify:'Verifying the handwriting pack SHA-256…',
      packUnpack:'Unpacking {name}…', handRuntime:'Starting ONNX Runtime and reading the dictionary…',
      detector:'Initializing the PP-OCRv6 text-line detector…', recognizer:'Initializing the PP-OCRv6 handwriting recognizer…',
      correctionLoad:'Loading the Traditional Chinese correction dictionary…', correction:'Verifying and preparing Traditional Chinese correction…',
      core:'Loading the Tesseract WebAssembly core…', printRuntime:'Starting Tesseract…',
      languageModel:'Loading language model {name}…', engineInit:'Initializing the Tesseract recognizer…',
      font:'Loading the text-layer font…', export:'Writing the searchable PDF…'
    },
    ja: {
      librariesPrint:'PDF.js と Tesseract.js を読み込み中…', librariesHand:'PDF.js を読み込み中…',
      document:'PDF のページを読み込み中…', handwritingScripts:'手書き認識コンポーネントを読み込み中…',
      packRead:'手書きモデルパックを読み込み中…', packVerify:'手書きモデルパックの SHA-256 を検証中…',
      packUnpack:'{name} を展開中…', handRuntime:'ONNX Runtime を起動し、辞書を読み込み中…',
      detector:'PP-OCRv6 の文字行検出モデルを初期化中…', recognizer:'PP-OCRv6 の手書き文字認識モデルを初期化中…',
      correctionLoad:'繁体字中国語の補正辞書を読み込み中…', correction:'繁体字中国語の補正モデルを検証、準備中…',
      core:'Tesseract の WebAssembly コアを読み込み中…', printRuntime:'Tesseract を起動中…',
      languageModel:'言語モデル {name} を読み込み中…', engineInit:'Tesseract 認識器を初期化中…',
      font:'テキストレイヤーのフォントを読み込み中…', export:'検索可能な PDF を書き出し中…'
    }
  };
  for (const [locale, copy] of Object.entries(loadingMessages)) Object.assign(messages[locale], copy);
  messages['zh-TW'].correctionUnavailable = '無法載入或驗證繁中校正資料。請重新載入完整的工具箱，或關閉智慧文字校正後重試。';
  messages.en.correctionUnavailable = 'Unable to load or verify the Traditional Chinese correction data. Reload the full toolkit or turn off smart correction and retry.';
  messages.ja.correctionUnavailable = '繁体字中国語の補正データを読み込めないか、検証できません。ツール一式を再読み込みするか、文字補正をオフにして再試行してください。';
  const glmMessages = {
    'zh-TW': {glmMissing:'請選取 GLM-OCR 獨立離線包 ZIP。', glmIncorrect:'GLM-OCR 離線包版本不符或下載不完整，請重新選取本版本的 ZIP。', glmUnsupported:'無法初始化 GLM-OCR，請改用 PP-OCRv6。', glmMemory:'GLM-OCR 可用記憶體不足，請關閉其他程式或降低辨識解析度。', glmLimit:'此頁超出 GLM-OCR 的處理上限，請分割頁面後重試。', glmFailure:'GLM-OCR 無法完成辨識，請檢查顯示卡與可用記憶體。'},
    en: {glmMissing:'Select the separate GLM-OCR offline ZIP.', glmIncorrect:'The GLM-OCR ZIP is incomplete or belongs to a different version. Select the matching download.', glmUnsupported:'GLM-OCR could not start. Try PP-OCRv6.', glmMemory:'GLM-OCR ran out of memory. Close other programs or lower the recognition resolution.', glmLimit:'This page exceeds the GLM-OCR processing limit. Split the page and try again.', glmFailure:'GLM-OCR could not finish. Check the GPU and available memory.'},
    ja: {glmMissing:'GLM-OCR の独立オフライン ZIP を選択してください。', glmIncorrect:'GLM-OCR パックが不完全か、バージョンが異なります。対応する ZIP を選択してください。', glmUnsupported:'GLM-OCR を開始できません。PP-OCRv6 をお試しください。', glmMemory:'GLM-OCR のメモリが不足しています。他のアプリを閉じるか、認識解像度を下げてください。', glmLimit:'ページの処理上限を超えました。ページを分割して再試行してください。', glmFailure:'GLM-OCR を完了できません。GPU と空きメモリを確認してください。'}
  };
  const glmStages = {
    'zh-TW': {glmRead:'正在讀取 GLM-OCR 離線包…', glmVerify:'正在讀取並核對 GLM-OCR 離線包的 SHA-256…', glmRuntime:'正在啟動 GLM-OCR 推論引擎…', glmModel:'正在初始化 GLM-OCR 模型…', glmRecognize:'GLM-OCR 正在辨識第 {current} / {total} 頁…'},
    en: {glmRead:'Reading the GLM-OCR offline pack…', glmVerify:'Reading and checking the GLM-OCR pack SHA-256…', glmRuntime:'Starting the GLM-OCR runtime…', glmModel:'Initializing GLM-OCR models…', glmRecognize:'GLM-OCR is reading page {current} / {total}…'},
    ja: {glmRead:'GLM-OCR パックを読み込み中…', glmVerify:'GLM-OCR パックを読み込み、SHA-256 を検証中…', glmRuntime:'GLM-OCR エンジンを起動中…', glmModel:'GLM-OCR モデルを初期化中…', glmRecognize:'GLM-OCR が {current} / {total} ページを認識中…'}
  };
  for (const locale of Object.keys(glmStages)) {
    Object.assign(loadingMessages[locale], glmStages[locale]);
    Object.assign(messages[locale], glmMessages[locale], glmStages[locale]);
  }
  const scripts = new Map();
  function loadScript(path,signal) {
    if(global.Pdf4AgentResources)return global.Pdf4AgentResources.script(path,signal);
    if (!scripts.has(path)) scripts.set(path, new Promise((resolve, reject) => {
      const element = global.document.createElement('script');
      element.src = asset(path);
      element.onload = resolve;
      element.onerror = () => { scripts.delete(path); element.remove(); reject(new Error('Script unavailable')); };
      global.document.head.append(element);
    }));
    return scripts.get(path);
  }
  async function pdfLibrary(signal) {
    if (global.Pdf4AgentFileEngines) return global.Pdf4AgentFileEngines.pdfjs();
    if(global.Pdf4AgentResources)return global.Pdf4AgentResources.pdfjs(signal);
    const pdfjs = await import(asset('vendor/pdfjs/pdf.mjs'));
    pdfjs.GlobalWorkerOptions.workerSrc = asset('vendor/pdfjs/pdf.worker.mjs');
    return pdfjs;
  }
  function translator(locale) {
    const code = String(locale || 'zh-TW');
    const dictionary = messages[code] || messages[code.startsWith('ja') ? 'ja' : code.startsWith('en') ? 'en' : 'zh-TW'];
    return (key, values = {}) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
  }
  function resourceMessage(locale, resource) {
    if (!resource || !Object.hasOwn(loadingMessages.en, resource.messageKey)) return '';
    const label=translator(locale)(resource.messageKey, resource.messageArgs);
    return resource.processor ? resource.processor+' · '+label : label;
  }
  function abortError(t) { return new DOMException(t('cancelled'), 'AbortError'); }
  function check(signal, t) { if (signal && signal.aborted) throw abortError(t); }
  async function abortable(promise, signal, t) {
    if (!signal) return promise;
    check(signal, t);
    let listener;
    try { return await Promise.race([promise, new Promise((_, reject) => { listener = () => reject(abortError(t)); signal.addEventListener('abort', listener, { once: true }); })]); }
    finally { if (listener) signal.removeEventListener('abort', listener); }
  }
  function inputBytes(value) {
    if (value instanceof Uint8Array) return value.slice();
    if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
    return null;
  }
  async function engine(t, signal, backend='auto', onBackend) {
    check(signal, t);
    if (!global.Model4AgentOCR) await abortable(loadScript('js/ocr-runtime.js',signal), signal, t);
    check(signal, t);
    const file = global.Pdf4AgentFileEngines;
    return global.Model4AgentOCR.create({
      backend, onBackend, asset, loadScript, t, zip:global.JSZip,
      assets:file ? global.Pdf4AgentAssets : global.Pdf4AgentResources?.ocr, ocrWorker:file?.ocrWorker
    });
  }

  // Layout translation needs boxes and confidence, without a PDF export.
  async function recognizeLines(image, options) {
    const t = translator(global.document.documentElement.lang);
    const runtime = await engine(t, options.signal);
    return runtime.recognizeLines(image, options);
  }

  function outputName(options, file) {
    return (String(options.outputName || String(file.name || 'document').replace(/\.pdf$/i, '') + '_OCR').replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document_OCR') + '.pdf';
  }
  // Map the oriented, bottom-left OCR overlay back into the copied page's
  // original PDF coordinate system, including rotation, crop origin and UserUnit.
  function overlayMatrix(view) {
    const [a, b, c, d, e, f] = view.transform, det = b * c - a * d, y = view.height - f;
    return [-d / det, b / det, -c / det, a / det, (c * y + d * e) / det, (-b * e - a * y) / det];
  }

  // Tesseract returns a page picture with invisible words over it. Move the
  // words alone onto the source page, which keeps its own picture.
  function moveWords(page, ocrPage, view, state) {
    const P = global.PDFLib, context = page.doc.context, stream = ocrPage.node.Contents();
    const code = Array.from(P.decodePDFRawStream(stream).decode(), byte => String.fromCharCode(byte)).join('');
    const from = code.indexOf('BT'); if (from < 0) return;
    // Every page carries the same glyphless font, so one copy is enough.
    const fonts = ocrPage.node.Resources().lookup(P.PDFName.of('Font'), P.PDFDict).entries(), [key, font] = fonts[0];
    if (fonts.length !== 1 || !/^BT\s+3 Tr\b/.test(code.slice(from))) throw new Error('Unexpected OCR page');
    state.font ||= P.PDFObjectCopier.for(ocrPage.doc.context, context).copy(font);
    const own = page.node.newFontDictionary('OCR', state.font);
    const words = code.slice(from).replaceAll(key.asString() + ' ', own.asString() + ' ');
    const [a, b, c, d, e, f] = overlayMatrix(view), sx = view.width / ocrPage.getWidth(), sy = view.height / ocrPage.getHeight();
    const matrix = [a * sx, b * sx, c * sy, d * sy, e, f].map(value => Number(value.toFixed(6)));
    page.node.normalize();
    const [push, pop] = [P.pushGraphicsState(), P.popGraphicsState()].map(operator => context.register(context.contentStream([operator])));
    page.node.wrapContentStreams(push, pop);
    page.node.addContentStream(context.register(context.flateStream('q ' + matrix.join(' ') + ' cm\n' + words + 'Q\n')));
  }

  async function process({ tool = 'ocr', files = [], options = {}, signal, onProgress } = {}) {
    const t = translator(options.locale), language = options.language || 'eng', layout = options.layout || 'auto';
    if (tool !== 'ocr' || files.length !== 1) throw new Error(t('file'));
    const mode = options.ocrMode || 'print', glm = mode === 'glm', handwriting = glm || mode === 'handwriting';
    const pack = glm ? options.glmPack : options.handwritingPack;
    if (!['handwriting','print','glm'].includes(mode)) throw new Error(t('mode'));
    if (handwriting && !pack) throw new Error(t(glm ? 'glmMissing' : 'packMissing'));
    if (!handwriting && !languages.has(language)) throw new Error(t('language'));
    if (!handwriting && !pageLayouts.has(layout)) throw new Error(t('layout'));
    const useDefaultScale = options.scale == null || options.scale === '';
    if (useDefaultScale && !global.Pdf4AgentOcrScales) await loadScript('js/ocr-settings.js',signal);
    const scale = useDefaultScale ? global.Pdf4AgentOcrScales[mode] : Number(options.scale);
    if (!Number.isFinite(scale) || scale < 0.5 || scale > 3) throw new Error(t('scale'));
    const data = inputBytes(files[0].bytes);
    if (!data || !data.length) throw new Error(t('pdf'));
    check(signal, t);
    if (!global.PDFLib) throw new Error(t('library'));
    const offlineReady = handwriting ? undefined : global.primeEarlyPdfAssets?.(language);
    let session, loading, document, canvas, renderTask, disposed = false, pageIndex = 0, pageCount = 1;
    let processor='';
    const onBackend = info => {
      processor = info.backend === 'webgpu' ? 'WebGPU' : 'CPU';
      global.dispatchEvent(new CustomEvent('model4agent-ocr-backend', {detail:{...info}}));
    };
    const progress = (fraction, message, resource) => {
      if(processor) message=processor+' · '+message;
      if (!disposed && !signal?.aborted && onProgress) {
        onProgress({ current: Math.min(1, Math.max(0, fraction)), total: 1, message, ...(resource && {resource}) });
      }
    };
    const resourceProgress = (fraction, phase, messageKey, messageArgs, measurement) => {
      progress(fraction, t(messageKey, messageArgs), {
        phase, messageKey, processor, ...(messageArgs && {messageArgs}), ...measurement
      });
    };
    const stop = () => { if (renderTask) renderTask.cancel(); if (loading && !document) loading.destroy().catch(() => {}); };
    if (signal) signal.addEventListener('abort', stop, { once: true });
    try {
      resourceProgress(0, 'libraries', handwriting ? 'librariesHand' : 'librariesPrint');
      const [pdfjs, runtime] = await abortable(Promise.all([pdfLibrary(signal), engine(t, signal, options.ocrDevice, onBackend)]), signal, t);
      check(signal, t);
      resourceProgress(0.01, 'document', 'document');
      loading = pdfjs.getDocument({ data, isEvalSupported: false, cMapUrl: asset('vendor/pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: asset('vendor/pdfjs/standard_fonts/'), wasmUrl: asset('vendor/pdfjs/wasm/'), ...global.Pdf4AgentFileEngines?.pdfOptions });
      try { document = await abortable(loading.promise, signal, t); } catch (error) { if (error.name === 'AbortError') throw error; throw new Error(t('pdf')); }
      pageCount = document.numPages;
      if (!pageCount) throw new Error(t('pdf'));
      // Keep source sizing in PDF points. One page canvas and one OCR worker are
      // retained at a time, rather than a bitmap for every page of the document.
      const dimensions = []; let pixels = 0;
      for (let number = 1; number <= pageCount; number++) {
        check(signal, t); const page = await document.getPage(number), view = page.getViewport({ scale: 1 });
        const area = Math.ceil(view.width * scale) * Math.ceil(view.height * scale); pixels += area;
        if (!Number.isFinite(area) || area > MAX_PAGE_PIXELS || pixels > MAX_DOCUMENT_PIXELS) throw new Error(t('size'));
        dimensions.push({ width: view.width, height: view.height }); page.cleanup();
      }
      if (handwriting) {
        resourceProgress(0.02, 'handwritingScripts', 'handwritingScripts');
        await abortable(loadScript('js/pdf-handwriting.js',signal), signal, t);
        const smartCorrection = !glm && options.smartCorrection !== false && options.smartCorrection !== 'false';
        const output = await global.Pdf4AgentHandwriting.process({
          source:document, sourceBytes:files[0].bytes, dimensions, scale, pack, mode, runtime, signal, t, progress, resourceProgress,
          smartCorrection, interactive:smartCorrection && options.reviewCorrections === true,
          personalTerms:options.personalTerms, allowLearning:options.allowLearning === true
        });
        check(signal, t); progress(1, t('done'));
        return [{ name:outputName(options, files[0]), mime:'application/pdf', ocrProcessor:processor, ...output }];
      }
      session = await runtime.print({language, layout, signal, resourceProgress, onPage:value => {
        progress(0.12 + 0.85 * (pageIndex + value) / pageCount, t('page', {current:pageIndex + 1, total:pageCount}));
      }});
      const merged = await global.PDFLib.PDFDocument.create();
      const ocrTextPages = [], shared = {};
      // Files that pdf-lib cannot reopen, such as those with owner restrictions, keep the picture route.
      const original = await global.PDFLib.PDFDocument.load(files[0].bytes).catch(() => null);
      const reusable = original?.getPageCount() === pageCount;
      for (pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        check(signal, t); progress(0.12 + 0.85 * pageIndex / pageCount, t('page', { current: pageIndex + 1, total: pageCount }));
        const page = await document.getPage(pageIndex + 1), viewport = page.getViewport({ scale });
        canvas = global.document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        renderTask = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: 'rgb(255,255,255)' });
        await abortable(renderTask.promise, signal, t); renderTask = null;
        const recognized = await session.recognize(canvas, {pdfTitle:outputName(options, files[0])});
        check(signal, t);
        if (!recognized.pdf?.length) throw new Error(t('failed'));
        ocrTextPages.push(recognized.text ?? '');
        const ocrPDF = await global.PDFLib.PDFDocument.load(recognized.pdf);
        const [content, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
        if (reusable && !content.items.some(item => item.str?.trim()) && !annotations.length) {
          // Preserve the original scan, including its native resolution and compression.
          const [copy] = await merged.copyPages(original, [pageIndex]);
          merged.addPage(copy); moveWords(copy, ocrPDF.getPage(0), page.getViewport({ scale: 1 }), shared);
        } else {
          // Flatten prior text layers and annotations so text extraction matches the preview.
          const [ocrPage] = await merged.copyPages(ocrPDF, [0]);
          const size = dimensions[pageIndex]; ocrPage.scale(size.width / ocrPage.getWidth(), size.height / ocrPage.getHeight()); merged.addPage(ocrPage);
        }
        canvas.width = canvas.height = 1; canvas = null; page.cleanup();
      }
      check(signal, t); merged.setCreator('Offline PDF Toolbox / Tesseract.js'); merged.setProducer('pdf-lib / Tesseract');
      resourceProgress(0.98, 'export', 'export');
      const output = await merged.save(); await offlineReady; check(signal, t); progress(1, t('done'));
      return [{ name: outputName(options, files[0]), mime: 'application/pdf', bytes: output, ocrProcessor:processor, ocrTextPages }];
    } catch (error) {
      if (signal && signal.aborted || error.name === 'AbortError') throw abortError(t);
      if (Object.values(messages).some(dictionary => Object.values(dictionary).includes(error.message))) throw error;
      if (glm && error instanceof RangeError) throw new Error(t('glmMemory'));
      throw new Error(t(glm ? 'glmFailure' : 'failed'));
    } finally {
      disposed = true; if (signal) signal.removeEventListener('abort', stop);
      if (canvas) canvas.width = canvas.height = 1;
      session?.close();
      if (document) await document.destroy().catch(() => {}); else if (loading) await loading.destroy().catch(() => {});
    }
  }
  global.PDFOCR = Object.freeze({ process, recognizeLines, resourceMessage, languages: Object.freeze(Array.from(languages)) });
})(typeof window !== 'undefined' ? window : globalThis);
