/* UVDoc book-page flattening. The chosen file and all inference stay on device. */
(() => {
  'use strict';

  function unwarpWorker() {
    let session;
    const gridName='p2o.pd_op.add.41.0';
    const hashes={
      ortJS:'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d',
      wasmLoader:'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
      wasmBinary:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
      model:'54cab30dc2cf347b4f3d6971c833b1c3d84f5ef17280f1f6d15796bff20e63d6'
    };
    async function verify(key,bytes) {
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if (Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==hashes[key]) {
        throw Error('Invalid UVDoc resource');
      }
    }
    async function unpack(key,text) {
      let compressed;
      if (Uint8Array.fromBase64) compressed=Uint8Array.fromBase64(text);
      else {
        const str=atob(text);
        compressed=new Uint8Array(str.length);
        for (let i=0; i<str.length; i++) compressed[i]=str.charCodeAt(i);
      }
      const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      const bytes=await new Response(stream).arrayBuffer();
      await verify(key,bytes);
      return bytes;
    }

    // Modified in RAM by Pdf4Agent: promote the existing 2-channel ValueInfo
    // immediately before the final Resize, Transpose and GridSample. In ONNX
    // GraphProto both output (12) and value_info (13) hold ValueInfoProto, so
    // only the two field tags change. Never edit weights or the selected file.
    // The upstream SHA-256 is checked before touching this worker-local copy.
    function exposeGrid(model) {
      const bytes=new Uint8Array(model);
      const tag=(name,type)=>{
        // This exact export uses one-byte lengths for these ValueInfos & names.
        const tail=bytes.subarray(-32768);
        const label=new TextEncoder().encode(name);
        for (let i=0; i<=tail.length-label.length-4; i++) {
          if (tail[i]===type && tail[i+1]<128 && tail[i+2]===10 && tail[i+3]===label.length &&
              label.every((value,j)=>tail[i+4+j]===value)) return tail.byteOffset+i;
        }
        throw Error('Unknown UVDoc graph');
      };
      const image=tag('fetch_name_0',0x62),grid=tag(gridName,0x6a);
      bytes[image]=0x6a;
      bytes[grid]=0x62;
      return bytes;
    }

    async function initialize(assets,model) {
      const urls=[];
      async function resource(key,type) {
        const url=URL.createObjectURL(new Blob([await unpack(key,assets[key])],{type}));
        urls.push(url);
        return url;
      }
      try {
        await verify('model',model);
        const graph=exposeGrid(model);
        importScripts(await resource('ortJS','text/javascript'));
        const wasm=self.ort.env.wasm;
        wasm.numThreads=1;
        wasm.proxy=false;
        wasm.wasmPaths={
          mjs:await resource('wasmLoader','text/javascript'),
          wasm:await resource('wasmBinary','application/wasm')
        };
        self.postMessage({progress:0.45});
        session=await self.ort.InferenceSession.create(graph,{executionProviders:['wasm']});
      } finally {
        for (const url of urls) URL.revokeObjectURL(url);
      }
    }

    // GridSample uses [-1,1] with align_corners=true. Convert NCHW to pairs
    // of source coordinates with edges at 0 and 1, extending border pixels.
    function normalizedGrid(output) {
      const [batch,channels,height,width]=output.dims,count=width*height;
      if (batch!==1 || channels!==2 || width<2 || height<2 || output.data.length!==count*2) {
        throw Error('Invalid UVDoc grid shape');
      }
      const data=new Float32Array(2*count);
      for (let i=0; i<count; i++) {
        const x=output.data[i],y=output.data[i+count];
        if (!Number.isFinite(x+y)) throw Error('Invalid UVDoc grid');
        data[i*2]=Math.max(0,Math.min(1,(x+1)/2));
        data[i*2+1]=Math.max(0,Math.min(1,(y+1)/2));
      }
      return {width,height,data};
    }
    self.onmessage=async({data:{assets,model,rgba}})=>{
      let input,outputs;
      try {
        if (!session) await initialize(assets,model);
        self.postMessage({progress:0.62});
        // Paddle's UVDoc input is BGR in [0,1]. Its built-in Resize targets
        // 712 rows x 488 columns irrespective of the original page dimensions.
        const n=488*712,values=new Float32Array(3*n);
        for (let i=0; i<n; i++) {
          values[i]=rgba[i*4+2]/255;
          values[i+n]=rgba[i*4+1]/255;
          values[i+2*n]=rgba[i*4]/255;
        }
        input=new self.ort.Tensor('float32',values,[1,3,712,488]);
        outputs=await session.run({image:input});
        const grid=normalizedGrid(outputs[gridName]);
        self.postMessage({grid},[grid.data.buffer]);
      } catch {
        // Keep the caller's local path, WebAssembly errors and image data out of logs.
        self.postMessage({error:true});
      } finally {
        input?.dispose();
        for (const output of Object.values(outputs||{})) output.dispose();
      }
    };
  }

  if (typeof document==='undefined') return unwarpWorker();
  const src=document.currentScript.src;
  const assetsURL=new URL('../vendor/scan/docaligner.js',src);
  const cancelled=()=>new DOMException('Cancelled','AbortError');
  let worker,active,idle,generation=0,queue=Promise.resolve(),currentModel;
  function release() {
    clearTimeout(idle);
    worker?.terminate();
    worker=currentModel=null;
  }
  function dispose() {
    generation++;
    active?.abort();
    release();
  }
  function loadRuntime(signal) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const clean=()=>{
        script.remove();
        script.onload=script.onerror=null;
        signal.removeEventListener('abort',abort);
      };
      const abort=()=>{
        clean();
        script.onload=()=>{ delete globalThis.Pdf4AgentScanAssets; };
        reject(cancelled());
      };
      script.onerror=()=>{ clean(); reject(Error('Scan runtime unavailable')); };
      script.onload=()=>{
        const data=globalThis.Pdf4AgentScanAssets;
        delete globalThis.Pdf4AgentScanAssets;
        clean();
        if (!data) return reject(Error('Empty scan runtime'));
        const {ortJS,wasmLoader,wasmBinary}=data;
        resolve({ortJS,wasmLoader,wasmBinary});
      };
      const pin=globalThis.Pdf4AgentPins?.hashes['vendor/scan/docaligner.js'];
      if (location.protocol!=='file:' && pin) {
        script.integrity='sha256-'+btoa(pin.match(/../g).map(hex=>String.fromCharCode(parseInt(hex,16))).join(''));
      }
      script.src=assetsURL.href;
      signal.addEventListener('abort',abort,{once:true});
      document.head.append(script);
    });
  }
  function createWorker() {
    if (location.protocol!=='file:') return new Worker(src);
    const url=URL.createObjectURL(new Blob(['(',unwarpWorker.toString(),')()'],{type:'text/javascript'}));
    try { return new Worker(url); }
    finally { URL.revokeObjectURL(url); }
  }
  async function run(canvas,model,signal,progress) {
    clearTimeout(idle);
    signal.throwIfAborted();
    if (!(model instanceof ArrayBuffer) || model.byteLength!==31684150) throw Error('Choose the UVDoc model');
    if (currentModel!==model) release();
    progress(0.04);
    signal.throwIfAborted();
    const small=document.createElement('canvas');
    small.width=488;
    small.height=712;
    const ctx=small.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,488,712);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(canvas,0,0,488,712);
    const rgba=ctx.getImageData(0,0,488,712).data;
    small.width=small.height=0;
    const assets=worker?null:await loadRuntime(signal);
    signal.throwIfAborted();
    progress(assets?0.23:0.55);
    signal.throwIfAborted();
    worker??=createWorker();
    const grid=await new Promise((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(cancelled()),{once:true});
      const fail=()=>reject(Error('UVDoc inference unavailable'));
      worker.onerror=worker.onmessageerror=fail;
      worker.onmessage=({data})=>{
        if (data.error) fail();
        else if (data.progress) {
          try { progress(data.progress); } catch (err) { reject(err); }
        }
        else resolve(data.grid);
      };
      // The worker receives its own model copy. Only transfer the thumbnail.
      worker.postMessage({assets,model:assets?model:null,rgba},[rgba.buffer]);
    });
    signal.throwIfAborted();
    currentModel=model;
    worker.onmessage=worker.onerror=worker.onmessageerror=null;
    idle=setTimeout(release,30000);
    progress(1);
    signal.throwIfAborted();
    return grid;
  }
  function infer(canvas,{model,signal,onProgress=()=>{}}={}) {
    const batch=generation;
    const job=queue.then(async()=>{
      if (signal?.aborted || generation!==batch) throw cancelled();
      const control=active=new AbortController();
      const abort=()=>control.abort();
      signal?.addEventListener('abort',abort,{once:true});
      try { return await run(canvas,model,control.signal,onProgress); }
      catch (error) { release(); throw error; }
      finally { active=null; signal?.removeEventListener('abort',abort); }
    });
    queue=job.catch(()=>{});
    return job;
  }
  globalThis.PdfScanUnwarp=Object.freeze({infer,dispose});
})();
