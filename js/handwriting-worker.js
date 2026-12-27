/* PP-OCRv6 inference for horizontal handwritten text. Runs in a dedicated worker. */
function pdf4AgentHandwritingWorker() {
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

  let detector, recognizer, characters, correction;
  let pending = Promise.resolve();

  async function initialize({ppGPU, runtime, models, reportProgress, smartCorrection, correctionData}) {
    if (recognizer) throw Error('Handwriting models are already loaded');
    const urls = [];
    function blobUrl(bytes, type) {
      const url = URL.createObjectURL(new Blob([bytes], {type}));
      urls.push(url);
      return url;
    }
    try {
      importScripts(blobUrl(ppGPU ? ppGPU[0] : runtime.ortJS, 'text/javascript'));
      self.ort.env.logLevel = 'error';
      self.ort.env.wasm.numThreads = 1;
      self.ort.env.wasm.proxy = false;
      // Emscripten needs an explicit locateFile target when its ES module has a blob URL.
      if (ppGPU) {
        self.ort.env.wasm.wasmBinary=await ppGPU[1].arrayBuffer();
        await bindGPU(self.ort.env);
      } else self.ort.env.wasm.wasmPaths = {
        mjs:blobUrl(runtime.wasmLoader, 'text/javascript'),
        wasm:blobUrl(runtime.wasmBinary, 'application/wasm')
      };
      const table = JSON.parse(new TextDecoder().decode(models.dictionary));
      if (!Array.isArray(table) || table.length !== 18708 || table.some(c => typeof c !== 'string')) {
        throw Error('Invalid handwriting character dictionary');
      }
      characters = ['', ...table, ' ']; // CTC blank and Paddle's additional space character.
      const options = {executionProviders:ppGPU?[{name:'webgpu',storageBufferCacheMode:'simple'},'wasm']:['wasm'], graphOptimizationLevel:'all'};
      if (reportProgress) self.postMessage({type:'progress', stage:'detector'});
      detector = await self.ort.InferenceSession.create(models.detector, options);
      if (reportProgress) self.postMessage({type:'progress', stage:'recognizer'});
      recognizer = await self.ort.InferenceSession.create(models.recognizer, options);
      if (smartCorrection) {
        if (reportProgress) self.postMessage({type:'progress', stage:'correction'});
        try {
          if (typeof createHandwritingCorrection === 'undefined') {
            importScripts('handwriting-correction.js', 'handwriting-correction-data.js');
          }
          correction = await createHandwritingCorrection(correctionData ?? self.Pdf4AgentCorrectionData, characters);
        } catch {
          throw Object.assign(Error('Handwriting correction unavailable'), {code:'correctionUnavailable'});
        }
      }
    } finally {
      urls.forEach(url => URL.revokeObjectURL(url));
    }
  }

  function scaledPixels(page, box, width, height) {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(page, box[0], box[1], box[2]-box[0], box[3]-box[1], 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  }

  async function runModel(session, data, width, height) {
    const input = new self.ort.Tensor('float32', data, [1, 3, height, width]);
    try {
      const result = await session.run({[session.inputNames[0]]:input});
      const out=result[session.outputNames[0]];
      if (device && !out.data.every(Number.isFinite)) {out.dispose();throw Error('Invalid GPU output');}
      return out;
    } finally { input.dispose(); }
  }

  // DB emits a probability map of shrunken text regions. Use eight-connected
  // components, score the mask, then expand each horizontal rectangle using
  // the detector's unclip ratio and map it back to original page pixels.
  function boxesFromMap({data, dims}, pageWidth, pageHeight) {
    const height = dims[2], width = dims[3], area = width*height;
    if (dims.length !== 4 || dims[0] !== 1 || dims[1] !== 1 || area !== data.length) {
      throw Error('Unexpected handwriting detector output');
    }
    const visited = new Uint8Array(area), queue = new Int32Array(area), boxes = [];
    for (let start=0;start<area;start++) {
      if (visited[start] || data[start] < 0.2) continue;
      let length=1, read=0, minX=width, maxX=0, minY=height, maxY=0, score=0;
      visited[start]=1; queue[0]=start;
      while (read<length) {
        const pos=queue[read++], x=pos%width, y=Math.floor(pos/width);
        minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);
        score+=data[pos];
        for (let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++) {
          const end=yy*width+Math.min(width-1,x+1);
          for(let next=yy*width+Math.max(0,x-1);next<=end;next++) {
            if (!visited[next] && data[next]>=0.2) { visited[next]=1; queue[length++]=next; }
          }
        }
      }
      const bw=maxX-minX+1, bh=maxY-minY+1;
      if (bw<3 || bh<3 || length<8 || score/length<0.4) continue;
      const pad=1.4*bw*bh/(2*(bw+bh));
      const left=Math.max(0,Math.floor((minX-pad)*pageWidth/width));
      const top=Math.max(0,Math.floor((minY-pad)*pageHeight/height));
      const right=Math.min(pageWidth,Math.ceil((maxX+1+pad)*pageWidth/width));
      const bottom=Math.min(pageHeight,Math.ceil((maxY+1+pad)*pageHeight/height));
      boxes.push([left,top,right,bottom]);
    }
    return boxes;
  }

  // Reading order for horizontal lines. Combine nearby word boxes only when
  // their vertical centers align; keep wide column gaps separate.
  function horizontalLines(boxes) {
    boxes.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
    const lines=[];
    for(const box of boxes) {
      const h=box[3]-box[1];
      let best, nearest=Infinity;
      for(const line of lines) {
        const lineHeight=line[3]-line[1], minHeight=Math.min(h,lineHeight);
        const centerGap=Math.abs((box[1]+box[3]-line[1]-line[3])/2);
        const along=box[0]-line[2];
        if(centerGap<=minHeight*0.45 && along<=minHeight && Math.abs(along)<nearest) {
          best=line; nearest=Math.abs(along);
        }
      }
      if(best) {
        best[0]=Math.min(best[0],box[0]); best[1]=Math.min(best[1],box[1]);
        best[2]=Math.max(best[2],box[2]); best[3]=Math.max(best[3],box[3]);
      } else lines.push(box.slice());
    }
    return lines.sort((a,b)=>a[1]-b[1] || a[0]-b[0]);
  }

  async function detect(page) {
    const ratio = Math.min(1280 / Math.max(page.width,page.height), 2);
    const aligned = size => Math.max(32,Math.round(size*ratio/32)*32);
    const width=aligned(page.width), height=aligned(page.height), area=width*height;
    const pixels=scaledPixels(page,[0,0,page.width,page.height],width,height);
    const data=new Float32Array(area*3), means=[0.485,0.456,0.406], stds=[0.229,0.224,0.225];
    for(let c=0;c<3;c++) for(let i=0;i<area;i++) {
      data[c*area+i]=(pixels[i*4+2-c]/255-means[c])/stds[c];
    }
    const result=await runModel(detector,data,width,height);
    try { return horizontalLines(boxesFromMap(result,page.width,page.height)); }
    finally { result.dispose(); }
  }

  async function recognize(page, box) {
    const height=48;
    const scaled=Math.min(3200,Math.max(1,Math.ceil(height*(box[2]-box[0])/(box[3]-box[1]))));
    const width=Math.max(320,scaled), area=height*width;
    const pixels=scaledPixels(page,box,scaled,height);
    const data=new Float32Array(area*3); // Keep model padding at zero after normalization.
    for(let c=0;c<3;c++) for(let y=0;y<height;y++) for(let x=0;x<scaled;x++) {
      data[c*area+y*width+x]=pixels[4*(y*scaled+x)+2-c]/127.5-1;
    }
    const output=await runModel(recognizer,data,width,height);
    try {
      const [batch,steps,classes]=output.dims;
      if(batch!==1 || classes!==characters.length) throw Error('Handwriting dictionary and model do not match');
      const labels=output.data;
      let previous=-1, text='', count=0, score=0;
      const layers = correction ? [] : null;
      for(let step=0;step<steps;step++) {
        const row=step*classes;
        let best=0;
        for(let j=1;j<classes;j++) if(labels[row+j]>labels[row+best]) best=j;
        if(best!==previous && best!==0) {
          text+=characters[best]; count++; score+=labels[row+best];
          if (correction) layers.push(correction.choices(labels, row, best));
        }
        previous=best;
      }
      const line = {text:text.trim(), box, confidence:count ? score/count : 0};
      if (correction && line.text) {
        const corrected = correction.decode(layers);
        if (corrected !== line.text) {
          line.originalText = line.text;
          line.text = corrected;
        }
      }
      return line;
    } finally { output.dispose(); }
  }

  // Map all four corners of the detected box back to the pixel grid of the
  // original PDF so text selections stay over the unchanged scan.
  function originalBox(box, rotation) {
    if (!rotation) return box;
    const {cos,sin,w,h,rw,rh} = rotation;
    const xs = [], ys = [];
    for (const x of [box[0],box[2]]) for (const y of [box[1],box[3]]) {
      xs.push(cos * (x - rw/2) + sin * (y - rh/2) + w/2);
      ys.push(-sin * (x - rw/2) + cos * (y - rh/2) + h/2);
    }
    return [Math.max(0,Math.floor(Math.min(...xs))),Math.max(0,Math.floor(Math.min(...ys))),
      Math.min(w,Math.ceil(Math.max(...xs))),Math.min(h,Math.ceil(Math.max(...ys)))];
  }

  async function readPage({rgba,width,height,scale}) {
    if (!recognizer) throw Error('Handwriting models are not loaded');
    if(!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<1 || height<1 ||
        width*height>16000000 || rgba.byteLength!==width*height*4) throw Error('Invalid handwriting page dimensions');
    let canvas=new OffscreenCanvas(width,height);
    const data=rgba instanceof Uint8ClampedArray?rgba:new Uint8ClampedArray(rgba);
    canvas.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
    let rotation;
    if (scale === 3) {
      const prep = ppPreprocess(canvas,'both');
      canvas = prep.canvas;
      rotation = prep.rotation;
    }
    const boxes=await detect(canvas);
    const lines=[];
    for(const box of boxes) {
      const line=await recognize(canvas,box);
      if(line.text) {
        line.box = originalBox(line.box,rotation);
        if(line.box[2]>line.box[0] && line.box[3]>line.box[1]) lines.push(line);
      }
    }
    return lines;
  }

  self.onmessage=({data})=>{
    pending=pending.then(async()=>{
      if(lost) throw Error('GPU device lost');
      if(data.type==='init') { await initialize(data); self.postMessage({type:'ready'}); }
      else if(data.type==='page') self.postMessage({type:'result',lines:await readPage(data)});
      else throw Error('Unknown handwriting worker request');
    }).catch(error=>self.postMessage({type:'error',reason:stage,
      code:error?.code==='correctionUnavailable'?'correctionUnavailable':'handFailure'}));
  };
}

if (typeof document === 'undefined') {
  if (typeof ppPreprocess === 'undefined') importScripts('handwriting-preprocess.js');
  if (self.name==='m4a-document-correction') importScripts('handwriting-correction.js','handwriting-correction-data.js');
  pdf4AgentHandwritingWorker();
  if (self.name==='m4a-document' || self.name==='m4a-document-correction') self.postMessage({type:'loaded'});
}
else globalThis.Pdf4AgentHandwritingWorkerSource = '(' + pdf4AgentHandwritingWorker.toString() + ')()';
