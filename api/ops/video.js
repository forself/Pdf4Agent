// Page capture from a recorded video, shared by the browser API and MCP.
// Selection, hand recovery and warnings come from the scanner's own engine.
export {videoType} from './schema.js';
import {extractVideo,captureFrame,sampleFrame} from '../../js/scan-video-engine.js';

// Same bounds as the scan workspace: candidate images, not the video file.
const budget=180*1048576, maxPages=200;
const notes={
  blur:'may be blurred',low:'has few steady frames or a low resolution',
  motion:'moved while a covered area was compared; the hand was not removed',
  cover:'may be partly covered by a hand or finger',
  similar:'looks similar to the previous page; check for a duplicate',
  recovered:'was partly restored from other frames where a hand covered it',
  hand:'shows a hand according to the palm model'
};
export const clock=sec=>{
  const cs=Math.round(sec*100);
  return Math.floor(cs/6000)+':'+(cs%6000/100).toFixed(2).padStart(5,'0');
};
export const describe=(page,time,keys)=>keys.filter(k=>notes[k]).map(k=>'Page '+page+' ('+clock(time)+') '+notes[k]+'.');

export class VideoError extends Error {
  constructor(code,message) {super(message);this.code=code;}
}
const unreadable=()=>new VideoError('VIDEO_UNSUPPORTED','This browser cannot decode the video. Codec support differs between Chrome, Edge and Chromium. '+
  'HEVC (H.265), the iPhone "High Efficiency" setting, needs hardware support. Re-export it as an H.264 MP4 and try again.');

async function open(blob,signal,work) {
  const video=document.createElement('video'), url=URL.createObjectURL(blob);
  video.muted=true;video.playsInline=true;video.preload='auto';
  // Keep the element attached and rendered. Chromium may suspend decoding
  // for a detached or display:none video.
  Object.assign(video.style,{position:'fixed',left:'0',top:'0',width:'320px',opacity:'0',pointerEvents:'none'});
  document.body.append(video);
  try {
    const loaded=new Promise((resolve,reject)=>{
      video.onloadeddata=()=>resolve();
      video.onerror=()=>reject(unreadable());
      signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
    });
    video.src=url;
    await loaded;
    video.onloadeddata=video.onerror=null;
    if (!video.videoWidth) throw unreadable();
    return await work(video);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof VideoError) throw error;
    if (error.message==='limit') throw new VideoError('RESOURCE_LIMIT',
      'The video is too long or yields too many pages. The limits are 24 minutes, '+maxPages+' pages and 180 MiB of candidate images. Split the video.');
    if (error.message==='video') throw unreadable();
    throw error;
  } finally {
    video.removeAttribute('src');video.load();video.remove();
    URL.revokeObjectURL(url);
  }
}
async function finiteDuration(video,signal) {
  // MediaRecorder WebM files may have no duration until the end was reached.
  if (video.duration===Infinity) await seek(video,1e9,signal);
  return video.duration;
}
function seek(video,time,signal) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const stop=fn=>value=>{
      clearTimeout(timer);video.onseeked=video.onerror=null;
      signal?.removeEventListener('abort',cancel);fn(value);
    };
    const done=stop(resolve), fail=stop(reject), cancel=()=>fail(signal.reason);
    const timer=setTimeout(()=>fail(Error('video')),15000);
    signal?.addEventListener('abort',cancel,{once:true});
    video.onseeked=()=>done();video.onerror=()=>fail(Error('video'));
    video.currentTime=time;
  });
}

/** Every steady page with its alternatives, as in the web review step. */
export function readVideo(blob,{signal,onProgress=()=>{}}={}) {
  return open(blob,signal,async video=>{
    const pages=[];
    await extractVideo(video,null,{signal,onProgress,maxBytes:budget,onPage:page=>pages.push(page)});
    const info={duration:video.duration,width:video.videoWidth,height:video.videoHeight};
    if (!pages.length) throw new VideoError('NO_PAGES','No steady page was found in this video ('+clock(info.duration)+
      '). Hold each page still for about half a second. To capture exact moments, call video-pages with times.');
    return {...info,pages};
  });
}
/** Exact moments, equivalent to the timeline and Insert in the web review. */
export function readMoments(blob,times,{signal,onProgress=()=>{}}={}) {
  return open(blob,signal,async video=>{
    const duration=await finiteDuration(video,signal), pages=[];
    let total=0;
    for (const [i,time] of times.entries()) {
      if (time>duration) throw new VideoError('VALIDATION_ERROR','times['+i+'] is after the end of the video ('+duration.toFixed(2)+' seconds).');
      const at=Math.min(time,Math.max(0,duration-.02));
      if (video.currentTime!==at) await seek(video,at,signal);
      const {coverage,blur}=sampleFrame(video,at);
      const image=await captureFrame(video,at,{signal}), warnings=[];
      if ((total+=image.size)>budget) throw Error('limit');
      if (coverage>.003) warnings.push('cover');
      if (blur) warnings.push('blur');
      pages.push({image,time:at,frames:[],warnings});
      onProgress((i+1)/times.length);
    }
    return {duration,width:video.videoWidth,height:video.videoHeight,pages};
  });
}

/** Split an open spread. The spine is a percentage of the width. */
export async function halves(image,{spine=50,rtl=false},signal) {
  const bitmap=await createImageBitmap(image), canvas=document.createElement('canvas');
  try {
    const w=bitmap.width, x=Math.round(w*spine/100), parts=[];
    canvas.height=bitmap.height;
    for (const [start,width] of [[0,x],[x,w-x]]) {
      signal?.throwIfAborted();
      canvas.width=width;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,width,bitmap.height);
      ctx.drawImage(bitmap,-start,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.96));
      if (!blob?.size) throw Error('The page could not be split.');
      parts.push(blob);
    }
    return rtl?parts.reverse():parts;
  } finally {bitmap.close();canvas.width=0;}
}
