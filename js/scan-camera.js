// Live capture is opt-in. Native single capture and the album picker stay
// independent of getUserMedia availability and permission decisions.
import {t,setDisabled,setHTML,notify} from './bricks-ui.js';

export function mountCamera(dialog, add, remainingBytes) {
  const text=(key,params)=>t('scan.'+key,params);
  setHTML(dialog,`
    <div class="scan-camera-head"><h2 id="cameraHeading" data-i18n="scan.series"></h2>
      <b4a-slot component="BasicButton" data-action="close" data-i18n="work.cancel"></b4a-slot></div>
    <video autoplay playsinline muted></video>
    <div class="scan-capture">
      <b4a-slot component="BasicButton" data-action="undo" data-i18n="scan.undo"></b4a-slot>
      <b4a-slot component="BasicButton" data-action="snap" data-i18n="scan.snap"></b4a-slot>
      <b4a-slot component="BasicButton" data-action="done" data-i18n="scan.done"></b4a-slot>
    </div>
    <p role="status"></p>`);
  const video=dialog.querySelector('video');
  const button=name=>dialog.querySelector('[data-action="'+name+'"]');
  let session;
  function ready(job) {
    return session===job && dialog.open && !document.hidden &&
      (!globalThis.Pdf4AgentPrivacy?.sensitive ||
       (!navigator.onLine && document.documentElement.dataset.privacyGate==='open'));
  }
  function update() {
    if (!session) return;
    const {files,saving}=session;
    setDisabled(button('snap'),saving || !video.videoWidth);
    for (const key of ['undo','done']) setDisabled(button(key),saving || !files.length);
    dialog.querySelector('p').textContent=text(video.videoWidth?'captured':'grant',{count:files.length});
  }
  function stop() {
    session=null;
    for (const track of video.srcObject?.getTracks()||[]) track.stop();
    video.srcObject=null;
  }
  function dismiss() { stop(); if (dialog.open) dialog.close(); }
  function unavailable() { dismiss(); notify(text('unavailable')); }
  function check() { if (session && !ready(session)) dismiss(); }
  dialog.addEventListener('close',()=>{if(!dialog.open) stop();});
  dialog.addEventListener('cancel',stop);
  video.addEventListener('loadeddata',update);
  video.addEventListener('resize',update);
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pagehide',dismiss);
  if (globalThis.Pdf4AgentPrivacy?.sensitive) {
    window.addEventListener('online',check);
    new MutationObserver(check).observe(document.documentElement,{attributes:true,attributeFilter:['data-privacy-gate']});
  }
  async function capture(job) {
    if (job.saving || !video.videoWidth || video.readyState<2) return;
    job.saving=true; update();
    const frame=document.createElement('canvas');
    try {
      frame.width=video.videoWidth; frame.height=video.videoHeight;
      frame.getContext('2d').drawImage(video,0,0);
      const blob=await new Promise(resolve=>frame.toBlob(resolve,'image/jpeg',.96));
      if (!ready(job)) return;
      if (!blob) throw Error();
      if (blob.size>remainingBytes()-job.files.reduce((n,f)=>n+f.size,0)) {
        job.limit=true; return;
      }
      job.files.push(new File([blob],'scan-'+Date.now()+'.jpg',{type:'image/jpeg'}));
    } catch { if (ready(job)) notify(text('failed')); }
    finally {
      frame.width=0; job.saving=false;
      if(ready(job)) { update(); if(job.limit)dialog.querySelector('p').textContent=t('work.sizeLimit'); job.limit=false; }
    }
  }
  dialog.addEventListener('click',event=>{
    const action=event.target.closest('[data-action]')?.dataset.action;
    if(!session || !ready(session)) return;
    if(action==='close') return dismiss();
    if(session.saving) return;
    if(action==='snap') return capture(session);
    if(action==='undo'){ session.files.pop(); update(); }
    if(action==='done' && session.files.length) {
      const files=session.files;
      dismiss(); add(files);
    }
  });
  return async function start() {
    if (session || !navigator.mediaDevices?.getUserMedia) return;
    const job=session={files:[],saving:false};
    dialog.showModal(); update();
    if(!ready(job)) return dismiss();
    try {
      const stream=await navigator.mediaDevices.getUserMedia({
        audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}}
      });
      if(!ready(job)) { stream.getTracks().forEach(track=>track.stop()); return; }
      video.srcObject=stream;
      stream.getVideoTracks()[0].addEventListener('ended',()=>{ if(session===job) unavailable(); },{once:true});
      await video.play(); update();
    } catch { if (session===job) unavailable(); }
  };
}
