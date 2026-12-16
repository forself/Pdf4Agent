// Recovery is scoped to this installation, including when multiple extracted
// directories share a file: origin. Never persist a folder name or file path.
const name='Pdf4Agent-translation-recovery';
const stores=['metadata','snapshots'];
const limit=96*1024*1024+8192; // v1 ZIP plus authenticated envelope
const aborted=()=>new DOMException('Recovery disabled','AbortError');
const validBytes=b=>b instanceof Uint8Array&&b.length>0&&b.length<=limit;
async function installation(){
  const path=new TextEncoder().encode(new URL('.',location.href).href);
  const digest=await crypto.subtle.digest('SHA-256',path);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

export function createRecoveryStore(allowed){
  const active=new Set();
  let closed=false,scope,db,opening,cancelOpen;
  function check(){
    if(closed||globalThis.Pdf4AgentPrivacy?.sensitive||!allowed())throw aborted();
  }
  function close(){
    closed=true;
    cancelOpen?.();
    for(const tx of active){
      try{tx.abort();}catch{} // May already have committed.
    }
    db?.close();
  }
  function connect(){
    check();
    if(db)return db;
    if(opening)return opening;
    opening=new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,1);
      let stopped=false;
      const fail=error=>{stopped=true;reject(error);};
      cancelOpen=()=>fail(aborted());
      request.onblocked=()=>fail(new Error('Recovery database blocked'));
      request.onerror=()=>fail(request.error);
      request.onupgradeneeded=()=>{
        try{
          if(stopped)throw aborted();
          check();
          for(const store of stores)request.result.createObjectStore(store);
        }catch(error){request.transaction.abort();fail(error);}
      };
      request.onsuccess=()=>{
        const connection=request.result;
        try{
          if(stopped)throw aborted();
          check();
          db=connection;
          connection.onversionchange=connection.onclose=()=>{
            connection.close();
            if(db===connection)db=null;
          };
          resolve(connection);
        }catch(error){connection.close();fail(error);}
      };
    }).finally(()=>{opening=cancelOpen=null;});
    return opening;
  }

  async function run(action,id,expected,entry){
    check();
    if(action!=='list'&&(typeof id!=='string'||!id.length||id.length>128))throw new TypeError('Recovery ID');
    let copy,encrypted;
    if(action==='put'){
      encrypted=entry.encrypted;
      if(typeof encrypted!=='boolean'||!validBytes(entry.bytes))throw new TypeError('Recovery data');
      // Own exactly this view, excluding unrelated bytes in the backing buffer.
      copy=new Uint8Array(entry.bytes);
    }
    const folder=await (scope??=installation());
    const connection=await connect();
    check();
    const writing=action==='put'||action==='remove';
    return new Promise((resolve,reject)=>{
      const tx=connection.transaction(action==='list'?['metadata']:stores,
        writing?'readwrite':'readonly',writing?{durability:'strict'}:undefined);
      active.add(tx);
      let result;
      tx.onabort=()=>{active.delete(tx);reject(tx.error||aborted());};
      tx.oncomplete=()=>{
        active.delete(tx);
        try{check();resolve(result);}catch(error){reject(error);}
      };
      const guarded=fn=>()=>{
        try{check();fn();}
        catch(error){tx.abort();reject(error);}
      };
      const metadata=tx.objectStore('metadata');
      if(action==='list'){
        // Array keys sort after string IDs. No payload is read for this list.
        const request=metadata.getAll(IDBKeyRange.bound([folder],[folder,[]]));
        request.onsuccess=guarded(()=>{result=request.result.sort((a,b)=>b.updated-a.updated);});
        return;
      }
      const snapshots=tx.objectStore('snapshots'),key=[folder,id];
      const first=metadata.get(key);
      // Recheck after waiting for other tabs. Keep metadata and bytes in one
      // transaction so a quota error cannot destroy the previous snapshot.
      first.onsuccess=guarded(()=>{
        // A stale tab must never overwrite or delete a newer, possibly locked
        // copy. A null expected timestamp requires a brand-new record.
        const previous=first.result?.updated??null;
        if(expected!==undefined&&previous!==expected)throw Error('conflict');
        if(action==='get'){
          if(!first.result){result=null;return;}
          const request=snapshots.get(key);
          request.onsuccess=guarded(()=>{
            if(!validBytes(request.result))throw new TypeError('Recovery data');
            result={...first.result,bytes:request.result};
          });
        }else if(action==='put'){
          result={id,updated:Math.max(Date.now(),(previous??0)+1),encrypted};
          metadata.put(result,key);
          snapshots.put(copy,key).onsuccess=guarded(()=>{});
        }else{
          metadata.delete(key);
          snapshots.delete(key).onsuccess=guarded(()=>{});
        }
      });
    });
  }
  return {
    list:()=>run('list'),
    get:id=>run('get',id),
    put:entry=>run('put',entry?.id,entry?.expected,entry),
    remove:(id,expected)=>run('remove',id,expected),
    close
  };
}
