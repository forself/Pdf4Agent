// Hand check for captured pages. Advisory only; no pixels are changed.
const base=new URL('../../',import.meta.url);
function asset(path,key) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL(path,base).href;
    script.onload=()=>{
      const value=globalThis[key];
      delete globalThis[key];script.remove();
      if (value) resolve(value); else reject(Error('The hand model is missing.'));
    };
    script.onerror=()=>{script.remove();reject(Error('The hand model could not load.'));};
    document.head.append(script);
  });
}
async function pixels(blob) {
  const image=await createImageBitmap(blob), canvas=new OffscreenCanvas(192,192), ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='black';ctx.fillRect(0,0,192,192);
  const k=192/Math.max(image.width,image.height), w=Math.max(1,Math.floor(image.width*k)), h=Math.max(1,Math.floor(image.height*k));
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,(192-w)>>1,(192-h)>>1,w,h);
  image.close();
  return ctx.getImageData(0,0,192,192).data;
}
/** One score from 0 to 1 per image, in order. */
export async function palmScores(images,{signal,onProgress=()=>{}}={}) {
  const palm=await asset('vendor/scan/palm.js','Pdf4AgentPalmWeights');
  const {ortJS,wasmLoader,wasmBinary}=await asset('vendor/scan/docaligner.js','Pdf4AgentScanAssets');
  signal?.throwIfAborted();
  const worker=new Worker(new URL('js/scan-palm-worker.js',base)), scores=[];
  try {
    let assets={ortJS,wasmLoader,wasmBinary,palm};
    for (const image of images) {
      const rgba=await pixels(image);
      signal?.throwIfAborted();
      scores.push(await new Promise((resolve,reject)=>{
        signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
        worker.onerror=worker.onmessageerror=()=>reject(Error('The hand model could not run.'));
        worker.onmessage=({data})=>{
          if (data.error) reject(Error('The hand model could not run.'));
          else if (Number.isFinite(data.score)) resolve(data.score);
        };
        worker.postMessage({assets,rgba},[rgba.buffer]);
      }));
      assets=undefined;
      onProgress(scores.length/images.length);
    }
    return scores;
  } finally {worker.terminate();}
}
