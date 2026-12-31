// Light Office -> PDF in plain Node: hidden content stays out, slide text and
// tables stay in, and no character of the bundled font loses its outline.
// Each case builds a small OOXML file, converts it with the real engine and
// reads the PDF back. No browser and no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.DOMMatrix ??= class { constructor(m = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } };

/* The engine reads OOXML with the browser's DOMParser. This is the part it uses. */
const decode = value => value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (_, hex, number, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : number ? String.fromCodePoint(Number(number)) : {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"}[name]);
class Element {
  constructor(name, parent, scope) { this.localName = name.split(':').pop(); this.parentNode = parent; this.scope = scope; this.nodes = []; this.attributes = []; }
  get children() { return this.nodes.filter(node => typeof node !== 'string'); }
  get textContent() { return this.nodes.map(node => typeof node === 'string' ? node : node.textContent).join(''); }
  getElementsByTagName(name) { return this.children.flatMap(node => [...(name === '*' || node.localName === name ? [node] : []), ...node.getElementsByTagName(name)]); }
  getElementsByTagNameNS(_, name) { return this.getElementsByTagName(name); }
  remove() { this.parentNode.nodes = this.parentNode.nodes.filter(node => node !== this); }
}
globalThis.DOMParser = class {
  parseFromString(source) {
    const top = new Element('#document', null, {}); let current = top;
    for (const [, close, name, attributes, empty, text] of source.replace(/<\?.*?\?>|<!--.*?-->/gs, '').matchAll(/<(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g)) {
      if (text != null) { current.nodes.push(decode(text)); continue; } if (close) { current = current.parentNode; continue; }
      const scope = {...current.scope}, pairs = [...attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, a, b]) => [key, decode(a ?? b)]);
      for (const [key, value] of pairs) if (key.startsWith('xmlns:')) scope[key.slice(6)] = value;
      const node = new Element(name, current, scope); node.attributes = pairs.map(([key, value]) => ({localName: key.split(':').pop(), value, namespaceURI: key.includes(':') ? scope[key.split(':')[0]] : null})); current.nodes.push(node); if (!empty) current = node;
    }
    top.documentElement = top.children[0]; top.querySelector = () => null; return top;
  }
};
globalThis.document = {currentScript: null, baseURI: pathToFileURL(root).href};
globalThis.Pdf4AgentAssets = {prepare: async () => {}, bytes: async file => new Uint8Array(fs.readFileSync(path.join(root, file)))};
for (const file of ['vendor/jszip.min.js', 'vendor/pdf-lib.min.js', 'vendor/fontkit.umd.min.js', 'js/office-lite.js']) vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), {filename: file});
const pdfjs = await import(pathToFileURL(path.join(root, 'vendor/pdfjs/pdf.mjs')).href);
const asset = dir => path.join(root, 'vendor/pdfjs', dir).split(path.sep).join('/') + '/';

const NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex"';
const rels = list => '<Relationships>' + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join('') + '</Relationships>';
async function convert(format, files, options = {}) {
  const zip = new JSZip(); for (const [name, value] of Object.entries(files)) zip.file(name, value);
  const [output] = await PDFOfficeLite.process({format, file: {name: 'case.' + format, bytes: await zip.generateAsync({type: 'uint8array'})}, options: {locale: 'en', ...options}});
  const doc = await pdfjs.getDocument({data: output.bytes.slice(), cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), verbosity: 0}).promise, pages = [], sizes = [], links = []; let pictures = 0;
  for (let number = 1; number <= doc.numPages; number++) { const page = await doc.getPage(number); sizes.push(page.view.slice(2)); links.push(...(await page.getAnnotations()).filter(item => item.subtype === 'Link').map(item => item.url || item.unsafeUrl)); pages.push((await page.getTextContent()).items.filter(item => item.str.trim())); pictures += (await page.getOperatorList()).fnArray.filter(code => code === pdfjs.OPS.paintImageXObject).length; }
  await doc.destroy(); return {output, pages, sizes, links, pictures, text: pages.map(items => items.map(item => item.str).join(' ')), all: pages.flat().map(item => item.str).join(' '), keys: output.warningKeys};
}
const cell = (ref, value, style) => `<c r="${ref}"${style ? ` s="${style}"` : ''}${typeof value === 'number' ? `><v>${value}</v>` : ` t="inlineStr"><is><t>${value}</t></is>`}</c>`;
const row = (index, cells, extra = '') => `<row r="${index}"${extra}>${Object.entries(cells).map(([col, value]) => Array.isArray(value) ? cell(col + index, ...value) : cell(col + index, value)).join('')}</row>`;
function workbook(sheets, names = '', styles = '') {
  const files = {'xl/workbook.xml': `<workbook ${NS}><sheets>${sheets.map((sheet, i) => `<sheet name="${sheet.name}" sheetId="${i + 1}"${sheet.state ? ` state="${sheet.state}"` : ''} r:id="r${i}"/>`).join('')}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}</workbook>`, 'xl/_rels/workbook.xml.rels': rels(sheets.map((_, i) => ['r' + i, 'worksheet', `worksheets/s${i}.xml`]))};
  if (styles) files['xl/styles.xml'] = styles;
  sheets.forEach((sheet, i) => { files[`xl/worksheets/s${i}.xml`] = `<worksheet>${sheet.format || ''}${sheet.cols ? `<cols>${sheet.cols}</cols>` : ''}<sheetData>${sheet.rows}</sheetData>${sheet.merges ? `<mergeCells>${sheet.merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : ''}${sheet.after || ''}</worksheet>`; if (sheet.links) files[`xl/worksheets/_rels/s${i}.xml.rels`] = '<Relationships>' + sheet.links.map(([id, target]) => `<Relationship Id="${id}" Type="http://x/hyperlink" Target="${target}" TargetMode="External"/>`).join('') + '</Relationships>'; }); return files;
}
const area = (index, value) => `<definedName name="_xlnm.Print_Area" localSheetId="${index}">${value}</definedName>`;
const tests = [], test = (name, run) => tests.push({name, run});

test('xlsx: hidden sheets, columns, rows and blanked cells stay out and are counted', async () => {
  const styles = '<styleSheet><numFmts><numFmt numFmtId="170" formatCode=";;;"/></numFmts><fonts><font/></fonts><fills><fill/></fills><cellXfs><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="170" fontId="0" fillId="0"/></cellXfs></styleSheet>';
  const {keys, all, pages, output} = await convert('xlsx', workbook([
    {name: 'Shown', cols: '<col min="2" max="2" width="9" hidden="1"/><col min="4" max="4" width="0" customWidth="1"/><col min="50" max="16384" width="9" hidden="1"/>', rows: row(1, {A: 'KeepA', B: 'SecretCol', C: 'KeepC', D: 'SecretWidth'}) + row(2, {A: 'SecretRow'}, ' hidden="1"') + row(3, {A: 'SecretHeight'}, ' ht="0" customHeight="1"') + row(4, {A: 'KeepLast', C: ['SecretFormat', 1]})},
    {name: 'SecretSheet', state: 'hidden', rows: row(1, {A: 'SecretPay'})}, {name: 'SecretDeep', state: 'veryHidden', rows: row(1, {A: 'SecretDeepPay'})}], '', styles));
  assert.equal(pages.length, 1); assert.ok(!/Secret/.test(all), all); for (const value of ['KeepA', 'KeepC', 'KeepLast']) assert.ok(all.includes(value), value);
  assert.ok(!Buffer.from(output.bytes).toString('latin1').includes('Secret'));
  for (const key of ['omittedSheets:2', 'omittedColumns:2', 'omittedRows:2', 'omittedCells:1']) assert.ok(keys.includes(key), key + ' in ' + keys);
  assert.match(PDFOfficeLite.translateWarnings(keys, 'zh-TW').join(''), /已略過 2 張隱藏的工作表。/); assert.match(PDFOfficeLite.translateWarnings(keys, 'ja').join(''), /非表示のシートを 2 枚/); assert.match(output.warnings.join(' '), /Hidden worksheets skipped: 2\./);
  const x = value => pages[0].find(item => item.str === value).transform[4]; assert.ok(x('KeepC') - x('KeepA') < 80, 'a hidden column must not leave a gap'); assert.ok(pages[0].some(item => item.str === 'C') && !pages[0].some(item => item.str === 'B'), 'column letters stay those of the sheet');
});
test('xlsx: rows hidden by default are skipped', async () => {
  const {all} = await convert('xlsx', workbook([{name: 'S', format: '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/>', rows: row(1, {A: 'Top'}) + row(9, {A: 'End'})}])); assert.ok(/Top/.test(all) && /End/.test(all));
});
test('xlsx: print areas limit the output, one part after another', async () => {
  const rows = row(1, {A: 'In1', B: 'Out1', D: 'In2'}) + row(2, {A: 'In3', D: 'Out2'}) + row(9, {A: 'Out3'});
  const quoted = await convert('xlsx', workbook([{name: 'x', state: 'hidden', rows: row(1, {A: 'H'})}, {name: "It's, all", rows}], area(1, "'It''s, all'!$A$1:$A$2,'It''s, all'!$D$1")));
  assert.equal(quoted.pages.length, 2); assert.ok(!/Out/.test(quoted.all), quoted.all); assert.ok(quoted.text[0].includes('In1') && quoted.text[0].includes('In3') && quoted.text[1].includes('In2')); assert.ok(quoted.keys.includes('omittedPrint:3'));
  const columns = await convert('xlsx', workbook([{name: 'S', rows}], area(0, 'S!$A:$A'))); assert.ok(columns.all.includes('Out3') && !/Out1|In2/.test(columns.all));
  const formula = await convert('xlsx', workbook([{name: 'S', rows}], area(0, 'OFFSET(S!$A$1,0,0,2,2)'))); assert.ok(formula.keys.includes('printArea') && formula.all.includes('Out3'), 'an unreadable area is reported');
});
test('xlsx: merged cells follow the visible part', async () => {
  const {pages, all} = await convert('xlsx', workbook([{name: 'S', cols: '<col min="1" max="1" width="12" hidden="1"/>', rows: row(1, {A: 'Heading'}) + row(2, {A: 'Gone', B: 'b2', C: 'c2'}), merges: ['A1:C1']}]));
  assert.ok(all.includes('Heading') && !all.includes('Gone')); const at = value => pages[0].find(item => item.str === value).transform[4]; assert.ok(Math.abs(at('Heading') - at('b2')) < 1);
});
const fit = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>', setup = (extra = '', paper = 8) => `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="${paper}" orientation="landscape" ${extra}/>`;
const looks = '<styleSheet><fonts><font><sz val="10"/></font></fonts><fills><fill/></fills><borders><border/></borders><cellXfs><xf/><xf><alignment wrapText="1"/></xf></cellXfs></styleSheet>';
test('xlsx: a sheet fitted to one page across prints on its own paper', async () => {
  const cells = Object.fromEntries('ABCDEFGHIJKLM'.split('').map(col => [col, 'Head' + col])), sheet = {name: 'Report', cols: '<col min="1" max="13" width="30"/>', rows: row(1, cells) + row(2, {A: 'x'})};
  const plain = await convert('xlsx', workbook([sheet])); assert.ok(plain.pages.length > 2 && plain.all.includes('Report'), 'without the setting the plain table stays');
  const {pages, sizes, all, text} = await convert('xlsx', workbook([{...sheet, format: fit, after: setup('fitToHeight="0"')}]));
  assert.equal(pages.length, 1); assert.ok(Math.abs(sizes[0][0] - 1190.55) < 0.1 && Math.abs(sizes[0][1] - 841.89) < 0.1, String(sizes[0]));
  assert.ok(Object.values(cells).every(value => text[0].includes(value)) && !all.includes('Report'), 'no sheet name or column letters'); assert.ok(pages[0].every(item => item.transform[4] >= 28 && item.transform[4] + item.width <= sizes[0][0] - 28));
  const small = await convert('xlsx', workbook([{...sheet, format: fit, after: setup('', 77)}])); assert.ok(small.keys.includes('sheetPaper') && Math.abs(small.sizes[0][0] - 841.89) < 0.1, 'unknown paper is reported');
});
test('xlsx: print titles, page numbers and page limits', async () => {
  const rows = row(1, {A: 'Title'}) + row(2, {A: 'Column'}) + Array.from({length: 120}, (_, index) => row(index + 3, {A: 'Line' + (index + 1)})).join(''), names = '<definedName name="_xlnm.Print_Titles" localSheetId="0">S!$A:$A,S!$2:$2</definedName>', after = extra => setup(extra) + '<headerFooter><oddHeader>&amp;L&amp;"Arial,Bold"&amp;12&amp;A &amp;&amp; more</oddHeader><oddFooter>&amp;C第 &amp;P 頁，共 &amp;N 頁</oddFooter></headerFooter>';
  const {pages, text, all} = await convert('xlsx', workbook([{name: 'S', format: fit, rows, after: after('fitToHeight="0"')}], names)); assert.ok(pages.length > 1);
  text.forEach((value, index) => { assert.ok(value.includes('Column') && value.replace(/\s/g, '').includes(`第${index + 1}頁，共${pages.length}頁`), value.slice(-60)); assert.ok(value.replace(/\s+/g, ' ').includes('S & more')); }); assert.equal(all.split('Title').length, 2); assert.equal(all.match(/Line\d+/g).length, 120);
  assert.equal((await convert('xlsx', workbook([{name: 'S', format: fit, rows, after: after('')}], names))).pages.length, 1, 'fitToHeight defaults to one page');
  const kept = await convert('xlsx', workbook([{name: 'S', format: fit, rows, merges: ['A45:A52'], after: after('fitToHeight="0"')}], names)); assert.equal(kept.all.match(/Line\d+/g).length, 120);
});
test('xlsx: printed text runs over empty cells and breaks where a reader expects', async () => {
  const long = 'A heading that is far wider than its own column', print = {format: fit, after: setup('fitToHeight="0"')};
  const {pages} = await convert('xlsx', workbook([{...print, name: 'S', cols: '<col min="1" max="1" width="6"/><col min="2" max="9" width="12"/>', rows: row(1, {A: long, I: 'end'}) + row(2, {A: long, B: 'next'})}], '', looks));
  const lines = pages[0].filter(item => item.transform[5] > 700).map(item => item.str); assert.ok(lines.includes(long), lines.join('|')); assert.ok(!pages[0].filter(item => item.str === long)[1], 'a filled neighbour stops it');
  for (const width of [8, 10, 12, 14, 16, 18, 20]) { const wrapped = await convert('xlsx', workbook([{...print, name: 'S', cols: `<col min="1" max="1" width="${width}"/>`, rows: row(1, {A: ['後端外部套件（NuGet），影像處理（in-process）。', 1]})}], '', looks)), at = new Map();
    for (const item of wrapped.pages[0]) { const y = Math.round(item.transform[5]); at.set(y, (at.get(y) || '') + item.str); } const shown = [...at.values()].map(line => line.trim()); assert.ok(shown.length > 1 && shown.every(line => !/^[）。，]|（$/.test(line)), width + ': ' + shown.join('|')); assert.equal(shown.join('').replace(/\s/g, ''), '後端外部套件（NuGet），影像處理（in-process）。'); }
});
test('xlsx: printed columns are as wide as the default font of the workbook makes them', async () => {
  // Points from column A to column B in Excel 16, without and with a stored width of 10.
  for (const [name, size, usual, ten] of [['新細明體', 12, 54, 60], ['Calibri', 11, 48, 52.5], ['微軟正黑體', 12, 60, 67.5], ['Arial', 10, 48, 52.5], ['細明體', 12, 54, 60]]) for (const [cols, wide] of [['', usual], ['<col min="1" max="1" width="10"/>', ten]]) {
    const styles = `<styleSheet><fonts><font><sz val="8"/><name val="Verdana"/></font><font><sz val="${size}"/><name val="${name}"/></font></fonts><fills><fill/></fills><borders><border/></borders><cellStyleXfs><xf fontId="1"/></cellStyleXfs><cellXfs><xf fontId="1"/></cellXfs></styleSheet>`;
    const {pages: [items]} = await convert('xlsx', workbook([{name: 'S', format: fit, cols, rows: row(1, {A: 'S1R001', B: 'next'}), after: setup('fitToHeight="0"')}], '', styles)), [a, b] = ['S1R001', 'next'].map(value => items.find(item => item.str === value));
    assert.ok(a && b, name + ': a code stays on one line: ' + items.map(item => item.str).join('|')); assert.ok(Math.abs(b.transform[4] - a.transform[4] - wide) < 0.1, name + ': ' + (b.transform[4] - a.transform[4]));
  }
});
test('xlsx: numbers without an alignment go to the right, text and chosen alignments stay', async () => {
  const styles = '<styleSheet><fonts><font><sz val="10"/></font></fonts><fills><fill/></fills><borders><border/></borders><cellXfs><xf/><xf><alignment horizontal="left"/></xf><xf numFmtId="14"/><xf><alignment horizontal="general"/></xf></cellXfs></styleSheet>';
  const sheet = {name: 'S', cols: '<col min="1" max="1" width="30"/>', rows: row(1, {A: 'word'}) + row(2, {A: 1234}) + row(3, {A: [77, 1]}) + row(4, {A: [45000, 2]}) + row(5, {A: [55, 3]}) + row(6, {A: '00123'})};
  for (const extra of [{}, {format: fit, after: setup('fitToHeight="0"')}]) {
    const {pages: [items]} = await convert('xlsx', workbook([{...sheet, ...extra}], '', styles)), at = value => { const item = items.find(entry => entry.str === value); assert.ok(item, value); return [item.transform[4], item.transform[4] + item.width]; };
    for (const value of ['77', '00123']) assert.ok(Math.abs(at(value)[0] - at('word')[0]) < 0.1, value + ' stays left');
    for (const value of ['2023-03-15', '55']) assert.ok(Math.abs(at(value)[1] - at('1234')[1]) < 0.1, value + ' ends with the numbers'); assert.ok(at('1234')[0] > at('word')[1] + 40);
  }
});
test('xlsx: only web and mail addresses become links on printed sheets', async () => {
  const targets = [['a', 'https://example.com/a(1)'], ['b', 'javascript:alert(1)'], ['c', 'file:///C:/secret.txt'], ['d', 'mailto:a@example.com']], links = targets.map(([id], index) => `<hyperlink ref="A${index + 1}" r:id="${id}"/>`).join('');
  const sheet = {name: 'S', format: fit, rows: targets.map((_, index) => row(index + 1, {A: 'link' + index})).join(''), links: targets, after: `<hyperlinks xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${links}</hyperlinks>` + setup('fitToHeight="0"')};
  assert.deepEqual((await convert('xlsx', workbook([sheet]))).links, ['https://example.com/a%281%29', 'mailto:a@example.com']);
});
test('all content hidden: a clear error, no file', async () => {
  await assert.rejects(convert('xlsx', workbook([{name: 'A', rows: row(1, {A: 'Secret'}, ' hidden="1"')}])), /visible part/);
  await assert.rejects(convert('xlsx', workbook([{name: 'A', rows: ''}])), /No content supported/);
});

const position = (x, y, cx, cy) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
const shape = (ph, value, {xfrm = '', hidden = '', body = '<a:bodyPr/>', list = ''} = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="n"${hidden}/><p:cNvSpPr/><p:nvPr>${ph ? `<p:ph ${ph}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody>${body}<a:lstStyle>${list}</a:lstStyle>${[].concat(value).map(item => item.startsWith('<') ? item : `<a:p><a:r><a:t>${item}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
const tree = (name, content, extra = '', after = '') => `<p:${name} ${NS}${extra}><p:cSld><p:spTree>${content}</p:spTree></p:cSld>${after}</p:${name}>`;
function deck(slides) {
  const files = {'ppt/presentation.xml': `<p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="r${i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`, 'ppt/_rels/presentation.xml.rels': rels(slides.map((_, i) => ['r' + i, 'slide', `slides/s${i}.xml`])),
    'ppt/theme/theme1.xml': `<a:theme ${NS}><a:themeElements><a:clrScheme><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`,
    // As in PowerPoint's own template: the layout names the placeholders, only the master places them.
    'ppt/slideLayouts/l1.xml': tree('sldLayout', shape('type="title"', 'Click to edit') + shape('idx="1"', 'Click to edit')), 'ppt/slideLayouts/_rels/l1.xml.rels': rels([['m', 'slideMaster', '../slideMasters/m1.xml']]),
    'ppt/slideMasters/m1.xml': tree('sldMaster', shape('type="title"', 'Master title', {xfrm: position(457200, 274638, 8229600, 1143000)}) + shape('type="body" idx="1"', 'Master body', {xfrm: position(457200, 1600200, 8229600, 4525963)}), '', '<p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900"><a:buChar char="&#8226;"/><a:defRPr sz="3200"/></a:lvl1pPr><a:lvl2pPr marL="742950" indent="-285750"><a:buAutoNum type="arabicPeriod"/><a:defRPr sz="2800"/></a:lvl2pPr></p:bodyStyle></p:txStyles>'), 'ppt/slideMasters/_rels/m1.xml.rels': rels([['t', 'theme', '../theme/theme1.xml']])};
  slides.forEach((slide, i) => { files[`ppt/slides/s${i}.xml`] = tree('sld', slide.content, slide.extra || ''); files[`ppt/slides/_rels/s${i}.xml.rels`] = rels([['l', 'slideLayout', '../slideLayouts/l1.xml']]); }); return files;
}
const tableCell = (value, extra = '') => `<a:tc${extra}><a:txBody><a:bodyPr/>${value ? `<a:p><a:r><a:t>${value}</a:t></a:r></a:p>` : '<a:p/>'}</a:txBody><a:tcPr/></a:tc>`;
test('pptx: text placed only by the master appears with its size, bullets and numbers', async () => {
  const {pages, text} = await convert('pptx', deck([{content: shape('type="title"', 'Three points') + shape('idx="1"', ['First point that is long enough to wrap at a word and not inside one of them', '<a:p><a:pPr lvl="1"/><a:r><a:t>Step</a:t></a:r></a:p>', '<a:p><a:pPr lvl="1"/><a:r><a:t>Next</a:t></a:r></a:p>'])}]));
  const item = value => pages[0].find(entry => entry.str.includes(value)); assert.ok(item('Three points') && item('First point'), text[0]); assert.ok(!/Click to edit|Master/.test(text[0]));
  assert.equal(Math.round(item('Three points').height), 44); assert.equal(Math.round(item('First point').height), 32); assert.ok(item('Three points').transform[4] > 200, 'centred'); assert.ok(item('Three points').transform[5] > item('First point').transform[5]);
  for (const mark of ['\u2022', '1.', '2.']) assert.ok(pages[0].some(entry => entry.str.trim() === mark), mark); const words = 'First point that is long enough to wrap at a word and not inside one of them'.split(' '); assert.ok(text[0].split(/\s+/).filter(word => /[a-z]/.test(word)).every(word => [...words, 'Three', 'points', 'Step', 'Next'].includes(word)), text[0]);
});
test('pptx: tables keep every cell, merges and all', async () => {
  const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="t"/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="914400" y="914400"/><a:ext cx="5486400" cy="1112520"/></p:xfrm><a:graphic><a:graphicData uri="t"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="1828800"/><a:gridCol w="1828800"/></a:tblGrid><a:tr h="370840">${tableCell('Head', ' gridSpan="2"')}${tableCell('', ' hMerge="1"')}${tableCell('Total')}</a:tr><a:tr h="370840">${tableCell('Item')}${tableCell('12')}${tableCell('34')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const {pages, keys} = await convert('pptx', deck([{content: frame}])); const at = value => pages[0].find(item => item.str === value)?.transform; for (const value of ['Head', 'Total', 'Item', '12', '34']) assert.ok(at(value), value);
  assert.equal(at('Total')[4], at('34')[4]); assert.equal(at('Head')[4], at('Item')[4]); assert.ok(at('Head')[5] > at('Item')[5]); assert.ok(!keys.some(key => key.startsWith('omittedObjects')));
});
test('pptx: hidden slides and objects stay out, dropped charts name their page', async () => {
  const chart = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="c"/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="9" cy="9"/></p:xfrm><a:graphic><a:graphicData uri="chart"/></a:graphic></p:graphicFrame>', place = {xfrm: position(914400, 914400, 4572000, 914400)};
  const {keys, all, pages, output} = await convert('pptx', deck([{extra: ' show="0"', content: shape('', 'SecretSlide', place)}, {content: shape('', 'Open', place)}, {content: shape('', 'Second', place) + shape('', 'SecretShape', {...place, hidden: ' hidden="1"'}) + chart}]));
  assert.equal(pages.length, 2); assert.ok(!/Secret/.test(all), all); for (const key of ['omittedSlides:1', 'omittedShapes:1', 'omittedObjects:1:2']) assert.ok(keys.includes(key), key + ' in ' + keys); assert.match(output.warnings.join(' '), /not converted: 1 \(PDF page 2\)/);
  await assert.rejects(convert('pptx', deck([{extra: ' show="0"', content: shape('', 'SecretSlide', place)}])), /visible part/);
});

const run = (value, properties = '') => `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}<w:t xml:space="preserve">${value}</w:t></w:r>`, para = (content, properties = '') => `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ''}${content}</w:p>`;
const word = body => ({'word/document.xml': `<w:document ${NS}><w:body>${body}</w:body></w:document>`, 'word/styles.xml': `<w:styles ${NS}><w:style w:type="character" w:styleId="Hid"><w:rPr><w:vanish/></w:rPr></w:style><w:style w:type="character" w:styleId="HidChild"><w:basedOn w:val="Hid"/></w:style><w:style w:type="paragraph" w:styleId="HidPara"><w:rPr><w:vanish/></w:rPr></w:style></w:styles>`});
// Word stores a text box twice: as a drawing for new versions and as VML for old ones.
// Files in compatibility mode hold only the VML.
const vml = content => `<w:pict><v:shape><v:textbox><w:txbxContent>${content}</w:txbxContent></v:textbox></v:shape></w:pict>`;
const box = (content, requires = 'wps') => `<mc:AlternateContent><mc:Choice Requires="${requires}"><w:drawing><wp:anchor><wp:positionH relativeFrom="column"><wp:posOffset>914400</wp:posOffset></wp:positionH><wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx></wp:anchor></w:drawing></mc:Choice><mc:Fallback>${vml(content)}</mc:Fallback></mc:AlternateContent>`;
test('docx: hidden text stays out of paragraphs, tables and text boxes', async () => {
  const {keys, all} = await convert('docx', word(para(run('Open') + run('Secret1', '<w:vanish/>') + run('Shown', '<w:vanish w:val="0"/>')) + para(run('Secret2', '<w:rStyle w:val="HidChild"/>')) + para(run('Secret3') + run('Back', '<w:vanish w:val="false"/>'), '<w:pStyle w:val="HidPara"/>') + para(run('Contents', '<w:webHidden/>')) + para(`<w:r><w:rPr><w:vanish/></w:rPr>${box(para(run('Secret4')))}</w:r>` + run('After'))
    + `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${para(run('Cell') + run('Secret5', '<w:vanish/>'))}</w:tc></w:tr><w:tr><w:tc>${para(run('Secret6', '<w:vanish/>'))}</w:tc></w:tr></w:tbl>`));
  assert.ok(!/Secret/.test(all), all); for (const value of ['Open', 'Shown', 'Back', 'Contents', 'After', 'Cell']) assert.ok(all.includes(value), value + ': ' + all); assert.ok(keys.includes('omittedText:7'), String(keys));
  await assert.rejects(convert('docx', word(para(run('Secret', '<w:vanish/>')))), /visible part/);
});
test('docx: text boxes appear once, with their pictures and hidden text', async () => {
  const table = content => `<w:tbl><w:tblGrid><w:gridCol w:w="8000"/></w:tblGrid><w:tr><w:tc>${para(content)}</w:tc></w:tr></w:tbl>`, letters = result => result.all.replace(/\s/g, ''), inRun = content => `<w:r>${content}</w:r>`;
  const boxes = await convert('docx', word(para(inRun(box(para(run('BoxOne')) + para(run('BoxTwo') + run('Secret', '<w:vanish/>')))) + run('Anchor')) + para(inRun(box(para(run('Canvas')), 'wpc'))) + para(inRun(vml(para(run('OldBox'))))) + table(run('Cell') + inRun(box(para(run('CellBox') + run('Secret', '<w:vanish/>')))))));
  assert.equal(letters(boxes), 'BoxOneBoxTwoAnchorCanvasOldBoxCellCellBox'); for (const key of ['omittedText:2', 'complex']) assert.ok(boxes.keys.includes(key), key + ' in ' + boxes.keys);
  const picture = (properties = '') => `<w:r>${properties}<w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><a:blip r:embed="pic"/></wp:inline></w:drawing></w:r>`;
  const media = {'word/_rels/document.xml.rels': rels([['pic', 'image', 'media/a.png']]), 'word/media/a.png': fs.readFileSync(path.join(root, 'tests/fixtures/sample.png'))};
  for (const stored of [box, vml]) for (const [properties, count] of [['', 1], ['<w:rPr><w:vanish/></w:rPr>', 0]]) {
    const photo = await convert('docx', {...word(para(inRun(stored(para(picture(properties)))) + run('Photo'))), ...media}); assert.equal(photo.pictures, count, stored.name + properties); assert.equal(letters(photo), 'Photo'); assert.ok(!photo.keys.includes('image'), String(photo.keys));
  }
  // Two boxes in one old drawing, each with a picture, and a picture beside a box: each is printed once.
  const shape = content => `<v:shape><v:textbox><w:txbxContent>${content}</w:txbxContent></v:textbox></v:shape>`, old = content => word(para(inRun(`<w:pict><v:group>${content}</v:group></w:pict>`)));
  assert.equal((await convert('docx', {...old(shape(para(picture())) + shape(para(picture()))), ...media})).pictures, 2, 'two boxes');
  const beside = await convert('docx', {...word(para(inRun(`<w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><a:blip r:embed="pic"/><wps:txbx><w:txbxContent>${para(run('Label'))}</w:txbxContent></wps:txbx></wp:inline></w:drawing>`))), ...media}); assert.equal(beside.pictures, 1, 'beside'); assert.equal(letters(beside), 'Label');
  // What an old drawing holds besides the text of its box cannot be printed, and must be mentioned. A plain box needs no note.
  const label = shape(para(run('Label')));
  for (const [content, noted] of [[label, false], [label + '<v:shape><v:fill type="gradient"/></v:shape>', false], [label + '<v:shapetype><v:textpath on="t"/></v:shapetype>', false], [label + '<v:shape><v:fill r:id="pic" type="pattern"/></v:shape>', false], [label + '<v:shape><v:fill r:id="pic" type="frame"/></v:shape>', true], [label + '<v:shape><v:imagedata r:id="pic"/></v:shape>', true], [label + '<v:shape><v:textpath string="Art"/></v:shape>', true], [shape(para(run('Label') + inRun('<w:object/>'))), true]]) {
    const group = await convert('docx', old(content)); assert.equal(letters(group), 'Label'); assert.equal(group.keys.includes('image'), noted, content);
  }
  const chart = await convert('docx', word(para(run('Label') + inRun('<w:drawing><wp:inline/></w:drawing>')))); assert.ok(chart.keys.includes('image'), 'a drawing without a box: ' + chart.keys);
  // Some symbols have their text only in the copy for old versions. A table cell must not lose it.
  const symbol = inRun('<mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx w16se:font="Segoe UI Emoji" w16se:char="1F600"/></mc:Choice><mc:Fallback><w:t>&#x1F600;</w:t></mc:Fallback></mc:AlternateContent>');
  const cell = await convert('docx', word(table(run('Before') + symbol + inRun(box(para(symbol))) + run('After')))); assert.equal(letters(cell), 'Before\u25a1\u25a1After'); assert.ok(cell.keys.includes('glyph'));
});
test('font: text that is not printed may be all that needs the Chinese font', async () => {
  // Without a glyph in the font, saving threw outside the promise and the page waited forever.
  const {all, keys} = await convert('docx', word(para(run('Plain') + run('\u96b1\u85cf', '<w:vanish/>')))); assert.equal(all, 'Plain'); assert.ok(keys.includes('omittedText:1'), String(keys));
});
test('visible documents carry no omission warning', async () => {
  const {keys} = await convert('docx', word(para(run('Plain')))); assert.deepEqual(keys, ['docx']);
});
test('font: every glyph uses its own subroutine set and keeps its outline', async () => {
  const font = globalThis.fontkit.create(fs.readFileSync(path.join(root, 'fonts/NotoSansTC-Regular.otf'))), cff = font['CFF '], {ranges} = cff.topDict.FDSelect; assert.ok(ranges.length > 100);
  for (const {first, fd} of ranges) assert.equal(cff.fdForGlyph(first), fd, 'first glyph of a range: ' + first);
  for (const character of '：；，。！？「」『』（）、‘’“”…—・ㄅㄆㄇ％＄＋－／～') assert.ok(font.glyphForCodePoint(character.codePointAt(0)).path.commands.length > 0, character + ' has no outline');
});

let failed = 0, now = ''; process.on('uncaughtException', error => { console.error('FAIL ' + now + ' (outside the promise)\n' + error.message); process.exit(1); });
for (const {name, run: check} of tests) try { now = name; await check(); console.log('PASS ' + name); } catch (error) { failed++; console.error('FAIL ' + name + '\n' + (error.stack || error)); }
console.log(`${tests.length - failed}/${tests.length} light Office checks passed`); process.exit(failed ? 1 : 0);
