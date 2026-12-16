import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readDependencySources, readCorrectionManifest, readScanManifest } from './dependency-notices.mjs';
import { verifyPalmResources } from './vendor-palm.mjs';
import { pdfLibNotice } from './pdf-lib-attribution.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = relative => readFile(path.join(root, relative));
const json = async relative => JSON.parse(await read(relative));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const normalize = bytes => bytes.toString('utf8').replaceAll('\r\n', '\n').trim();
const entries = new Map();
const raw = (local, url, mode = 'text') => entries.set(local, { path: local, url, mode });
const npm = (local, name, version, member, mode = 'text') =>
  entries.set(local, { path: local, package: name, version, member, mode });

npm('vendor/licenses/esbuild-MIT.txt', 'esbuild', '0.28.2', 'LICENSE.md');
for (const notice of await readDependencySources(read)) raw(notice.path, notice.source, notice.mode);
for (const notice of (await readCorrectionManifest(read)).notices) raw(notice.path, notice.source, 'bytes');
for (const item of (await json('licenses/runtime-packages.json')).packages) {
  if (item.name === '@pdf-lib/fontkit') continue;
  for (const local of item.notices) {
    const member = local.endsWith('isarray__README-license.txt') ? 'README.md' : path.basename(local).split('__').at(-1);
    npm(local, item.name, item.version, member);
  }
}
for (const item of (await json('licenses/fontkit-dependencies.json')).packages)
  for (const local of item.notices)
    npm(local, item.name, item.version, path.basename(local).split('__package__')[1].replace(/\.txt$/, ''));
for (const item of (await json('licenses/wasm-dependencies.json')).packages)
  for (const local of item.notices) raw(local, item.source);
const wasmBase = 'https://raw.githubusercontent.com/neslinesli93/qpdf-wasm/a9a7f0aafa4ce373517fcdb3999e6311e76490c0/';
for (const [local, upstream] of [['build.sh.txt', 'build.sh'], ['Dockerfile.txt', 'Dockerfile'], ['patches__jpeg-turbo.patch.txt', 'patches/jpeg-turbo.patch']])
  raw('vendor/licenses/wasm/' + local, wasmBase + upstream);

const ocr = await json('licenses/ocr.json');
for (const item of ocr.assets.filter(item => item.path.startsWith('vendor/licenses/'))) {
  if (item.source.startsWith('npm:tesseract.js-core/'))
    raw(item.path, 'https://raw.githubusercontent.com/naptha/tesseract.js-core/3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884/' + item.source.slice('npm:tesseract.js-core/'.length));
  else if (item.source.startsWith('npm:tesseract.js/'))
    npm(item.path, 'tesseract.js', '6.0.1', item.source.slice('npm:tesseract.js/'.length));
  else if (item.source.includes('.tgz#')) {
    const upstream = new URL(item.source);
    const pkg = ocr.packages.find(pkg => item.path === pkg.notices?.[0]);
    npm(item.path, pkg.name, pkg.version, upstream.hash.slice('#package/'.length));
  } else raw(item.path, item.source);
}
for (const [local, name, version, member] of [
  ['vendor/licenses/pdf-lib.txt', 'pdf-lib', '1.17.1', 'LICENSE.md'],
  ['vendor/licenses/jszip.txt', 'jszip', '3.10.1', 'LICENSE.markdown'],
  ['vendor/licenses/pdfjs.txt', 'pdfjs-dist', '5.4.624', 'LICENSE'],
  ['vendor/licenses/qpdf-wasm.txt', '@neslinesli93/qpdf-wasm', '0.3.1', 'LICENSE'],
  ...['cmaps/LICENSE', 'iccs/LICENSE', 'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION',
    ...['JBIG2', 'OPENJPEG', 'QCMS', 'PDFJS_JBIG2', 'PDFJS_OPENJPEG', 'PDFJS_QCMS'].map(name => 'wasm/LICENSE_' + name)]
    .map(member => ['vendor/pdfjs/' + member, 'pdfjs-dist', '5.4.624', member]),
]) npm(local, name, version, member);
raw('vendor/licenses/fontkit.txt', 'https://raw.githubusercontent.com/foliojs/fontkit/5d723995b4ff35ce78c9a486d89ede93672f047a/LICENSE');
raw('vendor/licenses/qpdf.txt', 'https://raw.githubusercontent.com/qpdf/qpdf/v12.2.0/LICENSE.txt');
raw('vendor/licenses/qpdf-notice.md', 'https://raw.githubusercontent.com/qpdf/qpdf/v12.2.0/NOTICE.md');
const font = await json('fonts/SOURCE.json');
raw('fonts/OFL.txt', font.licenseSource);
const patch = await json('licenses/fontkit-patch.json');
raw('licenses/fontkit-upstream-CFFSubset.txt', patch.backport.source);

