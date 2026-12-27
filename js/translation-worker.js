/*! Model4Agent | MIT. Mozilla loader edits in bridge() are MPL-2.0.
 * See the engine notices and Pdf4Agent-translation.zip for license and source. */
// A classic Worker on HTTP. For direct file use the portable bundle embeds
// this same entry function in a blob Worker. Each Worker owns one direction.
(() => {
  function runTranslationWorker() {
    'use strict';
    // The pack is verified before decoding the loader. Only the pinned
    // loader supports this adapter. The transformed script is checked again.
    function bridge(source) {
      return source.replace("rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);",
        "rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);if(methodName==='translate')rawInvoker=WebAssembly.promising(rawInvoker);")
        .replace("return onDone(rv);","return rv instanceof Promise ? rv.then(onDone) : onDone(rv);")
        .replace("const instance = new WebAssembly.Instance(module, info);",
          "Module.bindMatMul(info.wasm_gemm);const instance = new WebAssembly.Instance(module, info);");
    }
    function bindMatMul(gemm) {
      const cpu=gemm.int8_multiply_and_add_bias;
      gemm.int8_multiply_and_add_bias=new WebAssembly.Suspending((...args)=>runGpu(args,cpu));
    }
    async function prepareRuntime(bytes) {
      if(!gpuRequested)return bytes;
      status.reason='gpu-unavailable';
      try{runGpu=await gpuGemm();}catch{}
      if(!runGpu)return bytes;
      const bridged=new TextEncoder().encode(bridge(new TextDecoder().decode(bytes))).buffer;
      await verify(bridged,'d2bdef091df1cb7246d2a1f66c420aff923e4837197876011ccac8a0b1d00636');
      status.reason='small-batch';
      return bridged;
    }
    let gpuRequested=false;
    const status={backend:'cpu',reason:'int8-cpu',dispatch:0};

    // Large int8 products are delegated to a GPU via WebAssembly JSPI.
    // A is unsigned row-major. B is signed and packed in 8-column, 16-element
    // blocks. Keep scaling and bias in WASM memory with explicit f32 rounding.
    async function gpuGemm() {
      if(!navigator.gpu || !WebAssembly.promising || !WebAssembly.Suspending)return;
      status.reason='gpu-adapter';
      const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
      if(!adapter || adapter.info?.isFallbackAdapter){status.reason='gpu-unavailable';return;}
      status.reason='gpu-device';
      const device=await adapter.requestDevice();
      status.reason='gpu-session';
      const {queue}=device;
      const code=`
     @group(0) @binding(0) var<storage,read> a: array<u32>;
     @group(0) @binding(1) var<storage,read> b: array<u32>;
     @group(0) @binding(2) var<storage,read_write> y: array<i32>;
     @group(0) @binding(3) var<uniform> shape: vec4u;
     // Bergamot saturates each adjacent int8 pair at int16 bounds.
     fn sat(x:vec4i,w:vec4i)->i32{let t=x*w;let p=clamp(t.xz+t.yw,vec2i(-32768),vec2i(32767));return p.x+p.y;} @compute @workgroup_size(8,8)
     fn main(@builtin(global_invocation_id) id:vec3u){
       let r=id.y*2u;let c=id.x*2u;
       let m=shape.x;let k=shape.y/4u;let n=shape.z;
       if(r>=m||c>=n){return;}
       var acc=vec4i(0,0,0,0);
       let base=(c/8u)*8u*k+(c%8u)*4u;
       for(var i=0u;i<k;i+=4u){
         for(var t=0u;t<4u;t++){
           let x=vec4i(unpack4xU8(a[r*k+i+t]));let v=vec4i(unpack4xU8(a[min(r+1u,m-1u)*k+i+t]));let w=unpack4xI8(b[base+i*8u+t]);let z=unpack4xI8(b[base+i*8u+t+4u]);acc+=vec4i(sat(x,w),sat(x,z),sat(v,w),sat(v,z));     }
       }
       y[r*n+c]=acc.x;y[r*n+c+1u]=acc.y;
       if(r+1u<m){y[(r+1u)*n+c]=acc.z;y[(r+1u)*n+c+1u]=acc.w;}
     }`;
      const pipeline=await device.createComputePipelineAsync({
        layout:'auto', compute:{module:device.createShaderModule({code}),entryPoint:'main'}
      });
      const U=GPUBufferUsage;
      const buffer=(size,usage)=>device.createBuffer({size,usage});
      const a=buffer(1<<20,U.STORAGE|U.COPY_DST);
      const b=buffer(1<<20,U.STORAGE|U.COPY_DST);
      const y=buffer(4<<20,U.STORAGE|U.COPY_SRC);
      const shape=buffer(16,U.UNIFORM|U.COPY_DST);
      const stage=buffer(y.size,U.MAP_READ|U.COPY_DST);
      const bind=device.createBindGroup({
        layout:pipeline.getBindGroupLayout(0),
        entries:[a,b,y,shape].map((buffer,binding)=>({binding,resource:{buffer}}))
      });
      let unavailable=false;
      function disable(reason='gpu-run') {
        unavailable=true;
        status.backend='cpu';
        if(!['gpu-lost','gpu-validation'].includes(status.reason))status.reason=reason;
      }
      device.lost.then(()=>disable('gpu-lost'));
      device.addEventListener('uncapturederror',()=>disable('gpu-validation'));

      return function run(args,original) {
        const [aa,sa,za,bb,sb,zb,bias,mult,m,k,n,out]=args;
        const bytes=m*n*4;
        if(unavailable || !engine || m*k*n<15000000 || m*k>a.size || n*k>b.size ||
           bytes>y.size || n%8!==0 || k%16!==0 || za!==0 || zb!==0 || mult!==1)
          return original(...args);
        const mem=engine.api.HEAP8.buffer;
        return (async()=>{
          let scope=false;
          try {
            device.pushErrorScope('validation');
            scope=true;
            queue.writeBuffer(a,0,mem,aa,m*k);
            queue.writeBuffer(b,0,mem,bb,n*k);
            queue.writeBuffer(shape,0,new Uint32Array([m,k,n,0]));
            const cmd=device.createCommandEncoder(),pass=cmd.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0,bind);
            pass.dispatchWorkgroups(Math.ceil(n/16),Math.ceil(m/16));
            pass.end();
            cmd.copyBufferToBuffer(y,0,stage,0,bytes);
            queue.submit([cmd.finish()]);
            scope=false;
            const [err]=await Promise.all([device.popErrorScope(),stage.mapAsync(GPUMapMode.READ,0,bytes)]);
            if(err || unavailable)throw Error();
            const dot=new Int32Array(stage.getMappedRange(0,bytes));
            const scale=Math.fround(mult/Math.fround(sa*sb));
            const result=new Float32Array(mem,out,m*n);
            const offset=new Float32Array(mem,bias,n);
            for(let i=0,j=0;i<dot.length;i++) {
              result[i]=Math.fround(dot[i]*scale)+offset[j];
              if(++j===n)j=0;
            }
            status.dispatch++;
            status.backend='webgpu';
            status.reason='hybrid';
          } catch {
            disable();
            return original(...args);
          } finally {
            if(scope)await device.popErrorScope().catch(()=>{});
            if(stage.mapState==='mapped')stage.unmap();
          }
        })();
      };
    }
    let runGpu;

    let engine, initializing=false, failed=false;

    function fail(message) {
      if (failed) return;
      failed=true;
      // Never forward model diagnostics, exception text or document content.
      self.postMessage({type:'error',message});
    }

    // The pack reader checks the selected model and vocabulary fingerprints.
    // Recheck executable payloads at the point of use, before importing code.
    async function verify(buffer,expected) {
      if (!(buffer instanceof ArrayBuffer)) throw Error();
      const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
      if (Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')!==expected) throw Error();
    }

    async function runtime({js,wasm}) {
      await verify(js,'faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d');
      await verify(wasm,'a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc');
      const url=URL.createObjectURL(new Blob([await prepareRuntime(js)],{type:'text/javascript'}));
      try { self.importScripts(url); }
      finally { URL.revokeObjectURL(url); }
      return new Promise((resolve,reject)=>{
        const api=self.loadBergamot({
          bindMatMul,wasmBinary:wasm, INITIAL_MEMORY:40*1024*1024,
          print(){}, printErr(){}, onAbort(){reject(Error());},
          onRuntimeInitialized(){queueMicrotask(()=>resolve(api));}
        });
      });
    }

    async function initialize(assets,direction) {
      const pair=new Map([
        ['en-zh-Hant',['en','zh-Hant']],['zh-Hant-en',['zh-Hant','en']],
        ['en-ja',['en','ja']],['ja-en',['ja','en']]
      ]).get(direction);
      if (!pair) throw Error();
      const vocabulary=direction==='ja-en'?['vocab']:['srcvocab','trgvocab'];
      const api=await runtime(assets);
      const vocab=new api.AlignedMemoryList();
      const allocated=[];
      const copy=(key,alignment=64)=>{
        const bytes=assets[key];
        if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength) throw Error();
        const block=new api.AlignedMemory(bytes.byteLength,alignment);
        allocated.push(block);
        block.getByteArrayView().set(new Uint8Array(bytes));
        return block;
      };
      try {
        for(const key of vocabulary)vocab.push_back(copy(key));
        // All four models have quantized weights with per-layer alpha values.
        // Long source text is broken into additional sentences by the decoder.
        const settings=[
          'gemm-precision: int8shiftAlphaAll','cpu-threads: 0','workspace: 96',
          'mini-batch-words: 512','max-length-break: 128','max-length-factor: 3.0',
          'beam-size: 3','normalize: 1.0','alignment: soft',
          'quiet: true','quiet-translation: true',''
        ].join('\n');
        const model=new api.TranslationModel(...pair,settings,copy('model',256),copy('lex'),vocab,null);
        const service=new api.BlockingService({cacheSize:0});
        return {api,model,service};
      } finally {
        vocab.delete();
        for(const memory of allocated)memory.delete();
      }
    }

    async function translate(sentences) {
      if(!Array.isArray(sentences) || sentences.length>64)throw Error();
      const {api,model,service}=engine;
      const input=new api.VectorString(), options=new api.VectorResponseOptions();
      const output=sentences.slice(), positions=[];
      let responses, length=0;
      try {
        for(const [i,text] of sentences.entries()){
          if(typeof text!=='string' || text.includes('\0') || (length+=text.length)>16384)throw Error();
          if(!text.trim())continue;
          positions.push(i);
          input.push_back(text);
          options.push_back({html:false,alignment:false,qualityScores:false});
        }
        if(!positions.length)return output;
        responses=await service.translate(model,input,options);
        if(responses.size()!==positions.length)throw Error();
        for(const [j,i] of positions.entries()){
          const response=responses.get(j);
          try {
            const value=response.getTranslatedText();
            if(!response.size() || response.getOriginalText()!==sentences[i] ||
               !value.trim() || value.includes('\u0000'))throw Error();
            for(let k=0;k<response.size();k++){
              const source=response.getSourceSentence(k), target=response.getTranslatedSentence(k);
              if(source.end>source.begin && target.end<=target.begin)throw Error();
            }
            output[i]=value;
          } finally { response.delete(); }
        }
        return output;
      } finally {
        responses?.delete(); options.delete(); input.delete();
      }
    }

    self.onmessage=async ({data})=>{
      if(failed)return;
      if(data?.type==='init' && !initializing && !engine){
        initializing=true;gpuRequested=data.backend==='gpu';
        try {
          engine=await initialize(data.assets,data.direction);
          if(!failed)self.postMessage({type:'ready'});
        } catch { fail('init'); }
        finally { initializing=false; }
      } else if(data?.type==='translate' && engine) {
        try { self.postMessage({type:'result',translations:await translate(data.sentences),status}); }
        catch {
          if(gpuRequested||!data.partial)return fail('translate');
          // A failed sentence should not suppress neighbouring cells.
          const translations=[];for(const sentence of data.sentences){
            try{translations.push((await translate([sentence]))[0]);}catch{translations.push(null);}
          }
          self.postMessage({type:'result',translations,status});
        }
      } else fail('protocol');
    };
  }
  if(typeof document==='undefined'){
    runTranslationWorker();
    if(self.name==='m4a-document')self.postMessage({type:'loaded'});
  }
  else if(location.protocol==='file:')globalThis.Pdf4AgentTranslationWorker=runTranslationWorker;
})();
