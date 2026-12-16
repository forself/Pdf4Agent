/** Rebuild the offline data from two pinned dictionaries. Only --fetch uses the network. */
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {gzipSync} from 'node:zlib';
import {readCorrectionManifest} from './dependency-notices.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.join(root, name));
const {inputs, output} = await readCorrectionManifest(read);
const cache = path.join(root, 'output/handwriting-correction-sources');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const online = process.argv.includes('--fetch');

async function readDictionary(entry) {
  const cached = path.join(cache, entry.name);
  let bytes;
  if (online) {
    const response = await fetch(entry.source, {signal:AbortSignal.timeout(60000), credentials:'omit'});
    if (!response.ok) throw Error('Unable to fetch ' + entry.name + ' (HTTP ' + response.status + ')');
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    bytes = await readFile(cached);
  }
  if (hash(bytes) !== entry.sha256) throw Error('Source digest mismatch: ' + entry.name);
  if (online) await writeFile(cached, bytes);
  return bytes.toString('utf8').split(/\r?\n/);
}

if (online) await mkdir(cache, {recursive:true});
const [dictionary, mappings] = await Promise.all(inputs.map(readDictionary));
const variants = new Map();
for (const row of mappings) {
  if (!row || row.startsWith('#')) continue;
  const [source, preferred] = row.split(/\s+/u);
  if (source !== preferred) variants.set(source, preferred);
}

const words = new Map();
for (const row of dictionary) {
  const [word, frequency] = row.split(/\s+/u);
  const count = Number(frequency);
  if (!/^\p{Script=Han}+$/u.test(word) || word.length < 2 || !(count > 0)) continue;
  const converted = [...word].map(c => variants.get(c) ?? c).join('');
  // Traditional and simplified versions of the same entry can share a count.
  words.set(converted, Math.max(words.get(converted) || 0, count));
}
const pairs = new Map();
for (const [word, frequency] of words) {
  const chars = [...word];
  for (let i = 1; i < chars.length; i++) {
    const key = chars[i - 1] + chars[i];
    pairs.set(key, (pairs.get(key) || 0) + frequency);
  }
}
const hashes = Object.fromEntries(inputs.map(entry => [entry.name, entry.sha256]));
const model = {hashes, words:words.size, variants:[...variants], pairs:[...pairs].filter(([,count]) => count >= 3)};
const bytes = Buffer.from(JSON.stringify(model));
if (hash(bytes) !== output.jsonSHA256 || bytes.length !== output.jsonBytes ||
    model.words !== output.words || model.pairs.length !== output.pairs || model.variants.length !== output.variants) {
  throw Error('Derived character data differ from the verified release');
}
const compressed = gzipSync(bytes);
if (hash(compressed) !== output.gzipSHA256) {
  throw Error('Gzip stream differs from the release. Rebuild with Node.js v24.16.0 (zlib 1.3.1-e00f703).');
}
const script = '/*! Pdf4Agent modified data: jieba (c) 2013 Sun Junyi, MIT; OpenCC STCharacters, Apache-2.0.\n' +
  ' * Converted to weighted character pairs and preferred spellings.\n' +
  ' * See ../licenses/handwriting-correction/README.zh-TW.md and README.en.md for notices and sources. */\n' +
  "globalThis.Pdf4AgentCorrectionData = '" + compressed.toString('base64') + "';\n";
if (hash(script) !== output.sha256) throw Error('Correction script differs from the verified release');
const target = path.join(root, output.path);
const current = await readFile(target).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (!current || hash(current) !== output.sha256) {
  const temporary = target + '.' + randomUUID() + '.download';
  try {
    await writeFile(temporary, script);
    // Windows file indexers can briefly hold the completed temporary file.
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temporary, target);
        break;
      } catch (error) {
        if (attempt >= 12 || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error;
        await delay(100);
      }
    }
  } finally {
    await rm(temporary, {force:true});
  }
}
console.log('PASS ' + model.pairs.length + ' character pairs, ' + model.variants.length +
  ' mappings, ' + compressed.length + ' compressed bytes, SHA-256 ' + output.gzipSHA256);
