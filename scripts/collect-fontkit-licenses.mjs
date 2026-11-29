import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const lockSource='https://raw.githubusercontent.com/Hopding/fontkit/master/yarn.lock';
const response=await fetch(lockSource);if(!response.ok)throw Error('fontkit upstream lock unavailable');const lock=await response.text();
const wanted=['@pdf-lib/brotli','@pdf-lib/restructure','@pdf-lib/unicode-properties','base64-js','base64-arraybuffer','buffer','unicode-trie','tiny-inflate','dfa','stream-browserify','util','events','ieee754','process','inherits','isarray','safe-buffer','readable-stream','unicode-properties','restructure','brotli','png-js','png-ts'];
const versions=new Map();
for(const block of lock.split(/\n(?=[^\s#][^\n]*:\n)/)){
 const header=block.split('\n')[0];const version=block.match(/\n  version "([^"]+)"/);if(!version)continue;
 for(const name of wanted)if(header.startsWith(name+'@')||header.startsWith('"'+name+'@')){versions.set(name+'@'+version[1],{name,version:version[1]});}
}
function files(bytes){const result=[];for(let offset=0;offset+512<=bytes.length;){const header=bytes.subarray(offset,offset+512);if(header.every(v=>v===0))break;const name=header.subarray(0,100).toString().replace(/\0.*$/s,'');const size=parseInt(header.subarray(124,136).toString().replace(/\0.*$/s,''),8)||0;const type=String.fromCharCode(header[156]);if(type==='0'||type==='\0')result.push({name,data:bytes.subarray(offset+512,offset+512+size)});offset+=512+Math.ceil(size/512)*512;}return result;}
await mkdir(path.join(root,'vendor/licenses/fontkit-dependencies'),{recursive:true});const inventory=[];
for(const entry of versions.values()){
 const endpoint='https://registry.npmjs.org/'+encodeURIComponent(entry.name)+'/'+entry.version;const metadataResponse=await fetch(endpoint);if(!metadataResponse.ok)throw Error(endpoint);const metadata=await metadataResponse.json();const tarResponse=await fetch(metadata.dist.tarball);if(!tarResponse.ok)throw Error(metadata.dist.tarball);const tar=gunzipSync(new Uint8Array(await tarResponse.arrayBuffer()));const entries=files(tar);let selected=entries.filter(file=>/(?:^|\/)(?:licen[cs]e|copying|notice)(?:[.\-_]|$)/i.test(file.name));
 if(!selected.length)selected=entries.filter(file=>/(?:^|\/)readme(?:\.|$)/i.test(file.name)&&/license/i.test(file.data.toString()));
 const notices=[];for(const file of selected){const target='vendor/licenses/fontkit-dependencies/'+entry.name.replaceAll('/','__').replace('@','')+'-'+entry.version+'__'+file.name.replaceAll('/','__')+'.txt';await writeFile(path.join(root,target),file.data);notices.push(target);}
 inventory.push({...entry,license:metadata.license||metadata.licenses?.map(item=>item.type).join(' OR '),author:metadata.author,source:metadata.repository?.url||metadata.homepage,notices,versionEvidence:'upstream fork yarn.lock; conservative companion notices for bundled UMD dependencies, not a claim that every listed version is active'});
}
await writeFile(path.join(root,'licenses/fontkit-dependencies.json'),JSON.stringify({schemaVersion:1,lockSource,packages:inventory},null,2)+'\n');console.log('Collected '+inventory.length+' fontkit dependency notice sets.');
