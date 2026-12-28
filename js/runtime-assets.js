// The web and API entries use the same build pins and fixed asset paths.
// File installations continue to use classic script groups from the ZIP.
const fail=reason=>Object.assign(new Error('Document resource unavailable'),{reason});

function pause(signal){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},350);
    signal?.addEventListener('abort',abort,{once:true});
  });
}

// All documents share one worker. PDF.js would close the worker it makes for a
// port together with each document, and refuse the next document meanwhile.
// A worker passed in stays open.
export function withWorker(lib,port){
  const worker=new lib.PDFWorker({port});
  return Object.freeze({...lib,getDocument:source=>lib.getDocument({worker,...source})});
}

export function installResources(root){
  if(globalThis.Pdf4AgentResources)return globalThis.Pdf4AgentResources;
  const disk=location.protocol==='file:';
  const jobs=new Map();
  function asset(path){
    const url=new URL(path,root);
    if(!['http:','https:','file:'].includes(location.protocol)||url.origin!==location.origin||
      url.protocol!==location.protocol||url.username||url.password||url.href!==root.href+path||
      !/^[a-z0-9][a-z0-9._/-]*$/i.test(path))throw fail('gpu-origin');
    const pins=globalThis.Pdf4AgentPins;
    const hash=pins?.hashes?.[path]||pins?.languages?.[path]?.[1];
    const size=pins?.sizes?.[path]||pins?.languages?.[path]?.[0];
    if(!/^[0-9a-f]{64}$/.test(hash)||!Number.isSafeInteger(size))throw fail('gpu-integrity');
    const integrity='sha256-'+btoa(hash.match(/../g).map(x=>String.fromCharCode(parseInt(x,16))).join(''));
    return {href:url.href,integrity,size};
  }
  // Keep shared requests alive while any consumer still needs the result.
  // A cancelled caller can never schedule a retry or re-open a tool.
  function shared(id,signal,start){
    signal?.throwIfAborted();
    let job=jobs.get(id);
    if(!job){
      const controller=new AbortController();
      job={controller,users:0,done:false};
      const current=job;
      job.task=Promise.resolve().then(()=>start(controller.signal)).then(value=>{
        current.done=true;
        return value;
      },error=>{
        if(jobs.get(id)===current)jobs.delete(id);
        throw error;
      });
      jobs.set(id,job);
    }
    job.users++;
    return new Promise((resolve,reject)=>{
      let active=true;
      function finish(fn,value){
        if(!active)return;
        active=false;
        signal?.removeEventListener('abort',abort);
        if(!--job.users&&!job.done){
          if(jobs.get(id)===job)jobs.delete(id);
          job.controller.abort();
        }
        fn(value);
      }
      const abort=()=>finish(reject,signal.reason);
      signal?.addEventListener('abort',abort,{once:true});
      job.task.then(v=>finish(resolve,v),e=>finish(reject,e));
    });
  }
  async function retry(signal,run,needed){
    signal?.throwIfAborted();
    try{return await run();}
    catch(error){
      signal?.throwIfAborted();
      if(disk||error?.reason!=='gpu-resource'||needed&&!needed())throw error;
      await pause(signal);
      if(needed&&!needed())throw error;
      signal?.throwIfAborted();
      return run();
    }
  }
  function timed(signal,run){
    signal?.throwIfAborted();
    const controller=new AbortController();
    const abort=()=>controller.abort(signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
    const timeout=setTimeout(()=>controller.abort(fail('gpu-resource-timeout')),45000);
    return Promise.resolve().then(()=>run(controller.signal)).finally(()=>{
      clearTimeout(timeout);signal?.removeEventListener('abort',abort);
    });
  }
  function tag(path,signal,setup,read,module=false,needed){
    const {href,integrity}=asset(path);
    return retry(signal,()=>timed(signal,attempt=>new Promise((resolve,reject)=>{
      attempt.throwIfAborted();
      const item=document.createElement(module?'link':'script');
      function cleanup(){
        item.onerror=item.onload=null;
        attempt.removeEventListener('abort',cancel);
        if(!module)delete item.pdf4AgentContext;
        item.remove();
      }
      const cancel=()=>{cleanup();reject(attempt.reason);};
      item.onerror=()=>{cleanup();reject(fail('gpu-resource'));};
      item.onload=()=>{
        try{resolve(read?read(item):true);}
        catch{reject(fail('gpu-init'));}
        finally{cleanup();}
      };
      attempt.addEventListener('abort',cancel,{once:true});
      if(!disk)item.integrity=integrity;
      item.referrerPolicy='no-referrer';
      if(module){item.rel='modulepreload';item.href=href;}
      else{item.async=false;item.src=href;setup?.(item);}
      document.head.append(item);
    })),needed);
  }
  const script=(path,signal,setup,read,needed)=>shared('script:'+path,signal,s=>tag(path,s,setup,read,false,needed));
  function module(path,signal){
    return shared('module:'+path,signal,async s=>{
      // Use the document module map so the exact SRI-verified response executes
      // under script-src 'self'. Never import a blob module on an HTTP page.
      await tag(path,s,null,null,true);
      s.throwIfAborted();
      try{return await import(asset(path).href);}catch{throw fail('gpu-init');}
    });
  }
  function binary(path,signal){
    return shared('bytes:'+path,signal,s=>{
      const {href,size,integrity}=asset(path);
      return retry(s,()=>timed(s,async attempt=>{
        const result=new Uint8Array(size);
        let used=0;
        try{
          const response=await fetch(href,{mode:'same-origin',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:attempt});
          if(response.status!==200||!response.body)throw fail('gpu-resource');
          const reader=response.body.getReader();
          for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            if(used+value.length>size){await reader.cancel();throw fail('gpu-integrity');}
            result.set(value,used);used+=value.length;
          }
        }catch(error){attempt.throwIfAborted();throw error?.reason?error:fail('gpu-resource');}
        if(used!==size||!crypto.subtle)throw fail('gpu-integrity');
        const actual=new Uint8Array(await crypto.subtle.digest('SHA-256',result));
        attempt.throwIfAborted();
        if('sha256-'+btoa(String.fromCharCode(...actual))!==integrity)throw fail('gpu-integrity');
        return result;
      }));
    });
  }
  const workerPath='js/document-worker.js';
  function pdfjs(signal){
    return shared('pdfjs',signal,async s=>{
      const [lib,workerBytes]=await Promise.all([
        module('vendor/pdfjs/pdf.mjs',s),binary('vendor/pdfjs/pdf.worker.mjs',s)
      ]);
      const port=await retry(s,()=>timed(s,attempt=>new Promise((resolve,reject)=>{
        attempt.throwIfAborted();
        const worker=new Worker(asset(workerPath).href,{name:'pdf4agent-pdfjs'});
        const finish=error=>{
          worker.onmessage=worker.onerror=null;
          attempt.removeEventListener('abort',cancel);
          if(error){worker.terminate();reject(error);}else resolve(worker);
        };
        const cancel=()=>finish(attempt.reason);
        attempt.addEventListener('abort',cancel,{once:true});
        worker.onerror=event=>{event.preventDefault();finish(fail('gpu-resource'));};
        worker.onmessage=({data})=>{if(data?.type==='ready')finish();else if(data?.type==='failed')finish(fail('gpu-worker'));};
        worker.postMessage({type:'pdfjs',bytes:workerBytes});
      })));
      return withWorker(lib,port);
    });
  }
  // Tesseract creates its worker inside the SDK. Its first load message can
  // carry a blob URL for the checked core, before it receives any page pixels.
  const lang=new Map();
  const prefix='vendor/tesseract/';
  const parts=['tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','worker.min.js'];
  let coreURL;
  const ocr={
    async prepareOne(group,signal){
      if(group==='ocr'){
        const data=await Promise.all(parts.map(file=>binary(prefix+file,signal)));
        signal?.throwIfAborted();
        coreURL||=URL.createObjectURL(new Blob(data));
      }else{
        if(!['eng','chi_tra','jpn'].includes(group))throw fail('gpu-origin');
        const name=prefix+'lang/'+group+'.traineddata.gz';
        lang.set(name,await binary(name,signal));
      }
    },
    bytes:path=>lang.get(path).slice(),
    async module(path,signal){
      const {default:api}=await module(path,signal);
      return {default:{OEM:api.OEM,PSM:api.PSM,createWorker:(language,oem,options)=>api.createWorker(language,oem,{
        ...options,corePath:coreURL,workerPath:asset(workerPath).href
      })}};
    }
  };
  const api=Object.freeze({script,module,binary,pdfjs,ocr:Object.freeze(ocr)});
  Object.defineProperty(globalThis,'Pdf4AgentResources',{value:api});
  return api;
}
