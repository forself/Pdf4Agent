// Exercise a real, cold MiniLM import through the Pdf4Agent library button.
// Use --root <unpacked ZIP> for file://, with --url <site/> for HTTP(S).
// --all-models adds real mMARCO and Qwen 0.5B / 1.5B imports and answers.
// --cpu tests a disabled adapter. --recover tests a failed second GPU job.
// With a loopback site --resource interrupted simulates a failed first download.
// --resource tampered serves altered bytes on both attempts to test SRI rejection.
import assert from 'node:assert/strict';
const luid=process.env.PDF4AGENT_GPU_LUID;
if(luid&&!/^[0-9]+,[0-9]+$/.test(luid))throw Error('Invalid GPU adapter LUID');
const gpuArgs=luid?['--use-adapter-luid='+luid]:[];

import {createHash} from 'node:crypto';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';

const flag=k=>process.argv.includes(k);
const arg=(k,fallback)=>flag(k)?process.argv[process.argv.indexOf(k)+1]:fallback;
const project=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(arg('--root',project));
const url=new URL(arg('--url',pathToFileURL(path.join(root,'index.html')).href));
const offline=url.protocol==='file:';
const cpu=flag('--cpu'),recover=flag('--recover');
const resource=arg('--resource','');
if(resource){
  assert(['interrupted','tampered'].includes(resource)&&['127.0.0.1','localhost'].includes(url.hostname));
  assert(!cpu&&!recover);
}
const full=flag('--all-models');
if(full)assert(!resource&&!recover,'Run the resource and interruption tests separately.');
const runs=Number(arg('--runs',3)),widths=arg('--widths','1440,820,390').split(',').map(Number);
const channel=flag('--edge')?'msedge':'chrome';
const pack=path.resolve(arg('--pack',path.join(project,'../Model4Agent/dist/Model4Agent-MiniLM.zip')));
assert(['file:','http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash&&!url.search);
assert(!cpu||!recover,'Use --cpu and --recover in separate runs.');
assert(Number.isInteger(runs)&&runs>0&&widths.length&&widths.every(n=>Number.isInteger(n)&&n>=320));
const release=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const snapshot=JSON.parse(await readFile(path.join(root,'knowledge/models/SNAPSHOT.json'),'utf8'));
const integrity='sha256-'+createHash('sha256').update(await readFile(path.join(root,'knowledge/models/semantic-accelerator.js'))).digest('base64');
const output=path.resolve(arg('--out',path.join(project,'output','knowledge-'+channel+'-'+(offline?'file':url.hostname)
  +'-'+(resource||(cpu?'cpu':recover?'recovery':'webgpu'))+'.json')));
const report={full,product:'Pdf4Agent',version:release.version,engine:snapshot.version,commit:snapshot.commit,
  resource,host:offline?'file:':url.href,channel,runs,widths,cpu,recover,pass:false,cases:[]};
const save=()=>writeFile(output,JSON.stringify(report,null,2)+'\n');
const elapsed=start=>Math.round(performance.now()-start);

async function trial(row){
  const {width}=row,touch=width<=820;
  // A separate browser profile per trial also clears workers and the HTTP cache.
  const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files'],args:cpu?['--disable-gpu']:gpuArgs});
  try{
    const context=await browser.newContext({offline,locale:'zh-TW',serviceWorkers:'block',
      viewport:{width,height:width<=420?844:width<=820?1024:900},isMobile:touch,hasTouch:touch});
    context.setDefaultTimeout(45000);
    context.on('page',p=>p.on('pageerror',e=>row.errors.push(e.message)));
    const loads=new Map();
    const transfers=[];
    row.transfers=[];
    context.on('request',request=>{
      const u=new URL(request.url());
      if(u.pathname.endsWith('/semantic-accelerator.js')){
        row.accelerators++;
        const item={path:u.pathname.split('/').pop()};
        loads.set(request,item);
        row.transfers.push(item);
      }
      if(/^https?:$/.test(u.protocol)&&(offline||u.origin!==url.origin||request.method()!=='GET'))
        row.unexpected.push([request.method(),u.hostname]);
    });
    context.on('response',response=>{
      const item=loads.get(response.request());
      if(item)item.status=response.status();
    });
    context.on('requestfailed',request=>{
      const item=loads.get(request);
      if(item)item.failure=request.failure()?.errorText;
    });
    context.on('requestfinished',request=>{
      const item=loads.get(request);
      if(!item)return;
      item.complete=true;
      if(!offline)transfers.push((async()=>{
        const size=await request.sizes();
        item.encodedBytes=size.responseBodySize;
        const body=await (await request.response()).body();
        item.decodedBytes=body.length;
        item.matchesPackage='sha256-'+createHash('sha256').update(body).digest('base64')===integrity;
      })().catch(()=>{item.bodyUnavailable=true;}));
    });
    if(resource){
      let attempts=0;
      await context.route('**/semantic-accelerator.js*',route=>{
        attempts++;
        if(resource==='interrupted')return attempts===1?route.abort('connectionreset'):route.continue();
        return route.fulfill({status:200,contentType:'text/javascript',body:'globalThis.untrustedAcceleratorExecuted=true;'});
      });
    }
    // Observe actual completions without asking for an adapter before the first import.
    await context.addInitScript(()=>{
      window.gpuScriptIntegrity=[];
      new MutationObserver(records=>{
        for(const change of records)for(const node of change.addedNodes){
          if(node.tagName==='SCRIPT'&&node.src.includes('/semantic-accelerator.js'))window.gpuScriptIntegrity.push(node.integrity);
        }
      }).observe(document,{childList:true,subtree:true});
      window.completedEmbeddings=0;
      window.completedModels={};
      window.Worker=class extends Worker{
        constructor(src,options){
          super(src,options);
          const name=options?.name||'';
          if(name.startsWith('Model4Agent-'))this.addEventListener('message',e=>{
            if(e.data?.type==='done')window.completedModels[name]=(window.completedModels[name]||0)+1;
          });
          if(!name.endsWith('minilm-webgpu'))return;
          window.embeddingWorker=this;
          this.addEventListener('message',e=>{
            if(e.data?.type==='done'&&e.data.result?.some?.(v=>v.length===384))window.completedEmbeddings++;
          });
        }
      };
    });
    const home=await context.newPage();
    const press=locator=>touch?locator.tap():locator.click();
    const start=performance.now();
    await home.goto(url.href);
    await home.locator('#knowledgeOpen').waitFor();
    assert.equal(await home.evaluate(()=>!!globalThis.Model4Agent),false);
    const [tab]=await Promise.all([context.waitForEvent('page'),press(home.locator('#knowledgeOpen'))]);
    const el=s=>tab.locator(s);
    await el('body[data-ready=true]').waitFor();
    assert.equal(new URL(tab.url()).pathname,new URL('knowledge/index.html',url).pathname);
    assert.equal(await tab.evaluate(()=>window.opener===null&&!Model4Agent.active('embedding')),true);
    assert.equal(await tab.evaluate(()=>navigator.onLine),!offline);
    row.openMs=elapsed(start);
    const fixture=(name,text)=>({name:name+'.txt',mimeType:'text/plain',buffer:Buffer.from(text)});
    const extra=full?[fixture('invoice','本期電子發票含稅總額為新臺幣 6800 元。'),
      fixture('contract','合約規定若乙方違約，需支付新臺幣 12500 元的違約金。')]:[];
    await el('#files').setInputFiles([...extra,fixture('fruit','果園裡有芒果、鳳梨和香蕉。'),
      fixture('france','The capital city of France is Paris, on the river Seine.')]);
    await tab.waitForFunction(n=>document.querySelectorAll('#results [data-result]').length===n,2+extra.length);
    await press(el('#ask'));
    await el('#qa[open] #m4a-import').waitFor();
    assert.equal(row.accelerators,0);
    for(const [name,value] of [['select','minilm'],['compute','gpu']]){
      const selector='#m4a-'+name;
      assert.equal(await el(selector).getAttribute('data-bricks-mounted'),'Dropdown');
      await press(el(selector+' [role=combobox]'));
      await press(el(selector+' [role=option][data-value="'+value+'"]'));
    }
    const expectedBytes=await tab.evaluate(()=>Model4Agent.catalog.find(c=>c.id==='minilm').bytes);
    assert.equal((await stat(pack)).size,expectedBytes);
    const readStatus=()=>tab.evaluate(()=>Model4Agent.backend('embedding'));
    const loadStart=performance.now();
    await el('#m4a-file').setInputFiles(pack,{timeout:120000});
    await tab.waitForFunction(()=>document.querySelector('#qaStatus').dataset.state==='error'||
      (Model4Agent.active('embedding')?.id==='minilm'&&document.querySelector('#qaStatus').dataset.state==='ready'),null,{timeout:180000});
    row.loadMs=elapsed(loadStart);
    row.loaded=await readStatus();
    assert.equal(row.loaded?.requested,'gpu',await el('#qaStatus').innerText());
    const expectedCPU=cpu||resource==='tampered';
    assert.equal(row.loaded.backend,expectedCPU?'cpu':'webgpu',JSON.stringify(row.loaded));
    if(resource==='tampered'){
      assert.equal(row.loaded.reason,'gpu-resource');
      assert.equal(await tab.evaluate(()=>!!globalThis.untrustedAcceleratorExecuted),false);
    }
    if(cpu)assert.equal(row.loaded.reason,'unsupported');
    async function ask(){
      await el('#question').fill('法國首都是哪個城市？');
      const begin=performance.now();
      await press(el('#askSubmit'));
      await tab.waitForFunction(()=>['evidence','error','unsupported'].includes(document.querySelector('#qaStatus').dataset.state),
        null,{timeout:150000});
      assert.equal(await el('#qaStatus').getAttribute('data-state'),'evidence',await el('#qaStatus').innerText());
      const excerpt=await el('#citations [data-citation]').first().innerText();
      assert.match(excerpt,/france\.txt[\s\S]*Paris/);
      return {elapsedMs:elapsed(begin),device:await readStatus(),excerpt};
    }
    row.first=await ask();
    row.gpuCompletions=await tab.evaluate(()=>window.completedEmbeddings);
    row.accelerator=await tab.evaluate(async()=>{
      const gpu=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
      return gpu?{vendor:gpu.info?.vendor,architecture:gpu.info?.architecture,fallback:gpu.info?.isFallbackAdapter===true}:null;
    });
    assert.equal(row.first.device.backend,expectedCPU?'cpu':'webgpu',JSON.stringify(row.first.device));
    if(cpu)assert.equal(row.accelerators,0);
    else if(resource||offline)assert.equal(row.accelerators,resource?2:1);
    else assert([1,2].includes(row.accelerators),'An HTTP accelerator may retry only once');
    assert.equal(!!row.loaded.resourceRetried,row.accelerators===2);
    await Promise.all(transfers);
    if(resource==='interrupted')assert.match(row.transfers[0].failure,/CONNECTION_RESET/);
    if(resource==='tampered')assert(row.transfers.every(t=>t.status===200&&t.matchesPackage===false));
    if(!offline&&!expectedCPU){
      const delivery=row.transfers.at(-1);
      assert.equal(delivery.status,200);
      assert.equal(delivery.complete,true);
      assert.equal(delivery.matchesPackage,true);
    }
    row.integrity=await tab.evaluate(()=>window.gpuScriptIntegrity);
    // SRI is meaningful for HTTP and HTTPS. File mode verifies unpacked resources internally.
    if(!offline)assert.deepEqual(row.integrity,Array(row.accelerators).fill(integrity));
    if(expectedCPU)assert.equal(row.gpuCompletions,0);
    else assert(row.accelerator&&!row.accelerator.fallback&&row.gpuCompletions>0,'Expected a completed hardware embedding');
    if(full){
      const devices=await tab.evaluate(()=>Model4Agent.catalog);
      const load=async(id,backend)=>{
        const {kind,archive,bytes}=devices.find(e=>e.id===id);
        const target=path.join(path.dirname(pack),archive);
        assert.equal((await stat(target)).size,bytes);
        await press(el('#m4a-select [role=combobox]'));
        await press(el('#m4a-select [data-value="'+id+'"]'));
        const begin=performance.now();
        await el('#m4a-file').setInputFiles(target,{timeout:180000});
        await tab.waitForFunction(({id,kind})=>{
          const state=document.querySelector('#qaStatus').dataset.state;
          return state==='error'||(state==='ready'&&Model4Agent.active(kind)?.id===id);
        },{id,kind},{timeout:240000});
        const actual=await tab.evaluate(k=>Model4Agent.backend(k),kind);
        const expected=cpu?'cpu':'webgpu';
        row[id]={loadMs:elapsed(begin),actual};
        assert.equal(actual?.requested,backend,await el('#qaStatus').innerText());
        assert.equal(actual?.backend,expected,JSON.stringify(row[id]));
        return async()=>{
          row[id].device=await tab.evaluate(k=>Model4Agent.backend(k),kind);
          row[id].completions=await tab.evaluate(k=>window.completedModels[k]||0,'Model4Agent-'+id+'-'+expected);
          assert.equal(row[id].device.backend,expected);
          if(!cpu)assert(row[id].completions>0,'No GPU response from '+id);
        };
      };
      const ranked=await load('mmarco','gpu');
      row.ranked=await ask();
      await ranked();
      await press(el('#m4a-compute [role=combobox]'));
      await press(el('#m4a-compute [data-value="auto"]'));
      for(const [id,question,amount,reference] of [
        ['qwen-05','發票含稅總額是多少？','6800','invoice.txt'],
        ['qwen-15','合約的違約金是多少？','12500','contract.txt']
      ]){
        const generated=await load(id,'auto');
        await el('#question').fill(question);
        const begin=performance.now();
        await press(el('#askSubmit'));
        await tab.waitForFunction(()=>['answered','error','unsupported'].includes(document.querySelector('#qaStatus').dataset.state),
          null,{timeout:180000});
        assert.equal(await el('#qaStatus').getAttribute('data-state'),'answered',await el('#qaStatus').innerText());
        const result=row[id];
        result.answerMs=elapsed(begin);
        result.answer=await el('#answer').innerText();
        result.citation=await el('#citations [data-citation]').first().innerText();
        assert(result.answer.replace(/[\s,，]/g,'').includes(amount),result.answer);
        assert(result.citation.includes(reference));
        await generated();
        await press(el('#m4a-unload-llm'));
      }
      await press(el('#m4a-unload-reranker'));
    }
    if(recover){
      // Signal device loss only after a real GPU answer, on the next embedding.
      await tab.evaluate(()=>{
        const worker=window.embeddingWorker,send=worker.postMessage.bind(worker);
        worker.postMessage=(msg,...args)=>{
          send(msg,...args);
          if(msg.type==='embed')worker.dispatchEvent(new ErrorEvent('error',{message:'simulated device loss'}));
        };
      });
      row.retry=await ask();
      assert.equal(row.retry.device.backend,'cpu');
      assert.equal(row.retry.device.reason,'gpu-run');
      assert.equal(row.retry.excerpt,row.first.excerpt);
      assert.match(await el('.m4a-shelf').innerText(),/CPU/);
    }
    assert.equal(await tab.evaluate(()=>[document.documentElement,document.querySelector('#qa')].every(e=>e.scrollWidth<=e.clientWidth+1)),true);
    await press(el('#m4a-unload-embedding'));
    await tab.waitForFunction(()=>!Model4Agent.active('embedding')&&!Model4Agent.backend('embedding'));
    await press(el('#qaClose'));
    assert.deepEqual(row.errors,[]);
    assert.deepEqual(row.unexpected,[]);
    row.pass=true;
  }finally{await browser.close();}
}
await mkdir(path.dirname(output),{recursive:true});
for(const width of widths)for(let repeat=1;repeat<=runs;repeat++){
  const row={width,repeat,pass:false,accelerators:0,unexpected:[],errors:[]};
  report.cases.push(row);
  try{await trial(row);}catch(error){row.failure=String(error.message).slice(0,500);}
  console.log(row.pass?'PASS':'FAIL',width,repeat,row.loaded?.backend,row.first?.device?.backend,row.gpuCompletions,row.failure||'');
  await save();
}
report.pass=report.cases.every(row=>row.pass);
await save();
if(!report.pass)process.exitCode=1;
