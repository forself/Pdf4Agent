// Exercise the same notice gate used for release ZIPs, using in-memory copies.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';
import {verifyArchivedNotices} from '../scripts/dependency-notices.mjs';

const archive = await JSZip.loadAsync(await readFile(new URL('../dist/Pdf4Agent.zip', import.meta.url)));
async function read(file) {
  const entry = archive.file(file);
  if (!entry) throw Error('ZIP missing ' + file);
  return entry.async('nodebuffer');
}
const offline = JSON.parse(await read('offline-manifest.json')).files;
const check = () => verifyArchivedNotices(read, offline);
await check();

async function rejectChange(file, replacement, expected) {
  const saved = await read(file);
  if (replacement === null) archive.remove(file);
  else archive.file(file, replacement);
  try {
    await assert.rejects(check, expected);
  } finally {
    archive.file(file, saved);
  }
}

const manifestFile = 'licenses/standard-fonts.json';
const fonts = JSON.parse(await read(manifestFile));
const core = 'vendor/licenses/core-js-3.47.0-MIT.txt';
const zh = 'licenses/DEPENDENCY-NOTICES.zh-TW.md';
const en = 'licenses/DEPENDENCY-NOTICES.en.md';
const required = [zh, en, core, ...fonts.notices.map(entry => entry.path)];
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
console.log('PASS archived bilingual and upstream notices; rejected ' + required.length +
  ' missing notices and 7 altered language, source, attribution or inventory cases.');
