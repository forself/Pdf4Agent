// Exercise the same notice gate used for release ZIPs, using in-memory copies.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';
import {verifyArchivedNotices} from '../scripts/dependency-notices.mjs';

const archive = await JSZip.loadAsync(await readFile(new URL('../dist/Pdf4Agent.zip', import.meta.url)));
// Cache by ZIP entry object, not path. Replacements and removals still exercise
// the real ZIP reader without inflating the Eigen source for every test case.
const decoded = new WeakMap();
async function read(file) {
  const entry = archive.file(file);
  if (!entry) throw Error('ZIP missing ' + file);
  if (!decoded.has(entry)) decoded.set(entry, entry.async('nodebuffer'));
  return decoded.get(entry);
}
const offline = JSON.parse(await read('offline-manifest.json')).files;
const check = () => verifyArchivedNotices(read, offline);
await check();

let removed=0, altered=0;
async function rejectChange(file, replacement, expected) {
  const saved = await read(file);
  if (replacement === null) archive.remove(file);
  else archive.file(file, replacement);
  try {
    await assert.rejects(check, expected);
    if(replacement===null)removed++;
    else altered++;
  } finally {
    archive.file(file, saved);
  }
}

const modelSnapshot='knowledge/models/SNAPSHOT.json';
const modelGuide='knowledge/models/model-notices/README.md';
const modelLicense='knowledge/models/LICENSE';
const modelTerms='knowledge/models/THIRD_PARTY_NOTICES.md';
for(const path of ['licenses/Bricks4Agent-MIT.txt','knowledge/licenses/Apache-2.0.txt','licenses/model4agent-engine-notices.md']){
  await rejectChange(path,'truncated',/Invalid local inference notice/);
}
await rejectChange(modelSnapshot,'{}',/Review the Model4Agent snapshot/);
for(const file of [modelGuide,modelLicense,modelTerms,'knowledge/models/model-notices/Qwen-original.md','knowledge/models/model-notices/sources.json']){
  await rejectChange(file,null,{message:'ZIP missing '+file});
  await rejectChange(file,'truncated',/Model4Agent asset differs/);
  await assert.rejects(verifyArchivedNotices(read,offline.filter(name=>name!==file)),
    {message:'Offline manifest omits '+file});
  altered++;
}
const manifestFile = 'licenses/standard-fonts.json';
const fonts = JSON.parse(await read(manifestFile));
const core = 'vendor/licenses/core-js-3.47.0-MIT.txt';
const zh = 'licenses/DEPENDENCY-NOTICES.zh-TW.md';
const en = 'licenses/DEPENDENCY-NOTICES.en.md';
const correctionDir = 'licenses/handwriting-correction/';
const correctionFile = correctionDir + 'sources.json';
const correction = JSON.parse(await read(correctionFile));
const correctionEn = correctionDir + 'README.en.md';
const correctionZh = correctionDir + 'README.zh-TW.md';
const scanDir = 'licenses/scan/';
const scanFile = scanDir + 'SOURCES.json';
const scan = JSON.parse(await read(scanFile));
const scanZh = scanDir + 'README.zh-TW.md';
const scanEn = scanDir + 'README.en.md';
const eigen = scanDir + 'sources/Eigen-source.zip';
const uvDir = 'licenses/uvdoc/';
const uvFile = uvDir + 'SOURCES.json';
const uv = JSON.parse(await read(uvFile));
const uvZh = uvDir + 'README.zh-TW.md';
const uvEn = uvDir + 'README.en.md';
const palmDir = 'licenses/palm/';
const palmFile = palmDir + 'SOURCES.json';
const palm = JSON.parse(await read(palmFile));
const palmZh = palmDir + 'README.zh-TW.md';
const palmEn = palmDir + 'README.en.md';
const mtManifest = 'licenses/translation/SOURCES.json';
const mtNotices = JSON.parse(await read(mtManifest)).notices.map(n=>n.path);
await rejectChange(mtManifest,'{}',/Review translation source manifest/);
for(const file of mtNotices)await rejectChange(file,'truncated',/Translation notice differs/);
const required = [zh, en, core, mtManifest, ...mtNotices,
  palmFile, palmEn, palmZh, ...palm.notices.map(entry => entry.local), ...fonts.notices.map(entry => entry.path),
  correctionFile, correctionEn, correctionZh, ...correction.notices.map(entry => entry.path),
  scanFile, scanEn, scanZh, ...scan.notices.map(entry => entry.local),
  uvFile, uvZh, uvEn, ...uv.notices.map(entry => uvDir + entry.path)];
