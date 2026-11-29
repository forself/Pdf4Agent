import { readFile, writeFile } from 'node:fs/promises';
import { getCatalog } from './catalog.js';
const output = new URL('./catalog.json', import.meta.url), value = JSON.stringify(getCatalog(), null, 2) + '\n';
if (process.argv.includes('--check')) { if (await readFile(output, 'utf8') !== value) throw Error('api/catalog.json is stale; run node api/build-catalog.mjs'); }
else await writeFile(output, value);
console.log('PASS Pdf4Agent catalog: ' + getCatalog().tools.length + ' tools; shared UI option schemas.');
