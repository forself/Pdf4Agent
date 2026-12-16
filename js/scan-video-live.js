import {sampleFrame,frameChange,captureFrame,buildPage} from './scan-video-engine.js';

// One video frame at a time. Don't queue work while the device is encoding a
// candidate or comparing a page, and never retain the entire camera stream.
async function scan(video,{signal,onPage,onState,onReady,maxBytes}) {
  let previous,saved,interrupted=false,selection=[],pendingBytes=0;
  let latest=-Infinity,clock,count=0,force=false,wake,processing=false;
  const start=performance.now();
  const native=typeof video.requestVideoFrameCallback==='function' && typeof video.cancelVideoFrameCallback==='function';
  const clear=()=>{ selection=[]; pendingBytes=0; };

  function captureNow() {
    if (signal.aborted || force || processing || video.readyState<2 || !video.videoWidth) return;
    force=true;
    onReady(null);
    wake?.();
  }

  function collect(sample) {
    const delta=frameChange(previous,sample);
    const gap=previous && sample.time-previous.time>.8;
    previous=sample;
    const change=saved && frameChange(saved,sample);
    if (delta==='page' || gap) {
      interrupted=true;
      clear();
    }
    if (change==='still') {
      interrupted=false;
      clear();
      onState('turn');
      return;
    }
    // An isolated hand movement on an already saved page should not retrigger
    // capture. Allow a similar-looking page after a larger intervening change.
    if (change==='motion' && !interrupted) {
      onState('turn');
      return;
    }
    const first=selection[0],last=selection.at(-1);
    if (first && (frameChange(first,sample)==='page' || first.w!==sample.w ||
      first.h!==sample.h || sample.time-last.time>.7)) clear();
    if (delta!=='still' || gap || sample.blur) {
      if (!selection.length) onState('hold');
      return;
    }
    onState('steady');
    // Spread the five samples over roughly one second so temporary
    // obstructions aren't present in exactly the same place in each capture.
    const spacing=first?.coverage>.003 ? .27 : .2;
    return !selection.length || sample.time-last.time>=spacing;
  }
  async function inspect(sample,manual) {
    if (manual) {
      clear();
      previous=sample;
      processing=true;
      onState('processing');
    } else if (!collect(sample)) return;
    if (count>=200) throw Error('limit');
    const image=await captureFrame(video,sample.time,{signal});
    // A tap during JPEG encoding supersedes this automatic sample.
    if (signal.aborted || force) return;
    pendingBytes+=image.size;
    if (pendingBytes>maxBytes) throw Error('limit');
    selection.push({...sample,image});
    if (!manual && selection.length<5) return;

    processing=true;
    onReady(null);
    onState('processing');
    const page=await buildPage(selection,{signal});
    if (signal.aborted) return;
    const blobs=new Set([page.image,...page.frames.map(f=>f.image)]);
    for (const blob of blobs) maxBytes-=blob.size;
    if (maxBytes<0) throw Error('limit');
    if (saved && frameChange(saved,sample)!=='page' && !page.warnings.includes('similar')) page.warnings.push('similar');
    saved=sample;
    interrupted=false;
    clear();
    count++;
    onPage(page);
    onState('turn');
    processing=false;
    if (!signal.aborted) onReady(captureNow);
  }

  // requestVideoFrameCallback handles low camera rates without sampling the
  // same frame repeatedly. Use the playback clock on older browsers.
  const next=()=>new Promise((resolve,reject)=>{
    let token;
    const timeout=setTimeout(()=>{cleanup(); reject(Error('camera'));},10000);
    function cleanup() {
      wake=undefined;
      clearTimeout(timeout);
      if (native) video.cancelVideoFrameCallback(token);
      else clearTimeout(token);
      signal.removeEventListener('abort',cancel);
    }
    function cancel() {cleanup();resolve();}
    function sample(now,time) {
      if (video.readyState>=2 && video.videoWidth && now-latest>=90 && time!==clock) {
        latest=now; clock=time;
        wake();
      } else schedule();
    }
    function schedule() {
      token=native ? video.requestVideoFrameCallback((now,meta)=>sample(now,meta.mediaTime??video.currentTime))
        : setTimeout(()=>sample(performance.now(),video.currentTime),100);
    }
    signal.addEventListener('abort',cancel,{once:true});
    wake=()=>{cleanup();resolve();};
    schedule();
  });
  onState('hold');
  if (!signal.aborted) onReady(captureNow);
  while (!signal.aborted) {
    if (!force) await next();
    if (signal.aborted) break;
    const manual=force;
    force=false;
    await inspect(sampleFrame(video,(performance.now()-start)/1000),manual);
  }
}

// The dialog owns visibility, privacy and close events. Its abort signal also
// ends a session immediately while getUserMedia is still awaiting permission.
export async function captureBook(video,{signal,onPage,onState,onReady=()=>{},maxBytes=200*1048576}) {
  if (signal.aborted) return;
  const job=new AbortController();
  let current,stream;
  function report(state) {
    if (!job.signal.aborted && state!==current) {
      current=state;
      onState(state);
    }
  }
  const cancel=()=>job.abort();
  const ended=()=>job.abort(Error('camera'));
  const stopped=new Promise(resolve=>job.signal.addEventListener('abort',()=>{
    stream?.getTracks().forEach(track=>track.stop());
    if (stream && video.srcObject===stream) video.srcObject=null;
    resolve();
  },{once:true}));

  async function start() {
    report('grant');
    if (job.signal.aborted) return;
    stream=await navigator.mediaDevices.getUserMedia({
      audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}}
    });
    // A late permission grant must not revive or interfere with a new capture.
    if (job.signal.aborted) {
      stream.getTracks().forEach(track=>track.stop());
      return;
    }
    const track=stream.getVideoTracks()[0];
    if (!track || track.readyState==='ended') throw Error('camera');
    track.addEventListener('ended',ended,{signal:job.signal});
    video.addEventListener('error',ended,{signal:job.signal});
    video.srcObject=stream;
    await video.play();
    if (!job.signal.aborted) await scan(video,{signal:job.signal,onPage,onState:report,onReady,maxBytes});
  }
  signal.addEventListener('abort',cancel,{once:true});
  try {
    await Promise.race([stopped,start()]);
    if (job.signal.aborted && !signal.aborted) throw job.signal.reason;
  } finally {
    signal.removeEventListener('abort',cancel);
    cancel();
    onReady(null);
  }
}
