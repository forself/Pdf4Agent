/* PDF -> editable OOXML. Text is extracted into real Office text/cells; a
 * verified text-free graphic layer is optional for digital PPTX pages only.
 * DOCX and XLSX pages also carry colours, rulings and shapes, DOCX pages the
 * individual pictures as well. */
import { readGraphics, colorItems, readPicture, glyphReader, UNREADABLE } from './office-word-graphics.js';
const MAX_BYTES = 64 * 1048576,
  MAX_PAGES = 200,
  MAX_ITEMS = 200000,
  MAX_TEXT = 2000000;
const MAX_PAGE_PIXELS = 16000000,
  MAX_PIXELS = 120000000,
  MAX_IMAGE_BYTES = 64 * 1048576;
const formats = new Set(['docx', 'xlsx', 'pptx']);
const textMessages = {
  'zh-TW': {
    reader: '正在載入 PDF 閱讀引擎…',
    writer: '正在載入 Office 文件寫入元件…',
    ocrLoader: '正在載入選取頁面的 OCR 引擎…',
    reading: '正在擷取 PDF 第 {current} / {total} 頁文字…',
    ocr: '正在辨識沒有文字層的選取頁面…',
    graphics: '正在準備投影片圖形背景…',
    writing: '正在建立可編輯的 Office 文件…',
    done: '可編輯 Office 文件已建立。',
  },
  en: {
    reader: 'Loading the PDF reader…',
    writer: 'Loading the Office document writer…',
    ocrLoader: 'Loading the OCR engine for the selected pages…',
    reading: 'Extracting PDF text: {current} / {total}…',
    ocr: 'Recognizing selected pages without a text layer…',
    graphics: 'Preparing slide graphics…',
    writing: 'Creating the editable Office document…',
    done: 'Editable Office document created.',
  },
  ja: {
    reader: 'PDF 読み取りエンジンを読み込み中…',
    writer: 'Office 文書の書き出しモジュールを読み込み中…',
    ocrLoader: '選択したページの OCR エンジンを読み込み中…',
    reading: 'PDF の文字を抽出中：{current} / {total}…',
    ocr: '文字レイヤーのない選択ページを認識中…',
    graphics: 'スライドの図形背景を準備中…',
    writing: '編集可能な Office 文書を作成中…',
    done: '編集可能な Office 文書を作成しました。',
  },
};
let pdfjsPromise, writersPromise, ocrPromise;
const asset = (path) => new URL('../' + path, import.meta.url).href;
function fail(code, params = {}) {
  const error = new Error(code);
  error.code = code;
  error.params = params;
  return error;
}
function ensure(value, code, params) {
  if (!value) throw fail(code, params);
}
function check(signal) {
  if (signal?.aborted) {
    const error = fail('PDF_OFFICE_CANCELLED');
    error.name = 'AbortError';
    throw error;
  }
}
function bytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}
function clean(value) {
  return Array.from(String(value ?? ''))
    .filter((character) => {
      const code = character.codePointAt(0);
      return (
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && (code & 0xffff) < 0xfffe)
      );
    })
    .join('');
}
function translation(locale) {
  const code = String(locale || 'zh-TW'),
    dictionary =
      textMessages[code] || textMessages[code.startsWith('en') ? 'en' : code.startsWith('ja') ? 'ja' : 'zh-TW'];
  return (key, values = {}) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
}
function notify(context, fraction, phase, values = {}, resource) {
  check(context.signal);
  context.onProgress?.({
    current: Math.max(0, Math.min(1, fraction)),
    total: 1,
    phase,
    message: context.t(phase, values),
    formatMessage: locale => translation(locale)(phase, values),
    resource,
  });
}
async function yieldControl(signal) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  check(signal);
}
async function abortable(promise, signal) {
  if (!signal) return promise;
  check(signal);
  let listener;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        listener = () => {
          const error = fail('PDF_OFFICE_CANCELLED');
          error.name = 'AbortError';
          reject(error);
        };
        signal.addEventListener('abort', listener, { once: true });
      }),
    ]);
  } finally {
    if (listener) signal.removeEventListener('abort', listener);
  }
}
async function libraries() {
  if (globalThis.Pdf4AgentFileEngines) return globalThis.Pdf4AgentFileEngines.pdfjs();
  if (globalThis.Pdf4AgentResources) return globalThis.Pdf4AgentResources.pdfjs();
  if (!pdfjsPromise)
    pdfjsPromise = import(asset('vendor/pdfjs/pdf.mjs'))
      .then((library) => {
        library.GlobalWorkerOptions.workerSrc = asset('vendor/pdfjs/pdf.worker.mjs');
        return library;
      })
      .catch((error) => {
        pdfjsPromise = null;
        throw error;
      });
  return pdfjsPromise;
}
async function writers() {
  if (!writersPromise)
    writersPromise = import('./office-export-writers.js')
      .then((module) => module.default || module)
      .catch((error) => {
        writersPromise = null;
        throw error;
      });
  return writersPromise;
}
async function ocrEngine() {
  if (globalThis.PDFOCR?.process) return globalThis.PDFOCR;
  if (!ocrPromise)
    ocrPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./pdf-ocr.js', import.meta.url).href;
      script.onload = () =>
        globalThis.PDFOCR?.process ? resolve(globalThis.PDFOCR) : reject(fail('PDF_OFFICE_OCR_UNAVAILABLE'));
      script.onerror = () => {
        script.remove();
        reject(fail('PDF_OFFICE_OCR_UNAVAILABLE'));
      };
      document.head.append(script);
    }).catch((error) => {
      ocrPromise = null;
      throw error;
    });
  return ocrPromise;
}
async function openPDF(data, context) {
  const library = (context.library = await abortable(libraries(), context.signal));
  check(context.signal);
  const task = library.getDocument({
    data: data.slice(),
    isEvalSupported: false,
    cMapUrl: asset('vendor/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: asset('vendor/pdfjs/standard_fonts/'),
    wasmUrl: asset('vendor/pdfjs/wasm/'),
    // Word pictures are read as plain pixels, the same way in every runtime.
    ...(context.format === 'docx' ? { isOffscreenCanvasSupported: false, isImageDecoderSupported: false } : {}),
    ...(context.format !== 'pptx' ? { fontExtraProperties: true } : {}),
    ...globalThis.Pdf4AgentFileEngines?.pdfOptions,
  });
  const stop = () => task.destroy().catch(() => {});
  context.signal?.addEventListener('abort', stop, { once: true });
  try {
    const pdf = await abortable(task.promise, context.signal);
    return { pdf, task, stop, library };
  } catch (error) {
    context.signal?.removeEventListener('abort', stop);
    await task.destroy().catch(() => {});
    check(context.signal);
    if (error.name === 'PasswordException' || /password|encrypt/i.test(error.name || ''))
      throw fail('PDF_OFFICE_PASSWORD');
    throw Object.assign(fail('PDF_OFFICE_INVALID_INPUT'), { cause: error });
  }
}
async function closePDF(opened, context) {
  if (!opened) return;
  context.signal?.removeEventListener('abort', opened.stop);
  await opened.pdf.destroy().catch(() => {});
}
function matrix(left, right) {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}
function point(transform, x, y) {
  return [transform[0] * x + transform[2] * y + transform[4], transform[1] * x + transform[3] * y + transform[5]];
}
async function textPage(pdf, index, sourceNumber, context) {
  check(context.signal);
  const page = await pdf.getPage(index + 1),
    viewport = page.getViewport({ scale: 1 });
  ensure(
    viewport.width > 0 && viewport.height > 0 && viewport.width <= 14400 && viewport.height <= 14400,
    'PDF_OFFICE_LIMIT',
  );
  const content = await abortable(page.getTextContent({ includeMarkedContent: false }), context.signal),
    items = [];
  let space = false;
  for (const item of content.items) {
    if (typeof item.str !== 'string' || !item.str.trim()) {
      space ||= !!item.str && !item.hasEOL;
      continue;
    }
    const spaceBefore = space;
    space = false;
    const value = clean(item.str);
    if (!value.trim()) continue;
    context.itemCount++;
    context.textCount += value.length;
    ensure(context.itemCount <= MAX_ITEMS && context.textCount <= MAX_TEXT, 'PDF_OFFICE_LIMIT');
    if (!Array.isArray(item.transform) || item.transform.length !== 6 || !item.transform.every(Number.isFinite))
      continue;
    const transform = matrix(viewport.transform, item.transform),
      height = Math.max(1, Math.hypot(transform[2], transform[3]) || Math.abs(item.height) || 10),
      style = content.styles[item.fontName] || {},
      ascent = Number.isFinite(style.ascent) ? Math.max(0.4, Math.min(1.4, style.ascent)) : 0.8;
    const viewportScale = Math.hypot(viewport.transform[0], viewport.transform[1]),
      width = Math.max(0.1, Math.abs(Number(item.width) || 0) * viewportScale),
      rotation = (Math.atan2(transform[1], transform[0]) * 180) / Math.PI,
      family = String(style.fontFamily || 'Arial');
    const top = [transform[4] + transform[2] * ascent, transform[5] + transform[3] * ascent],
      advance = [Math.cos((rotation * Math.PI) / 180) * width, Math.sin((rotation * Math.PI) / 180) * width],
      down = [-transform[2], -transform[3]];
    const corners = [
        top,
        [top[0] + advance[0], top[1] + advance[1]],
        [top[0] + down[0], top[1] + down[1]],
        [top[0] + advance[0] + down[0], top[1] + advance[1] + down[1]],
      ],
      xs = corners.map((value) => value[0]),
      ys = corners.map((value) => value[1]);
    const left = Math.min(...xs),
      y = Math.min(...ys),
      boxWidth = Math.max(0.1, Math.max(...xs) - left),
      boxHeight = Math.max(1, Math.max(...ys) - y);
    if (![left, y, boxWidth, boxHeight].every(Number.isFinite)) continue;
    if (Math.abs(rotation) > 1) context.warningKeys.add('reverse.warnings.rotatedText');
    const centerX = left + boxWidth / 2,
      centerY = y + boxHeight / 2;
    items.push({
      text: value,
      x: centerX - width / 2,
      y: centerY - height / 2,
      width,
      height,
      visualBounds: { x: left, y, width: boxWidth, height: boxHeight },
      fontSize: Math.min(200, height),
      fontFamily: family.replace(/^[A-Z]{6}\+/, ''),
      bold: /bold|black|heavy/i.test(family + ' ' + item.fontName),
      italic: /italic|oblique/i.test(family + ' ' + item.fontName),
      color: '000000',
      rotation,
      hasEOL: !!item.hasEOL,
      dir: item.dir || 'ltr',
      baseline: [transform[4], transform[5]],
      naturalWidth: width,
      fontHeight: height,
      ...(context.format !== 'pptx' ? { spaceBefore, vertical: !!style.vertical, fontId: item.fontName } : {}),
    });
  }
  const extra = context.format !== 'pptx' ? await wordLayer(page, viewport, items, context) : { items };
  page.cleanup();
  return {
    number: sourceNumber,
    sourceIndex: index,
    width: viewport.width,
    height: viewport.height,
    images: [],
    ...extra,
    ocrApplied: false,
  };
}
/** Colours, font names, vector paths and pictures for one Word page. A
 * worksheet takes the same without the pictures. */
async function wordLayer(page, viewport, items, context) {
  const { OPS, AnnotationMode } = context.library,
    operators = await abortable(page.getOperatorList({ intent: 'display', annotationMode: AnnotationMode.ENABLE }), context.signal),
    store = (id) => (String(id).startsWith('g_') ? page.commonObjs : page.objs),
    object = (id) => (typeof id === 'string' && store(id).has(id) ? store(id).get(id) : null);
  const known = new Map();
  const fontOf = (id) => {
    const font = object(id);
    if (font && !known.has(id)) known.set(id, { fontMatrix: font.fontMatrix, vertical: font.vertical, read: glyphReader(font) });
    return known.get(id) || null;
  };
  // Fonts and pictures arrive after the operator list. Wait for each of them.
  const pending = operators.fnArray.flatMap((fn, index) => (fn === OPS.dependency ? operators.argsArray[index] : []));
  let timer;
  await abortable(
    Promise.race([
      Promise.all([...new Set(pending)].map((id) => new Promise((resolve) => store(id).get(id, resolve)))),
      new Promise((resolve) => (timer = setTimeout(resolve, 15000))),
    ]),
    context.signal,
  ).finally(() => clearTimeout(timer));
  const { glyphs, paths, images, omitted, noteItems } = readGraphics(operators, OPS, viewport, { object, font: fontOf });
  items.push(...noteItems.map((item) => ({ ...item, text: clean(item.text) })));
  for (const item of items) {
    const name = String(object(item.fontId)?.name || '');
    item.genericFamily = item.fontFamily;
    if (name) {
      item.fontName = name.replace(/^[A-Z]{6}\+/, '');
      item.bold ||= /bold|black|heavy|semibold|demi/i.test(item.fontName);
      item.italic ||= /italic|oblique/i.test(item.fontName);
    }
  }
  const layer = { items: colorItems(items, glyphs), paths, images: [] };
  if (layer.items.some((item) => item.text.includes(UNREADABLE))) context.warningKeys.add('reverse.warnings.unreadable');
  if (context.format === 'xlsx') {
    if (images.length) context.warningKeys.add('reverse.warnings.graphicsOmitted');
    return layer;
  }
  if (context.options.preserveGraphics === false || context.options.preserveGraphics === 'false') return { ...layer, paths: paths.filter((path) => path.box[2] - path.box[0] < 3 || path.box[3] - path.box[1] < 3) };
  // Hidden text over a page-sized picture is an earlier OCR layer.
  const hidden = layer.items.length > 0 && layer.items.filter((item) => item.hidden).length > layer.items.length / 2;
  let partial = omitted > 0;
  for (const image of images) {
    const [x0, y0, x1, y1] = image.shown;
    if (hidden && (x1 - x0) * (y1 - y0) > viewport.width * viewport.height * 0.5) {
      context.warningKeys.add('reverse.warnings.scanTextOnly');
      continue;
    }
    const picture = await readPicture(image, object);
    if (!picture) {
      partial = true;
      continue;
    }
    context.imageBytes += picture.bytes.length;
    ensure(context.imageBytes <= MAX_IMAGE_BYTES, 'PDF_OFFICE_LIMIT');
    layer.images.push(picture);
    await yieldControl(context.signal);
  }
  if (partial) context.warningKeys.add('reverse.warnings.figureSkipped');
  return layer;
}
function graphicsSafety(operators, viewport, OPS) {
  let transform = [1, 0, 0, 1, 0, 0],
    scan = false,
    clipText = false,
    ambiguousImages = false,
    hasGraphics = false,
    hasImages = false,
    invisibleText = false;
  const stack = [];
  const images = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintSolidColorImageMask,
  ]);
  for (let index = 0; index < operators.fnArray.length; index++) {
    const fn = operators.fnArray[index],
      args = operators.argsArray[index] || [];
    if (
      images.has(fn) ||
      [
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat,
      ].includes(fn)
    )
      hasImages = true;
    if (
      images.has(fn) ||
      [
        OPS.constructPath,
        OPS.shadingFill,
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat,
      ].includes(fn)
    )
      hasGraphics = true;
    if (fn === OPS.save) stack.push(transform.slice());
    else if (fn === OPS.restore) transform = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform && args.length === 6) transform = matrix(transform, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(transform.slice());
      if (Array.isArray(args[0]) && args[0].length === 6) transform = matrix(transform, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) transform = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (
      [
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat,
      ].includes(fn)
    )
      ambiguousImages = true;
    else if (fn === OPS.setTextRenderingMode) {
      if (Number(args[0]) >= 4) clipText = true;
      if (Number(args[0]) === 3) invisibleText = true;
    }
    if (images.has(fn)) {
      const combined = matrix(viewport.transform, transform),
        corners = [point(combined, 0, 0), point(combined, 1, 0), point(combined, 0, 1), point(combined, 1, 1)],
        xs = corners.map((value) => value[0]),
        ys = corners.map((value) => value[1]);
      const width = Math.max(0, Math.min(viewport.width, Math.max(...xs)) - Math.max(0, Math.min(...xs))),
        height = Math.max(0, Math.min(viewport.height, Math.max(...ys)) - Math.max(0, Math.min(...ys)));
      if ((width * height) / (viewport.width * viewport.height) >= 0.75) scan = true;
    }
  }
  return { scan: scan || (invisibleText && hasImages), clipText, ambiguousImages, hasGraphics };
}
async function renderPage(page, canvas, viewport, context, options = {}) {
  const task = page.render({
    canvas,
    viewport,
    intent: 'display',
    annotationMode: context.library.AnnotationMode.DISABLE,
    background: '#ffffff',
    ...options,
  });
  const stop = () => task.cancel();
  context.signal?.addEventListener('abort', stop, { once: true });
  try {
    await abortable(task.promise, context.signal);
    check(context.signal);
  } finally {
    context.signal?.removeEventListener('abort', stop);
  }
}
function backgroundTextColor(canvas, item, scale) {
  const context = canvas.getContext('2d', { willReadFrequently: true }),
    values = [];
  const box = item.visualBounds || item;
  for (const dx of [0.15, 0.5, 0.85])
    for (const dy of [0.15, 0.5, 0.85]) {
      const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((box.x + box.width * dx) * scale))),
        y = Math.max(0, Math.min(canvas.height - 1, Math.floor((box.y + box.height * dy) * scale))),
        pixel = context.getImageData(x, y, 1, 1).data;
      values.push((0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2]) / 255);
    }
  values.sort((a, b) => a - b);
  return values[4] < 0.46 ? 'FFFFFF' : '000000';
}
async function graphicBackground(pdf, model, context) {
  if (model.ocrApplied) {
    context.warningKeys.add('reverse.warnings.scanTextOnly');
    return;
  }
  const page = await pdf.getPage(model.sourceIndex + 1),
    viewport = page.getViewport({ scale: 1 }),
    OPS = context.library.OPS;
  let canvas;
  try {
    const operators = await abortable(
        page.getOperatorList({ intent: 'display', annotationMode: context.library.AnnotationMode.DISABLE }),
        context.signal,
      ),
      safety = graphicsSafety(operators, viewport, OPS);
    if (!safety.hasGraphics) return;
    if (safety.scan) {
      context.warningKeys.add('reverse.warnings.scanTextOnly');
      return;
    }
    if (safety.clipText || safety.ambiguousImages) {
      context.warningKeys.add('reverse.warnings.graphicsTextOnly');
      return;
    }
    const scale = Math.min(1.5, Math.sqrt(MAX_PAGE_PIXELS / (model.width * model.height))),
      rendered = page.getViewport({ scale }),
      pixels = Math.ceil(rendered.width) * Math.ceil(rendered.height);
    context.pixels += pixels;
    ensure(context.pixels <= MAX_PIXELS, 'PDF_OFFICE_LIMIT');
    canvas = document.createElement('canvas');
    canvas.width = Math.ceil(rendered.width);
    canvas.height = Math.ceil(rendered.height);
    // getOperatorList is unoptimized, while render may merge operations. The
    // public recorded operation count guards the index-based filter. If they
    // differ, emit editable text only instead of retaining rasterized letters.
    await renderPage(page, canvas, rendered, context, { recordOperations: true });
    if (!page.recordedBBoxes || page.recordedBBoxes.length !== operators.fnArray.length) {
      context.warningKeys.add('reverse.warnings.graphicsTextOnly');
      return;
    }
    const textOperators = new Set([
      OPS.showText,
      OPS.showSpacedText,
      OPS.nextLineShowText,
      OPS.nextLineSetSpacingShowText,
    ]);
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    await renderPage(page, canvas, rendered, context, {
      operationsFilter: (index) => !textOperators.has(operators.fnArray[index]),
    });
    for (const item of model.items) item.color = backgroundTextColor(canvas, item, scale);
    const blob = await abortable(
        new Promise((resolve, reject) =>
          canvas.toBlob(
            (value) => (value ? resolve(value) : reject(fail('PDF_OFFICE_WRITE_FAILED'))),
            'image/png',
          ),
        ),
        context.signal,
      ),
      data = new Uint8Array(await blob.arrayBuffer());
    context.imageBytes += data.length;
    ensure(context.imageBytes <= MAX_IMAGE_BYTES, 'PDF_OFFICE_LIMIT');
    model.images.push({
      bytes: data,
      mime: 'image/png',
      x: 0,
      y: 0,
      width: model.width,
      height: model.height,
      isBackground: true,
    });
    context.warningKeys.add('reverse.warnings.graphicsBackground');
  } finally {
    if (canvas) canvas.width = canvas.height = 1;
    page.cleanup();
  }
}
async function recognizeMissing(data, pages, missing, context) {
  let recognized;
  try {
    ensure(globalThis.PDFLib?.PDFDocument, 'PDF_OFFICE_OCR_UNAVAILABLE');
    notify(context, 0.45, 'ocrLoader', {}, {phase:'office-ocr'});
    const engine = await abortable(ocrEngine(), context.signal),
      original = await globalThis.PDFLib.PDFDocument.load(data.slice()),
      subset = await globalThis.PDFLib.PDFDocument.create();
    for (const page of await subset.copyPages(
      original,
      missing.map((index) => pages[index].sourceIndex),
    ))
      subset.addPage(page);
    const outputs = await engine.process({
      tool: 'ocr',
      files: [{ name: 'selected-scans.pdf', bytes: await subset.save() }],
      options: {
        language: context.options.language || 'eng',
        locale: context.options.locale,
        scale: context.options.scale || 1.5,
        layout: context.options.layout || 'auto',
      },
      signal: context.signal,
      onProgress: (value) => {
        const fraction = Number(value.current) / Number(value.total || 1);
        const overall = 0.45 + Math.max(0, Math.min(1, fraction)) * 0.25;
        if (value.resource) {
          check(context.signal);
          context.onProgress?.({...value, current:overall, total:1, phase:'ocr'});
        } else notify(context, overall, 'ocr');
      },
    });
    ensure(outputs.length === 1 && bytes(outputs[0].bytes), 'PDF_OFFICE_OCR_FAILED');
    recognized = await openPDF(outputs[0].bytes, context);
    ensure(recognized.pdf.numPages === missing.length, 'PDF_OFFICE_OCR_FAILED');
    for (let index = 0; index < missing.length; index++) {
      const target = missing[index],
        source = pages[target],
        extracted = await textPage(recognized.pdf, index, source.number, context);
      extracted.sourceIndex = source.sourceIndex;
      extracted.ocrApplied = true;
      pages[target] = extracted;
      await yieldControl(context.signal);
    }
    context.warningKeys.add('reverse.warnings.ocrReview');
  } catch (error) {
    check(context.signal);
    if (error.code === 'PDF_OFFICE_OCR_UNAVAILABLE' || error.code === 'PDF_OFFICE_LIMIT') throw error;
    throw fail('PDF_OFFICE_OCR_FAILED', { language: context.options.language || 'eng' });
  } finally {
    await closePDF(recognized, context);
  }
}
/** Extract the displayed-page model. Exported for reproducible layout tests. */
export async function extractDocument({ format = 'docx', file, files, options = {}, onProgress, signal } = {}) {
  const input = file || (Array.isArray(files) && files.length === 1 ? files[0] : null),
    data = bytes(input?.bytes);
  ensure(formats.has(format) && data?.length && (!files || files.length === 1), 'PDF_OFFICE_INVALID_INPUT');
  ensure(data.length <= MAX_BYTES, 'PDF_OFFICE_LIMIT');
  const ocrMode = options.ocrMode || 'off';
  ensure(['off', 'auto'].includes(ocrMode), 'PDF_OFFICE_INVALID_INPUT');
  const context = {
    format,
    options,
    onProgress,
    signal,
    t: translation(options.locale),
    warningKeys: new Set(['reverse.warnings.layout']),
    itemCount: 0,
    textCount: 0,
    pixels: 0,
    imageBytes: 0,
  };
  let opened;
  try {
    check(signal);
    notify(context, 0, 'reader', {}, {phase:'office-reader'});
    opened = await openPDF(data, context);
    ensure(opened.pdf.numPages > 0 && opened.pdf.numPages <= 5000, 'PDF_OFFICE_LIMIT');
    ensure(globalThis.PDFTools?.parseRange, 'PDF_OFFICE_INVALID_INPUT');
    let indices;
    try {
      indices = globalThis.PDFTools.parseRange(options.range, opened.pdf.numPages);
    } catch (_) {
      throw fail('PDF_OFFICE_RANGE');
    }
    ensure(indices.length > 0 && indices.length <= MAX_PAGES, 'PDF_OFFICE_LIMIT');
    const pages = [];
    for (let index = 0; index < indices.length; index++) {
      notify(context, 0.02 + (0.4 * index) / indices.length, 'reading', {
        current: index + 1,
        total: indices.length,
      });
      pages.push(await textPage(opened.pdf, indices[index], indices[index] + 1, context));
      await yieldControl(signal);
    }
    const missing = pages.flatMap((page, index) => (page.items.length ? [] : [index]));
    if (missing.length && ocrMode === 'auto') await recognizeMissing(data, pages, missing, context);
    const skippedPages = pages.filter((page) => !page.items.length).map((page) => page.number),
      editable = pages.filter((page) => page.items.length);
    ensure(editable.length, 'PDF_OFFICE_NO_TEXT', { pages: skippedPages.join(',') });
    if (skippedPages.length) context.warningKeys.add('reverse.warnings.skippedPages');
    if (format === 'pptx' && options.preserveGraphics !== false && options.preserveGraphics !== 'false')
      for (let index = 0; index < editable.length; index++) {
        notify(context, 0.7 + (0.12 * index) / editable.length, 'graphics');
        await graphicBackground(opened.pdf, editable[index], context);
        await yieldControl(signal);
      }
    let info = {};
    try {
      info = (await opened.pdf.getMetadata()).info || {};
    } catch (_) {
      /* Document metadata is optional. */
    }
    const metadata = {
      title: clean(info.Title || input.name || 'Document').slice(0, 500),
      author: clean(info.Author || '').slice(0, 200),
      sourceName: clean(input.name || 'document.pdf'),
      sourcePages: opened.pdf.numPages,
      selectedPages: indices.map((index) => index + 1),
      ocrPages: editable.filter((page) => page.ocrApplied).map((page) => page.number),
    };
    return {
      pages: editable,
      metadata,
      title: metadata.title,
      skippedPages,
      warningKeys: Array.from(context.warningKeys),
    };
  } catch (error) {
    check(signal);
    if (error.code?.startsWith('PDF_OFFICE_')) throw error;
    throw Object.assign(fail('PDF_OFFICE_INVALID_INPUT'), { cause: error });
  } finally {
    await closePDF(opened, context);
  }
}
export async function process({ tool, format, file, files, options = {}, onProgress, signal } = {}) {
  const selectedFormat = format || { 'pdf-docx': 'docx', 'pdf-xlsx': 'xlsx', 'pdf-pptx': 'pptx' }[tool];
  ensure(formats.has(selectedFormat), 'PDF_OFFICE_INVALID_INPUT');
  check(signal);
  const model = await extractDocument({ format: selectedFormat, file, files, options, onProgress, signal }),
    context = { t: translation(options.locale), signal, onProgress };
  notify(context, 0.83, 'writer', {}, {phase:'office-writer'});
  let writer, result;
  try {
    writer = await abortable(writers(), signal);
    ensure(typeof writer.write === 'function', 'PDF_OFFICE_WRITE_FAILED');
    notify(context, 0.84, 'writing');
    result = await writer.write(selectedFormat, model, {
      options,
      signal,
      onProgress: (value) => {
        const ratio = Number(value?.current) / Number(value?.total || 1);
        notify(context, 0.84 + Math.max(0, Math.min(1, ratio || 0)) * 0.15, 'writing');
      },
    });
  } catch (error) {
    check(signal);
    if (error.code?.startsWith('PDF_OFFICE_')) throw error;
    throw fail('PDF_OFFICE_WRITE_FAILED');
  }
  check(signal);
  const output = bytes(result?.bytes);
  ensure(output?.length, 'PDF_OFFICE_WRITE_FAILED');
  const input = file || files?.[0],
    name =
      (clean(options.outputName || input?.name || 'document')
        .replace(/\.(?:pdf|docx|xlsx|pptx)$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'document') +
      '.' +
      selectedFormat;
  const warningKeys = Array.from(new Set([...model.warningKeys, ...(result.warningKeys || [])]));
  notify(context, 1, 'done');
  return [
    {
      name,
      bytes: output,
      mime: result.mime,
      warnings: warningKeys,
      warningKeys,
      skippedPages: model.skippedPages,
      ocrPages: model.metadata.ocrPages,
      sourcePages: model.metadata.sourcePages,
      editablePages: model.pages.length,
    },
  ];
}
const API = Object.freeze({ process, extractDocument });
globalThis.PDFOfficeExport = API;
export default API;
