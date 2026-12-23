// node tests/translation-protection-ui.mjs [chrome|msedge] [extracted root or HTTPS URL]
// Exercise real downloads, fresh tabs after a renderer crash, and the stored
// snapshot itself. Only generated text and test-only passwords are used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createDecipheriv,pbkdf2Sync} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {downloadBytes} from './translation-download.mjs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import JSZip from 'jszip';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const repo=fileURLToPath(new URL('../',import.meta.url));
const arg=process.argv[3]||repo,hosted=arg.startsWith('https://'),root=hosted?null:path.resolve(arg);
const out=path.join(repo,'output/pdf/protection-'+channel);
await mkdir(out,{recursive:true});
const database='Pdf4Agent-translation-recovery';
const draft='試譯草稿 73519',edited=draft+'\n校對進度「原稿」',final=edited+' 訂正';
const first='春風+Tablet.5078',second='重設.試譯+0426',wrong='Wrong-key-1001';

function noPlaintext(data){
  for(const secret of [draft,first,second,wrong]){
    for(const encoding of ['utf8','utf16le'])assert.ok(!data.includes(Buffer.from(secret,encoding)),'Plaintext leak');
  }
}

// Independently verify both the GCM tag and the archived state in Node.
async function checkProject(data,source,password){
  if(password){
    noPlaintext(data);
    assert.equal(data.subarray(0,8).toString(),'P4A-ENC\x01');
    const key=pbkdf2Sync(password,data.subarray(8,24),600000,32,'sha256');
    const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(24,36));
    cipher.setAAD(data.subarray(0,36));cipher.setAuthTag(data.subarray(-16));
    data=Buffer.concat([cipher.update(data.subarray(36,-16)),cipher.final()]);
  }
  const zip=await JSZip.loadAsync(data,{checkCRC32:true});
  const json=JSON.parse(await zip.file('project.json').async('string'));
  assert.equal(json.main.pages[0].source,source);
}

