// Classic worker for HTTP. The direct file build bundles the same function.
// Only verified ORT assets and the published FP32 network run in this worker.
(() => {
  function runPalmWorker() {
    const hashes={
      ortJS:'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d',
      wasmLoader:'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
      wasmBinary:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
      palm:'78ff51c38496b7fc8b8ebdb6cc8c1abb02fa6c38427c6848254cdaba57fcce7c'
    };
    let session;
    async function verify(key,encoded) {
      const raw=Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) :
        Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const bytes=key==='palm'?raw.buffer:await new Response(
        new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==hashes[key])
        throw Error('Invalid palm asset');
      return bytes;
    }
    async function init(assets) {
      const urls=[];
      async function asset(key,type='text/javascript') {
        const bytes=await verify(key,assets[key]);
        const url=URL.createObjectURL(new Blob([bytes],{type}));
        urls.push(url);
        return url;
      }
      try {
        const model=await verify('palm',assets.palm);
        const script=await asset('ortJS'),mjs=await asset('wasmLoader'),wasm=await asset('wasmBinary','application/wasm');
        self.postMessage({progress:.6});
        importScripts(script);
        Object.assign(self.ort.env.wasm,{numThreads:1,proxy:false,wasmPaths:{mjs,wasm}});
        session=await self.ort.InferenceSession.create(model,{executionProviders:['wasm']});
      } finally { for (const url of urls) URL.revokeObjectURL(url); }
    }
    self.onmessage=async ({data:{assets,rgba}})=>{
      let input,result;
      try {
        if (!session) await init(assets);
        self.postMessage({progress:.85});
        const pixels=new Float32Array(192*192*3);
        for (let i=0,j=0;i<rgba.length;i+=4) {
          pixels[j++]=rgba[i]/255;
          pixels[j++]=rgba[i+1]/255;
          pixels[j++]=rgba[i+2]/255;
        }
        input=new self.ort.Tensor('float32',pixels,[1,192,192,3]);
        result=await session.run({input_1:input});
        const logits=result.Identity_1;
        if (logits.dims.join(',')!=='1,2016,1') throw Error('Unexpected palm output');
        const best=Math.max(...logits.data);
        if (!Number.isFinite(best)) throw Error('Invalid palm output');
        self.postMessage({score:1/(1+Math.exp(-best))});
      } catch { self.postMessage({error:true,reason:session?'scan-run':'scan-session'}); }
      finally {
        input?.dispose();
        for (const tensor of Object.values(result||{})) tensor.dispose();
      }
    };
  }
  if (typeof document==='undefined') {
    runPalmWorker();
    if(self.name==='m4a-document')self.postMessage({type:'loaded'});
  }
  else if (location.protocol==='file:') globalThis.Pdf4AgentPalmWorker=runPalmWorker;
})();
