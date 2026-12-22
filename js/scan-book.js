import './scan-book-copy.js';
import {t,setHTML,setDisabled,destroyWithin,mountComponent} from './bricks-ui.js';
import {extractVideo,captureFrame,sampleFrame} from './scan-video-engine.js';
import {palmScore,disposePalm} from './scan-palm.js';
import {captureBook} from './scan-video-live.js';

const msg=(key,params)=>t('book.'+key,params);
const button=key=>'<b4a-slot component="BasicButton" data-book="'+key+'" data-i18n="book.'+key+'"></b4a-slot>';
const buttons=(...keys)=>keys.map(button).join('');
function clock(sec){
  const cs=Math.round(sec*100);
  return Math.floor(cs/6000)+':'+(cs%6000/100).toFixed(2).padStart(5,'0');
}
const selected=p=>p.pick<0?p:p.frames[p.pick];
const initial=()=>({split:false,spine:50,rtl:false});
const makePage=(p,settings)=>({...p,...settings,pick:-1});
const budget=180*1048576;
const size=p=>Array.from(new Set([p.image,...p.frames.map(f=>f.image)])).reduce((sum,b)=>sum+b.size,0);

export function bookInputs(){
  return `<div class="book-inputs">${buttons('live','import')}
    <b4a-slot component="FileInput" id="bookFile" accept="video/*,.mp4,.webm,.mov" hidden></b4a-slot>
  </div>
  <p class="book-hint" data-i18n="book.intro"></p>`;
}

function markup(){
  return `<header><h2 id="bookTitle"></h2>${button('cancel')}</header>
    <div class="book-body">
      <div class="book-summary"><strong id="bookStatus" role="status"></strong><span id="bookCount"></span></div>
      <b4a-slot component="Progress" id="bookProgress" max="1" aria-labelledby="bookStatus"></b4a-slot>
      <div class="book-layout">
        <div id="bookStage">
          <video muted playsinline preload="auto" disablepictureinpicture></video>
          <div id="bookPaper" hidden><img id="bookFrame" alt=""><i id="bookLine" hidden></i></div>
        </div>
        <div id="bookReview" hidden>
          <p id="bookWarning" role="status"></p>
          <div class="book-row"><strong data-i18n="book.choices"></strong>${button('seek')}</div>
          <div id="bookChoices" class="book-scroll" role="group" data-i18n-aria-label="book.choices"></div>
          <div class="scan-choice">${buttons('single','both')}</div>
          <div id="bookSplit" hidden>
            <label for="bookSpine"><span data-i18n="book.spine"></span><output id="bookPos"></output></label>
            <b4a-slot component="Slider" min="15" max="85" id="bookSpine"></b4a-slot>
            <div class="book-order"><span id="bookOrder"></span><label for="bookRtl" data-i18n="book.rtl"></label></div>
          </div>
          <div class="book-row">${buttons('all','remove')}</div>
        </div>
      </div>
      <div id="bookTimeline" hidden>
        <label for="bookTime"><span data-i18n="book.time"></span><output id="bookStamp"></output></label>
        <b4a-slot component="Slider" id="bookTime" min="0" step="0.02"></b4a-slot>
        <div class="book-row">${buttons('back','replace','insert')}</div>
      </div>
      <p id="bookHelp"></p>
      <div id="bookStrip" class="book-scroll" role="group" data-i18n-aria-label="scan.pages"></div>
    </div>
    <footer><span role="status" id="bookPalmResult"></span>${buttons('palm','stopCheck','capture','finish','apply')}</footer>`;
}

// Split only after reviewing and choosing the exact frame. Both halves retain
// their full pixel height and get their own editable crop in the scanner.
async function halves(image,{spine,rtl},signal) {
  const bitmap=await createImageBitmap(image), c=document.createElement('canvas');
  try {
    const w=bitmap.width,x=Math.round(w*spine/100), chunks=[];
    c.height=bitmap.height;
    for (const [start,width] of [[0,x],[x,w-x]]) {
      signal.throwIfAborted();
      c.width=width;
      c.getContext('2d').drawImage(bitmap,-start,0);
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.96));
      if(!blob?.size) throw Error('failed');
      chunks.push(blob);
    }
    return rtl?chunks.reverse():chunks;
  } finally { bitmap.close(); c.width=0; }
}

