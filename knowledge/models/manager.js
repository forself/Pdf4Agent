/*! Model4Agent | MIT | No network or persisted document text. */
(() => {
  'use strict';
  const freeze = v => {
    if (v && typeof v === 'object') {
      Object.values(v).forEach(freeze);
      Object.freeze(v);
    }
    return v;
  };
  const pins = freeze(globalThis.Model4AgentCatalog);
  const catalog = freeze(pins.map(({chunks,blockSize,worker,wasm,weights,tokenizer,...entry}) => entry));
  const sessions = new Map(), listeners = new Set();
  const active = kind => sessions.get(kind)?.ready ? sessions.get(kind).entry : null;
  const notify = (state,entry) => {
    for (const fn of listeners) {
      try { fn({state,kind:entry.kind,entry}); } catch { /* a consumer must not keep workers alive */ }
    }
  };
  const abort = () => new DOMException('已取消模型操作。','AbortError');
  const invalid = () => Error('無法核對模型包。請選擇清單內的原始 ZIP，確認下載完整且未經修改。');
  const assertLive = job => {
    if (sessions.get(job.entry.kind) !== job) throw abort();
  };
  function dispose(job,error = abort()) {
    if (!job || sessions.get(job.entry.kind) !== job) return;
    sessions.delete(job.entry.kind);
    clearTimeout(job.timer);
    job.worker?.terminate();
    if (job.url) URL.revokeObjectURL(job.url);
    job.reject?.(error);
    if (job.ready) notify('unload',job.entry);
  }
  function unload(kind) {
    if (kind === undefined) [...sessions.values()].forEach(job=>dispose(job));
    else dispose(sessions.get(kind));
  }
  const digest = async buf => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),
    n=>n.toString(16).padStart(2,'0')).join('');
  function identify(file, {kind,id}={}) {
    if (!(file instanceof Blob)) throw invalid();
    const matching = catalog.filter(m => (!kind || m.kind === kind) && (!id || m.id === id) && m.bytes === file.size);
    if (matching.length !== 1) throw invalid();
    return matching[0];
  }
  // Only verified load messages may enter this adapter.
  const assets=/* BEGIN TEXT GPU */{"qwen":{"path":"qwen-accelerator.js","integrity":"sha256-EOLnc4ANn6B21Thma/jt+9YpPqz7k2hgt8I1NhzFVRM=","hashes":["a0db1e267566361dbad29ae684461e2fc6341768aced1983077970b6ea39c0b7"]},"semantic":{"path":"semantic-accelerator.js","integrity":"sha256-gVCZxN5yp/Z1sT0MrK2DGzg0tDSfpTI/aRuwRkPlKPA=","hashes":["f4e99ea8141ba550cf6b653848b2f50b1bbf17bb6211d75f29c9ffca40b42463","ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec"]}}/* END TEXT GPU */;
  const scriptURL=globalThis.document?.currentScript?.src;
  const pendingAssets=new Map();
  // A script load error is opaque (network, HTTP, CSP or SRI). Only retry
  // the identical pinned URL. Never evaluate a response without verification.
  const resourceError=reason=>Object.assign(Error('Acceleration resources unavailable'),{reason});
  function gpuResources(group) {
    if(pendingAssets.has(group))return pendingAssets.get(group);
    const pin=assets[group];
    const task=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      let settled=false;
      const done=()=>{settled=true;script.remove();script.onload=script.onerror=null;clearTimeout(timer)};
      const fail=reason=>{if(!settled){done();reject(resourceError(reason))}};
      const timer=setTimeout(()=>fail('gpu-resource-timeout'),45000);
      const url=new URL(pin.path,scriptURL||document.baseURI);
      if(url.origin!==location.origin||url.protocol!==location.protocol)return fail('gpu-origin');
      script.src=url.href;
      if(url.protocol!=='file:')script.integrity=pin.integrity;
      script.onerror=()=>fail('gpu-resource');
      script.onload=async()=>{
        if(settled)return;
        const encoded=script.m4aParts;
        delete script.m4aParts;
        done();
        try{
          if(encoded?.length!==pin.hashes.length)throw Error();
          const parts=await Promise.all(encoded.map(async (data,i)=>{
            const compressed=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
            const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
            const bytes=await new Response(stream).arrayBuffer();
            if(await digest(bytes)!==pin.hashes[i])throw Error();
            return new Blob([bytes],{type:i?'application/wasm':'text/javascript'});
          }));
          resolve(parts);
        }catch{reject(resourceError('gpu-integrity'))}
      };
      document.head.append(script);
    }).catch(e=>{pendingAssets.delete(group);throw e});
    pendingAssets.set(group,task);
    return task;
  }
  // Only public, fixed stage codes may cross the worker boundary.
  const knownStages=new Set(['gpu-adapter','unsupported','gpu-device','gpu-worker','gpu-lost',
    'gpu-validation','gpu-session','gpu-no-dispatch']);
  class RoutedWorker {
    constructor(job,options) {
      this.job=job;
      this.choice=options.backend || 'auto';
      this.actual='loading';
      this.reason='';
    }
    get state(){return Object.freeze({requested:this.choice,backend:this.actual,reason:this.reason,...(this.detail?{detail:this.detail}:{}),...(this.retried?{resourceRetried:true}:{})})}
    postMessage(msg){
      if(this.closed)return;
      if(msg.type==='load'){
        this.load=msg;
        this.start().catch(()=>this.cpu('gpu-init'));
      } else {
        // Snapshot mutable arrays before a GPU retry can observe caller edits.
        this.pending=msg.texts?{...msg,texts:msg.texts.slice()}:msg;
        if(this.initialized)this.send(this.pending);
      }
    }
    async start(){
      if(this.choice==='cpu')return this.cpu('requested');
      const llm=this.job.entry.kind==='llm';
      // With the original int8 packs, each short input crosses the device
      // boundary hundreds of times. Avoid this path unless explicitly selected.
      if(!llm && this.choice==='auto')return this.cpu('int8-cpu');
      if(!navigator.gpu || !globalThis.DecompressionStream)return this.cpu('unsupported');
      this.arm(15000,'gpu-adapter-timeout');
      let adapter;
      try{adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})}
      catch{return this.cpu('gpu-adapter')}
      if(this.closed||this.actual!=='loading')return;
      if(!adapter||adapter.info?.isFallbackAdapter)return this.cpu('unsupported');
      if(llm&&!adapter.features.has('shader-f16'))return this.cpu('shader-f16');
      // Network time must not consume the worker's initialization budget.
      // Share both attempts across jobs but keep cancellation per consumer.
      this.arm(60000,'gpu-resource-timeout');
      const group=llm?'qwen':'semantic';
      let parts;
      while(!this.closed&&this.actual==='loading'){
        try{parts=await gpuResources(group);break}
        catch(error){
          if(this.closed||this.actual!=='loading')return;
          const reason=error?.reason;
          if(reason!=='gpu-resource'||this.retried||!['https:','http:'].includes(location.protocol))
            return this.cpu(['gpu-resource','gpu-resource-timeout','gpu-integrity','gpu-origin'].includes(reason)?reason:'gpu-resource');
          this.retried=true;
          // Give a connection reset time to settle. Re-check liveness after waiting.
          await new Promise(resolve=>setTimeout(resolve,350));
        }
      }
      if(this.closed||this.actual!=='loading')return;
      const [worker,wasm]=parts;
      this.arm(60000,'gpu-init-timeout');
      try{
        this.url=URL.createObjectURL(worker);
        this.actual='webgpu';
        this.spawn(this.url,wasm?{...this.load,wasm}:this.load);
      }catch{this.cpu('gpu-worker')}
    }
    arm(ms,code){
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>this.cpu(code),ms);
    }
    cpu(reason){
      if(this.closed||this.actual==='cpu')return;
      clearTimeout(this.timer);
      this.stop();
      this.actual='cpu';this.reason=reason;
      // The input stays in this session only. No token from a failed GPU
      // answer may be concatenated with the retry's cumulative response.
      if(this.partial){
        this.partial=false;
        try{this.onmessage({data:{type:'text',answer:''}})}catch{/* UI callbacks cannot prevent a retry. */}
      }
      if(this.closed)return;
      try{this.spawn(this.job.url,this.load)}
      catch{this.onerror()}
    }
    spawn(url,msg){
      const worker=this.worker=new Worker(url,{name:'Model4Agent-'+this.job.entry.id+'-'+this.actual});
      const live=()=>!this.closed && this.worker===worker;
      const fail=(code='gpu-worker')=>{
        if(!live())return;
        if(this.actual==='webgpu'){
          if(this.initialized&&knownStages.has(code))this.detail=code;
          return this.cpu(this.initialized?'gpu-run':code);
        }
        this.onerror();
      };
      worker.onerror=worker.onmessageerror=()=>fail();
      worker.onmessage=({data})=>{
        if(!live())return;
        if(data?.type==='ready'&&!this.initialized){
          this.initialized=true;
          clearTimeout(this.timer);
          if(!this.job.ready)return this.onmessage({data});
          notify('backend',this.job.entry);
          if(live()&&this.pending)this.send(this.pending);
          return;
        }
        if(!this.initialized||!this.pending){
          const reason=knownStages.has(data?.reason)?data.reason:'gpu-init';
          return fail(reason);
        }
        if(data?.type==='text'&&this.pending.type==='generate'){
          this.partial=true;
          if(this.actual==='webgpu')this.arm(60000,'gpu-timeout');
          this.onmessage({data});return;
        }
        if(data?.type!=='done')return fail(knownStages.has(data?.reason)?data.reason:'gpu-run');
        const {type,texts}=this.pending;
        if(type==='generate'?typeof data.answer!=='string':
          (!Array.isArray(data.result)||data.result.length!==texts.length||!data.result.every(v=>
          type==='rank'?Number.isFinite(v):Array.isArray(v)&&v.length===384&&v.every(Number.isFinite))))return fail();
        clearTimeout(this.timer);
        this.pending=null;this.partial=false;
        this.onmessage({data});
      };
      worker.postMessage(msg);
    }
    send(msg){
      if(this.actual==='webgpu')this.arm(120000,'gpu-timeout');
      try{this.worker.postMessage(msg)}
      catch{if(this.actual==='webgpu')this.cpu('gpu-run');else this.onerror()}
    }
    stop(){
      this.initialized=false;
      this.worker?.terminate();this.worker=null;
      if(this.url)URL.revokeObjectURL(this.url);
      this.url=null;
    }
    terminate(){
      this.closed=true;
      clearTimeout(this.timer);
      this.stop();this.load=this.pending=null;
    }
  }
  const backend=kind=>sessions.get(kind)?.worker?.state??null;

  function request(job,payload,token) {
    assertLive(job);
    if (job.reject) throw Error('模型使用中，請稍後再試。');
    return new Promise((resolve,reject)=>{
      job.timer=setTimeout(()=>dispose(job,Error('本機推論逾時，請縮短問題或改用較小模型。')),300000);
      Object.assign(job,{resolve,reject,token});
      try { job.worker.postMessage(payload); }
      catch { dispose(job,Error('無法傳送資料到本機模型。')); }
    });
  }
  async function load(file,options={}) {
    if(!['cpu','auto','gpu',undefined].includes(options.backend))throw Error('無效的運算模式。');
    const entry = identify(file,options);
    const {kind} = entry;
    const pin = pins.find(p=>p.id === entry.id);
    if (!globalThis.crypto?.subtle || !globalThis.WebAssembly || !globalThis.Worker)
      throw Error('需要支援 WebAssembly、Worker 及 Web Crypto 的瀏覽器。');
    unload(kind);
    const job={entry,ready:false};
    sessions.set(kind,job);
    function progress(phase,percent) {
      assertLive(job);
      options.onProgress?.({phase,percent});
      assertLive(job);
    }
    try {
      progress('核對離線包',0);
      // Every byte, including the directory, must match the release before starting a worker.
      for (const [i,expected] of pin.chunks.entries()) {
        const buf=await file.slice(i*pin.blockSize,(i+1)*pin.blockSize).arrayBuffer();
        if (await digest(buf) !== expected) throw invalid();
        progress('核對離線包',Math.round(80*(i+1)/pin.chunks.length));
      }
      progress('載入本機推論引擎',83);
      const worker=await file.slice(...pin.worker).arrayBuffer();
      const wasm=await file.slice(...pin.wasm).arrayBuffer();
      if (await digest(worker)!==pin.workerSHA || await digest(wasm)!==pin.wasmSHA) throw invalid();
      progress('初始化模型',91);
      job.url = URL.createObjectURL(new Blob([worker],{type:'text/javascript'}));
      job.worker = new RoutedWorker(job,options);
      const fail=()=>dispose(job,Error(job.ready?'本機推論失敗，請縮短輸入後重新載入。':
        '模型初始化失敗。請確認可用記憶體、WebAssembly SIMD 及瀏覽器版本。'));
      job.worker.onerror=job.worker.onmessageerror=fail;
      job.worker.onmessage=({data})=>{
        if (sessions.get(kind)!==job || !job.resolve) return;
        if (data.type==='text') return job.token?.(data.answer);
        if (data.type!==(job.ready?'done':'ready')) return fail();
        const finish=job.resolve;
        clearTimeout(job.timer);
        job.resolve=job.reject=job.token=null;
        finish(data.result ?? data.answer);
      };
      await request(job,{type:'load',wasm:new Blob([wasm],{type:'application/wasm'}),
        model:file.slice(...pin.weights),tokenizer:pin.tokenizer?file.slice(...pin.tokenizer):undefined});
      job.ready=true;
      progress('模型已就緒',100);
      notify('ready',entry);
      return entry;
    } catch(error) {
      dispose(job,error);
      throw error;
    }
  }
  async function run(kind,payload,{onProgress,onToken}={}) {
    const job=sessions.get(kind);
    if (!job?.ready) throw Error('請先載入對應的模型 ZIP。');
    const phase={llm:'根據原文生成回答',embedding:'計算語意向量',reranker:'重新排列段落'}[kind];
    onProgress?.({phase,percent:0});
    const result=await request(job,payload,onToken);
    assertLive(job);
    onProgress?.({phase:'推論完成',percent:100});
    return result;
  }
  function generate({prompt,system=''},options) {
    if (typeof system!=='string'||typeof prompt!=='string'||!prompt.trim()||system.length+prompt.length>2500)
      throw Error('請輸入問題，系統指令與問題合計最多 2,500 字元。');
    return run('llm',{type:'generate',prompt,system},options);
  }
  function semantic(kind,texts,query,options) {
    const valid=t=>typeof t==='string' && t.length<=8192 && t.trim();
    if (!Array.isArray(texts)||!texts.length||texts.length>128||!texts.every(valid)||
      (kind==='reranker'&&!valid(query))) throw Error('每次可比較 1 至 128 段文字，每段最多 8,192 字元。');
    return run(kind,{type:kind==='embedding'?'embed':'rank',texts,query},options);
  }
  addEventListener('pagehide',()=>unload());
  globalThis.Model4Agent=Object.freeze({
    version:'1.7.2',catalog,identify,active,backend,load,unload,generate,
    embed:(texts,options)=>semantic('embedding',texts,undefined,options),
    rank:(query,texts,options)=>semantic('reranker',texts,query,options),
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
  });
})();
