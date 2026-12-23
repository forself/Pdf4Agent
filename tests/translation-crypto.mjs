// node tests/translation-crypto.mjs [chrome|msedge] [extracted root]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createDecipheriv,pbkdf2Sync} from 'node:crypto';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({stdin:{resolveDir:root,contents:[
  'export * from "./js/translation-crypto.js";',
  'export {saveProject,loadProject} from "./js/translation-project.js";'
].join('\n')},bundle:true,format:'iife',write:false,globalName:'cryptoTest'}).outputFiles[0].text;

async function exercise({password,previous}){
  const {createProtection,encryptProject,isEncryptedProject,decryptProject,saveProject,loadProject}=globalThis.cryptoTest;
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  const equal=(a,b)=>a.length===b.length&&a.every((value,i)=>value===b[i]);
  const file=bytes=>new File([bytes],'example.p4a',{type:'application/octet-stream'});
  let failures=0;
  async function reject(action,message){
    try{await action();}catch(error){
      check([error.message,error.name].includes(message),'unexpected '+error.message);
      failures++;
      return;
    }
    throw Error('Expected rejection '+message);
  }
  const source='依使用者確認的原稿\nUnpublished source. 機密';
  const draft={from:'en',to:'zh-Hant',ocrEnabled:true,bilingual:false,translated:false,preserve:false,
    index:0,block:0,pages:[{page:1,source,ocr:false}],library:[]};
  const {bytes}=await saveProject(draft);
  check(!await isEncryptedProject(file(bytes))&&!await isEncryptedProject({bytes:new Uint8Array()}),'v1 sniff');
  check((await loadProject({bytes})).pages[0].source===source,'ordinary v1 read');
  if(previous){
    const first=await decryptProject(file(Uint8Array.from(previous)),password);
    check((await loadProject(first)).pages[0].source===source,'open offline file on HTTP');
  }
  for(const invalid of ['',null,'A\0','\ud800','x'.repeat(4097)])
    await reject(()=>createProtection(invalid),'password');
  const handle=await createProtection(password);
  check(JSON.stringify(handle)==='{}'&&Object.isFrozen(handle),'opaque handle');
  await reject(()=>encryptProject(bytes,structuredClone(handle)),'password');
  const [sealed,again]=await Promise.all([encryptProject(bytes,handle),encryptProject(bytes,handle)]);
  const other=await encryptProject(bytes,await createProtection(password));
  check(sealed.length===bytes.length+52,'v1 size overhead');
  const salt=data=>data.subarray(8,24),iv=data=>data.subarray(24,36);
  check(equal(salt(sealed),salt(again))&&!equal(iv(sealed),iv(again)),'session uses fresh IV');
  check(!equal(salt(other),salt(sealed))&&!equal(iv(other),iv(sealed)),'new protection uses fresh salt');
  const text=new TextDecoder().decode(sealed);
  check([source,password,'manifest.json','project.json'].every(value=>!text.includes(value)),'exposed metadata');
  const blob=file(sealed);
  let requested=0;
  check(await isEncryptedProject({size:blob.size,slice(start,end){
    requested+=end-start;return blob.slice(start,end);
  }})&&requested===7&&await isEncryptedProject({bytes:sealed}),'encrypted prefix only');
  const opened=await decryptProject(blob,password);
  check(equal(bytes,opened.bytes)&&(await loadProject(opened)).pages[0].source===source,'decrypt v1');
  const edited=await saveProject({...draft,pages:[{...draft.pages[0],source:'改訂'}]});
  const saved=await encryptProject(edited.bytes,opened.protection);
  check(!equal(iv(saved),iv(sealed))&&equal(salt(saved),salt(sealed)),'recovered key uses fresh IV');
  const padded=new Uint8Array(saved.length+4);padded.set(saved,2);
  check(equal((await decryptProject({bytes:padded.subarray(2,-2)},password)).bytes,edited.bytes),'edited bytes');
  await reject(()=>decryptProject(blob,password.trim()),'OperationError');
  await reject(()=>decryptProject(file(bytes),password),'project');
  for(const offset of [0,7,8,24,36,sealed.length-1]){
    const changed=sealed.slice();changed[offset]^=1;
    await reject(()=>decryptProject({bytes:changed},password),offset<8?'project':'OperationError');
  }
  await reject(()=>decryptProject({bytes:sealed.subarray(0,-1)},password),'OperationError');
  await reject(()=>decryptProject({bytes:sealed.subarray(0,52)},password),'project');
  const max=96*1024*1024+4096;
  const tooLarge={size:max+53,slice(){throw Error('oversize file read');}};
  await reject(()=>isEncryptedProject(tooLarge),'limit');
  await reject(()=>decryptProject(tooLarge,password),'limit');
  await reject(()=>encryptProject(new Uint8Array(max+1),handle),'limit');
  await reject(()=>encryptProject(new Uint8Array(),handle),'limit');
  const one=await encryptProject(Uint8Array.of(90),handle);
  check(equal((await decryptProject({bytes:one},password)).bytes,[90]),'minimum payload');
  return {sealed:[...sealed],plain:[...bytes],failures};
}

// Independent reader verifies the wire format, KDF, tag length and header authentication.
function verifyEnvelope(bytes,plain,password){
  assert.equal(bytes.subarray(0,7).toString(),'P4A-ENC');
  assert.equal(bytes[7],1);
  const key=pbkdf2Sync(password,bytes.subarray(8,24),600000,32,'sha256');
  const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(24,36));
  decipher.setAAD(bytes.subarray(0,36));
  decipher.setAuthTag(bytes.subarray(-16));
  assert.deepEqual(Buffer.concat([decipher.update(bytes.subarray(36,-16)),decipher.final()]),plain);
}

const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  const password=' 離線測試🔒 パスワード e\u0301 ';
  let previous;
  for(const offline of [true,false]){
    const p=await browser.newPage({offline,serviceWorkers:'block'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,route=>{
      const req=route.request();
      if(!offline&&req.method()==='GET'&&req.url().startsWith(site))return route.continue();
      errors.push(req.resourceType());return route.abort();
    });
    await p.goto(offline?pathToFileURL(path.join(root,'index.html')).href:site);
    await p.locator('#translateOpen').click();
    await p.locator('#translationDialog[open]').waitFor();
    await p.waitForFunction(()=>globalThis.JSZip&&globalThis.PDFTools);
    await p.evaluate(code);
    const {sealed,plain,failures}=await p.evaluate(exercise,{password,previous});
    verifyEnvelope(Buffer.from(sealed),Buffer.from(plain),password);
    previous=sealed;
    assert.deepEqual(errors,[]);
    console.log('PASS',channel,offline?'file offline':'HTTP','AES-GCM, independent read, v1 draft, Unicode, fresh IV and salt, rejected',failures);
    await p.close();
  }
}finally{server.kill();await browser.close();}
