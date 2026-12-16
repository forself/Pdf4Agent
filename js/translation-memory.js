// Manual, direction-specific translation memories and glossary entries.
// This module neither persists data nor calls the translation model.
export const libraryLimit=8*1024*1024;
const format='Pdf4Agent-translation-library',version=1,maxEntries=5000;
const languages=new Set(['en','zh-Hant','ja']);
const encoder=new TextEncoder();
const fields=new Set(['kind','from','to','source','target','previous']);
const invalid=()=>{throw Error('library');};
const messageLimit=1500000;
const canonical=text=>text.trim().replace(/\r\n?/g,'\n').normalize('NFC');
const id=entry=>[entry.kind,entry.from,entry.to,
  entry.kind==='memory'?entry.source:entry.source.toLowerCase()].join('\0');
function shape(data,allowed){
  if(!data||typeof data!=='object'||Array.isArray(data)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(data))||
      Object.keys(data).some(k=>!allowed.has(k)))invalid();
}
function text(value,limit){
  if(typeof value!=='string'||value.length>limit||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(value))invalid();
  const result=canonical(value);
  if(!result||result.length>limit)invalid();
  return result;
}
function sanitize(item){
  shape(item,fields);
  const {kind,from,to}=item;
  if(!['memory','term'].includes(kind)||!languages.has(from)||!languages.has(to)||from===to)invalid();
  const source=text(item.source,kind==='term'?160:20000),target=text(item.target,3000);
  const result={kind,from,to,source,target};
  if(item.previous!==undefined&&item.previous!==''){
    const previous=text(item.previous,3000);
    if(previous!==target&&kind==='term')result.previous=previous;
  }
  return result;
}
const serialize=entries=>JSON.stringify({format,version,entries});
export function validateLibrary(array){
  if(!Array.isArray(array)||array.length>maxEntries)invalid();
  const records=[],seen=new Set();
  let bytes=serialize([]).length;
  for(const raw of array){
    const entry=sanitize(raw),key=id(entry);
    bytes+=encoder.encode(JSON.stringify(entry)).length+Number(records.length>0);
    if(bytes>libraryLimit||seen.has(key))invalid();
    seen.add(key);records.push(entry);
  }
  return records;
}
export function encodeLibrary(library){
  return serialize(validateLibrary(library));
}
export function decodeLibrary(json){
  if(typeof json!=='string'||json.length>libraryLimit||encoder.encode(json).length>libraryLimit)invalid();
  let data;
  try{data=JSON.parse(json.replace(/^\uFEFF/,''));}catch{invalid();}
  shape(data,new Set(['format','version','entries']));
  if(data.format!==format||data.version!==version)invalid();
  return validateLibrary(data.entries);
}
export function mergeLibrary(current,incoming,{overwrite=false}={}){
  const entries=new Map(validateLibrary(current).map(entry=>[id(entry),entry]));
  let added=0,updated=0,conflicts=0;
  for(const entry of validateLibrary(incoming)){
    const key=id(entry),prior=entries.get(key);
    if(!prior)added++;
    else{
      if(prior.target===entry.target&&prior.previous===entry.previous)continue;
      conflicts++;
      if(!overwrite)continue;
      updated++;
    }
    entries.set(key,entry);
  }
  return {library:validateLibrary([...entries.values()]),added,updated,conflicts};
}
export function upsertEntry(library,entry){
  return mergeLibrary(library,[entry],{overwrite:true}).library;
}

// Literal text only. Latin tokens use word boundaries; CJK terms can occur
// without spaces. Target offsets always refer to the untouched translation.
const word=/[\p{Script=Latin}\p{M}\p{N}_]/u;
function occurrences(value,part,stop=Infinity,found){
  if(!part.length||value.length<part.length)return 0;
  const left=word.test(part[0]),right=word.test(part.at(-1));
  let count=0;
  for(let i=0;(i=value.indexOf(part,i))!==-1;){
    const end=i+part.length;
    if((left&&i>0&&word.test(value[i-1]))||(right&&end<value.length&&word.test(value[end]))){
      // A rejected match inside a long identifier cannot have another
      // valid left boundary until that identifier ends.
      i++;
      if(left)while(i<value.length&&word.test(value[i-1]))i++;
      continue;
    }
    found?.(i,end);
    if(++count>=stop)return count;
    i=end;
  }
  return count;
}

// For long reflowed pages avoid thousands of full-text searches for terms
// whose characters are not present. Hash collisions only cost a literal scan.
function filterTerms(value){
  const seen=new Uint8Array(65536);
  const gram=(s,i)=>(s.charCodeAt(i)*29791+s.charCodeAt(i+1)*961+s.charCodeAt(i+2)*31+s.charCodeAt(i+3))&65535;
  for(let i=0;i+3<value.length;i++)seen[gram(value,i)]=1;
  return part=>{
    for(let i=0;i+3<part.length;i++)if(!seen[gram(part,i)])return false;
    return true;
  };
}
export function suggestEntries(library,{from,to,source}){
  if(!source||!library.length)return [];
  const whole=canonical(source),lower=whole.toLowerCase();
  const memory=[],terms=[];
  const possible=library.length*lower.length>2000000?filterTerms(lower):null;
  for(const entry of library){
    if(entry.from!==from||entry.to!==to)continue;
    if(entry.kind==='memory'){
      if(whole===entry.source)memory.push(entry);
    }else{
      const part=entry.source.toLowerCase();
      if((!possible||possible(part))&&occurrences(lower,part,1))terms.push(entry);
    }
  }
  return memory.concat(terms.sort((a,b)=>b.source.length-a.source.length));
}