async function inspectStore(name){
  const request=r=>new Promise((resolve,reject)=>{
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  if(!(await indexedDB.databases()).some(db=>db.name===name))return null;
  const db=await request(indexedDB.open(name));
  try{
    const stores=Array.from(db.objectStoreNames);
    const tx=db.transaction(stores,'readonly');
    const meta=tx.objectStore('metadata'),data=tx.objectStore('snapshots');
    const [keys,other,items,records]=await Promise.all([meta.getAllKeys(),data.getAllKeys(),meta.getAll(),data.getAll()].map(request));
    if(records.some(bytes=>!(bytes instanceof Uint8Array)))throw Error('Unexpected stored type');
    return {stores,keys,other,items,bytes:records.map(v=>Array.from(v))};
  }finally{db.close();}
}

// Observe, without blocking, any attempt to open/read/write recovery data.
function audit(name){
  window.recoveryAccess=[];
  for(const key of ['open','deleteDatabase']){
    const fn=IDBFactory.prototype[key];
    IDBFactory.prototype[key]=function(db,...args){
      if(db===name)window.recoveryAccess.push(key);
      return fn.call(this,db,...args);
    };
  }
  const tx=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args){
    if(this.name===name)window.recoveryAccess.push('transaction');
    return tx.apply(this,args);
  };
}

async function test(browser,url,offline){
  const tag=hosted?'hosted':offline?'390':'1440',issues=[];
  const context=await browser.newContext({viewport:offline?{width:390,height:844}:{width:1440,height:1000},
    offline,isMobile:offline,hasTouch:offline,locale:'zh-TW',serviceWorkers:'block'});
  let p,cdp,active;
  context.setDefaultNavigationTimeout(90000);
  const loc=s=>p.locator(s),press=s=>offline?loc(s).tap():loc(s).click();
  const button=k=>'[data-mt="'+k+'"]:visible',action=k=>press(button(k));
  const fill=(id,v)=>loc('#mt'+id).fill(v),source=()=>loc('#mtSource').inputValue();
  const state=s=>loc('#mtAutoState[data-state="'+s+'"]').waitFor({state:'attached'});
  const shot=k=>p.screenshot({path:path.join(out,tag+'-'+k+'.png')});
  const pass=info=>console.log('PASS',channel,tag,info);
  async function ready(){
    await loc('#mtProgress[hidden]').waitFor({state:'attached'});
    assert.equal(await loc('#mtStatus.mt-error').count(),0,await loc('#mtStatus').textContent());
    assert.ok(await loc('#translationDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Horizontal overflow');
  }
  async function task(k){await action(k);await ready();}
  async function open(sensitive=false){
    active=false;p=await context.newPage();
    cdp=await context.newCDPSession(p);
    if(offline)await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    if(sensitive)await p.addInitScript(audit,database);
    p.on('pageerror',e=>issues.push(e.message));
    p.on('websocket',()=>issues.push('WebSocket'));
    await p.route(/^https?:/,route=>{
      const r=route.request();
      if(!offline&&r.method()==='GET'&&r.url().startsWith(url)&&
        ![draft,first,second,wrong].some(secret=>r.url().includes(encodeURIComponent(secret))))return route.continue();
      if(!hosted||active)issues.push(r.method());
      return route.abort();
    });
    await p.goto(url+(sensitive?'?sensitive=1':''));
    if(sensitive)await loc('html[data-privacy-gate=open]').waitFor();
    await loc('#toolGrid [data-tool]').first().waitFor();
    await press('#translateOpen');active=true;
    await p.locator('#translationDialog[open]').waitFor();
    await ready();assert.equal(await source(),'');
    await state(sensitive?'sensitive':'off');
  }
  async function crash(){
    const stopped=p.waitForEvent('crash');
    cdp.send('Page.crash').catch(()=>{}); // Target closes before CDP can acknowledge.
    await stopped;await p.close();
  }
  async function choose(buffer){
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),action('openProject')]);
    await picker.setFiles({name:'proof.p4a',mimeType:'application/octet-stream',buffer});
  }
  async function download(name){
    const [file]=await Promise.all([p.waitForEvent('download'),action('saveProject')]);
    assert.match(file.suggestedFilename(),/\.p4a$/i);
    const data=await downloadBytes(file);
    if(name)await writeFile(path.join(out,tag+'-'+name+'.p4a'),data);
    await ready();return data;
  }
  async function snapshot(text,password){
    const record=await p.evaluate(inspectStore,database);
    noPlaintext(Buffer.from(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))));
    if(!record){assert.equal(text,undefined);return;}
    const {stores,keys,other,items,bytes}=record;
    assert.deepEqual(stores,['metadata','snapshots']);
    assert.deepEqual(keys,other);
    assert.equal(bytes.length,text===undefined?0:1);
    noPlaintext(Buffer.from(JSON.stringify({keys,items})));
    if(!bytes.length)return;
    const [meta]=items;
    assert.deepEqual(Object.keys(meta).sort(),['encrypted','id','updated']);
    assert.equal(meta.encrypted,!!password);
    assert.equal(meta.id,keys[0][1]);
    const data=Buffer.from(bytes[0]);
    await checkProject(data,text,password);
    return data;
  }
  async function enable(){
    const checkbox=loc('#mtAutosaveInput');
    assert.ok(!await checkbox.isChecked());
    assert.ok(await checkbox.evaluate(e=>!!e.closest('[data-bricks-mounted=Checkbox]')));
    await press('label:has(#mtAutosaveInput)');
    await state('ready');assert.ok(await checkbox.isChecked());
  }
  async function recover(){
    await task('recovery');
    await loc(button('restoreDraft')).waitFor();
    await shot('recovery');
    await action('restoreDraft');
  }
  async function protect(password,confirm=password){
    await task('protection');
    assert.equal(await loc('#mtPassword').getAttribute('type'),'password');
    assert.ok(await loc('#mtPassword').evaluate(e=>!!e.closest('[data-bricks-mounted=TextInput]')));
    assert.equal(await loc('#mtPassword').inputValue(),'');
    assert.equal(await loc('#mtConfirmPassword').inputValue(),'');
    await fill('Password',password);await fill('ConfirmPassword',confirm);
    await shot('protect');
    await action('applyPassword');
    if(password!==confirm||password.length<8){
      await loc('#mtPasswordError').waitFor();
      await task('cancelPassword');
    }else{
      await loc('#mtPassword').waitFor({state:'hidden'});await ready();
    }
  }
  async function unlock(password,invalid=false){
    await loc('#mtPassword').waitFor();
    assert.equal(await loc('#mtPassword').inputValue(),'');
    await fill('Password',password);await action('unlockProject');
    if(invalid){
      await loc('#mtPasswordError').waitFor();await shot('invalid');
    }else{
      await loc('#mtPassword').waitFor({state:'hidden'});await ready();
    }
  }
  async function sensitive(encrypted){
    await open(true);
    assert.equal(await loc('#mtAutosaveInput').count(),0);
    assert.equal(await loc(button('recovery')).count(),0);
    await choose(encrypted);await unlock(second);
    assert.equal(await source(),final);
    await fill('Source',edited);
    await state('sensitive');await shot('sensitive');
    await checkProject(await download(),edited,second);
    // Let the normal debounce period elapse while editing a sensitive file.
    await p.waitForTimeout(1250);
    await action('close');await loc('#translationDialog').waitFor({state:'hidden'});
    assert.deepEqual(await p.evaluate(()=>window.recoveryAccess),[]);
    await p.close();
    pass('offline sensitive with existing draft, zero recovery database access, manual encrypted export');
  }
  try{
    await open();
    await fill('Source',draft);
    const plain=await download('plain');
    await checkProject(plain,draft);await snapshot();
    await enable();
    await snapshot(draft);
    await fill('Source',edited);await state('ready');
    await snapshot(edited);
    await crash();await open();await recover();await state('ready');
    assert.equal(await source(),edited);
    pass('legacy ZIP, explicit opt-in, autosave latest edit, renderer crash and plain recovery');

    await protect('short');await protect(first,wrong);
    assert.equal(await source(),edited);await snapshot(edited);
    // Simulate a full disk after metadata is written. No false "encrypted"
    // state and no half-written recovery record may escape the transaction.
    await p.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='snapshots'){
          IDBObjectStore.prototype.put=put;
          throw new DOMException('Full','QuotaExceededError');
        }
        return put.apply(this,args);
      };
    });
    await task('protection');await fill('Password',first);await fill('ConfirmPassword',first);
    await action('applyPassword');await loc('#mtPasswordError').waitFor();
    await task('cancelPassword');await state('error');
    assert.equal(await loc(button('protection')).getAttribute('aria-pressed'),'false');
    await snapshot(edited);
    pass('quota failure leaves previous copy intact and does not claim encryption');
    await protect(first);await state('ready');
    const initial=await snapshot(edited,first);
    await protect(second);await state('ready');
    const revised=await snapshot(edited,second);
    assert.ok(!initial.subarray(8,24).equals(revised.subarray(8,24)),'Password change needs fresh salt');
    await fill('Source',final);await state('ready');
    const autosaved=await snapshot(final,second);
    const encrypted=await download('protected');
    await checkProject(encrypted,final,second);
    assert.ok(!autosaved.subarray(24,36).equals(encrypted.subarray(24,36)),'Repeated GCM IV');
    await shot('encrypted');
    pass('mismatch, protect, change password, independent GCM + ZIP readback, no plaintext snapshot');

    await crash();
    if(offline)await sensitive(encrypted);
    await open();assert.ok((await snapshot(final,second)).equals(autosaved));
    await recover();await unlock(first,true);
    assert.equal(await source(),'');
    await unlock(second);await state('ready');
    assert.equal(await source(),final);
    assert.ok(await loc('#mtAutosaveInput').isChecked());
    await shot('restored');
    await fill('Source',edited);await state('ready');await snapshot(edited,second);
    await checkProject(await download(),edited,second);
    pass('encrypted renderer-crash recovery, old key rejected, autosave and export remain protected');

    await task('protection');await task('removePassword');await task('cancelPassword');
    await snapshot(edited,second);
    await task('protection');await task('removePassword');await task('confirmRemoval');
    await state('off');await snapshot();await checkProject(await download(),edited);
    await choose(encrypted);await task('cancelPassword');
    assert.equal(await source(),edited);
    const tampered=Buffer.from(encrypted);
    tampered[tampered.length-1]^=1;
    await choose(tampered);await unlock(second,true);await task('cancelPassword');
    assert.equal(await source(),edited);
    await choose(encrypted);await unlock(wrong,true);
    assert.equal(await source(),edited);
    await unlock(second);await task('cancelProject');
    assert.equal(await source(),edited);
    await choose(encrypted);await unlock(second);await task('replaceProject');
    assert.equal(await source(),final);
    await checkProject(await download(),final,second);await state('off');await snapshot();
    pass('explicit removal, cancel, tamper, wrong password, cancel replacement, reopen and re-save');

    await choose(plain);await task('replaceProject');assert.equal(await source(),draft);
    await enable();await snapshot(draft);
    await press('label:has(#mtAutosaveInput)');await state('off');await snapshot();
    await fill('Source',edited);await enable();await snapshot(edited);
    const older=p;
    await open();await recover();await state('ready');
    await protect(first);await state('ready');await snapshot(edited,first);
    const newer=p;p=older;
    await fill('Source',final);await state('conflict');await snapshot(edited,first);
    assert.ok(!await loc('#mtAutosaveInput').isChecked());
    await action('close');await p.close();p=newer;
    pass('stale tab cannot overwrite an encrypted copy with plaintext');
    await action('close');await p.close();await open();
    await task('recovery');await task('deleteDraft');await task('confirmDelete');
    await snapshot();
    assert.deepEqual(issues,[]);
    pass('opt-out, re-enable, delete retained draft, empty database, no document requests or browser errors');
  }catch(error){
    if(p&&!p.isClosed()){
      await shot('failure').catch(()=>{});
      console.error(channel,tag,issues,await loc('#mtStatus,#mtPasswordError,#mtAutoState').allTextContents().catch(()=>[]));
    }
    throw error;
  }finally{await context.close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,arg,false);
  else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    const runs=await Promise.allSettled([test(browser,site,false),
      test(browser,pathToFileURL(path.join(root,'index.html')).href,true)]);
    for(const run of runs)if(run.status==='rejected')throw run.reason;
  }
}finally{server?.kill();await browser.close();}
