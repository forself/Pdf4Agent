import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {excludedOfficeRuntime} from './office-distribution.mjs';
import {resolveProfile,excludedPath} from '../api/tiers.js';
import {offlinePages,archivePath} from './offline-pages.mjs';
import {engineFiles} from '../js/engine-loader.js';
import {deploymentProfile} from '../api/deployment-profile.js';
const tier=resolveProfile(deploymentProfile);
const root=fileURLToPath(new URL('../',import.meta.url)),files=['index.html','sw.js','portable/app.js','portable/pdfjs.js','LICENSE','THIRD_PARTY_NOTICES.md'];
async function walk(relative){for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})){const child=relative+'/'+entry.name;if(excludedOfficeRuntime(child)||excludedPath(child,tier))continue;if(entry.isDirectory())await walk(child);else if(/\.(?:js|mjs|css|wasm|ttf|otf|png|jpg|gif|webp|bcmap|pfb|bin|icc|gz|txt|md|json)$/i.test(child)||child.startsWith('api/')||child.startsWith('knowledge/')||child==='vendor/office-full/frame.html'||child.startsWith('vendor/licenses/')||child.startsWith('licenses/scan/')||child.startsWith('licenses/translation/'))files.push(child);}}
for(const directory of ['js','css','fonts','vendor','lib','licenses','knowledge','api'])await walk(directory);
if(!excludedPath('modules',tier))await readdir(path.join(root,'modules')).then(()=>walk('modules'),()=>{});
// Include only resources required for an interactive catalogue in the
// install transaction. Follow the same stylesheet graph as the browser.
const shell = new Set(['index.html','portable/app.js']);
const entry = await readFile(path.join(root,'index.html'),'utf8');
for (const [,src] of entry.matchAll(/<script\b[^>]*?\ssrc=["']([^"']+)["']/gi)) shell.add(src);
for (const [tag] of entry.matchAll(/<link\b[^>]*?>/gi)) {
  if (/\brel=["']stylesheet["']/i.test(tag)) shell.add(tag.match(/\bhref=["']([^"']+)["']/i)[1]);
}
for (const file of shell) {
  if (!files.includes(file) || engineFiles.includes(file)) throw Error('Invalid shell member: '+file);
  if (!file.endsWith('.css')) continue;
  const css=await readFile(path.join(root,file),'utf8');
  for (const [,src] of css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi))
    shell.add(path.posix.join(path.posix.dirname(file),src));
}
files.sort();
const {archive,worker,pins}=await offlinePages(files,name=>readFile(path.join(root,name)));
if ((await readFile(path.join(root,archivePath),'utf8'))!==archive ||
    (await readFile(path.join(root,'sw.js'),'utf8'))!==worker)throw Error('Build the HTML pins before the offline manifest');

const hash=createHash('sha256'), hashes={};
let bytes=0;
for (const file of files) {
  const content=await readFile(path.join(root,file));
  hash.update(file);hash.update(content);bytes+=content.length;
  // Pin the launch files and runtime assets to prevent mixing a stale tab
  // with a newer engine. Assets without a digest never migrate across caches.
  if (shell.has(file) || file.startsWith('knowledge/') || file==='portable/pdfjs.js' || Object.hasOwn(pins,file) || file===archivePath || file.startsWith('vendor/office-full/') || /^(?:js|fonts|api|css|vendor|lib\/ui_components\/vendor)\/.*\.(?:m?js|css|wasm|otf|ttf|gz|bin)$/i.test(file))
    hashes[file]=createHash('sha256').update(content).digest('hex');
}
const manifest={version:hash.digest('hex').slice(0,20),bytes,shell:[...shell].sort(),hashes,files};
await writeFile(path.join(root,'offline-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Offline manifest: '+shell.size+' startup / '+files.length+' resources, '+(bytes/1048576).toFixed(1)+' MiB, '+manifest.version);
