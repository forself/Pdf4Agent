import {readFile,readdir,mkdir,writeFile,copyFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const packages=['pdf-lib','@pdf-lib/fontkit','@pdf-lib/standard-fonts','@pdf-lib/upng','jszip','pako','tslib','lie','immediate','readable-stream','core-util-is','inherits','isarray','process-nextick-args','safe-buffer','string_decoder','util-deprecate','setimmediate','pdfjs-dist','@neslinesli93/qpdf-wasm'];
await mkdir(path.join(root,'licenses'),{recursive:true});
await mkdir(path.join(root,'vendor/licenses/dependencies'),{recursive:true});
const inventory=[];
for(const name of packages){
 const directory=path.join(root,'node_modules',name),metadata=JSON.parse(await readFile(path.join(directory,'package.json'),'utf8'));
 const notices=[];
 for(const file of await readdir(directory)){
  if(!/^(licen[cs]e|copying|notice)(?:[.\-_]|$)/i.test(file))continue;
  const relative='vendor/licenses/dependencies/'+name.replaceAll('/','__').replace('@','')+'__'+file;
  await copyFile(path.join(directory,file),path.join(root,relative));notices.push(relative);
 }
 if(!notices.length){
  if(name==='@pdf-lib/fontkit')notices.push('vendor/licenses/fontkit.txt');
  else{const readme=(await readdir(directory)).find(file=>/^readme/i.test(file));if(readme){const text=await readFile(path.join(directory,readme),'utf8');if(/licen[cs]e/i.test(text)){const target='vendor/licenses/dependencies/'+name.replaceAll('/','__').replace('@','')+'__README-license.txt';await writeFile(path.join(root,target),text);notices.push(target);}}}
 }
 inventory.push({name,version:metadata.version,license:metadata.license,source:metadata.repository?.url||metadata.homepage||null,
   notices,scope:['pdf-lib','@pdf-lib/fontkit','jszip','pdfjs-dist','@neslinesli93/qpdf-wasm'].includes(name)?'distributed runtime':'companion notices for dependencies bundled into runtime UMD files',
   versionEvidence:'installed package-lock resolution; transitive browser bundle build versions are not asserted where upstream does not publish them'});
}
await writeFile(path.join(root,'licenses/runtime-packages.json'),JSON.stringify({schemaVersion:1,jszipLicenseChoice:'MIT',packages:inventory},null,2)+'\n');
const fontkitSource=await readFile(path.join(root,'node_modules/@pdf-lib/fontkit/dist/fontkit.umd.js'),'utf8');
const blocks=fontkitSource.match(/\/\*[\s\S]*?\*\/|(?:^[\t ]*\/\/[^\n]*\n)+/gm)||[];
const legal=blocks.filter(text=>/copyright|permission is hereby|licensed under|MIT license/i.test(text));
await writeFile(path.join(root,'vendor/licenses/fontkit-bundled-original-notices.txt'),'License and copyright comments retained from @pdf-lib/fontkit 1.1.1 UMD source, without changing the bundled program.\n\n'+legal.join('\n\n'));
console.log('Collected runtime and bundled companion license files for '+inventory.length+' packages.');
