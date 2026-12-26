import {createHash} from 'node:crypto';
import path from 'node:path';
import {verifyPalmResources} from './vendor-palm.mjs';
import {pdfLibNotice} from './pdf-lib-attribution.mjs';

const standardFontsManifest = 'licenses/standard-fonts.json';
const correctionManifest = 'licenses/handwriting-correction/sources.json';
const scanManifest = 'licenses/scan/SOURCES.json';
const uvDir = 'licenses/uvdoc/';
const coreJSNotice = {
  path: 'vendor/licenses/core-js-3.47.0-MIT.txt',
  source: 'https://raw.githubusercontent.com/zloirock/core-js/v3.47.0/LICENSE',
  mode: 'bytes',
  sha256: '1f9573d2dd24dbeed40bd90f76e08f7b2ce178259d33c3636d20d71f03eea067'
};
const guides = ['licenses/DEPENDENCY-NOTICES.zh-TW.md', 'licenses/DEPENDENCY-NOTICES.en.md'];
const fontNoticeDirectory = 'vendor/licenses/standard-fonts/';
const requiredFontNotices = [
  'standard-fonts-README.md', 'afm-MIT.html.txt', 'MustRead.html',
  'symbol.txt', 'zapfdingbats.txt', 'win1252.txt', 'PDFKit-LICENSE.txt', 'Unicode-LICENSE.txt'
];

// The Model4Agent snapshot pins the exact code and notices reviewed for the
// release. The old 0.5B ZIP still carries the original Knowledge4Agent terms.
const modelSnapshot='knowledge/models/SNAPSHOT.json';
async function verifyModelNotices(read) {
  const sha=data=>createHash('sha256').update(data).digest('hex');
  const source=await read(modelSnapshot);
  if (sha(source)!=='3abf7e9c5ab1703b19747545a6373e2ede2e3b54fca23882525f7fa8ac991c51') throw Error('Review the Model4Agent snapshot');
  const pin=JSON.parse(source);
  if (pin.version!=='1.7.1'||pin.source!=='https://github.com/forself/Model4Agent'||!/^([a-f0-9]{40})$/.test(pin.commit))
    throw Error('Invalid Model4Agent origin');
  const required=[modelSnapshot];
  const indexText=(await read('THIRD_PARTY_NOTICES.md')).toString('utf8');
  for(const [path,digest] of Object.entries({
    'licenses/Bricks4Agent-MIT.txt':'aeb99d0202f977fd7d00f3cb409ca008b5108bad60ff1133b319b212a3fd422f',
    'knowledge/licenses/Apache-2.0.txt':'58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd',
    'licenses/model4agent-engine-notices.md':'a631b1d4ac4a5a71b84e5107b5aa3637eb410b7a2329d01c09d7d37cabb46737'
  })){
    if(sha(await read(path))!==digest || !indexText.includes(']('+path+')'))throw Error('Invalid local inference notice '+path);
    required.push(path);
  }
  for (const [name,digest] of Object.entries(pin.entries)){
    const file='knowledge/models/'+name;
    if (sha(await read(file))!==digest) throw Error('Model4Agent asset differs: '+file);
    if (name.startsWith('model-notices/')||name==='LICENSE'||name==='THIRD_PARTY_NOTICES.md') required.push(file);
  }
  const index=(await read('THIRD_PARTY_NOTICES.md')).toString('utf8');
  for (const name of ['LICENSE','THIRD_PARTY_NOTICES.md','model-notices/README.md','model-notices/Qwen-original.md','CONNECT.md']){
    if (!pin.entries[name]||!index.includes('](knowledge/models/'+name+')')) throw Error('Missing Model4Agent notice link: '+name);
  }
  const manual=(await read('knowledge/models/model-notices/README.md')).toString('utf8');
  if (!manual.includes('## 繁體中文')||!manual.includes('## English')) throw Error('Missing bilingual Model4Agent guide');
  const legacy='knowledge/models/model-notices/';
  const licenses=await read(legacy+'sources.json');
  if (sha(licenses)!=='3fe2de1477d6c170a4cab974c96a209db6b31f0fb5d51f3acb3d374afc3da557'||
      sha(await read(legacy+'Qwen-original.md'))!=='3c36a3919be0b92529b664229dd8a90e2c41f4fbd06ef9eb2c7906d7f342149b'||
      !(await read('knowledge/models/catalog.js')).includes('5bf437ef5061644bc4a78df455db0990001e0982009a7fead87b928f2187a172'))
    throw Error('Review changes to the original Knowledge4Agent Qwen pack');
  if (!pin.entries['model-notices/sources.json']) throw Error('Missing original Qwen sources');
  for(const [file,info] of Object.entries(JSON.parse(licenses))){
    if(info.sha256!==sha(await read(legacy+file)))throw Error('Model notice mismatch '+file);
    if (!pin.entries['model-notices/'+file]) throw Error('Untracked original model notice '+file);
  }
  return required;
}

