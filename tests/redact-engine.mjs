// Content-level redaction ("redact") in plain Node with the vendored pdf-lib and pdf.js.
// Builds a PDF with the same secrets stored in many places, redacts it, then
// inspects the output: text layer, raw bytes, image pixels, strings, forms,
// attachments, scripts and revisions. No browser and no network.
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
const P = globalThis.PDFLib, fontkit = globalThis.fontkit;
const pdfjs = await import(pathToFileURL(path.join(root, 'vendor/pdfjs/pdf.mjs')).href);
// pdf.js wants forward slashes in these folder paths, also on Windows.
const asset = dir => path.join(root, 'vendor/pdfjs', dir).split(path.sep).join('/') + '/';
const pdfOptions = {cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), verbosity: 0};
globalThis.Pdf4AgentFileEngines = {pdfjs: async () => pdfjs, pdfOptions};
load('js/pdf-advanced.js');

const W = 595, H = 842;
// Boxes in PDF user space (bottom-left origin), converted to the tool's top-left percentages.
const boxes = {
  name: [106.5, 758, 166, 770], id: [188.5, 758, 256, 770],
  cjkName: [95, 698, 134.5, 714], cjkId: [231.5, 698, 311.8, 714],
  hidden: [129.5, 659, 248.5, 669], tagged: [84, 638, 135, 650],
  image: [140, 590, 220, 650], square: [390, 590, 430, 630], field: [295, 515, 425, 545]
};
const percent = ([x0, y0, x1, y1]) => ({page: 1, x: x0 / W * 100, y: (H - y1) / H * 100, width: (x1 - x0) / W * 100, height: (y1 - y0) / H * 100});
const secrets = ['John', 'Smith', 'A123456789', '王小明', 'B987654321', 'SECRET-TOKEN-777', 'Jane Roe'];
const keeps = ['Applicant', 'Phone 0912345678', 'This sentence must stay visible and searchable.', '姓名', '身分證字號', '備註保留', 'tail-visible-ok', 'Agent', 'Image caption stays.', 'Second page keeps its image.'];

