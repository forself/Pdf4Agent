/** Build the file:// edition from the same application and vendored engines. */
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build as compile, transform} from 'esbuild';
import {features,featureFile} from '../js/engine-loader.js';

// A browser may keep a local script memory-mapped during verification.
// Do not truncate an identical file when rebuilding the portable edition.
async function build(settings){
  const result=await compile({...settings,write:false});
  for(const {path:target,contents} of result.outputFiles){
    const prior=await readFile(target).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(prior?.equals(contents))continue;
    await mkdir(path.dirname(target),{recursive:true});
    await writeFile(target,contents);
  }
  return result;
}

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'portable');
await mkdir(output, {recursive:true});
const relativeToRoot = file => path.relative(root, file).split(path.sep).join('/');
const license = await readFile(new URL('../node_modules/esbuild/LICENSE.md', import.meta.url), 'utf8');
// A classic script must also run before the full app is ready on file://.
await build({
  absWorkingDir:root, entryPoints:['js/startup.js'], outfile:path.join(root,'js/boot-meter.js'),
  bundle:true, platform:'browser', format:'iife', target:'es2022', charset:'utf8',
  treeShaking:true, minify:true, legalComments:'inline', define:{'import.meta.url':'document.baseURI'},
  banner:{js:'/*! Bricks4Agent Progress • esbuild\n' + license + '\n*/'}
});
// Both transports execute the same shell. Keep public imports in the source
// and prune unused re-exports only at the library's two explicit barrel levels.
// One module can be reached via both the public barrel and a component's
// ../ import. Esbuild keeps the first resolution per file, so classify the
// re-export target, never the order in which importers happened to load.
const reexports=new Set();
async function publicTargets(filename,depth){
  const source=await readFile(filename,'utf8');
  for(const [,relative] of source.matchAll(/^\s*export\s+[^;'"]*?\s+from\s+['"](\.\/[^'"]+)['"]/gm)){
    const target=path.resolve(path.dirname(filename),relative);
    reexports.add(target);
    if(depth && path.basename(target)==='index.js')await publicTargets(target,depth-1);
  }
}
await publicTargets(path.join(root,'lib/ui_components/index.js'),1);
const originalModules={
  name:'original-module-locations',
  setup(builder) {
    builder.onResolve({filter:/^\.\.?\//},args=>{
      const target=path.resolve(args.resolveDir,args.path);
      if(reexports.has(target))return {path:target,sideEffects:false};
    });
    builder.onLoad({filter:/\.js$/}, async ({path:source})=>{
      const contents=await readFile(source,'utf8');
      if(!contents.includes('import.meta.url'))return {contents};
      const url='new URL('+JSON.stringify(relativeToRoot(source))+', document.baseURI).href';
      return {contents:contents.replaceAll('import.meta.url',url)};
    });
  }
};
const sharedAdapter={
  name:'shared-app-context',
  setup(builder) {
    builder.onResolve({filter:/\/(bricks-ui|personal-dictionary|tier)\.js$/},args=>{
      const name=path.basename(args.path,'.js');
      return {path:name+'.cjs',namespace:'shared'};
    });
    builder.onLoad({filter:/\.cjs$/,namespace:'shared'},args=>{
      const module=path.basename(args.path,'.cjs');
      return {contents:'module.exports=document.currentScript.pdf4AgentContext['+JSON.stringify(module)+'];'};
    });
  }
};
const banner='/*! Pdf4Agent browser edition. See THIRD_PARTY_NOTICES.md.\nBundler helper code: esbuild\n'+license+'\n*/';
const settings={
  absWorkingDir:root,bundle:true,format:'iife',platform:'browser',target:'es2022',charset:'utf8',
  treeShaking:true,minify:true,keepNames:true,legalComments:'inline',metafile:true
};
const shell=await build({...settings,entryPoints:['js/app.js'],outfile:path.join(output,'app.js'),
  banner:{js:banner},plugins:[originalModules]});
const shellOutput=Object.values(shell.metafile.outputs)[0];
for(const source of Object.values(features))if(shellOutput.inputs[source])throw Error('Engine leaked into startup: '+source);
if(shellOutput.bytes>650*1024)throw Error('Toolbox startup bundle exceeds 650 KiB');
for(const [id,entry] of Object.entries(features)){
  // A private IIFE returns its exports via currentScript even on file://.
  // Keep serialized worker functions self-contained for opaque file origins.
  const feature=await build({...settings,keepNames:false,entryPoints:[entry],outfile:path.join(root,featureFile(id)),
    globalName:'feature',banner:{js:banner+'\n(()=>{'},footer:{js:'document.currentScript.pdf4AgentFeature=feature;})();'},
    plugins:[sharedAdapter,originalModules]});
  if((await readFile(path.join(root,featureFile(id)),'utf8')).includes('module.exports=document.currentScript'))throw Error('Unbound shared adapter in '+id);
  if(Object.keys(feature.metafile.inputs).some(s=>s.startsWith('lib/ui_components/')))
    throw Error('Duplicate Bricks adapter in '+id);
}
console.log('Startup '+shellOutput.bytes+' bytes, '+Object.keys(features).length+' lazy feature bundles.');

async function files(directory, accept = () => true) {
  const result = [];
  for (const entry of await readdir(path.join(root,directory), {withFileTypes:true})) {
    const name = directory + '/' + entry.name;
    if (entry.isDirectory()) result.push(...await files(name, accept));
    else if (entry.isFile() && accept(name)) result.push(name);
  }
  return result;
}
const groups = {
  pdfjs:await files('vendor/pdfjs', name => !name.split('/').pop().startsWith('LICENSE')),
  font:['fonts/NotoSansTC-Regular.otf'],
  qpdf:['vendor/qpdf/qpdf.js','vendor/qpdf/qpdf.wasm','js/security-worker.js'],
  ocr:await files('vendor/tesseract', name => !name.startsWith('vendor/tesseract/lang/'))
};
for (const model of await files('vendor/tesseract/lang', name => name.endsWith('.traineddata.gz'))) {
  groups[path.basename(model,'.traineddata.gz')] = [model];
}
for (const [group,names] of Object.entries(groups)) {
  const entries = {};
  for (const name of names.sort()) entries[name] = (await readFile(path.join(root,name))).toString('base64');
  if (group === 'pdfjs') {
    // Chromium rejects module workers in an opaque file origin. PDF.js also
    // supports a supplied Worker port. Retain the original license and create
    // the classic worker solely for that local adapter.
    const source = await readFile(path.join(root,'vendor/pdfjs/pdf.worker.mjs'),'utf8');
    const notice = source.match(/^\/\*\*[\s\S]*?@licend[\s\S]*?\*\//)?.[0];
    if (!notice) throw Error('PDF.js worker license header missing');
    const worker = await transform(source, {
      format:'iife', target:'es2022', minify:true, legalComments:'inline',
      define:{'import.meta.url':'self.location.href'},
      banner:notice + '\n/*! Pdf4Agent modification: classic worker build for direct local files. */'
    });
    entries['portable/pdf.worker.classic.js'] = Buffer.from(worker.code).toString('base64');
  }
  // A script tag works on file:// without fetch, XHR, an origin or a server.
  const source = '/*! Original third-party licenses: ../THIRD_PARTY_NOTICES.md */\n' +
    'Pdf4AgentAssets.register(' + JSON.stringify(group) + ',' + JSON.stringify(entries) + ');\n';
  await writeFile(path.join(output,group+'.js'), source);
}
console.log('Built portable/app.js and ' + Object.keys(groups).length + ' on-demand local resource groups.');
