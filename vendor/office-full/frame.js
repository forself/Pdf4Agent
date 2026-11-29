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
  async function runtime(){
    const response=await fetch(new URL('RUNTIME.json',base),{signal:downloads.signal});if(!response.ok)throw Error('OFFICE_RUNTIME_DOWNLOAD');
    const manifest=await response.json(),result={};let cache;
    try{cache=await caches.open('pdf-toolbox-office-full-v1');}catch(_){}
    let cached=0,index=0;
    for(const asset of manifest.assets.filter(asset=>['soffice.js','soffice.wasm','soffice.data','soffice.data.js.metadata'].includes(asset.path))){
      const key=new URL('verified-cache/'+asset.sha256+'/'+asset.path,base).href;
      let stored=cache?await cache.match(key):null,fromCache=Boolean(stored);
      if(!stored){
        try{stored=await fetch(asset.sourceURL,{credentials:'omit',referrerPolicy:'no-referrer',signal:downloads.signal});}catch(_){throw Error('OFFICE_RUNTIME_DOWNLOAD');}
        if(!stored.ok)throw Error('OFFICE_RUNTIME_DOWNLOAD');
      }
      const data=await stored.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),value=>value.toString(16).padStart(2,'0')).join('');
      if(data.byteLength!==asset.bytes||hash!==asset.sha256){if(cache)await cache.delete(key);throw Error('OFFICE_RUNTIME_INTEGRITY');}
      const type=asset.path.endsWith('.wasm')?'application/wasm':asset.path.endsWith('.js')?'application/javascript':asset.path.endsWith('.metadata')?'application/json':'application/octet-stream';
      if(fromCache)cached++;
      else if(cache)try{await cache.put(key,new Response(data,{headers:{'Content-Type':type}}));cached++;}catch(_){/* Conversion still works when storage quota is unavailable. */}
      const url=URL.createObjectURL(new Blob([data],{type}));runtimeURLs.push(url);result[asset.path]=url;
      send({type:'office-progress',phase:'loading',asset:++index,assetCount:4});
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
      const description=await fetch(new URL('../../fonts/SOURCE.json',base),{signal:downloads.signal});if(!description.ok)throw Error('OFFICE_FONT_LOAD_FAILED');
      const font=await description.json();if(!/^fonts\/[^/\\]+\.(?:ttf|otf)$/i.test(font.path))throw Error('OFFICE_FONT_LOAD_FAILED');fontName=font.path.slice('fonts/'.length);
      const response=await fetch(new URL('../../'+font.path,base),{signal:downloads.signal});if(!response.ok)throw Error('OFFICE_FONT_LOAD_FAILED');cjk=new Uint8Array(await response.arrayBuffer());
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',cjk)),value=>value.toString(16).padStart(2,'0')).join('');
      if(hash!==font.sha256||cjk.length!==font.bytes)throw Error('OFFICE_FONT_INTEGRITY');
      assets=await runtime();
    }
    catch(reason){if(!finished)error(/^OFFICE_/.test(reason.message)?reason.message:'OFFICE_RUNTIME_DOWNLOAD');return;}
    if(finished)return;
    globalThis.Module={canvas:document.getElementById('qtcanvas'),
      uno_scripts:[new URL('zeta.js',base).href,new URL('office-thread.js',base).href],
      mainScriptUrlOrBlob:assets['soffice.js'],
      locateFile:path=>assets[path]||new URL(path,base).href,
      preRun:[()=>{FS.mkdirTree('/instdir/share/fonts/truetype');FS.writeFile('/instdir/share/fonts/truetype/'+fontName,cjk);cjk=null;}],
      setStatus:()=>send({type:'office-progress',phase:'loading'}),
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