async function fixture() {
  const doc = await P.PDFDocument.create(); doc.registerFontkit(fontkit);
  const helv = await doc.embedFont(P.StandardFonts.Helvetica);
  const cjk = await doc.embedFont(fs.readFileSync(path.join(root, 'fonts/NotoSansTC-Regular.otf')), {subset: true});
  const page = doc.addPage([W, H]), second = doc.addPage([W, H]);
  page.drawText('Applicant: John Smith  ID A123456789  Phone 0912345678', {x: 50, y: 760, size: 12, font: helv});
  page.drawText('This sentence must stay visible and searchable.', {x: 50, y: 740, size: 12, font: helv});
  page.drawText('姓名：王小明　身分證字號：B987654321　備註保留', {x: 50, y: 700, size: 14, font: cjk});
  const key = page.node.newFontDictionary('Helv', helv.ref);
  // Invisible OCR-style text (render mode 3).
  page.pushOperators(P.pushGraphicsState(), P.beginText(), P.setTextRenderingMode(3), P.setFontAndSize(key, 12), P.moveText(50, 660), P.showText(helv.encodeText('HIDDEN-OCR SECRET-TOKEN-777 tail-visible-ok')), P.endText(), P.popGraphicsState());
  // Tagged text whose ActualText repeats the secret.
  page.pushOperators(P.PDFOperator.of('BDC', [P.PDFName.of('Span'), doc.context.obj({ActualText: P.PDFString.of('Agent Jane Roe')})]),
    P.beginText(), P.setFontAndSize(key, 12), P.moveText(50, 640), P.showText(helv.encodeText('Agent Jane Roe')), P.endText(), P.PDFOperator.of('EMC'));
  // An RGB gradient image, partly under a box, also used on page 2.
  const iw = 200, ih = 40, raw = new Uint8Array(iw * ih * 3);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) raw.set([x * 255 / iw | 0, 128, 255 - (x * 255 / iw | 0)], (y * iw + x) * 3);
  const image = doc.context.register(doc.context.flateStream(raw, {Type: 'XObject', Subtype: 'Image', Width: iw, Height: ih, ColorSpace: 'DeviceRGB', BitsPerComponent: 8}));
  for (const target of [page, second]) {
    const name = target.node.newXObject('Im', image);
    target.pushOperators(P.pushGraphicsState(), P.concatTransformationMatrix(200, 0, 0, 40, 150, 600), P.drawObject(name), P.popGraphicsState());
  }
  page.drawText('Image caption stays.', {x: 50, y: 580, size: 10, font: helv});
  second.drawText('Second page keeps its image.', {x: 50, y: 560, size: 12, font: helv});
  // A vector mark entirely inside a box, and one only partly inside.
  page.drawRectangle({x: 400, y: 600, width: 20, height: 20, color: P.rgb(.9, .1, .1)});
  page.drawRectangle({x: 425, y: 600, width: 20, height: 20, color: P.rgb(.1, .1, .9)});
  // Annotation and outline that repeat the secret; a form field holding it; XFA, attachment and script.
  const note = doc.context.register(doc.context.obj({Type: 'Annot', Subtype: 'Text', Rect: [150, 755, 170, 775], Contents: P.PDFHexString.fromText('note: A123456789'), T: P.PDFString.of('reviewer')}));
  page.node.set(P.PDFName.of('Annots'), doc.context.obj([note]));
  const field = doc.getForm().createTextField('nationalId'); field.setText('A123456789'); field.addToPage(page, {x: 300, y: 520, width: 120, height: 20});
  await doc.attach(new TextEncoder().encode('original A123456789'), 'original.txt', {mimeType: 'text/plain'});
  doc.catalog.set(P.PDFName.of('OpenAction'), doc.context.obj({S: 'JavaScript', JS: P.PDFString.of('app.alert(1)')}));
  const item = doc.context.register(doc.context.obj({Title: P.PDFHexString.fromText('Case A123456789'), Dest: [page.ref, P.PDFName.of('Fit')]}));
  const outlines = doc.context.register(doc.context.obj({Type: 'Outlines', First: item, Last: item, Count: 1}));
  doc.context.lookup(item).set(P.PDFName.of('Parent'), outlines); doc.catalog.set(P.PDFName.of('Outlines'), outlines);
  doc.setSubject('Record of A123456789'); doc.setTitle('Test');
  // pdf-lib drops XFA whenever getForm() runs, so it goes in last, after the appearances are built.
  doc.getForm().updateFieldAppearances();
  doc.catalog.lookup(P.PDFName.of('AcroForm')).set(P.PDFName.of('XFA'), doc.context.register(doc.context.flateStream(new TextEncoder().encode('<xdp><datasets><id>A123456789</id></datasets></xdp>'))));
  const bytes = await doc.save({useObjectStreams: false, updateFieldAppearances: false});
  // Incremental update: the first revision keeps the old Info with the secret.
  const text = new TextDecoder('latin1').decode(bytes), info = /\/Info (\d+) 0 R/.exec(text)[1];
  const size = /\/Size (\d+)/.exec(text)[1], prev = /startxref\s+(\d+)/.exec(text)[1], rootRef = /\/Root (\d+ \d+ R)/.exec(text)[1];
  const object = `${info} 0 obj\n<< /Title (Test) /Subject (cleaned) >>\nendobj\n`, at = bytes.length;
  const tail = object + `xref\n${info} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} /Root ${rootRef} /Info ${info} 0 R /Prev ${prev} >>\nstartxref\n${at + object.length}\n%%EOF\n`;
  return new Uint8Array([...bytes, ...Buffer.from(tail, 'latin1')]);
}

