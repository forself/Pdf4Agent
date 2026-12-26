import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {verifyDependencyNotices} from './dependency-notices.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=relative=>readFile(path.join(root,relative));
const required=['knowledge/LICENSE','knowledge/THIRD_PARTY_NOTICES.md','LICENSE','THIRD_PARTY_NOTICES.md','licenses/PROJECT-LICENSE-SCOPE.md','fonts/OFL.txt','fonts/SOURCE.json','vendor/licenses/MIT-permission-reference.txt','vendor/licenses/fontkit-bundled-original-notices.txt','vendor/licenses/qpdf-notice.md',
 ...await verifyDependencyNotices(read),
 'vendor/pdfjs/cmaps/LICENSE','vendor/pdfjs/iccs/LICENSE','vendor/pdfjs/standard_fonts/LICENSE_FOXIT','vendor/pdfjs/standard_fonts/LICENSE_LIBERATION',
 ...['JBIG2','OPENJPEG','QCMS','PDFJS_JBIG2','PDFJS_OPENJPEG','PDFJS_QCMS'].map(name=>'vendor/pdfjs/wasm/LICENSE_'+name)];
for(const file of ['runtime-packages.json','fontkit-dependencies.json','wasm-dependencies.json','ocr.json']){
 const data=JSON.parse(await read('licenses/'+file));
 for(const item of data.packages){if(!item.notices?.length)throw Error('No notice for '+item.name);required.push(...item.notices);}
 if(file==='ocr.json'){
  for(const item of data.notices||[]){if(!item.notices?.length)throw Error('No OCR native notice for '+item.name);required.push(...item.notices);}
  required.push('vendor/licenses/ocr/tessdata-fast-APACHE-2.0.txt');
  for(const asset of data.assets){const bytes=await read(asset.path);if(bytes.length!==asset.bytes||hash(bytes)!==asset.sha256)throw Error('OCR asset integrity mismatch: '+asset.path);}
 }
}
const font=JSON.parse(await read('fonts/SOURCE.json')),fontBytes=await read(font.path);
if(font.modified!==false||fontBytes.length!==font.bytes||hash(fontBytes)!==font.sha256)throw Error('Pinned static font integrity mismatch');
const office=JSON.parse(await read('licenses/office-full.json'));
if(office.distributionPolicy.nativeBundled!==false||office.distributionPolicy.nativeRedistributionApproved!==false)throw Error('Unreviewed native Office redistribution policy');
for(const item of [...office.software,...office.providerRuntime]){if(!item.noticefiles?.length)throw Error('Missing Office notice for '+item.component);required.push(...item.noticefiles);}
for(const item of office.software)for(const asset of item.assets||[]){const data=await read('vendor/office-full/'+asset.path);if(data.length!==asset.bytes||hash(data)!==asset.sha256)throw Error('Office bridge changed: '+asset.path);}
const officeRuntime=JSON.parse(await read('vendor/office-full/RUNTIME.json'));
if(officeRuntime.distribution!=='provider-direct-only'||officeRuntime.nativeRedistributionApproved!==false)throw Error('Office runtime distribution mismatch');
for(const asset of officeRuntime.assets)if(!asset.bundled&&!/^https:\/\/cdn\.zetaoffice\.net\/zetaoffice_latest\/soffice\.(?:js|wasm|data|data\.js\.metadata)$/.test(asset.sourceURL))throw Error('Unexpected Office runtime provider URL');
const fontkitCheck=spawnSync(process.execPath,['scripts/patch-fontkit.mjs','--verify'],{cwd:root,encoding:'utf8'});if(fontkitCheck.status!==0)throw Error(fontkitCheck.stderr||fontkitCheck.stdout);process.stdout.write(fontkitCheck.stdout);
const program=spawnSync(process.execPath,['scripts/check-bricks-licenses.mjs'],{cwd:root,encoding:'utf8'});if(program.status!==0)throw Error(program.stderr||program.stdout);process.stdout.write(program.stdout);
const handwriting=spawnSync(process.execPath,['scripts/handwriting-pack.mjs','--verify-notices'],{cwd:root,encoding:'utf8'});
if(handwriting.status!==0)throw Error(handwriting.stderr||handwriting.stdout);
process.stdout.write(handwriting.stdout);
const glm=spawnSync(process.execPath,['scripts/glm-pack.mjs','--verify-notices'],{cwd:root,encoding:'utf8'});
if(glm.status!==0)throw Error(glm.stderr||glm.stdout);
process.stdout.write(glm.stdout);
const uvdoc=spawnSync(process.execPath,['scripts/uvdoc-pack.mjs','--verify-notices'],{cwd:root,encoding:'utf8'});
if(uvdoc.status!==0)throw Error(uvdoc.stderr||uvdoc.stdout);
process.stdout.write(uvdoc.stdout);
const translations=spawnSync(process.execPath,['scripts/translation-pack.mjs','--verify-notices'],{cwd:root,encoding:'utf8'});
if(translations.status!==0)throw Error(translations.stderr||translations.stdout);
process.stdout.write(translations.stdout);
for(const file of required){if((await read(file)).length<40)throw Error('Empty/missing license '+file);}
const notice=await read('THIRD_PARTY_NOTICES.md');if(!notice.toString().includes('This software is based in part on the work of the Independent JPEG Group.'))throw Error('Missing required IJG product acknowledgement');
for(const language of ['zh-TW','en']){
 for(const dir of ['translation','translation-font']){
   const file='licenses/'+dir+'/README.'+language+'.md';
   if(!notice.toString().includes(']('+file+')'))throw Error('Missing translation notice link: '+file);
 }
 const glmDocument='licenses/glm-pack/README.'+language+'.md';
 if(!notice.toString().includes(']('+glmDocument+')'))throw Error('Missing GLM pack notices link: '+glmDocument);
 const document='licenses/handwriting-pack/README.'+language+'.md';
 if(!notice.toString().includes(']('+document+')'))throw Error('Missing link to handwriting pack notices: '+document);
}
const paths=new Set(required);
async function walk(relative){for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})){const child=relative+'/'+entry.name;if(entry.isDirectory())await walk(child);else if(child!=='licenses/license-files.json')paths.add(child);}}
await walk('knowledge/models/licenses');await walk('knowledge/models/vision');await walk('knowledge/models/model-notices');await walk('knowledge/licenses');await walk('vendor/licenses');await walk('licenses');
const entries=[];for(const file of Array.from(paths).sort()){const content=await read(file);entries.push({path:file,bytes:content.length,sha256:hash(content)});}
const target='licenses/license-files.json';
if(process.argv.includes('--refresh'))await writeFile(path.join(root,target),JSON.stringify({schemaVersion:1,entries},null,2)+'\n');
else{const expected=JSON.parse(await read(target));if(JSON.stringify(expected.entries)!==JSON.stringify(entries))throw Error('License notice inventory changed or is incomplete; review before --refresh');}
console.log('PASS '+entries.length+' license/notice/metadata files; full text present, SHA-256 matches, IJG acknowledgement present.');
