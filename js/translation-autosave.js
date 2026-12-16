import {createRecoveryStore} from './translation-recovery.js';

// One slot per document, not per origin. Writes are serialized, including
// password transitions. A stale tab cannot overwrite another tab's newer save.
export function autosaver({allowed,snapshot,archive,state,records,hasContent}){
  const store=allowed()?createRecoveryStore(allowed):null;
  let slot=null,timer,start=0,previous=[],rev=0,disposed=false,paused=false;
  let chain=Promise.resolve(),dirty=false,listing=0;
  const can=()=>!!store&&!disposed&&allowed();
  const enqueue=task=>{
    const operation=chain.then(task);
    chain=operation.catch(()=>{});
    return operation;
  };
  const paint=(...args)=>{if(!disposed)state(...args);};
  function stop(){
    clearTimeout(timer);start=0;++rev;
  }
  function signature(){
    const x=snapshot(),p=x.pages[x.index],item=x.preserve?p?.blocks[x.block]:p;
    return [x.pages,x.file,x.index,x.block,x.from,x.to,x.translated,x.preserve,x.other,
      x.history,x.library,x.ocrEnabled,x.bilingual,item?.source,item?.translation,item?.keep];
  }
  function watch(){
    if(!slot||paused||!can())return;
    const next=signature();
    if(next.every((v,i)=>v===previous[i]))return;
    previous=next;
    dirty=true;
    const now=Date.now();
    start||=now;
    clearTimeout(timer);
    timer=setTimeout(flush,Math.min(850,Math.max(0,start+5000-now)));
    paint('pending');
  }
  async function list(){
    if(!can())return;
    const n=++listing;
    try{
      const all=await store.list();
      if(can()&&n===listing)records(all.filter(row=>row.id!==slot?.id));
    }catch{
      if(can()&&n===listing&&!slot)paint('unavailable');
    }
  }
  async function write(active,protection,valid){
    if(!can()||!valid())throw Error('cancelled');
    if(!hasContent()){
      if(active.updated!=null)await store.remove(active.id,active.updated);
      active.updated=null;
      return;
    }
    // Serialization consumes all editable data synchronously before its first
    // await. A concurrent edit schedules another pass, never a mixed snapshot.
    const file=await archive(snapshot(),protection);
    if(!can()||!valid())throw Error('cancelled');
    const saved=await store.put({id:active.id,expected:active.updated,encrypted:!!protection,bytes:file.bytes});
    active.updated=saved.updated;
  }
  function done(){
    paint(slot?.updated!=null?'ready':slot?'waiting':'off',slot?.updated);
  }
  function fail(error){
    if(error?.message==='conflict'){
      // Another tab owns the new revision. Detach instead of ever writing
      // older plaintext over a newly encrypted record.
      stop();slot=null;dirty=false;list();paint('conflict');
    }else paint('error');
  }
  function flush(){
    if(!can()||paused||!slot||!dirty)return chain;
    clearTimeout(timer);start=0;dirty=false;
    const active=slot,n=rev,valid=()=>slot===active&&n===rev;
    return enqueue(async()=>{
      try{
        if(valid())await write(active,active.protection,valid);
        if(valid()&&!dirty)done();
      }catch(error){if(valid())fail(error);}
    });
  }
  function enable(protection){
    if(!can()||slot)return;
    if(!globalThis.crypto?.subtle){paint('unavailable');return;}
    const id=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    slot={id,updated:null,protection};
    previous=[];watch();flush();
  }
  // Commit a new password and the corresponding recovery copy together.
  // Removing protection also removes the automatic copy and opts out.
  async function change(protection,signal){
    if(!slot)return;
    stop();paused=true;
    const active=slot;
    const valid=()=>can()&&active===slot&&!signal?.aborted;
    try{
      await enqueue(async()=>{
        if(!valid())throw Error('cancelled');
        if(protection)await write(active,protection,valid);
        else if(active.updated!==null)await store.remove(active.id,active.updated);
        if(active!==slot||disposed)return;
        // A completed transaction wins over late cancellation.
        if(protection)active.protection=protection;
        else slot=null;
        dirty=false;previous=signature();done();
      });
    }catch(error){if(!disposed)fail(error);throw error;}
    finally{paused=false;}
  }
  function adopt(row,protection){
    stop();dirty=false;previous=[];
    slot=row&&can()?{id:row.id,updated:row.updated,protection}:null;
    if(slot)previous=signature();
    if(store){done();list();}
  }
  const onHide=()=>{if(document.hidden)flush();};
  if(store)document.addEventListener('visibilitychange',onHide);
  function close(){
    document.removeEventListener('visibilitychange',onHide);
    stop();disposed=true;slot=null;store?.close();
  }
  return {enable,change,adopt,watch,list,flush,close,enabled:()=>!!slot,
    get:row=>store.get(row.id),remove:row=>store.remove(row.id,row.updated)};
}
