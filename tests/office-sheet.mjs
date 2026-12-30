// PDF -> Excel in plain Node with the vendored pdf-lib, pdf.js and JSZip. Each
// case draws a printed worksheet, converts it with the real engine and reads
// the XLSX back: rows, columns, merged cells, stored numbers and formats.
// No browser and no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.DOMMatrix ??= class { constructor(m = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } };
for (const file of ['vendor/jszip.min.js', 'vendor/pdf-lib.min.js', 'vendor/fontkit.umd.min.js', 'js/pdf-tools.js']) vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), {filename: file});
const P = globalThis.PDFLib;
const pdfjs = await import(pathToFileURL(path.join(root, 'vendor/pdfjs/pdf.mjs')).href);
const asset = dir => path.join(root, 'vendor/pdfjs', dir).split(path.sep).join('/') + '/';
globalThis.Pdf4AgentFileEngines = {pdfjs: async () => pdfjs, pdfOptions: {cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), verbosity: 0}};
const engine = await import('../js/pdf-office-export.js');
const {readValue, showValue, columnHints} = await import('../js/office-export-values.js');

const cjkFont = fs.readFileSync(path.join(root, 'fonts/NotoSansTC-Regular.otf'));
const rgb = hex => P.rgb(...[0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16) / 255));
/** Draws one page and gives the worksheet that comes back. */
async function sheet(draw, {cjk: wide = false} = {}) {
  const doc = await P.PDFDocument.create(); doc.registerFontkit(globalThis.fontkit);
  const latin = await doc.embedFont(P.StandardFonts.Helvetica), cjk = wide && await doc.embedFont(cjkFont, {subset: true}), page = doc.addPage([595, 842]);
  const fontOf = value => /^[\x20-\x7e]*$/.test(value) ? latin : cjk;
  const tools = {
    left: (value, x, y, size = 10) => page.drawText(value, {x, y: 842 - y, size, font: fontOf(value)}),
    right: (value, x, y, size = 10) => tools.left(value, x - fontOf(value).widthOfTextAtSize(value, size), y, size),
    centre: (value, x, y, size = 10) => tools.left(value, x - fontOf(value).widthOfTextAtSize(value, size) / 2, y, size),
    line: (x0, y0, x1, y1, thickness = 0.7) => page.drawLine({start: {x: x0, y: 842 - y0}, end: {x: x1, y: 842 - y1}, thickness}),
    box: (x, y, width, height, color) => page.drawRectangle({x, y: 842 - y - height, width, height, color: rgb(color)}),
    /** One text object for the whole line: only positions part the cells. */
    once: (row, edges, y, size = 10) => {
      let at = 0;
      page.pushOperators(P.pushGraphicsState(), P.beginText(), P.setFontAndSize(page.node.newFontDictionary('F', latin.ref), size), P.moveText(0, 842 - y),
        ...row.flatMap((value, index) => { const edge = edges[index], x = Array.isArray(edge) && edge[1] !== 'left' ? edge[0] - latin.widthOfTextAtSize(value, size) : [edge].flat()[0], step = x - at; at = x; return [P.moveText(step, 0), P.showText(latin.encodeText(value))]; }), P.endText(), P.popGraphicsState());
    },
    grid: (xs, ys) => { for (const x of xs) tools.line(x, ys[0], x, ys.at(-1)); for (const y of ys) tools.line(xs[0], y, xs.at(-1), y); },
    /** Rows of a table without rulings. Edges: number is left, [number] is right aligned. */
    rows: (rows, edges, y, step) => rows.forEach((row, index) => row.forEach((value, column) => value && (Array.isArray(edges[column]) ? tools.right(value, edges[column][0], y + index * step) : tools.left(value, edges[column], y + index * step)))),
  };
  await draw(tools);
  const bytes = await doc.save(), [output] = await engine.process({format: 'xlsx', file: {name: 'case.pdf', bytes}, options: {}});
  const zip = await JSZip.loadAsync(output.bytes), xml = await zip.file('xl/worksheets/sheet1.xml').async('string'), styles = await zip.file('xl/styles.xml').async('string');
  const plain = value => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const codes = new Map([...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map(match => [match[1], plain(match[2])]));
  const inside = name => styles.slice(styles.indexOf('<' + name + ' '), styles.indexOf('</' + name + '>'));
  const records = [...inside('cellXfs').matchAll(/<xf numFmtId="(\d+)" fontId="\d+" fillId="(\d+)" borderId="(\d+)".*?<alignment ([^>]*)\/>/g)].map(match => ({format: codes.get(match[1]), fill: +match[2], border: +match[3], alignment: match[4]}));
  const fills = [...inside('fills').matchAll(/<fill>.*?<\/fill>/g)].map(match => /fgColor rgb="FF(\w{6})"/.exec(match[0])?.[1]), borders = [...inside('borders').matchAll(/<border>.*?<\/border>/g)].map(match => match[0]);
  const cells = {}, grid = [];
  for (const [, ref, style, body = ''] of xml.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"(?: t="\w+")?(?:\/>|>(.*?)<\/c>)/g)) {
    const number = /<v>(.*?)<\/v>/.exec(body)?.[1], look = records[style], column = [...ref.match(/[A-Z]+/)[0]].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0) - 1, row = +ref.match(/\d+/)[0] - 1;
    const text = number === undefined ? plain([...body.matchAll(/<t[^>]*>(.*?)<\/t>/gs)].map(match => match[1]).join('')) : showValue(number, look.format);
    cells[ref] = {text, value: number === undefined ? null : Number(number), ...look, shade: fills[look.fill], edges: borders[look.border]};
    (grid[row] ||= [])[column] = text;
  }
  const table = grid.filter(row => row?.some(Boolean)).map(row => Array.from(row, value => value || ''));
  return {cells, table, xml, merges: [...xml.matchAll(/<mergeCell ref="([^"]*)"/g)].map(match => match[1]), find: text => Object.entries(cells).find(([, cell]) => cell.text === text), output};
}
const trim = rows => rows.map(row => { const copy = [...row]; while (copy.length && !copy.at(-1)) copy.pop(); return copy; });
let checks = 0;
async function check(name, run) {
  try { await run(); checks++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name); throw error; }
}