function replaceTerm(before,needle,replacement){
  let start=0,after='';
  occurrences(before,needle,Infinity,(i,end)=>{
    after+=before.slice(start,i)+replacement;
    start=end;
  });
  return after+before.slice(start);
}

export function planEntry(pages,raw,{from,to,scope='document',page=0,index=0,includeEdited=false,bilingual=false}={}){
  const entry=sanitize(raw),{kind,source,target,previous}=entry;
  const changes=[],skipped={kept:0,edited:0,missing:0,ambiguous:0,limit:0,unchanged:0};
  if(!['current','page','document'].includes(scope)||!Number.isSafeInteger(page)||page<0||
      !Number.isSafeInteger(index)||index<0)invalid();
  if(from!==entry.from||to!==entry.to)return {changes,skipped};
  const needle=kind==='term'?source.toLowerCase():source;
  let total=0;
  for(const p of pages)for(const b of p.blocks||[p])
    total+=(b.translation?.length||0)+(bilingual&&!p.blocks?b.source.length:0);
  for(const [pi,p] of pages.entries()){
    if(pi!==page&&scope!=='document')continue;
    for(const [bi,b] of (p.blocks||[p]).entries()){
      const current=pi===page&&bi===index;
      if(scope==='current'&&!current)continue;
      const whole=canonical(b.source);
      const count=kind==='term'?occurrences(whole.toLowerCase(),needle):Number(whole===needle);
      if(!count)continue;
      const before=b.translation||'';
      if(b.keep){skipped.kept++;continue;}
      if(b.edited&&!current&&!includeEdited){skipped.edited++;continue;}
      const max=Math.min(p.blocks?3000:messageLimit,messageLimit-total+before.length);
      let after=target;
      if(kind==='term'){
        // A terminology entry is not a sentence translator. For partial
        // matches require a precise old wording and matching occurrence count.
        if(!previous){
          if(whole.toLowerCase()!==needle){skipped.missing++;continue;}
        }else{
          const hits=occurrences(before,previous,count+1);
          const already=occurrences(before,target,count+1);
          if(already&&(!hits||!previous.includes(target))){
            skipped[already===count?'unchanged':'ambiguous']++;continue;
          }
          if(!hits){skipped.missing++;continue;}
          if(hits!==count){skipped.ambiguous++;continue;}
          if(before.length+hits*(target.length-previous.length)>max){skipped.limit++;continue;}
          after=replaceTerm(before,previous,target);
        }
      }
      if(before===after){skipped.unchanged++;continue;}
      if(after.length>max){skipped.limit++;continue;}
      total+=after.length-before.length;
      changes.push({page:pi,index:bi,source:b.source,before,after});
    }
  }
  return {changes,skipped};
}

// One indexed pass across a document. Unlike selecting a single entry,
// batch reuse never makes an implicit exception for the current block.
export function planMemories(pages,library,{from,to,bilingual=false,includeEdited=false}={}){
  const changes=[],skipped={kept:0,edited:0,missing:0,ambiguous:0,limit:0,unchanged:0};
  const matches=new Map();
  for(const entry of validateLibrary(library)){
    if(entry.kind==='memory'&&entry.from===from&&entry.to===to)
      matches.set(entry.source,entry.target);
  }
  if(!matches.size)return {changes,skipped};
  let total=0;
  for(const p of pages)for(const b of p.blocks||[p])
    total+=(b.translation?.length||0)+(bilingual&&!p.blocks?b.source.length:0);
  for(const [page,p] of pages.entries()){
    for(const [index,b] of (p.blocks||[p]).entries()){
      const after=matches.get(canonical(b.source));
      if(after===undefined)continue;
      if(b.keep){skipped.kept++;continue;}
      if(b.edited&&!includeEdited){skipped.edited++;continue;}
      const before=b.translation||'';
      if(before===after){skipped.unchanged++;continue;}
      const next=total+after.length-before.length;
      if(next>messageLimit||(p.blocks&&after.length>3000)){skipped.limit++;continue;}
      total=next;
      changes.push({page,index,source:b.source,before,after});
    }
  }
  return {changes,skipped};
}

// Reject stale previews transactionally. Pages not being edited, the original
// OCR and per-block geometry all retain their existing values and references.
export function applyPlan(pages,{changes}){
  const result=pages.slice();
  for(const {page,index,source,before,after} of changes){
    const p=result[page],b=p?.blocks?p.blocks[index]:index===0?p:null;
    if(!Number.isSafeInteger(page)||!Number.isSafeInteger(index)||!b||b.keep||
        b.source!==source||(b.translation||'')!==before||!after)throw Error('stale');
    const next={...b,translation:after,edited:true};
    if(!p.blocks)result[page]=next;
    else{
      if(p===pages[page])result[page]={...p,blocks:p.blocks.slice()};
      result[page].blocks[index]=next;
    }
  }
  return result;
}
