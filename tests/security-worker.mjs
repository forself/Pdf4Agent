// Runs js/security-worker.js in plain Node with the vendored QPDF WASM: lossless
// optimization, AES-256 permissions, and rejection of unknown permission values.
// The worker's globals (self, importScripts, postMessage) are stubbed; the qpdf
// binary and the worker code are the shipped files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const qpdfDir = path.join(root, 'vendor/qpdf');
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(root, 'vendor/pdf-lib.min.js'), 'utf8'));
const P = globalThis.PDFLib;
globalThis.require = createRequire(import.meta.url); globalThis.__dirname = qpdfDir;
vm.runInThisContext(fs.readFileSync(path.join(qpdfDir, 'qpdf.js'), 'utf8') + '\nglobalThis.Module = Module;', {filename: path.join(qpdfDir, 'qpdf.js')});
const workerSource = fs.readFileSync(path.join(root, 'js/security-worker.js'), 'utf8');

function runWorker(data) {
  return new Promise(resolve => {
    const sandbox = {
      location: {protocol: 'file:', href: pathToFileURL(path.join(root, 'js/security-worker.js')).href},
      importScripts: () => {}, crypto: globalThis.crypto, URL, console: {log() {}, error() {}},
      Module: options => globalThis.Module({...options, locateFile: () => path.join(qpdfDir, 'qpdf.wasm')}),
      postMessage: message => { if (message.type !== 'progress') resolve(message); }
    };
    sandbox.self = sandbox;
    vm.runInNewContext(workerSource, sandbox);
    sandbox.onmessage({data});
  });
}
async function fixture() {
  const doc = await P.PDFDocument.create(), font = await doc.embedFont(P.StandardFonts.Helvetica);
  for (let i = 0; i < 20; i++) doc.addPage([595, 842]).drawText('Repeated content line '.repeat(3) + i, {x: 30, y: 400, size: 10, font});
  // Unused, uncompressed bloat that a lossless pass can drop or compress.
  doc.context.register(doc.context.stream('% padding\n'.repeat(4000)));
  return doc.save({useObjectStreams: false});
}

const tests = [];
const test = (name, body) => tests.push({name, body});

test('optimize: lossless, smaller, still opens with the same pages', async () => {
  const input = await fixture();
  const message = await runWorker({tool: 'optimize', bytes: input.slice().buffer, optimize: {}});
  assert.equal(message.type, 'result', message.message);
  const output = new Uint8Array(message.bytes);
  assert.ok(output.length < input.length, `${output.length} < ${input.length}`);
  assert.equal((await P.PDFDocument.load(output)).getPageCount(), 20);
});

test('optimize: linearize writes a linearization dictionary', async () => {
  const message = await runWorker({tool: 'optimize', bytes: (await fixture()).buffer, optimize: {linearize: true}});
  assert.equal(message.type, 'result');
  assert.match(Buffer.from(message.bytes).subarray(0, 2048).toString('latin1'), /\/Linearized/);
});

test('encrypt: permissions are written as restrictions', async () => {
  const message = await runWorker({tool: 'encrypt', bytes: (await fixture()).buffer, password: 'open-me', permissions: {print: 'low', modify: 'none', extract: 'n'}});
  assert.equal(message.type, 'result', message.message);
  const text = Buffer.from(message.bytes).toString('latin1');
  assert.match(text, /\/V 5/); assert.match(text, /\/R 6/);
  const value = Number(/\/P (-?\d+)/.exec(text)[1]);
  // Bits (1-based): 3 print, 4 modify, 5 copy, 6 annotate, 9 fill forms, 10 extract for accessibility, 11 assemble, 12 high-quality print.
  const bit = n => (value >>> (n - 1)) & 1;
  assert.equal(bit(3), 1, 'low-resolution print allowed'); assert.equal(bit(12), 0, 'high-quality print denied');
  assert.equal(bit(4), 0); assert.equal(bit(6), 0); assert.equal(bit(9), 0); assert.equal(bit(11), 0);
  assert.equal(bit(5), 0, 'copy denied');
});

test('encrypt: unknown permission values are refused', async () => {
  const message = await runWorker({tool: 'encrypt', bytes: (await fixture()).buffer, password: 'x', permissions: {print: 'full --decrypt'}});
  assert.equal(message.type, 'error'); assert.match(message.message, /權限設定不正確/);
});

let failed = 0;
for (const {name, body} of tests) {
  try { await body(); console.log('PASS', name); } catch (error) { failed++; console.log('FAIL', name); console.log(error.stack || error); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
