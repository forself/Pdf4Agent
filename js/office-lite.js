/* Small OOXML reader: reflows supported content locally; never executes macros,
 * external relationships, formulas, HTML, or embedded Office objects. */
(function (global) {
  'use strict';
  const scriptURL = document.currentScript && document.currentScript.src;
  const asset = path => new URL('../' + path, scriptURL || document.baseURI).href;
  const EMU = 12700, MAX_PAGES = 200, MAX_TEXT = 1000000;
  const dictionaries = {
    'zh-TW': { invalid: '無法讀取這份 Office 文件。請使用未加密的 DOCX、XLSX 或 PPTX。', limit: '文件超過輕量模式的處理上限，請縮小文件或使用完整版。', cancelled: '已取消 Office 轉換。', font: '無法載入離線中文字型。', preparing: '正在讀取本機 Office 文件…', converting: '正在轉換 {current} / {total}…', done: 'Office 轉換完成。', docx: '輕量模式會重排段落、表格及 PNG/JPG 圖片；原字型、頁首頁尾、浮動物件、分欄與進階格式可能不同。', xlsx: '輕量模式會轉換各工作表的儲存格與合併範圍，公式使用文件內的快取值，不會重新計算；圖表、繪圖與進階列印格式未轉換。', pptx: '輕量模式會轉換投影片文字、PNG/JPG 與基本形狀；母片裝飾、動畫、圖表、SmartArt 與進階效果可能省略。', external: '已略過外部連結或不支援的內嵌內容。', image: '部分圖片格式不支援，已略過；輕量模式支援 PNG/JPG。', formula: '部分公式沒有快取結果，改為顯示公式文字。', complex: '文件含不支援的進階版面或物件，部分格式已簡化。', glyph: '部分字元不在隨附字型中，已以方框代替。', noContent: '文件中沒有輕量模式可轉換的內容。', paper: '紙張、方向或邊距設定不正確。' },
    en: { invalid: 'Cannot read this Office document. Use an unencrypted DOCX, XLSX or PPTX file.', limit: 'This document exceeds the light engine limits. Use a smaller document or the full engine.', cancelled: 'Office conversion cancelled.', font: 'The offline CJK font could not be loaded.', preparing: 'Reading the local Office document…', converting: 'Converting {current} / {total}…', done: 'Office conversion complete.', docx: 'Light mode reflows paragraphs, tables and PNG/JPG images. Original fonts, headers, footers, floating objects, columns and advanced formatting may differ.', xlsx: 'Light mode converts worksheets, cells and merged ranges. Formulas use stored cached values without recalculation. Charts, drawings and advanced print settings are omitted.', pptx: 'Light mode converts slide text, PNG/JPG images and basic shapes. Master decorations, animations, charts, SmartArt and advanced effects may be omitted.', external: 'External relationships or unsupported embedded content were omitted.', image: 'Some unsupported images were omitted. Light mode supports PNG/JPG.', formula: 'Some formulas have no cached result; their formula text is displayed.', complex: 'Some advanced layout or objects were simplified.', glyph: 'Some characters are absent from the bundled font and were replaced with a square.', noContent: 'No content supported by the light engine was found.', paper: 'Invalid paper, orientation or margin setting.' },
    ja: { invalid: 'Office 文書を読み込めません。暗号化されていない DOCX、XLSX、PPTX を使用してください。', limit: '軽量モードの処理上限を超えています。文書を小さくするか完全版を使用してください。', cancelled: 'Office 変換をキャンセルしました。', font: 'オフライン CJK フォントを読み込めません。', preparing: 'ローカルの Office 文書を読み込み中…', converting: '{current} / {total} を変換中…', done: 'Office 変換が完了しました。', docx: '軽量モードは段落、表、PNG/JPG 画像を再配置します。元のフォント、ヘッダー、フッター、浮動オブジェクト、段組み、高度な書式は異なる場合があります。', xlsx: '軽量モードは各シートのセルと結合範囲を変換します。数式は保存済みの値を使用し、再計算しません。グラフ、描画、高度な印刷設定は省略します。', pptx: '軽量モードはスライドの文字、PNG/JPG、基本図形を変換します。マスターの装飾、アニメーション、グラフ、SmartArt、高度な効果は省略する場合があります。', external: '外部リンクまたは未対応の埋め込み内容を省略しました。', image: '未対応の画像を省略しました。軽量モードは PNG/JPG に対応します。', formula: '計算結果が保存されていない数式は、数式の文字を表示します。', complex: '一部の高度なレイアウトやオブジェクトを簡略化しました。', glyph: '付属フォントにない一部の文字を四角で置き換えました。', noContent: '軽量モードで変換できる内容がありません。', paper: '用紙、向き、余白の設定が無効です。' }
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
    await global.Pdf4AgentLoadFontkit?.();
    ensure(global.fontkit, context, 'font');
    const fontProgress=loaded=>{check(context);context.onProgress?.({current:0.05,total:1,message:context.t('fontLoading'),formatMessage:locale=>translator(locale)('fontLoading'),resource:{phase:'office-font',loaded,total:1,unit:'items'}});};
    fontProgress(0);
    if (!fontBytesPromise && global.Pdf4AgentAssets) fontBytesPromise = global.Pdf4AgentAssets.prepare('font').then(() => global.Pdf4AgentAssets.bytes('fonts/NotoSansTC-Regular.otf')).catch(error => { fontBytesPromise = null; throw error; });
    if (!fontBytesPromise) fontBytesPromise = fetch(asset('fonts/NotoSansTC-Regular.otf')).then(response => { if (!response.ok) throw Error(context.t('font')); return response.arrayBuffer(); }).then(data => new Uint8Array(data)).catch(error => { fontBytesPromise = null; throw error; });
    // The static upstream CFF font supports real subsetting, including correct
    // Unicode mappings for mixed CJK and digits, without a document-size font.
    doc.registerFontkit(global.fontkit); const cjk = await doc.embedFont((await fontBytesPromise).slice(), { subset: true });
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
  function wrap(value, font, size, width, context) { const lines = []; for (const paragraph of printable(value, font, context).replace(/\r\n?/g, '\n').split('\n')) { let line = ''; for (const character of Array.from(paragraph.replace(/\t/g, '    '))) { if (line && font.widthOfTextAtSize(line + character, size) > width) { lines.push(line); line = character; } else line += character; } lines.push(line); } return lines; }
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
  async function docx(context) {
    const root = await context.pkg.xml('word/document.xml', true), body = find(root, 'body'); ensure(body, context); const relations = await context.pkg.relationships('word/document.xml');
    context.fonts = await fonts(context, text(body)); const section = descendants(body, 'sectPr').at(-1), sizeNode = find(section, 'pgSz'), margins = find(section, 'pgMar'); const size = pageSize([number(sizeNode, 'w', 11906) / 20, number(sizeNode, 'h', 16838) / 20], context.options, context);
    const edges = { left: number(margins, 'left', 1080) / 20, right: number(margins, 'right', 1080) / 20, top: number(margins, 'top', 1080) / 20, bottom: number(margins, 'bottom', 1080) / 20 }; ensure(Object.values(edges).every(value => value >= 0) && edges.left + edges.right < size[0] - 36 && edges.top + edges.bottom < size[1] - 36, context, 'paper');
    const flow = new Flow(context, size, edges), blocks = Array.from(body.children); let supported = 0;
    async function paragraph(node) {
      const properties = first(node, 'pPr'), spacing = find(properties, 'spacing'), align = attr(find(properties, 'jc'), 'val'), indent = number(find(properties, 'ind'), 'left', 0) / 20; if (on(find(properties, 'pageBreakBefore')) && flow.top > edges.top) flow.next();
      const runs = []; if (find(properties, 'numPr')) { runs.push({ text: '- ' }); warn(context, 'complex'); }
      for (const run of descendants(node, 'r')) {
        const style = first(run, 'rPr'), format = { size: number(find(style, 'sz'), 'val', 22) / 2, bold: on(find(style, 'b')), italic: on(find(style, 'i')), color: attr(find(style, 'color'), 'val') };
        for (const child of run.children) {
          if (child.localName === 't') runs.push({ ...format, text: safeText(child.textContent, context) });
          else if (child.localName === 'tab') runs.push({ ...format, text: '    ' });
          else if (child.localName === 'br') { if (attr(child, 'type') === 'page') { if (runs.length) { flow.paragraph(runs, { after: 0 }); runs.length = 0; } flow.next(); } else runs.push({ ...format, text: '\n' }); }
          else if (child.localName === 'drawing' || child.localName === 'pict') { if (runs.length) { flow.paragraph(runs, { after: 4 }); runs.length = 0; } const blip = find(child, 'blip'), relation = relations.get(attr(blip, 'embed')), embedded = await image(context, relation?.path); if (embedded) { const extent = find(child, 'extent'); flow.drawImage(embedded, number(extent, 'cx', embedded.width * EMU * 0.75) / EMU, number(extent, 'cy', embedded.height * EMU * 0.75) / EMU); supported++; } }
        }
      }
      flow.paragraph(runs, { align, indent, before: number(spacing, 'before', 0) / 20, after: number(spacing, 'after', 140) / 20 }); supported++;
    }
    for (let index = 0; index < blocks.length; index++) {
      const block = blocks[index]; check(context);
      if (block.localName === 'p') await paragraph(block);
      else if (block.localName === 'tbl') {
        const rows = [], grid = local(first(block, 'tblGrid'), 'gridCol').map(column => Math.max(1, number(column, 'w', 1440) / 20)); let columns = grid.length;
        for (const row of local(block, 'tr')) { let col = 0; const cells = []; for (const cell of local(row, 'tc')) { const span = Math.max(1, Math.min(100, number(find(first(cell, 'tcPr'), 'gridSpan'), 'val', 1))); cells.push({ col, span, text: safeText(local(cell, 'p').map(text).join('\n'), context), fill: attr(find(first(cell, 'tcPr'), 'shd'), 'fill') }); col += span; if (find(cell, 'vMerge') || find(cell, 'drawing') || find(cell, 'tbl')) warn(context, 'complex'); } columns = Math.max(columns, col); rows.push(cells); }
        ensure(columns <= 100 && rows.length <= 10000, context, 'limit'); while (grid.length < columns) grid.push(72); if (columns && rows.length) await flow.table(rows, grid); supported++;
      } else if (block.localName !== 'sectPr') warn(context, 'complex');
      report(context, index + 1, blocks.length); if (index % 10 === 0) await yieldControl(context);
    } ensure(supported, context, 'noContent');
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
    } return { text: safeText(value, context), ...style };
  }
  async function spreadsheetStyles(context) {
    const root = await context.pkg.xml('xl/styles.xml'); if (!root) return [{}]; const custom = new Map(local(first(root, 'numFmts'), 'numFmt').map(node => [number(node, 'numFmtId', 0), attr(node, 'formatCode')]));
    const fontNodes = local(first(root, 'fonts'), 'font'), fills = local(first(root, 'fills'), 'fill');
    return local(first(root, 'cellXfs'), 'xf').map(node => { const id = number(node, 'numFmtId', 0), format = custom.get(id) || '', stripped = format.replace(/"[^"]*"|\[[^\]]*\]/g, ''), font = fontNodes[number(node, 'fontId', 0)], fill = fills[number(node, 'fillId', 0)]; const decimal = stripped.match(/0\.([0#]+)/); return { bold: !!first(font, 'b'), italic: !!first(font, 'i'), color: attr(first(font, 'color'), 'rgb').slice(-6), fill: attr(find(fill, 'fgColor'), 'rgb').slice(-6), date: id >= 14 && id <= 22 || /[yd]/i.test(stripped), percent: [9, 10].includes(id) || stripped.includes('%'), decimals: decimal ? Math.min(8, decimal[1].length) : id === 2 || id === 4 || id === 10 ? 2 : [1, 3, 9].includes(id) ? 0 : undefined, grouping: stripped.includes(',') || [3, 4].includes(id), align: attr(first(node, 'alignment'), 'horizontal') }; });
  }
  async function xlsx(context) {
    const workbook = await context.pkg.xml('xl/workbook.xml', true), relations = await context.pkg.relationships('xl/workbook.xml'), sharedRoot = await context.pkg.xml('xl/sharedStrings.xml'), shared = local(sharedRoot, 'si').map(text), styles = await spreadsheetStyles(context), sheetNodes = local(first(workbook, 'sheets'), 'sheet'); ensure(sheetNodes.length && sheetNodes.length <= 100, context, 'limit');
    const sheets = []; let cellCount = 0, fullText = shared.join(''); const date1904 = ['1', 'true'].includes(attr(first(workbook, 'workbookPr'), 'date1904'));
    for (const sheet of sheetNodes) { check(context); const relation = relations.get(attr(sheet, 'id')), root = relation && await context.pkg.xml(relation.path); if (!root || root.localName !== 'worksheet') { warn(context, 'complex'); continue; } const cells = new Map(); let maxCol = -1, maxRow = -1, minCol = Infinity, minRow = Infinity;
      for (const row of local(first(root, 'sheetData'), 'row')) for (const cell of local(row, 'c')) { const address = cellAddress(attr(cell, 'r')); if (!address) continue; ensure(address.col < 100 && address.row < 10000 && ++cellCount <= 50000, context, 'limit'); const value = spreadsheetValue(cell, shared, styles, date1904, context); if (value.text || first(cell, 'v') || first(cell, 'f')) { cells.set(address.row + ':' + address.col, value); maxCol = Math.max(maxCol, address.col); maxRow = Math.max(maxRow, address.row); minCol = Math.min(minCol, address.col); minRow = Math.min(minRow, address.row); fullText += value.text; } }
      if (maxCol < 0) continue; const merges = []; for (const node of descendants(root, 'mergeCell')) { const [from, to] = attr(node, 'ref').split(':').map(cellAddress); if (!from || !to) continue; ensure(to.col >= from.col && to.row >= from.row && to.col < 100 && to.row < 10000, context, 'limit'); merges.push({ from, to }); maxCol = Math.max(maxCol, to.col); maxRow = Math.max(maxRow, to.row); }
      sheets.push({ name: attr(sheet, 'name', 'Sheet'), root, cells, merges, maxCol, maxRow, minCol, minRow }); }
    ensure(sheets.length, context, 'noContent'); context.fonts = await fonts(context, fullText + sheets.map(sheet => sheet.name).join(''));
    for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
      const sheet = sheets[sheetIndex], setup = find(sheet.root, 'pageSetup'), original = attr(setup, 'orientation') === 'landscape' ? [841.89, 595.28] : [595.28, 841.89], size = pageSize(original, context.options, context), margin = 30, usable = size[0] - margin * 2, font = context.fonts.normal;
      const widths = Array.from({ length: sheet.maxCol + 1 }, () => 64), heights = Array.from({ length: sheet.maxRow + 1 }, () => 21);
      for (const node of descendants(sheet.root, 'col')) for (let col = number(node, 'min', 1) - 1; col < Math.min(sheet.maxCol + 1, number(node, 'max', 1)); col++) widths[col] = Math.min(300, Math.max(24, number(node, 'width', 12) * 5.25));
      for (const row of local(first(sheet.root, 'sheetData'), 'row')) { const index = number(row, 'r', 1) - 1; if (index >= 0 && index < heights.length) heights[index] = Math.max(18, Math.min(400, number(row, 'ht', 21))); }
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
          for (let col = chunk.start; col <= chunk.end; col++) page.drawText(columnName(col), { x: x[col - chunk.start] + 4, y: size[1] - margin - 35, size: 8, font, color: rgb('5B6575') });
          for (let row = firstRow; row <= lastRow; row++) for (let col = chunk.start; col <= chunk.end; col++) {
            const merge = sheet.merges.find(item => row >= item.from.row && row <= item.to.row && col >= item.from.col && col <= item.to.col); if (merge && (row !== merge.from.row || col !== merge.from.col)) continue;
            const endCol = merge ? merge.to.col : col, endRow = merge ? merge.to.row : row, cell = sheet.cells.get(row + ':' + col) || {}, left = x[col - chunk.start], top = y[row - firstRow], width = x[endCol - chunk.start + 1] - left, height = y[endRow - firstRow + 1] - top;
            page.drawRectangle({ x: left, y: size[1] - top - height, width, height, color: rgb(cell.fill, 'FFFFFF'), borderColor: rgb('C3CAD4'), borderWidth: 0.45 }); const lines = wrap(cell.text || '', fontFor(cell, context), sizeText, Math.max(4, width - 8), context);
            for (let line = 0; line < lines.length; line++) { const measured = fontFor(cell, context).widthOfTextAtSize(lines[line], sizeText), shift = cell.align === 'right' ? width - 8 - measured : cell.align === 'center' ? (width - 8 - measured) / 2 : 0; paint(page, lines[line], { x: left + 4 + shift, y: size[1] - top - 4 - sizeText - line * lineHeight, size: sizeText, font: fontFor(cell, context), color: rgb(cell.color) }, context); }
          } firstRow = lastRow + 1; await yieldControl(context);
        }
      } report(context, sheetIndex + 1, sheets.length);
    }
  }
  function drawingColor(node, palette, fallback) { const direct = first(node, 'srgbClr'), scheme = first(node, 'schemeClr'); return direct ? attr(direct, 'val') : scheme ? palette[attr(scheme, 'val')] || fallback : fallback; }
  async function pptx(context) {
    const presentation = await context.pkg.xml('ppt/presentation.xml', true), relations = await context.pkg.relationships('ppt/presentation.xml'), slides = local(first(presentation, 'sldIdLst'), 'sldId'); ensure(slides.length && slides.length <= MAX_PAGES, context, 'limit');
    const slideSize = first(presentation, 'sldSz'), original = [number(slideSize, 'cx', 9144000) / EMU, number(slideSize, 'cy', 6858000) / EMU], size = pageSize(original, context.options, context), scale = Math.min(size[0] / original[0], size[1] / original[1]), offset = [(size[0] - original[0] * scale) / 2, (size[1] - original[1] * scale) / 2];
    const documents = []; let content = ''; for (const slide of slides) { const relation = relations.get(relationId(slide)); ensure(relation, context); const root = await context.pkg.xml(relation.path, true), rels = await context.pkg.relationships(relation.path); content += text(root); documents.push({ root, part: relation.path, rels }); }
    context.fonts = await fonts(context, content); const palette = { dk1: '000000', lt1: 'FFFFFF', tx1: '000000', bg1: 'FFFFFF', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47' }, theme = await context.pkg.xml('ppt/theme/theme1.xml'); for (const entry of Array.from(find(theme, 'clrScheme')?.children || [])) palette[entry.localName] = attr(first(entry, 'srgbClr'), 'val', attr(first(entry, 'sysClr'), 'lastClr', palette[entry.localName])); palette.tx1 = palette.dk1; palette.bg1 = palette.lt1;
    for (let index = 0; index < documents.length; index++) {
      const slide = documents[index], page = addPage(context, size), background = drawingColor(find(first(slide.root, 'cSld'), 'bgPr') && find(find(first(slide.root, 'cSld'), 'bgPr'), 'solidFill'), palette, 'FFFFFF'); page.drawRectangle({ x: 0, y: 0, width: size[0], height: size[1], color: rgb(background, 'FFFFFF') });
      const layoutRelation = Array.from(slide.rels.values()).find(item => /\/slideLayout$/.test(item.type)), layout = layoutRelation ? await context.pkg.xml(layoutRelation.path) : null;
      function geometry(node, group) { let transform = first(first(node, 'spPr'), 'xfrm') || first(node, 'xfrm'); if (!transform && node.localName === 'sp') { const ph = find(first(node, 'nvSpPr'), 'ph'); if (ph) { const placeholder = descendants(layout, 'sp').find(item => { const candidate = find(first(item, 'nvSpPr'), 'ph'); return candidate && (attr(candidate, 'idx', '0') === attr(ph, 'idx', '0') || attr(candidate, 'type') && attr(candidate, 'type') === attr(ph, 'type')); }); transform = find(first(placeholder, 'spPr'), 'xfrm'); } }
        if (!transform) { warn(context, 'complex'); return null; } const off = first(transform, 'off'), ext = first(transform, 'ext'); if (!off || !ext) { warn(context, 'complex'); return null; } if (number(transform, 'rot', 0) || attr(transform, 'flipH') === '1' || attr(transform, 'flipV') === '1') warn(context, 'complex'); return { x: (number(off, 'x', 0) / EMU * group.sx + group.x) * scale + offset[0], y: (number(off, 'y', 0) / EMU * group.sy + group.y) * scale + offset[1], width: number(ext, 'cx', 0) / EMU * group.sx * scale, height: number(ext, 'cy', 0) / EMU * group.sy * scale };
      }
      async function shapes(tree, group = { x: 0, y: 0, sx: 1, sy: 1 }) {
        for (const node of Array.from(tree?.children || [])) {
          check(context); if (node.localName === 'grpSp') { const transform = first(first(node, 'grpSpPr'), 'xfrm'), off = first(transform, 'off'), ext = first(transform, 'ext'), chOff = first(transform, 'chOff'), chExt = first(transform, 'chExt'), sx = number(ext, 'cx', 1) / Math.max(1, number(chExt, 'cx', 1)), sy = number(ext, 'cy', 1) / Math.max(1, number(chExt, 'cy', 1)); await shapes(node, { x: group.x + (number(off, 'x', 0) - number(chOff, 'x', 0) * sx) / EMU * group.sx, y: group.y + (number(off, 'y', 0) - number(chOff, 'y', 0) * sy) / EMU * group.sy, sx: group.sx * sx, sy: group.sy * sy }); continue; }
          if (!['sp', 'pic'].includes(node.localName)) { if (['graphicFrame', 'cxnSp', 'contentPart'].includes(node.localName)) warn(context, 'complex'); continue; }
          const box = geometry(node, group); if (!box || box.width <= 0 || box.height <= 0) continue; ensure([box.x, box.y, box.width, box.height].every(Number.isFinite), context, 'limit');
          if (node.localName === 'pic') { const relation = slide.rels.get(attr(find(node, 'blip'), 'embed')), embedded = await image(context, relation?.path); if (embedded) page.drawImage(embedded, { x: box.x, y: size[1] - box.y - box.height, width: box.width, height: box.height }); if (find(node, 'srcRect')) warn(context, 'complex'); continue; }
          const properties = first(node, 'spPr'), fill = first(properties, 'solidFill'), line = first(properties, 'ln'), lineFill = first(line, 'solidFill'), shape = attr(first(properties, 'prstGeom'), 'prst', 'rect'), borderWidth = lineFill ? Math.min(8, number(line, 'w', 12700) / EMU * scale) : 0;
          if (fill || borderWidth) { const settings = { color: fill ? rgb(drawingColor(fill, palette, 'FFFFFF')) : undefined, borderColor: lineFill ? rgb(drawingColor(lineFill, palette, '222222')) : undefined, borderWidth }; if (shape === 'ellipse') page.drawEllipse({ x: box.x + box.width / 2, y: size[1] - box.y - box.height / 2, xScale: box.width / 2, yScale: box.height / 2, ...settings }); else { if (!['rect', 'roundRect'].includes(shape)) warn(context, 'complex'); page.drawRectangle({ x: box.x, y: size[1] - box.y - box.height, width: box.width, height: box.height, ...settings }); } }
          const body = first(node, 'txBody'); if (!body) continue; const bodyProperties = first(body, 'bodyPr'), padding = { left: number(bodyProperties, 'lIns', 91440) / EMU * scale, right: number(bodyProperties, 'rIns', 91440) / EMU * scale, top: number(bodyProperties, 'tIns', 45720) / EMU * scale, bottom: number(bodyProperties, 'bIns', 45720) / EMU * scale }, paragraphs = [];
          for (const p of local(body, 'p')) { const defaultStyle = first(first(p, 'pPr'), 'defRPr') || first(first(body, 'lstStyle'), 'defRPr'), runs = local(p, 'r'), style = first(runs[0], 'rPr') || defaultStyle; const value = safeText(Array.from(p.children).map(child => child.localName === 'r' || child.localName === 'fld' ? text(child) : child.localName === 'br' ? '\n' : '').join(''), context); if (value) paragraphs.push({ text: value, size: Math.max(4, Math.min(96, number(style, 'sz', 2000) / 100 * scale)), bold: attr(style, 'b') === '1', italic: attr(style, 'i') === '1', color: drawingColor(first(style, 'solidFill'), palette, '222222'), align: attr(first(p, 'pPr'), 'algn', 'l') }); }
          const width = Math.max(4, box.width - padding.left - padding.right), height = Math.max(4, box.height - padding.top - padding.bottom); let factor = 1, lines;
          for (let attempt = 0; attempt < 20; attempt++) { lines = paragraphs.flatMap(p => wrap(p.text, fontFor(p, context), Math.max(3, p.size * factor), width, context).map(value => ({ ...p, text: value, size: Math.max(3, p.size * factor) }))); if (lines.reduce((sum, line) => sum + line.size * 1.25, 0) <= height || factor <= 0.1) break; factor *= 0.85; }
          if (factor < 0.9) warn(context, 'complex'); const total = lines.reduce((sum, line) => sum + line.size * 1.25, 0), anchor = attr(bodyProperties, 'anchor'), shift = anchor === 'ctr' ? Math.max(0, (height - total) / 2) : anchor === 'b' ? Math.max(0, height - total) : 0; let top = box.y + padding.top + shift;
          for (const part of lines) { const font = fontFor(part, context), measured = font.widthOfTextAtSize(part.text, part.size), shift = part.align === 'ctr' ? Math.max(0, (width - measured) / 2) : part.align === 'r' ? Math.max(0, width - measured) : 0; paint(page, printable(part.text, font, context), { x: box.x + padding.left + shift, y: size[1] - top - part.size, size: part.size, font, color: rgb(part.color) }, context); top += part.size * 1.25; }
        }
      }
      await shapes(find(slide.root, 'spTree')); report(context, index + 1, documents.length); await yieldControl(context);
    }
  }
  function translateWarnings(keys, locale = 'zh-TW') { const t = translator(locale); return Array.from(new Set(keys || [])).filter(key => Object.prototype.hasOwnProperty.call(dictionaries.en, key)).map(key => t(key)); }
  async function process({ format, file, options = {}, onProgress, signal } = {}) {
    const context = { t: translator(options.locale), options, onProgress, signal, warningKeys: new Set(), textCount: 0, images: new Map() }; ensure(['docx', 'xlsx', 'pptx'].includes(format) && file && bytes(file.bytes), context); ensure(global.JSZip && global.PDFLib, context); check(context);
    warn(context, format); onProgress?.({ current: 0, total: 1, message: context.t('preparing'), formatMessage:locale=>translator(locale)('preparing'),resource:{phase:'office-document'} });
    try { context.pkg = await openPackage(bytes(file.bytes), context); context.pdf = await global.PDFLib.PDFDocument.create(); context.pdf.setCreator('Paperdesk Office Light / OOXML'); context.pdf.setProducer('pdf-lib'); await ({ docx, xlsx, pptx })[format](context); check(context); ensure(context.pdf.getPageCount(), context, 'noContent'); const data = await context.pdf.save(); check(context); onProgress?.({ current: 1, total: 1, message: context.t('done') }); const name = (String(options.outputName || file.name || 'document').replace(/\.(?:docx|xlsx|pptx|pdf)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'document') + '.pdf'; const warningKeys = Array.from(context.warningKeys); return [{ name, bytes: data, mime: 'application/pdf', warningKeys, warnings: translateWarnings(warningKeys, options.locale) }]; }
    catch (error) { check(context); if (error.name === 'AbortError' || Object.values(dictionaries).some(dictionary => Object.values(dictionary).includes(error.message))) throw error; throw new Error(context.t('invalid')); }
  }
  global.PDFOfficeLite = Object.freeze({ process, translateWarnings });
})(typeof window !== 'undefined' ? window : globalThis);
