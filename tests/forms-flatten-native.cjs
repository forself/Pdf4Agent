'use strict';
// Regression: flatten multi-widget fields without deleting unrelated annotations
// or leaving widget references pointing at deleted objects in the PDF xref.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const P = require('pdf-lib');
global.window = globalThis;
global.document = { currentScript: { src: 'http://127.0.0.1:8080/js/pdf-advanced.js' } };
global.PDFLib = P;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../js/pdf-advanced.js'), 'utf8'));

function checkReferences(doc) {
  const seen = new Set();
  function visit(object, trail = '') {
    if (object instanceof P.PDFRef) {
      const resolved = doc.context.lookup(object);
      assert.notEqual(resolved, undefined, 'dangling PDF reference ' + object + ' at ' + trail);
      visit(resolved, trail + '->' + object); return;
    }
    if (!object || seen.has(object)) return;
    seen.add(object);
    if (object instanceof P.PDFDict) for (const [key, value] of object.entries()) visit(value, trail + '.' + key);
    else if (object instanceof P.PDFArray) for (const [index, value] of object.asArray().entries()) visit(value, trail + '[' + index + ']');
    else if (object.dict instanceof P.PDFDict) visit(object.dict, trail + '.stream');
  }
  // Follow the actual document graph. pdf-lib can retain unreachable objects
  // from prior revisions; those are not part of the flattened document.
  visit(doc.catalog, 'Catalog');
  if (doc.context.trailerInfo.Info) visit(doc.context.trailerInfo.Info, 'Info');
}

(async () => {
  const source = await P.PDFDocument.create(), first = source.addPage([400, 400]), second = source.addPage([400, 400]);
  const form = source.getForm();
  const name = form.createTextField('person.name');
  name.addToPage(first, { x: 30, y: 300, width: 200, height: 30 });
  name.addToPage(second, { x: 40, y: 300, width: 200, height: 30 });
  name.setText('Original name');
  const check = form.createCheckBox('person.confirm'); check.addToPage(first, { x: 30, y: 250, width: 20, height: 20 });
  const radio = form.createRadioGroup('person.radio');
  radio.addOptionToPage('A', first, { x: 80, y: 250, width: 20, height: 20 });
  radio.addOptionToPage('B', second, { x: 80, y: 250, width: 20, height: 20 });
  const list = form.createOptionList('person.options'); list.addOptions(['First', 'Second']); list.enableMultiselect();
  list.addToPage(first, { x: 30, y: 150, width: 200, height: 50 });
  form.acroForm.dict.set(P.PDFName.of('CO'), source.context.obj([name.ref]));
  const link = source.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [30, 50, 200, 75], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: P.PDFString.of('https://example.invalid/retained') }, P: first.ref });
  first.node.addAnnot(source.context.register(link));
  const note = source.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [30, 50, 55, 75], Contents: P.PDFString.of('Retained original comment'), P: second.ref });
  second.node.addAnnot(source.context.register(note));
  const input = await source.save(), original = input.slice();
  const values = { 'person.name': 'Flattened name', 'person.confirm': true, 'person.radio': 'B', 'person.options': ['First', 'Second'] };
  const saved = (await PDFAdvanced.process({ tool: 'forms', files: [{ name: 'source.pdf', bytes: input }], options: { locale: 'en', formValues: values, flatten: false } }))[0];
  const interactive = await P.PDFDocument.load(saved.bytes);
  assert.equal(interactive.getForm().getFields().length, 4);
  assert.equal(interactive.getForm().getTextField('person.name').getText(), 'Flattened name');
  checkReferences(interactive);
  const result = (await PDFAdvanced.process({ tool: 'forms', files: [{ name: 'source.pdf', bytes: input }], options: { locale: 'en', formValues: values, flatten: true } }))[0];
  const flattened = await P.PDFDocument.load(result.bytes);
  assert.equal(flattened.catalog.get(P.PDFName.of('AcroForm')), undefined, 'obsolete form/calculation order must be removed');
  assert.equal(flattened.getForm().getFields().length, 0);
  assert.equal(flattened.getPageCount(), 2);
  assert.deepEqual(flattened.getPages().map(page => page.node.Annots().asArray().map(ref => flattened.context.lookup(ref).get(P.PDFName.of('Subtype')).toString())), [['/Link'], ['/Text']]);
  checkReferences(flattened);
  assert.deepEqual(input, original, 'source buffer must remain unchanged');
  const directory = path.resolve(__dirname, '../output/playwright/forms-flatten'); fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'focused-flattened.pdf'); fs.writeFileSync(file, result.bytes);
  const python = [
    'import sys,json,fitz',
    'fitz.TOOLS.mupdf_warnings(reset=True)',
    'doc=fitz.open(sys.argv[1])',
    'texts=[]',
    'for page in doc:',
    ' texts.append(page.get_text())',
    ' page.get_pixmap().samples',
    'links=doc[0].get_links()',
    'notes=[annotation.info.get("content") for annotation in doc[1].annots()]',
    'warnings=fitz.TOOLS.mupdf_warnings(reset=True)',
    'assert not warnings, warnings',
    'assert all("Flattened name" in text for text in texts), texts',
    'assert any(link.get("uri")=="https://example.invalid/retained" for link in links),links',
    'assert "Retained original comment" in notes,notes',
    'print(json.dumps({"pass":True,"pages":len(doc),"warnings":warnings,"text":texts,"linkPreserved":True,"commentPreserved":True}))'
  ].join('\n');
  const native = JSON.parse(execFileSync('python', ['-c', python, file], { encoding: 'utf8' }));
  fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(native, null, 2) + '\n');
  console.log(JSON.stringify({ suite: 'forms-flatten-native-regression', ...native }));
})().catch(error => { console.error(error); process.exitCode = 1; });