export function mountBook(root,add,available,enabled) {
  const dialog=mountComponent('NativeDialog',root).element;
  dialog.id='scanBook'; dialog.setAttribute('aria-labelledby','bookTitle');
  setHTML(dialog,markup());
  const $=id=>document.getElementById('book'+id);
  const btn=key=>root.querySelector('[data-book="'+key+'"]');
  const video=dialog.querySelector('video'), paper=$('Paper'), image=$('Frame');
  const privacy=()=>!globalThis.Pdf4AgentPrivacy?.sensitive ||
    (!navigator.onLine && document.documentElement.dataset.privacyGate==='open');
  const canSeek=()=>video.readyState>=1 && !!video.videoWidth && Number.isFinite(video.duration) && video.duration>0;
  let job;
  const valid=s=>!!s && s===job && dialog.open && privacy();
  const active=()=>job.pages[job.index];
  const order=mountComponent('Checkbox',$('Order'),{checked:false,onChange:checked=>{
    if(job && active())active().rtl=checked;
  }});
  order.input.id='bookRtl';
  const status=(k,p)=>{const text=msg(k,p);if($('Status').textContent!==text)$('Status').textContent=text;};
  const count=()=>{ $('Count').textContent=msg('total',{n:job.pages.length}); };
  const errorKey=(e,otherwise)=>e?.message==='limit'?'limit':otherwise;
  function close(){
    const s=job;
    if(!s)return;
    job=null;
    s.abort.abort(); s.stream.abort();s.check?.abort();disposePalm();
    video.pause();
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject=null; video.removeAttribute('src'); video.load();
    image.removeAttribute('src');
    for(const el of [$('Choices'),$('Strip')]){destroyWithin(el);el.replaceChildren();}
    for(const url of s.urls.values())URL.revokeObjectURL(url);
    if(s.src)URL.revokeObjectURL(s.src);
    s.pages.length=0; s.urls.clear();
    if(dialog.open)dialog.close();
  }
  function url(blob){
    if(!job.urls.has(blob))job.urls.set(blob,URL.createObjectURL(blob));
    return job.urls.get(blob);
  }
  function forget(p){
    for(const b of [p.image,...p.frames.map(f=>f.image)]){
      if(job.urls.has(b))URL.revokeObjectURL(job.urls.get(b));
      job.urls.delete(b);
    }
  }
  function step(key){
    dialog.dataset.step=key;
    const review=key==='review', live=key==='live', seeking=key==='seek', reading=key==='reading';
    const checking=key==='checking',saving=key==='saving'||checking;
    btn('palm').hidden=!review;
    btn('stopCheck').hidden=!checking;
    $('PalmResult').hidden=!review;
    $('PalmResult').textContent='';
    $('Title').textContent=msg(review||seeking||saving?'review':job.src?'title':'live');
    $('Progress').hidden=!reading&&!saving;
    $('Stage').hidden=!(live||review||reading||seeking);
    video.hidden=!(live||reading||seeking);
    video.muted=true;
    paper.hidden=!review;
    $('Review').hidden=!review;
    $('Timeline').hidden=!seeking;
    $('Strip').hidden=!review;
    $('Help').hidden=!live&&!review&&!reading;
    $('Help').textContent=msg(live?'liveHelp':review?'verify':'intro');
    btn('finish').hidden=btn('capture').hidden=!live;
    btn('apply').hidden=!review;
    btn('all').hidden=job.pages.length<2;
    btn('seek').hidden=!job.src || !canSeek();
    btn('back').hidden=btn('replace').hidden=!job.pages.length;
    dialog.querySelector('footer').hidden=!live&&!review&&!checking;
    count();
  }
  function tile(host,label,blob,pressed,action){
    const b=mountComponent('BasicButton',host,{type:'custom',variant:'plain',showIcon:false,customLabel:label,onClick:action}).element;
    b.setAttribute('aria-pressed',String(pressed));
    const img=new Image();img.alt='';img.loading='lazy';img.src=url(blob);b.prepend(img);
    return b;
  }
  function mark(p,b){
    const frame=selected(p);
    const suspect=frame.palm>=.55 || (p.pick<0?p.warnings.some(k=>k!=='recovered'):frame.covered);
    b.classList.toggle('book-check',!!suspect);
    b.classList.toggle('book-palm',frame.palm>=.55);
  }
  function strip(){
    const host=$('Strip');
    destroyWithin(host);host.replaceChildren();
    job.pages.forEach((p,i)=>{
      const choice=selected(p);
      const b=tile(host,String(i+1),choice.image,i===job.index,()=>review(i));
      b.setAttribute('aria-label',msg('select',{n:i+1,time:clock(choice.time)}));
      mark(p,b);
    });
  }
  function summary(){
    $('Count').textContent=msg('count',{n:job.pages.reduce((a,p)=>a+(p.split?2:1),0)});
    const p=active();
    for(const k of ['single','both'])btn(k).setAttribute('aria-pressed',String(p.split===(k==='both')));
    $('Split').hidden=$('Line').hidden=!p.split;
    $('Spine').value=p.spine;
    $('Pos').textContent=p.spine+'%';
    $('Line').style.left=p.spine+'%';
    order.setChecked(p.rtl);
  }
  function fit(){
    if(!job || paper.hidden || !image.naturalWidth)return;
    const k=Math.min($('Stage').clientWidth/image.naturalWidth,$('Stage').clientHeight/image.naturalHeight);
    paper.style.width=image.naturalWidth*k+'px';paper.style.height=image.naturalHeight*k+'px';
  }
  image.onload=fit;
  new ResizeObserver(fit).observe($('Stage'));
  function choose(i){
    const p=active();p.pick=i;
    const frame=selected(p);
    image.src=url(frame.image);image.alt=msg('select',{n:job.index+1,time:clock(frame.time)});
    const card=$('Strip').children[job.index];
    card.querySelector('img').src=image.src;
    card.setAttribute('aria-label',image.alt);
    const notices=p.warnings.filter(k=>i<0 || (k!=='recovered' && k!=='cover'));
    if(i>=0 && frame.covered)notices.push('cover');
    if(frame.palm>=.55){
      const cover=notices.indexOf('cover');
      if(cover>=0)notices.splice(cover,1);
      notices.unshift('hand');
    }
    mark(p,card);
    const done=job.pages.every(page=>Number.isFinite(selected(page).palm));
    $('PalmResult').textContent=done?msg('checked',{n:job.pages.filter(page=>selected(page).palm>=.55).length}):'';
    $('Warning').textContent=notices.map(k=>msg(k)).join(' ');
    $('Warning').hidden=!notices.length;
    $('Warning').classList.toggle('book-info',notices.every(k=>k==='recovered'));
    for(const b of $('Choices').children)b.setAttribute('aria-pressed',String(+b.dataset.pick===i));
    status('select',{n:job.index+1,time:clock(frame.time)});
  }
  function review(index=0,notice){
    job.index=index;step('review');
    const p=active(), host=$('Choices');
    if(dialog.scrollTop)dialog.scrollTop=0;
    host.scrollLeft=0;
    destroyWithin(host);host.replaceChildren();
    const choices=[p,...p.frames];
    choices.forEach((f,j)=>{
      const b=tile(host,j?clock(f.time):msg('best'),f.image,j-1===p.pick,()=>choose(j-1));
      b.dataset.pick=j-1;
    });
    const list=$('Strip');
    if(list.childElementCount!==job.pages.length)strip();
    Array.from(list.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i)));
    const card=list.children[index];
    list.scrollLeft=card.offsetLeft+(card.offsetWidth-list.clientWidth)/2;
    choose(p.pick);summary();fit();
    const picked=host.children[p.pick+1];
    if(picked.offsetLeft+picked.offsetWidth>host.clientWidth)host.scrollLeft=picked.offsetLeft;
    if(notice)status(notice);
  }
  function seek(){
    step('seek');
    const range=$('Time');
    range.max=Math.max(0,video.duration-.02);
    range.value=active()?selected(active()).time:0;
    selectTime();
    if(!job.pages.length)status('empty');
  }
  function selectTime(){
    const time=+$('Time').value;
    $('Stamp').textContent=clock(time)+' / '+clock(video.duration);
    video.currentTime=time;
    for(const key of ['insert','replace'])setDisabled(btn(key),true);
  }
  function seekReady(){
    if(job && dialog.dataset.step==='seek' && !video.seeking && video.readyState>=2)
      for(const key of ['insert','replace'])setDisabled(btn(key),false);
  }
  video.addEventListener('seeked',seekReady);video.addEventListener('loadeddata',seekReady);
  $('Time').oninput=selectTime;
  $('Spine').oninput=()=>{active().spine=+$('Spine').value;summary();};

  function received(s,p){
    if(!valid(s))return;
    s.pages.push(makePage(p,s.settings));
    count();
    if(!s.src)setDisabled(btn('finish'),false);
  }
  async function manual(s,key){
    if(s.manual || !video.videoWidth || video.seeking || video.readyState<2)return;
    s.manual=true;
    const time=video.currentTime;
    try {
      const {coverage,blur}=sampleFrame(video,time);
      const image=await captureFrame(video,time,{signal:s.abort.signal});
      if(!valid(s) || dialog.dataset.step!=='seek')return;
      const old=key==='replace' && active();
      if(s.pages.reduce((n,p)=>n+(p===old?0:size(p)),image.size)>budget || (!old&&s.pages.length>=200))throw Error('limit');
      const p={image,time,frames:[],warnings:[]};
      if(coverage>.003)p.warnings.push('cover');
      if(blur)p.warnings.push('blur');

      const page=makePage(p,s.settings);
      if(old){
        Object.assign(page,{split:old.split,spine:old.spine,rtl:old.rtl});
        forget(old);s.pages[s.index]=page;
      } else {
        s.pages.push(page);s.pages.sort((a,b)=>a.time-b.time);
      }
      strip();review(s.pages.indexOf(page));
    }catch(e){if(valid(s))status(errorKey(e,'failed'));}
    finally{s.manual=false;}
  }
  // Model scores are advisory, never used to generate or erase pixels.
  async function palms(s){
    const check=s.check=new AbortController(), {signal}=check;
    step('checking');status('checkingModel');$('Progress').value=0;
    $('Help').hidden=false;$('Help').textContent=msg('palmInfo');
    let failed=false;
    try{
      const count=s.pages.length;
      for(let i=0;i<count;i++){
        const frame=selected(s.pages[i]);
        const score=await palmScore(frame.image,{signal,onProgress:value=>{
          if(!valid(s)||signal.aborted)return;
          $('Progress').value=(i+value)/count;
          if(i||value>=.8)status('checking',{n:i+1,count});
        }});
        signal.throwIfAborted();
        if(!Number.isFinite(score))throw Error('palm');
        frame.palm=score;
      }
    }catch{failed=!signal.aborted;}
    finally{
      if(valid(s)){
        disposePalm();s.check=null;
        strip();review(s.index);
        if(failed)$('PalmResult').textContent=msg('palmFail');
      }
    }
  }
  async function commit(s){
    step('saving');$('Progress').value=0;
    const files=[];
    try{
      let remaining=available();
      for(const [i,p] of s.pages.entries()){
        status('saving',{n:i+1});
        const {image}=selected(p);
        const images=p.split?await halves(image,p,s.abort.signal):[image];
        if(!valid(s))return;
        for(const blob of images){
          remaining-=blob.size;
          if(remaining<0)throw Error('limit');
          files.push(new File([blob],'book-'+String(files.length+1).padStart(3,'0')+'.jpg',{type:'image/jpeg'}));
        }
        $('Progress').value=(i+1)/s.pages.length;
      }
      if(valid(s)&&files.length){close();await add(files);}
    }catch(e){if(valid(s))review(s.index,errorKey(e,'failed'));}
  }
  async function start(file){
    if(job||!enabled()||!privacy())return;
    const s=job={pages:[],index:0,settings:initial(),urls:new Map(),abort:new AbortController(),stream:new AbortController()};
    if(file)s.src=URL.createObjectURL(file);
    step(file?'reading':'live');$('Progress').value=0;
    setDisabled(btn('finish'),true);setDisabled(btn('capture'),true);
    status(file?'loading':'grant');dialog.showModal();dialog.scrollTop=0;
    let notice;
    const options={maxBytes:budget,onPage:p=>received(s,p),signal:s.stream.signal};
    try{
      if(file){
        video.src=s.src;
        await extractVideo(video,file,{...options,onProgress:value=>{
          if(!valid(s))return;
          $('Progress').value=value;status('analyzing',{n:Math.floor(value*100)});
        }});
      }else{
        await captureBook(video,{...options,
          onState:key=>{if(valid(s))status(key);},
          onReady:fn=>{if(valid(s)){s.capture=fn;setDisabled(btn('capture'),!fn);}}
        });
      }
    }catch(e){
      if(!s.stream.signal.aborted)notice=errorKey(e,file?'video':'camera');
    }
    if(!valid(s))return;
    if(s.pages.length)review(0,notice||s.notice);
    else if(file&&!notice&&canSeek())seek();
    else{step('error');status(notice||s.notice||'camera');}
  }
  function stopLive(reason){
    if(!job||job.src||dialog.dataset.step!=='live')return;
    job.notice=reason;job.stream.abort();
  }
  dialog.addEventListener('click',event=>{
    const k=event.target.closest('[data-book]')?.dataset.book;
    if(!k||!job)return;
    if(k==='cancel')return close();
    if(!valid(job))return;
    if(k==='finish')return stopLive();
    if(k==='capture')return job.capture?.();
    if(k==='insert'||k==='replace')return manual(job,k);
    if(k==='palm')return palms(job);
    if(k==='stopCheck')return job.check?.abort();
    if(k==='apply')return commit(job);
    if(k==='seek')return seek();
    if(k==='back')return review(job.index);
    const p=active();
    if(!p)return;
    if(k==='remove'){
      forget(p);job.pages.splice(job.index,1);
      if(!job.pages.length){if(job.src&&canSeek()){job.index=0;strip();seek();}else close();return;}
      review(Math.min(job.index,job.pages.length-1));
    }else if(k==='both'||k==='single'){p.split=k==='both';summary();fit();}
    else if(k==='all'){
      job.settings={split:p.split,rtl:p.rtl,spine:p.spine};
      job.pages.forEach(page=>Object.assign(page,job.settings));summary();status('applied');
    }
  });
  dialog.addEventListener('cancel',close);
  dialog.addEventListener('close',()=>{if(!dialog.open)close();});
  $('File').onchange=e=>{
    const [file]=e.target.files;e.target.value='';
    if(file)start(file);
  };
  root.addEventListener('click',event=>{
    const k=event.target.closest('[data-book]')?.dataset.book;
    if(k==='import' && enabled())$('File').click();
    if(k==='live')start();
  });
  btn('live').hidden=!navigator.mediaDevices?.getUserMedia;
  window.addEventListener('pagehide',close);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopLive('stopped');});
  if(globalThis.Pdf4AgentPrivacy?.sensitive){
    const check=()=>{if(!privacy())close();};
    window.addEventListener('online',check);
    new MutationObserver(check).observe(document.documentElement,{attributes:true,attributeFilter:['data-privacy-gate']});
  }
  return {close,load:start};
}