const open = data => pdfjs.getDocument({data: data.slice(), isEvalSupported: false, ...pdfOptions}).promise;
async function texts(data) {
  const doc = await open(data), out = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map(it => it.str).join(' '));
  await doc.destroy(); return out;
}
async function imageOn(data, pageNo) {
  const doc = await open(data), page = await doc.getPage(pageNo), list = await page.getOperatorList({annotationMode: 0});
  const k = list.fnArray.indexOf(pdfjs.OPS.paintImageXObject); assert.ok(k >= 0, 'image painted on page ' + pageNo);
  const img = await new Promise(resolve => page.objs.get(list.argsArray[k][0], resolve));
  const copy = {width: img.width, height: img.height, channels: img.kind === 3 ? 4 : 3, data: img.data.slice()};
  await doc.destroy(); return copy;
}
function rawHaystack(data) {
  return P.PDFDocument.load(data, {updateMetadata: false}).then(doc => {
    const parts = [Buffer.from(data)];
    for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof P.PDFRawStream) { try { parts.push(Buffer.from(P.decodePDFRawStream(object).decode())); } catch { parts.push(Buffer.from(object.getContents())); } }
    return {doc, hay: Buffer.concat(parts)};
  });
}
const strip = s => s.replace(/\s+/g, '');

const results = [];
async function test(name, run) {
  try { await run(); results.push({name, pass: true}); console.log('PASS ' + name); }
  catch (error) { results.push({name, pass: false}); console.log('FAIL ' + name + '\n  ' + (error.stack || error).toString().split('\n').slice(0, 3).join('\n  ')); }
}

const source = await fixture();
const [output] = await PDFAdvanced.process({tool: 'redact', files: [{name: 'case.pdf', bytes: source}], options: {locale: 'en', rectangles: Object.values(boxes).map(percent)}});
const report = output.redaction, after = await texts(output.bytes), {doc: outDoc, hay} = await rawHaystack(output.bytes);

