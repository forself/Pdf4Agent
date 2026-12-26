// Document-level tools in plain Node with the vendored pdf-lib, fontkit and pdf.js:
// metadata, sanitize, bookmarks, attachments, N-up / booklet, page size, blank pages,
// PDF/A-2b (self-check only), plus inspect facts, Bates numbers and alternate merge.
// Every check reads the produced file back instead of trusting the call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.DOMMatrix ??= class { constructor(m = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } };
const load = file => vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), {filename: file});
load('vendor/pdf-lib.min.js'); load('vendor/fontkit.umd.min.js');
const P = globalThis.PDFLib;
const pdfjs = await import(pathToFileURL(path.join(root, 'vendor/pdfjs/pdf.mjs')).href);
// pdf.js wants forward slashes in these folder paths, also on Windows.
const asset = dir => path.join(root, 'vendor/pdfjs', dir).split(path.sep).join('/') + '/';
const pdfOptions = {cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), verbosity: 0};
globalThis.Pdf4AgentFileEngines = {pdfjs: async () => pdfjs, pdfOptions};
// Offline assets come from disk, as the portable edition does.
globalThis.Pdf4AgentAssets = {prepare: async () => {}, bytes: async file => new Uint8Array(fs.readFileSync(path.join(root, file)))};
load('js/pdf-advanced.js'); load('js/pdf-tools.js');
const {PDFAdvanced, PDFTools} = globalThis;
const N = P.PDFName.of;

const tests = [];
const test = (name, run) => tests.push({name, run});
const run = (tool, data, options = {}) => PDFAdvanced.process({tool, files: [{name: 'in.pdf', bytes: data}], options: {locale: 'en', ...options}});
const reopen = data => P.PDFDocument.load(data, {updateMetadata: false});
const latin = data => Buffer.from(data).toString('latin1');
async function pdfText(data) {
  const doc = await pdfjs.getDocument({data: data.slice(), ...pdfOptions}).promise, pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(item => item.str).join(' '));
  await doc.destroy(); return pages;
}
async function pages(count, size = [595.28, 841.89], label = 'Page') {
  const doc = await P.PDFDocument.create(), font = await doc.embedFont(P.StandardFonts.Helvetica);
  for (let i = 1; i <= count; i++) doc.addPage(size).drawText(`${label} ${i}`, {x: 60, y: size[1] - 80, size: 24, font});
  return doc;
}

test('metadata: update keeps other keys, removes named ones, mirrors XMP', async () => {
  const doc = await pages(1);
  doc.setTitle('Old'); doc.setAuthor('Someone'); doc.setProducer('X');
  const info = doc.context.lookup(doc.context.trailerInfo.Info); info.set(N('Company'), P.PDFHexString.fromText('ACME'));
  doc.catalog.set(N('Metadata'), doc.context.register(doc.context.stream('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>', {Type: 'Metadata', Subtype: 'XML'})));
  const [out] = await run('metadata', await doc.save(), {title: '新標題', author: 'Colby', removeFields: 'company'});
  const back = await reopen(out.bytes);
  assert.equal(back.getTitle(), '新標題'); assert.equal(back.getAuthor(), 'Colby'); assert.equal(back.getProducer(), 'X');
  assert.ok(!back.context.lookup(back.context.trailerInfo.Info).has(N('Company')));
  const xml = new TextDecoder().decode(P.decodePDFRawStream(back.catalog.lookup(N('Metadata'))).decode());
  assert.match(xml, /新標題/); assert.match(xml, /Colby/);
  assert.deepEqual(out.report.before.Title, 'Old');
  assert.ok(out.warnings.some(w => /XMP/.test(w)));
});

test('metadata: clear removes Info and XMP', async () => {
  const doc = await pages(1); doc.setTitle('Secret title'); doc.setAuthor('Someone');
  const [out] = await run('metadata', await doc.save(), {metadataMode: 'clear', objectStreams: false});
  const back = await reopen(out.bytes);
  assert.equal(back.getTitle(), undefined); assert.equal(back.getAuthor(), undefined);
  assert.ok(!latin(out.bytes).includes('Secret title'));
});

