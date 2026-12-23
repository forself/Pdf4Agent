// Exercise the real distribution pins with both the directory reader and
// simulated same-origin responses. No HTTP service or document uploads.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {collectReleasePaths} from '../scripts/build-integrity.mjs';

const bytes = name => readFile(new URL('../' + name, import.meta.url));
const code = (await bytes('js/privacy-hashes.js')) + '\n' + (await bytes('js/privacy-integrity.js'));
const base = 'https://example.invalid/Pdf4Agent/';
const requested = [];
let corrupt = false, unrelatedReads = 0;
async function fetch(url, options) {
  const name = url.href.slice(base.length);
  requested.push({url, name, options});
  if (corrupt && name === 'js/entry.js') return new Response(null, {status:404});
  const content = await bytes(name);
  if (corrupt && name === 'js/app.js') content[0] ^= 1;
  if (corrupt && name === 'index.html') return new Response(Buffer.concat([content, content]));
  return new Response(content);
}
function load(href, crypto = webcrypto) {
  const context = {location:new URL(href), URL, crypto, fetch};
  runInNewContext(code, context);
  return context;
}
const localURL = 'file:///extracted/index.html';
const {Pdf4AgentPins:pins, Pdf4AgentIntegrity:local} = load(localURL);
const {Pdf4AgentIntegrity:remote} = load(base);
for (const name of await collectReleasePaths()) assert(pins.paths.includes(name), name);
for (const name of ['index.html','sw.js','js/privacy-monitor.js','js/privacy-integrity.js','js/app.js',
    'js/ocr-runtime.js','js/translation-engine.js','knowledge/models/retrieval.js',
    'lib/ui_components/index.js','css/app.css','vendor/pdfjs/pdf.worker.mjs','portable/app.js']) {
  assert(local.paths.includes(name), name);
}
assert(!local.paths.includes('js/privacy-hashes.js'));
const directory = local.paths.map(name => ({
  webkitRelativePath:'extracted/' + name, size:pins.sizes[name], arrayBuffer:() => bytes(name)
}));
const personal = {webkitRelativePath:'extracted/private.pdf', arrayBuffer() { unrelatedReads++; }};
const progress = [];
function pass(result) {
  assert.equal(result.checked, result.total);
  assert.deepEqual([...result.failed], []);
  assert.deepEqual([...result.missing], []);
}
pass(await local.check({files:[...directory, personal], onProgress:p => progress.push(p.checked)}));
assert.equal(progress[0], 0);
assert.equal(progress.at(-1), directory.length);
assert(progress.every((value, i) => !i || value > progress[i-1]));
const edited = directory.filter(file => file.webkitRelativePath !== 'extracted/js/entry.js');
edited.find(file => file.webkitRelativePath === 'extracted/portable/app.js').arrayBuffer = async () => {
  const data = await bytes('portable/app.js');
  data[0] ^= 1;
  return data;
};
const bad = await local.check({files:edited});
assert.deepEqual([...bad.failed], ['portable/app.js']);
assert.deepEqual([...bad.missing], ['js/entry.js']);
await assert.rejects(local.check());
for (const files of [[], [personal], [directory[0], directory[0]],
    [directory[0], {webkitRelativePath:'other/index.html'}],
    [directory[0], {webkitRelativePath:'extracted/../private.pdf'}]]) {
  await assert.rejects(local.check({files}));
}
assert.equal(unrelatedReads, 0);
assert.equal(requested.length, 0);
await assert.rejects(load(base, null).Pdf4AgentIntegrity.check());
const reading = new AbortController(), updates = [];
const interrupted = {...directory[0], arrayBuffer:async () => {
  reading.abort();
  return new Uint8Array(0);
}};
await assert.rejects(local.check({files:[interrupted], signal:reading.signal,
  onProgress:({checked}) => updates.push(checked)}), {name:'AbortError'});
assert.deepEqual(updates, [0]);
const abort = new AbortController();
await assert.rejects(remote.check({signal:abort.signal, onProgress:() => abort.abort()}), {name:'AbortError'});
assert.equal(requested.length, 0);
const good = await remote.check();
pass(good);
assert.equal(requested.length, good.total);
assert(requested.some(item => item.name === 'index.html'));
assert(requested.some(item => item.name === 'sw.js'));
for (const file of ['portable/app.js',...pins.engines]) {
  assert(requested.some(item=>item.name===file),'Unchecked web runtime '+file);
}
for (const {url, name, options} of requested) {
  assert(url.href.startsWith(base));
  assert(name==='portable/app.js' || !/^portable\/|\/tesseract\/|\/office-(?:lite|full)/.test(name), name);
  assert.equal(options.mode, 'same-origin');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.referrerPolicy, 'no-referrer');
}
corrupt = true;
const changed = await remote.check();
assert.deepEqual([...changed.failed], ['index.html', 'js/app.js']);
assert.deepEqual([...changed.missing], ['js/entry.js']);
console.log('PASS integrity: ' + directory.length + ' local, ' + good.total +
  ' hosted pins. Tampering, oversize, missing, invalid roots, privacy, abort and unsupported SHA-256 checked.');