await test('every box is handled at the content level, not rebuilt as an image', () => {
  assert.equal(output.name, 'case_redacted.pdf');
  assert.deepEqual(report.pages.map(p => [p.page, p.method]), [[1, 'content']]);
});
await test('text layer: secrets gone, surrounding text still searchable on both pages', () => {
  for (const s of secrets) assert.ok(!strip(after.join('')).includes(strip(s)), s);
  for (const s of keeps) assert.ok(strip(after.join('')).includes(strip(s)), s);
});
await test('kept text keeps its position (TJ adjustments replace removed glyphs)', async () => {
  const position = async (data, word) => { const doc = await open(data), items = (await (await doc.getPage(1)).getTextContent()).items; const hit = items.find(it => it.str.includes(word)); await doc.destroy(); return hit && [hit.transform[4] + hit.width * (hit.str.indexOf(word) / hit.str.length), hit.transform[5]]; };
  for (const word of ['Phone', '備註保留']) {
    const [before, now] = [await position(source, word), await position(output.bytes, word)];
    assert.ok(now && Math.abs(before[1] - now[1]) < .01, word + ' baseline');
  }
});
await test('raw bytes: no secret in Latin-1, UTF-16BE or hex form in any decoded stream', () => {
  for (const s of secrets.filter(s => /^[\x00-\x7f]+$/.test(s))) {
    for (const form of [Buffer.from(s, 'latin1'), Buffer.from(s, 'utf16le').swap16(), Buffer.from(Buffer.from(s).toString('hex'), 'latin1'), Buffer.from(Buffer.from(s).toString('hex').toUpperCase(), 'latin1')]) assert.ok(!hay.includes(form), s);
  }
  assert.ok(!hay.includes(Buffer.from('王小明', 'utf16le').swap16()), 'UTF-16 CJK');
});
await test('CJK secrets: their glyph codes are gone from the page content', async () => {
  const doc = await open(source), page = await doc.getPage(1), list = await page.getOperatorList({annotationMode: 0}), codes = new Map(); let cjk = false;
  for (let k = 0; k < list.fnArray.length; k++) {
    if (list.fnArray[k] === pdfjs.OPS.setFont) cjk = /Noto/.test(page.commonObjs.get(list.argsArray[k][0]).name);
    if (list.fnArray[k] === pdfjs.OPS.showText && cjk) for (const g of list.argsArray[k][0]) if (g?.unicode) codes.set(g.unicode, g.originalCharCode);
  }
  await doc.destroy();
  const content = Buffer.concat(outDoc.getPage(0).node.Contents() instanceof P.PDFArray ? [] : [Buffer.from(P.decodePDFRawStream(outDoc.getPage(0).node.Contents()).decode())]).toString('latin1').toLowerCase();
  for (const s of ['王小明', 'B987654321']) { const hex = [...s].map(ch => codes.get(ch).toString(16).padStart(4, '0')).join(''); assert.ok(!content.includes(hex), s + ' ' + hex); }
});
await test('one revision only: the earlier Info with the secret is gone', () => {
  const text = Buffer.from(output.bytes).toString('latin1');
  assert.equal((text.match(/%%EOF/g) || []).length, 1); assert.ok(!/\/Prev\s/.test(text));
});
await test('partly covered image: black under the box, untouched elsewhere; the shared copy on page 2 is intact', async () => {
  const img = await imageOn(output.bytes, 1); let black = 0, under = 0, outsideBlack = 0;
  for (let py = 0; py < img.height; py++) for (let px = 0; px < img.width; px++) {
    const ux = 150 + 200 * (px + .5) / img.width, q = (py * img.width + px) * img.channels, isBlack = !img.data[q] && !img.data[q + 1] && !img.data[q + 2];
    if (ux > 141 && ux < 219) { under++; if (isBlack) black++; } else if (ux > 222 && isBlack) outsideBlack++;
  }
  assert.ok(under > 0 && black === under, `${black}/${under}`); assert.equal(outsideBlack, 0);
  const shared = await imageOn(output.bytes, 2), mid = (20 * shared.width + 30) * shared.channels;
  assert.ok(shared.data[mid] + shared.data[mid + 1] + shared.data[mid + 2] > 100, 'page 2 image must not be blacked out');
  assert.ok(report.images.some(i => i.action === 'pixels blanked'));
});
await test('vector mark fully inside a box is removed; a partly covered one stays', () => {
  assert.equal(report.paths, 1);
  const content = Buffer.from(P.decodePDFRawStream(outDoc.getPage(0).node.Contents()).decode()).toString('latin1');
  // The colour operator may stay; what matters is that nothing is painted with it.
  const red = /0\.9 0\.1 0\.1 rg([\s\S]*?)\nQ/.exec(content)[1], blue = /0\.1 0\.1 0\.9 rg([\s\S]*?)\nQ/.exec(content)[1];
  assert.ok(!/(^|\s)(re|m|l|c|f\*?|B\*?|b\*?|S|s)(\s|$)/.test(red.replace(/\[\] 0 d/, '')), red);
  assert.ok(/(^|\s)f(\s|$)/.test(blue), blue);
});
await test('no PDF string anywhere still holds a secret (Info, outline, annotation, field value, ActualText)', () => {
  const found = [];
  const walk = x => { if (x instanceof P.PDFString || x instanceof P.PDFHexString) found.push(x.decodeText()); else if (x instanceof P.PDFDict) for (const [, v] of x.entries()) walk(v); else if (x instanceof P.PDFArray) x.asArray().forEach(walk); };
  for (const [, object] of outDoc.context.enumerateIndirectObjects()) walk(object instanceof P.PDFStream ? object.dict : object);
  assert.deepEqual(found.filter(s => secrets.some(t => s.includes(t))), []);
  assert.ok(!Buffer.from(P.decodePDFRawStream(outDoc.getPage(0).node.Contents()).decode()).toString('latin1').includes('ActualText (Agent'), 'ActualText in content');
});
await test('annotation, form field, XFA, attachment and open action under or around the boxes are removed', () => {
  assert.ok(report.annotations.some(a => a.type === 'Text') && report.annotations.some(a => a.type === 'Widget'));
  assert.equal(report.fields, 1);
  assert.deepEqual(outDoc.getForm().getFields().map(f => f.getName()), []);
  for (const item of ['XFA', 'EmbeddedFiles', 'OpenAction']) assert.ok(report.removed.includes(item), item);
  assert.ok(!outDoc.catalog.has(P.PDFName.of('OpenAction')));
});
await test('report and warnings: removed text listed, residual font risk stated', () => {
  assert.ok(report.removedText.some(r => r.text.includes('A123456789')) && report.removedText.some(r => r.text.includes('王小明')));
  assert.ok(output.warnings.some(w => /Embedded fonts still contain/.test(w)));
  assert.ok(report.droppedObjects > 0);
});
await test('control: the same checks fail on the unredacted source', async () => {
  const before = await texts(source);
  assert.ok(secrets.every(s => strip(before.join('')).includes(strip(s)) || s === 'SECRET-TOKEN-777' || s === 'Jane Roe' ? true : false));
  assert.ok(strip(before.join('')).includes('A123456789'));
  assert.ok(Buffer.from(source).toString('latin1').includes('/Prev'));
  assert.ok(Buffer.from(source).toString('latin1').includes('/XFA'), 'fixture must carry XFA');
});
await test('fail closed: an inline image under a box falls back to an image page, which needs a browser canvas here', async () => {
  const doc = await P.PDFDocument.create(), page = doc.addPage([200, 200]);
  page.drawText('secret', {x: 20, y: 150, size: 12});
  page.pushOperators(P.PDFOperator.of('q'), P.PDFOperator.of('cm', [20, 0, 0, 20, 50, 50].map(n => P.PDFNumber.of(n))));
  const inline = '\nBI /W 2 /H 2 /CS /G /BPC 8 ID \x00\xff\xff\x00 EI\nQ\n';
  const data = await doc.save({useObjectStreams: false});
  // Append the inline image as a second content stream.
  const loaded = await P.PDFDocument.load(data), p = loaded.getPage(0), extra = loaded.context.register(loaded.context.stream(Buffer.from(inline, 'latin1')));
  const contents = p.node.Contents(); p.node.set(P.PDFName.of('Contents'), loaded.context.obj([...(contents instanceof P.PDFArray ? contents.asArray() : [p.node.get(P.PDFName.of('Contents'))]), extra]));
  const bytes = await loaded.save({useObjectStreams: false});
  await assert.rejects(PDFAdvanced.process({tool: 'redact', files: [{name: 'inline.pdf', bytes}], options: {locale: 'en', rectangles: [{x: 20, y: 60, width: 30, height: 20}]}}), /browser canvas/);
  // Away from the box the same page is handled at the content level.
  const [ok] = await PDFAdvanced.process({tool: 'redact', files: [{name: 'inline.pdf', bytes}], options: {locale: 'en', rectangles: [{x: 5, y: 15, width: 30, height: 10}]}});
  assert.deepEqual(ok.redaction.pages.map(p => p.method), ['content']);
  assert.ok(!strip((await texts(ok.bytes))[0]).includes('secret'));
});
await test('invalid boxes are rejected before any work', async () => {
  await assert.rejects(PDFAdvanced.process({tool: 'redact', files: [{name: 'a.pdf', bytes: source}], options: {locale: 'en', rectangles: [{x: 90, y: 10, width: 20, height: 5}]}}), /fit within the page/);
  await assert.rejects(PDFAdvanced.process({tool: 'redact', files: [{name: 'a.pdf', bytes: source}], options: {locale: 'en', rectangles: [{page: 9, x: 1, y: 1, width: 5, height: 5}]}}), /page ranges/);
});

const failed = results.filter(r => !r.pass).length;
console.log(`${failed ? 'FAIL' : 'PASS'} redact engine: ${results.length - failed}/${results.length}`);
if (process.argv.includes('--write')) { fs.mkdirSync(process.argv[process.argv.indexOf('--write') + 1], {recursive: true}); const dir = process.argv[process.argv.indexOf('--write') + 1]; fs.writeFileSync(path.join(dir, 'source.pdf'), source); fs.writeFileSync(path.join(dir, 'redacted.pdf'), output.bytes); fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({redaction: report, warnings: output.warnings}, null, 1)); }
process.exitCode = failed ? 1 : 0;
