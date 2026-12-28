// Documents of the website share one PDF.js worker. Closing one document must
// not stop another. Plain Node with a message channel in place of the worker.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {MessageChannel} from 'node:worker_threads';

globalThis.DOMMatrix ??= class { constructor(m = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } };
globalThis.Worker = class {};
class Port extends Worker {
  #port; #handlers = new Set();
  constructor(port) { super(); this.#port = port; port.on('message', data => { for (const handler of [...this.#handlers]) handler({data, target: this}); }); }
  postMessage(data, transfer) { this.#port.postMessage(data, Array.isArray(transfer) ? transfer : transfer?.transfer || []); }
  addEventListener(type, handler, options) { if (type === 'message') { this.#handlers.add(handler); options?.signal?.addEventListener('abort', () => this.#handlers.delete(handler)); } }
  removeEventListener(type, handler) { this.#handlers.delete(handler); }
  terminate() {}
}
const library = await import('../vendor/pdfjs/pdf.mjs'), {WorkerMessageHandler} = await import('../vendor/pdfjs/pdf.worker.mjs');
const {withWorker} = await import('../js/runtime-assets.js');
const {port1, port2} = new MessageChannel(); WorkerMessageHandler.initializeFromPort(new Port(port2));
const pdfjs = withWorker(library, new Port(port1));
const source = fs.readFileSync(new URL('./fixtures/reverse-office-source.pdf', import.meta.url));
const fonts = new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/, '');
const open = (data = new Uint8Array(source)) => pdfjs.getDocument({data, verbosity: 0, standardFontDataUrl: fonts});
const words = async task => (await (await (await task.promise).getPage(1)).getTextContent()).items.length;
let checks = 0;
async function check(name, run) {
  let timer; await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(name + ' did not finish')), 15000); })]); clearTimeout(timer);
  checks++; console.log('PASS ' + name);
}
assert.equal(pdfjs.OPS, library.OPS);
await check('a document opens while the one before it closes', async () => {
  for (let round = 0; round < 10; round++) { const first = open(); await first.promise; const closing = first.destroy(), second = open(); assert.ok(await words(second) > 0); await closing; await second.destroy(); }
});
await check('closing one of two open documents leaves the other readable', async () => {
  const [first, second] = [open(), open()]; await Promise.all([first.promise, second.promise]); await first.destroy(); assert.ok(await words(second) > 0); await second.destroy();
});
await check('a cancelled or broken file does not stop the next one', async () => {
  const cancelled = open(), refused = assert.rejects(cancelled.promise); await Promise.all([cancelled.destroy(), refused]);
  const broken = open(new TextEncoder().encode('not a PDF')); await assert.rejects(broken.promise, {name: 'InvalidPDFException'}); const closing = broken.destroy();
  const next = open(); assert.ok(await words(next) > 0); await closing; await next.destroy();
});
console.log(`${checks}/${checks} shared PDF worker checks passed`);
process.exit(0);
