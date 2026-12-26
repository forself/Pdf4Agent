// Policy regression checks use in-memory copies. No endpoint is contacted.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyModelBoundaries} from '../scripts/model-boundary.mjs';

const root=new URL('../',import.meta.url);
const read=file=>readFile(new URL(file,root),'utf8');
const app='index.html', library='knowledge/index.html', bridge='knowledge/models/bridge.html';
await verifyModelBoundaries(read);
const changed=new Map([
  ['scripts/model4agent.json',/share a single Model4Agent/],
  ['knowledge/models/retrieval.js',/Unverified Model4Agent retrieval/],
  ['knowledge/models/qwen-accelerator.js',/Invalid local inference resource/],
  ['knowledge/models/semantic-accelerator.js',/Invalid local inference resource/],
  ['js/ocr-accelerator.js',/Invalid document engine/],
  ['js/ocr-runtime.js',/Invalid document engine/],
  ['js/translation-engine.js',/Invalid document engine/],
  ['scripts/translation-pack.mjs',/Invalid document engine/]
]);
for(const [page,expected] of changed){
  const source=await read(page);
  const altered=page.endsWith('.json')?JSON.stringify({...JSON.parse(source),commit:'mismatch'}):source+'\n';
  await assert.rejects(verifyModelBoundaries(file=>file===page?altered:read(file)),expected);
}
const changes=[
  ['knowledge/vendor/sources.json','Bricks4Agent','OtherProject',/same Bricks4Agent/],
  ['knowledge/vendor/sources.json','"NativeDialog"','"OtherDialog"',/Missing library component/],
  ['knowledge/vendor/bricks.js','TextInput','OtherInput',/Library bundle differs/],
  [app,"connect-src 'self'","connect-src *",/Network policy/],
  [library,'src="models/retrieval.js"','src="retired.js"',/Load Model4Agent retrieval/],
  [library,'connect-src blob:','connect-src https: blob:',/Network policy/],
  [library,"frame-src 'self'","frame-src *",/Network policy/],
  [bridge,"script-src 'self'","script-src 'unsafe-inline' 'self'",/Unexpected network/],
  [bridge,'http://127.0.0.1:17431','https://example.invalid',/Unexpected network/],
  [bridge,'http://127.0.0.1:11434','http://127.0.0.1:*',/Unexpected network/],
  [bridge,'http://127.0.0.1:1234','http://127.0.0.1:11434',/Unexpected network/],
  [bridge,'</head>','<script src="relay.mjs"></script></head>',/execute relay/],
  [library,'</head>','<script src="https://example.invalid/x.js"></script></head>',/execute relay/]
];
for(const [page,original,replacement,expected] of changes){
  const source=await read(page);
  assert.ok(source.includes(original),'Missing policy fixture in '+page);
  await assert.rejects(verifyModelBoundaries(file=>file===page?source.replace(original,replacement):read(file)),expected);
}
console.log('PASS toolbox, embedded library and loopback-only connector policies, '+(changes.length+changed.size)+' rejection cases.');
