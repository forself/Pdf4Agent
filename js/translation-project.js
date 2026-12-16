// .p4a v1 is a data-only STORE ZIP. It never carries executable PDF operation
// plans, model weights, filesystem paths, or a browser's application settings.
import {readLayout} from './translation-layout.js';
import {validateLibrary} from './translation-memory.js';

const MiB=1024*1024;
const limits={'manifest.json':2048,'project.json':32*MiB,'original.pdf':64*MiB};
const maxArchive=96*MiB+4096;
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const langs=['en','zh-Hant','ja'];
const check=ok=>{if(!ok)throw Error('project');};
const bound=ok=>{if(!ok)throw Error('limit');};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const keys=(o,list)=>check(obj(o)&&Object.keys(o).every(k=>list.includes(k)));
const integer=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const finite=(n,max=1e8)=>Number.isFinite(n)&&Math.abs(n)<=max;
const bool=x=>typeof x==='boolean';
const text=x=>typeof x==='string'&&x.length<=1500000;
const encode=x=>encoder.encode(JSON.stringify(x));
const parse=bytes=>JSON.parse(decoder.decode(bytes));
const checkedName=name=>{
  check(typeof name==='string'&&name.length>0&&name.length<=1024&&!/[\/\\\u0000-\u001f\u007f]/u.test(name));
  return name;
};
async function stamp(bytes){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return {size:bytes.length,sha256:Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')};
}
async function verify(bytes,entry){
  keys(entry,['size','sha256']);
  check(entry.size===bytes.length&&entry.sha256===(await stamp(bytes)).sha256);
}

// Reject unknown, duplicate, encrypted, compressed or overlapping members
// before JSZip can allocate buffers. Only the flat layout emitted below is valid.
function inspect(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  const end=bytes.length-22;
  check(end>0&&u32(end)===0x06054b50&&!u32(end+4)&&!u16(end+20));
  const count=u16(end+10),directory=u32(end+16);
  check((count===2||count===3)&&u16(end+8)===count&&directory+u32(end+12)===end);
  const data=new Map();
  let local=0,c=directory;
  for(let i=0;i<count;i++){
    check(c+46<=end&&u32(c)===0x02014b50&&!u32(c+8)&&u32(c+42)===local);
    const length=u16(c+28),size=u32(c+20);
    check(length<=16&&!u32(c+30)&&!u16(c+34)&&size===u32(c+24));
    const filename=decoder.decode(bytes.subarray(c+46,c+46+length));
    check(Object.hasOwn(limits,filename)&&!data.has(filename)&&size>0);
    bound(size<=limits[filename]);
    check(u32(local)===0x04034b50&&!u32(local+6)&&u32(local+14)===u32(c+16));
    check(u32(local+18)===size&&u32(local+22)===size&&u32(local+26)===length);
    const start=local+30+length;
    check(start+size<=directory&&decoder.decode(bytes.subarray(local+30,start))===filename);
    data.set(filename,bytes.subarray(start,start+size));
    local=start+size;c+=46+length;
  }
  check(local===directory&&c===end&&data.has('manifest.json')&&data.has('project.json'));
  return data;
}

const strings=['source','translation','pivot','originalText','ocrText','text'];
const flags=['edited','keep','ocrReviewed','complex','manual'];
const attrs=[...strings,...flags,'placement','confidence'];
const coords=['x','y','width','height','background'];
function checkBlock(row){
  check(text(row.source));
  for(const k of strings)if(k in row)check(text(row[k])||(k==='pivot'&&row[k]===null));
  for(const k of flags)if(k in row)check(bool(row[k]));
  if('confidence' in row)check(finite(row.confidence,100)&&row.confidence>=0);
  if('placement' in row){
    const p=row.placement;
    keys(p,['dx','dy','size']);
    check(finite(p.dx)&&finite(p.dy)&&(!('size' in p)||(finite(p.size,14400)&&p.size>0)));
  }
}
function region(row,view){
  const {x,y,width,height,background}=row;
  check([x,y,width,height].every(v=>finite(v))&&width>0&&height>0);
  check(Array.isArray(background)&&background.length===3&&background.every(n=>finite(n,255)&&n>=0));
  check(x>=view[0]-.001&&y>=view[1]-.001&&x+width<=view[2]+.001&&y+height<=view[3]+.001);
}
function checkMode(m){
  check(bool(m.translated)&&bool(m.preserve)&&Array.isArray(m.pages)&&m.pages.length);
  bound(m.pages.length<=200);
  check(integer(m.index,m.pages.length-1)&&integer(m.block,m.preserve?Math.max(0,m.pages[m.index].blocks.length-1):0));
}
function pick(o,list){
  const result={};
  for(const k of list)if(o[k]!==undefined)result[k]=o[k];
  return result;
}
function reflow(pages,reading){
  return pages.map((p,index)=>{
    const fields=['page','ocr',...strings,'edited'];
    if(reading)keys(p,fields);
    const row=pick(p,fields);
    check(row.page===index+1&&bool(row.ocr));
    checkBlock(row);
    return row;
  });
}

function storeMode(state){
  const result=pick(state,['translated','preserve','index','block']);
  checkMode(state);
  if(!state.preserve)return {...result,pages:reflow(state.pages,false)};
  // Unchanged blocks in the 20 undo snapshots share one copy in the file.
  // Key by content and position so a reopened project can be saved again
  // without expanding every snapshot into another copy of the full page.
  const known=new Map(),records=[];
  let budget=0;
  function store(rows,page){
    bound(rows.length<=25000);
    return rows.map((b,index)=>{
      const record=pick(b,attrs);
      checkBlock(record);
      if(page.ocr||b.manual){
        Object.assign(record,pick(b,coords));
        region(record,page.view);
      }
      const identity=page.page+'/'+index+'/'+JSON.stringify(record);
      if(known.has(identity))return known.get(identity);
      budget+=identity.length;
      bound(budget<=limits['project.json']&&records.length<100000);
      known.set(identity,records.length);records.push(record);
      return records.length-1;
    });
  }
  const pages=state.pages.map(p=>({page:p.page,ocr:p.ocr,skipped:p.skipped,blocks:store(p.blocks,p)}));
  const history=(state.history||[]).slice(-20).map(({page,blocks})=>({page,blocks:store(blocks,state.pages[page])}));
  return {...result,pages,records,history};
}

function restoreMode(m,layout){
  const base=['preserve','translated','index','block','pages'];
  keys(m,m.preserve?[...base,'history','records']:base);
  checkMode(m);
  if(!m.preserve)return {...m,pages:reflow(m.pages,true),original:undefined};
  check(layout?.pages.length===m.pages.length&&Array.isArray(m.records)&&Array.isArray(m.history));
  bound(m.records.length<=100000&&m.history.length<=20);
  const used=new Map();
  for(const b of m.records){
    keys(b,[...attrs,...coords]);checkBlock(b);
  }
  function blocks(refs,i){
    const page=m.pages[i],fresh=layout.pages[i];
    check(Array.isArray(refs)&&refs.length>=fresh.blocks.length);
    bound(refs.length<=25000);
    // The OCR engine isn't re-run. Saved OCR boxes are data only, bounded
    // by the actual page. All native coordinates and operators come from
    // the freshly parsed PDF, including when an undo snapshot is restored.
    const unique=new Set();
    return refs.map((ref,j)=>{
      check(integer(ref,m.records.length-1)&&!unique.has(ref));
      check(!used.has(ref)||used.get(ref)===i);
      unique.add(ref);used.set(ref,i);
      const b=m.records[ref],native=fresh.blocks[j];
      if(native){
        check(!b.manual&&!coords.some(k=>k in b));
        check((b.originalText??b.source)===native.source);
        return {...native,...b};
      }
      check(page.ocr||b.manual);
      region(b,fresh.view);
      return {...b};
    });
  }
  let count=0;
  const pages=m.pages.map((p,i)=>{
    keys(p,['page','ocr','skipped','blocks']);
    const fresh=layout.pages[i];
    check(p.page===i+1&&bool(p.ocr)&&integer(p.skipped,1000000)&&(!p.ocr||(!fresh.blocks.length&&!fresh.rotation)));
    const rows=blocks(p.blocks,i);
    count+=rows.length;bound(count<=25000);
    return {...fresh,ocr:p.ocr,skipped:p.skipped,blocks:rows};
  });
  const history=m.history.map(item=>{
    keys(item,['page','blocks']);
    check(integer(item.page,pages.length-1));
    return {page:item.page,blocks:blocks(item.blocks,item.page)};
  });
  check(used.size===m.records.length);
  return {...pick(m,['index','block','preserve','translated']),pages,original:layout.bytes,history};
}
function configuration(data){
  const {from,to,ocrEnabled,bilingual}=data;
  check(langs.includes(from)&&langs.includes(to)&&from!==to&&bool(ocrEnabled)&&bool(bilingual));
  return {from,to,ocrEnabled,bilingual,library:validateLibrary(data.library)};
}
function reporter(signal,onProgress){
  return value=>{
    signal?.throwIfAborted();
    onProgress(value);
    signal?.throwIfAborted();
  };
}
function fail(error,signal){
  signal?.throwIfAborted();
  if(error.message==='limit'||error.name==='AbortError')throw error;
  throw Error('project');
}

export async function saveProject(state,{signal,onProgress=()=>{}}={}){
  try{
    const report=reporter(signal,onProgress);
    report(0);
    const config=configuration(state);
    const name=state.file?checkedName(state.file.name):null;
    const main=storeMode(state),other=state.other?storeMode(state.other):null;
    check(!other||(name&&main.preserve!==other.preserve&&main.pages.length===other.pages.length));
    check(!main.preserve||name);
    const project=encode({...config,name,main,other});
    bound(project.length<=limits['project.json']);
    report(.1);
    const manifest={format:'Pdf4Agent',version:1,project:await stamp(project),original:null};
    const zip=new globalThis.JSZip();
    zip.file('project.json',project);
    if(name){
      const file=state.file;
      bound((file.size??file.bytes?.length)<=limits['original.pdf']);
      const layout=state.preserve?state:state.other;
      const bytes=layout?.original||(file.bytes instanceof Uint8Array?file.bytes:new Uint8Array(await file.arrayBuffer()));
      check(bytes instanceof Uint8Array&&bytes.length>0);
      bound(bytes.length<=limits['original.pdf']);
      manifest.original=await stamp(bytes);
      zip.file('original.pdf',bytes);
    }
    zip.file('manifest.json',encode(manifest));
    report(.35);
    const bytes=await zip.generateAsync({type:'uint8array',compression:'STORE'},({percent})=>{
      if(!signal?.aborted)onProgress(.35+.64*percent/100);
    });
    report(1);
    return {bytes,name:'Pdf4Agent-'+state.from+'-'+state.to+'.p4a',mime:'application/zip'};
  }catch(error){fail(error,signal);}
}

export async function loadProject(file,{signal,onProgress=()=>{}}={}){
  try{
    const report=reporter(signal,onProgress);
    report(0);
    bound((file.size??file.bytes?.byteLength)<=maxArchive);
    const bytes=file.bytes instanceof Uint8Array?file.bytes:new Uint8Array(await file.arrayBuffer());
    bound(bytes.length<=maxArchive);
    const entries=inspect(bytes);
    report(.06);
    await globalThis.JSZip.loadAsync(bytes,{checkCRC32:true});
    const manifest=parse(entries.get('manifest.json'));
    keys(manifest,['format','version','project','original']);
    check(manifest.format==='Pdf4Agent'&&manifest.version===1);
    const project=entries.get('project.json'),pdf=entries.get('original.pdf');
    await verify(project,manifest.project);
    if(pdf)await verify(pdf,manifest.original);
    else check(manifest.original===null);
    report(.22);
    const data=parse(project);
    keys(data,['from','to','ocrEnabled','bilingual','library','name','main','other']);
    const config=configuration(data);
    const {main,other}=data;
    check(obj(main)&&(other===null||obj(other)));
    check(!other||(pdf&&main.preserve!==other.preserve&&main.pages.length===other.pages.length));
    check(pdf?checkedName(data.name):data.name===null&&!main.preserve);
    const original=pdf?new File([pdf],data.name,{type:'application/pdf'}):null;
    let layout;
    if(main.preserve||other?.preserve){
      layout=await readLayout(original,{source:config.from,ocr:false,signal,onProgress:f=>report(.22+.7*f)});
    }else if(pdf){
      const {pageCount}=await globalThis.PDFTools.inspectPDF(pdf);
      check(main.pages.length===pageCount);
    }
    report(.93);
    const state={...config,...restoreMode(main,layout),file:original,other:other?restoreMode(other,layout):null};
    report(1);
    return state;
  }catch(error){fail(error,signal);}
}
