/* Small OOXML reader: reflows supported content locally; never executes macros,
 * external relationships, formulas, HTML, or embedded Office objects. */
(function (global) {
  'use strict';
  const scriptURL = document.currentScript && document.currentScript.src;
  const asset = path => new URL('../' + path, scriptURL || document.baseURI).href;
  const EMU = 12700, MAX_PAGES = 200, MAX_TEXT = 1000000;
  const dictionaries = {
    'zh-TW': { invalid: '無法讀取這份 Office 文件。請使用未加密的 DOCX、XLSX 或 PPTX。', limit: '文件超過輕量模式的處理上限，請縮小文件或使用完整版。', cancelled: '已取消 Office 轉換。', font: '無法載入離線中文字型。', preparing: '正在讀取本機 Office 文件…', converting: '正在轉換 {current} / {total}…', done: 'Office 轉換完成。', docx: '輕量模式會重排段落、表格及 PNG/JPG 圖片；原字型、頁首頁尾、浮動物件、分欄與進階格式可能不同。', xlsx: '輕量模式會轉換各工作表的儲存格與合併範圍，公式使用文件內的快取值，不會重新計算；圖表、繪圖與進階列印格式未轉換。', pptx: '輕量模式會轉換投影片文字、PNG/JPG 與基本形狀；母片裝飾、動畫、圖表、SmartArt 與進階效果可能省略。', external: '已略過外部連結或不支援的內嵌內容。', sheetPaper: '工作表指定的紙張大小不支援，已改用 A4。', image: '部分圖片格式不支援，已略過；輕量模式支援 PNG/JPG。', formula: '部分公式沒有快取結果，改為顯示公式文字。', complex: '文件含不支援的進階版面或物件，部分格式已簡化。', glyph: '部分字元不在隨附字型中，已以方框代替。', noContent: '文件中沒有輕量模式可轉換的內容。', paper: '紙張、方向或邊距設定不正確。', omittedSheets: '已略過 {count} 張隱藏的工作表。', omittedColumns: '已略過 {count} 個隱藏的欄。', omittedRows: '已略過 {count} 個隱藏的列。', omittedPrint: '已略過列印範圍以外的 {count} 個儲存格。', omittedCells: '{count} 個儲存格的格式設為不顯示內容，已留白。', printArea: '無法讀取部分工作表的列印範圍，已輸出整張工作表。', omittedSlides: '已略過 {count} 張隱藏的投影片。', omittedShapes: '已略過 {count} 個隱藏的投影片物件。', omittedText: '已略過 {count} 段隱藏文字。', omittedObjects: 'PDF 第 {pages} 頁有 {count} 個圖表、SmartArt 或其他物件沒有轉換。需要這些內容時請改用完整模式。', noVisible: '文件看得見的部分沒有可轉換的內容。隱藏的內容不會輸出。' },
    en: { invalid: 'Cannot read this Office document. Use an unencrypted DOCX, XLSX or PPTX file.', limit: 'This document exceeds the light engine limits. Use a smaller document or the full engine.', cancelled: 'Office conversion cancelled.', font: 'The offline CJK font could not be loaded.', preparing: 'Reading the local Office document…', converting: 'Converting {current} / {total}…', done: 'Office conversion complete.', docx: 'Light mode reflows paragraphs, tables and PNG/JPG images. Original fonts, headers, footers, floating objects, columns and advanced formatting may differ.', xlsx: 'Light mode converts worksheets, cells and merged ranges. Formulas use stored cached values without recalculation. Charts, drawings and advanced print settings are omitted.', pptx: 'Light mode converts slide text, PNG/JPG images and basic shapes. Master decorations, animations, charts, SmartArt and advanced effects may be omitted.', external: 'External relationships or unsupported embedded content were omitted.', sheetPaper: 'A worksheet asks for a paper size that is not supported. A4 was used.', image: 'Some unsupported images were omitted. Light mode supports PNG/JPG.', formula: 'Some formulas have no cached result; their formula text is displayed.', complex: 'Some advanced layout or objects were simplified.', glyph: 'Some characters are absent from the bundled font and were replaced with a square.', noContent: 'No content supported by the light engine was found.', paper: 'Invalid paper, orientation or margin setting.', omittedSheets: 'Hidden worksheets skipped: {count}.', omittedColumns: 'Hidden columns skipped: {count}.', omittedRows: 'Hidden rows skipped: {count}.', omittedPrint: 'Cells outside the print area skipped: {count}.', omittedCells: 'Cells formatted to show nothing were left blank: {count}.', printArea: 'The print area of some worksheets could not be read. The whole worksheet was converted.', omittedSlides: 'Hidden slides skipped: {count}.', omittedShapes: 'Hidden slide objects skipped: {count}.', omittedText: 'Hidden text runs skipped: {count}.', omittedObjects: 'Charts, SmartArt or other objects not converted: {count} (PDF page {pages}). Use the full engine when you need them.', noVisible: 'The visible part of this document has nothing to convert. Hidden content is not exported.' },
    ja: { invalid: 'Office 文書を読み込めません。暗号化されていない DOCX、XLSX、PPTX を使用してください。', limit: '軽量モードの処理上限を超えています。文書を小さくするか完全版を使用してください。', cancelled: 'Office 変換をキャンセルしました。', font: 'オフライン CJK フォントを読み込めません。', preparing: 'ローカルの Office 文書を読み込み中…', converting: '{current} / {total} を変換中…', done: 'Office 変換が完了しました。', docx: '軽量モードは段落、表、PNG/JPG 画像を再配置します。元のフォント、ヘッダー、フッター、浮動オブジェクト、段組み、高度な書式は異なる場合があります。', xlsx: '軽量モードは各シートのセルと結合範囲を変換します。数式は保存済みの値を使用し、再計算しません。グラフ、描画、高度な印刷設定は省略します。', pptx: '軽量モードはスライドの文字、PNG/JPG、基本図形を変換します。マスターの装飾、アニメーション、グラフ、SmartArt、高度な効果は省略する場合があります。', external: '外部リンクまたは未対応の埋め込み内容を省略しました。', sheetPaper: 'シートの用紙サイズに対応していないため、A4 を使用しました。', image: '未対応の画像を省略しました。軽量モードは PNG/JPG に対応します。', formula: '計算結果が保存されていない数式は、数式の文字を表示します。', complex: '一部の高度なレイアウトやオブジェクトを簡略化しました。', glyph: '付属フォントにない一部の文字を四角で置き換えました。', noContent: '軽量モードで変換できる内容がありません。', paper: '用紙、向き、余白の設定が無効です。', omittedSheets: '非表示のシートを {count} 枚省略しました。', omittedColumns: '非表示の列を {count} 列省略しました。', omittedRows: '非表示の行を {count} 行省略しました。', omittedPrint: '印刷範囲外のセルを {count} 個省略しました。', omittedCells: '内容を表示しない書式のセルが {count} 個あり、空白にしました。', printArea: '一部のシートの印刷範囲を読み取れないため、シート全体を変換しました。', omittedSlides: '非表示のスライドを {count} 枚省略しました。', omittedShapes: '非表示のスライドオブジェクトを {count} 個省略しました。', omittedText: '隠し文字を {count} か所省略しました。', omittedObjects: 'PDF の {pages} ページにあるグラフ、SmartArt などのオブジェクト {count} 個は変換していません。必要な場合は完全版を使用してください。', noVisible: '表示されている部分に変換できる内容がありません。非表示の内容は出力しません。' }
  };
  let fontBytesPromise;
  dictionaries['zh-TW'].fontLoading='正在載入中日文字型 Noto Sans TC…';
  dictionaries.en.fontLoading='Loading the Noto Sans TC font…';
  dictionaries.ja.fontLoading='Noto Sans TC フォントを読み込み中…';
  const glyphSets = new WeakMap();
  const local = (node, name) => Array.from(node ? node.children : []).filter(child => child.localName === name);
  const first = (node, name) => local(node, name)[0] || null;
  const descendants = (node, name) => node ? Array.from(node.getElementsByTagNameNS('*', name)) : [];
  const find = (node, name) => descendants(node, name)[0] || null;
  const attr = (node, name, fallback = '') => node ? Array.from(node.attributes || []).find(attribute => attribute.localName === name)?.value ?? fallback : fallback;
  const relationId = node => Array.from(node?.attributes || []).find(attribute => attribute.localName === 'id' && /\/relationships$/.test(attribute.namespaceURI || ''))?.value || '';
  const number = (node, name, fallback) => { const value = Number(attr(node, name, fallback)); return Number.isFinite(value) ? value : fallback; };
  const text = node => descendants(node, 't').map(item => item.textContent || '').join('');
  const on = node => !!node && !['0', 'false', 'off'].includes(attr(node, 'val', '1'));
  function translator(locale) { const code = String(locale || 'zh-TW'); const dictionary = dictionaries[code] || dictionaries[code.startsWith('en') ? 'en' : code.startsWith('ja') ? 'ja' : 'zh-TW']; return (key, values = {}) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? '')); }
  function ensure(condition, context, key = 'invalid') { if (!condition) throw new Error(context.t(key)); }
  function check(context) { if (context.signal?.aborted) throw new DOMException(context.t('cancelled'), 'AbortError'); }
  async function yieldControl(context) { await new Promise(resolve => setTimeout(resolve, 0)); check(context); }
  function warn(context, key) { context.warningKeys.add(key); }
  // Hidden or dropped content is never exported silently. Each kind becomes one
  // warning key with its count, such as omittedSheets:2 or omittedObjects:1:4.
  function omit(context, key, count = 1, page = 0) { const entry = context.omitted.get(key) || { count: 0, pages: new Set() }; entry.count += count; if (page) entry.pages.add(page); context.omitted.set(key, entry); }
  function omissions(context) { return Array.from(context.omitted, ([key, { count, pages }]) => key + ':' + count + (pages.size ? ':' + Array.from(pages).join(',') : '')); }
  function ensureContent(value, context) { ensure(value, context, context.omitted.size ? 'noVisible' : 'noContent'); }
  function report(context, current, total) { check(context); context.onProgress?.({ current: 0.1 + 0.8 * current / Math.max(1, total), total: 1, message: context.t('converting', { current, total }) }); }
  function bytes(value) { if (value instanceof Uint8Array) return value; if (value instanceof ArrayBuffer) return new Uint8Array(value); if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength); return null; }
  function zipLimits(data, context) {
    ensure(data && data.length >= 22 && data.length <= 40 * 1048576, context, 'limit');
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let end = -1;
    for (let index = data.length - 22; index >= Math.max(0, data.length - 65557); index--) if (view.getUint32(index, true) === 0x06054b50 && index + 22 + view.getUint16(index + 20, true) === data.length) { end = index; break; }
    ensure(end >= 0 && view.getUint16(end + 4, true) === 0 && view.getUint16(end + 6, true) === 0, context);
    const count = view.getUint16(end + 10, true), offset = view.getUint32(end + 16, true); ensure(count > 0 && count <= 2500 && offset < end, context, 'limit');
    let position = offset, total = 0;
    for (let index = 0; index < count; index++) {
      ensure(position + 46 <= end && view.getUint32(position, true) === 0x02014b50, context);
      const size = view.getUint32(position + 24, true); total += size;
      ensure(!(view.getUint16(position + 8, true) & 1), context);
      ensure(size <= 24 * 1048576 && total <= 80 * 1048576, context, 'limit');
      position += 46 + view.getUint16(position + 28, true) + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
    }
    ensure(position === offset + view.getUint32(end + 12, true) && position === end && view.getUint16(end + 8, true) === count, context);
  }
  async function openPackage(data, context) {
    zipLimits(data, context); const zip = await global.JSZip.loadAsync(data); check(context);
    function read(path, maximum = 8 * 1048576) {
      check(context); const entry = zip.file(path); if (!entry) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        let length = 0, done = false; const chunks = [], stream = entry.internalStream('uint8array');
        const fail = error => { if (done) return; done = true; stream.pause(); reject(error); };
        stream.on('data', chunk => { if (context.signal?.aborted) return fail(new DOMException(context.t('cancelled'), 'AbortError')); length += chunk.length; if (length > maximum) return fail(new Error(context.t('limit'))); chunks.push(chunk); });
        stream.on('error', fail); stream.on('end', () => { if (done) return; done = true; const result = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; } resolve(result); }); stream.resume();
      });
    }
    async function xml(path, required = false) {
      const data = await read(path); if (!data) { ensure(!required, context); return null; }
      const source = new TextDecoder().decode(data); ensure(!/<!DOCTYPE|<!ENTITY/i.test(source), context);
      const document = new DOMParser().parseFromString(source, 'application/xml'); ensure(!document.querySelector('parsererror') && document.documentElement && document.getElementsByTagName('*').length <= 120000, context, 'limit');
      return document.documentElement;
    }
    async function relationships(part) {
      const slash = part.lastIndexOf('/'), path = part.slice(0, slash + 1) + '_rels/' + part.slice(slash + 1) + '.rels'; const root = await xml(path), result = new Map();
      for (const relation of descendants(root, 'Relationship')) {
        if (attr(relation, 'TargetMode').toLowerCase() === 'external') { warn(context, 'external'); continue; }
        const target = attr(relation, 'Target'); if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /[?#\\]/.test(target)) { warn(context, 'external'); continue; }
        const segments = (target.startsWith('/') ? target.slice(1) : part.slice(0, slash + 1) + target).split('/'), clean = [];
        for (const segment of segments) { if (!segment || segment === '.') continue; if (segment === '..') { ensure(clean.length, context); clean.pop(); } else clean.push(segment); }
        result.set(attr(relation, 'Id'), { path: clean.join('/'), type: attr(relation, 'Type') });
      } return result;
    }
    return { zip, read, xml, relationships };
  }
  function rgb(value, fallback = '222222') { const hex = /^[0-9a-f]{6}$/i.test(value || '') ? value : fallback; return global.PDFLib.rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255); }
  function safeText(value, context) { const result = String(value || '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); context.textCount += result.length; ensure(context.textCount <= MAX_TEXT, context, 'limit'); return result; }
  async function fonts(context, content) {
    const doc = context.pdf, standard = { normal: await doc.embedFont(global.PDFLib.StandardFonts.Helvetica), bold: await doc.embedFont(global.PDFLib.StandardFonts.HelveticaBold), italic: await doc.embedFont(global.PDFLib.StandardFonts.HelveticaOblique) };
    try { standard.normal.encodeText(content.replace(/[\r\n\t]/g, '')); return standard; } catch (_) { /* Use a real embedded CJK font. */ }
    ensure(global.fontkit, context, 'font');
    const fontProgress=loaded=>{check(context);context.onProgress?.({current:0.05,total:1,message:context.t('fontLoading'),formatMessage:locale=>translator(locale)('fontLoading'),resource:{phase:'office-font',loaded,total:1,unit:'items'}});};
    fontProgress(0);
    if (!fontBytesPromise && global.Pdf4AgentAssets) fontBytesPromise = global.Pdf4AgentAssets.prepare('font').then(() => global.Pdf4AgentAssets.bytes('fonts/NotoSansTC-Regular.otf')).catch(error => { fontBytesPromise = null; throw error; });
    if (!fontBytesPromise) fontBytesPromise = fetch(asset('fonts/NotoSansTC-Regular.otf')).then(response => { if (!response.ok) throw Error(context.t('font')); return response.arrayBuffer(); }).then(data => new Uint8Array(data)).catch(error => { fontBytesPromise = null; throw error; });
    // The static upstream CFF font supports real subsetting, including correct
    // Unicode mappings for mixed CJK and digits, without a document-size font.
    doc.registerFontkit(global.fontkit); const cjk = await doc.embedFont((await fontBytesPromise).slice(), { subset: true });
    // Hidden or skipped text may be all that needs this font. The CFF subset
    // writer requires a non-empty character set, or saving never finishes.
    cjk.encodeText(' ');
    fontProgress(1);
    return { ...standard, cjk };
  }
  function fontFor(style, context) { const standard = style.bold ? context.fonts.bold : style.italic ? context.fonts.italic : context.fonts.normal; try { standard.encodeText(String(style.text || '').replace(/[\r\n\t]/g, '')); return standard; } catch (_) { return context.fonts.cjk || standard; } }
  function paint(page, value, settings, context) {
    const font = settings.font; if (!context.fonts.cjk || font !== context.fonts.cjk) { page.drawText(value, settings); return; }
    let x = settings.x, active = null, segment = ''; const flush = () => { if (segment) { page.drawText(segment, { ...settings, x, font: active }); x += active.widthOfTextAtSize(segment, settings.size); segment = ''; } };
    for (const character of Array.from(value)) { let next = context.fonts.normal; try { next.encodeText(character); } catch (_) { next = font; } if (active !== next) { flush(); active = next; } segment += character; } flush();
  }
  function printable(value, font, context) { if (!glyphSets.has(font)) glyphSets.set(font, new Set(font.getCharacterSet())); const supported = glyphSets.get(font); let result = ''; for (const character of Array.from(String(value))) { if (/\r|\n|\t/.test(character)) { result += character; continue; } if (!supported.has(character.codePointAt(0))) { warn(context, 'glyph'); result += supported.has(0x25a1) ? '\u25a1' : '?'; } else result += character; } return result; }
  function wrap(value, font, size, width, context, words = false) { const lines = []; for (const paragraph of printable(value, font, context).replace(/\r\n?/g, '\n').split('\n')) { let line = ''; for (const character of Array.from(paragraph.replace(/\t/g, '    '))) { if (line && font.widthOfTextAtSize(line + character, size) > width) { const at = words && /[\w.,%'\u2019-]/.test(character) ? line.search(/[\w.,%'\u2019-]+$/) : -1; if (at > 0) { lines.push(line.slice(0, at).trimEnd()); line = line.slice(at) + character; } else { lines.push(line); line = words && character === ' ' ? '' : character; } } else line += character; } lines.push(line); } return lines; }
  /** Line breaks for a printed page: words stay whole, a line never starts with
   * closing punctuation and never ends with an opening bracket. */
  function breakLines(value, rule, size, width, context) {
    const lines = [], word = /[\w.,%'\u2019-]/, closes = /[、。，．・：；？！）」』】〕》〉〗”’)\]},;:!?%％…ー々]/, opens = /[（「『【〔《〈〖“‘([{]/;
    for (const paragraph of printable(value, rule, context).replace(/\r\n?/g, '\n').split('\n')) {
      let line = [], used = 0;
      for (const character of Array.from(paragraph.replace(/\t/g, '    '))) {
        const wide = rule.widthOfTextAtSize(character, size);
        if (line.length && used + wide > width) {
          if (character === ' ') { lines.push(line.join('')); line = []; used = 0; continue; }
          // A word wider than the cell has to be split, still without stranding punctuation.
          const place = whole => { let cut = line.length; const next = () => line[cut] ?? character; while (cut > 0 && (closes.test(next()) || opens.test(line[cut - 1]) || whole && word.test(next()) && word.test(line[cut - 1]))) cut--; return cut; };
          const cut = place(true) || place(false) || line.length; lines.push(line.slice(0, cut).join('').trimEnd()); line = line.slice(cut); while (line[0] === ' ') line.shift(); used = rule.widthOfTextAtSize(line.join(''), size);
        } line.push(character); used += wide;
      } lines.push(line.join(''));
    } return lines;
  }
  function pageSize(original, options, context) {
    const paper = options.paper || 'original', papers = { A4: [595.28, 841.89], Letter: [612, 792], A3: [841.89, 1190.55] }; ensure(paper === 'original' || papers[paper], context, 'paper');
    let size = (papers[paper] || original).slice(); ensure(size.every(value => Number.isFinite(value) && value >= 72 && value <= 14400), context, 'paper');
    const orientation = options.orientation || 'auto'; ensure(['auto', 'portrait', 'landscape'].includes(orientation), context, 'paper');
    if ((orientation === 'portrait' && size[0] > size[1]) || (orientation === 'landscape' && size[0] < size[1])) size.reverse(); return size;
  }
  function addPage(context, size) { check(context); ensure(context.pdf.getPageCount() < MAX_PAGES, context, 'limit'); return context.pdf.addPage(size); }
  async function image(context, path) {
    if (!path || !/\.(?:png|jpe?g)$/i.test(path)) { warn(context, 'image'); return null; }
    if (context.images.has(path)) return context.images.get(path);
    const data = await context.pkg.read(path, 16 * 1048576); if (!data) { warn(context, 'image'); return null; }
    try {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let dimensions = null;
      if (/\.png$/i.test(path)) { ensure(data.length >= 24 && view.getUint32(0) === 0x89504e47, context); dimensions = [view.getUint32(16), view.getUint32(20)]; }
      else { for (let offset = 2; offset + 8 < data.length;) { if (data[offset++] !== 255) continue; const marker = data[offset++]; if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue; const length = view.getUint16(offset); if (length < 2 || offset + length > data.length) break; if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) { dimensions = [view.getUint16(offset + 5), view.getUint16(offset + 3)]; break; } offset += length; } }
      ensure(dimensions && dimensions[0] > 0 && dimensions[1] > 0 && dimensions[0] * dimensions[1] <= 20000000, context, 'limit');
      const embedded = /\.png$/i.test(path) ? await context.pdf.embedPng(data) : await context.pdf.embedJpg(data); context.images.set(path, embedded); return embedded;
    } catch (error) { if (error.message === context.t('limit')) throw error; warn(context, 'image'); return null; }
  }
  class Flow {
    constructor(context, size, margins) { this.context = context; this.size = size; this.margins = margins; this.page = null; this.top = 0; this.next(); }
    get width() { return this.size[0] - this.margins.left - this.margins.right; }
    get capacity() { return this.size[1] - this.margins.top - this.margins.bottom; }
    next() { this.page = addPage(this.context, this.size); this.top = this.margins.top; }
    space(height) { ensure(height <= this.capacity + 0.1, this.context, 'limit'); if (this.top + height > this.size[1] - this.margins.bottom) this.next(); }
    paragraph(runs, settings = {}) {
      const context = this.context, indent = Math.max(0, Math.min(this.width / 2, settings.indent || 0)), available = this.width - indent; const lines = []; let pieces = [], used = 0, maxSize = settings.size || 11;
      const finish = () => { lines.push({ pieces, width: used, size: maxSize }); pieces = []; used = 0; maxSize = settings.size || 11; };
      for (const run of runs) {
        const size = Math.max(4, Math.min(96, run.size || settings.size || 11)), content = printable(run.text, fontFor(run, context), context).replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
        for (const character of Array.from(content)) {
          if (character === '\n') { finish(); continue; } const font = fontFor({ ...run, text: character }, context), width = font.widthOfTextAtSize(character, size); if (used && used + width > available) finish();
          const prior = pieces[pieces.length - 1]; if (prior && prior.run === run && prior.font === font) prior.text += character; else pieces.push({ run, text: character, font, size, offset: used }); used += width; maxSize = Math.max(maxSize, size);
        }
      }
      if (pieces.length || !lines.length) finish();
      this.top += Math.min(36, settings.before || 0);
      for (const line of lines) { const height = Math.max(line.size * 1.3, settings.lineHeight || 0); this.space(height); const shift = settings.align === 'center' ? (available - line.width) / 2 : settings.align === 'right' ? available - line.width : 0;
        for (const part of line.pieces) this.page.drawText(part.text, { x: this.margins.left + indent + shift + part.offset, y: this.size[1] - this.top - line.size, font: part.font, size: part.size, color: rgb(part.run.color) }); this.top += height; }
      this.top += Math.min(36, settings.after ?? 7);
    }
    async table(rows, widths) {
      const context = this.context, scale = this.width / widths.reduce((sum, value) => sum + value, 0), columns = widths.map(value => value * scale), offsets = [0]; for (const width of columns) offsets.push(offsets.at(-1) + width);
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) { const row = rows[rowIndex]; check(context);
        const cells = row.map(cell => ({ ...cell, lines: wrap(cell.text, fontFor(cell, context), 10, Math.max(8, offsets[cell.col + cell.span] - offsets[cell.col] - 8), context) })); const lineCount = Math.max(1, ...cells.map(cell => cell.lines.length)); let start = 0;
        while (start < lineCount) { const remaining = this.size[1] - this.margins.bottom - this.top; if (remaining < 21) this.next(); const count = Math.min(lineCount - start, Math.max(1, Math.floor((this.size[1] - this.margins.bottom - this.top - 8) / 13))), height = count * 13 + 8; this.space(height);
          for (const cell of cells) { const x = this.margins.left + offsets[cell.col], width = offsets[cell.col + cell.span] - offsets[cell.col]; this.page.drawRectangle({ x, y: this.size[1] - this.top - height, width, height, color: rgb(cell.fill, 'FFFFFF'), borderColor: rgb('B6BDC8'), borderWidth: 0.5 }); for (let index = 0; index < count && start + index < cell.lines.length; index++) paint(this.page, cell.lines[start + index], { x: x + 4, y: this.size[1] - this.top - 14 - index * 13, size: 10, font: fontFor(cell, context), color: rgb(cell.color) }, context); }
          this.top += height; start += count;
        }
        if (rowIndex % 10 === 0) await yieldControl(context);
      } this.top += 8;
    }
    drawImage(embedded, requestedWidth, requestedHeight) { const factor = Math.min(1, this.width / requestedWidth, this.capacity / requestedHeight), width = requestedWidth * factor, height = requestedHeight * factor; this.space(height + 6); this.page.drawImage(embedded, { x: this.margins.left, y: this.size[1] - this.top - height, width, height }); this.top += height + 6; }
  }
  /** Hidden text (w:vanish), set on the run itself or through its styles. */
  async function hiddenText(context) {
    const styles = new Map(), resolved = new Map();
    for (const style of descendants(await context.pkg.xml('word/styles.xml'), 'style')) styles.set(attr(style, 'styleId'), style);
    function hiddenStyle(id, depth = 0) {
      if (!id || depth > 20 || !styles.has(id)) return false; if (resolved.has(id)) return resolved.get(id);
      const style = styles.get(id), own = first(first(style, 'rPr'), 'vanish'), value = own ? on(own) : hiddenStyle(attr(first(style, 'basedOn'), 'val'), depth + 1); resolved.set(id, value); return value;
    }
    function hiddenRun(run) {
      const style = first(run, 'rPr'), own = first(style, 'vanish'); if (own) return on(own); let paragraph = run.parentNode; while (paragraph && paragraph.localName !== 'p') paragraph = paragraph.parentNode;
      // Character and paragraph styles toggle each other, as in Word.
      return hiddenStyle(attr(first(style, 'rStyle'), 'val')) !== hiddenStyle(attr(first(first(paragraph, 'pPr'), 'pStyle'), 'val'));
    }
    // A text box sits inside a run, so an outer hidden run hides it as well.
    return node => { for (let item = node; item && item.localName !== 'body'; item = item.parentNode) if (item.localName === 'r' && hiddenRun(item)) return true; return false; };
  }
  /** Word stores a text box twice: for new versions (Choice) and for old ones (Fallback).
      Keep the first copy with content, or its text and pictures come out twice. */
  function singleCopies(root) {
    for (const node of descendants(root, 'AlternateContent')) {
      const copies = Array.from(node.children), kept = copies.find(copy => find(copy, 'r') || find(copy, 't'));
      if (kept) for (const copy of copies) if (copy !== kept) copy.remove();
    }
  }
  async function docx(context) {
    const root = await context.pkg.xml('word/document.xml', true), body = find(root, 'body'); ensure(body, context); singleCopies(body); const relations = await context.pkg.relationships('word/document.xml');
    context.fonts = await fonts(context, text(body)); const section = descendants(body, 'sectPr').at(-1), sizeNode = find(section, 'pgSz'), margins = find(section, 'pgMar'); const size = pageSize([number(sizeNode, 'w', 11906) / 20, number(sizeNode, 'h', 16838) / 20], context.options, context);
    const edges = { left: number(margins, 'left', 1080) / 20, right: number(margins, 'right', 1080) / 20, top: number(margins, 'top', 1080) / 20, bottom: number(margins, 'bottom', 1080) / 20 }; ensure(Object.values(edges).every(value => value >= 0) && edges.left + edges.right < size[0] - 36 && edges.top + edges.bottom < size[1] - 36, context, 'paper');
    const flow = new Flow(context, size, edges), blocks = Array.from(body.children); let supported = 0;
    const hidden = await hiddenText(context);
    const cellText = node => { let value = '', skipped = 0; for (const item of descendants(node, 't')) if (hidden(item)) skipped++; else value += item.textContent || ''; if (skipped) omit(context, 'omittedText', skipped); return value; };
    async function paragraph(node) {
      const properties = first(node, 'pPr'), spacing = find(properties, 'spacing'), align = attr(find(properties, 'jc'), 'val'), indent = number(find(properties, 'ind'), 'left', 0) / 20; if (on(find(properties, 'pageBreakBefore')) && flow.top > edges.top) flow.next();
      const all = descendants(node, 'r'), visible = all.filter(run => !hidden(run)), skipped = all.filter(run => !visible.includes(run) && Array.from(run.children).some(child => child.localName !== 'rPr')).length;
      if (skipped) { omit(context, 'omittedText', skipped); if (!visible.length) return; }
      const runs = []; if (find(properties, 'numPr')) { runs.push({ text: '- ' }); warn(context, 'complex'); }
      for (const run of visible) {
        const style = first(run, 'rPr'), format = { size: number(find(style, 'sz'), 'val', 22) / 2, bold: on(find(style, 'b')), italic: on(find(style, 'i')), color: attr(find(style, 'color'), 'val') };
        for (const child of run.children) {
          if (child.localName === 't') runs.push({ ...format, text: safeText(child.textContent, context) });
          else if (child.localName === 'tab') runs.push({ ...format, text: '    ' });
          else if (child.localName === 'br') { if (attr(child, 'type') === 'page') { if (runs.length) { flow.paragraph(runs, { after: 0 }); runs.length = 0; } flow.next(); } else runs.push({ ...format, text: '\n' }); }
          else if (child.localName === 'drawing' || child.localName === 'pict') { if (runs.length) { flow.paragraph(runs, { after: 4 }); runs.length = 0; }
            // The runs inside a text box print its text and pictures themselves. What they cannot print still needs the note below.
            const boxes = descendants(child, 'txbxContent'), own = name => descendants(child, name).find(item => !boxes.some(box => descendants(box, name).includes(item))), blip = own('blip');
            const lost = own('imagedata') || find(child, 'object') || descendants(child, 'textpath').some(path => attr(path, 'string')) || descendants(child, 'fill').some(fill => relationId(fill) && attr(fill, 'type') !== 'pattern');
            if (boxes.length && !blip && !lost) continue;
            const relation = relations.get(attr(blip, 'embed')), embedded = await image(context, relation?.path); if (embedded) { const extent = find(child, 'extent'); flow.drawImage(embedded, number(extent, 'cx', embedded.width * EMU * 0.75) / EMU, number(extent, 'cy', embedded.height * EMU * 0.75) / EMU); supported++; } }
        }
      }
      flow.paragraph(runs, { align, indent, before: number(spacing, 'before', 0) / 20, after: number(spacing, 'after', 140) / 20 }); supported++;
    }
    for (let index = 0; index < blocks.length; index++) {
      const block = blocks[index]; check(context);
      if (block.localName === 'p') await paragraph(block);
      else if (block.localName === 'tbl') {
        const rows = [], grid = local(first(block, 'tblGrid'), 'gridCol').map(column => Math.max(1, number(column, 'w', 1440) / 20)); let columns = grid.length;
        for (const row of local(block, 'tr')) { let col = 0; const cells = [], before = context.omitted.get('omittedText')?.count || 0; for (const cell of local(row, 'tc')) { const span = Math.max(1, Math.min(100, number(find(first(cell, 'tcPr'), 'gridSpan'), 'val', 1))); cells.push({ col, span, text: safeText(local(cell, 'p').map(cellText).join('\n'), context), fill: attr(find(first(cell, 'tcPr'), 'shd'), 'fill') }); col += span; if (find(cell, 'vMerge') || find(cell, 'drawing') || find(cell, 'tbl')) warn(context, 'complex'); } if ((context.omitted.get('omittedText')?.count || 0) > before && cells.every(cell => !cell.text.trim())) continue; columns = Math.max(columns, col); rows.push(cells); }
        ensure(columns <= 100 && rows.length <= 10000, context, 'limit'); while (grid.length < columns) grid.push(72); if (columns && rows.length) await flow.table(rows, grid); supported++;
      } else if (block.localName !== 'sectPr') warn(context, 'complex');
      report(context, index + 1, blocks.length); if (index % 10 === 0) await yieldControl(context);
    } ensureContent(supported, context);
  }
  function cellAddress(value) { const match = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(String(value)); if (!match) return null; let column = 0; for (const character of match[1].toUpperCase()) column = column * 26 + character.charCodeAt(0) - 64; return { col: column - 1, row: Number(match[2]) - 1 }; }
  function columnName(index) { let result = ''; for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result; return result; }
  function spreadsheetValue(cell, shared, styles, date1904, context) {
    const type = attr(cell, 't'), raw = first(cell, 'v')?.textContent ?? '', formula = first(cell, 'f'); let value = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? text(first(cell, 'is')) : type === 'b' ? raw === '1' ? 'TRUE' : 'FALSE' : raw;
    if (formula && !first(cell, 'v')) { value = '=' + formula.textContent; warn(context, 'formula'); }
    const style = styles[Number(attr(cell, 's', '0'))] || {}, numeric = Number(value); if (!type && value !== '' && Number.isFinite(numeric)) {
      if (style.date) { const serial = numeric + (date1904 ? 1462 : 0), date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000); if (Number.isFinite(date.getTime())) value = date.toISOString().slice(0, 10); }
      else if (style.percent) value = (numeric * 100).toFixed(style.decimals || 0) + '%';
      else if (style.decimals != null) value = numeric.toLocaleString('en-US', { useGrouping: !!style.grouping, minimumFractionDigits: style.decimals, maximumFractionDigits: style.decimals });
    } if (value !== '' && (style.hide === 'all' || style.hide === 'number' && (!type || type === 'n'))) { omit(context, 'omittedCells'); value = ''; } return { text: safeText(value, context), number: (!type || type === 'n') && raw !== '' && Number.isFinite(Number(raw)), ...style };
  }
  /** Numbers and dates without an alignment of their own go to the right, as in Excel. */
  const sideOf = cell => cell.align && cell.align !== 'general' ? cell.align : cell.number ? 'right' : '';
  /* Excel counts column widths in digits of the workbook's own default font.
   * Pixels per digit at 9, 10, 11, 12 and 14 points, measured in Excel 16. */
  const DIGITS = [
    [/^(?:新細明體|PMingLiU|Times New Roman)/i, [6, 6, 7, 8, 9]],
    [/^(?:細明體|MingLiU|標楷體|DFKai-SB)/i, [6, 7, 8, 8, 10]],
    [/^(?:微軟正黑體|Microsoft JhengHei)/i, [7, 8, 9, 9, 11]],
    [/^(?:Arial$|Yu Gothic|游ゴシック|Cambria)/i, [7, 7, 8, 9, 11]],
    [/^Verdana/i, [8, 8, 10, 10, 12]],
    [/^/, [6, 7, 7, 8, 10]] // Calibri, Aptos Narrow and fonts not measured.
  ];
  function digitWidth(root, fontNodes) {
    const font = fontNodes[number(first(first(root, 'cellStyleXfs'), 'xf'), 'fontId', 0)], size = Math.max(1, Math.min(96, number(first(font, 'sz'), 'val', 11))), name = attr(first(font, 'name'), 'val'), row = DIGITS.find(([pattern]) => pattern.test(name))[1], at = [9, 10, 11, 12, 14].indexOf(size);
    return at < 0 ? Math.max(1, Math.round(size * row[3] / 12)) : row[at];
  }
  async function spreadsheetStyles(context) {
    const root = await context.pkg.xml('xl/styles.xml'); if (!root) return [{}]; const custom = new Map(local(first(root, 'numFmts'), 'numFmt').map(node => [number(node, 'numFmtId', 0), attr(node, 'formatCode')]));
    const fontNodes = local(first(root, 'fonts'), 'font'), fills = local(first(root, 'fills'), 'fill'), borders = local(first(root, 'borders'), 'border');
    const edges = node => { const result = {}; for (const side of ['left', 'right', 'top', 'bottom']) { const edge = first(node, side), kind = attr(edge, 'style'); if (kind && kind !== 'none') result[side] = { color: attr(first(edge, 'color'), 'rgb').slice(-6) || '000000', width: /^(?:medium|double)/.test(kind) ? 1.5 : kind === 'thick' ? 2.25 : kind === 'hair' ? 0.35 : 0.75 }; } return result; };
    const styles = local(first(root, 'cellXfs'), 'xf').map(node => { const id = number(node, 'numFmtId', 0), format = custom.get(id) || '', stripped = format.replace(/"[^"]*"|\[[^\]]*\]/g, ''), font = fontNodes[number(node, 'fontId', 0)], fill = fills[number(node, 'fillId', 0)]; const decimal = stripped.match(/0\.([0#]+)/); return { bold: !!first(font, 'b'), italic: !!first(font, 'i'), color: attr(first(font, 'color'), 'rgb').slice(-6), fill: attr(find(fill, 'fgColor'), 'rgb').slice(-6), date: id >= 14 && id <= 22 || /[yd]/i.test(stripped), percent: [9, 10].includes(id) || stripped.includes('%'), decimals: decimal ? Math.min(8, decimal[1].length) : id === 2 || id === 4 || id === 10 ? 2 : [1, 3, 9].includes(id) ? 0 : undefined, hide: /^\s*;\s*;\s*;\s*$/.test(format) ? 'all' : /^\s*;\s*;\s*$/.test(format) ? 'number' : '', grouping: stripped.includes(',') || [3, 4].includes(id), align: attr(first(node, 'alignment'), 'horizontal'), valign: attr(first(node, 'alignment'), 'vertical', 'bottom'), wraps: ['1', 'true'].includes(attr(first(node, 'alignment'), 'wrapText')), size: Math.max(1, Math.min(96, number(first(font, 'sz'), 'val', 11))), underline: !!first(font, 'u') && attr(first(font, 'u'), 'val') !== 'none', edges: edges(borders[number(node, 'borderId', 0)]) }; });
    styles.digit = digitWidth(root, fontNodes); return styles;
  }
  /** The print areas of one worksheet, or null without one. Zero-based, inclusive. */
  function printAreas(workbook, index, context) {
    const name = local(first(workbook, 'definedNames'), 'definedName').find(node => attr(node, 'name').toLowerCase() === '_xlnm.print_area' && Number(attr(node, 'localSheetId', '-1')) === index);
    if (!name) return null; const areas = [];
    for (const part of name.textContent.match(/(?:'(?:[^']|'')*'|[^,'])+/g) || []) {
      const range = part.trim().replace(/^(?:'(?:[^']|'')*'|[^!']*)!/, '').replace(/\$/g, ''), [from, to = from] = range.split(':');
      const ends = [from, to].map(value => /^([A-Z]{1,3})?(\d+)?$/i.exec(value || '-')); if (!ends[0] || !ends[1] || !from || !to || !ends[0][1] !== !ends[1][1] || !ends[0][2] !== !ends[1][2]) { warn(context, 'printArea'); return null; }
      const column = value => cellAddress(value + '1').col, cols = ends[0][1] ? ends.map(end => column(end[1])) : [0, Infinity], rows = ends[0][2] ? ends.map(end => Number(end[2]) - 1) : [0, Infinity];
      areas.push({ left: Math.min(...cols), right: Math.max(...cols), top: Math.min(...rows), bottom: Math.max(...rows) });
    }
    return areas.length ? areas : null;
  }
  /** Rows and columns that Excel does not show, including grouped and filtered ones. */
  function hiddenGrid(root) {
    const columns = new Set(), rows = new Map(), otherRows = ['1', 'true'].includes(attr(first(root, 'sheetFormatPr'), 'zeroHeight')); let next = 1;
    const set = value => ['1', 'true'].includes(value);
    for (const node of descendants(first(root, 'cols'), 'col')) if (set(attr(node, 'hidden')) || attr(node, 'width') !== '' && number(node, 'width', 1) === 0) for (let col = number(node, 'min', 1) - 1; col < Math.min(100, number(node, 'max', 1)); col++) columns.add(col);
    for (const row of local(first(root, 'sheetData'), 'row')) { const index = number(row, 'r', next); next = index + 1; rows.set(index - 1, set(attr(row, 'hidden')) || attr(row, 'ht') !== '' && number(row, 'ht', 1) === 0); }
    return { column: col => columns.has(col), row: row => rows.has(row) ? rows.get(row) : otherRows };
  }
  /** Keep the visible part of one area, renumbered without gaps. */
  function visibleGrid(cells, merges, area, hidden) {
    const inside = (row, col) => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right; let maxCol = -1, maxRow = -1, minCol = Infinity, minRow = Infinity;
    const include = (row, col) => { maxCol = Math.max(maxCol, col); maxRow = Math.max(maxRow, row); minCol = Math.min(minCol, col); minRow = Math.min(minRow, row); };
    const covering = merges.filter(({ from }) => inside(from.row, from.col));
    for (const { row, col } of cells.values()) if (inside(row, col) && !hidden.row(row) && !hidden.column(col)) include(row, col);
    for (const { from, to } of covering) if (cells.has(from.row + ':' + from.col) || maxCol >= 0) include(Math.min(area.bottom, to.row), Math.min(area.right, to.col));
    if (maxCol < 0) return null; for (const { from } of covering) if (cells.has(from.row + ':' + from.col)) include(from.row, from.col);
    const list = (start, end, skip) => { const result = []; for (let index = start; index <= end; index++) if (!skip(index)) result.push(index); return result; };
    const cols = list(minCol, maxCol, hidden.column), rows = list(minRow, maxRow, hidden.row), colAt = new Map(cols.map((col, index) => [col, index])), rowAt = new Map(rows.map((row, index) => [row, index])); if (!cols.length || !rows.length) return null;
    const result = { cells: new Map(), merges: [], cols, rows, minCol: 0, minRow: 0, maxCol: cols.length - 1, maxRow: rows.length - 1 }, place = (row, col, cell) => result.cells.set(row + ':' + col, cell.value);
    for (const cell of cells.values()) if (inside(cell.row, cell.col) && rowAt.has(cell.row) && colAt.has(cell.col)) place(rowAt.get(cell.row), colAt.get(cell.col), cell);
    // A merged cell stays visible while any part of it is, also when its first row or column is hidden.
    for (const { from, to } of covering) { const across = list(from.col, Math.min(to.col, maxCol), col => !colAt.has(col)), down = list(from.row, Math.min(to.row, maxRow), row => !rowAt.has(row)); if (!across.length || !down.length) continue;
      const start = { row: rowAt.get(down[0]), col: colAt.get(across[0]) }, anchor = cells.get(from.row + ':' + from.col); result.merges.push({ from: start, to: { row: rowAt.get(down.at(-1)), col: colAt.get(across.at(-1)) } }); if (anchor) place(start.row, start.col, anchor); }
    return result;
  }
  const PAPERS = { 1: [612, 792], 5: [612, 1008], 8: [841.89, 1190.55], 9: [595.28, 841.89], 11: [419.53, 595.28] };
  /** Print settings of a sheet set to fit one page across, or null. Without that
   * setting the sheet keeps the plain table layout. */
  async function printSettings(workbook, index, root, path, context) {
    const yes = value => ['1', 'true'].includes(value), setup = first(root, 'pageSetup');
    if (!yes(attr(find(first(root, 'sheetPr'), 'pageSetUpPr'), 'fitToPage')) || number(setup, 'fitToWidth', 1) !== 1) return null;
    const paper = number(setup, 'paperSize', 9), edge = first(root, 'pageMargins'), inch = (name, fallback) => 72 * Math.max(0, Math.min(5, number(edge, name, fallback))), marks = first(root, 'headerFooter'), choices = first(root, 'printOptions'), text = {};
    if (!PAPERS[paper]) warn(context, 'sheetPaper');
    for (const name of ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter']) text[name] = safeText(first(marks, name)?.textContent, context);
    const titles = local(first(workbook, 'definedNames'), 'definedName').find(node => attr(node, 'name').toLowerCase() === '_xlnm.print_titles' && Number(attr(node, 'localSheetId', '-1')) === index), repeated = /(?:^|[!,])\$?(\d+):\$?(\d+)\s*(?:,|$)/.exec(titles?.textContent || '');
    // Only web and mail addresses become PDF links. Nothing is opened or fetched.
    const targets = new Map(), links = new Map(), slash = path.lastIndexOf('/'), nodes = descendants(first(root, 'hyperlinks'), 'hyperlink');
    if (nodes.length) for (const relation of descendants(await context.pkg.xml(path.slice(0, slash + 1) + '_rels/' + path.slice(slash + 1) + '.rels'), 'Relationship')) { try { const url = new URL(attr(relation, 'Target')); if (['http:', 'https:', 'mailto:'].includes(url.protocol)) targets.set(attr(relation, 'Id'), url.href.replace(/[()\\]/g, mark => '%' + mark.charCodeAt(0).toString(16))); } catch (_) { /* Not an address. */ } }
    for (const node of nodes) { const at = cellAddress(attr(node, 'ref').split(':')[0]), target = targets.get(relationId(node)); if (at && target) links.set(at.row + ':' + at.col, target); }
    return { size: (PAPERS[paper] || PAPERS[9]).slice(0).sort((a, b) => attr(setup, 'orientation') === 'landscape' ? b - a : a - b), pagesDown: Math.max(0, number(setup, 'fitToHeight', 1)), titles: repeated ? [Number(repeated[1]) - 1, Number(repeated[2]) - 1] : null, grid: yes(attr(choices, 'gridLines')), centered: yes(attr(choices, 'horizontalCentered')), links,
      margins: { left: inch('left', 0.7), right: inch('right', 0.7), top: inch('top', 0.75), bottom: inch('bottom', 0.75), header: inch('header', 0.3), footer: inch('footer', 0.3), text, first: yes(attr(marks, 'differentFirst')), even: yes(attr(marks, 'differentOddEven')), scaled: attr(marks, 'scaleWithDoc', '1') !== '0' } };
  }
  /** Measures the way paint draws: Latin in Helvetica, the rest in the CJK font. */
  function ruler(font, context) {
    if (!context.fonts.cjk || font !== context.fonts.cjk) return font;
    if (!context.ruler) { const known = new Map(), width = character => { if (!known.has(character)) { let used = context.fonts.normal; try { used.encodeText(character); } catch (_) { used = font; } known.set(character, used.widthOfTextAtSize(character, 1)); } return known.get(character); };
      context.ruler = { getCharacterSet: () => font.getCharacterSet(), widthOfTextAtSize: (value, size) => Array.from(value).reduce((sum, character) => sum + width(character), 0) * size }; }
    return context.ruler;
  }
  /** Lay a sheet out at full size, then scale it onto its own paper. */
  async function printSheet(sheet, styles, printed, context) {
    const { print } = sheet, size = pageSize(print.size, context.options, context), { margins } = print, usable = size[0] - margins.left - margins.right, tall = size[1] - margins.top - margins.bottom; ensure(usable > 36 && tall > 36, context, 'paper');
    const format = first(sheet.root, 'sheetFormatPr'), digit = styles.digit || 7, unit = digit * 0.75, usual = Math.ceil((digit * number(format, 'baseColWidth', 8) + 5) / 8) * 8 / digit, widths = sheet.cols.map(() => unit * number(format, 'defaultColWidth', usual)), heights = sheet.rows.map(() => number(format, 'defaultRowHeight', 15)), colAt = new Map(sheet.cols.map((col, index) => [col, index])), rowAt = new Map(sheet.rows.map((row, index) => [row, index])), looks = new Map(), lead = 1.25, pad = 2.5;
    for (const node of descendants(first(sheet.root, 'cols'), 'col')) for (let col = number(node, 'min', 1) - 1; col < Math.min(100, number(node, 'max', 1)); col++) if (colAt.has(col)) widths[colAt.get(col)] = unit * Math.min(255, number(node, 'width', usual));
    for (const row of local(first(sheet.root, 'sheetData'), 'row')) { const index = rowAt.get(number(row, 'r', 1) - 1); if (index == null) continue; heights[index] = Math.min(409, number(row, 'ht', heights[index])); for (const cell of local(row, 'c')) { const at = cellAddress(attr(cell, 'r')); if (at && colAt.has(at.col)) looks.set(index + ':' + colAt.get(at.col), styles[number(cell, 's', 0)] || {}); } }
    const x = [0]; for (const width of widths) x.push(x.at(-1) + width);
    const merged = new Map(); for (const merge of sheet.merges) for (let row = merge.from.row; row <= merge.to.row; row++) for (let col = merge.from.col; col <= merge.to.col; col++) merged.set(row + ':' + col, merge);
    const blocks = [];
    for (const [key, cell] of sheet.cells) {
      if (!cell.text) continue; const [row, col] = key.split(':').map(Number), merge = merged.get(key), size = cell.size || 11, font = fontFor(cell, context), rule = ruler(font, context); let end = merge ? merge.to.col : col;
      // Text that does not wrap runs over the empty cells on its right, as on screen.
      if (!merge && !cell.wraps && (!cell.align || cell.align === 'left' || cell.align === 'general')) { const need = Math.max(...cell.text.split(/\r\n?|\n/).map(line => rule.widthOfTextAtSize(printable(line, rule, context), size))) + pad * 2; while (end < sheet.maxCol && x[end + 1] - x[col] < need && !merged.has(row + ':' + (end + 1)) && !sheet.cells.get(row + ':' + (end + 1))?.text) end++; }
      const width = x[end + 1] - x[col], lines = breakLines(cell.text, rule, size, Math.max(size, width - pad * 2), context), required = lines.length * size * lead + 2, last = merge ? merge.to.row : row, have = heights.slice(row, last + 1).reduce((sum, height) => sum + height, 0);
      if (have < required) heights[last] += required - have; blocks.push({ row, last, col, width, cell, lines, size, font, rule, side: !merge && end > col ? cell.align : sideOf(cell) });
    }
    await yieldControl(context);
    const span = (from, to) => heights.slice(from, to + 1).reduce((sum, height) => sum + height, 0), titles = print.titles ? sheet.rows.map((row, index) => row >= print.titles[0] && row <= print.titles[1] ? index : -1).filter(index => index >= 0) : [], titleHeight = titles.reduce((sum, row) => sum + heights[row], 0);
    const paginate = scale => { const pages = [], room = tall / scale;
      for (let from = sheet.minRow; from <= sheet.maxRow;) { const again = titles.length && from > titles.at(-1) ? titles : [], limit = room - (again.length ? titleHeight : 0) + 0.01; let to = from, used = heights[from]; if (used > limit) return null; while (to < sheet.maxRow && used + heights[to + 1] <= limit) used += heights[++to];
        // Keep a merged cell on one page.
        for (let cut = true; cut && to < sheet.maxRow;) { cut = false; for (const merge of sheet.merges) if (merge.from.row <= to && merge.to.row > to) { if (merge.from.row <= from) return null; to = merge.from.row - 1; cut = true; } }
        pages.push({ from, to, again }); from = to + 1; } return pages; };
    let scale = Math.min(1, usable / x.at(-1)), pages = paginate(scale); while (scale > 0.1 && (!pages || print.pagesDown && pages.length > print.pagesDown)) { scale = Math.max(0.1, scale * 0.97); pages = paginate(scale); } ensure(pages, context, 'limit');
    const start = margins.left + (print.centered ? (usable - x.at(-1) * scale) / 2 : 0);
    for (const part of pages) {
      const page = addPage(context, size), top = new Map(); let down = 0; for (const row of [...part.again, ...Array.from({ length: part.to - part.from + 1 }, (_, index) => part.from + index)]) { top.set(row, down); down += heights[row]; }
      const left = value => start + value * scale, level = value => size[1] - margins.top - value * scale;
      for (const row of top.keys()) for (let col = 0; col <= sheet.maxCol; col++) { const merge = merged.get(row + ':' + col), look = looks.get(merge ? merge.from.row + ':' + merge.from.col : row + ':' + col); if (look?.fill) page.drawRectangle({ x: left(x[col]), y: level(top.get(row) + heights[row]), width: widths[col] * scale, height: heights[row] * scale, color: rgb(look.fill, 'FFFFFF') }); }
      for (const row of top.keys()) for (let col = 0; col <= sheet.maxCol; col++) {
        const merge = merged.get(row + ':' + col), edges = looks.get(row + ':' + col)?.edges || {}, grid = print.grid ? { color: 'BFBFBF', width: 0.5 } : null, above = top.get(row), below = above + heights[row];
        for (const [side, ends, inner] of [['left', [[x[col], above], [x[col], below]], merge && col > merge.from.col], ['right', [[x[col + 1], above], [x[col + 1], below]], merge && col < merge.to.col], ['top', [[x[col], above], [x[col + 1], above]], merge && row > merge.from.row], ['bottom', [[x[col], below], [x[col + 1], below]], merge && row < merge.to.row]]) { const edge = edges[side] || grid; if (edge && !inner) page.drawLine({ start: { x: left(ends[0][0]), y: level(ends[0][1]) }, end: { x: left(ends[1][0]), y: level(ends[1][1]) }, thickness: Math.max(0.2, edge.width * scale), color: rgb(edge.color, '000000') }); }
      }
      for (const block of blocks) {
        if (!top.has(block.row)) continue; const { cell, lines, font, rule, side } = block, height = span(block.row, block.last), content = lines.length * block.size * lead, offset = cell.valign === 'top' ? 1 : cell.valign === 'bottom' ? height - content - 1 : (height - content) / 2, points = block.size * scale;
        lines.forEach((line, index) => { const measured = rule.widthOfTextAtSize(line, block.size), room = block.width - pad * 2, shift = side === 'right' ? room - measured : side === 'center' ? (room - measured) / 2 : 0, at = left(x[block.col] + pad + shift), base = level(top.get(block.row) + offset + block.size * (1 + index * lead)), color = rgb(cell.color, '000000');
          paint(page, line, { x: at, y: base, size: points, font, color }, context); if (cell.underline && line) page.drawLine({ start: { x: at, y: base - points * 0.12 }, end: { x: at + measured * scale, y: base - points * 0.12 }, thickness: Math.max(0.2, points * 0.05), color }); });
        const target = print.links.get(sheet.rows[block.row] + ':' + sheet.cols[block.col]); if (target) { const above = level(top.get(block.row)), { context: objects } = context.pdf; page.node.addAnnot(objects.register(objects.obj({ Type: 'Annot', Subtype: 'Link', Rect: [left(x[block.col]), above - height * scale, left(x[block.col] + block.width), above], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: global.PDFLib.PDFString.of(target) } }))); }
      }
      printed.push({ page, size, margins, scale, name: sheet.name, first: part === pages[0] }); await yieldControl(context);
    }
  }
  /** Headers and footers, once the number of pages is known. */
  function printMargins(printed, context) {
    const all = context.pdf.getPages(), numbers = new Map(all.map((page, index) => [page, index + 1])), file = String(context.fileName || '');
    for (const { page, size, margins, scale, name, first: opening } of printed) for (const kind of ['Header', 'Footer']) {
      const current = numbers.get(page), source = margins.text[(margins.first && opening ? 'first' : margins.even && current % 2 === 0 ? 'even' : 'odd') + kind]; if (!source) continue;
      const parts = { L: '', C: '', R: '' }, values = { P: current, N: all.length, A: name, F: file, D: new Date().toLocaleDateString('sv'), '&': '&' }; let side = 'C';
      for (const [, font, points, color, code, plain] of source.matchAll(/&(?:("[^"]*")|(\d+)|K(\w{6}|\d\d[+-]\d{3})|(.))|([^&]+)/gs)) { if (plain) parts[side] += plain; else if (code && 'LCR'.includes(code)) side = code; else if (code && code in values) parts[side] += values[code]; }
      const points = Math.max(6, 10 * (margins.scaled ? scale : 1));
      for (const [place, value] of Object.entries(parts)) value.trim().split(/\r\n?|\n/).forEach((line, index, lines) => { if (!line) return; const font = fontFor({ text: line }, context), rule = ruler(font, context), shown = printable(line, rule, context), width = rule.widthOfTextAtSize(shown, points), x = place === 'L' ? margins.left : place === 'R' ? size[0] - margins.right - width : (margins.left + size[0] - margins.right - width) / 2;
        paint(page, shown, { x, y: kind === 'Header' ? size[1] - margins.header - points * (1 + index * 1.25) : margins.footer + points * (0.2 + (lines.length - 1 - index) * 1.25), size: points, font, color: rgb('000000') }, context); });
    }
  }
  async function xlsx(context) {
    const workbook = await context.pkg.xml('xl/workbook.xml', true), relations = await context.pkg.relationships('xl/workbook.xml'), sharedRoot = await context.pkg.xml('xl/sharedStrings.xml'), shared = local(sharedRoot, 'si').map(text), styles = await spreadsheetStyles(context), sheetNodes = local(first(workbook, 'sheets'), 'sheet'); ensure(sheetNodes.length && sheetNodes.length <= 100, context, 'limit');
    const sheets = []; let cellCount = 0, fullText = ''; const date1904 = ['1', 'true'].includes(attr(first(workbook, 'workbookPr'), 'date1904'));
    for (const [sheetIndex, sheet] of sheetNodes.entries()) {
      check(context); if (/^(?:hidden|veryHidden)$/i.test(attr(sheet, 'state'))) { omit(context, 'omittedSheets'); continue; }
      const relation = relations.get(attr(sheet, 'id')), root = relation && await context.pkg.xml(relation.path); if (!root || root.localName !== 'worksheet') { warn(context, 'complex'); continue; }
      const hidden = hiddenGrid(root), printed = printAreas(workbook, sheetIndex, context), areas = printed || [{ left: 0, right: Infinity, top: 0, bottom: Infinity }], cells = new Map(), merges = [], skippedCols = new Set(), skippedRows = new Set(); let outside = 0;
      const within = (row, col) => areas.some(area => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right);
      for (const node of descendants(root, 'mergeCell')) { const [from, to] = attr(node, 'ref').split(':').map(cellAddress); if (!from || !to) continue; ensure(to.col >= from.col && to.row >= from.row && to.col < 100 && to.row < 10000, context, 'limit'); merges.push({ from, to }); }
      const mergeStarts = new Map(merges.map(merge => [merge.from.row + ':' + merge.from.col, merge])), partlyVisible = merge => { let col = merge.from.col, row = merge.from.row; while (col <= merge.to.col && hidden.column(col)) col++; while (row <= merge.to.row && hidden.row(row)) row++; return col <= merge.to.col && row <= merge.to.row; };
      for (const row of local(first(root, 'sheetData'), 'row')) for (const cell of local(row, 'c')) {
        const address = cellAddress(attr(cell, 'r')); if (!address) continue; ensure(address.col < 100 && address.row < 10000 && ++cellCount <= 50000, context, 'limit'); if (!first(cell, 'v') && !first(cell, 'f') && !first(cell, 'is')) continue;
        const key = address.row + ':' + address.col, merge = mergeStarts.get(key);
        if (!within(address.row, address.col)) { outside++; continue; }
        if (!(merge && partlyVisible(merge)) && (hidden.column(address.col) || hidden.row(address.row))) { if (hidden.column(address.col)) skippedCols.add(address.col); if (hidden.row(address.row)) skippedRows.add(address.row); continue; }
        const value = spreadsheetValue(cell, shared, styles, date1904, context); cells.set(key, { ...address, value }); fullText += value.text;
      }
      if (skippedCols.size) omit(context, 'omittedColumns', skippedCols.size); if (skippedRows.size) omit(context, 'omittedRows', skippedRows.size); if (outside) omit(context, 'omittedPrint', outside);
      const print = await printSettings(workbook, sheetIndex, root, relation.path, context); if (print) fullText += Object.values(print.margins.text).join('');
      for (const area of areas) { const grid = visibleGrid(cells, merges, area, hidden); if (grid) sheets.push({ name: attr(sheet, 'name', 'Sheet'), root, print, ...grid }); }
    }
    ensureContent(sheets.length, context); context.fonts = await fonts(context, fullText + sheets.map(sheet => sheet.name).join(''));
    const printed = [];
    for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
      if (sheets[sheetIndex].print) { await printSheet(sheets[sheetIndex], styles, printed, context); report(context, sheetIndex + 1, sheets.length); continue; }
      const sheet = sheets[sheetIndex], setup = find(sheet.root, 'pageSetup'), original = attr(setup, 'orientation') === 'landscape' ? [841.89, 595.28] : [595.28, 841.89], size = pageSize(original, context.options, context), margin = 30, usable = size[0] - margin * 2, font = context.fonts.normal;
      const widths = sheet.cols.map(() => 64), heights = sheet.rows.map(() => 21), colAt = new Map(sheet.cols.map((col, index) => [col, index])), rowAt = new Map(sheet.rows.map((row, index) => [row, index]));
      for (const node of descendants(first(sheet.root, 'cols'), 'col')) for (let col = number(node, 'min', 1) - 1; col < Math.min(100, number(node, 'max', 1)); col++) if (colAt.has(col)) widths[colAt.get(col)] = Math.min(300, Math.max(24, number(node, 'width', 12) * 5.25));
      for (const row of local(first(sheet.root, 'sheetData'), 'row')) { const index = rowAt.get(number(row, 'r', 1) - 1); if (index != null) heights[index] = Math.max(18, Math.min(400, number(row, 'ht', 21))); }
      const chunks = []; for (let start = sheet.minCol; start <= sheet.maxCol;) { let end = start, width = widths[start]; while (end < sheet.maxCol && width + widths[end + 1] <= usable) { end++; width += widths[end]; } let extended; do { extended = end; for (const merge of sheet.merges) if (merge.from.col <= end && merge.to.col > end && merge.from.col >= start) end = merge.to.col; } while (end !== extended); chunks.push({ start, end }); start = end + 1; }
      for (const chunk of chunks) {
        const total = widths.slice(chunk.start, chunk.end + 1).reduce((sum, value) => sum + value, 0), factor = Math.min(1, usable / total), x = [margin]; for (let col = chunk.start; col <= chunk.end; col++) x.push(x.at(-1) + widths[col] * factor);
        const sizeText = Math.max(6, Math.min(10, 10 * factor)), lineHeight = sizeText * 1.25;
        for (const [key, cell] of sheet.cells) { const [row, col] = key.split(':').map(Number); if (col < chunk.start || col > chunk.end) continue; const merge = sheet.merges.find(item => item.from.row === row && item.from.col === col), end = merge ? merge.to.col : col; const lines = wrap(cell.text, fontFor(cell, context), sizeText, Math.max(4, x[end - chunk.start + 1] - x[col - chunk.start] - 8), context); const required = lines.length * lineHeight + 8; if (!merge || merge.to.row === row) heights[row] = Math.max(heights[row], required); else { const sum = heights.slice(row, merge.to.row + 1).reduce((sum, height) => sum + height, 0); if (sum < required) heights[row] += required - sum; } }
        for (let firstRow = sheet.minRow; firstRow <= sheet.maxRow;) {
          let lastRow = firstRow, used = heights[firstRow]; const available = size[1] - margin * 2 - 42; ensure(used <= available, context, 'limit');
          while (lastRow < sheet.maxRow && used + heights[lastRow + 1] <= available) { lastRow++; used += heights[lastRow]; }
          let extended; do { extended = lastRow; for (const merge of sheet.merges) if (merge.from.row <= lastRow && merge.to.row > lastRow && merge.from.row >= firstRow) lastRow = merge.to.row; } while (lastRow !== extended);
          used = heights.slice(firstRow, lastRow + 1).reduce((sum, height) => sum + height, 0); ensure(used <= available, context, 'limit');
          const page = addPage(context, size), titleFont = fontFor({ text: sheet.name }, context), title = printable(sheet.name, titleFont, context); paint(page, title, { x: margin, y: size[1] - margin - 14, size: 12, font: titleFont, color: rgb('222222') }, context); const y = [margin + 42]; for (let row = firstRow; row <= lastRow; row++) y.push(y.at(-1) + heights[row]);
          for (let col = chunk.start; col <= chunk.end; col++) page.drawText(columnName(sheet.cols[col]), { x: x[col - chunk.start] + 4, y: size[1] - margin - 35, size: 8, font, color: rgb('5B6575') });
          for (let row = firstRow; row <= lastRow; row++) for (let col = chunk.start; col <= chunk.end; col++) {
            const merge = sheet.merges.find(item => row >= item.from.row && row <= item.to.row && col >= item.from.col && col <= item.to.col); if (merge && (row !== merge.from.row || col !== merge.from.col)) continue;
            const endCol = merge ? merge.to.col : col, endRow = merge ? merge.to.row : row, cell = sheet.cells.get(row + ':' + col) || {}, left = x[col - chunk.start], top = y[row - firstRow], width = x[endCol - chunk.start + 1] - left, height = y[endRow - firstRow + 1] - top;
            page.drawRectangle({ x: left, y: size[1] - top - height, width, height, color: rgb(cell.fill, 'FFFFFF'), borderColor: rgb('C3CAD4'), borderWidth: 0.45 }); const lines = wrap(cell.text || '', fontFor(cell, context), sizeText, Math.max(4, width - 8), context);
            for (let line = 0; line < lines.length; line++) { const measured = fontFor(cell, context).widthOfTextAtSize(lines[line], sizeText), side = sideOf(cell), shift = side === 'right' ? width - 8 - measured : side === 'center' ? (width - 8 - measured) / 2 : 0; paint(page, lines[line], { x: left + 4 + shift, y: size[1] - top - 4 - sizeText - line * lineHeight, size: sizeText, font: fontFor(cell, context), color: rgb(cell.color) }, context); }
          } firstRow = lastRow + 1; await yieldControl(context);
        }
      } report(context, sheetIndex + 1, sheets.length);
    }
    printMargins(printed, context);
  }
  const mix = (value, target, share) => Math.round(value + (target - value) * share);
  const luminance = hex => { const parts = [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4); return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]; };
  const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
  /** A solid colour. Theme colours keep their common lighter and darker variants. */
  function drawingColor(node, palette, fallback) {
    const source = first(node, 'srgbClr') || first(node, 'schemeClr') || first(node, 'sysClr'); if (!source) return fallback;
    const value = source.localName === 'schemeClr' ? palette[attr(source, 'val')] : source.localName === 'sysClr' ? attr(source, 'lastClr') : attr(source, 'val'); if (!/^[0-9a-f]{6}$/i.test(value || '')) return fallback;
    let parts = [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16));
    for (const change of source.children) { const amount = Math.max(0, Math.min(1, number(change, 'val', 100000) / 100000));
      if (change.localName === 'lumMod' || change.localName === 'shade') parts = parts.map(part => mix(0, part, amount)); else if (change.localName === 'lumOff') parts = parts.map(part => Math.min(255, Math.round(part + 255 * amount))); else if (change.localName === 'tint') parts = parts.map(part => mix(255, part, amount)); }
    return parts.map(part => part.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const PLACEHOLDERS = { ctrTitle: 'title', title: 'title', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum', hdr: 'hdr' };
  const placeholder = node => { for (const name of ['nvSpPr', 'nvPicPr', 'nvGraphicFramePr']) { const found = find(first(node, name), 'ph'); if (found) return found; } return null; };
  const kind = ph => PLACEHOLDERS[attr(ph, 'type', 'obj')] || 'body';
  /** The placeholder a slide or layout item takes its missing settings from. */
  function parentPlaceholder(root, ph) {
    if (!root || !ph) return null; const items = descendants(find(root, 'spTree'), 'sp').map(node => ({ node, ph: placeholder(node) })).filter(item => item.ph), index = attr(ph, 'idx'), type = attr(ph, 'type', 'obj');
    return (index && items.find(item => attr(item.ph, 'idx') === index && kind(item.ph) === kind(ph)) || items.find(item => attr(item.ph, 'type', 'obj') === type) || items.find(item => kind(item.ph) === kind(ph)))?.node || null;
  }
  const DEFAULT_TABLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';
  async function pptx(context) {
    const presentation = await context.pkg.xml('ppt/presentation.xml', true), relations = await context.pkg.relationships('ppt/presentation.xml'), slides = local(first(presentation, 'sldIdLst'), 'sldId'); ensure(slides.length && slides.length <= MAX_PAGES, context, 'limit');
    const slideSize = first(presentation, 'sldSz'), original = [number(slideSize, 'cx', 9144000) / EMU, number(slideSize, 'cy', 6858000) / EMU], size = pageSize(original, context.options, context), scale = Math.min(size[0] / original[0], size[1] / original[1]), offset = [(size[0] - original[0] * scale) / 2, (size[1] - original[1] * scale) / 2];
    const parts = new Map(), documents = []; let content = '';
    /** Slides share a few layouts and masters. Read each of them once. */
    async function part(path) { if (!parts.has(path)) parts.set(path, { root: await context.pkg.xml(path), rels: await context.pkg.relationships(path) }); return parts.get(path); }
    async function related(source, type) { const relation = source && Array.from(source.rels.values()).find(item => item.type.endsWith('/' + type)); return relation ? part(relation.path) : null; }
    for (const slide of slides) { const relation = relations.get(relationId(slide)); ensure(relation, context); const root = await context.pkg.xml(relation.path, true); if (['0', 'false'].includes(attr(root, 'show'))) { omit(context, 'omittedSlides'); continue; } content += text(root); documents.push({ root, rels: await context.pkg.relationships(relation.path) }); }
    ensureContent(documents.length, context); context.fonts = await fonts(context, content);
    async function themeColors(master, layout, slide) {
      const palette = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47' }, theme = await related(master, 'theme') || await part('ppt/theme/theme1.xml');
      for (const entry of Array.from(find(theme.root, 'clrScheme')?.children || [])) palette[entry.localName] = attr(first(entry, 'srgbClr'), 'val', attr(first(entry, 'sysClr'), 'lastClr', palette[entry.localName]));
      const override = [slide, layout].map(item => first(first(item?.root, 'clrMapOvr'), 'overrideClrMapping')).find(Boolean), map = override || first(master?.root, 'clrMap'), base = { ...palette };
      for (const [name, value] of Object.entries({ bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' })) palette[name] = base[attr(map, name, value)] || base[value]; return palette;
    }
    for (let index = 0; index < documents.length; index++) {
      const slide = documents[index], page = addPage(context, size), layout = await related(slide, 'slideLayout'), master = await related(layout, 'slideMaster'), palette = await themeColors(master, layout, slide);
      const owner = [slide, layout, master].find(item => first(first(item?.root, 'cSld'), 'bg')), ground = first(first(owner?.root, 'cSld'), 'bg'), background = drawingColor(first(first(ground, 'bgPr'), 'solidFill') || find(first(ground, 'bgPr'), 'gs') || first(ground, 'bgRef'), palette, 'FFFFFF'); page.drawRectangle({ x: 0, y: 0, width: size[0], height: size[1], color: rgb(background, 'FFFFFF') });
      const cover = first(first(ground, 'bgPr'), 'blipFill'), backdrop = cover && await image(context, owner.rels.get(attr(find(cover, 'blip'), 'embed'))?.path); if (backdrop) page.drawImage(backdrop, { x: offset[0], y: offset[1], width: original[0] * scale, height: original[1] * scale });
      // What lies under a text box so far. A picture has no single colour.
      const painted = [{ x: 0, y: 0, width: size[0], height: size[1], color: backdrop ? '' : background }], under = box => { const x = box.x + box.width / 2, y = box.y + box.height / 2; return painted.findLast(item => x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height)?.color ?? background; };
      const txStyles = first(master?.root, 'txStyles'), defaults = [first(presentation, 'defaultTextStyle'), first(txStyles, 'otherStyle')];
      /** The slide item first, then its layout and master placeholders. */
      function inherited(node) { const ph = placeholder(node); if (!ph) return { nodes: [node], styles: defaults }; const inLayout = parentPlaceholder(layout?.root, ph), inMaster = parentPlaceholder(master?.root, placeholder(inLayout) || ph), type = kind(ph); return { nodes: [node, inLayout, inMaster].filter(Boolean), styles: [first(txStyles, type === 'title' ? 'titleStyle' : type === 'body' ? 'bodyStyle' : 'otherStyle'), defaults[0]] }; }
      function geometry(node, group, nodes) {
        const transform = nodes.map(item => first(first(item, 'spPr'), 'xfrm') || first(item, 'xfrm')).find(item => first(item, 'off') && first(item, 'ext'));
        // Text without any stored position still has to appear.
        if (!transform) { warn(context, 'complex'); return text(node).trim() ? { x: size[0] * 0.05, y: size[1] * 0.05, width: size[0] * 0.9, height: size[1] * 0.9 } : null; } const off = first(transform, 'off'), ext = first(transform, 'ext'), own = nodes[0] === node && (first(first(node, 'spPr'), 'xfrm') || first(node, 'xfrm')) === transform, place = own ? group : { x: 0, y: 0, sx: 1, sy: 1 };
        if (number(transform, 'rot', 0) || attr(transform, 'flipH') === '1' || attr(transform, 'flipV') === '1') warn(context, 'complex'); return { x: (number(off, 'x', 0) / EMU * place.sx + place.x) * scale + offset[0], y: (number(off, 'y', 0) / EMU * place.sy + place.y) * scale + offset[1], width: number(ext, 'cx', 0) / EMU * place.sx * scale, height: number(ext, 'cy', 0) / EMU * place.sy * scale };
      }
      function paragraphs(body, styles, preset = {}) {
        const result = [], counters = [];
        for (const p of local(body, 'p')) {
          const properties = first(p, 'pPr'), level = Math.max(0, Math.min(8, number(properties, 'lvl', 0))), levels = styles.map(item => first(item, 'lvl' + (level + 1) + 'pPr')).filter(Boolean), runs = local(p, 'r'), style = first(runs[0], 'rPr'), sources = [style, first(properties, 'defRPr'), ...levels.map(item => first(item, 'defRPr'))].filter(Boolean);
          const value = safeText(Array.from(p.children).map(child => child.localName === 'r' || child.localName === 'fld' ? text(child) : child.localName === 'br' ? '\n' : '').join(''), context); if (!value) continue;
          const pick = (list, name, fallback) => { for (const item of list) { const found = attr(item, name); if (found !== '') return found; } return fallback; }, outline = [properties, ...levels].filter(Boolean), own = first(style, 'solidFill'), fill = own || sources.map(item => first(item, 'solidFill')).find(Boolean);
          const mark = outline.map(item => Array.from(item.children).find(child => ['buNone', 'buChar', 'buAutoNum', 'buBlip'].includes(child.localName))).find(Boolean), symbol = /wingdings|webdings|symbol/i.test(attr(outline.map(item => first(item, 'buFont')).find(Boolean), 'typeface')); counters.length = Math.min(counters.length, level + 1); let bullet = '';
          if (mark?.localName === 'buAutoNum') { counters[level] = (counters[level] ?? number(mark, 'startAt', 1) - 1) + 1; const scheme = attr(mark, 'type'), count = counters[level], sign = /^alpha/.test(scheme) ? String.fromCharCode((/Uc/.test(scheme) ? 65 : 97) + (count - 1) % 26) : String(count); bullet = (/ParenBoth$/.test(scheme) ? '(' : '') + sign + (/Paren/.test(scheme) ? ')' : '.'); } else counters.length = level;
          if (mark?.localName === 'buChar') { const char = attr(mark, 'char'); bullet = symbol || /[\uf000-\uf0ff]/.test(char) ? '\u2022' : char; } else if (mark?.localName === 'buBlip') bullet = '\u2022';
          const truth = name => ['1', 'true'].includes(pick(sources, name, preset[name] ? '1' : '0'));
          result.push({ text: value, bullet, size: Math.max(4, Math.min(96, Number(pick(sources, 'sz', 1800)) / 100 * scale)), bold: truth('b'), italic: truth('i'), color: drawingColor(own ? fill : preset.color ? null : fill, palette, preset.color || palette.tx1), align: pick(outline, 'algn', 'l'), margin: Number(pick(outline, 'marL', 0)) / EMU * scale, indent: Number(pick(outline, 'indent', 0)) / EMU * scale });
        } return result;
      }
      /** Wrap to the width and shrink until the text fits the height. */
      function fit(list, width, height, start = 1) {
        let factor = start, lines;
        for (let attempt = 0; attempt < 20; attempt++) {
          lines = list.flatMap(p => { const pointSize = Math.max(3, p.size * factor), margin = Math.min(width / 2, p.margin), hanging = p.bullet && p.indent < 0, inline = p.bullet && !hanging ? p.bullet + ' ' : ''; return wrap(inline + p.text, fontFor({ ...p, text: inline + p.text }, context), pointSize, Math.max(4, width - margin), context, true).map((value, at) => ({ ...p, text: value, size: pointSize, x: margin + (!at && !p.bullet ? Math.max(-margin, Math.min(0, p.indent)) : 0), space: width - margin, bullet: !at && hanging ? p.bullet : '', mark: Math.max(0, margin + p.indent) })); });
          if (lines.reduce((sum, line) => sum + line.size * 1.25, 0) <= height || factor <= 0.1) break; factor *= 0.85;
        }
        return { lines, factor, height: lines.reduce((sum, line) => sum + line.size * 1.25, 0) };
      }
      function drawLines(lines, x, top) {
        for (const part of lines) { const font = fontFor(part, context), settings = { y: size[1] - top - part.size, size: part.size, color: rgb(part.color) }, measured = font.widthOfTextAtSize(part.text, part.size), shift = part.align === 'ctr' ? Math.max(0, (part.space - measured) / 2) : part.align === 'r' ? Math.max(0, part.space - measured) : 0;
          if (part.bullet) { const markFont = fontFor({ ...part, text: part.bullet }, context); paint(page, printable(part.bullet, markFont, context), { ...settings, x: x + part.mark + shift, font: markFont }, context); }
          paint(page, printable(part.text, font, context), { ...settings, x: x + part.x + shift, font }, context); top += part.size * 1.25; }
      }
      /** White text loses its background when this engine leaves a decoration out. Keep it readable. */
      const readable = (list, ground) => list.map(item => !ground || contrast(item.color, ground) >= 1.4 ? item : { ...item, color: contrast('222222', ground) > contrast('FFFFFF', ground) ? '222222' : 'FFFFFF' });
      function insets(sources, names, preset) { return Object.fromEntries(names.map((name, at) => { const node = sources.find(item => attr(item, name) !== ''); return [['left', 'right', 'top', 'bottom'][at], number(node, name, preset[at]) / EMU * scale]; })); }
      function table(node, box, group) {
        const source = find(node, 'tbl'), properties = first(source, 'tblPr'), styled = find(properties, 'tableStyleId')?.textContent.trim() === DEFAULT_TABLE, header = ['1', 'true'].includes(attr(properties, 'firstRow')), banded = ['1', 'true'].includes(attr(properties, 'bandRow')), widths = local(first(source, 'tblGrid'), 'gridCol').map(col => number(col, 'w', 914400) / EMU * group.sx * scale), rows = local(source, 'tr'); ensure(widths.length <= 100 && rows.length <= 1000, context, 'limit'); if (!widths.length || !rows.length) return;
        const left = [box.x]; for (const width of widths) left.push(left.at(-1) + width); const tint = share => [0, 2, 4].map(at => mix(255, parseInt(palette.accent1.slice(at, at + 2), 16), share).toString(16).padStart(2, '0')).join('');
        const cells = rows.flatMap((row, rowIndex) => local(row, 'tc').map((cell, col) => ({ cell, col, row: rowIndex })).filter(({ cell, col }) => col < widths.length && !['hMerge', 'vMerge'].some(name => ['1', 'true'].includes(attr(cell, name)))).map(item => {
          const style = first(item.cell, 'tcPr'), top = header && !rowIndex, solid = first(style, 'solidFill'), span = Math.max(1, Math.min(widths.length - item.col, number(item.cell, 'gridSpan', 1))), down = Math.max(1, Math.min(rows.length - rowIndex, number(item.cell, 'rowSpan', 1)));
          const fill = drawingColor(solid, palette, first(style, 'noFill') ? background : styled ? top ? palette.accent1 : tint(banded && (rowIndex - (header ? 1 : 0)) % 2 === 0 ? 0.4 : 0.2) : top ? 'F2F2F2' : background), pad = insets([style], ['marL', 'marR', 'marT', 'marB'], [91440, 91440, 45720, 45720]), body = first(item.cell, 'txBody');
          return { ...item, span, down, fill, pad, anchor: attr(style, 'anchor'), width: Math.max(4, left[item.col + span] - left[item.col] - pad.left - pad.right), text: readable(paragraphs(body, [first(body, 'lstStyle'), ...defaults], top ? { b: true, ...(styled ? { color: palette.bg1 } : {}) } : {}), fill) };
        }));
        // Rows grow with their text. A table longer than the slide gets smaller text.
        let heights, factor = 1; const available = Math.max(20, size[1] - box.y);
        for (let attempt = 0; attempt < 20; attempt++) {
          heights = rows.map(row => number(row, 'h', 370840) / EMU * group.sy * scale * Math.min(1, factor)); for (const item of cells) { item.fitted = fit(item.text, item.width, Infinity, factor); const needed = item.fitted.height + (item.pad.top + item.pad.bottom) * factor, current = heights.slice(item.row, item.row + item.down).reduce((sum, value) => sum + value, 0); if (needed > current) heights[item.row + item.down - 1] += needed - current; }
          if (heights.reduce((sum, value) => sum + value, 0) <= available || factor <= 0.1) break; factor *= 0.85;
        }
        if (factor < 0.9) warn(context, 'complex'); const tops = [box.y]; for (const height of heights) tops.push(tops.at(-1) + height);
        for (const item of cells) { const x = left[item.col], y = tops[item.row], width = left[item.col + item.span] - x, height = tops[item.row + item.down] - y, free = Math.max(0, height - item.fitted.height - (item.pad.top + item.pad.bottom) * factor);
          page.drawRectangle({ x, y: size[1] - y - height, width, height, color: rgb(item.fill, 'FFFFFF'), borderColor: rgb(styled ? 'FFFFFF' : 'B6BDC8'), borderWidth: 0.75 }); drawLines(item.fitted.lines, x + item.pad.left, y + item.pad.top * factor + (item.anchor === 'ctr' ? free / 2 : item.anchor === 'b' ? free : 0)); }
      }
      async function shapes(tree, group = { x: 0, y: 0, sx: 1, sy: 1 }) {
        for (const node of Array.from(tree?.children || [])) {
          check(context); const about = Array.from(node.children).map(child => first(child, 'cNvPr')).find(Boolean); if (['1', 'true'].includes(attr(about, 'hidden'))) { omit(context, 'omittedShapes'); continue; }
          if (node.localName === 'AlternateContent') { const choice = first(node, 'Choice'); if (Array.from(choice?.children || []).some(child => !['sp', 'pic', 'grpSp'].includes(child.localName))) { const simple = Array.from(first(node, 'Fallback')?.children || []).filter(child => child.localName === 'pic'); if (simple.length) await shapes({ children: simple }, group); else omit(context, 'omittedObjects', 1, index + 1); } else await shapes(choice, group); continue; }
          if (node.localName === 'grpSp') { const transform = first(first(node, 'grpSpPr'), 'xfrm'), off = first(transform, 'off'), ext = first(transform, 'ext'), chOff = first(transform, 'chOff'), chExt = first(transform, 'chExt'), sx = number(ext, 'cx', 1) / Math.max(1, number(chExt, 'cx', 1)), sy = number(ext, 'cy', 1) / Math.max(1, number(chExt, 'cy', 1)); await shapes(node, { x: group.x + (number(off, 'x', 0) - number(chOff, 'x', 0) * sx) / EMU * group.sx, y: group.y + (number(off, 'y', 0) - number(chOff, 'y', 0) * sy) / EMU * group.sy, sx: group.sx * sx, sy: group.sy * sy }); continue; }
          if (node.localName === 'graphicFrame' && find(node, 'tbl')) { const box = geometry(node, group, inherited(node).nodes); if (box) table(node, box, group); continue; }
          if (!['sp', 'pic'].includes(node.localName)) { if (['graphicFrame', 'contentPart'].includes(node.localName)) omit(context, 'omittedObjects', 1, index + 1); else if (node.localName === 'cxnSp') warn(context, 'complex'); continue; }
          const { nodes, styles } = inherited(node), box = geometry(node, group, nodes); if (!box || box.width <= 0 || box.height <= 0) continue; ensure([box.x, box.y, box.width, box.height].every(Number.isFinite), context, 'limit');
          if (node.localName === 'pic') { const relation = slide.rels.get(attr(find(node, 'blip'), 'embed')), embedded = await image(context, relation?.path); if (embedded) { page.drawImage(embedded, { x: box.x, y: size[1] - box.y - box.height, width: box.width, height: box.height }); painted.push({ ...box, color: '' }); } if (find(node, 'srcRect')) warn(context, 'complex'); continue; }
          const properties = first(node, 'spPr'), fill = first(properties, 'solidFill') || find(first(properties, 'gradFill'), 'gs'), line = first(properties, 'ln'), lineFill = first(line, 'solidFill'), shape = attr(first(properties, 'prstGeom'), 'prst', 'rect'), borderWidth = lineFill ? Math.min(8, number(line, 'w', 12700) / EMU * scale) : 0;
          if (fill || borderWidth) { const settings = { color: fill ? rgb(drawingColor(fill, palette, 'FFFFFF')) : undefined, borderColor: lineFill ? rgb(drawingColor(lineFill, palette, '222222')) : undefined, borderWidth }; if (shape === 'ellipse') page.drawEllipse({ x: box.x + box.width / 2, y: size[1] - box.y - box.height / 2, xScale: box.width / 2, yScale: box.height / 2, ...settings }); else { if (!['rect', 'roundRect'].includes(shape)) warn(context, 'complex'); page.drawRectangle({ x: box.x, y: size[1] - box.y - box.height, width: box.width, height: box.height, ...settings }); } if (fill) painted.push({ ...box, color: drawingColor(fill, palette, 'FFFFFF') }); }
          const body = first(node, 'txBody'); if (!body) continue; const bodies = nodes.map(item => first(first(item, 'txBody'), 'bodyPr')).filter(Boolean), padding = insets(bodies, ['lIns', 'rIns', 'tIns', 'bIns'], [91440, 91440, 45720, 45720]), width = Math.max(4, box.width - padding.left - padding.right), height = Math.max(4, box.height - padding.top - padding.bottom);
          const list = readable(paragraphs(body, [...nodes.map(item => first(first(item, 'txBody'), 'lstStyle')), ...styles].filter(Boolean)), under(box)), { lines, factor, height: total } = fit(list, width, height, Math.max(0.1, Math.min(1, number(first(bodies[0], 'normAutofit'), 'fontScale', 100000) / 100000)));
          if (factor < 0.9) warn(context, 'complex'); const anchor = attr(bodies.find(item => attr(item, 'anchor') !== ''), 'anchor'), shift = anchor === 'ctr' ? Math.max(0, (height - total) / 2) : anchor === 'b' ? Math.max(0, height - total) : 0; drawLines(lines, box.x + padding.left, box.y + padding.top + shift);
        }
      }
      await shapes(find(slide.root, 'spTree')); report(context, index + 1, documents.length); await yieldControl(context);
    }
  }
  function translateWarnings(keys, locale = 'zh-TW') { const t = translator(locale); return Array.from(new Set(keys || [])).map(key => String(key).split(':')).filter(([key]) => Object.prototype.hasOwnProperty.call(dictionaries.en, key)).map(([key, count, pages]) => t(key, { count, pages: String(pages || '').replace(/,/g, ', ') })); }
  async function process({ format, file, options = {}, onProgress, signal } = {}) {
    const context = { t: translator(options.locale), options, onProgress, signal, warningKeys: new Set(), omitted: new Map(), textCount: 0, images: new Map(), fileName: file?.name }; ensure(['docx', 'xlsx', 'pptx'].includes(format) && file && bytes(file.bytes), context); ensure(global.JSZip && global.PDFLib, context); check(context);
    warn(context, format); onProgress?.({ current: 0, total: 1, message: context.t('preparing'), formatMessage:locale=>translator(locale)('preparing'),resource:{phase:'office-document'} });
    try { context.pkg = await openPackage(bytes(file.bytes), context); context.pdf = await global.PDFLib.PDFDocument.create(); context.pdf.setCreator('Paperdesk Office Light / OOXML'); context.pdf.setProducer('pdf-lib'); await ({ docx, xlsx, pptx })[format](context); check(context); ensureContent(context.pdf.getPageCount(), context); const data = await context.pdf.save(); check(context); onProgress?.({ current: 1, total: 1, message: context.t('done') }); const name = (String(options.outputName || file.name || 'document').replace(/\.(?:docx|xlsx|pptx|pdf)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document') + '.pdf'; const warningKeys = [...omissions(context), ...context.warningKeys]; return [{ name, bytes: data, mime: 'application/pdf', warningKeys, warnings: translateWarnings(warningKeys, options.locale) }]; }
    catch (error) { check(context); if (error.name === 'AbortError' || Object.values(dictionaries).some(dictionary => Object.values(dictionary).includes(error.message))) throw error; throw new Error(context.t('invalid')); }
  }
  global.PDFOfficeLite = Object.freeze({ process, translateWarnings });
})(typeof window !== 'undefined' ? window : globalThis);
