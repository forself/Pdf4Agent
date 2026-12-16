// node tests/translation-memory.mjs
import assert from 'node:assert/strict';
import {
  validateLibrary,encodeLibrary,decodeLibrary,libraryLimit,mergeLibrary,upsertEntry,
  suggestEntries,planEntry,planMemories,applyPlan
} from '../js/translation-memory.js';

const en={from:'en',to:'zh-Hant'},ja={from:'ja',to:'zh-Hant'};
const term={...en,kind:'term',source:'Weather',previous:'天氣',target:'氣候'};
const phrase='The weather is nice today.';
const memory={...en,kind:'memory',source:phrase,target:'今天天氣晴朗。'};
const old='今天天氣很好。',next='今天氣候很好。';
const library=[memory,term,{...term,...ja,source:'天気'}];
const bad=fn=>assert.throws(fn,/^Error: library$/);
const files=encodeLibrary(library);
assert.deepEqual(decodeLibrary(files),library);
assert.deepEqual(decodeLibrary('\uFEFF'+files),library);
assert.deepEqual(validateLibrary([]),[]);
assert.deepEqual(validateLibrary([{...term,source:' Weather ',target:' 氣候 '}]),[term]);
assert.deepEqual(validateLibrary([{...term,previous:''}]),[{kind:'term',...en,source:'Weather',target:'氣候'}]);
for(const json of ['','[]','{}','{','null',files.replace('"version":1','"version":10'),
  files.replace('Pdf4Agent','X'),files.replace('"version":','"__proto__":{},"version":'),
  ' '.repeat(libraryLimit+1),files.replace('"target":','"constructor":{},"target":')])bad(()=>decodeLibrary(json));
for(const item of [null,undefined,[],{}, {...term,kind:'unknown'},{...term,to:'en'},{...term,from:'fr'},
  {...term,source:'   '},{...term,source:'abc\u0000'},{...term,previous:'\u0007'},
  {...term,source:'\uD812'},{...term,source:'\u202eabc'},{...term,source:'x'.repeat(161)},
  {...memory,source:'x'.repeat(20001)},{...term,target:'字'.repeat(3001)},
  {...term,previous:'x'.repeat(3001)},{...term,target:123},{...term,target:['x']},
  {...term,privateData:'not a library field'}])bad(()=>validateLibrary([item]));
bad(()=>validateLibrary([term,{...term,source:'weather'}]));
bad(()=>validateLibrary(Array(5001).fill(term)));
bad(()=>validateLibrary(Array.from({length:1000},(_,n)=>({...memory,source:'用'.repeat(3000)+n}))));
const markup={...memory,source:'<button>甲</button>',target:'<img src=x onerror=alert(1)>'};
assert.deepEqual(decodeLibrary(encodeLibrary([markup])),[markup]); // exact data, never markup
for(const from of ['zh-Hant','en','ja'])for(const to of ['zh-Hant','en','ja']){
  if(from===to)continue;
  const e={...term,from,to};
  assert.deepEqual(decodeLibrary(encodeLibrary([e])),[e]);
}
console.log('PASS bounded JSON, canonicalization, six directions, malformed, duplicate and extra-field rejection');

const conflict={...term,source:'weather',target:'天候'};
const updated=upsertEntry(library,conflict);
assert.equal(updated.length,library.length);assert.deepEqual(updated[1],conflict);
assert.equal(library[1].target,'氣候');
const incoming=[memory,conflict,{...term,source:'mouse',target:'滑鼠'}];
assert.deepEqual(mergeLibrary(library,incoming),{
  library:[...library,incoming[2]],added:1,conflicts:1,updated:0
});
assert.deepEqual(mergeLibrary(library,incoming,{overwrite:true}),{
  library:[...updated,incoming[2]],added:1,conflicts:1,updated:1
});
const source='The weather is nice today.';
const long={...term,source:'the weather'};
assert.deepEqual(suggestEntries([...library,long],{...en,source}),[memory,long,term]);
assert.deepEqual(suggestEntries(library,{...en,source:'Weather WEATHER weather'}),[term]);
for(const word of ['weathers','preweather','weather_1','weather2','éweather','weatherA'])
  assert.deepEqual(suggestEntries(library,{...en,source:word}),[]);
assert.deepEqual(suggestEntries(library,{...ja,source:'今日の天気は？'}),[library[2]]);
assert.deepEqual(suggestEntries(library,{...en,source:'今日の天気は？'}),[]);
assert.deepEqual(suggestEntries(library,{...en,source:phrase.toUpperCase()}),[term]);
assert.deepEqual(suggestEntries([term],{...en,source:'讓weather更準。'}),[term]);
console.log('PASS language direction, merge conflicts, exact memories and bounded terminology');

