// Pdf4Agent uses a root index and component API, not generated PageDefinitions.
// Check the application and both entry paths. Check the vendored code separately
// with vendor-bricks.mjs. Actual mount identity is verified by tests/bricks-runtime.
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../', import.meta.url));
const read=file=>readFile(path.join(root,file),'utf8');
const catalog=JSON.parse(await read('lib/ui_components/metadata/component-catalog.json'));
const available=new Set(catalog.components.map(c=>c.registry_name));
const snapshot=JSON.parse(await read('lib/SNAPSHOT.json'));
const lock=JSON.parse(await read('b4a.lock.json'));
assert.equal(lock.repositoryCommit,snapshot.bricks4agent.repositoryCommit);
assert.equal(lock.contentDigest,snapshot.content.combinedDigest);
assert.deepEqual(lock.localPatches,[]);
assert.deepEqual(snapshot.localPatches,[]);
const main=await read('js/bricks-ui.js');
assert.match(main,/mountComponent\('FeatureCard',root,\{[\s\S]*?leading,trailing,styleMode:'stylesheet'/);
assert.doesNotMatch(await read('js/desk.js'),/card\.(prepend|append|replaceChildren)\(/);
const registry=new Set(main.match(/const constructors=\{([^}]+)\}/)[1].split(',').map(x=>x.trim()));
const imports=main.match(/import\s*\{([^}]+)\}\s*from\s*['"]\.\.\/lib\/ui_components\/index\.js['"]/)[1].split(',').map(x=>x.trim());
for(const name of registry)assert.ok(available.has(name)&&imports.includes(name),'Unregistered or non-public constructor '+name);
for(const name of ['BasicButton','FileInput','ColorPicker','Slider','Progress','Disclosure','NativeDialog','TextArea','FeatureCard'])
  assert.ok(registry.has(name),'Missing component '+name);
const index=await read('index.html');
for(const file of ['theme.css','common/BasicButton/BasicButton.theme.css','common/FeatureCard/FeatureCard.theme.css']){
  assert.ok(index.includes('href="lib/ui_components/'+file+'"'),'Missing official theme '+file);
}
assert.ok(index.includes('src="js/boot-meter.js"')&&main.includes("styleMode:'stylesheet'"));
assert.match(await read('js/startup.js'), /import \{Progress\} from '\.\.\/lib\/ui_components\/common\/Progress\/index\.js'/);
assert.match(await read('README.md'),new RegExp(lock.repositoryCommit));
const cssFiles=(await readdir(path.join(root,'css'),{recursive:true})).filter(f=>f.endsWith('.css')).map(f=>'css/'+f.replaceAll('\\','/'));
const jsFiles=(await readdir(path.join(root,'js'),{recursive:true})).filter(f=>f.endsWith('.js')&&!['boot-meter.js','privacy-hashes.js'].includes(f)).map(f=>'js/'+f.replaceAll('\\','/'));
const sheets=await Promise.all([...cssFiles,'lib/ui_components/theme.css','lib/ui_components/palette.css'].map(read));
const tokens=new Set([...sheets.join('\n').matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]));
// The desk artwork reads palette tokens into Canvas, outside CSS var().
const desk=await read('js/desk.js');
for (const [,name] of desk.matchAll(/'((?:[a-z]+-)+[0-9]{2,3})'/g))
  assert.ok(tokens.has('--cl-'+name),'Canvas palette token is missing: '+name);
const problems=[];
const tags='button|input|select|textarea|dialog|details|summary|progress|option';
const rawControl=new RegExp('<\\s*(?:'+tags+')\\b|\\b(?:createElement(?:NS)?|node|el|textElement)\\s*\\(\\s*(?:[^,;\\n()]+,\\s*)?[\\x60\\x27"](?:'+tags+')[\\x60\\x27"]','i');
const literal=/(?:#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|lab|lch|color)\s*\(\s*(?!var\())/i;
function inspect(file,text) {
  const css=file.endsWith('.css');
  const issue=(i,what)=>problems.push(file+':'+(i+1)+' '+what);
  const lines=text.split(/\r?\n/);
  for (const [i,line] of lines.entries()){
    if(css){
      const declarations=line.replace(/[^{}]*\{/g,'');
      if(literal.test(declarations)||/(?:color|background|fill|stroke|border(?:-color)?)\s*:\s*(?:white|black|red|blue|green|gray|grey|yellow|orange|purple)\b/i.test(declarations)) issue(i,'literal UI paint');
      if(/(?:font(?:-family|-size)?|border(?:-[\w-]+)?-radius)\s*:\s*(?!(?:(?:bold|[1-9]00)\s+)?(?:clamp\()?var\(|inherit\b|0\b|initial\b|unset\b)[^\s]/i.test(declarations)) issue(i,'literal type or radius');
      if(/\.(?:[\w-]+__[\w-]+|cl-[\w-]+|basic-btn|feature-card|checkbox|dropdown|text-input|number-input)\b/.test(line)) issue(i,'private component selector');
      if(/!important/i.test(line)&&!/(?:\[hidden\]|\[data-sensitive\]|\[data-privacy-gate=|scroll-behavior:auto!important)/.test(line))issue(i,'forced component override');
      for(const [,token] of line.matchAll(/var\(\s*(--[\w-]+)/g))if(!tokens.has(token))issue(i,'undefined token '+token);
      continue;
    }
    if(rawControl.test(line))issue(i,'handmade control');
    if(/<style\b|\sstyle\s*=\s*["']|\.style\.cssText\s*=|\.setAttribute\(\s*['"]style['"]/.test(line))issue(i,'inline UI style');
    if(/\.style\.(?:font\w*|background\w*|color|border\w*|boxShadow)\s*=/.test(line)&&file!=='js/office-export-preview.js')issue(i,'component style in JS');
    if(/(?:desk|tool-icons|scan-editor|bricks-ui|workroom|privacy-ui|app)\.js$/.test(file)&&literal.test(line))issue(i,'literal application paint');
    if(file!=='js/bricks-ui.js'&&file!=='js/pdf-html.js'&&/\.(?:innerHTML|outerHTML)\s*=|\.insertAdjacentHTML\(/.test(line))issue(i,'unmanaged markup');
    if(file!=='js/bricks-ui.js'&&/\.dataset\.bricksMounted\s*=|\.setAttribute\(\s*['"]data-bricks-mounted/.test(line))issue(i,'forged marker');
    for(const [,name] of line.matchAll(/<b4a-slot\s+component="(\w+)"/g))if(!registry.has(name))issue(i,'unknown slot '+name);
    for(const [,name] of line.matchAll(/mountComponent\(\s*['"](\w+)['"]/g))if(!registry.has(name))issue(i,'unknown mount '+name);
    if(line.includes('lib/ui_components/')&&/\b(?:from|import)\b/.test(line)&&
       !/^(?:js\/bricks-ui\.js|js\/startup\.js|js\/i18n\/catalogs\.js)$/.test(file))issue(i,'bypassed adapter');
  }
}
for(const sample of ['<button>','<input type="file">',"node(detail,'input')","document.createElement('details')",
  "el('dialog',host)",'<div style="color:red">','<b4a-slot component="Unknown">','div{color:#abc}','.cl-textarea__box{font-size:13px}','x{color:var(--cl-unknown)}']){
  inspect(sample.includes('{')?'probe.css':'probe.js', sample);
  assert.ok(problems.length,'Negative probe escaped audit '+sample);
  problems.length=0;
}
for (const file of ['index.html',...jsFiles,...cssFiles])inspect(file,await read(file));
if(problems.length)throw Error('UI audit failed\n'+problems.join('\n'));
console.log('PASS UI source audit · '+jsFiles.length+' scripts · '+cssFiles.length+' stylesheets · '+registry.size+' public constructors · 10 negative probes');
