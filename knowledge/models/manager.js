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
      job.worker = new Worker(job.url,{name:'Model4Agent-'+entry.id});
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
    version:'1.1.0',catalog,identify,active,load,unload,generate,
    embed:(texts,options)=>semantic('embedding',texts,undefined,options),
    rank:(query,texts,options)=>semantic('reranker',texts,query,options),
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
  });
})();