async function activeFixture() {
  const doc = await pages(2), page = doc.getPage(0);
  const js = doc.context.obj({S: 'JavaScript', JS: P.PDFString.of('app.alert("hi")')});
  doc.catalog.set(N('OpenAction'), doc.context.register(js));
  const tree = doc.context.obj({Names: [P.PDFString.of('a'), doc.context.register(doc.context.obj({S: 'JavaScript', JS: P.PDFString.of('evil()')}))]});
  doc.catalog.set(N('Names'), doc.context.obj({JavaScript: doc.context.register(tree)}));
  page.node.set(N('AA'), doc.context.obj({O: doc.context.obj({S: 'JavaScript', JS: P.PDFString.of('x()')})}));
  const launch = doc.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 100, 40], Border: [0, 0, 0], A: doc.context.obj({S: 'Launch', F: P.PDFString.of('calc.exe')})});
  const uri = doc.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [10, 50, 100, 80], Border: [0, 0, 0], A: doc.context.obj({S: 'URI', URI: P.PDFString.of('https://example.com/')})});
  page.node.set(N('Annots'), doc.context.obj([doc.context.register(launch), doc.context.register(uri)]));
  await doc.attach(new TextEncoder().encode('hidden payload'), 'note.txt', {mimeType: 'text/plain'});
  const form = doc.getForm(); form.createTextField('name').addToPage(page, {x: 200, y: 200});
  doc.catalog.lookup(N('AcroForm')).set(N('XFA'), doc.context.register(doc.context.stream('<xdp:xdp/>')));
  doc.setTitle('Internal title');
  return doc.save({updateFieldAppearances: false});
}

test('inspect: reports scripts, attachments, XFA, forms, links', async () => {
  const facts = (await PDFTools.inspectPDF(await activeFixture())).document;
  assert.ok(facts.javascript); assert.ok(facts.xfa); assert.equal(facts.attachments.length, 1);
  assert.equal(facts.attachments[0].name, 'note.txt'); assert.ok(facts.formFields >= 1); assert.ok(facts.links >= 2);
  assert.equal(facts.info.Title, 'Internal title');
});

test('sanitize: removes scripts, launch actions, attachments, XFA, metadata; keeps URI links', async () => {
  const [out] = await run('sanitize', await activeFixture(), {objectStreams: false});
  const text = latin(out.bytes);
  for (const word of ['JavaScript', 'Launch', 'EmbeddedFiles', 'hidden payload', 'XFA', 'Internal title', '/AA']) assert.ok(!text.includes(word), word + ' left');
  const facts = (await PDFTools.inspectPDF(out.bytes)).document;
  assert.ok(!facts.javascript); assert.equal(facts.attachments.length, 0); assert.ok(!facts.xfa);
  assert.ok(text.includes('https://example.com/'), 'URI link kept');
  assert.ok(out.report.removed.length >= 4);
  const [again] = await run('sanitize', out.bytes, {removeMetadata: false});
  assert.match(again.warnings[0], /Nothing/);
});

test('bookmarks: one-line syntax and API tree, then remove', async () => {
  const data = await (await pages(4)).save();
  const [out] = await run('bookmarks', data, {outline: '1:封面; 2:第一章; >3:1.1 節; 4:附錄'});
  const outline = (await PDFTools.inspectPDF(out.bytes)).document.outline;
  assert.deepEqual(outline.map(item => [item.title, item.page, item.level]), [['封面', 1, 1], ['第一章', 2, 1], ['1.1 節', 3, 2], ['附錄', 4, 1]]);
  const js = await pdfjs.getDocument({data: out.bytes.slice(), ...pdfOptions}).promise;
  const tree = await js.getOutline(); assert.equal(tree[1].items[0].title, '1.1 節'); await js.destroy();
  const [api] = await run('bookmarks', data, {bookmarks: [{title: 'A', page: 1, children: [{title: 'A.1', page: 2}]}]});
  assert.deepEqual((await PDFTools.inspectPDF(api.bytes)).document.outline.map(item => item.level), [1, 2]);
  await assert.rejects(run('bookmarks', data, {outline: '9:Out of range'}), /out of range/);
  await assert.rejects(run('bookmarks', data, {outline: '>>1:Skip'}), /skip/);
  const [none] = await run('bookmarks', out.bytes, {bookmarkMode: 'remove'});
  assert.equal((await PDFTools.inspectPDF(none.bytes)).document.outline.length, 0);
});