for (const file of required) {
  await rejectChange(file, null, {message: 'ZIP missing ' + file});
}
await rejectChange(core, 'shortened upstream license', {message: 'Upstream notice bytes differ: ' + core});
await rejectChange('vendor/pdf-lib.min.js', 'removed attribution', {message: 'Missing font data conversion notice in vendor/pdf-lib.min.js'});
await rejectChange(en, await read(zh), {message: 'Wrong or missing notice guide language: ' + en});
await rejectChange(zh, Buffer.concat([await read(zh), Buffer.from('changed')]), {message: 'ZIP license mismatch: ' + zh});

const adobe = 'vendor/licenses/standard-fonts/MustRead.html';
const subset = {...fonts, notices: fonts.notices.filter(entry => entry.path !== adobe)};
await rejectChange(manifestFile, JSON.stringify(subset), {message: 'Missing required standard-fonts notice: MustRead.html'});
const inventoryFile = 'licenses/license-files.json';
const inventory = JSON.parse(await read(inventoryFile));
inventory.entries = inventory.entries.filter(entry => entry.path !== core);
await rejectChange(inventoryFile, JSON.stringify(inventory), {message: 'ZIP license inventory omits ' + core});
await assert.rejects(verifyArchivedNotices(read, offline.filter(file => file !== zh)), {message: 'Offline manifest omits ' + zh});
await rejectChange(correctionFile, '{}', /Review changes to the handwriting correction manifest/);
await rejectChange(correctionZh, await read(correctionEn), /Incomplete handwriting correction guide/);
await rejectChange(correction.notices[0].path, 'removed attribution', /Handwriting correction asset or notice differs/);
await rejectChange(correction.output.path, 'unverified language model', /Handwriting correction asset or notice differs/);
await assert.rejects(verifyArchivedNotices(read, offline.filter(file => file !== correction.output.path)),
  {message: 'Offline manifest omits ' + correction.output.path});
await rejectChange(scanFile, '{}', /Review changes to the DocAligner source manifest/);
await rejectChange(scanEn, await read(scanZh), /Incomplete scan license guide/);
await rejectChange(scanDir + 'DocAligner-LICENSE.txt', 'truncated', /Scan notice or corresponding source differs/);
await rejectChange(eigen, 'no source', /Scan notice or corresponding source differs/);
const incomplete = JSON.parse(await read(inventoryFile));
incomplete.entries = incomplete.entries.filter(entry => entry.path !== eigen);
await rejectChange(inventoryFile, JSON.stringify(incomplete), {message: 'ZIP license inventory omits ' + eigen});
await rejectChange(uvFile, '{}', /Review changes to the UVDoc source manifest/);
await rejectChange(uvZh, await read(uvEn), /Incomplete UVDoc guide/);
await rejectChange(uvDir + 'Model-Card.md', 'license: unknown', /UVDoc notice differs/);
await rejectChange(palmFile, '{}', /Review changes to the palm source manifest/);
await rejectChange(palmZh, await read(palmEn), /Incomplete palm license guide/);
await rejectChange(palm.notices[0].local, 'truncated', /Palm asset differs/);
const changedPalm = Buffer.from(await read(palm.wrapper.local));
changedPalm[100] ^= 1;
await rejectChange(palm.wrapper.local, changedPalm, /Palm asset differs/);
for (const file of [scanZh, eigen, scan.dest, uvEn, palm.wrapper.local, palmZh, mtManifest, ...mtNotices]) {
  await assert.rejects(verifyArchivedNotices(read, offline.filter(name => name !== file)),
    {message: 'Offline manifest omits ' + file});
  altered++;
}
console.log('PASS archived bilingual and upstream notices; rejected ' + removed +
  ' missing notices and '+altered+' altered language, source, attribution, data or inventory cases.');
