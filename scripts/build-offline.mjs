import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {excludedOfficeRuntime} from './office-distribution.mjs';
import {resolveProfile,excludedPath} from '../api/tiers.js';
import {deploymentProfile} from '../api/deployment-profile.js';
const tier=resolveProfile(deploymentProfile);
const root=fileURLToPath(new URL('../',import.meta.url)),files=['index.html','sw.js','LICENSE','THIRD_PARTY_NOTICES.md'];
async function walk(relative){for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})){const child=relative+'/'+entry.name;if(excludedOfficeRuntime(child)||excludedPath(child,tier))continue;if(entry.isDirectory())await walk(child);else if(/\.(?:js|mjs|css|wasm|ttf|otf|png|jpg|gif|webp|bcmap|pfb|bin|icc|gz|txt|md|json)$/i.test(child)||child.startsWith('api/')||child==='vendor/office-full/frame.html'||child.startsWith('vendor/licenses/')||child.startsWith('licenses/scan/')||child.startsWith('licenses/translation/'))files.push(child);}}
for(const directory of ['js','css','fonts','vendor','lib','licenses','api'])await walk(directory);
if(!excludedPath('modules',tier))await readdir(path.join(root,'modules')).then(()=>walk('modules'),()=>{});
files.sort();const hash=createHash('sha256');let bytes=0;
for(const file of files){const content=await readFile(path.join(root,file));hash.update(file);hash.update(content);bytes+=content.length;}
const manifest={version:hash.digest('hex').slice(0,20),bytes,files};
await writeFile(path.join(root,'offline-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Offline manifest: '+files.length+' resources, '+(bytes/1048576).toFixed(1)+' MiB, '+manifest.version);
