// Import only Model4Agent's committed document runtime and pack recipes.
// The shipped snapshots keep their original relative URLs for offline workers.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const source='https://github.com/forself/Model4Agent';
const upstream=path.resolve(process.env.MODEL4AGENT || '../Model4Agent');
const snapshot='scripts/model4agent.json';
const notice='licenses/model4agent-engine-notices.md';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=name=>fs.readFileSync(name);
const git=(...args)=>execFileSync('git',args,{cwd:upstream,maxBuffer:24*1024*1024});
const json=p=>JSON.parse(read(p));
const list=registry=>{
  const names=[...Object.values(registry.engines).flat(), ...registry.recipes].sort();
  assert.deepEqual(Object.keys(registry.engines).sort(),['docaligner','glm-ocr','palm','pp-ocr','print-ocr','translation','uvdoc']);
  assert.equal(new Set(names).size,names.length);
  for(const name of names)assert.match(name,/^(?:js\/[\w-]+\.js|scripts\/[\w-]+\.(?:mjs|py))$/);
  for(const name of ['js/document-resources.js','js/ocr-runtime.js','js/ocr-accelerator.js','js/translation-engine.js','js/scan-detector.js','js/scan-unwarp.js','js/scan-palm.js'])assert.ok(names.includes(name),name);
  return names;
};
function verifyAssets(assets){
  assert.ok(assets['js/handwriting-correction-data.js']);
  for(const [p,digest] of Object.entries(assets)){
    assert.match(p,/^(?:js\/handwriting-correction-data\.js|vendor\/(?:scan|tesseract)\/(?:lang\/)?[\w.-]+)$/);
    assert.equal(hash(read(p)),digest,p);
  }
}
function committed(commit){
  assert.match(commit,/^[a-f0-9]{40}$/);
  const show=p=>git('show',commit+':'+p);
  const version=JSON.parse(show('package.json')).version;
  const registry=JSON.parse(show('engines/registry.json'));
  const names=list(registry);
  const files=names.map(name=>[name,show('engines/'+name)]);
  const entries=Object.fromEntries(files.map(([name,bytes])=>[name,hash(bytes)]));
  const notices=show('engines/NOTICES.md');
  return {files,notices,pin:{source,version,commit,...registry,entries,noticeSHA256:hash(notices)}};
}
if(!process.argv.includes('--check')){
  const {files,notices,pin}=committed(process.env.MODEL4AGENT_REF||git('rev-parse','HEAD').toString().trim());
  verifyAssets(pin.hostAssets);
  assert.equal(pin.version,'1.7.2');
  const previous=fs.existsSync(snapshot)?json(snapshot).entries:{};
  for(const [name,bytes] of files)if(fs.existsSync(name)){
    const current=hash(read(name));
    assert.ok(current===previous[name]||current===hash(bytes),'Local changes in '+name);
  }
  for(const [name,bytes] of files)fs.writeFileSync(name,bytes);
  fs.writeFileSync(notice,notices);
  fs.writeFileSync(snapshot,JSON.stringify(pin,null,2)+'\n');
}
const pin=json(snapshot);
assert.equal(pin.source,source);
assert.equal(pin.noticeSHA256,hash(read(notice)),notice);
assert.match(pin.commit,/^[a-f0-9]{40}$/);
assert.equal(pin.version,'1.7.2');
assert.deepEqual(list(pin),Object.keys(pin.entries));
for(const [p,digest] of Object.entries(pin.entries))assert.equal(hash(read(p)),digest,p);
verifyAssets(pin.hostAssets);
if(process.argv.includes('--source'))assert.deepEqual(pin,committed(pin.commit).pin);
console.log('Verified Model4Agent',pin.version,pin.commit,Object.keys(pin.entries).length,'runtime/recipe files and',Object.keys(pin.hostAssets).length,'local assets');