const bricks = await json('licenses/bricks-third-party.json');
for (const item of bricks.software) {
  for (const local of item.noticefiles) {
    if (item.sourceURL.includes('.tgz#')) npm(local, item.name, item.version, new URL(item.sourceURL).hash.slice('#package/'.length));
    else raw(local, item.sourceURL, item.spdx === 'Unicode-DFS-2016' ? 'contained-text' : 'text');
  }
}
npm('vendor/licenses/bricks-html2canvas-bundle-preserved-notices.txt', 'html2canvas', '1.4.1', 'dist/html2canvas.min.js', 'comment-blocks');
npm('vendor/licenses/fontkit-bundled-original-notices.txt', '@pdf-lib/fontkit', '1.1.1', 'dist/fontkit.umd.js', 'comment-blocks');
const office = await json('licenses/office-full.json');
for (const item of office.noticefiles) {
  if (item.sourceURL.includes('.tgz#')) npm(item.path, 'zetajs', '1.2.0', 'LICENSE');
  else raw(item.path, item.sourceURL);
}
npm('vendor/office-full/ZETAJS-LICENSE.txt', 'zetajs', '1.2.0', 'LICENSE');

// Check the actual distributed assets as well, not just their companion text.
for (const [local, name, version, member, comparison = 'bytes'] of [
  ['vendor/pdf-lib.min.js', 'pdf-lib', '1.17.1', 'dist/pdf-lib.min.js', 'attributed-pdf-lib'],
  ['vendor/jszip.min.js', 'jszip', '3.10.1', 'dist/jszip.min.js'],
  ['vendor/fontkit.umd.min.js', '@pdf-lib/fontkit', '1.1.1', 'dist/fontkit.umd.min.js', 'reviewed-fontkit-patch'],
  ['vendor/qpdf/qpdf.js', '@neslinesli93/qpdf-wasm', '0.3.1', 'dist/qpdf.js'],
  ['vendor/qpdf/qpdf.wasm', '@neslinesli93/qpdf-wasm', '0.3.1', 'dist/qpdf.wasm'],
]) npm(local, name, version, member, comparison);
async function files(relative) {
  const result = [];
  for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = relative + '/' + item.name;
    if (item.isDirectory()) result.push(...await files(child));
    else result.push(child);
  }
  return result;
}
for (const local of await files('vendor/pdfjs')) {
  if (entries.has(local)) continue;
  const member = local === 'vendor/pdfjs/pdf.mjs' ? 'legacy/build/pdf.min.mjs' :
    local === 'vendor/pdfjs/pdf.worker.mjs' ? 'legacy/build/pdf.worker.min.mjs' : local.slice('vendor/pdfjs/'.length);
  npm(local, 'pdfjs-dist', '5.4.624', member, 'bytes');
}
for (const item of ocr.assets.filter(item => !item.path.startsWith('vendor/licenses/'))) {
  if (item.source.startsWith('npm:')) {
    const core = item.source.startsWith('npm:tesseract.js-core/');
    const name = core ? 'tesseract.js-core' : 'tesseract.js';
    npm(item.path, name, core ? '6.1.2' : '6.0.1', item.source.slice(('npm:' + name + '/').length), 'bytes');
  } else raw(item.path, item.source, item.path.endsWith('.gz') ? 'gzip-original' : 'bytes');
}
raw(font.path, font.source, 'bytes');
for (const item of bricks.software) {
  if (!['leaflet', 'html2canvas'].includes(item.name)) continue;
  for (const local of item.path) {
    const member = item.name === 'leaflet' ? 'dist/' + local.slice('lib/ui_components/vendor/leaflet/'.length) : 'dist/html2canvas.min.js';
    npm(local, item.name, item.version, member, local.endsWith('.css') ? 'text' : 'bytes');
  }
}
for (const item of (await json('vendor/office-full/RUNTIME.json')).assets.filter(item => item.bundled && !item.path.includes('LICENSE')))
  npm('vendor/office-full/' + item.path, 'zetajs', '1.2.0', item.archivePath.slice('package/'.length), 'bytes');
