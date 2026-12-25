/** Dispatch for the agent operations. Each returns {outputs?, data?, warnings?}. */
import {readVideo,readMoments,halves,describe} from './video.js';

const bytesOf=async blob=>new Uint8Array(await blob.arrayBuffer());
const number=n=>String(n).padStart(3,'0');
const round=n=>Math.round(n*1000)/1000;

async function videoPages({files,options,signal,progress}) {
  const {times,frames,handCheck,bookSpread}=options, blob=files[0].blob, share=handCheck?.8:1;
  const read=times?readMoments(blob,times,{signal,onProgress:p=>progress(p*share,'Reading the video')})
    :readVideo(blob,{signal,onProgress:p=>progress(p*share,'Finding steady pages')});
  const {pages,...video}=await read, items=[];
  pages.forEach((page,i)=>{
    const add=(image,time,warnings,choice)=>items.push({image,page:i+1,choice,time:round(time),warnings});
    add(page.image,page.time,[...page.warnings],0);
    if (frames==='all' || frames==='flagged' && page.warnings.some(k=>k!=='recovered')) {
      page.frames.filter(frame=>frame.image!==page.image).forEach((frame,j)=>add(frame.image,frame.time,frame.covered?['cover']:[],j+1));
    }
  });
  if (handCheck) {
    const {palmScores}=await import('./palm.js');
    const scores=await palmScores(items.map(item=>item.image),{signal,onProgress:p=>progress(share+p*(1-share),'Checking for hands')});
    scores.forEach((score,i)=>{items[i].handScore=round(score);if (score>=.55) items[i].warnings.push('hand');});
  }
  const outputs=[], warnings=[];
  for (const {image,...page} of items) {
    signal.throwIfAborted();
    if (!page.choice) warnings.push(...describe(page.page,page.time,page.warnings));
    const name='page-'+number(page.page)+(page.choice?'-choice-'+page.choice:'');
    const parts=bookSpread?await halves(image,bookSpread,signal):[image];
    for (const [i,part] of parts.entries()) outputs.push({name:name+(parts.length>1?'-'+'ab'[i]:'')+'.jpg',mime:'image/jpeg',bytes:await bytesOf(part),
      page:parts.length>1?{...page,half:i+1}:page});
  }
  return {outputs,warnings,video:{...video,duration:round(video.duration),pages:pages.length}};
}

// Load each engine only when its operation is called.
const operations={
  'video-pages':()=>videoPages,
  view:async()=>(await import('./view.js')).view,
  'analyze-images':async()=>(await import('./view.js')).analyzeImages,
  'read-blocks':async()=>(await import('./blocks.js')).readBlocks,
  'edit-blocks':async()=>(await import('./blocks.js')).editBlocks,
  'ocr-review':async()=>(await import('./handwriting.js')).ocrReview,
  'handwriting-dictionary':async()=>(await import('./handwriting.js')).handwritingDictionary,
  'translation-project':async()=>(await import('./translation.js')).translationProject,
  'translation-edit':async()=>(await import('./translation.js')).translationEdit,
  'library-update':async()=>(await import('./library.js')).libraryUpdate,
  'library-query':async()=>(await import('./library.js')).libraryQuery
};
export async function runOperation(id,context) {return (await operations[id]())(context);}