test('attachments: add, extract byte-identical, remove', async () => {
  const payload = new Uint8Array(3000).map((_, i) => (i * 7) & 255);
  const [added] = await run('attachments', await (await pages(1)).save(), {attachmentMode: 'add', attachmentBytes: payload, attachmentName: 'data.bin', attachmentDescription: 'test'});
  const files = await run('attachments', added.bytes, {attachmentMode: 'extract'});
  assert.equal(files.length, 1); assert.equal(files[0].name, 'data.bin'); assert.deepEqual(Buffer.from(files[0].bytes), Buffer.from(payload));
  assert.equal(files[0].report.attachments[0].description, 'test');
  const [removed] = await run('attachments', added.bytes, {attachmentMode: 'remove'});
  await assert.rejects(run('attachments', removed.bytes, {attachmentMode: 'extract'}), /no attachments/);
  await assert.rejects(run('attachments', removed.bytes, {attachmentMode: 'add'}), /Choose a file/);
});

test('layout: 4-up and booklet order', async () => {
  const data = await (await pages(5)).save();
  const [nup] = await run('layout', data, {layoutMode: 'nup', perSheet: 4, paper: 'A4'});
  const nupText = await pdfText(nup.bytes);
  assert.equal(nupText.length, 2); assert.match(nupText[0], /Page 1.*Page 2.*Page 3.*Page 4/s); assert.match(nupText[1], /Page 5/);
  const [book] = await run('layout', data, {layoutMode: 'booklet', paper: 'A4'});
  const bookText = await pdfText(book.bytes);
  // 5 pages pad to 8: sheet sides are (8,1) (2,7) (6,3) (4,5); padded pages are blank.
  assert.equal(bookText.length, 4);
  const order = bookText.map(side => (side.match(/Page \d/g) || []).map(s => Number(s.slice(5))));
  assert.deepEqual(order, [[1], [2], [3], [4, 5]]);
  assert.ok(book.warnings.some(w => /3 blank/.test(w)));
  const size = (await reopen(book.bytes)).getPage(0).getSize(); assert.ok(size.width > size.height, 'booklet sheet is landscape');
});

test('resize: Letter to A4 moves annotations with content', async () => {
  const doc = await pages(1, [612, 792]);
  const link = doc.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 612, 792], Border: [0, 0, 0], A: doc.context.obj({S: 'URI', URI: P.PDFString.of('https://example.com/')})});
  doc.getPage(0).node.set(N('Annots'), doc.context.obj([doc.context.register(link)]));
  const [out] = await run('resize', await doc.save(), {paper: 'A4'});
  const back = await reopen(out.bytes), page = back.getPage(0), size = page.getSize();
  assert.ok(Math.abs(size.width - 595.28) < .1 && Math.abs(size.height - 841.89) < .1);
  const rect = back.context.lookup(page.node.lookup(N('Annots')).get(0)).lookup(N('Rect')).asArray().map(n => n.asNumber());
  assert.ok(rect[0] >= -0.01 && rect[2] <= 595.3 && rect[2] - rect[0] < 595.3, 'link scaled into the new page');
  assert.match((await pdfText(out.bytes))[0], /Page 1/);
});

test('blank pages: removes empty, white-only and white-image pages', async () => {
  const doc = await pages(1);
  doc.addPage([595, 842]);
  doc.addPage([595, 842]).drawRectangle({x: 0, y: 0, width: 595, height: 842, color: P.rgb(1, 1, 1)});
  doc.addPage([595, 842]).drawRectangle({x: 100, y: 100, width: 30, height: 30, color: P.rgb(0, 0, 0)});
  const white = doc.context.register(doc.context.flateStream(new Uint8Array(50 * 50 * 3).fill(255), {Type: 'XObject', Subtype: 'Image', Width: 50, Height: 50, ColorSpace: 'DeviceRGB', BitsPerComponent: 8}));
  const page5 = doc.addPage([595, 842]), name = page5.node.newXObject('Im', white);
  page5.pushOperators(P.pushGraphicsState(), P.concatTransformationMatrix(595, 0, 0, 842, 0, 0), P.drawObject(name), P.popGraphicsState());
  const [out] = await run('blank-pages', await doc.save());
  assert.deepEqual(out.report.removedPages, [2, 3, 5]);
  assert.equal((await reopen(out.bytes)).getPageCount(), 2);
});

