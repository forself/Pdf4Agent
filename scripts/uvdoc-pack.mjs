// Build and audit the separate model ZIP. Main package checks only need the
// shipped notices and browser pins, never an installed model or network access.
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {verifyUvdocNotices} from './dependency-notices.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.resolve(root, name));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const {model, required} = await verifyUvdocNotices(read);
const filename = 'Pdf4Agent-uvdoc.zip';
const archive = 'dist/' + filename;
const mode = process.argv[2];
if (!['--build', '--verify', '--verify-notices'].includes(mode)) throw Error('Use --build, --verify [path] or --verify-notices');

function checkModel(bytes) {
  assert.equal(bytes.length, model.bytes, 'UVDoc model size');
  assert.equal(sha(bytes), model.sha256, 'UVDoc model SHA-256');
  return bytes;
}
async function source() {
  try { return checkModel(await read('output/uvdoc.onnx')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const response = await fetch(model.url, {credentials:'omit', referrerPolicy:'no-referrer'});
  if (!response.ok) throw Error('UVDoc download failed: HTTP ' + response.status);
  return checkModel(Buffer.from(await response.arrayBuffer()));
}

const docs = new Map(required.map(name => [path.posix.basename(name), name]));
docs.set('Pdf4Agent-MIT.txt', 'LICENSE');
const files = [model.path, ...docs.keys()].sort();
async function build(JSZip) {
  const zip = new JSZip();
  for (const name of files) {
    zip.file(name, name === model.path ? await source() : await read(docs.get(name)), {
      createFolders:false, date:new Date('2000-01-01T00:00:00Z')
    });
  }
  return zip.generateAsync({type:'nodebuffer', platform:'DOS', compression:'DEFLATE', compressionOptions:{level:6}});
}
async function verify(JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes, {checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files).sort(), files, 'Unexpected UVDoc archive members');
  checkModel(await zip.file(model.path).async('nodebuffer'));
  for (const [name, local] of docs) {
    assert((await zip.file(name).async('nodebuffer')).equals(await read(local)), 'Stale UVDoc notice: ' + name);
  }
}

await import('../js/uvdoc-pack.js');
const loader = globalThis.PdfUVPack;
assert.equal(loader.filename, filename);
assert.equal(loader.modelSha256, model.sha256);
assert.equal(loader.modelBytes, model.bytes);
if (mode === '--verify-notices') {
  assert.match(loader.sha256, /^[a-f0-9]{64}$/);
  assert(loader.bytes > 0 && loader.bytes < 40 * 1024 ** 2);
  console.log('Verified UVDoc model pin, upstream licenses and bilingual notices.');
} else {
  const JSZip = (await import('jszip')).default;
  const target = mode === '--verify' && process.argv[3] || archive;
  const bytes = mode === '--build' ? await build(JSZip) : await read(target);
  await verify(JSZip, bytes);
  const checksum = sha(bytes) + '  ' + filename + '\n';
  console.log(bytes.length + ' bytes, ' + checksum.trim());
  assert.equal(sha(bytes), loader.sha256, 'Review UVDoc ZIP before updating js/uvdoc-pack.js');
  assert.equal(bytes.length, loader.bytes);
  if (mode === '--build') {
    await mkdir(path.join(root,'dist'),{recursive:true});
    await writeFile(path.join(root,archive),bytes);
    await writeFile(path.join(root,archive + '.sha256'),checksum);
  } else {
    if (target === archive) assert.equal(String(await read(target + '.sha256')), checksum);
    // Exercise the browser loader against the actual standalone archive.
    globalThis.JSZip = JSZip;
    const file = new Blob([bytes]);
    const progress = [];
    checkModel(Buffer.from(await loader.load(file, {onProgress:n => progress.push(n)})));
    assert(progress[0] === 0 && progress.at(-1) === 1 && progress.every((v,i) => !i || v >= progress[i-1]));
    const controller = new AbortController();
    await assert.rejects(loader.load(file,{signal:controller.signal,onProgress:n => {
      if (n >= 0.1) controller.abort();
    }}), {name:'AbortError'});
    const changed = new Blob([new Uint8Array([bytes[0] ^ 1]), file.slice(1)]);
    await assert.rejects(loader.load(changed), {code:'UV_PACK_INVALID'});
    await assert.rejects(loader.load(file.slice(1)), {code:'UV_PACK_INVALID'});
    console.log('PASS UVDoc model, notices, browser pins, progress, cancellation and malformed ZIP rejection.');
  }
}
