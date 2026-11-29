// Recreate PDF fixtures without downloading any documents.
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts, degrees, rgb } = require('pdf-lib');
(async () => {
  const directory = path.join(__dirname, 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, label, sizes] of [
    ['sample-three-pages.pdf', 'A', [[320, 440, 0], [430, 550, 90], [540, 660, 180]]],
    ['sample-two-pages.pdf', 'B', [[610, 720, 0], [620, 730, 0]]]
  ]) {
    const doc = await PDFDocument.create();
    doc.setTitle('Offline test fixture ' + label);
    doc.setCreationDate(new Date('2024-01-01T00:00:00Z'));
    doc.setModificationDate(new Date('2024-01-01T00:00:00Z'));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    sizes.forEach(([width, height, rotation], i) => {
      const page = doc.addPage([width, height]);
      page.setRotation(degrees(rotation));
      page.drawRectangle({ x: 20, y: 20, width: width - 40, height: height - 40, color: rgb(.88, .95, .92) });
      page.drawText(`${label}${i + 1}`, { x: 35, y: height - 75, size: 40, font, color: rgb(.1, .35, .3) });
      page.drawText(`${width} x ${height} pt / rotation ${rotation}`, { x: 35, y: 60, size: 13, font });
    });
    fs.writeFileSync(path.join(directory, name), await doc.save());
  }
  fs.writeFileSync(path.join(directory, 'broken.pdf'), Buffer.from('%PDF-1.7\nintentional broken fixture'));
  console.log('Created PDF fixtures in tests/fixtures.');
})().catch(error => { console.error(error); process.exitCode = 1; });