const a={source,translation:old,placement:{dx:12,size:18},pivot:'Keep',ocrText:'Original OCR'};
const b={...a,edited:true},c={...a,keep:true};
const pages=[{page:1,blocks:[a,b,c]},{page:2,blocks:[a,b,c]}];
const original=structuredClone(pages);
const plan=(entry,opts={})=>planEntry(pages,entry,{...en,...opts});
const positions=p=>p.changes.map(row=>[row.page,row.index]);
assert.deepEqual(positions(plan(term,{scope:'current',index:1})),[[0,1]]);
assert.deepEqual(positions(plan(term,{scope:'page',page:1})),[[1,0]]);
assert.deepEqual(positions(plan(term)),[[0,0],[1,0]]);
assert.deepEqual(positions(plan(memory,{includeEdited:true})),[[0,0],[0,1],[1,0],[1,1]]);
assert.deepEqual(positions(plan(term,{...ja})),[]);
assert.deepEqual(plan(term).skipped,{kept:2,edited:2,unchanged:0,missing:0,ambiguous:0,limit:0});
const changes=plan(term,{scope:'page',includeEdited:true});
const changed=applyPlan(pages,changes);
assert.equal(changed[1],pages[1]);
assert.equal(changed[0].blocks[2],c);
for(const i of [0,1])assert.deepEqual(changed[0].blocks[i],{...a,translation:next,edited:true});
const partial=applyPlan(pages,{changes:changes.changes.slice(1)});
assert.equal(partial[0].blocks[0],a);
assert.equal(partial[0].blocks[1].translation,next);
assert.deepEqual(pages,original);
assert.throws(()=>applyPlan(changed,changes),/stale/);
assert.throws(()=>applyPlan([{blocks:[a,c]}],changes),/stale/);
assert.equal(planEntry(changed,term,{...en,includeEdited:true}).skipped.unchanged,2);
const reflow=[{page:1,...a},{page:2,...a}];
assert.deepEqual(applyPlan(reflow,planEntry(reflow,memory,en)),reflow.map(page=>({...page,translation:memory.target,edited:true})));
console.log('PASS block/page/document, skip kept and edited, selective apply, stale rejection, source and geometry preservation');

const inspect=(source,translation,entry=term)=>planEntry([{blocks:[{source,translation}]}],entry,entry);
assert.equal(inspect('weather',old,{...term,previous:''}).changes[0].after,'氣候');
assert.equal(inspect(phrase,old,{...term,previous:''}).skipped.missing,1);
assert.equal(inspect(phrase,'譯文').skipped.missing,1);
assert.equal(inspect(phrase,old+old).skipped.ambiguous,1);
assert.equal(inspect(phrase+phrase,old+old).changes[0].after,next+next);
assert.equal(inspect(phrase,old,{...term,target:'$&$1'}).changes[0].after,'今天$&$1很好。');
assert.equal(inspect(phrase,old,{...term,target:'字'.repeat(3000)}).skipped.limit,1);
const swap={...term,from:'zh-Hant',to:'en',source:'資料',target:'data',previous:'info'};
assert.equal(inspect('這份資料','information and info',swap).changes[0].after,'information and data');
assert.equal(inspect('這份資料','information only',swap).skipped.missing,1);
const literal={...term,source:'a*.+(b)',previous:'(舊)',target:'👍'};
assert.equal(inspect('A*.+(B) example','這是(舊)文字',literal).changes[0].after,'這是👍文字');
console.log('PASS missing and ambiguous old translations, repeated terms, literal replacements, length limits');

const large=Array.from({length:200},()=>({blocks:Array(125).fill(a)}));
const start=performance.now(),all=planEntry(large,term,en);
assert.equal(all.changes.length,25000);
assert.equal(applyPlan(large,all)[199].blocks[124].translation,next);
console.log('PASS 25,000 blocks in',Math.round(performance.now()-start),'ms');

assert.equal(inspect(phrase,'今天天氣很好。',{...term,target:'氣'}).changes[0].after,'今天氣很好。');
const terms=Array.from({length:4999},(_,i)=>({...term,source:'a'.repeat(80)+i}));
const extreme='a'.repeat(500000),t0=performance.now();
assert.deepEqual(suggestEntries([...terms,term],{...en,source:extreme+' weather'}),[term]);
assert.equal(planEntry([{source:'weather',translation:extreme}],{...term,previous:'a'.repeat(3000)},en).skipped.missing,1);
console.log('PASS long untrusted identifier and 5,000 terms in',Math.round(performance.now()-t0),'ms');

const another={...memory,source:'More',target:'更多'};
const batchLib=[...library,another,{...memory,...ja,target:'其他語言'}];
const batchPages=[{blocks:[b,c,a,{source:'More'},{source:'More',translation:'更多'}]},
  {blocks:[{source:'more'},{source:'More words'},{source:'weather'},a]}];
const batch=planMemories(batchPages,batchLib,en);
assert.deepEqual(positions(batch),[[0,2],[0,3],[1,3]]);
assert.deepEqual(batch.skipped,{kept:1,edited:1,missing:0,ambiguous:0,limit:0,unchanged:1});
assert.deepEqual(batch.changes.map(x=>x.after),[memory.target,another.target,memory.target]);
const applied=applyPlan(batchPages,batch);
assert.equal(applied[0].blocks[0],b);
assert.equal(applied[1].blocks[3].placement,a.placement);
assert.deepEqual(positions(planMemories(batchPages,batchLib,{...en,includeEdited:true})),[[0,0],[0,2],[0,3],[1,3]]);
assert.deepEqual(positions(planMemories(reflow,batchLib,en)),[[0,0],[1,0]]);
assert.deepEqual(positions(planMemories(reflow,library,ja)),[]);
const tight=[{source:'More'},{source:'Other',translation:'a'.repeat(1499998)}];
assert.equal(planMemories(tight,batchLib,en).changes.length,1);
assert.equal(planMemories(tight,batchLib,{...en,bilingual:true}).skipped.limit,1);
const bulk=[memory,...Array.from({length:4999},(_,i)=>({...memory,source:'Block '+i}))];
const t1=performance.now();
assert.equal(planMemories(large,bulk,en).changes.length,25000);
console.log('PASS document memory reuse, 5,000 memories and 25,000 blocks in',Math.round(performance.now()-t1),'ms');