const ownedOfficeFiles = new Set(['frame.html', 'frame.js', 'office-thread.js', 'README.md', 'RUNTIME.json'].map(name => 'vendor/office-full/' + name));
// The scan script is a local wrapper with four upstream files. Compare the
// decoded member bytes to their pinned digests, including in offline audits.
// The separate online report covers the other, individually sourced assets.
const scan = await readScanManifest(read);
const palm = await verifyPalmResources(read);
console.log('Verified pinned palm weights, wrapper and upstream notices for ' + palm.dest);
execFileSync(process.execPath, ['scripts/vendor-scan.mjs', '--verify'], {cwd: root, stdio: 'inherit'});
for (const local of [...await files('vendor'), ...await files('fonts'), ...await files('lib/ui_components/vendor')]) {
  if (local.startsWith('vendor/licenses/') || local === 'fonts/SOURCE.json' || ownedOfficeFiles.has(local)) continue;
  if (!entries.has(local) && local !== scan.dest && local !== palm.dest) throw Error('Uninventoried distributed vendor asset: ' + local);
}

const target = path.join(root, 'tests/upstream-license-audit.json');
const definitionSha256 = sha(Buffer.from(JSON.stringify([...entries.values()])));
if (!process.argv.includes('--online')) {
  const report = JSON.parse(await readFile(target));
  if (!report.passed || report.entries.length !== entries.size ||
      new Set(report.entries.map(item => item.path)).size !== entries.size || report.definitionSha256 !== definitionSha256)
    throw Error('Run the reviewed online upstream audit first');
  for (const entry of report.entries)
    if (!entry.passed || !entries.has(entry.path) || sha(await read(entry.path)) !== entry.localSha256)
      throw Error('Upstream-verified license changed: ' + entry.path);
  console.log('PASS ' + report.entries.length + ' upstream-verified notices/assets unchanged; no network used.');
  process.exit(0);
}

