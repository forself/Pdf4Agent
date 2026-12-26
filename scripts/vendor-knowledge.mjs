// Export the reviewed, committed browser files only. A release checkout never needs its sibling.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir, readdir} from 'node:fs/promises';
import {dirname, resolve, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../knowledge/',import.meta.url));
const upstream=fileURLToPath(new URL('../../Knowledge4Agent/',import.meta.url));
const source='https://github.com/forself/Knowledge4Agent';
const manifest='SNAPSHOT.json';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=(dir,name)=>readFile(resolve(dir,name));
async function all(dir,base=dir) {
  const files=[];
  for (const item of await readdir(dir,{withFileTypes:true})) {
    const file=resolve(dir,item.name);
    if (item.isDirectory()) files.push(...await all(file,base));
    else if (item.isFile()) files.push(relative(base,file).split(sep).join('/'));
    else throw Error('Not a regular file: '+file);
  }
  return files.sort();
}
const verify=process.argv.includes('--verify');
if (!verify) {
  const git=(...args)=>execFileSync('git',args,{cwd:upstream,encoding:'utf8'}).trim();
  const commit=git('rev-parse','HEAD');
  const {version}=JSON.parse(await read(upstream,'package.json'));
  const files=['app.css','app.js','index.html','knowledge.js','model.js','LICENSE','THIRD_PARTY_NOTICES.md',
    ...(await all(resolve(upstream,'vendor'),upstream)).filter(f=>f!=='vendor/pdfjs.js'),
    ...await all(resolve(upstream,'licenses'),upstream),
    ...await all(resolve(upstream,'models'),upstream)].sort();
  assert.equal(git('status','--porcelain','--',...files,'package.json'),'','Commit upstream first');
  const pdf=await read(upstream,'vendor/pdfjs.js');
  assert.equal(sha(pdf),sha(await read(root,'../portable/pdfjs.js')),'Mismatched PDF.js');
  const entries={};
  for(const name of files){
    let bytes=await read(upstream,name);
    const original=sha(bytes);
    if(name==='index.html') {
      const compact=bytes.toString().replace('<html lang="zh-Hant"','<html data-pdf4agent lang="zh-Hant"');
      assert.match(compact,/<html data-pdf4agent/);
      bytes=Buffer.from(compact);
    }
    const file=resolve(root,name);
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,bytes);
    entries[name]={sha256:sha(bytes),original};
  }
  await writeFile(resolve(root,manifest),JSON.stringify({source,version,commit,sharedPDF:sha(pdf),entries},null,2)+'\n');
}
const pin=JSON.parse(await read(root,manifest));
assert.equal(pin.source,source);
assert.equal(pin.version,'1.5.1');
assert.match(pin.commit,/^[a-f0-9]{40}$/);
assert.equal(sha(await read(root,'../portable/pdfjs.js')),pin.sharedPDF);
for(const f of ['models/SNAPSHOT.json','models/catalog.js','models/manager.js','models/semantic-accelerator.js','models/qwen-accelerator.js','models/panel.js','models/panel.css',
 'models/bridge.html','models/bridge.js','models/providers.js','models/connection.js','models/connection.css','models/relay.mjs','models/CONNECT.md',
 'models/LICENSE','models/THIRD_PARTY_NOTICES.md','models/model-notices/README.md','models/retrieval.js','model.js','models/model-notices/Qwen-original.md','models/model-notices/sources.json','knowledge.js','index.html','app.js','app.css','vendor/bricks.js','LICENSE','THIRD_PARTY_NOTICES.md'])
  assert.ok(pin.entries[f],f);
assert.deepEqual(await all(root),[...Object.keys(pin.entries),manifest].sort());
for(const [name,entry] of Object.entries(pin.entries)){
  const bytes=await read(root,name);
  assert.equal(sha(bytes),entry.sha256,name);
  const upstreamBytes=name==='index.html'?Buffer.from(bytes.toString().replace('<html data-pdf4agent ','<html ')):bytes;
  assert.equal(sha(upstreamBytes),entry.original,'Upstream mismatch: '+name);
}
console.log('Knowledge4Agent '+pin.version+' @ '+pin.commit+', '+Object.keys(pin.entries).length+' verified files.');
