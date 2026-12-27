/* Offline GLM-OCR transcription of horizontal text bands in a dedicated worker. */
function pdf4AgentGlmWorker() {
  'use strict';
  let device, lost=false, stage='gpu-session';
  async function bindGPU(ort) {
    stage='gpu-adapter';
    const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
    if (!adapter || adapter.info?.isFallbackAdapter) throw Error('No hardware adapter');
    const requiredFeatures = ['shader-f16','subgroups'].filter(k=>adapter.features.has(k));
    const requiredLimits = {};
    for(const k of ['maxBufferSize','maxStorageBufferBindingSize','maxComputeWorkgroupStorageSize',
      'maxComputeWorkgroupsPerDimension','maxComputeInvocationsPerWorkgroup','maxStorageBuffersPerShaderStage',
      'maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ'])
      requiredLimits[k]=adapter.limits[k];
    stage='gpu-device';
    device = await adapter.requestDevice({requiredFeatures,requiredLimits});
    function fail(reason) {
      if (!lost) { lost=true; self.postMessage({type:'error',reason}); }
    }
    device.lost.then(()=>fail('gpu-lost'));
    device.addEventListener('uncapturederror',()=>fail('gpu-validation'));
    stage='gpu-session';
    ort.webgpu.device=device;
  }

  let model, processor, library, prompt;
  function report(stage, loaded, total) {
    self.postMessage({type:'stage', stage, ...(total ? {loaded,total} : {})});
  }
  function failed(code, message) {
    const error = new Error(message); error.code=code; throw error;
  }
  async function initialize(files,gpu) {
    if (model) throw Error('GLM-OCR is already loaded');
    report('runtime');
    const prefix = 'runtime/ort-wasm-simd-threaded.asyncify';
    const urls=[];
    function source(path, type) {
      if (!files[path]) failed('PACK_INVALID','Missing local resource: '+path);
      const url = URL.createObjectURL(new Blob([files[path]],{type})); urls.push(url); return url;
    }
    try {
      library = await import(source('runtime/transformers.min.js','text/javascript'));
      const env = library.env;
      env.allowLocalModels=true; env.allowRemoteModels=false;
      env.useBrowserCache=false; env.useWasmCache=false; env.useFSCache=false;
      env.localModelPath='/';
      env.fetch = async (request) => {
        const key = String(request).replace(/^\//,'');
        const bytes = files[key];
        if (!bytes) return new Response(null,{status:404});
        return new Response(new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),
          {headers:{'Content-Length':String(bytes.byteLength)}});
      };
      const ort = env.backends.onnx;
      ort.wasm.numThreads=1; ort.wasm.proxy=false;
      ort.wasm.wasmPaths={mjs:source(prefix+'.mjs','text/javascript'),wasm:source(prefix+'.wasm','application/wasm')};
      ort.wasm.wasmBinary=files[prefix+'.wasm'];
      if(gpu) await bindGPU(ort);
      else {
        const p='model/onnx/embed_tokens_q4.onnx';
        const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',files[p]));
        if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!=='e65cf5c2a4c4cc11452e4559818853e9c3aed760b4043204ac27a1fe780a82cc'||files[p+'_data'].byteLength!==58441728)failed('PACK_INVALID','Unknown Q4 embedding layout');
        // Equivalent Gather and affine Q4 unpacking with the verified external weights.
        files[p]=Uint8Array.from(atob(/* Q4 */ 'CAo6xwkKJwoBUQoJaW5wdXRfaWRzEgJRMCIGR2F0aGVyKgsKBGF4aXMYAKABAgoZCgJRMBICUTEiBENhc3QqCQoCdG8YBqABAgoVCgJRMQoEYmFzZRIEUWxvdyIDTW9kChYKAlExCgRiYXNlEgVRaGlnaCIDRGl2ChsKBFFsb3cKBGF4ZXMSAlEyIglVbnNxdWVlemUKHAoFUWhpZ2gKBGF4ZXMSAlEzIglVbnNxdWVlemUKKgoCUTIKAlEzEgJRNCIGQ29uY2F0KhQKBGF4aXMY////////////AaABAgoZCgJRNAoGc2hhcGVREgJRNSIHUmVzaGFwZQoZCgJRNRICUUYiBENhc3QqCQoCdG8YAaABAgonCgFaCglpbnB1dF9pZHMSAlowIgZHYXRoZXIqCwoEYXhpcxgAoAECChkKAlowEgJaMSIEQ2FzdCoJCgJ0bxgGoAECChUKAloxCgRiYXNlEgRabG93IgNNb2QKFgoCWjEKBGJhc2USBVpoaWdoIgNEaXYKGwoEWmxvdwoEYXhlcxICWjIiCVVuc3F1ZWV6ZQocCgVaaGlnaAoEYXhlcxICWjMiCVVuc3F1ZWV6ZQoqCgJaMgoCWjMSAlo0IgZDb25jYXQqFAoEYXhpcxj///////////8BoAECChkKAlo0CgZzaGFwZVoSAlo1IgdSZXNoYXBlChkKAlo1EgJaRiIEQ2FzdCoJCgJ0bxgBoAECCicKAVMKCWlucHV0X2lkcxICUzAiBkdhdGhlcioLCgRheGlzGACgAQIKGQoCUzAKBGF4ZXMSAlNGIglVbnNxdWVlemUKFQoCUUYKAlpGEgZ2YWx1ZXMiA1N1YgoZCgZ2YWx1ZXMKAlNGEgZzY2FsZWQiA011bAosCgZzY2FsZWQKCnNoYXBlRmluYWwSDWlucHV0c19lbWJlZHMiB1Jlc2hhcGUSDWdsbV9xNF9nYXRoZXIqVgoFgNADgAYQAkIBUWolCghsb2NhdGlvbhIZZW1iZWRfdG9rZW5zX3E0Lm9ubnhfZGF0YWoLCgZvZmZzZXQSATBqEgoGbGVuZ3RoEgg0NTYxMzA1NnABKlwKBIDQAzAQAUIBU2olCghsb2NhdGlvbhIZZW1iZWRfdG9rZW5zX3E0Lm9ubnhfZGF0YWoSCgZvZmZzZXQSCDQ1NjEzMDU2ahIKBmxlbmd0aBIIMTE0MDMyNjRwASpbCgSA0AMYEAJCAVpqJQoIbG9jYXRpb24SGWVtYmVkX3Rva2Vuc19xNC5vbm54X2RhdGFqEgoGb2Zmc2V0Egg1NzAxNjMyMGoRCgZsZW5ndGgSBzE0MjU0MDhwASoXCgEBEAc6Cv///////////wFCBGF4ZXMqEwoBBBAHOgQAADAgQgZzaGFwZVEqEwoBBBAHOgQAADABQgZzaGFwZVoqFwoBAxAHOgQAAIAMQgpzaGFwZUZpbmFsKg4KAQEQBioBEEIEYmFzZVo0CglpbnB1dF9pZHMSJwolCAcSIQoMEgpiYXRjaF9zaXplChESD3NlcXVlbmNlX2xlbmd0aGI9Cg1pbnB1dHNfZW1iZWRzEiwKKggBEiYKDBIKYmF0Y2hfc2l6ZQoREg9zZXF1ZW5jZV9sZW5ndGgKAwiADEIECgAQFQ=='),b=>b.charCodeAt(0));
      }
      report('model');
      const config=JSON.parse(new TextDecoder().decode(files['model/config.json']));
      // Quantized graphs have one external weight file each.
      model=await library.GlmOcrForConditionalGeneration.from_pretrained('model',{
        config, dtype:'q4', device:gpu?'webgpu':'wasm', use_external_data_format:true, local_files_only:true
      });
      processor=await library.Glm46VProcessor.from_pretrained('model',{local_files_only:true});
      prompt=processor.apply_chat_template([{role:'user',content:[{type:'image'},{type:'text',text:'Text Recognition:'}]}],{add_generation_prompt:true});
    } finally {
      urls.forEach(url=>URL.revokeObjectURL(url));
      for(const key of Object.keys(files)) delete files[key];
    }
  }

  // Horizontal projection separates text at whitespace. Record ink bounds in
  // source pixels so the PDF overlay can retain the scan's original coordinates.
  function textBands(pixels,width,height) {
    const bins=new Uint32Array(256);
    const luminance = offset => (77*pixels[offset]+150*pixels[offset+1]+29*pixels[offset+2])>>8;
    for(let offset=0;offset<pixels.length;offset+=4) bins[luminance(offset)]++;
    let weighted=0;
    for(let value=0;value<256;value++) weighted+=value*bins[value];
    let weight=0,sum=0,threshold=0,best=0;
    const total=width*height;
    for(let value=0;value<255;value++) {
      weight+=bins[value];sum+=value*bins[value];
      if(!weight || weight===total) continue;
      const diff=sum/weight - (weighted-sum)/(total-weight);
      const score=weight*(total-weight)*diff*diff;
      if(score>best){best=score;threshold=value;}
    }
    if(!best) return [];
    threshold=Math.min(210,threshold);
    const bands=[];
    let box, gap=0;
    for(let y=0;y<height;y++) {
      let left=width,right=-1,count=0;
      for(let x=0;x<width;x++) if(luminance(4*(y*width+x))<=threshold){
        left=Math.min(left,x);right=x;count++;
      }
      if(count>=2) {
        if(!box || gap>Math.max(2,Math.min(8,Math.round((box[3]-box[1])*0.2)))) {
          if(box) bands.push(box);
          box=[left,y,right+1,y+1];
        } else {box[0]=Math.min(left,box[0]);box[2]=Math.max(right+1,box[2]);box[3]=y+1;}
        gap=0;
      } else gap++;
    }
    if(box) bands.push(box);
    return bands.filter(([x,y,r,b])=>r-x>=3 && b-y>=3);
  }

  async function recognize(canvas,box) {
    const [x,y,right,bottom]=box;
    const w=right-x,h=bottom-y;
    // The vision processor independently rounds width and height to a grid.
    // Fit the ink at three merged-patch heights and center it on an aligned
    // white canvas. Long lines use the width budget to limit GPU work.
    const vision = processor.image_processor;
    const cell = vision.patch_size * vision.merge_size;
    const margin = Math.max(3, Math.ceil(h * 0.2));
    const scale = Math.min(3 * cell / h, 45 * cell / (w + 2 * margin), 8 * cell / (h + 2 * margin));
    const rows = Math.max(1, Math.ceil((h + 2 * margin) * scale / cell));
    const minCells = Math.ceil(vision.min_pixels / (cell * cell * vision.config.temporal_patch_size));
    const cols = Math.max(1, Math.ceil((w + 2 * margin) * scale / cell), Math.ceil(minCells / rows));
    const width = cols * cell, height = rows * cell;
    const crop = new OffscreenCanvas(width,height), ctx = crop.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
    const inkWidth = w * scale, inkHeight = h * scale;
    ctx.drawImage(canvas,x,y,w,h,(width - inkWidth)/2,(height - inkHeight)/2,inkWidth,inkHeight);
    const rgba=ctx.getImageData(0,0,width,height).data;
    const image=new library.RawImage(rgba,width,height,4).rgb();
    const inputs=await processor(prompt,image);
    let ids, generated;
    try {
      const maxTokens=Math.min(512,Math.max(96,Math.ceil(w/h*8)));
      ids=await model.generate({...inputs,do_sample:false,max_new_tokens:maxTokens});
      generated=ids.slice(null,[inputs.input_ids.dims.at(-1),null]);
      if (generated.dims.at(-1) === maxTokens) failed('glmLimit','Line reached its token limit.');
      return processor.batch_decode(generated,{skip_special_tokens:true})[0].trim();
    } finally {
      for(const value of [generated,ids,...Object.values(inputs)]) value?.dispose?.();
    }
  }

  async function page({rgba,width,height}) {
    if(!model || !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
       width<=0||height<=0||width*height>16000000||rgba?.byteLength!==width*height*4)
      failed('glmLimit','Invalid GLM-OCR page size');
    const canvas=new OffscreenCanvas(width,height);
    const image=rgba instanceof Uint8ClampedArray?rgba:new Uint8ClampedArray(rgba);
    canvas.getContext('2d').putImageData(new ImageData(image,width,height),0,0);
    const boxes=textBands(image,width,height),lines=[];
    for(const [index,box] of boxes.entries()) {
      report('recognize',index,boxes.length);
      const text=await recognize(canvas,box);
      if(text) lines.push({text,box});
    }
    if(boxes.length) report('recognize',boxes.length,boxes.length);
    return lines;
  }
  let pending=Promise.resolve();
  self.onmessage=({data})=>{
    pending=pending.then(async()=>{
      if(lost) throw Error('GPU device lost');
      if(data.type==='init'){await initialize(data.files,data.gpu);self.postMessage({type:'ready'});}
      else if(data.type==='page')self.postMessage({type:'result',lines:await page(data)});
      else throw Error('Unknown GLM-OCR request');
    }).catch(error=>{
      const message=String(error.message||error);
      const code=['PACK_INVALID','glmUnsupported','glmMemory','glmLimit'].includes(error?.code)?error.code:(/out of memory|allocat.*fail|memory limit|insufficient memory/i.test(message) ? 'glmMemory' : 'glmFailure');
      self.postMessage({type:'error',code,reason:stage});
    });
  };
}
if (typeof document === 'undefined') {
  pdf4AgentGlmWorker();
  if(self.name==='m4a-document') self.postMessage({type:'loaded'});
}
else globalThis.Pdf4AgentGlmWorkerSource = '(' + pdf4AgentGlmWorker.toString() + ')()';
