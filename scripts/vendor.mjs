import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { patchFontkit } from './patch-fontkit.mjs';
import { pdfLibNotice } from './pdf-lib-attribution.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const targets = [
  ['@pdf-lib/fontkit/dist/fontkit.umd.min.js', 'fontkit.umd.min.js'],
  ['jszip/dist/jszip.min.js', 'jszip.min.js'],
  ['pdfjs-dist/legacy/build/pdf.min.mjs', 'pdfjs/pdf.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.mjs'],
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
  ['pdfjs-dist/wasm', 'pdfjs/wasm'],
  ['pdfjs-dist/iccs', 'pdfjs/iccs'],
  ['pdf-lib/LICENSE.md', 'licenses/pdf-lib.txt'],
  ['jszip/LICENSE.markdown', 'licenses/jszip.txt'],
  ['pdfjs-dist/LICENSE', 'licenses/pdfjs.txt'],
  ['@neslinesli93/qpdf-wasm/dist/qpdf.js', 'qpdf/qpdf.js'],
  ['@neslinesli93/qpdf-wasm/dist/qpdf.wasm', 'qpdf/qpdf.wasm'],
  ['@neslinesli93/qpdf-wasm/LICENSE', 'licenses/qpdf-wasm.txt'],
];
for (const [src, dest] of targets) {
  const output = path.join(root, 'vendor', dest);
  await mkdir(path.dirname(output), { recursive: true });
  await cp(path.join(root, 'node_modules', src), output, { recursive: true });
}
const pdfLib = await readFile(path.join(root, 'node_modules/pdf-lib/dist/pdf-lib.min.js'));
await writeFile(path.join(root, 'vendor/pdf-lib.min.js'), Buffer.concat([Buffer.from(pdfLibNotice), pdfLib]));
await patchFontkit();
await mkdir(path.join(root, 'fonts'), { recursive: true });
const fontkitLicense = await fetch('https://raw.githubusercontent.com/foliojs/fontkit/master/LICENSE');
if (!fontkitLicense.ok) throw Error('fontkit license download failed');
await writeFile(path.join(root, 'vendor/licenses/fontkit.txt'), await fontkitLicense.text());
for (const [remote, local] of [
  ['https://raw.githubusercontent.com/qpdf/qpdf/v12.2.0/LICENSE.txt', 'qpdf.txt'],
  ['https://raw.githubusercontent.com/qpdf/qpdf/v12.2.0/NOTICE.md', 'qpdf-notice.md'],
]) {
  const response=await fetch(remote);
  if(!response.ok)throw Error('QPDF license download failed');
  await writeFile(path.join(root,'vendor/licenses',local),await response.text());
}
for (const [remote, local] of [
  ['https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/SubsetOTF/TC/NotoSansTC-Regular.otf', 'NotoSansTC-Regular.otf'],
  ['https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/LICENSE', 'OFL.txt'],
]) {
  const response = await fetch(remote);
  if (!response.ok) throw Error(`Font download failed: ${response.status}`);
  await writeFile(path.join(root, 'fonts', local), new Uint8Array(await response.arrayBuffer()));
}
console.log('Local browser dependencies and font ready. Runtime needs no network.');