export async function readCorrectionManifest(read) {
  const bytes = await read(correctionManifest);
  // Independently pin the source revisions, expected files and derived asset.
  if (createHash('sha256').update(bytes).digest('hex') !== '4ac6fdcda84dbf192b51448c4257763258637ec5e2da6393c47a69f99e8b2f4e') {
    throw Error('Review changes to the handwriting correction manifest');
  }
  return JSON.parse(bytes);
}

async function verifyCorrectionNotices(read) {
  const {notices, output} = await readCorrectionManifest(read);
  for (const entry of [...notices, output]) {
    if (createHash('sha256').update(await read(entry.path)).digest('hex') !== entry.sha256) {
      throw Error('Handwriting correction asset or notice differs: ' + entry.path);
    }
  }
  const files = [correctionManifest, ...notices.map(entry => entry.path)];
  const index = (await read('THIRD_PARTY_NOTICES.md')).toString('utf8');
  for (const language of ['zh-TW', 'en']) {
    const guide = 'licenses/handwriting-correction/README.' + language + '.md';
    const text = (await read(guide)).toString('utf8');
    const title = text.match(/^# (.+)$/m)?.[1];
    if (!title || /\p{Script=Han}/u.test(title) !== (language === 'zh-TW') ||
        !index.includes('](' + guide + ')') || !text.includes('Sun Junyi') || !text.includes('Apache-2.0') ||
        !files.every(file => text.includes('](' + path.posix.basename(file) + ')'))) {
      throw Error('Incomplete handwriting correction guide: ' + guide);
    }
  }
  return [...files, 'licenses/handwriting-correction/README.zh-TW.md', 'licenses/handwriting-correction/README.en.md'];
}

// This is the inventory of the scanning weights, ORT build and corresponding
// sources. Pin it independently of license-files.json so even a regenerated
// inventory cannot silently drop a required notice or source file.
export async function readScanManifest(read) {
  const bytes = await read(scanManifest);
  if (createHash('sha256').update(bytes).digest('hex') !== 'a86cf5824c1a33e302ff8573fe08d2176e429ebed0ad9d4aa996fc6768d50f6e') {
    throw Error('Review changes to the DocAligner source manifest');
  }
  return JSON.parse(bytes);
}

async function verifyScanNotices(read) {
  const {notices} = await readScanManifest(read);
  const required = [scanManifest];
  for (const entry of notices) {
    const bytes = await read(entry.local);
    if (bytes.length !== entry.bytes || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw Error('Scan notice or corresponding source differs: ' + entry.local);
    }
    required.push(entry.local);
  }
  const index = (await read('THIRD_PARTY_NOTICES.md')).toString('utf8');
  for (const lang of ['zh-TW', 'en']) {
    const guide = 'licenses/scan/README.' + lang + '.md';
    const text = (await read(guide)).toString('utf8');
    const title = text.match(/^# (.+)$/m)?.[1];
    if (!title || /\p{Script=Han}/u.test(title) !== (lang === 'zh-TW') ||
        !index.includes('](' + guide + ')') ||
        !['DocAligner', 'Apache-2.0', 'ONNX Runtime', 'MPL-2.0', 'Eigen-source.zip',
          '](DocAligner-LICENSE.txt)'].every(term => text.includes(term))) {
      throw Error('Incomplete scan license guide: ' + guide);
    }
    required.push(guide);
  }
  return required;
}

// Check the unwrapped detector against the pinned upstream bytes in both
// the checkout and the ZIP. The guides and originals must also work offline.
async function verifyPalmNotices(read) {
  const {required}=await verifyPalmResources(read);
  const index=String(await read('THIRD_PARTY_NOTICES.md'));
  const guides=[];
  for(const language of ['zh-TW','en']) {
    const name='licenses/palm/README.'+language+'.md';
    const guide=String(await read(name)), title=guide.match(/^# (.+)$/m)?.[1];
    if(!title || /\p{Script=Han}/u.test(title)!==(language==='zh-TW') ||
        !index.includes(']('+name+')') || !['OpenCV Zoo','MediaPipe','Apache-2.0','Base64','ONNX Runtime Web',
        'palm_detection_mediapipe_2023feb.onnx',language==='en'?'redistribution':'再散布'].every(term=>guide.includes(term)) ||
        !required.every(file=>guide.includes(']('+path.posix.basename(file)+')'))) {
      throw Error('Incomplete palm license guide: '+name);
    }
    guides.push(name);
  }
  return [...required,...guides];
}

// The model ZIP is optional. Ship its notices in both archives, and verify
// them even in a clean checkout that has never downloaded the weights.
export async function verifyUvdocNotices(read) {
  const file = uvDir + 'SOURCES.json';
  const bytes = await read(file);
  if (createHash('sha256').update(bytes).digest('hex') !== 'dc5907ea3f84312a78d14e959f0258f4723045218b6581e13dd7bede95d88f82') {
    throw Error('Review changes to the UVDoc source manifest');
  }
  const {notices, model} = JSON.parse(bytes);
  const required = [file];
  for (const entry of notices) {
    const name = uvDir + entry.path;
    const data = await read(name);
    if (data.length !== entry.bytes || createHash('sha256').update(data).digest('hex') !== entry.sha256) {
      throw Error('UVDoc notice differs: ' + name);
    }
    required.push(name);
  }
  const index = String(await read('THIRD_PARTY_NOTICES.md'));
  for (const lang of ['zh-TW', 'en']) {
    const guide = uvDir + 'README.' + lang + '.md';
    const text = String(await read(guide));
    const title = text.match(/^# (.+)$/m)?.[1];
    if (!title || /\p{Script=Han}/u.test(title) !== (lang === 'zh-TW') ||
        !index.includes('](' + guide + ')') || !text.includes('Apache-2.0') || !text.includes('Tanguy MAGNE') ||
        !text.includes(lang === 'en' ? 'in-memory' : '記憶體') ||
        !required.every(name => text.includes('](' + path.posix.basename(name) + ')'))) {
      throw Error('Incomplete UVDoc guide: ' + guide);
    }
  }
  return {model, required:[...required, uvDir + 'README.zh-TW.md', uvDir + 'README.en.md']};
}

// The manifest supplies primary URLs and exact release bytes. Keep the minimum
// notice set independent so removing both a source and its entry cannot pass.
export async function readDependencySources(read) {
  const manifest = JSON.parse(await read(standardFontsManifest));
  if (manifest.package !== '@pdf-lib/standard-fonts' || manifest.version !== '1.0.0' ||
      manifest.commit !== '41a6440267de5456042c7bcbac5ec65065e2ef69') {
    throw Error('Review standard-fonts notices for the pinned upstream release');
  }
  const paths = new Set();
  for (const entry of manifest.notices) {
    if (path.posix.dirname(entry.path) + '/' !== fontNoticeDirectory || paths.has(entry.path) ||
        !/^[a-f0-9]{64}$/.test(entry.sha256) || !['bytes', 'contained-text'].includes(entry.mode) ||
        !/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\//.test(entry.source)) {
      throw Error('Invalid or unpinned standard-fonts notice: ' + entry.path);
    }
    paths.add(entry.path);
  }
  for (const name of requiredFontNotices) {
    if (!paths.has(fontNoticeDirectory + name)) throw Error('Missing required standard-fonts notice: ' + name);
  }
  return [...manifest.notices, coreJSNotice];
}

// Both the source tree and the archive verifier use this reader. The latter
// supplies decompressed ZIP bytes, never the file of the same name on disk.
async function verifyTranslationNotices(read) {
  const manifest='licenses/translation/SOURCES.json';
  const data=await read(manifest);
  if (createHash('sha256').update(data).digest('hex')!=='6471321304edbb154b4ffb485158ed1e3e77c52be008acbe73236a6ee3445b59')
    throw Error('Review translation source manifest');
  const required=[manifest];
  for(const {path,bytes,sha256} of JSON.parse(data).notices){
    const content=await read(path);
    if(content.length!==bytes||createHash('sha256').update(content).digest('hex')!==sha256)
      throw Error('Translation notice differs: '+path);
    required.push(path);
  }
  return required;
}

export async function verifyDependencyNotices(read) {
  const sources = await readDependencySources(read);
  for (const source of sources) {
    const actual = createHash('sha256').update(await read(source.path)).digest('hex');
    if (actual !== source.sha256) throw Error('Upstream notice bytes differ: ' + source.path);
  }
  const pdfLib = await read('vendor/pdf-lib.min.js');
  const noticeHeader = Buffer.from(pdfLibNotice);
  if (!pdfLib.subarray(0, noticeHeader.length).equals(noticeHeader)) {
    throw Error('Missing font data conversion notice in vendor/pdf-lib.min.js');
  }
  for (const asset of ['vendor/pdfjs/pdf.mjs', 'vendor/pdfjs/pdf.worker.mjs']) {
    const source = (await read(asset)).toString('utf8');
    if (!source.includes('https://github.com/zloirock/core-js/blob/v3.47.0/LICENSE')) {
      throw Error('Review embedded core-js version and notice: ' + asset);
    }
  }
  for (const guide of guides) {
    const contents = (await read(guide)).toString('utf8');
    const title = contents.match(/^#\s+(.+)$/m)?.[1];
    if (!title || /\p{Script=Han}/u.test(title) !== guide.endsWith('.zh-TW.md')) {
      throw Error('Wrong or missing notice guide language: ' + guide);
    }
    for (const credit of ['Christopher Brown', 'Adobe', 'Unicode', 'core-js']) {
      if (!contents.includes(credit)) throw Error(guide + ' omits ' + credit);
    }
    for (const source of sources) {
      const relative = path.posix.relative(path.posix.dirname(guide), source.path);
      if (!contents.includes('](' + relative + ')')) throw Error(guide + ' lacks an offline link to ' + source.path);
    }
  }
  return [standardFontsManifest, ...guides, ...await verifyModelNotices(read), ...sources.map(entry => entry.path),
    ...await verifyCorrectionNotices(read), ...await verifyScanNotices(read), ...(await verifyUvdocNotices(read)).required,
    ...await verifyPalmNotices(read), ...await verifyTranslationNotices(read)];
}

export async function verifyArchivedNotices(read, offlineFiles) {
  const required = await verifyDependencyNotices(read);
  const {output} = await readCorrectionManifest(read);
  if (!offlineFiles.includes(output.path)) throw Error('Offline manifest omits ' + output.path);
  const {dest} = await readScanManifest(read);
  if (!offlineFiles.includes(dest)) throw Error('Offline manifest omits ' + dest);
  if (!offlineFiles.includes('vendor/scan/palm.js')) throw Error('Offline manifest omits vendor/scan/palm.js');
  const {entries} = JSON.parse(await read('licenses/license-files.json'));
  const inventoried = new Set(entries.map(entry => entry.path));
  for (const file of required) {
    if (!inventoried.has(file)) throw Error('ZIP license inventory omits ' + file);
    if (!offlineFiles.includes(file)) throw Error('Offline manifest omits ' + file);
  }
  for (const entry of entries) {
    const bytes = await read(entry.path);
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== entry.bytes || digest !== entry.sha256) throw Error('ZIP license mismatch: ' + entry.path);
  }
  return entries.length;
}
