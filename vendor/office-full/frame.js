/* Application integration, based on the MIT-licensed ZetaJS convertpdf example. */
(function(){
  'use strict';
  const base=new URL('.',location.href);
  const downloads=new AbortController(),runtimeURLs=[];
  let job,port,started=false,finished=false,runtimeCached=false;
  const send=message=>{if(job)parent.postMessage({id:job.id,...message},location.origin,message.bytes?[message.bytes]:[]);};
  function clearFiles(){if(!globalThis.FS)return;for(const file of ['/tmp/pdf-toolbox-input.'+job?.format,'/tmp/pdf-toolbox-output.pdf'])try{FS.unlink(file);}catch(_){} }
  function error(code){if(finished)return;finished=true;clearFiles();send({type:'office-error',code});}
  function dispose(){finished=true;downloads.abort();clearFiles();try{globalThis.PThread?.terminateAllThreads();}catch(_){}for(const url of runtimeURLs)URL.revokeObjectURL(url);}
  function progress(phase,details={}){if(!finished)send({type:'office-progress',phase,...details});}
  async function readAsset(response,size,report){
    // Count decoded bytes against the pinned, uncompressed length. HTTP compression
    // makes Content-Length unsuitable, including when a response came from CacheStorage.
    report(0);
    if(!response.body){const data=await response.arrayBuffer();if(data.byteLength!==size)throw Error('OFFICE_RUNTIME_INTEGRITY');report(size);return data;}
    const reader=response.body.getReader(),bytes=new Uint8Array(size);
    let loaded=0,last=performance.now();
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        downloads.signal.throwIfAborted();
        if(loaded+value.byteLength>size){await reader.cancel();throw Error('OFFICE_RUNTIME_INTEGRITY');}
        bytes.set(value,loaded);loaded+=value.byteLength;
        const now=performance.now();if(loaded<size&&now-last>=100){report(loaded);last=now;}
      }
    }finally{reader.releaseLock();}
    if(loaded!==size)throw Error('OFFICE_RUNTIME_INTEGRITY');
    report(size);return bytes.buffer;
  }
  async function runtime(){
    progress('manifest');
    const response=await fetch(new URL('RUNTIME.json',base),{signal:downloads.signal});if(!response.ok)throw Error('OFFICE_RUNTIME_DOWNLOAD');
    const manifest=await response.json(),result={};let cache;
    try{cache=await caches.open('pdf-toolbox-office-full-v1');}catch(_){}
    const assets=manifest.assets.filter(asset=>['soffice.js','soffice.wasm','soffice.data','soffice.data.js.metadata'].includes(asset.path));
    const totalBytes=assets.reduce((sum,asset)=>sum+asset.bytes,0);
    let cached=0,loadedBytes=0;
    for(const [index,asset] of assets.entries()){
      const details={name:asset.path,index:index+1,count:assets.length};
      const fraction=bytes=>(loadedBytes+bytes)/totalBytes;
      const key=new URL('verified-cache/'+asset.sha256+'/'+asset.path,base).href;
      let stored=cache?await cache.match(key):null,fromCache=Boolean(stored);
      if(!stored){
        progress('download',{...details,loaded:0,total:asset.bytes,fraction:fraction(0)});
        try{stored=await fetch(asset.sourceURL,{credentials:'omit',referrerPolicy:'no-referrer',signal:downloads.signal});}catch(_){throw Error('OFFICE_RUNTIME_DOWNLOAD');}
        if(!stored.ok)throw Error('OFFICE_RUNTIME_DOWNLOAD');
      }
      let data;
      try{data=await readAsset(stored,asset.bytes,loaded=>progress(fromCache?'cache':'download',{...details,loaded,total:asset.bytes,fraction:fraction(loaded)}));}
      catch(reason){if(fromCache&&reason.message==='OFFICE_RUNTIME_INTEGRITY')await cache.delete(key);throw reason;}
      progress('verify',{...details,fraction:fraction(asset.bytes)});
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),value=>value.toString(16).padStart(2,'0')).join('');
      if(data.byteLength!==asset.bytes||hash!==asset.sha256){if(cache)await cache.delete(key);throw Error('OFFICE_RUNTIME_INTEGRITY');}
      const type=asset.path.endsWith('.wasm')?'application/wasm':asset.path.endsWith('.js')?'application/javascript':asset.path.endsWith('.metadata')?'application/json':'application/octet-stream';
      if(fromCache)cached++;
      else if(cache)try{progress('store',{...details,fraction:fraction(asset.bytes)});await cache.put(key,new Response(data,{headers:{'Content-Type':type}}));cached++;}catch(_){/* Conversion still works when storage quota is unavailable. */}
      const url=URL.createObjectURL(new Blob([data],{type}));runtimeURLs.push(url);result[asset.path]=url;
      loadedBytes+=asset.bytes;
    }
    if(Object.keys(result).length!==4)throw Error('OFFICE_RUNTIME_MANIFEST');
    runtimeCached=cached===4;return result;
  }
  addEventListener('pagehide',dispose);
  addEventListener('error',()=>error('OFFICE_RUNTIME_ERROR'));
  addEventListener('unhandledrejection',()=>error('OFFICE_RUNTIME_ERROR'));
  addEventListener('message',async event=>{
    if(event.origin!==location.origin||event.source!==parent)return;
    if(event.data?.type==='office-dispose'&&event.data.id===job?.id){dispose();return;}
    if(event.data?.type!=='office-start'||started)return;
    job=event.data;started=true;
    let cjk,fontName,assets;
    try{
      progress('font');
      const description=await fetch(new URL('../../fonts/SOURCE.json',base),{signal:downloads.signal});if(!description.ok)throw Error('OFFICE_FONT_LOAD_FAILED');
      const font=await description.json();if(!/^fonts\/[^/\\]+\.(?:ttf|otf)$/i.test(font.path))throw Error('OFFICE_FONT_LOAD_FAILED');fontName=font.path.slice('fonts/'.length);
      const response=await fetch(new URL('../../'+font.path,base),{signal:downloads.signal});if(!response.ok)throw Error('OFFICE_FONT_LOAD_FAILED');cjk=new Uint8Array(await readAsset(response,font.bytes,loaded=>progress('font',{loaded,total:font.bytes})));
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',cjk)),value=>value.toString(16).padStart(2,'0')).join('');
      if(hash!==font.sha256||cjk.length!==font.bytes)throw Error('OFFICE_FONT_INTEGRITY');
      assets=await runtime();
    }
    catch(reason){if(!finished)error(/^OFFICE_/.test(reason.message)?reason.message:'OFFICE_RUNTIME_DOWNLOAD');return;}
    if(finished)return;
    progress('startup');
    globalThis.Module={canvas:document.getElementById('qtcanvas'),
      uno_scripts:[new URL('zeta.js',base).href,new URL('office-thread.js',base).href],
      mainScriptUrlOrBlob:assets['soffice.js'],
      locateFile:path=>assets[path]||new URL(path,base).href,
      preRun:[()=>{FS.mkdirTree('/instdir/share/fonts/truetype');FS.writeFile('/instdir/share/fonts/truetype/'+fontName,cjk);cjk=null;}],
      setStatus:()=>{},
      onAbort:()=>error('OFFICE_RUNTIME_ABORT'),
      print:()=>{},printErr:()=>{}
    };
    const script=document.createElement('script');script.src=assets['soffice.js'];
    script.onerror=()=>error('OFFICE_RUNTIME_LOAD_FAILED');
    script.onload=()=>{
      if(!Module.uno_main){error('OFFICE_RUNTIME_INCOMPATIBLE');return;}
      Module.uno_main.then(value=>{
        port=value;port.onmessage=event=>{
          const message=event.data;
          if(finished)return;
          if(message.cmd==='ready'){
            FS.writeFile('/tmp/pdf-toolbox-input.'+job.format,new Uint8Array(job.bytes));job.bytes=null;
            send({type:'office-progress',phase:'converting'});
            port.postMessage({cmd:'convert',format:job.format,from:'/tmp/pdf-toolbox-input.'+job.format,to:'/tmp/pdf-toolbox-output.pdf'});
          }else if(message.cmd==='converted'){
            const output=FS.readFile('/tmp/pdf-toolbox-output.pdf');clearFiles();finished=true;
            send({type:'office-result',bytes:output.buffer,runtimeCached});
          }else if(message.cmd==='error')error('OFFICE_CONVERSION_FAILED');
        };
      }).catch(()=>error('OFFICE_RUNTIME_ERROR'));
    };
    document.body.append(script);
  });
})();
