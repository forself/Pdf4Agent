/*! Model4Agent | MIT | Document assets. No model or document enters a retry. */
(() => {
  'use strict';
  if (typeof document === 'undefined' || globalThis.Model4AgentResources) return;
  const failure = reason => Object.assign(Error('Document engine unavailable'), {reason});
  function local(href) {
    const url = new URL(href, document.baseURI);
    if (!['http:','https:','file:'].includes(location.protocol) ||
        url.protocol !== location.protocol || url.origin !== location.origin ||
        url.host !== location.host || url.username || url.password) throw failure('gpu-origin');
    return url.href;
  }
  function wait(signal) {
    signal?.throwIfAborted();
    return new Promise((resolve,reject) => {
      const cancel = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort',cancel); resolve(); },350);
      signal?.addEventListener('abort',cancel,{once:true});
    });
  }
  // Only an opaque script/worker load error gets one more request. Reuse the
  // exact URL and integrity pin, never synthetic cache-busting parameters.
  async function retry(start,signal,onRetry) {
    signal?.throwIfAborted();
    try { return await start(); }
    catch (e) {
      signal?.throwIfAborted();
      if (location.protocol==='file:' || e?.reason!=='gpu-resource') throw e;
      await wait(signal);
      signal?.throwIfAborted();
      onRetry?.();
      return start();
    }
  }
  function integrity(path) {
    const hash=globalThis.Pdf4AgentPins?.hashes?.[path];
    if (hash===undefined) return '';
    if (!/^[0-9a-f]{64}$/.test(hash)) throw failure('gpu-integrity');
    return 'sha256-'+btoa(hash.match(/../g).map(s=>String.fromCharCode(parseInt(s,16))).join(''));
  }
  // Read and release a script's export synchronously in its load event.
  async function script(path,href,signal,read,onRetry,pin=integrity(path)) {
    const url=local(href);
    return retry(()=>new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      const clean=()=>{
        clearTimeout(timer);
        tag.onload=tag.onerror=null;
        tag.remove();
        signal?.removeEventListener('abort',cancel);
      };
      const stop=error=>{
        clean();
        // Some engines finish an already-started script after remove().
        if(read)tag.onload=()=>{try{read(tag);}catch{}};
        reject(error);
      };
      const cancel=()=>stop(signal.reason);
      const timer=setTimeout(()=>stop(failure('gpu-resource-timeout')),45000);
      signal?.addEventListener('abort',cancel,{once:true});
      tag.onerror=()=>{clean();reject(failure('gpu-resource'));};
      tag.onload=()=>{
        clean();
        try {
          const value=read?read(tag):true;
          if(!value)throw Error();
          resolve(value);
        } catch {reject(failure('gpu-integrity'));}
      };
      if(pin && location.protocol!=='file:')tag.integrity=pin;
      try{tag.src=url;document.head.append(tag);}
      catch{clean();reject(failure('gpu-resource'));}
    }),signal,onRetry);
  }
  function scan(path,href,key,signal,onRetry) {
    return script(path,href,signal,()=>{
      const value=globalThis[key];
      delete globalThis[key];
      return value;
    },onRetry);
  }
  // HTTP entry policy forbids importing blob scripts from a blob worker.
  // Bootstrap a same-origin classic worker, then transfer models/pixels once.
  // A failed or cancelled bootstrap never receives any caller data.
  async function worker(href,signal,onRetry,correction=false) {
    const url=local(href);
    if(location.protocol==='file:')throw failure('gpu-origin');
    const name=correction?'m4a-document-correction':'m4a-document';
    return retry(()=>new Promise((resolve,reject)=>{
      let instance;
      try{instance=new Worker(url,{name});}
      catch{return reject(failure('gpu-worker'));}
      const finish=error=>{
        clearTimeout(timer);
        instance.onerror=instance.onmessageerror=instance.onmessage=null;
        signal?.removeEventListener('abort',cancel);
        if(error){instance.terminate();reject(error);}
        else resolve(instance);
      };
      const cancel=()=>finish(signal.reason);
      const timer=setTimeout(()=>finish(failure('gpu-resource-timeout')),45000);
      signal?.addEventListener('abort',cancel,{once:true});
      instance.onerror=event=>{event.preventDefault?.();finish(failure('gpu-resource'));};
      instance.onmessageerror=()=>finish(failure('gpu-worker'));
      instance.onmessage=({data})=>finish(data?.type==='loaded'?null:failure('gpu-worker'));
    }),signal,onRetry);
  }
  // These three scan models are WASM only. Avoid retaining progress
  // callbacks on a reusable worker, particularly across cancel and dispose.
  function scanRequest(worker,message,signal,progress,key) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{
        clearTimeout(timer);
        worker.onerror=worker.onmessageerror=worker.onmessage=null;
        signal.removeEventListener('abort',cancel);
        if(error)reject(error);else resolve(value);
      };
      const cancel=()=>finish(signal.reason);
      const timer=setTimeout(()=>finish(failure('scan-timeout')),180000);
      signal.addEventListener('abort',cancel,{once:true});
      worker.onerror=worker.onmessageerror=()=>finish(failure('scan-worker'));
      worker.onmessage=({data})=>{
        if(data?.error)return finish(failure(data.reason==='scan-session'?'scan-session':'scan-run'));
        if(data?.progress){
          try{progress(data.progress);}catch(e){finish(e);}
        }else if(data && Object.hasOwn(data,key))finish(null,data[key]);
        else finish(failure('scan-worker'));
      };
      try{worker.postMessage(message,[message.rgba.buffer]);}
      catch{finish(failure('scan-worker'));}
    });
  }
  function scanned(notify,retried) {
    try {notify?.(Object.freeze({backend:'cpu',reason:'wasm-only',...(retried?{resourceRetried:true}:{})}));}
    catch {}
  }
  Object.defineProperty(globalThis,'Model4AgentResources',{
    value:Object.freeze({worker,script,scan,scanRequest,scanned}),configurable:false
  });
})();