const fetched = new Map();
function fetchBytes(url) {
  if (!/^https:\/\/(?:registry\.npmjs\.org|raw\.githubusercontent\.com|gitlab\.com)\//.test(url))
    throw Error('Unapproved primary-source host: ' + url);
  if (!fetched.has(url)) fetched.set(url, (async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000), credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw Error('HTTP ' + response.status + ': ' + url);
    return Buffer.from(await response.arrayBuffer());
  })());
  return fetched.get(url);
}
function unpack(bytes) {
  const content = gunzipSync(bytes), files = new Map();
  for (let offset = 0; offset + 512 <= content.length;) {
    const header = content.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const str = (start, end) => header.subarray(start, end).toString().replace(/\0.*$/s, '');
    const prefix = str(345, 500), name = (prefix ? prefix + '/' : '') + str(0, 100);
    const size = parseInt(str(124, 136).trim() || '0', 8);
    if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > content.length) throw Error('Malformed upstream tar archive');
    if (header[156] === 0 || header[156] === 48) files.set(name, content.subarray(offset + 512, offset + 512 + size));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
const packages = new Map();
function getPackage(name, version) {
  const key = name + '@' + version;
  if (!packages.has(key)) packages.set(key, (async () => {
    const metadataURL = 'https://registry.npmjs.org/' + name + '/' + version;
    const metadata = JSON.parse((await fetchBytes(metadataURL)).toString());
    if (metadata.name !== name || metadata.version !== version) throw Error('Package identity mismatch: ' + key);
    const bytes = await fetchBytes(metadata.dist.tarball);
    const integrity = metadata.dist.integrity?.split(' ').find(value => value.startsWith('sha512-'));
    if (!integrity || createHash('sha512').update(bytes).digest('base64') !== integrity.slice(7))
      throw Error('Published package integrity mismatch: ' + key);
    return { files: unpack(bytes), url: metadata.dist.tarball, integrity, metadataURL, license: metadata.license };
  })());
  return packages.get(key);
}
const results = [];
let cursor = 0;
const work = [...entries.values()];
async function worker() {
  while (cursor < work.length) {
    const entry = work[cursor++];
    try {
      const local = await read(entry.path);
      let source, evidence = {};
      if (entry.package) {
        const pkg = await getPackage(entry.package, entry.version);
        const member = [...pkg.files.keys()].find(key => key.toLowerCase() === ('package/' + entry.member).toLowerCase());
        if (!member) throw Error('Published archive lacks ' + entry.member + ': ' + entry.package);
        source = pkg.files.get(member);
        evidence = { url: pkg.url + '#' + member, packageIntegrity: pkg.integrity, packageLicense: pkg.license, metadataURL: pkg.metadataURL };
      } else {
        source = await fetchBytes(entry.url);
        evidence = { url: entry.url };
      }
      let matches = false;
      if (entry.mode === 'bytes') matches = local.equals(source);
      else if (entry.mode === 'attributed-pdf-lib') matches = local.equals(Buffer.concat([Buffer.from(pdfLibNotice), source]));
      else if (entry.mode === 'gzip-original') matches = gunzipSync(local).equals(source);
      else if (entry.mode === 'reviewed-fontkit-patch') matches = sha(source) === patch.upstream.sha256 && sha(local) === patch.result.sha256;
      else if (entry.mode === 'contained-text') matches = normalize(source).includes(normalize(local));
      else if (entry.mode === 'comment-blocks') {
        const blocks = local.toString().match(/\/\*[\s\S]*?\*\//g) || [];
        matches = blocks.length > 0 && blocks.every(block => normalize(source).includes(normalize(Buffer.from(block))));
      } else matches = normalize(local) === normalize(source);
      results.push({ path: entry.path, passed: matches, comparison: entry.mode,
        localSha256: sha(local), sourceSha256: sha(source), ...evidence,
        ...(!matches ? { error: 'Notice content differs from primary source; manual review required' } : {}) });
    } catch (error) { results.push({ path: entry.path, passed: false, error: error.message }); }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
results.sort((a, b) => a.path.localeCompare(b.path, 'en'));
const report = { schemaVersion: 1, auditedAt: new Date().toISOString(), definitionSha256, passed: results.every(item => item.passed),
  scope: 'Primary upstream notices and all distributed vendor runtime assets, with npm tarballs verified against publisher registry SHA-512. Binary assets compare byte-for-byte; gzip models compare the decompressed original. Reviewed fontkit changes compare both original and patched hashes. Text permits only CRLF/LF and surrounding whitespace normalization. Derived notices require exact source-contained text or exact comment blocks. This does not attest to native build reproducibility or ownership of original code.', entries: results };
await writeFile(target, JSON.stringify(report, null, 2) + '\n');
for (const item of results.filter(item => !item.passed)) console.error(item.path + ': ' + item.error);
console.log((report.passed ? 'PASS ' : 'FAIL ') + results.filter(item => item.passed).length + '/' + results.length + ' primary upstream notices/assets; report tests/upstream-license-audit.json');
if (!report.passed) process.exitCode = 1;
