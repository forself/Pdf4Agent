// A classic Worker on HTTP. For direct file use the portable bundle embeds
// this same entry function in a blob Worker. Each Worker owns one direction.
(() => {
  function runTranslationWorker() {
    'use strict';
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
      const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
      try { self.importScripts(url); }
      finally { URL.revokeObjectURL(url); }
      return new Promise((resolve,reject)=>{
        const api=self.loadBergamot({
          wasmBinary:wasm, INITIAL_MEMORY:40*1024*1024,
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

    function translate(sentences) {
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
        responses=service.translate(model,input,options);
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
        initializing=true;
        try {
          engine=await initialize(data.assets,data.direction);
          if(!failed)self.postMessage({type:'ready'});
        } catch { fail('init'); }
        finally { initializing=false; }
      } else if(data?.type==='translate' && engine) {
        try { self.postMessage({type:'result',translations:translate(data.sentences)}); }
        catch {
          if(!data.partial)return fail('translate');
          // A failed sentence should not suppress neighbouring cells.
          const translations=data.sentences.map(sentence=>{
            try{return translate([sentence])[0];}catch{return null;}
          });
          self.postMessage({type:'result',translations});
        }
      } else fail('protocol');
    };
  }
  if(typeof document==='undefined')runTranslationWorker();
  else if(location.protocol==='file:')globalThis.Pdf4AgentTranslationWorker=runTranslationWorker;
})();
