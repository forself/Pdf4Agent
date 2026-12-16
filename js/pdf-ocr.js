/* Searchable PDF OCR. Engine, WASM and selected fast model load locally on demand. */
(function (global) {
  'use strict';
  const scriptURL = document.currentScript && document.currentScript.src;
  const asset = path => new URL('../' + path, scriptURL || document.baseURI).href;
  const languages = new Set(['eng', 'chi_tra', 'jpn']);
  const pageLayouts = Object.freeze({ auto: '3', block: '6', line: '7' });
  const MAX_PAGE_PIXELS = 16000000, MAX_DOCUMENT_PIXELS = 120000000;
  let librariesPromise;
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
    'zh-TW': {glmMissing:'請選取 GLM-OCR 獨立離線包 ZIP。', glmIncorrect:'GLM-OCR 離線包版本不符或下載不完整，請重新選取本版本的 ZIP。', glmUnsupported:'GLM-OCR 需要支援 WebGPU 的瀏覽器與顯示卡。請啟用硬體加速或選擇 PP-OCRv6。', glmMemory:'GLM-OCR 可用記憶體不足，請關閉其他程式或降低辨識解析度。', glmLimit:'此頁超出 GLM-OCR 的處理上限，請分割頁面後重試。', glmFailure:'GLM-OCR 無法完成辨識，請檢查顯示卡與可用記憶體。'},
    en: {glmMissing:'Select the separate GLM-OCR offline ZIP.', glmIncorrect:'The GLM-OCR ZIP is incomplete or belongs to a different version. Select the matching download.', glmUnsupported:'GLM-OCR needs a WebGPU browser and compatible GPU. Enable hardware acceleration or choose PP-OCRv6.', glmMemory:'GLM-OCR ran out of memory. Close other programs or lower the recognition resolution.', glmLimit:'This page exceeds the GLM-OCR processing limit. Split the page and try again.', glmFailure:'GLM-OCR could not finish. Check the GPU and available memory.'},
    ja: {glmMissing:'GLM-OCR の独立オフライン ZIP を選択してください。', glmIncorrect:'GLM-OCR パックが不完全か、バージョンが異なります。対応する ZIP を選択してください。', glmUnsupported:'WebGPU 対応ブラウザーと GPU が必要です。ハードウェアアクセラレーションを有効にするか、PP-OCRv6 を選択してください。', glmMemory:'GLM-OCR のメモリが不足しています。他のアプリを閉じるか、認識解像度を下げてください。', glmLimit:'ページの処理上限を超えました。ページを分割して再試行してください。', glmFailure:'GLM-OCR を完了できません。GPU と空きメモリを確認してください。'}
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
  function loadScript(path) {
    if (!scripts.has(path)) scripts.set(path, new Promise((resolve, reject) => {
      const element = global.document.createElement('script');
      element.src = asset(path);
      element.onload = resolve;
      element.onerror = () => { scripts.delete(path); element.remove(); reject(new Error('Script unavailable')); };
      global.document.head.append(element);
    }));
    return scripts.get(path);
  }
  async function pdfLibrary() {
    if (global.Pdf4AgentFileEngines) return global.Pdf4AgentFileEngines.pdfjs();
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
    return translator(locale)(resource.messageKey, resource.messageArgs);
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
  async function libraries() {
    if (global.Pdf4AgentFileEngines) {
      await global.Pdf4AgentAssets.prepare('ocr');
      const [pdfjs, module] = await Promise.all([pdfLibrary(), import(global.Pdf4AgentAssets.url('vendor/tesseract/tesseract.esm.min.js'))]);
      return {pdfjs, Tesseract:module.default};
    }
    if (!librariesPromise) librariesPromise = Promise.all([pdfLibrary(), import(asset('vendor/tesseract/tesseract.esm.min.js'))]).then(([pdfjs, module]) => {
      return { pdfjs, Tesseract: module.default };
    }).catch(error => { librariesPromise = null; throw error; });
    return librariesPromise;
  }
  async function printWorker(Tesseract, language, signal, t, resourceProgress, onPage) {
    let workerLanguage = language;
    const modelName = {name:language + '.traineddata.gz'};
    if (global.Pdf4AgentFileEngines) {
      resourceProgress(0.02, 'languageModel', 'languageModel', modelName);
      await abortable(global.Pdf4AgentAssets.prepare(language), signal, t);
      workerLanguage = [{code:language, data:global.Pdf4AgentAssets.bytes('vendor/tesseract/lang/' + language + '.traineddata.gz')}];
    }
    check(signal, t);
    resourceProgress(0.03, 'runtime', 'core');
    const stages = {
      'loading tesseract core': ['runtime', 'core', 0.03, 0.02],
      'initializing tesseract': ['runtime', 'printRuntime', 0.05, 0.02],
      'loading language traineddata': ['languageModel', 'languageModel', 0.07, 0.03],
      'initializing api': ['engineInit', 'engineInit', 0.10, 0.02]
    };
    const initializing = Tesseract.createWorker(workerLanguage, Tesseract.OEM.LSTM_ONLY, {
      workerPath: global.Pdf4AgentFileEngines?.ocrWorker() || asset('vendor/tesseract/worker.min.js'), corePath: asset('vendor/tesseract/'), langPath: asset('vendor/tesseract/lang'),
      workerBlobURL: false, gzip: true, cacheMethod: 'none', legacyCore: false, legacyLang: false,
      logger: item => {
        const value = Math.max(0, Math.min(1, Number(item.progress) || 0));
        if (item.status === 'recognizing text') {
          onPage(value);
        } else if (stages[item.status]) {
          const [phase, key, start, span] = stages[item.status];
          const model = phase === 'languageModel';
          resourceProgress(start + span * value, phase, key, model ? modelName : undefined,
            model ? {loaded:Math.round(value * 100), total:100, unit:'percent'} : undefined);
        }
      },
      errorHandler: () => {}
    });
    // createWorker only exposes its public terminate method after startup.
    // An aborted initialization is terminated as soon as that handle exists.
    initializing.then(value => { if (signal?.aborted) value.terminate().catch(() => {}); }, () => {});
    return abortable(initializing, signal, t);
  }

  // Layout translation needs word boxes and confidence, without building an
  // intermediate searchable PDF. Use the same pinned local engine as print OCR.
  async function recognizeLines(image, {language, layout, signal, onProgress = () => {}}) {
    const t = translator(global.document.documentElement.lang);
    if (!languages.has(language)) throw new Error(t('language'));
    check(signal, t);
    const {Tesseract} = await abortable(libraries(), signal, t);
    let done = false, fraction = 0;
    function report(value) {
      if (!done && !signal?.aborted) onProgress(fraction = Math.max(fraction, value));
    }
    let worker;
    try {
      worker = await printWorker(Tesseract, language, signal, t, report, value => report(0.12 + 0.88 * value));
      check(signal, t);
      // Sparse English labels should stay in separate table cells. Automatic
      // segmentation keeps CJK phrases and trailing punctuation together.
      // A manually selected region is already isolated by the caller.
      const mode=Object.hasOwn(pageLayouts,layout)?pageLayouts[layout]:(language==='eng'?'11':'3');
      await abortable(worker.setParameters({user_defined_dpi:'216', tessedit_pageseg_mode:mode}), signal, t);
      check(signal, t);
      const result = await abortable(worker.recognize(image, {}, {blocks:true}), signal, t);
      check(signal, t);
      return result.data.blocks || [];
    } finally {
      done = true;
      if (worker) await worker.terminate().catch(() => {});
    }
  }

  function outputName(options, file) {
    return (String(options.outputName || String(file.name || 'document').replace(/\.pdf$/i, '') + '_OCR').replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document_OCR') + '.pdf';
  }
  async function process({ tool = 'ocr', files = [], options = {}, signal, onProgress } = {}) {
    const t = translator(options.locale), language = options.language || 'eng', layout = options.layout || 'auto';
    if (tool !== 'ocr' || files.length !== 1) throw new Error(t('file'));
    const mode = options.ocrMode || 'print', glm = mode === 'glm', handwriting = glm || mode === 'handwriting';
    const pack = glm ? options.glmPack : options.handwritingPack;
    if (!['handwriting','print','glm'].includes(mode)) throw new Error(t('mode'));
    if (handwriting && !pack) throw new Error(t(glm ? 'glmMissing' : 'packMissing'));
    if (glm && !await global.navigator.gpu?.requestAdapter({powerPreference:'high-performance'}).catch(() => null))
      throw new Error(t('glmUnsupported'));
    if (!handwriting && !languages.has(language)) throw new Error(t('language'));
    if (!handwriting && !Object.prototype.hasOwnProperty.call(pageLayouts, layout)) throw new Error(t('layout'));
    const useDefaultScale = options.scale == null || options.scale === '';
    if (useDefaultScale && !global.Pdf4AgentOcrScales) await loadScript('js/ocr-settings.js');
    const scale = useDefaultScale ? global.Pdf4AgentOcrScales[mode] : Number(options.scale);
    if (!Number.isFinite(scale) || scale < 0.5 || scale > 3) throw new Error(t('scale'));
    const data = inputBytes(files[0].bytes);
    if (!data || !data.length) throw new Error(t('pdf'));
    check(signal, t);
    if (!global.PDFLib) throw new Error(t('library'));
    const offlineReady = handwriting ? undefined : global.primeEarlyPdfAssets?.(language);
    let worker, loading, document, canvas, renderTask, disposed = false, pageIndex = 0, pageCount = 1;
    const progress = (fraction, message, resource) => {
      if (!disposed && !signal?.aborted && onProgress) {
        onProgress({ current: Math.min(1, Math.max(0, fraction)), total: 1, message, ...(resource && {resource}) });
      }
    };
    const resourceProgress = (fraction, phase, messageKey, messageArgs, measurement) => {
      progress(fraction, t(messageKey, messageArgs), {
        phase, messageKey, ...(messageArgs && {messageArgs}), ...measurement
      });
    };
    const stop = () => { if (renderTask) renderTask.cancel(); if (worker) worker.terminate().catch(() => {}); if (loading && !document) loading.destroy().catch(() => {}); };
    if (signal) signal.addEventListener('abort', stop, { once: true });
    try {
      resourceProgress(0, 'libraries', handwriting ? 'librariesHand' : 'librariesPrint');
      const { pdfjs, Tesseract } = handwriting ? {pdfjs:await abortable(pdfLibrary(), signal, t)} : await abortable(libraries(), signal, t);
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
        const paths = glm ? ['js/glm-pack-info.js', 'js/glm-pack.js', 'js/pdf-handwriting.js'] : ['js/handwriting-pack-info.js', 'js/pdf-handwriting.js'];
        if (global.location.protocol === 'file:') {
          paths.push(glm ? 'js/glm-worker.js' : 'js/handwriting-worker.js');
          if (!glm) paths.push('js/handwriting-preprocess.js');
        }
        await abortable(Promise.all(paths.map(loadScript)), signal, t);
        const smartCorrection = !glm && options.smartCorrection !== false && options.smartCorrection !== 'false';
        if (smartCorrection && global.location.protocol === 'file:') {
          resourceProgress(0.022, 'correctionLoad', 'correctionLoad');
          const files = ['js/handwriting-correction.js', 'js/handwriting-correction-data.js'];
          try {
            await abortable(Promise.all(files.map(loadScript)), signal, t);
            if (typeof global.createHandwritingCorrection !== 'function' || !global.Pdf4AgentCorrectionData) {
              throw new Error('Missing correction data');
            }
          } catch (error) {
            check(signal, t);
            throw new Error(t('correctionUnavailable'));
          }
        }
        const output = await global.Pdf4AgentHandwriting.process({
          source:document, sourceBytes:files[0].bytes, dimensions, scale, pack, mode, asset, signal, t, progress, resourceProgress,
          smartCorrection, interactive:smartCorrection && options.reviewCorrections === true,
          personalTerms:options.personalTerms, allowLearning:options.allowLearning === true
        });
        check(signal, t); progress(1, t('done'));
        return [{ name:outputName(options, files[0]), mime:'application/pdf', ...output }];
      }
      worker = await printWorker(Tesseract,language,signal,t,resourceProgress,value => {
        progress(0.12 + 0.85 * (pageIndex + value) / pageCount, t('page', {current:pageIndex + 1, total:pageCount}));
      });
      await abortable(worker.setParameters({ user_defined_dpi: '150', tessedit_pageseg_mode: pageLayouts[layout] }), signal, t);
      const merged = await global.PDFLib.PDFDocument.create();
      const ocrTextPages = [];
      for (pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        check(signal, t); progress(0.12 + 0.85 * pageIndex / pageCount, t('page', { current: pageIndex + 1, total: pageCount }));
        const page = await document.getPage(pageIndex + 1), viewport = page.getViewport({ scale });
        canvas = global.document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        renderTask = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: 'rgb(255,255,255)' });
        await abortable(renderTask.promise, signal, t); renderTask = null;
        // Tesseract serializes canvas inputs asynchronously. Encode first so a
        // cancellation during PNG encoding cannot post to a terminated worker.
        const png = await abortable(new Promise(resolve => canvas.toBlob(resolve)), signal, t);
        if (!png) throw new Error(t('failed'));
        const image = await abortable(png.arrayBuffer(), signal, t);
        check(signal, t);
        const recognized = await abortable(worker.recognize(image, { pdfTitle: outputName(options, files[0]), pdfTextOnly: false }, { pdf: true, text: true }), signal, t);
        check(signal, t);
        if (!recognized.data.pdf || !recognized.data.pdf.length) throw new Error(t('failed'));
        ocrTextPages.push(recognized.data.text ?? '');
        const ocrPDF = await global.PDFLib.PDFDocument.load(recognized.data.pdf);
        const [ocrPage] = await merged.copyPages(ocrPDF, [0]);
        const size = dimensions[pageIndex]; ocrPage.scale(size.width / ocrPage.getWidth(), size.height / ocrPage.getHeight()); merged.addPage(ocrPage);
        canvas.width = canvas.height = 1; canvas = null; page.cleanup();
      }
      check(signal, t); merged.setCreator('Offline PDF Toolbox / Tesseract.js'); merged.setProducer('pdf-lib / Tesseract');
      resourceProgress(0.98, 'export', 'export');
      const output = await merged.save(); await offlineReady; check(signal, t); progress(1, t('done'));
      return [{ name: outputName(options, files[0]), mime: 'application/pdf', bytes: output, ocrTextPages }];
    } catch (error) {
      if (signal && signal.aborted || error.name === 'AbortError') throw abortError(t);
      if (Object.values(messages).some(dictionary => Object.values(dictionary).includes(error.message))) throw error;
      if (glm && error instanceof RangeError) throw new Error(t('glmMemory'));
      throw new Error(t(glm ? 'glmFailure' : 'failed'));
    } finally {
      disposed = true; if (signal) signal.removeEventListener('abort', stop);
      if (canvas) canvas.width = canvas.height = 1;
      if (worker) await worker.terminate().catch(() => {});
      if (document) await document.destroy().catch(() => {}); else if (loading) await loading.destroy().catch(() => {});
    }
  }
  global.PDFOCR = Object.freeze({ process, recognizeLines, resourceMessage, languages: Object.freeze(Array.from(languages)) });
})(typeof window !== 'undefined' ? window : globalThis);
