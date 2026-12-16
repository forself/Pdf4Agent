// Only --build fetches upstream files. Normal ZIP and source-tree checks run offline.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const revision='eb9f4f2d4b79b58e5513b5d25d5f0243a8357bf4';
const folder='opencv/opencv_zoo/'+revision+'/models/palm_detection_mediapipe/';
const base='https://raw.githubusercontent.com/'+folder;
const dir='licenses/palm/';
const dest='vendor/scan/palm.js';
const model={
  source:'https://media.githubusercontent.com/media/'+folder+'palm_detection_mediapipe_2023feb.onnx',
  bytes:3905734,sha256:'78ff51c38496b7fc8b8ebdb6cc8c1abb02fa6c38427c6848254cdaba57fcce7c'
};
const notices=[
  {source:base+'LICENSE',local:dir+'LICENSE.txt',bytes:11358,sha256:'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'},
  {source:base+'README.md',local:dir+'Model-Card.txt',bytes:2031,sha256:'b65e38ecbb12a2869772d38b30442097ad5494f798c9963169dd185b009d51e2'}
];
const wrapper={local:dest,encoding:'base64',bytes:5207686,sha256:'b0e07cb487870c0102c5773520298da62213b96e25c8c3ff5140800d6f676474'};
const manifest=JSON.stringify({project:'OpenCV Zoo / MediaPipe palm detection',revision,license:'Apache-2.0',model,wrapper,notices},null,2)+'\n';
const prefix='globalThis.Pdf4AgentPalmWeights = "';
const serialize=data=>prefix+data.toString('base64')+'";\n';
function check(data,entry) {
  if(data.length!==entry.bytes || createHash('sha256').update(data).digest('hex')!==entry.sha256)
    throw Error('Palm asset differs: '+(entry.local||entry.source));
  return data;
}

export async function verifyPalmResources(read) {
  if(String(await read(dir+'SOURCES.json'))!==manifest)throw Error('Review changes to the palm source manifest');
  for(const item of notices)check(await read(item.local),item);
  const script=String(check(await read(dest),wrapper));
  const bytes=check(Buffer.from(script.slice(prefix.length,-3),'base64'),model);
  if(serialize(bytes)!==script)throw Error('Invalid palm model encoding');
  return {dest,required:[dir+'SOURCES.json',...notices.map(n=>n.local)]};
}

async function acquire(entry) {
  const response=await fetch(entry.source);
  if(!response.ok)throw Error('Fetch failed for '+entry.source);
  return check(Buffer.from(await response.arrayBuffer()),entry);
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=fileURLToPath(new URL('../',import.meta.url));
  const mode=process.argv[2]||'--verify';
  if(mode==='--build'){
    const bytes=check(Buffer.from(serialize(await acquire(model))),wrapper);
    const originals=await Promise.all(notices.map(acquire));
    await mkdir(path.join(root,dir),{recursive:true});
    await mkdir(path.dirname(path.join(root,dest)),{recursive:true});
    await writeFile(path.join(root,dest),bytes);
    for(const [i,item] of notices.entries())await writeFile(path.join(root,item.local),originals[i]);
    await writeFile(path.join(root,dir,'SOURCES.json'),manifest);
  }else if(mode!=='--verify')throw Error('Usage: node scripts/vendor-palm.mjs [--build|--verify]');
  await verifyPalmResources(name=>readFile(path.join(root,name)));
  console.log('Verified OpenCV Zoo palm detector, FP32 weights, wrapper and Apache-2.0 sources.');
}
