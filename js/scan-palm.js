import './document-resources.js';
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
async function createWorker(signal,retry) {
  if (location.protocol!=='file:')return globalThis.Model4AgentResources.worker(new URL('js/scan-palm-worker.js',location.href),signal,retry);
  const url=URL.createObjectURL(new Blob(['(',globalThis.Pdf4AgentPalmWorker.toString(),')()'],{type:'text/javascript'}));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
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
export async function palmScore(blob,{signal,onProgress=()=>{},onBackend}={}) {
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
    const resources=globalThis.Model4AgentResources;
    let assets,retried=false;
    const retry=()=>{retried=true;};
    const asset=(path,key)=>resources.scan(path,new URL(path,location.href),key,control,retry);
    if (!worker) {
      onProgress(.12);
      const palm=await asset('vendor/scan/palm.js','Pdf4AgentPalmWeights');
      onProgress(.25);
      const {ortJS,wasmLoader,wasmBinary}=await asset('vendor/scan/docaligner.js','Pdf4AgentScanAssets');
      assets={ortJS,wasmLoader,wasmBinary,palm};
      control.throwIfAborted();
      worker=await createWorker(control,retry);
    }
    onProgress(assets?.palm ? .42 : .8);
    control.throwIfAborted();
    const score=await resources.scanRequest(worker,{assets,rgba},control,onProgress,'score');
    control.throwIfAborted();
    resources.scanned(onBackend,retried);
    control.throwIfAborted();
    idle=setTimeout(release,60000);
    onProgress(1);
    control.throwIfAborted();
    return score;
  } catch (e) { release();throw e; }
  finally { active=null;signal?.removeEventListener('abort',stop); }
}
