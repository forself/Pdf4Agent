// node tests/translation-recovery.mjs [chrome|msedge] [extracted root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/translation-recovery.js')],
  bundle:true,format:'iife',write:false,globalName:'recoveryTest'}).outputFiles[0].text;

async function denied(sensitive){
  const api=globalThis.recoveryTest.createRecoveryStore(()=>sensitive);
  if(sensitive&&!globalThis.Pdf4AgentPrivacy?.sensitive)throw Error('Sensitive mode unavailable');
  const open=IDBFactory.prototype.open;
  let attempts=0;
  IDBFactory.prototype.open=function(...args){attempts++;return open.apply(this,args);};
  try{
    const record={id:'x',encrypted:false,bytes:Uint8Array.of(1)};
    const settled=await Promise.allSettled([api.list(),api.get('x'),api.put(record),api.remove('x')]);
    if(attempts||settled.some(x=>x.reason?.name!=='AbortError'))throw Error('Denied store accessed');
  }finally{api.close();IDBFactory.prototype.open=open;}
}

async function exercise(){
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const {createRecoveryStore}=globalThis.recoveryTest;
  const reject=async(promise,name)=>{
    try{await promise;}catch(e){check(e.name===name||e.message===name,'Wrong error: '+e);return;}
    throw Error('Expected '+name);
  };
  let enabled=true;
  const store=createRecoveryStore(()=>enabled);
  const id='draft';
  const record={id,encrypted:false,bytes:Uint8Array.of(0,1,2,3,4).subarray(1,4),expected:null};
  const open=IDBFactory.prototype.open,put=IDBObjectStore.prototype.put,txn=IDBDatabase.prototype.transaction;
  try{
    IDBFactory.prototype.open=()=>{throw new DOMException('Denied','SecurityError');};
    await reject(store.list(),'SecurityError');
    IDBFactory.prototype.open=open;
    check(!(await store.list()).length,'Clean context');
    await reject(store.put({...record,id:''}),'TypeError');
    await reject(store.put({...record,bytes:new Uint8Array()}),'TypeError');
    await reject(store.put({...record,bytes:new Uint8Array(97*1024*1024)}),'TypeError');
    const saved=await store.put(record);
    check(Object.keys(saved).sort().join(',')==='encrypted,id,updated','Metadata only');
    const first=await store.get(id);
    check(first.bytes.join()==='1,2,3'&&first.bytes.buffer.byteLength===3,'View boundaries');
    let names=[];
    IDBDatabase.prototype.transaction=function(stores,...args){
      names.push(...stores);return txn.call(this,stores,...args);
    };
    const list=await store.list();
    check(names.join()==='metadata'&&JSON.stringify(list)===JSON.stringify([saved]),'Lightweight list');
    names=[];
    enabled=false;
    await reject(store.get(id),'AbortError');
    await reject(store.put(record),'AbortError');
    await reject(store.remove(id),'AbortError');
    check(names.length===0,'No work while disabled');
    enabled=true;
    IDBDatabase.prototype.transaction=txn;
    const clock=Date.now;
    let next;
    try{
      Date.now=()=>first.updated-1;
      next=await store.put({id,encrypted:true,bytes:Uint8Array.of(9),expected:first.updated});
    }finally{Date.now=clock;}
    check(next.updated>first.updated,'Strictly increasing timestamp');
    await reject(store.put(record),'conflict');
    await reject(store.remove(id,first.updated),'conflict');
    await reject(store.put({...record,expected:first.updated}),'conflict');

    // Inject a failed second write after the metadata request has been queued.
    const replacement={...record,expected:next.updated};
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='snapshots')throw new DOMException('Quota','QuotaExceededError');
      return put.apply(this,args);
    };
    await reject(store.put(replacement),'QuotaExceededError');
    IDBObjectStore.prototype.put=function(...args){
      const request=put.apply(this,args);
      if(this.name==='snapshots')enabled=false;
      return request;
    };
    await reject(store.put(replacement),'AbortError');
    enabled=true;
    IDBObjectStore.prototype.put=function(...args){
      const request=put.apply(this,args);
      if(this.name==='snapshots')store.close();
      return request;
    };
    await reject(store.put(replacement),'AbortError');
    await reject(store.list(),'AbortError');
    return next.updated;
  }finally{
    IDBFactory.prototype.open=open;
    IDBObjectStore.prototype.put=put;
    IDBDatabase.prototype.transaction=txn;
    store.close();
  }
}

const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for(const offline of [true,false]){
    const context=await browser.newContext({offline,serviceWorkers:'block'});
    const url=offline?pathToFileURL(path.join(root,'index.html')).href:site;
    const errors=[];
    await context.route(/^https?:/,route=>{
      if(!offline&&route.request().method()==='GET'&&route.request().url().startsWith(site))return route.continue();
      errors.push(route.request().url());return route.abort();
    });
    async function tab(address=url){
      const page=await context.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(address);
      await page.evaluate(code);
      await page.evaluate(()=>{globalThis.recovery=globalThis.recoveryTest.createRecoveryStore(()=>true);});
      return page;
    }
    const initial=await tab();
    await initial.evaluate(denied,false);
    const expected=await initial.evaluate(exercise);
    await initial.close();
    if(offline){
      const sensitive=await tab(url+'?sensitive=1');
      await sensitive.evaluate(denied,true);
      await sensitive.close();
    }
    const other=await tab(new URL('api/catalog.json',url).href);
    assert.deepEqual(await other.evaluate(()=>recovery.list()),[]);
    await other.close();

    const [a,b]=await Promise.all([tab(),tab()]);
    for(const t of [a,b]){
      assert.deepEqual(await t.evaluate(()=>recovery.list()),[{id:'draft',updated:expected,encrypted:true}]);
      assert.equal(await t.evaluate(async()=>(await recovery.get('draft')).bytes.join()),'9');
    }
    const append=(p,id)=>p.evaluate(id=>recovery.put({id,expected:null,encrypted:false,bytes:Uint8Array.of(4)}),id);
    await Promise.all([append(a,'tab-a'),append(b,'tab-b')]);
    const compete=p=>p.evaluate(async expected=>{
      try{return await recovery.put({id:'draft',expected,encrypted:true,bytes:Uint8Array.of(8)});}
      catch(e){return e.message;}
    },expected);
    const results=await Promise.all([compete(a),compete(b)]);
    assert.equal(results.filter(x=>x==='conflict').length,1);
    const winner=results.find(x=>x.updated>expected);
    assert.ok(winner);
    assert.equal(await a.evaluate(async()=>(await recovery.list()).length),3);
    await b.evaluate(stamp=>recovery.remove('draft',stamp),winner.updated);
    assert.equal(await a.evaluate(()=>recovery.get('draft')),null);
    assert.deepEqual(await a.evaluate(async()=>(await recovery.list()).map(x=>x.id).sort()),['tab-a','tab-b']);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS',channel,offline?'file offline + sensitive':'HTTP','IndexedDB isolation, limits, reopen, metadata, concurrent edits, quota and abort rollback');
  }
}finally{server.kill();await browser.close();}
