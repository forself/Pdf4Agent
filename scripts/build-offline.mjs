import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import {excludedOfficeRuntime} from './office-distribution.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),files=['index.html','sw.js','LICENSE','THIRD_PARTY_NOTICES.md'];
async function walk(relative){for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})){const child=relative+'/'+entry.name;if(excludedOfficeRuntime(child))continue;if(entry.isDirectory())await walk(child);else if(/\.(?:js|mjs|css|wasm|ttf|otf|png|jpg|gif|webp|bcmap|pfb|bin|icc|gz|txt|md|json)$/i.test(child)||child.startsWith('api/')||child==='vendor/office-full/frame.html'||child.startsWith('vendor/licenses/'))files.push(child);}}
for(const directory of ['js','css','fonts','vendor','licenses','api'])await walk(directory);
// Keep the complete library snapshot in the ZIP, but install only the
// toolbox's actual module graph and styles in the web offline cache.
const {metafile}=await build({
  absWorkingDir:root,entryPoints:['js/app.js'],bundle:true,format:'esm',platform:'browser',
  write:false,metafile:true
});
for (const name of Object.keys(metafile.inputs)) if (name.startsWith('lib/')) files.push(name);
const styles = (await readdir(path.join(root,'lib/ui_components'),{recursive:true}))
  .filter(name=>name.endsWith('.css')).map(name=>'lib/ui_components/'+name.split(path.sep).join('/'));
files.push(...styles);
files.sort();const hash=createHash('sha256');let bytes=0;
const integrity={};
for(const file of files){
  const content=await readFile(path.join(root,file));
  hash.update(file);hash.update(content);bytes+=content.length;
  integrity[file]='sha256-'+createHash('sha256').update(content).digest('base64');
}
const manifest={version:hash.digest('hex').slice(0,20),bytes,files,integrity};
await writeFile(path.join(root,'offline-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Offline manifest: '+files.length+' resources, '+(bytes/1048576).toFixed(1)+' MiB, '+manifest.version);
