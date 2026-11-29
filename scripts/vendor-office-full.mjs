/** Vendor the MIT bridge. Native files are provider-direct and never shipped. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const directory=path.join(root,'vendor/office-full');
const privateDirectory=path.join(root,'output/office-full-private');
const manifestPath=path.join(directory,'RUNTIME.json');
const base='https://cdn.zetaoffice.net/zetaoffice_latest/';
const npmURL='https://registry.npmjs.org/zetajs/-/zetajs-1.2.0.tgz';
const npmIntegrity='sha512-lAY5Q7qvvGYlmsMyuAByL/re9uIbDmJhHLXvF2FNhOdnv8V1/jUTS5EwIB6dAohFtzrd9HhP//5eoAvNGc9hPA==';
const runtimeFiles=['soffice.js','soffice.wasm','soffice.data','soffice.data.js.metadata'];
const sha256=data=>crypto.createHash('sha256').update(data).digest('hex');
const refresh=process.argv.includes('--refresh');
const downloadRuntime=process.argv.includes('--download-runtime');
let prior;
try{prior=JSON.parse(await fs.readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}

async function verify(){
  if(!prior)throw Error('The committed, reviewed RUNTIME.json is required.');
  for(const entry of prior.assets){
    if(runtimeFiles.includes(entry.path)){
      if(entry.bundled!==false||entry.sourceURL!==base+entry.path||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid provider-direct Office manifest: '+entry.path);
      try{await fs.access(path.join(directory,entry.path));throw Error('Native Office files must not be placed in the distributable vendor directory: '+entry.path);}catch(error){if(error.code!=='ENOENT')throw error;}
      if(!process.argv.includes('--verify-runtime'))continue;
    }
    const data=await fs.readFile(path.join(runtimeFiles.includes(entry.path)?privateDirectory:directory,entry.path));
    if(data.length!==entry.bytes||sha256(data)!==entry.sha256)throw Error('Office runtime integrity mismatch: '+entry.path);
  }
  const inventory=JSON.parse(await fs.readFile(path.join(root,'licenses/office-full.json'),'utf8'));
  if(inventory.distributionPolicy.nativeBundled!==false||inventory.distributionPolicy.nativeRedistributionApproved!==false)throw Error('Native Office redistribution is not approved.');
  for(const notice of inventory.noticefiles){const data=await fs.readFile(path.join(root,notice.path));if(data.length!==notice.bytes||sha256(data)!==notice.sha256)throw Error('Office notice integrity mismatch: '+notice.path);}
  const core=inventory.providerRuntime.find(entry=>entry.component==='LibreOffice / ZetaOffice WASM core');
  if(!prior.versionrc.includes('buildid='+core.sourceCommit))throw Error('The Office source/license inventory must be audited for this new build.');
  console.log('Verified MIT bridge and '+runtimeFiles.length+' pinned provider-direct asset records; native files are excluded from distribution.');
}
async function restoreNotices(){
  const inventory=JSON.parse(await fs.readFile(path.join(root,'licenses/office-full.json'),'utf8'));
  for(const entry of inventory.noticefiles){
    const file=path.join(root,entry.path);let data;
    try{data=await fs.readFile(file);if(data.length===entry.bytes&&sha256(data)===entry.sha256)continue;}catch(error){if(error.code!=='ENOENT')throw error;}
    if(entry.path.endsWith('/ZetaJS-LICENSE.txt'))data=await fs.readFile(path.join(directory,'ZETAJS-LICENSE.txt'));
    else{const response=await fetch(entry.sourceURL);if(!response.ok)throw Error('Cannot restore Office notice: '+entry.sourceURL);data=new Uint8Array(await response.arrayBuffer());}
    if(data.length!==entry.bytes||sha256(data)!==entry.sha256)throw Error('Upstream Office notice differs from the recorded source: '+entry.path);
    await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,data);
  }
}
async function download(name,url){
  const response=await fetch(url);if(!response.ok)throw Error(url+': HTTP '+response.status);
  await fs.mkdir(privateDirectory,{recursive:true});
  const destination=path.join(privateDirectory,name),temporary=destination+'.download';
  const handle=await fs.open(temporary,'w'),hash=crypto.createHash('sha256');let total=0;
  try{for await(const chunk of response.body){await handle.write(chunk);hash.update(chunk);total+=chunk.length;}}finally{await handle.close();}
  const entry={path:name,bytes:total,sha256:hash.digest('hex'),sourceURL:url,lastModified:response.headers.get('last-modified'),etag:response.headers.get('etag')};
  const expected=prior?.assets.find(asset=>asset.path===name);
  if(!refresh&&expected&&(entry.bytes!==expected.bytes||entry.sha256!==expected.sha256)){await fs.unlink(temporary);throw Error('Upstream Office runtime changed: '+name+'. Use the recorded binary, or explicitly review a --refresh.');}
  await fs.rename(temporary,destination);console.log('Stored '+name+' ('+total+' bytes)');return entry;
}
async function zeta(){
  const response=await fetch(npmURL);if(!response.ok)throw Error('ZetaJS download failed: '+response.status);
  const compressed=new Uint8Array(await response.arrayBuffer());
  if('sha512-'+crypto.createHash('sha512').update(compressed).digest('base64')!==npmIntegrity)throw Error('ZetaJS npm integrity mismatch.');
  const archive=zlib.gunzipSync(compressed),entries=[];
  const wanted={'package/source/zeta.js':'zeta.js','package/source/zetaHelper.js':'zetaHelper.js','package/LICENSE':'ZETAJS-LICENSE.txt'};
  for(let offset=0;offset<archive.length;){
    const header=archive.subarray(offset,offset+512);if(!header.some(value=>value))break;
    const name=header.subarray(0,100).toString().replace(/\0.*$/s,''),length=parseInt(header.subarray(124,136).toString().replace(/\0.*$/s,''),8)||0;
    if(wanted[name]){const data=archive.subarray(offset+512,offset+512+length);await fs.writeFile(path.join(directory,wanted[name]),data);entries.push({path:wanted[name],bytes:data.length,sha256:sha256(data),sourceURL:npmURL,archivePath:name,archiveIntegrity:npmIntegrity});}
    offset+=512+Math.ceil(length/512)*512;
  }
  if(entries.length!==Object.keys(wanted).length)throw Error('ZetaJS archive is incomplete.');return entries;
}

if(process.argv.includes('--verify')||process.argv.includes('--verify-runtime')){await verify();}
else{
  await fs.mkdir(directory,{recursive:true});
  if(!prior&&!downloadRuntime)throw Error('The committed RUNTIME.json is missing. Explicit --download-runtime --refresh is required to review new provider assets.');
  const assets=downloadRuntime?await Promise.all(runtimeFiles.map(name=>download(name,base+name))):prior.assets.filter(asset=>runtimeFiles.includes(asset.path));
  assets.push(...await zeta());
  let versionrc=prior?.versionrc||'';
  if(downloadRuntime){
    const metadata=JSON.parse(await fs.readFile(path.join(privateDirectory,'soffice.data.js.metadata'),'utf8'));
    const data=await fs.readFile(path.join(privateDirectory,'soffice.data'));
    if(data.length!==metadata.remote_package_size)throw Error('Office filesystem image does not match its metadata.');
    const versionEntry=metadata.files.find(entry=>entry.filename==='/instdir/program/versionrc');
    versionrc=versionEntry?data.subarray(versionEntry.start,versionEntry.end).toString('utf8'):'';
  }
  for(const asset of assets){asset.bundled=!runtimeFiles.includes(asset.path);asset.delivery=asset.bundled?'bundled-MIT-source':'provider-direct-browser-cache';}
  const manifest={schemaVersion:1,recordedAt:prior?.recordedAt||new Date().toISOString(),engine:'ZetaOffice / LibreOffice WebAssembly',distribution:'provider-direct-only',nativeRedistributionApproved:false,distributionBaseURL:base,distributionNote:'Native files are NOT included in this project or ZIP. Explicit Full mode downloads the unchanged official provider files directly into the user browser, verifies each SHA-256, and caches them locally. The mutable upstream alias is pinned by these reviewed hashes; changes fail closed.',versionrc,zetaJS:{version:'1.2.0',sourceCommit:'57360bcb0e7726ffa0e66567c8041261b959f8dd',tarball:npmURL,integrity:npmIntegrity},assets};
  await fs.writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
  prior=manifest;await restoreNotices();await verify();
}
