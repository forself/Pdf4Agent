/** Summarize completed runs of handwriting-ablation.mjs.
 * node tests/handwriting-ablation-summary.mjs --out report.json dev.json holdout.json ...
 */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const [flag,out,...files]=process.argv.slice(2);
assert.ok(flag==='--out' && out && files.length);
const reports=await Promise.all(files.map(async f=>JSON.parse(await readFile(f,'utf8'))));
assert.ok(reports.every(r=>r.pass && r.networkRequests.length===0));
function matches(a,b) {
  const overlap=(idx)=>Math.max(0,Math.min(a[idx+2],b[idx+2])-Math.max(a[idx],b[idx]));
  return overlap(1)>=.4*Math.min(a[3]-a[1],b[3]-b[1]) && overlap(0)>=.25*Math.min(a[2]-a[0],b[2]-b[0]);
}
function detection(ref,hyp) {
  const refHits=ref.map(a=>hyp.filter(b=>matches(a,b)).length);
  const hypHits=hyp.map(b=>ref.filter(a=>matches(a,b)).length);
  return {annotated:ref.length,detected:hyp.length,unmatchedReference:refHits.filter(n=>n===0).length,
    splitReference:refHits.filter(n=>n>1).length,orphanDetected:hypHits.filter(n=>n===0).length,
    joinedDetected:hypHits.filter(n=>n>1).length};
}
const samples=new Map(),workers={},packs={},records=new Map(),browser=reports[0].browser;
const namesByHash=new Map();
for(const report of reports) {
  assert.equal(report.browser,browser);
  for(const [mode,sha] of Object.entries(report.workerHashes)) {
    const key=mode+':'+sha;
    if(!namesByHash.has(key))namesByHash.set(key,mode==='pp'?'release':report.variant);
    const name=mode+':'+namesByHash.get(key);
    assert.ok(!workers[name]||workers[name]===sha);workers[name]=sha;
    assert.ok(!packs[mode]||packs[mode]===report.modelPacks[mode]);packs[mode]=report.modelPacks[mode];
  }
  for(const run of report.runs) {
    const {sample,writer,split,sourceSHA256,reference,refChars,referenceBoxes,detectedBoxes,...rest}=run;
    rest.variant=namesByHash.get(rest.mode+':'+report.workerHashes[rest.mode]);
    const item={sample,writer,split,sourceSHA256,reference,refChars};
    if(samples.has(sample))assert.deepEqual(samples.get(sample),item);
    else samples.set(sample,item);
    const name=[sample,rest.mode,rest.variant,rest.scale,rest.crop].join('|');
    assert.ok(!records.has(name),'Duplicate measurement '+name);
    const layout=rest.crop==='auto'&&detectedBoxes?detection(referenceBoxes,detectedBoxes):null;
    records.set(name,{sample,...rest,...(layout&&{layout}),...(rest.crop==='auto'&&{referenceBoxes,detectedBoxes})});
  }
}
const byCondition=new Map();
for(const run of records.values()) {
  const s=samples.get(run.sample), config={split:s.split,mode:run.mode,variant:run.variant,scale:run.scale,crop:run.crop};
  const key=JSON.stringify(config);
  if(!byCondition.has(key))byCondition.set(key,{...config,writers:new Map(),layout:{}});
  const group=byCondition.get(key);
  if(!group.writers.has(s.writer))group.writers.set(s.writer,{writer:s.writer,characters:0,edits:0,seconds:0,pages:0,failures:0});
  const person=group.writers.get(s.writer);
  person.characters+=s.refChars;person.edits+=run.edits;person.seconds+=run.seconds;person.pages++;person.failures+=run.failure?1:0;
  for(const [metric,n] of Object.entries(run.layout||{}))group.layout[metric]=(group.layout[metric]||0)+n;
}
const round=(n,d=4)=>Number(n.toFixed(d));
const results=[];
for(const group of byCondition.values()) {
  const writers=Array.from(group.writers.values(),w=>({...w,seconds:round(w.seconds,3),cer:round(w.edits/w.characters)}));
  const sum=k=>writers.reduce((total,w)=>total+w[k],0);
  const edits=sum('edits'),characters=sum('characters');
  results.push({...group,writers,edits,characters,cer:round(edits/characters),
    macroWriterCER:round(writers.reduce((n,w)=>n+w.edits/w.characters,0)/writers.length),
    workerSeconds:round(sum('seconds'),3),failures:sum('failures'),pages:sum('pages')});
}
const final={schema:1,browser,cpu:reports[0].cpu,workerSHA256:workers,modelPackSHA256:packs,
  annotations:['tests/handwriting-corpus.json','tests/handwriting-chalkboard.json'],
  timing:'Seconds describe warm recognition for individual experimental jobs. Some independent accuracy jobs shared the GPU, so these timings should not be used to rank end-to-end product latency. See the separate cold UI benchmark for that measurement.',
  method:reports[0].method,geometry:'For auto detection, two rectangles match when their horizontal overlap covers at least 25% of the narrower rectangle and their vertical overlap covers at least 40% of the shorter rectangle. Counts of uncovered/split references, orphan or joined detections are diagnostics. Oracle uses the exact independently annotated boxes for both models. Whole-page GLM is a native page input bypassing per-line resampling, capped at 768 output tokens.',
  corpusSHA256:Array.from(new Set(reports.map(r=>r.corpusSHA256))),
  scoring:'CER = character insertions, substitutions and deletions divided by the reference length. The primary result concatenates all lines in page order, removes whitespace and normalizes NFC. All other marks, traditional/simplified distinctions and case are scored literally. Empty output from a bounded run is explicitly recorded as a failure and scored as full deletion.',
  networkRequests:[],samples:[...samples.values()],results,runs:[...records.values()]};
const serialized=JSON.stringify(final,null,2)+'\n';
await writeFile(out,serialized);
console.log('Recorded',final.samples.length,'pages,',results.length,'configurations,',records.size,'measurements. sha256',createHash('sha256').update(serialized).digest('hex'));
