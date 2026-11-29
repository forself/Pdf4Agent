// Owner-only encrypted PDF: the opening password is deliberately empty.
const fs = require('node:fs');
const path = require('node:path');
const createQPDF = require('@neslinesli93/qpdf-wasm');
(async () => {
  const modulePath = path.dirname(require.resolve('@neslinesli93/qpdf-wasm'));
  const qpdf = await createQPDF({ noInitialRun: true, wasmBinary: fs.readFileSync(path.join(modulePath, 'qpdf.wasm')) });
  const directory = path.join(__dirname, 'fixtures');
  qpdf.FS.writeFile('/input.pdf', new Uint8Array(fs.readFileSync(path.join(directory, 'sample-three-pages.pdf'))));
  const code = qpdf.callMain(['/input.pdf', '--encrypt', '--user-password=', '--owner-password=fixture-owner-only', '--bits=256', '--', '/output.pdf']);
  if (code !== 0 && code !== 3) throw new Error('QPDF fixture failed: ' + code);
  fs.writeFileSync(path.join(directory, 'owner-only.pdf'), qpdf.FS.readFile('/output.pdf'));
  console.log('Created tests/fixtures/owner-only.pdf (empty opening password).');
})().catch(error => { console.error(error); process.exitCode = 1; });
