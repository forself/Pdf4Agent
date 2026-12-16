import './scan-palm-worker.js';

// On-demand advisory palm score for a selected frame. No content is changed.
let active,worker,idle;
function release() {
  clearTimeout(idle);
  worker?.terminate();
  worker=null;
}
export function disposePalm() {
  active?.abort();
  release();
}
function createWorker() {
  if (location.protocol!=='file:') return new Worker(new URL('js/scan-palm-worker.js',location.href));
  const url=URL.createObjectURL(new Blob(['(',globalThis.Pdf4AgentPalmWorker.toString(),')()'],{type:'text/javascript'}));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}
function asset(path,key,signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const clear=()=>{
      script.onload=script.onerror=null;
      script.remove();
      signal.removeEventListener('abort',cancel);
    };
    const cancel=()=>{
      clear();
      script.onload=()=>{ delete globalThis[key]; };
      reject(signal.reason);
    };
    script.onload=()=>{
      const value=globalThis[key];
      delete globalThis[key];
      clear();
      if (value) resolve(value);
      else reject(Error('Missing palm asset'));
    };
    script.onerror=()=>{clear();reject(Error('Unavailable palm asset'));};
    const pin=globalThis.Pdf4AgentPins?.hashes[path];
    if (pin && location.protocol!=='file:') {
      script.integrity='sha256-'+btoa(pin.match(/../g).map(n=>String.fromCharCode(parseInt(n,16))).join(''));
    }
    script.src=new URL(path,location.href).href;
    signal.addEventListener('abort',cancel,{once:true});
    document.head.append(script);
  });
}
async function pixels(blob,signal) {
  const image=await createImageBitmap(blob);
  const canvas=document.createElement('canvas');
  try {
    signal.throwIfAborted();
    canvas.width=canvas.height=192;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='black';ctx.fillRect(0,0,192,192);
    const k=192/Math.max(image.width,image.height);
    const w=Math.max(1,Math.floor(image.width*k)),h=Math.max(1,Math.floor(image.height*k));
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,(192-w)>>1,(192-h)>>1,w,h);
    return ctx.getImageData(0,0,192,192).data;
  } finally { image.close();canvas.width=0; }
}
export async function palmScore(blob,{signal,onProgress=()=>{}}={}) {
  signal?.throwIfAborted();
  if (active) throw Error('Palm detector busy');
  clearTimeout(idle);
  const job=active=new AbortController(),stop=()=>job.abort();
  const control=job.signal;
  signal?.addEventListener('abort',stop,{once:true});
  try {
    onProgress(.03);
    control.throwIfAborted();
    const rgba=await pixels(blob,control);
    control.throwIfAborted();
    let assets;
    if (!worker) {
      onProgress(.12);
      const palm=await asset('vendor/scan/palm.js','Pdf4AgentPalmWeights',control);
      onProgress(.25);
      const {ortJS,wasmLoader,wasmBinary}=await asset('vendor/scan/docaligner.js','Pdf4AgentScanAssets',control);
      assets={ortJS,wasmLoader,wasmBinary,palm};
      control.throwIfAborted();
      worker=createWorker();
    }
    onProgress(assets?.palm ? .42 : .8);
    control.throwIfAborted();
    const score=await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Palm detector unavailable'));
      control.addEventListener('abort',()=>reject(control.reason),{once:true});
      worker.onerror=worker.onmessageerror=fail;
      worker.onmessage=({data})=>{
        if (data.error) return fail();
        if (data.progress) {
          try { onProgress(data.progress); } catch (e) { reject(e); }
        } else resolve(data.score);
      };
      worker.postMessage({assets,rgba},[rgba.buffer]);
    });
    control.throwIfAborted();
    worker.onmessage=worker.onerror=worker.onmessageerror=null;
    idle=setTimeout(release,60000);
    onProgress(1);
    control.throwIfAborted();
    return score;
  } catch (e) { release();throw e; }
  finally { active=null;signal?.removeEventListener('abort',stop); }
}
