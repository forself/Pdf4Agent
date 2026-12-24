import {readFile, mkdir, writeFile, rename} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import JSZip from 'jszip/dist/jszip.min.js';
import {descriptor, makeArchive, sha256} from '../js/release-archive.js';
import {collectReleasePaths} from './build-integrity.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = relative => readFile(path.join(root, relative));
const metadata = JSON.parse(await read('package.json'));
for (const args of [['scripts/vendor-ai.mjs','--check'], ['scripts/vendor-knowledge.mjs','--verify'], ['tests/model-boundary.mjs'], ['scripts/build-styles.mjs'], ['scripts/audit-ui.mjs'], ['scripts/build-portable.mjs'], ['scripts/audit-publication.mjs','--check'], ['api/build-catalog.mjs','--check'], ['scripts/build-integrity.mjs'], ['scripts/build-offline.mjs']]) {
  const result = spawnSync(process.execPath, args, {cwd:root, stdio:'inherit'});
  if (result.status !== 0) throw Error('Release check failed: ' + args[0]);
}
const paths = await collectReleasePaths();
const files = [];
for (const name of paths.sort()) {
  const bytes = await read(name);
  files.push({path:name, bytes:bytes.length, sha256:await sha256(bytes)});
}
const manifestBytes = Buffer.from(JSON.stringify({format:1, product:'Pdf4Agent', version:metadata.version, files}, null, 2) + '\n');
await writeFile(path.join(root,descriptor),manifestBytes);
const zip = await makeArchive(JSZip,manifestBytes,read);
const checksum = await sha256(zip) + '  Pdf4Agent.zip\n';
for (const folder of ['dist','downloads']) {
  const dir = path.join(root,folder);
  await mkdir(dir,{recursive:true});
  const output = path.join(dir,'Pdf4Agent.zip');
  await writeFile(output + '.download',zip);
  await rename(output + '.download',output);
  await writeFile(output + '.sha256',checksum);
}
console.log('Packaged ' + files.length + ' files, ' + (zip.length / 1048576).toFixed(1) + ' MiB.\n' + checksum.trim());
