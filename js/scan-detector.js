/* DocAligner LCNet100. Predictions are suggestions; the four handles remain editable.
 * Weights, run-time attribution and corresponding source: licenses/scan/.
 */
(() => {
  'use strict';
  function detectorWorker() {
    const hashes = {
      ortJS:'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d',
      wasmLoader:'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
      wasmBinary:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
      model:'f4117b786e3a18470f3865c93f3c2bd69d9b998edd60f385574a5c665e79594e'
    };
    let session;
    async function unpack(key, value) {
      let compressed;
      if (Uint8Array.fromBase64) compressed = Uint8Array.fromBase64(value);
      else {
        const bytes = atob(value);
        compressed = new Uint8Array(bytes.length);
        for (let i=0; i<bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
      }
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      const bytes = await new Response(stream).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('') !== hashes[key]) {
        throw Error('Invalid scan resource');
      }
      return bytes;
    }
    async function initialize(assets) {
      const urls = [];
      async function resource(key, type) {
        const url = URL.createObjectURL(new Blob([await unpack(key,assets[key])], {type}));
        urls.push(url);
        return url;
      }
      try {
        importScripts(await resource('ortJS','text/javascript'));
        const wasm = self.ort.env.wasm;
        wasm.numThreads = 1;
        wasm.proxy = false;
        wasm.wasmPaths = {
          mjs:await resource('wasmLoader','text/javascript'),
          wasm:await resource('wasmBinary','application/wasm')
        };
        self.postMessage({progress:0.55});
        const model = await unpack('model',assets.model);
        self.postMessage({progress:0.7});
        session = await self.ort.InferenceSession.create(model,{executionProviders:['wasm']});
      } finally {
        for (const url of urls) URL.revokeObjectURL(url);
      }
    }

    // Find the dominant connected peak in each heatmap. Avoid averaging peaks
    // on two competing documents, which can put a handle through printed text.
    function peak(map,w,h) {
      const queue = new Int32Array(map.length);
      let best = 0, point = null;
      for (let i=0; i<map.length; i++) {
        if (!(map[i] >= 0.3)) continue;
        let count=1, x=0, y=0, sum=0;
        queue[0] = i;
        map[i] = -map[i];
        for (let j=0; j<count; j++) {
          const k=queue[j], u=k%w, v=Math.floor(k/w), weight=-map[k];
          x += (u+0.5)*weight;
          y += (v+0.5)*weight;
          sum += weight;
          for (let row=Math.max(0,v-1); row<=Math.min(h-1,v+1); row++) {
            for (let col=Math.max(0,u-1); col<=Math.min(w-1,u+1); col++) {
              const next = row*w+col;
              if (map[next]>=0.3) { map[next]=-map[next]; queue[count++]=next; }
            }
          }
        }
        if (sum>best) { best=sum; point=[x/(sum*w),y/(sum*h)]; }
      }
      return point;
    }
    // On tightly ruled pages the neural peaks sometimes bound the printed
    // area. Check for a continuous lighter-to-darker paper edge just outside
    // each prediction. Only move a side if most of its samples agree on a line.
    function paperSide(a,b,lum) {
      const x=a[0]*256, y=a[1]*256, dx=b[0]*256-x, dy=b[1]*256-y;
      const len=Math.hypot(dx,dy), nx=dy/len, ny=-dx/len;
      const along=(u,v,d)=>{
        const i=Math.floor(u+d*nx), j=Math.floor(v+d*ny);
        return i<0 || j<0 || i>=256 || j>=256 ? NaN : lum[j*256+i];
      };
      const hits=[];
      for (let k=0; k<33; k++) {
        const t=0.1+0.025*k, u=x+dx*t, v=y+dy*t;
        let best=24, distance;
        for (let s=-4; s<=46; s++) {
          // Thin black rules have no sustained change across this strip.
          const drop=Math.min(along(u,v,s-2),along(u,v,s-4))-
            Math.max(along(u,v,s+2),along(u,v,s+4));
          const score=(drop+along(u,v,s-1)-along(u,v,s+1))/2;
          if (drop>16 && score>best) { best=score; distance=s; }
        }
        if (distance!==undefined) hits.push([t,distance]);
      }
      let inliers=[];
      for (const [t,d] of hits) {
        for (const [t2,d2] of hits) {
          if (t2-t<0.4) continue;
          const slope=(d2-d)/(t2-t);
          if (Math.abs(slope)>0.33*len) continue;
          const fit=hits.filter(([u,w])=>Math.abs(w-d-(u-t)*slope)<2);
          if (fit.length>inliers.length) inliers=fit;
        }
      }
      if (inliers.length<22) return [x,y,dx,dy];
      let st=0,sd=0,stt=0,std=0;
      for (const [t,d] of inliers) { st+=t; sd+=d; stt+=t*t; std+=t*d; }
      const n=inliers.length, slope=(n*std-st*sd)/(n*stt-st*st), offset=(sd-st*slope)/n;
      return [x+offset*nx,y+offset*ny,dx+slope*nx,dy+slope*ny];
    }
    function refine(points,rgba) {
      if (!points) return null;
      const lum=new Uint8Array(256*256);
      for (let i=0; i<lum.length; i++) lum[i]=(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4;
      const sides=points.map((p,i)=>paperSide(p,points[(i+1)%4],lum));
      const adjusted=[];
      for (let i=0; i<4; i++) {
        const [x,y,dx,dy]=sides[i], [u,v,du,dv]=sides[(i+3)%4];
        const t=((u-x)*dv-(v-y)*du)/(dx*dv-dy*du);
        const a=(x+t*dx)/256, b=(y+t*dy)/256;
        if (!Number.isFinite(a+b) || a<0 || b<0 || a>1 || b>1 ||
            Math.hypot(a-points[i][0],b-points[i][1])>0.21) return points;
        adjusted.push([a,b]);
      }
      return convex(adjusted) || points;
    }
    function corners(output) {
      const [batch,channels,h,w] = output.dims, size=h*w;
      if (batch!==1 || channels!==4 || !size) throw Error('Unexpected scan output');
      const points = [0,1,2,3].map(i=>peak(output.data.subarray(i*size,(i+1)*size),w,h));
      if (points.some(p=>!p)) return null;
      return convex(points);
    }
    function convex(points) {
      // Require four distinct, convex corners, clockwise in image coordinates.
      let area=0;
      for (let i=0; i<4; i++) {
        const [ax,ay]=points[i], [bx,by]=points[(i+1)%4], [cx,cy]=points[(i+2)%4];
        if ((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)<0.008 || Math.hypot(bx-ax,by-ay)<0.055) return null;
        area += ax*by-bx*ay;
      }
      return area>0.1 ? points : null;
    }
    self.onmessage = async ({data:{assets,rgba}}) => {
      let input, outputs;
      try {
        if (!session) await initialize(assets);
        self.postMessage({progress:0.88});
        // Reproduce DocAligner's OpenCV BGR input, 256 x 256 NCHW, range [0,1].
        const n=256*256, values=new Float32Array(3*n);
        for (let i=0; i<n; i++) {
          values[i]=rgba[4*i+2]/255;
          values[n+i]=rgba[4*i+1]/255;
          values[n*2+i]=rgba[i*4]/255;
        }
        input = new self.ort.Tensor('float32',values,[1,3,256,256]);
        outputs = await session.run({img:input});
        self.postMessage({points:refine(corners(outputs.heatmap),rgba)});
      } catch {
        self.postMessage({error:true});
      } finally {
        input?.dispose();
        for (const output of Object.values(outputs||{})) output.dispose();
      }
    };
  }

  if (typeof document==='undefined') return detectorWorker();
  const src = document.currentScript.src;
  const assetsURL = new URL('../vendor/scan/docaligner.js',src);
  const cancelled = () => new DOMException('Cancelled','AbortError');
  let worker, active, generation=0, queue=Promise.resolve(), idle;
  function release() {
    clearTimeout(idle);
    worker?.terminate();
    worker=null;
  }
  function dispose() {
    generation++;
    active?.abort();
    release();
  }
  function load(signal) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const clean=()=>{
        script.remove();
        script.onload=script.onerror=null;
        signal.removeEventListener('abort',abort);
      };
      const abort=()=>{
        clean();
        // Removing a pending script cannot always cancel a cache read.
        script.onload=()=>{ delete globalThis.Pdf4AgentScanAssets; };
        reject(cancelled());
      };
      script.onerror=()=>{ clean(); reject(Error('Scan resource unavailable')); };
      script.onload=()=>{
        const assets=globalThis.Pdf4AgentScanAssets;
        delete globalThis.Pdf4AgentScanAssets;
        clean();
        if (assets) resolve(assets);
        else reject(Error('Empty scan resource'));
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
    // HTTP pages forbid blob script imports. A dedicated same-origin worker
    // uses its own policy. For file:// the blob worker is entirely local.
    if (location.protocol!=='file:') return new Worker(src);
    const url=URL.createObjectURL(new Blob(['(',detectorWorker.toString(),')()'],{type:'text/javascript'}));
    try { return new Worker(url); }
    finally { URL.revokeObjectURL(url); }
  }
  async function run(canvas,signal,progress) {
    clearTimeout(idle);
    signal.throwIfAborted();
    const small=document.createElement('canvas');
    small.width=small.height=256;
    const ctx=small.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,256,256);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(canvas,0,0,256,256);
    const rgba=ctx.getImageData(0,0,256,256).data;
    small.width=small.height=0;
    progress(0.05);
    signal.throwIfAborted();
    const assets=worker ? null : await load(signal);
    signal.throwIfAborted();
    progress(assets ? 0.4 : 0.8);
    signal.throwIfAborted();
    worker ??= createWorker();
    const points=await new Promise((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(cancelled()),{once:true});
      const fail=()=>reject(Error('Scan detector unavailable'));
      worker.onerror=worker.onmessageerror=fail;
      worker.onmessage=({data})=>{
        if (data.error) fail();
        else if (data.progress) progress(data.progress);
        else resolve(data.points);
      };
      worker.postMessage({assets,rgba},[rgba.buffer]);
    });
    signal.throwIfAborted();
    worker.onmessage=worker.onerror=worker.onmessageerror=null;
    idle=setTimeout(release,60000);
    progress(1);
    return points;
  }
  function detect(canvas,{signal,onProgress=()=>{}}={}) {
    const batch=generation;
    const job=queue.then(async()=>{
      if (signal?.aborted || generation!==batch) throw cancelled();
      const control=active=new AbortController();
      const abort=()=>control.abort();
      signal?.addEventListener('abort',abort,{once:true});
      try { return await run(canvas,control.signal,onProgress); }
      catch (error) { release(); throw error; }
      finally { active=null; signal?.removeEventListener('abort',abort); }
    });
    queue=job.catch(()=>{});
    return job;
  }
  globalThis.PdfScanDetector=Object.freeze({detect,dispose});
})();
