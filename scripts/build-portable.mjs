/** Build the file:// edition from the same application and vendored engines. */
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build, transform} from 'esbuild';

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
await build({
  absWorkingDir:root, entryPoints:['js/app.js'], outfile:path.join(output, 'app.js'),
  bundle:true, format:'iife', platform:'browser', target:'es2022', charset:'utf8',
  treeShaking:true, minifySyntax:true, legalComments:'inline',
  banner:{js:'/*! Pdf4Agent file edition. Component and engine notices: ../THIRD_PARTY_NOTICES.md\n' +
    'Bundler helper code: esbuild\n' + license + '\n*/'},
  plugins:[{
    name:'original-module-locations',
    setup(builder) {
      // Bricks4Agent resolves its per-component styles from each original
      // module's directory. A classic bundle has no native import.meta.url.
      builder.onLoad({filter:/\.js$/}, async ({path:source}) => {
        const contents = await readFile(source,'utf8');
        if (!contents.includes('import.meta.url')) return {contents};
        const url = 'new URL(' + JSON.stringify(relativeToRoot(source)) + ', document.baseURI).href';
        return {contents:contents.replaceAll('import.meta.url', url)};
      });
    }
  }]
});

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
