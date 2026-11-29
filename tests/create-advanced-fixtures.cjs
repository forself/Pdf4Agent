'use strict';
// Original fixed documents. No downloaded or personal files are required.
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts, PDFName, PDFString, rgb } = require('pdf-lib');

(async () => {
  const directory = path.join(__dirname, 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const fixedDate = new Date('2024-01-01T00:00:00Z');
  async function document() {
    const doc = await PDFDocument.create();
    doc.setTitle('Original advanced verification fixture');
    doc.setCreationDate(fixedDate); doc.setModificationDate(fixedDate);
    return doc;
  }
  for (const changed of [false, true]) {
    const doc = await document();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([600, 800]);
    page.drawText('PUBLIC HEADER', { x:60, y:720, size:28, font });
    page.drawText('TOP SECRET 4281', { x:60, y:620, size:24, font });
    page.drawText('VISIBLE FOOTER', { x:60, y:80, size:20, font });
    page.drawRectangle({ x:360, y:400, width:120, height:120, color:rgb(.2,.55,.85) });
    if (changed) page.drawRectangle({ x:400, y:450, width:50, height:50, color:rgb(.9,.1,.1) });
    doc.setSubject('Confidential marker: TOP SECRET 4281');
    const bytes = await doc.save();
    await fs.promises.writeFile(path.join(directory,changed?'advanced-changed.pdf':'advanced-source.pdf'),bytes);
    if (!changed) {
      // Two distinct structural defects: EOF omission is repaired by the shipped
      // QPDF build; a wrong xref pointer is deliberately beyond its recovery.
      const repairSource = await doc.save({useObjectStreams:false});
      const damaged = Buffer.from(repairSource).toString('latin1').replace(/startxref\s+(\d+)/, (_,offset) => 'startxref\n'+(Number(offset)+7));
      await fs.promises.writeFile(path.join(directory,'advanced-bad-xref.pdf'),Buffer.from(damaged,'latin1'));
      await fs.promises.writeFile(path.join(directory,'advanced-missing-eof.pdf'),Buffer.from(Buffer.from(repairSource).toString('latin1').replace(/%%EOF\s*$/,''),'latin1'));
    }
  }
  const formDoc = await document();
  const page = formDoc.addPage([600, 800]);
  const font = await formDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('OFFLINE APPLICATION FORM', { x:50, y:730, font, size:22 });
  const form = formDoc.getForm();
  const fullName = form.createTextField('FullName'); fullName.setText('Original Name');
  fullName.addToPage(page,{x:60,y:620,width:260,height:35});
  const accept = form.createCheckBox('Accepted'); accept.addToPage(page,{x:60,y:550,width:20,height:20});
  const choice = form.createDropdown('Department'); choice.addOptions(['Engineering','Design']); choice.select('Design');
  choice.addToPage(page,{x:60,y:480,width:260,height:35});
  page.drawText('KEEP LINK ANNOTATION', {x:60,y:426,font,size:12});
  const link = formDoc.context.obj({Type:PDFName.of('Annot'),Subtype:PDFName.of('Link'),Rect:[60,420,320,442],Border:[0,0,0],A:{S:PDFName.of('URI'),URI:PDFString.of('https://example.invalid/retained-link')}});
  page.node.addAnnot(formDoc.context.register(link));
  await fs.promises.writeFile(path.join(directory,'advanced-form.pdf'),await formDoc.save());
  const scanned = await document();
  const image = await scanned.embedPng(fs.readFileSync(path.join(directory,'advanced-ocr.png')));
  scanned.addPage([900,500]).drawImage(image,{x:0,y:0,width:900,height:500});
  await fs.promises.writeFile(path.join(directory,'advanced-scan.pdf'),await scanned.save());
  await fs.promises.writeFile(path.join(directory,'advanced-local.html'),'<!doctype html><html lang="en"><head><title>Local HTML fixture</title></head><body><h1>OFFLINE HTML DOCUMENT</h1><p>LOCAL FILE CONTENT 2026</p><table><tr><th>Item</th><th>Value</th></tr><tr><td>PDF</td><td>25</td></tr></table></body></html>', 'utf8');
  await fs.promises.writeFile(path.join(directory,'advanced-hostile.html'),`<!doctype html><html lang="en"><head><title>Local HTML fixture</title><style>body{color:red}</style></head><body><h1>OFFLINE HTML DOCUMENT</h1><p>LOCAL FILE CONTENT 2026</p><table><tr><th>Item</th><th>Value</th></tr><tr><td>PDF</td><td>25</td></tr></table><script>window.__unsafeImportedHtml=true;fetch('https://invalid.example/should-never-load')</script><img src="https://invalid.example/should-never-load.png" onerror="window.__unsafeImportedHtml=true"></body></html>`, 'utf8');
  const createQPDF = require('@neslinesli93/qpdf-wasm');
  const qpdfDirectory = path.dirname(require.resolve('@neslinesli93/qpdf-wasm'));
  const qpdf = await createQPDF({noInitialRun:true,wasmBinary:fs.readFileSync(path.join(qpdfDirectory,'qpdf.wasm'))});
  qpdf.FS.writeFile('/input.pdf',fs.readFileSync(path.join(directory,'advanced-missing-eof.pdf')));
  let code;try{code=qpdf.callMain(['/input.pdf','--object-streams=generate','/output.pdf']);}catch(error){code=error.status;}
  if(![0,3].includes(code))throw Error('The missing-EOF fixture cannot be normalized by QPDF: '+code);
  const repaired = await PDFDocument.load(qpdf.FS.readFile('/output.pdf'));
  if(repaired.getPageCount()!==1)throw Error('Repair fixture verification lost pages');
  if(!/%%EOF\s*$/.test(Buffer.from(qpdf.FS.readFile('/output.pdf')).toString('latin1')))throw Error('QPDF did not restore the EOF marker');
  console.log('Verified missing-EOF normalization with actual QPDF (exit '+code+').');
  console.log('Created advanced source, changed, form, and image-only PDF fixtures.');
})().catch(error => { console.error(error); process.exitCode=1; });
