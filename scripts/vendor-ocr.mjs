import { readFile,writeFile,mkdir,unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync,gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const destination=path.join(root,'vendor/tesseract');
const licenseRoot=path.join(root,'vendor/licenses/ocr');
await mkdir(destination,{recursive:true});await mkdir(licenseRoot,{recursive:true});await mkdir(path.join(root,'licenses'),{recursive:true});
const manifest={schemaVersion:1,packages:[],assets:[],notices:[],observations:[]};
const sha=data=>createHash('sha256').update(data).digest('hex');
async function remote(url){const response=await fetch(url);if(!response.ok)throw Error(response.status+' '+url);return Buffer.from(await response.arrayBuffer());}
async function json(url){return JSON.parse((await remote(url)).toString());}
async function write(relative,data,url){const output=path.join(root,relative);await mkdir(path.dirname(output),{recursive:true});await writeFile(output,data);manifest.assets.push({path:relative.replaceAll('\\','/'),bytes:data.length,sha256:sha(data),source:url});}
async function copyPackage(name,source,target){const data=await readFile(path.join(root,'node_modules',name,source));await write(target,data,`npm:${name}/${source}`);}
for(const file of ['tesseract.esm.min.js','worker.min.js'])await copyPackage('tesseract.js','dist/'+file,'vendor/tesseract/'+file);
for(const file of ['tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'])await copyPackage('tesseract.js','dist/'+file,'vendor/licenses/ocr/'+file);
await copyPackage('tesseract.js','LICENSE.md','vendor/licenses/ocr/tesseract-js-APACHE-2.0.txt');
for(const stem of ['tesseract-core-lstm','tesseract-core-simd-lstm']){
  // The worker chooses *.wasm.js names. Supply the upstream external-WASM
  // loader bytes at that path instead of its larger single-file base64 build.
  await copyPackage('tesseract.js-core',stem+'.js','vendor/tesseract/'+stem+'.wasm.js');
  await copyPackage('tesseract.js-core',stem+'.wasm','vendor/tesseract/'+stem+'.wasm');
  for(const suffix of ['.wasm.js','.wasm'])try{await unlink(path.join(destination,'core',stem+suffix));}catch(error){if(error.code!=='ENOENT')throw error;}
}
await copyPackage('tesseract.js-core','LICENSE','vendor/licenses/ocr/tesseract-core-APACHE-2.0.txt');
const wrapper=JSON.parse(await readFile(path.join(root,'node_modules/tesseract.js/package.json'),'utf8'));
const core=JSON.parse(await readFile(path.join(root,'node_modules/tesseract.js-core/package.json'),'utf8'));
manifest.packages.push({name:wrapper.name,version:wrapper.version,license:wrapper.license,notices:['vendor/licenses/ocr/tesseract-js-APACHE-2.0.txt','vendor/licenses/ocr/tesseract.min.js.LICENSE.txt','vendor/licenses/ocr/worker.min.js.LICENSE.txt']},{name:core.name,version:core.version,license:core.license,notices:['vendor/licenses/ocr/tesseract-core-APACHE-2.0.txt']});

// Use the published wrapper's upstream lock for the packages bundled in its
// browser distributions; installed Node dependencies are not shipped.
const lockUrl=`https://raw.githubusercontent.com/naptha/tesseract.js/v${wrapper.version}/package-lock.json`;
const upstreamLock=await json(lockUrl);
function readTar(data){const entries=[];for(let offset=0;offset+512<=data.length;){const header=data.subarray(offset,offset+512);const name=header.subarray(0,100).toString().replace(/\0.*$/s,'');if(!name)break;const size=Number.parseInt(header.subarray(124,136).toString().replace(/\0.*$/s,'').trim()||'0',8);if(!Number.isFinite(size)||size<0||offset+512+size>data.length)throw Error('Invalid npm tar archive');entries.push({name,data:data.subarray(offset+512,offset+512+size)});offset+=512+Math.ceil(size/512)*512;}return entries;}
for(const name of ['buffer','base64-js','ieee754','regenerator-runtime','zlibjs','idb-keyval','bmp-js','is-url','wasm-feature-detect']){
  const version=upstreamLock.packages['node_modules/'+name]?.version;if(!version)throw Error('No upstream lock version for '+name);
  const metadata=await json(`https://registry.npmjs.org/${name}/${version}`);const entries=readTar(gunzipSync(await remote(metadata.dist.tarball)));
  const notices=entries.filter(entry=>/^package\/(?:[^/]*\/)?(?:license|licence|copying|notice)(?:[._-][^/]*)?$/i.test(entry.name));if(!notices.length)throw Error('No license notice in '+name);
  const files=[];for(const entry of notices){const relative='vendor/licenses/ocr/'+name+'-'+path.basename(entry.name);await write(relative,entry.data,metadata.dist.tarball+'#'+entry.name);files.push(relative);}
  manifest.packages.push({name,version,license:metadata.license,versionEvidence:lockUrl,notices:files,role:'upstream browser bundle dependency'});
}

// Every linked third-party submodule of the exact core release is documented.
const coreTag='v'+core.version;
const tree=await json(`https://api.github.com/repos/naptha/tesseract.js-core/git/trees/${coreTag}?recursive=1`);
const dependencies=[
 ['giflib','mirrorer/giflib',['COPYING']],['leptonica','DanBloomberg/leptonica',['leptonica-license.txt']],
 ['libjpeg','LuaDist/libjpeg',['README']],['libpng','glennrp/libpng',['LICENSE']],
 ['libtiff','libsdl-org/libtiff',['COPYRIGHT']],['libwebp','webmproject/libwebp',['COPYING','PATENTS']],
 ['openlibm','JuliaMath/openlibm',['LICENSE.md']],['tesseract','Balearica/tesseract',['LICENSE']],['zlib','madler/zlib',['README']],
];
for(const[name,repository,files]of dependencies){const pin=tree.tree.find(entry=>entry.path==='third_party/'+name);if(!pin||pin.type!=='commit')throw Error('Missing core submodule pin '+name);const notices=[];for(const file of files){let url=`https://raw.githubusercontent.com/${repository}/${pin.sha}/${file}`,data;try{data=await remote(url);}catch(error){if(name!=='libtiff')throw error;url=`https://gitlab.com/libtiff/libtiff/-/raw/${pin.sha}/${file}`;data=await remote(url);}const relative='vendor/licenses/ocr/core-'+name+'-'+path.basename(file)+'.txt';await write(relative,data,url);notices.push(relative);}manifest.notices.push({name,repository,sourceCommit:pin.sha,notices,role:'declared native submodule in exact core release; binary build provenance not independently attested'});}
// Include Emscripten and compiler runtime license texts used by the release's
// declared emsdk 3.1.38 toolchain, without treating build scripts as runtime code.
await write('vendor/licenses/ocr/emscripten-3.1.38-LICENSE.txt',await remote('https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.38/LICENSE'),'https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.38/LICENSE');
await write('vendor/licenses/ocr/musl-COPYRIGHT.txt',await remote('https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.38/system/lib/libc/musl/COPYRIGHT'),'https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.38/system/lib/libc/musl/COPYRIGHT');

let modelRef=await json('https://api.github.com/repos/tesseract-ocr/tessdata_fast/git/ref/tags/4.1.0');
if(modelRef.object.type==='tag')modelRef=await json(modelRef.object.url);
const modelCommit=modelRef.object.sha;
await write('vendor/licenses/ocr/tessdata-fast-APACHE-2.0.txt',await remote(`https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/${modelCommit}/LICENSE`),`https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/${modelCommit}/LICENSE`);
manifest.models=[];
for(const language of ['eng','chi_tra','jpn']){
  const url=`https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/${modelCommit}/${language}.traineddata`;
  const raw=await remote(url),compressed=gzipSync(raw,{level:9});
  await write('vendor/tesseract/lang/'+language+'.traineddata.gz',compressed,url);
  manifest.models.push({language,sourceCommit:modelCommit,source:url,license:'Apache-2.0',notices:['vendor/licenses/ocr/tessdata-fast-APACHE-2.0.txt'],path:'vendor/tesseract/lang/'+language+'.traineddata.gz',rawBytes:raw.length,rawSha256:sha(raw),gzipBytes:compressed.length,gzipSha256:sha(compressed)});
  try{await unlink(path.join(destination,'lang',language+'.traineddata'));}catch(error){if(error.code!=='ENOENT')throw error;}
}
manifest.observations.push('Only the selected language model is fetched at runtime. All paths are same-origin; cacheMethod none avoids writing user data to IndexedDB.','LSTM-only SIMD and non-SIMD cores are supplied. No legacy engine is enabled.','Unmodified upstream external-WASM .js loader bytes are copied under the .wasm.js filenames expected by the worker. This filename mapping avoids shipping the base64 single-file builds.','Upstream native submodule commit pins are release-source evidence, not an independent reproducible-build attestation for the published WASM.');
await writeFile(path.join(root,'licenses/ocr.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(`OCR assets ready: ${manifest.assets.length} files; ${manifest.packages.length} JS package records; ${manifest.notices.length} native submodule notices.`);