test('pdfa: Helvetica text, links and JavaScript become PDF/A-2b and pass the self-check', async () => {
  const data = await activeFixture();
  const [out] = await run('pdfa', data);
  const text = latin(out.bytes);
  assert.match(text, /pdfaid:part>2</); assert.match(text, /GTS_PDFA1/); assert.match(text, /FontFile2/);
  assert.ok(!text.includes('/JavaScript') && !text.includes('EmbeddedFiles') && !text.includes('/XFA'));
  assert.ok(!/\/BaseFont\s*\/Helvetica\b/.test(text));
  assert.equal(out.report.selfCheck, 'passed'); assert.ok(out.warnings[0].includes('veraPDF'));
  assert.match((await pdfText(out.bytes))[0], /Page 1/);
});

test('pdfa: CMYK content gets a DefaultCMYK space', async () => {
  const doc = await pages(1);
  doc.getPage(0).drawRectangle({x: 50, y: 50, width: 100, height: 100, color: P.cmyk(0, 1, 1, 0)});
  const [out] = await run('pdfa', await doc.save());
  assert.match(latin(out.bytes), /DefaultCMYK/);
});

test('page numbers: Bates labels with padding', async () => {
  assert.equal(PDFTools.pageLabel('ACME-{page:6}', 42, 100), 'ACME-000042');
  assert.equal(PDFTools.pageLabel('{page} / {total}', 3, 10), '3 / 10');
  assert.equal(PDFTools.pageLabel('{page:3}-{total:3}', 7, 12), '007-012');
  const [out] = await PDFTools.process({tool: 'page-numbers', files: [{name: 'a.pdf', bytes: await (await pages(2)).save()}], options: {format: 'CASE-{page:5}', start: 9}});
  const textPages = await pdfText(out.bytes);
  assert.match(textPages[0], /CASE-00009/); assert.match(textPages[1], /CASE-00010/);
});

test('merge: alternate and alternate-reverse for duplex scans', async () => {
  const front = await (await pages(3, undefined, 'Front')).save(), back = await (await pages(3, undefined, 'Back')).save();
  const files = [{name: 'f.pdf', bytes: front}, {name: 'b.pdf', bytes: back}];
  const labels = async options => (await pdfText((await PDFTools.process({tool: 'merge', files, options}))[0].bytes)).map(s => s.trim());
  assert.deepEqual(await labels({order: 'alternate'}), ['Front 1', 'Back 1', 'Front 2', 'Back 2', 'Front 3', 'Back 3']);
  assert.deepEqual(await labels({order: 'alternate-reverse'}), ['Front 1', 'Back 3', 'Front 2', 'Back 2', 'Front 3', 'Back 1']);
  assert.equal((await labels({})).length, 6);
});

test('forms: Chinese choice fields finish when nothing is selected', async () => {
  // Without a glyph in the font, saving threw outside the promise and the page waited forever.
  const finish = work => { let stop; const late = new Promise((_, reject) => { stop = error => reject(error); process.once('uncaughtException', stop); }); return Promise.race([work, late]).finally(() => process.removeListener('uncaughtException', stop)); };
  for (const drawn of [false, true]) for (const [chosen, values, expected] of [[false, {name: 'Colby'}, []], [true, {city: ''}, []], [true, {}, ['臺北']], [false, {city: '高雄'}, ['高雄']]]) {
    const doc = await pages(1), form = doc.getForm(), font = await doc.embedFont(P.StandardFonts.Helvetica), city = form.createDropdown('city'), name = form.createTextField('name');
    city.setOptions(['A']); city.addToPage(doc.getPage(0), {x: 60, y: 300, width: 160, height: 24, font}); name.addToPage(doc.getPage(0), {x: 60, y: 200, width: 160, height: 24, font});
    city.setOptions(['臺北', '高雄']); if (chosen) city.select('臺北');
    if (!drawn) for (const widget of city.acroField.getWidgets()) widget.dict.delete(N('AP'));
    const [out] = await finish(run('forms', await doc.save({updateFieldAppearances: false}), {formValues: values})), back = (await reopen(out.bytes)).getForm();
    assert.deepEqual(back.getDropdown('city').getSelected(), expected); assert.deepEqual(back.getDropdown('city').getOptions(), ['臺北', '高雄']); if (values.name) assert.equal(back.getTextField('name').getText(), 'Colby');
  }
});

let failed = 0;
for (const {name, run: body} of tests) {
  try { await body(); console.log('PASS', name); } catch (error) { failed++; console.log('FAIL', name); console.log(error.stack || error); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