await check('printed numbers, amounts, percentages and dates become values', () => {
  const day = (year, month, date) => (Date.UTC(year, month - 1, date) - Date.UTC(1899, 11, 30)) / 864e5;
  for (const [text, value] of [['0', 0], ['120', 120], ['-5', -5], ['\u22125.5', -5.5], ['1,234,567.80', 1234567.8], ['NT$89.50', 89.5], ['US$1,200', 1200], ['-NT$300', -300], ['NT$-300', -300], ['(1,234)', -1234], ['12.5%', 0.125], ['0.05%', 0.0005], ['+3.2%', 0.032], ['1,500元', 1500], ['2026/12/05', day(2026, 12, 5)], ['2026-1-9', day(2026, 1, 9)], ['2026年3月1日', day(2026, 3, 1)], ['2026/12/05 13:30', day(2026, 12, 5) + 0.5625]]) {
    const read = readValue(text);
    assert.ok(read, text + ' is a value'); assert.ok(Math.abs(read.value - value) < 1e-9, `${text}: ${read.value}`); assert.equal(showValue(read.value, read.format), text.replace('\u2212', '-'), text + ' shows again');
  }
});
await check('codes, times and unclear dates stay text', () => {
  for (const text of ['00123', '1:30', '02-2345-6789', '0912-345-678', '115/12/05', '12/05/2026', '2026/13/01', '2026/2/30', '1,23', '12,34,567', '1234567890123456', '=1+1', '3-5', 'A-77', '(1)', '1.2.3', '1e5', '']) assert.equal(readValue(text), null, text);
  assert.equal(readValue('12345', columnHints(['00123', '12345'])), null, 'codes in the column make this one a code');
  assert.equal(readValue('(1)', columnHints(['25', '(1)'])).value, -1, 'a loss among figures');
});
await check('every stored number prints as it did', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let count = 0; count < 20000; count++) {
    const digits = Math.floor(random() * 4), size = random() * 10 ** Math.floor(random() * 11), fixed = size.toFixed(digits), [whole, fraction] = fixed.split('.'),
      text = [['', ''], ['-', ''], ['(', ')'], ['NT$', ''], ['', '%']][Math.floor(random() * 5)], body = (random() < 0.5 ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole) + (fraction ? '.' + fraction : ''), printed = text[0] + body + text[1], read = readValue(printed);
    if (read) assert.equal(showValue(read.value, read.format), printed);
  }
});
await check('a statement without rulings keeps one row per line and one column per year', async () => {
  const rows = [['Item', '2026', '2025', 'Change'], ['Revenue'], ['Products', '1,250,300', '1,100,250', '13.6%'], ['Services', '380,000', '402,100', '-5.5%'], ['Total revenue', '1,630,300', '1,502,350', '8.5%'], ['Costs'], ['Wages', '(820,000)', '(790,500)', '3.7%'], ['Rent', '(96,000)', '(96,000)', '0.0%'], ['Net income', '714,300', '615,850', '16.0%']];
  const result = await sheet(({rows: draw, line}) => { draw(rows, [50, [300], [390], [460]], 100, 15); line(50, 149, 460, 149); line(50, 209, 460, 209); });
  assert.deepEqual(trim(result.table), rows);
  assert.equal(result.cells.B7.value, -820000); assert.equal(result.cells.D3.value, 0.136); assert.equal(result.cells.B3.format, '#,##0');
  assert.match(result.cells.B5.edges, /<top style=/, 'the rule above a total is a border'); assert.doesNotMatch(result.cells.B4.edges, /<top style=/);
});
await check('columns that nearly touch stay apart', async () => {
  const rows = [['No', 'Date', 'Phone', 'Weight', 'Note'], ['PO-001', '2026-01-09', '02-2345-6789', '12.50'], ['PO-002', '', '0912-345-678', '7.00', 'one box broken'], ['PO-013', '2026-11-30', '', '', 'to confirm'], ['PO-104', '2026-12-01', '04-2222-1111', '1,050.25']];
  const result = await sheet(({rows: draw}) => draw(rows, [50, [220], 222, [380], 382], 100, 15));
  assert.deepEqual(trim(result.table), rows);
  assert.equal(result.cells.D5.value, 1050.25); assert.equal(result.cells.C2.value, null); assert.ok(result.cells.B2.value > 46000);
});
await check('a heading on the left and figures on the right share a column', async () => {
  const heads = ['Shop', 'Jan', 'Feb', 'Mar'], rows = [['North', '120', '85', '97'], ['South', '64', '1,002', '88'], ['West', '150', '95', '7']];
  const result = await sheet(({rows: draw}) => { draw([heads], [50, 120, 200, 280], 100, 15); draw(rows, [50, [195], [275], [355]], 115, 15); });
  assert.deepEqual(result.table, [heads, ...rows]);
});
await check('two cells written in one go are taken apart again', async () => {
  const rows = [['2026-01-09', '02-2345-6789', '12.50'], ['2026-02-11', '02-8765-4321', '7.00'], ['2026-11-30', '04-2222-1111', '1,050.25'], ['2026-12-01', '07-3333-2222', '8.25']];
  const result = await sheet(({once}) => rows.forEach((row, index) => once(row, [168.86, [222, 'left'], [380]], 100 + index * 15)));
  assert.deepEqual(result.table, rows);
});
await check('a ruled table keeps merged cells, shading, borders and codes', async () => {
  const xs = [50, 130, 210, 290, 370, 450], ys = [100, 120, 140, 160, 180];
  const result = await sheet(({box, line, left, centre, right}) => {
    box(50, 100, 400, 40, 'FFE699');
    for (const y of ys) line(y === 120 ? 130 : 50, y, 450, y);
    for (const x of xs) line(x, x === 210 || x === 370 ? 120 : 100, x, 180);
    centre('編號', 90, 124); centre('上半年', 210, 114); centre('下半年', 370, 114);
    ['第一季', '第二季', '第三季', '第四季'].forEach((text, index) => centre(text, 170 + index * 80, 134));
    left('00123', 53, 154); left('=A1+1', 53, 174);
    [['1,200', '1,350', '1,410', '1,600'], ['650', '700', '910', '990']].forEach((row, line_) => row.forEach((text, index) => right(text, 207 + index * 80, 154 + line_ * 20)));
  }, {cjk: true});
  assert.deepEqual(result.merges.sort(), ['A1:A2', 'B1:C1', 'D1:E1']);
  assert.deepEqual(trim(result.table), [['編號', '上半年', '', '下半年'], ['', '第一季', '第二季', '第三季', '第四季'], ['00123', '1,200', '1,350', '1,410', '1,600'], ['=A1+1', '650', '700', '910', '990']]);
  assert.equal(result.cells.A3.value, null); assert.equal(result.cells.E4.value, 990); assert.equal(result.cells.B4.format, '#,##0', 'one format in a column');
  assert.equal(result.cells.B1.shade, 'FFE699'); assert.match(result.cells.C1.edges, /<right style=/, 'the frame runs round the merged block'); assert.doesNotMatch(result.xml, /<f>/);
});
await check('rules close under the text divide rows and are no underlines', async () => {
  const rows = [['SKU', 'Product', 'Q1', 'Change'], ['P413', 'USB hub', '6,310', '-2.6%'], ['P928', 'Paper A4', '4,128', '12.2%'], ['P288', 'Whiteboard', '6,549', '16.5%'], ['P465', 'Desk lamp', '3,812', '-1.1%']];
  for (const gap of [1.5, 3, 5]) {
    const result = await sheet(({line, left, right}) => rows.forEach((row, index) => {
      const y = 100 + index * 15;
      left(row[0], 62, y); left(row[1], 130, y); right(row[2], 300, y); right(row[3], 380, y); line(60, y + gap, 388, y + gap);
    }));
    assert.deepEqual(result.table, rows, 'rule ' + gap + ' pt under the baseline');
  }
});
await check('tables side by side stay side by side', async () => {
  const result = await sheet(({grid, left, right}) => {
    grid([50, 130, 200], [100, 118, 136, 154]); grid([280, 360, 430], [100, 118, 136, 154]);
    [['Name', 'Hours'], ['Wang', '38'], ['Lin', '41']].forEach((row, index) => { left(row[0], 53, 113 + index * 18); (index ? right : left)(row[1], index ? 197 : 133, 113 + index * 18); });
    [['Item', 'Cost'], ['Travel', '4,200'], ['Tools', '18,900']].forEach((row, index) => { left(row[0], 283, 113 + index * 18); (index ? right : left)(row[1], index ? 427 : 363, 113 + index * 18); });
  });
  assert.deepEqual(result.table, [['Name', 'Hours', '', 'Item', 'Cost'], ['Wang', '38', '', 'Travel', '4,200'], ['Lin', '41', '', 'Tools', '18,900']]);
});
await check('a coloured cell stays in its row', async () => {
  const rows = [['Month', 'Sales', 'Cost'], ['January', '120', '80'], ['February', '150', '95'], ['March', '160', '90']];
  const result = await sheet(({rows: draw, box}) => { box(140, 104, 62, 15, 'B9CDE5'); draw(rows, [50, [200], [280]], 100, 15); });
  assert.deepEqual(result.table, rows); assert.equal(result.find('120')[1].shade, 'B9CDE5'); assert.equal(result.find('150')[1].shade, undefined);
});
await check('a title over the table keeps its frame and its place in the middle', async () => {
  const table = ({grid, left, right}) => { grid([50, 130, 210, 290], [140, 158, 176]); ['Item', 'Jan', 'Feb'].forEach((text, index) => left(text, 53 + index * 80, 153)); left('Pens', 53, 171); right('1,200', 207, 171); right('950', 287, 171); };
  const framed = await sheet(tools => { tools.grid([50, 290], [90, 114]); tools.centre('Sales by region', 170, 106, 12); table(tools); });
  assert.deepEqual(framed.merges, ['A1:C1']); assert.equal(framed.cells.A1.text, 'Sales by region'); assert.match(framed.cells.A1.alignment, /horizontal="center"/);
  assert.match(framed.cells.A1.edges, /<left style=.*<top style=.*<bottom style=/); assert.match(framed.cells.B1.edges, /<top style=.*<bottom style=/); assert.match(framed.cells.C1.edges, /<right style=/); assert.doesNotMatch(framed.cells.B1.edges, /<left style=|<right style=/);
  const part = await sheet(tools => { tools.grid([50, 210], [90, 114]); tools.centre('Sales', 130, 106, 12); table(tools); });
  assert.deepEqual(part.merges, ['A1:B1'], 'a frame over two columns covers these two');
  const plain = await sheet(tools => { tools.centre('Sales by region', 170, 106, 12); tools.right('in thousands', 289, 128); table(tools); });
  assert.deepEqual(plain.merges, ['A1:C1', 'A2:C2']); assert.match(plain.cells.A1.alignment, /horizontal="center"/); assert.match(plain.cells.A2.alignment, /horizontal="right"/); assert.doesNotMatch(plain.cells.A1.edges, /style=/);
});
await check('tables of unlike length under one framed title keep their cells', async () => {
  const table = (tools, x, top, names, rows, first) => { tools.grid([x, x + 60, x + 130], Array.from({length: rows + 1}, (_, index) => top + index * 18)); tools.left(names[0], x + 3, top + 13); tools.left(names[1], x + 63, top + 13); for (let index = 1; index < rows; index++) { tools.left(names[0][0] + '-' + index, x + 3, top + 13 + index * 18); tools.right(String(first + index), x + 127, top + 13 + index * 18); } };
  const column = (rows, start, name) => Array.from({length: 9}, (_, index) => index < start || index >= start + rows ? '' : index === start ? name : name[0] + '-' + (index - start));
  for (const [left, right, start, below] of [[6, 4, 0], [4, 6, 0], [4, 6, 0, true], [6, 3, 2], [3, 6, 1], [6, 4, 1, true]]) {
    const label = [left, right, start, below].join(), rows = Math.max(left, right + start), end = 118 + rows * 18;
    const result = await sheet(tools => {
      tools.grid([50, 350], [100, 118]); tools.centre('Balance', 200, 113);
      table(tools, 50, 118, ['Asset', 'Sum'], left, 100); table(tools, 220, 118 + start * 18, ['Debt', 'Owed'], right, 900);
      if (below) { tools.grid([50, 350], [end, end + 18]); tools.left('Unaudited', 53, end + 13); }
    });
    assert.deepEqual(result.merges.sort(), below ? ['A1:E1', `A${rows + 2}:E${rows + 2}`] : ['A1:E1'], label);
    const body = result.table.slice(1, rows + 1).map(row => [...row, '', '', '', ''].slice(0, 5));
    assert.deepEqual(body.map(row => row[0]), column(left, 0, 'Asset').slice(0, rows), label); assert.deepEqual(body.map(row => row[3]), column(right, start, 'Debt').slice(0, rows), label); assert.ok(body.every(row => !row[2]), label);
    for (let index = 1; index < right; index++) assert.equal(result.cells['E' + (2 + start + index)].value, 900 + index, label);
    assert.doesNotMatch(result.cells['C' + (rows + 1)]?.edges || '', left < rows ? /<left style=/ : /<right style=/, label + ' no rule runs on below the shorter table');
  }
  const apart = await sheet(tools => { table(tools, 50, 136, ['Asset', 'Sum'], 3, 100); table(tools, 220, 100, ['Debt', 'Owed'], 6, 900); });
  assert.equal(apart.cells.A3.text, 'Asset'); assert.equal(apart.cells.D1.text, 'Debt'); assert.equal(apart.cells.E6.value, 905);
  const open = await sheet(tools => { tools.centre('Balance', 200, 90, 12); table(tools, 50, 100, ['Asset', 'Sum'], 4, 100); table(tools, 220, 100, ['Debt', 'Owed'], 6, 900); });
  assert.deepEqual(open.merges, ['A1:E1']); assert.match(open.cells.A1.alignment, /horizontal="center"/);
});
await check('headings in the middle stay there below a title and a group heading', async () => {
  const xs = [50, 130, 210, 290], amounts = [['1,234', '950'], ['12,963', '-1,120'], ['88', '20,400'], ['-7,005', '3']];
  const result = await sheet(({grid, line, centre, right, left}) => {
    grid([50, 290], [100, 118]); centre('Budget', 170, 113); line(50, 118, 50, 226); line(290, 118, 290, 226); line(130, 118, 130, 226); line(210, 136, 210, 226);
    for (let y = 136; y <= 226; y += 18) line(y === 136 ? 130 : 50, y, 290, y);
    centre('Code', 90, 140); centre('Income', 210, 131); centre('Gross', 170, 149); centre('Net', 250, 149);
    amounts.forEach((row, index) => { left('0010' + index, 53, 167 + index * 18); row.forEach((text, column) => right(text, xs[column + 2] - 3, 167 + index * 18)); });
  });
  assert.deepEqual(result.merges.sort(), ['A1:C1', 'A2:A3', 'B2:C2']);
  for (const ref of ['A1', 'A2', 'B2', 'B3', 'C3']) assert.match(result.cells[ref].alignment, /horizontal="center"/, ref);
  assert.equal(result.cells.B5.value, 12963); assert.doesNotMatch(result.cells.B5.alignment || '', /horizontal="(left|center)"|indent=/);
});
await check('figures with bracketed negatives and their headings stay on the right', async () => {
  const net = ['1,020', '(3,939)', '1,858', '4,777', '(2,696)', '3,615'], ys = Array.from({length: 8}, (_, index) => 100 + index * 16);
  const ruled = await sheet(({grid, left, centre, right}) => {
    grid([50, 120, 200], ys); centre('Item', 85, 112); centre('Net', 160, 112);
    net.forEach((text, index) => { left('Item ' + index, 53, 128 + index * 16); right(text, text.endsWith(')') ? 197 : 193.5, 128 + index * 16); });
  });
  assert.match(ruled.cells.B1.alignment, /horizontal="center"/);
  for (let row = 2; row < 8; row++) assert.doesNotMatch(ruled.cells['B' + row].alignment || '', /horizontal="(left|center)"/, 'B' + row);
  assert.equal(ruled.cells.B3.value, -3939);
  const plain = await sheet(({left, right}) => { left('Code', 50, 100); right('Budget', 150, 100); left('Note', 200, 100); net.forEach((text, index) => { left('0010' + index, 50, 116 + index * 16); right('1,2' + index + '0', 150, 116 + index * 16); left('checked', 200, 116 + index * 16); }); });
  assert.match(plain.cells.B1.alignment, /horizontal="right"/);
  const middle = await sheet(({left, right, centre}) => { centre('Code', 70, 100); centre('Budget', 125, 100); centre('Note', 220, 100); net.forEach((text, index) => { left('0010' + index, 50, 116 + index * 16); right('11,2' + index + '0', 158, 116 + index * 16); left('checked', 200, 116 + index * 16); }); });
  for (const ref of ['A1', 'B1']) assert.match(middle.cells[ref].alignment, /horizontal="center"/, ref);
});
await check('paragraphs become one cell each and no word is lost', async () => {
  const lines = ['This paragraph is long enough to run over three lines of the page, so that the', 'converter has to join them again into a single cell instead of leaving every', 'line in a row of its own.'], rows = [['Name', 'Count', 'Share'], ['Alpha', '10', '25%'], ['Beta', '30', '75%']];
  const result = await sheet(({left, rows: draw}) => { left('Quarterly notes', 50, 80, 16); lines.forEach((text, index) => left(text, 50, 110 + index * 14, 12)); draw(rows, [50, [220], [320]], 190, 16); left('End of page', 50, 270); });
  const [ref] = result.find(lines.join(' ')) || []; assert.ok(ref, 'one cell holds the paragraph');
  assert.ok(result.merges.some(block => block.startsWith(ref + ':C')), 'it runs across the columns of the table');
  assert.deepEqual(trim(result.table).slice(2, 5), rows); assert.equal(result.table.at(-1)[0], 'End of page');
});
console.log(`${checks} PDF to Excel checks passed`);
process.exit(0);
