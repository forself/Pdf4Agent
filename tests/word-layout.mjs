// PDF -> Word reconstruction in plain Node with the vendored pdf-lib, pdf.js and
// JSZip. Each case draws a PDF, converts it with the real engine and reads the
// DOCX back: paragraphs, tables, colours, pictures, columns, lists, page flow.
// No browser and no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.DOMMatrix ??= class { constructor(m = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } };
const load = file => vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), {filename: file});
for (const file of ['vendor/jszip.min.js', 'vendor/pdf-lib.min.js', 'vendor/fontkit.umd.min.js', 'js/pdf-tools.js']) load(file);
const P = globalThis.PDFLib;
const pdfjs = await import(pathToFileURL(path.join(root, 'vendor/pdfjs/pdf.mjs')).href);
const asset = dir => path.join(root, 'vendor/pdfjs', dir).split(path.sep).join('/') + '/';
globalThis.Pdf4AgentFileEngines = {pdfjs: async () => pdfjs, pdfOptions: {cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), verbosity: 0}};
const engine = await import('../js/pdf-office-export.js');
const {layoutDocument, lineJoin} = await import('../js/office-word-layout.js');
const {encodePNG, glyphReader} = await import('../js/office-word-graphics.js');

const cjkFont = fs.readFileSync(path.join(root, 'fonts/NotoSansTC-Regular.otf'));
const rgb = hex => P.rgb(...[0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16) / 255));
async function pdf(draw, {cjk = false} = {}) {
  const doc = await P.PDFDocument.create(); doc.registerFontkit(globalThis.fontkit);
  const fonts = {regular: await doc.embedFont(P.StandardFonts.Helvetica), bold: await doc.embedFont(P.StandardFonts.HelveticaBold)};
  if (cjk) fonts.cjk = await doc.embedFont(cjkFont, {subset: true});
  await draw({doc, fonts, page: () => {
    const page = doc.addPage([595, 842]);
    return {
      page,
      text: (value, x, y, {size = 11, font = 'regular', color = '000000', rotate = 0} = {}) => page.drawText(value, {x, y: 842 - y, size, font: fonts[font], color: rgb(color), rotate: P.degrees(rotate)}),
      right: (value, x, y, options = {}) => { const size = options.size || 11, font = fonts[options.font || 'regular']; page.drawText(value, {x: x - font.widthOfTextAtSize(value, size), y: 842 - y, size, font}); },
      line: (x0, y0, x1, y1, color = '000000', thickness = 0.7) => page.drawLine({start: {x: x0, y: 842 - y0}, end: {x: x1, y: 842 - y1}, color: rgb(color), thickness}),
      box: (x, y, width, height, color) => page.drawRectangle({x, y: 842 - y - height, width, height, color: rgb(color)}),
    };
  }});
  return doc.save();
}
/** Greedy wrapping, the way a word processor breaks lines. */
function wrap(text, font, size, width, indent = 0) {
  const words = text.match(/[\u2e80-\u9fff\uff00-\uffef]|[^\s\u2e80-\u9fff\uff00-\uffef]+\s*|\s+/g), lines = [''];
  for (const word of words) {
    if (lines.at(-1) && font.widthOfTextAtSize((lines.at(-1) + word).trimEnd(), size) > width - (lines.length === 1 ? indent : 0)) lines.push('');
    lines[lines.length - 1] += word;
  }
  return lines.map(line => line.trimEnd());
}
const attributes = (xml, name) => [...xml.matchAll(new RegExp('<' + name + '(?: [^>]*)?/?>', 'g'))].map(match => match[0]);
const unescape = value => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const words = xml => unescape([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(match => match[1]).join(''));
async function convert(bytes, options = {}) {
  const before = bytes.slice(), [output] = await engine.process({format: 'docx', file: {name: 'case.pdf', bytes}, options});
  assert.deepEqual(bytes, before, 'source bytes must stay unchanged');
  const zip = await JSZip.loadAsync(output.bytes), xml = await zip.file('word/document.xml').async('string');
  for (const name of Object.keys(zip.files)) if (/\.(?:xml|rels)$/.test(name)) balanced(await zip.file(name).async('string'), name);
  const paragraphs = xml.split(/(?=<w:p>)/).filter(part => part.startsWith('<w:p>')).map(part => ({xml: part, text: words(part)}));
  return {zip, xml, output, paragraphs, filled: paragraphs.filter(item => item.text.trim()), text: words(xml), tables: xml.match(/<w:tbl>.*?<\/w:tbl>/gs) || []};
}
function balanced(xml, name) {
  const stack = [];
  for (const [, close, tag, , self] of xml.matchAll(/<(\/?)([\w:]+)((?: [\w:]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (close) assert.equal(stack.pop(), tag, name + ': element order');
    else if (!self) stack.push(tag);
  }
  assert.equal(stack.length, 0, name + ': open elements');
}
const compact = value => value.normalize('NFKC').replace(/\s/g, '');
const checks = [];
async function check(name, run) {
  try { await run(); checks.push(name); console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name); throw error; }
}
const english = 'Portable documents were designed to preserve appearance rather than structure, so a converter has to infer paragraphs, tables and reading order from glyph positions alone, and every inference can be wrong in ways that are expensive to notice later.';
const chinese = '近年來生成式人工智慧快速發展，企業內部開始嘗試把語言模型接到既有的作業流程，希望減少重複性的文書工作。然而實際導入時，最常遇到的問題並不是模型能力不足，而是輸出結果不穩定。';

await check('wrapped lines become one paragraph with real margins', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const p = page(); let y = 90;
    for (const [value, font] of [[english, 'regular'], [chinese, 'cjk'], [english, 'regular'], [chinese, 'cjk']]) {
      for (const line of wrap(value, fonts[font], 11, 440)) { p.text(line, 72, y, {font}); y += 17; }
      y += 12;
    }
  }, {cjk: true});
  const result = await convert(bytes);
  assert.equal(result.filled.length, 4, 'four paragraphs, not one per line');
  assert.equal(result.filled[0].text, english);
  assert.equal(result.filled[1].text, chinese, 'Chinese lines join without spaces');
  const [margin] = attributes(result.xml, 'w:pgMar'), read = side => Number(new RegExp('w:' + side + '="(\\d+)"').exec(margin)[1]);
  assert.ok(read('left') >= 1400 && read('left') <= 1460 && read('right') >= 1200 && read('top') > 700 && read('bottom') > 500, margin);
});
await check('first-line indents, short lines, addresses and hyphens', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const p = page(); let y = 90;
    for (let count = 0; count < 2; count++) wrap(chinese, fonts.cjk, 11, 440, 22).forEach((line, index) => { p.text(line, index ? 72 : 94, y, {font: 'cjk'}); y += 17; });
    y += 14;
    for (const line of ['Example Trading Co.', '12F, No. 100', 'Taipei']) { p.text(line, 72, y); y += 17; }
  }, {cjk: true});
  const result = await convert(bytes);
  assert.equal(result.filled.length, 5);
  assert.match(result.filled[0].xml, /w:firstLine="4[34]\d"/);
  assert.deepEqual(result.filled.slice(2).map(item => item.text), ['Example Trading Co.', '12F, No. 100', 'Taipei']);
  const loose = await convert(await pdf(({page}) => {
    const p = page(); p.text('繁體中文 日本語 測試', 72, 90, {font: 'cjk', size: 18}); [...'寬鬆排列'].forEach((char, index) => p.text(char, 72 + index * 22, 130, {font: 'cjk', size: 18}));
    p.text('New paragraph: line one', 72, 185, {size: 16}); p.text('Second line, keep spaces.', 72, 216, {size: 16});
  }, {cjk: true}));
  assert.deepEqual(loose.filled.map(item => item.text), ['繁體中文 日本語 測試', '寬鬆排列', 'New paragraph: line one', 'Second line, keep spaces.']);
  const known = new Set(['example']);
  assert.equal(lineJoin('an exam-', 'ple of', known), 'soft'); assert.equal(lineJoin('a well-', 'known', known), ''); assert.equal(lineJoin('two', 'words', known), ' '); assert.equal(lineJoin('中文', '接續', known), '');
});
const cells = xml => xml.split('<w:tr>').slice(1).map(row => row.split('<w:tc>').slice(1).map(words));
await check('ruled table with merged cells, shading and wrapped text', async () => {
  const bytes = await pdf(({page}) => {
    const p = page(), xs = [72, 172, 272, 420], ys = [100, 124, 148, 188, 212];
    p.box(72, 100, 348, 24, '1F4E79');
    for (const y of ys) p.line(72, y, 420, y);
    for (const x of [72, 272, 420]) p.line(x, 100, x, 212);
    p.line(172, 100, 172, 188);
    ['Item', 'Price', 'Note'].forEach((value, index) => p.text(value, xs[index] + 5, 116, {font: 'bold', color: 'FFFFFF'}));
    p.text('Server', 77, 140); p.right('125,000', 266, 140); p.text('Three years', 277, 140);
    p.text('License', 77, 164); p.right('3,200', 266, 164); p.text('Renewed every calendar year', 277, 164); p.text('by the vendor', 277, 180);
    p.text('Total', 77, 204); p.text('128,200', 277, 204);
  });
  const result = await convert(bytes);
  assert.equal(result.tables.length, 1);
  assert.deepEqual(cells(result.tables[0]), [['Item', 'Price', 'Note'], ['Server', '125,000', 'Three years'], ['License', '3,200', 'Renewed every calendar year by the vendor'], ['Total', '128,200']]);
  assert.match(result.tables[0], /<w:gridSpan w:val="2"\/>/);
  assert.ok(result.tables[0].includes('w:fill="1F4E79"') && result.tables[0].includes('w:val="FFFFFF"'), 'header shading keeps its white text');
});
await check('tables of unlike length under one framed title stay apart', async () => {
  for (const start of [0, 2]) {
    const result = await convert(await pdf(({page}) => {
      const {text, line} = page(), grid = (xs, ys) => { for (const x of xs) line(x, ys[0], x, ys.at(-1)); for (const y of ys) line(xs[0], y, xs.at(-1), y); };
      grid([50, 350], [100, 118]); text('Balance', 180, 113);
      for (const [x, from, rows, name] of [[50, 0, 6, 'Asset'], [220, start, 4, 'Debt']]) {
        grid([x, x + 60, x + 130], Array.from({length: rows + 1}, (_, index) => 118 + (from + index) * 18));
        for (let index = 0; index < rows; index++) { text(name + ' ' + index, x + 3, 131 + (from + index) * 18, {size: 10}); text(String(index * 7 + 11), x + 63, 131 + (from + index) * 18, {size: 10}); }
      }
    }));
    assert.equal(result.tables.length, 1); const rows = cells(result.tables[0]); assert.equal(rows.length, 7); assert.deepEqual(rows[0], ['Balance']);
    rows.slice(1).forEach((row, index) => assert.deepEqual(row.filter(Boolean), ['Asset ' + index, String(index * 7 + 11), ...(index >= start && index < start + 4 ? ['Debt ' + (index - start), String((index - start) * 7 + 11)] : [])]));
  }
});
await check('amounts below a title and a centred heading end at the right edge', async () => {
  const amounts = ['1,234,560', '12,963', '-1,120'];
  const result = await convert(await pdf(({page}) => {
    const {text, right, line} = page(); for (let y = 100; y <= 190; y += 18) line(50, y, 200, y); for (const x of [50, 150, 200]) line(x, x === 150 ? 118 : 100, x, 190);
    text('Budget', 107, 113, {size: 10}); text('Item', 90, 131, {size: 10}); text('Sum', 165, 131, {size: 10});
    amounts.forEach((value, index) => { text('Row ' + index, 53, 149 + index * 18, {size: 10}); right(value, 197, 149 + index * 18, {size: 10}); });
  }));
  for (const value of amounts) { const cell = result.tables[0].match(/<w:tc>.*?<\/w:tc>/gs).find(xml => xml.includes('>' + value + '<')); assert.match(cell, /<w:jc w:val="right"\/>/, value); assert.doesNotMatch(cell, /w:left="[1-9]/, value); }
});
await check('the headings of an unruled list keep a row of their own', async () => {
  const body = [['000007', 'North', 'Pens', '500', '-15.0%'], ['000120', 'South', 'Notebooks', '1,477', '-11.3%'], ['000233', 'East', 'Paper clips', '2,454', '-7.6%'], ['000346', 'Central', 'Ink', '3,431', '-3.9%'], ['000459', 'North', 'Pens', '4,408', '-0.2%'], ['000572', 'South', 'Notebooks', '5,385', '3.5%']];
  for (const heads of [['Code', 'Region', 'Product', 'Budget', 'Change'], ['編號', '地區', '品名', '預算', '差異']]) {
    const result = await convert(await pdf(({page}) => {
      const {text, right} = page(), font = heads[0] === 'Code' ? 'regular' : 'cjk', xs = [50, 100, 150];
      [heads, ...body].forEach((row, line) => row.forEach((value, index) => (index < 3 ? text(value, xs[index], 100 + line * 14, {font: line ? 'regular' : font}) : right(value, index === 3 ? 262 : 318, 100 + line * 14, {font: line ? 'regular' : font}))));
    }, {cjk: heads[0] !== 'Code'}));
    assert.deepEqual(cells(result.tables[0]), [heads, ...body]);
  }
});
await check('an open corner does not swallow the cell beside it', async () => {
  const result = await convert(await pdf(({page}) => {
    const {text, line} = page(); line(50, 100, 350, 100); line(50, 160, 350, 160); line(50, 100, 50, 160); line(350, 100, 350, 160); line(250, 100, 250, 160); line(250, 130, 350, 130); line(150, 130, 250, 130); line(150, 130, 150, 160);
    text('Address of the buyer and of the shop', 60, 120, {size: 10}); text('Phone', 160, 150, {size: 10}); text('Fax', 260, 120, {size: 10}); text('Mail', 260, 150, {size: 10});
  }));
  assert.deepEqual(cells(result.tables[0]).flat().filter(Boolean), ['Address of the buyer and of the shop', 'Fax', 'Phone', 'Mail']);
});
await check('three-line and borderless tables, with wrapped cells', async () => {
  const bytes = await pdf(({page}) => {
    const p = page(); let y = 100;
    for (const rule of [86, 106, 162]) p.line(72, rule, 420, rule);
    for (const row of [['Method', 'Precision', 'Recall'], ['Baseline', '0.71', '0.64'], ['Ours', '0.93', '0.90'], ['Ours, no OCR', '0.95', '0.88']]) { row.forEach((value, index) => p.text(value, [76, 220, 340][index], y)); y += 18; }
    y = 230; p.text(english.slice(0, 80), 72, 200);
    for (const [a, b, c] of [['North', '1,204', '88,120'], ['Central', '987', '61,004'], ['South', '1,530', '99,870'], ['East', '212', '12,300']]) { p.text(a, 72, y); p.right(b, 260, y); p.right(c, 400, y); y += 20; }
    y = 360;
    for (const [a, lines, c] of [['Paragraphs', ['Lines that were wrapped by the page are', 'joined so that the text can be edited.'], 'done'], ['Tables', ['Rules or alignment decide the grid.'], 'done'], ['Pictures', ['Original pixels are kept together with', 'their clipping.'], 'open']]) { p.text(a, 72, y); p.text(c, 420, y); for (const line of lines) { p.text(line, 170, y); y += 15; } y += 8; }
  });
  const result = await convert(bytes);
  assert.equal(result.tables.length, 3);
  assert.deepEqual(cells(result.tables[0])[3], ['Ours, no OCR', '0.95', '0.88']);
  assert.deepEqual(cells(result.tables[1]), [['North', '1,204', '88,120'], ['Central', '987', '61,004'], ['South', '1,530', '99,870'], ['East', '212', '12,300']]);
  assert.deepEqual(cells(result.tables[2])[0], ['Paragraphs', 'Lines that were wrapped by the page are joined so that the text can be edited.', 'done']);
  assert.equal(cells(result.tables[2]).length, 3); assert.equal(result.tables[2].split('<w:p>').length - 1, 9, 'a sentence of two lines is one paragraph');
});
await check('prose, forms and contents lines are not turned into tables', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const p = page(); let y = 90;
    for (const [a, b] of [['Applicant: Alex', 'Date: 2026-12-22'], ['Unit: Research', 'Number: 00123']]) { p.text(a, 72, y); p.text(b, 330, y); y += 20; }
    y += 10;
    for (const [title, number] of [['1 Introduction', '1'], ['2 Methods', '4'], ['3 Results', '12']]) { const dots = '.'.repeat(Math.floor((430 - fonts.regular.widthOfTextAtSize(title + number, 11)) / fonts.regular.widthOfTextAtSize('.', 11))); p.text(title + ' ' + dots + ' ' + number, 72, y); y += 17; }
    y += 10;
    for (const line of wrap(english, fonts.regular, 11, 440)) { p.text(line, 72, y); y += 16; }
  });
  const result = await convert(bytes);
  assert.equal(result.tables.length, 0);
  assert.equal(result.filled.length, 6);
  assert.match(result.filled[0].xml, /<w:tab w:val="left"/);
  assert.match(result.filled[3].xml, /w:leader="dot"/); assert.equal(result.filled[4].text, '3 Results12');
});
await check('text colours, highlight, underline and white text without a backdrop', async () => {
  const bytes = await pdf(({page}) => {
    const p = page();
    p.text('Plain ', 72, 100); p.text('red ', 102, 100, {color: 'C00000'}); p.text('blue', 124, 100, {color: '005AB5'});
    p.text('Underlined words', 72, 130); p.line(72, 132, 155, 132);
    p.box(72, 148, 60, 14, 'FFFF00'); p.text('highlight', 74, 159); p.text('after', 140, 159);
    p.text('WHITE ON PAPER', 72, 200, {color: 'FFFFFF'});
  });
  const result = await convert(bytes), run = value => result.xml.split('<w:r>').find(part => part.includes('>' + value));
  assert.match(run('red'), /w:color w:val="C00000"/); assert.match(run('blue'), /w:color w:val="005AB5"/);
  assert.match(run('Underlined'), /<w:u w:val="single"/); assert.match(run('highlight'), /w:fill="FFFF00"/); assert.ok(!/w:shd/.test(run('after')));
  assert.ok(result.text.includes('WHITE ON PAPER') && !result.xml.includes('FFFFFF'), 'invisible text turns black instead of vanishing');
});
await check('pictures keep their pixels, size and place; drawings stay vectors', async () => {
  const pixels = new Uint8Array(40 * 20 * 4); for (let i = 0; i < pixels.length; i += 4) pixels.set(i % 160 < 80 ? [200, 30, 30, 255] : [30, 30, 200, 255], i);
  const png = (await encodePNG(pixels, 40, 20)).bytes;
  const bytes = await pdf(async ({page, doc, fonts}) => {
    const p = page(), image = await doc.embedPng(png); let y = 90;
    for (const line of wrap(english, fonts.regular, 11, 440)) { p.text(line, 72, y); y += 16; }
    p.page.drawImage(image, {x: 200, y: 842 - 300, width: 200, height: 100});
    p.text('Figure 1. Two halves', 240, 320);
    for (const [index, height] of [20, 45, 70, 90].entries()) { p.box(120 + index * 60, 480 - height, 40, height, '2F6FB2'); p.text('Q' + (index + 1), 132 + index * 60, 494, {size: 9}); }
    for (const [index, value] of ['0', '50', '100'].entries()) { p.line(108, 480 - index * 45, 112, 480 - index * 45); p.right(value, 104, 483 - index * 45, {size: 9}); }
    p.line(112, 380, 112, 480); p.line(112, 480, 360, 480);
  });
  const result = await convert(bytes), media = Object.keys(result.zip.files).filter(name => /^word\/media\/./.test(name));
  assert.equal(media.length, 1);
  const saved = await result.zip.file(media[0]).async('uint8array'); assert.deepEqual([...saved.slice(1, 4)], [80, 78, 71]); assert.equal(new DataView(saved.buffer, saved.byteOffset).getUint32(16), 40);
  assert.match(result.xml, /<wp:inline[^>]*><wp:extent cx="2540000" cy="1270000"\/>/);
  assert.ok(result.xml.indexOf('later.') < result.xml.indexOf('2540000') && result.xml.indexOf('2540000') < result.xml.indexOf('Figure 1'), 'picture stays between its neighbours');
  assert.ok((result.xml.match(/<a:custGeom>/g) || []).length >= 6 && result.xml.includes('w:txbxContent'), 'chart bars and labels');
  for (const label of ['Q1', 'Q4', '100']) assert.ok(result.text.includes(label), 'chart label ' + label);
});
await check('two columns read left then right inside a column section', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const p = page(); p.text('A Two-Column Article', 190, 70, {size: 20, font: 'bold'});
    for (const [column, x] of [[0, 72], [1, 312]]) { let y = 110; for (let part = 0; part < 4; part++) { wrap((column ? 'RIGHT' : 'LEFT') + part + ' ' + english, fonts.regular, 10, 212).forEach(line => { p.text(line, x, y, {size: 10}); y += 14; }); y += 8; } }
  });
  const result = await convert(bytes);
  assert.match(result.xml, /<w:cols w:num="2"/); assert.match(result.xml, /<w:type w:val="continuous"\/>/);
  const order = ['LEFT0', 'LEFT3', 'RIGHT0', 'RIGHT3'].map(value => result.text.indexOf(value));
  assert.deepEqual([...order].sort((a, b) => a - b), order); assert.equal(result.filled.length, 9); assert.equal(result.tables.length, 0);
  assert.match(result.filled[0].xml, /Heading1/);
});
await check('columns and pages break where the source does', async () => {
  const breaks = result => (result.xml.match(/<w:br w:type="column"\/>/g) || []).length;
  const equal = await convert(await pdf(({page, fonts}) => {
    const p = page();
    for (const [column, x] of [[0, 72], [1, 312]]) { let y = 110; for (let part = 0; part < 4; part++) { wrap((column ? 'RIGHT' : 'LEFT') + part + ' ' + english, fonts.regular, 10, 212).forEach(line => { p.text(line, x, y, {size: 10}); y += 14; }); y += 8; } }
  }));
  assert.equal(breaks(equal), 1, 'equal columns that end above the page bottom');
  assert.match(equal.filled.find(item => item.text.startsWith('RIGHT0')).xml, /w:type="column"/);
  const running = await convert(await pdf(({page, fonts}) => {
    const p = page(), lines = Array.from({length: 5}, (_, part) => [...wrap('PART' + part + ' ' + english, fonts.regular, 10, 212), '']).flat(), half = Math.ceil(lines.length / 2);
    lines.forEach((line, index) => { if (line) p.text(line, index < half ? 72 : 312, 110 + (index % half) * 14, {size: 10}); });
  }));
  assert.equal(running.filled.length, 5, 'the paragraph across the columns stays whole'); assert.equal(breaks(running), 1);
  assert.match(running.filled.find(item => item.text.startsWith('PART2')).xml, /<\/w:t><\/w:r><w:r>.*w:type="column"/);
  const full = await convert(await pdf(({page, fonts}) => {
    for (let sheet = 0; sheet < 2; sheet++) { const p = page(); for (const x of [72, 312]) { let y = 80; for (let part = 0; part < 8; part++) { wrap('S' + sheet + part + ' ' + english, fonts.regular, 10, 212).forEach(line => { p.text(line, x, y, {size: 10}); y += 13; }); y += 8; } } }
  }));
  assert.equal(breaks(full), 2, 'full columns as well'); assert.equal(attributes(full.xml, 'w:pageBreakBefore').length, 1);
});
await check('headings, numbered and bulleted lists', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const p = page(); let y = 80;
    const para = () => { for (const line of wrap(english, fonts.regular, 11, 440)) { p.text(line, 72, y); y += 16; } y += 10; };
    p.text('Annual report', 72, y, {size: 22, font: 'bold'}); y += 34; para();
    p.text('Findings', 72, y, {size: 15, font: 'bold'}); y += 24; para();
    for (const [index, value] of ['Collect the records', 'Label every error', 'Compare the results'].entries()) { p.text(index + 1 + '.', 72, y); p.text(value, 92, y); y += 17; }
    y += 8; for (const value of ['First point', 'Second point']) { p.text('•', 72, y); p.text(value, 90, y); y += 17; }
    y += 8; p.text('7.', 72, y); p.text('A lone number stays as typed', 92, y);
  });
  const result = await convert(bytes), find = value => result.filled.find(item => item.text.includes(value));
  assert.match(find('Annual report').xml, /Heading1/); assert.match(find('Findings').xml, /Heading2/); assert.ok(!/Heading/.test(find('Portable').xml));
  assert.equal(result.filled.filter(item => item.xml.includes('<w:numPr>')).length, 5);
  assert.equal(find('Collect').text, 'Collect the records'); assert.match(find('lone number').text, /^7\./);
  const numbering = await result.zip.file('word/numbering.xml').async('string'); assert.match(numbering, /w:numFmt w:val="decimal"/); assert.match(numbering, /w:lvlText w:val="•"/);
  assert.match(await result.zip.file('word/styles.xml').async('string'), /w:styleId="Heading2"/);
});
await check('paragraphs and tables continue across pages; headers become headers', async () => {
  const bytes = await pdf(({page, fonts}) => {
    const lines = wrap(Array(36).fill(english).join(' '), fonts.regular, 11, 440), size = 42;
    for (let index = 0; index * size < lines.length; index++) {
      const p = page(); p.text('Quarterly review', 72, 40, {size: 9}); p.text('Page ' + (index + 1), 280, 815, {size: 9});
      lines.slice(index * size, (index + 1) * size).forEach((line, row) => p.text(line, 72, 90 + row * 16.5));
    }
  });
  const result = await convert(bytes), pages = (await P.PDFDocument.load(bytes)).getPageCount();
  assert.ok(pages > 1); assert.equal(result.filled.length, 1, 'one paragraph across ' + pages + ' pages');
  assert.equal(attributes(result.xml, 'w:lastRenderedPageBreak').length, pages - 1);
  assert.equal((result.xml.match(/<w:br w:type="page"\/>/g) || []).length, pages - 1, 'each page starts with its own line, inside the paragraph');
  assert.equal(words(await result.zip.file('word/header1.xml').async('string')), 'Quarterly review');
  // Word shows the number of a simple field in the paragraph font, so each part of the field carries the size.
  const footer = await result.zip.file('word/footer1.xml').async('string'), field = footer.slice(footer.indexOf('fldCharType="begin"') - 200);
  assert.match(footer, /<w:instrText[^>]*> PAGE <\/w:instrText>/); assert.ok(!footer.includes('fldSimple')); assert.ok(attributes(field, 'w:sz').filter(value => value.includes('"18"')).length >= 5, 'page number keeps its size');
  assert.ok(!result.text.includes('Quarterly review'));
  const long = await convert(await pdf(({page}) => {
    for (let part = 0; part < 2; part++) {
      const p = page(), rows = 31; [72, 200, 420].forEach(x => p.line(x, 80, x, 80 + rows * 22)); for (let row = 0; row <= rows; row++) p.line(72, 80 + row * 22, 420, 80 + row * 22);
      p.text('Code', 77, 96, {font: 'bold'}); p.text('State', 205, 96, {font: 'bold'}); for (let row = 1; row < rows; row++) { p.text('A' + (part * 30 + row), 77, 96 + row * 22); p.text('ready', 205, 96 + row * 22); }
    }
  }));
  assert.equal(long.tables.length, 1); assert.equal(cells(long.tables[0]).length, 61, 'the repeated header row is stored once'); assert.equal(attributes(long.tables[0], 'w:pageBreakBefore').length, 1, 'the row that starts a page'); assert.match(long.tables[0], /<w:pageBreakBefore\/>(?:(?!<\/w:p>).)*A31/); assert.match(long.tables[0], /<w:tblHeader\/>/);
  // Word adds the rule to the row height: 22 pt in the source is 21.25 + 0.75.
  assert.deepEqual([...new Set(attributes(long.tables[0], 'w:trHeight').map(value => Number(/w:val="(\d+)"/.exec(value)[1])))], [425]);
});
await check('form field values, picked page order and page sizes', async () => {
  const doc = await P.PDFDocument.create(), first = doc.addPage([595, 842]), form = doc.getForm(), field = form.createTextField('name');
  first.drawText('Name', {x: 72, y: 700, size: 11}); field.setText('Alex Chen'); field.addToPage(first, {x: 120, y: 692, width: 200, height: 20});
  doc.addPage([842, 595]).drawText('Second page', {x: 72, y: 500, size: 11});
  const bytes = await doc.save(), result = await convert(bytes); assert.ok(result.text.includes('Alex Chen'));
  const picked = await convert(bytes, {range: '2,1'}); assert.ok(picked.text.indexOf('Second page') < picked.text.indexOf('Name'));
  assert.deepEqual(attributes(picked.xml, 'w:pgSz').map(value => /w:w="(\d+)"/.exec(value)[1]), ['16840', '11900']);
});
await check('no character is lost, even on crowded pages', async () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pieces = ['alpha', '42', 'two words', '(a) x', '9.5%', 'Total', 'x', '2026-12-22'];
  const placed = [], bytes = await pdf(({page}) => { for (let count = 0; count < 3; count++) { const p = page(); for (let index = 0; index < 160; index++) { const value = pieces[Math.floor(random() * pieces.length)]; placed.push(value); p.text(value, 20 + random() * 500, 60 + random() * 720, {size: [6, 9, 12, 18][Math.floor(random() * 4)]}); } for (let index = 0; index < 12; index++) { const y = 60 + random() * 700, x = 20 + random() * 300; p.line(x, y, x + random() * 250, y); p.line(x, y, x, y + random() * 200); } } });
  const result = await convert(bytes), count = value => [...compact(value)].reduce((total, char) => total.set(char, (total.get(char) || 0) + 1), new Map()), have = count(result.text);
  for (const [char, total] of count(placed.join(''))) assert.ok((have.get(char) || 0) >= total, `"${char}" ${have.get(char)} of ${total}`);
});
await check('model input without geometry, and cancellation', async () => {
  const layout = layoutDocument([{number: 1, width: 600, height: 800, items: [{text: 'Only text', x: 40, y: 40, width: 60, height: 12, fontSize: 12}], images: []}]);
  assert.equal(layout.pages[0].parts[0].columns[0].blocks[0].text, 'Only text'); assert.equal(layout.fallbacks, 0);
  const bytes = await pdf(({page}) => page().text('Cancel me', 72, 90)), controller = new AbortController();
  await assert.rejects(engine.process({format: 'docx', file: {name: 'x.pdf', bytes}, signal: controller.signal, onProgress: () => controller.abort()}), {name: 'AbortError'});
});
await check('forms: blanks, small boxes, framed words and thick double borders', async () => {
  const {xml, tables, text} = await convert(await pdf(({page}) => {
    const p = page(), frame = (x, y, width, height, thickness = 0.7) => p.page.drawRectangle({x, y: 842 - y - height, width, height, borderColor: rgb('000000'), borderWidth: thickness});
    p.text('Applicant:', 72, 90); p.line(130, 92, 260, 92); p.text('(signature)', 266, 90);
    frame(72, 111, 9, 9); p.text('I agree to the terms', 90, 120);
    frame(72, 140, 52, 18); p.text('Form A', 80, 153); p.text('Application for a parking permit', 130, 153);
    frame(72, 200, 400, 120, 2.2); frame(76, 204, 392, 112, 0.7); p.line(76, 240, 468, 240); p.line(200, 204, 200, 316);
    p.text('Item', 84, 226); p.text('Date', 210, 226); p.text('Registration', 84, 270); p.text('May 4 to May 8', 210, 270);
  }));
  assert.match(text, /Applicant:\s?_{8,}\s?\(signature\)/); assert.ok(!/_\s?I agree/.test(text), 'a tick box is no blank');
  assert.match(xml, /<w:bdr [^>]*\/>.*?Form A/s); assert.equal(tables.length, 1); assert.equal(text.split('Registration').length, 2, 'stored once');
});
await check('rules close under aligned columns make a table, blanks and underlines stay', async () => {
  const rows = [['SKU', 'Product', '6,310'], ['P928', 'Paper A4', '4,128'], ['P288', 'Whiteboard', '6,549'], ['P465', 'Desk lamp', '3,812']];
  const table = await convert(await pdf(({page}) => { const p = page(); rows.forEach((row, index) => { const y = 100 + index * 15; p.text(row[0], 74, y, {size: 10}); p.text(row[1], 160, y, {size: 10}); p.right(row[2], 330, y, {size: 10}); p.line(72, y + 3, 338, y + 3); }); }));
  assert.equal(table.tables.length, 1); assert.ok(!table.text.includes('_')); assert.equal(attributes(table.tables[0], 'w:tr').length, 4); assert.equal(attributes(table.xml, 'w:u').length, 0);
  const form = await convert(await pdf(({page}) => { const p = page(); for (const y of [100, 124]) { p.text('Name:', 72, y); p.line(110, y + 2, 230, y + 2); p.text('Phone:', 250, y); p.line(290, y + 2, 410, y + 2); } p.text('Signed in full', 72, 160); p.line(72, 162, 142, 162); }));
  assert.equal(form.text.match(/_{8,}/g)?.length, 4); assert.ok(attributes(form.xml, 'w:u').length >= 1);
});
await check('a new page starts where the source starts one', async () => {
  const {xml, filled} = await convert(await pdf(({page}) => { for (const name of ['One', 'Two', 'Three']) { const p = page(); p.text('Part ' + name, 72, 90, {size: 18, font: 'bold'}); for (let row = 0; row < 4; row++) p.text('Short entry ' + (row + 1), 72, 130 + row * 24); } }));
  assert.equal(attributes(xml, 'w:pageBreakBefore').length, 2);
  assert.equal(filled.length, 15, 'widely set short lines stay apart');
});
await check('boxes joined by arrows become one drawing', async () => {
  const {xml, tables} = await convert(await pdf(({page}) => {
    const p = page(); p.text('How to apply', 72, 90);
    ['Send the form', 'Wait for the review', 'Pay the fee'].forEach((label, index) => { const y = 120 + index * 70; p.page.drawRectangle({x: 120, y: 842 - y - 30, width: 180, height: 30, borderColor: rgb('000000'), borderWidth: 0.8}); p.text(label, 140, y + 19); if (index < 2) { p.line(210, y + 30, 210, y + 70); p.line(210, y + 70, 206, y + 62); p.line(210, y + 70, 214, y + 62); } });
  }));
  assert.equal(tables.length, 0); assert.equal(attributes(xml, 'wpg:wgp').length, 1);
  for (const label of ['Send the form', 'Wait for the review', 'Pay the fee']) assert.ok(words(xml).includes(label), label);
});
await check('text between two three-line tables stays between them', async () => {
  const {text, tables} = await convert(await pdf(({page}) => {
    const p = page(), table = (y, rows) => { rows.forEach((row, index) => { p.text(row[0], 76, y + index * 17); p.right(row[1], 240, y + index * 17); p.right(row[2], 330, y + index * 17); }); p.line(72, y + 5, 340, y + 5); };
    table(90, [['Model', 'Old', 'New'], ['Alpha', '18', '48'], ['Beta', '22', '59'], ['Gamma', '31', '60']]);
    ['The second model made fewer mistakes in two of the four sets that were compared here,', 'and it kept its lead when the pictures were larger than those of the first round.'].forEach((line, index) => p.text(line, 72, 170 + index * 15));
    table(230, [['Scale', 'Old', 'New'], ['Single', '25', '17'], ['Double', '23', '16'], ['Triple', '53', '41']]);
  }));
  const at = ['Gamma', 'The second model', 'the first round', 'Scale', 'Triple'].map(value => text.indexOf(value));
  assert.ok(tables.length >= 2); assert.ok(at.every((value, index) => value >= 0 && (!index || value > at[index - 1])), at.join());
});
await check('Chinese: letter spacing and vertical cells', async () => {
  const {xml, text} = await convert(await pdf(({page, fonts}) => {
    const p = page(); p.page.pushOperators(P.setCharacterSpacing(4)); p.text('課程報名簡章目錄', 180, 90, {size: 20, font: 'cjk'}); p.page.pushOperators(P.setCharacterSpacing(0));
    for (const y of [130, 160, 420]) p.line(72, y, 472, y); for (const x of [72, 272, 472]) p.line(x, 130, x, 420);
    // Set a little tighter than its size, with no room to spare.
    p.page.pushOperators(P.setCharacterSpacing(-0.25)); p.text('報名資料寄送地址及收件人', 74, 152, {size: 16, font: 'cjk'}); p.page.pushOperators(P.setCharacterSpacing(0));
    p.text('備註', 280, 150, {font: 'cjk'});
    const column = (value, x) => [...value].forEach((char, index) => p.text(char, x, 190 + index * 15, {size: 14, font: 'cjk'}));
    column('臺北市中山路一段', 230); column('學生服務中心收', 190); column('請附上回郵信封', 430); column('以便寄回文件', 400);
  }, {cjk: true}));
  assert.ok(text.includes('課程報名簡章目錄'), 'no spaces between spaced letters'); assert.match(xml, /<w:spacing w:val="80"\/>/);
  assert.match(xml, /<w:spacing w:val="-\d"\/>/, 'tight text keeps its width');
  // Word lays every letter on its side with tbRl; tbRlV keeps them upright.
  assert.deepEqual(attributes(xml, 'w:textDirection'), Array(2).fill('<w:textDirection w:val="tbRlV"/>'));
  assert.ok(text.indexOf('臺北市中山路一段') >= 0 && text.indexOf('臺北市中山路一段') < text.indexOf('學生服務中心收'), 'columns run from the right');
});
await check('letters lying on their side keep that direction', async () => {
  const {tables, text} = await convert(await pdf(({page}) => {
    const p = page(); for (const y of [100, 220]) p.line(72, y, 472, y); for (const x of [72, 380, 472]) p.line(x, 100, x, 220);
    p.text('100-01', 100, 125);
    [...'學生服務中心收件組'].forEach((char, index) => p.text(char, 100 + index * 26, 160, {size: 18, font: 'cjk', rotate: 90}));
    [...'申請編號'].forEach((char, index) => p.text(char, 430, 125 + index * 25, {size: 14, font: 'cjk', rotate: 90}));
  }, {cjk: true}));
  assert.equal(tables.length, 1); assert.deepEqual(attributes(tables[0], 'w:textDirection'), Array(2).fill('<w:textDirection w:val="lrTbV"/>')); assert.match(tables[0], /<w:spacing w:val="160"\/>/, '26 pt from letter to letter at 18 pt');
  assert.ok(text.includes('學生服務中心收件組') && text.includes('申請編號'));
});
await check('Word: fonts, page tops, full rows, tight labels and symbols', async () => {
  const {zip, xml, tables, text} = await convert(await pdf(({page}) => {
    page().text('Cover', 72, 200, {size: 20});
    for (const top of [60, 150]) { const p = page(); for (let row = 0; row < 3; row++) p.text('一般測試段落文字' + (row + 1) + '。', 72, top + row * 40, {font: 'cjk'}); }
    const p = page(), size = 14, wide = size * 3 + 0.6;
    for (const y of [60, 80]) p.line(72, y, 72 + wide, y); for (const x of [72, 72 + wide]) p.line(x, 60, x, 80); p.text('標籤甲', 72.3, 75, {size, font: 'cjk'});
    // A stacked label beside lines that fill their row: its height must stay.
    for (const y of [120, 200]) p.line(72, y, 400, y); for (const x of [72, 100, 400]) p.line(x, 120, x, 200);
    [...'直排標籤'].forEach((char, index) => p.text(char, 80, 137 + index * 15, {size: 14, font: 'cjk'}));
    for (let row = 0; row < 5; row++) p.text('格內測試文字內容' + (row + 1), 106, 133 + row * 15.5, {size: 11, font: 'cjk'});
  }, {cjk: true}));
  const styles = await zip.file('word/styles.xml').async('string'), body = /<w:style [^>]*w:styleId="Normal">.*?<\/w:style>/s.exec(styles)[0], east = /w:eastAsia="([^"]*)"/;
  assert.equal(east.exec(body)?.[1], east.exec(styles)[1], 'Word ignores the East Asian font of the defaults'); assert.match(styles, /<w:autoSpaceDE w:val="0"\/><w:autoSpaceDN w:val="0"\/>/);
  const margins = [...xml.matchAll(/<w:pgMar w:top="(\d+)"/g)].map(match => +match[1]);
  assert.ok(margins.some(value => Math.abs(value - 1000) < 120) && margins.some(value => value > 2600), 'each page keeps its own top: ' + margins.join());
  assert.match(tables[0], /標籤甲/); assert.match(tables[0], /<w:spacing w:val="-\d+"\/>/, 'a label as wide as its cell stays on one line');
  const fixed = [...xml.matchAll(/<w:trHeight w:val="(\d+)" w:hRule="exact"/g)].map(match => +match[1]);
  assert.ok(fixed.length && fixed.every(value => value > 1000), 'a fixed row never hides its text: ' + fixed.join()); assert.ok(text.includes('格內測試文字內容5'));
});
await check('symbol fonts never name real characters', async () => {
  const item = (value, x, y, fontName) => ({text: value, x, y: y - 9, width: value.length * 6, height: 12, fontSize: 12, fontName, baseline: [x, y]});
  const bytes = await pdf(({page}) => { page().text('x', 72, 90); });
  assert.ok(bytes.length); const laid = layoutDocument([{number: 1, width: 595, height: 842, images: [], items: [item('⚫', 72, 100, 'Wingdings-Regular'), item('First entry of the list', 90, 100, 'Helvetica')]}]);
  assert.equal(laid.pages[0].parts[0].columns[0].blocks[0].marker?.bullet, '●');
});
await check('a wrong character table is repaired from the order of the font', async () => {
  const decoder = new TextDecoder('big5'), first = 900, names = {}, shown = {};
  for (let index = 0; index < 60; index++) { names[first + index] = decoder.decode(new Uint8Array([0xa4, 0x40 + index])); shown[first + index] = 1; }
  const right = {...names}; names[first + 20] = names[first + 5]; names[first + 41] = ' '; names[33] = '（';
  const read = glyphReader({composite: true, toUnicode: {_map: names}, toFontChar: shown}), show = code => read({originalCharCode: code, unicode: names[code], width: 1000});
  assert.equal(show(first + 20), right[first + 20]); assert.equal(show(first + 41), right[first + 41]); assert.equal(show(33), ' '); assert.equal(show(first + 7), right[first + 7]);
  const plain = {}; for (let index = 0; index < 60; index++) plain[index + 1] = String.fromCodePoint(0x4e00 + index * 37); plain[9] = plain[8];
  const other = glyphReader({composite: true, toUnicode: {_map: plain}, toFontChar: Object.fromEntries(Object.keys(plain).map(code => [code, 1]))});
  assert.equal(other ? other({originalCharCode: 9, unicode: plain[9], width: 1000}) : plain[9], plain[9], 'other fonts keep their names');
});
console.log(`${checks.length} Word layout checks passed`);
process.exit(0);
