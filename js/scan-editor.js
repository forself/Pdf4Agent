import './scan-copy.js';
import {boundaryControls,lockControls,initBoundary,setBoundary} from './scan-boundary.js';
import {mountBook,bookInputs} from './scan-book.js';
import {mountCamera} from './scan-camera.js';
import {themeValue,t,setHTML,mountComponent,setDisabled,notify,destroyWithin} from './bricks-ui.js';

const s=(key,values)=>t('scan.'+key,values);
const frame=()=>[[0,0],[1,0],[1,1],[0,1]];
const filters=['original','enhance','gray','bw'];
const handlesByName=['tl','tr','br','bl','top','right','bottom','left'];
function coords(file) {
  return file.scan.points.concat(file.scan.edges||[]);
}
const clamp=n=>Math.min(1,Math.max(0,n));
const button=key=>'<b4a-slot component="BasicButton" data-scan="'+key+'" data-i18n="scan.'+key+'"></b4a-slot>';
const group=keys=>keys.map(button).join('');

// Keep just one working-size image in the editor. Full-resolution rendering
// uses the untouched source bytes in PDFTools, including EXIF orientation.
async function photo(file,edge=1200) {
  const image=new Image();
  image.src=file.url;
  await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;
  if (!w || !h || w*h>48000000) throw Error(s('failed'));
  const canvas=document.createElement('canvas'), k=Math.min(1,edge/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*k)); canvas.height=Math.max(1,Math.round(h*k));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas;
}

export function initScanner({state,add,move,remove,changed,invalidate,refresh,showPage}) {
  const $=id=>document.getElementById(id), root=$('scanEditor');
  const command=key=>root.querySelector('[data-scan="'+key+'"]');
  const active=()=>state.files.find(f=>f.id===id);
  let id,source,renderJob,detectJob,drag,replaceId,loading;
  let mode='raw', automatic=true;
  setHTML(root,`
    <div class="scan-inputs">${group(['camera','series','album'])}
      <b4a-slot component="FileInput" id="scanCamera" accept="image/jpeg,image/png" capture="environment" hidden></b4a-slot>
    </div>
    ${bookInputs()}
    <div class="scan-auto"><span id="scanAuto"></span><label for="scanAutoInput" data-i18n="scan.auto"></label></div>
    <div id="scanBusy" hidden>
      <span role="status" id="scanLoading"></span><b4a-slot component="Progress" id="scanProgress" max="1" aria-labelledby="scanLoading"></b4a-slot>
      ${button('stop')}
    </div>
    <div id="scanPage" hidden>
      <div class="scan-toolbar">
        <strong id="scanCount" aria-live="polite"></strong>
        <div class="scan-choice">${group(['raw','processed'])}</div>
      </div>
      ${boundaryControls()}
      <div id="scanStage">
        <div id="scanSheet"><canvas id="scanSurface"></canvas>
          ${handlesByName.map((key,i)=>'<b4a-slot component="BasicButton" data-handle="'+i+'" type="button" data-i18n-aria-label="scan.'+key+'" aria-describedby="scanHelp"></b4a-slot>').join('')}
        </div>
        <canvas id="scanLens" width="192" height="192" hidden aria-hidden="true"></canvas>
      </div>
      <div class="scan-commands">${group(['detect','full','rotate'])}</div>
      ${lockControls()}
      <div class="scan-choice scan-filters">${group(filters)}</div>
      <div id="scanNotes" role="status"></div>
      <p id="scanHelp" class="help"></p>
      <div id="scanStrip" role="group" data-i18n-aria-label="scan.pages"></div>
      <div class="scan-order">${group(['earlier','later','retake','remove'])}</div>
      ${button('all')}
    </div>`);
  const camera=mountComponent('NativeDialog',root).element;
  camera.id='scanLive'; camera.setAttribute('aria-labelledby','cameraHeading');
  const begin=mountCamera(camera,add,()=>200*1048576-state.files.reduce((n,f)=>n+f.bytes.length,0));
  const book=mountBook(root,add,()=>200*1048576-state.files.reduce((sum,f)=>sum+f.bytes.length,0),()=>!root.hidden && !busy());
  command('series').hidden=!navigator.mediaDevices?.getUserMedia;
  const toggle=mountComponent('Checkbox',$('scanAuto'),{checked:true,onChange:value=>{automatic=value;}});
  toggle.input.id='scanAutoInput';
  const sheet=$('scanSheet'), surface=$('scanSurface'), stage=$('scanStage'), strip=$('scanStrip');
  const handles=()=>Array.from(sheet.querySelectorAll('[data-handle]'));
  const busy=()=>state.busy || state.loading || !!detectJob;
  const boundary=initBoundary({state,active,source:()=>source,update,invalidate,refresh,changed,setMode:value=>{mode=value;}});
  const observer=new ResizeObserver(fit);
  observer.observe(stage);

  function sync() {
    if (root.hidden) return;
    const locked=busy(), current=active(), index=state.files.indexOf(current);
    setDisabled(toggle.input,locked || boundary.fixed);
    $('scanAuto').parentElement.hidden=boundary.fixed;
    $('scanCamera').disabled=locked;
    for (const b of root.querySelectorAll('button')) {
      if (b.closest('dialog') || b.dataset.scan==='stop' || b.dataset.boundary==='uvCancel') continue;
      const pinned=current?.scanLocked && (b.hasAttribute('data-handle') || ['full','detect'].includes(b.dataset.scan));
      const limit=!!pinned || (b.dataset.scan==='earlier' && index<=0) ||
        (b.dataset.scan==='later' && index===state.files.length-1);
      if (b.disabled!==(locked || limit)) setDisabled(b,locked || limit);
    }
    root.dataset.filled=String(!!current);
    $('scanPage').hidden=!current;
    $('scanBusy').hidden=!detectJob;
    $('workspace').classList.toggle('scan-filled',!!current);
    if (detectJob) showProgress();
    if (!current) return;
    $('scanCount').textContent=s('page',{n:index+1,count:state.files.length});
    for (const key of ['raw','processed',...filters])
      command(key).setAttribute('aria-pressed',String(mode===key || current.scan.filter===key));
    command('all').hidden=state.files.length<2;
    boundary.sync(current);
    const label=mode==='raw' ? current.scanLocked ? 'frozen' : current.scan.edges?'curveHint':'edge' : 'hint';
    const ai=current.scan.grid ? s('uvEffect',{n:Math.round(current.scan.strength*100)}) : '';
    $('scanHelp').textContent=[ai,mode==='raw' && current.scanLocked ? '' : s(label)].filter(Boolean).join(' · ');
    $('scanHelp').hidden=mode==='raw' && current.scanLocked && !ai;
    $('scanNotes').textContent=[current.scanNotice,...(current.scanWarnings||[])].filter(Boolean).map(key=>s(key)).join(' ');
    for(const b of strip.querySelectorAll('[data-page-id]')) b.setAttribute('aria-pressed',String(b.dataset.pageId===id));
    for(const b of handles()) b.hidden=mode!=='raw' || (Number(b.dataset.handle)>=4 && !current.scan.edges);
    sheet.dataset.locked=String(!!current.scanLocked);
  }

  function showProgress() {
    const {n,count,progress}=loading;
    $('scanLoading').textContent=(progress<.8 && n===1?s('loading'):s('prepare',{n,count}))+' · '+Math.round((n-1+progress)/count*100)+'%';
    $('scanProgress').value=(n-1+progress)/count;
  }
  async function detect(files,again=false) {
    const job=detectJob=new AbortController();
    const {signal}=job;
    loading={n:1,count:files.length,progress:0};
    sync();
    try {
      for (let i=0;i<files.length && !signal.aborted;i++) {
        const f=files[i];
        loading={n:i+1,count:files.length,progress:0};
        showProgress();
        let img;
        try {
          img=await photo(f,800);
          const points=await PdfScanDetector.detect(img,{signal,onProgress:progress=>{
            if (!signal.aborted) { loading.progress=progress; showProgress(); }
          }});
          if (signal.aborted) break;
          if (PdfScanImage.valid(points)) {
            setBoundary(f,points);
          } else f.scanNotice='missing';
        } catch {
          if (signal.aborted) break;
          if (!img) { f.scanNotice='failed'; continue; }
          files.slice(i).forEach(item=>item.scanNotice='manual');
          break;
        } finally { if(img) img.width=0; }
      }
    } finally {
      detectJob=null;
      if (again) { mode='raw'; state.loading=false; refresh(); update(); changed(); }
      sync();
    }
  }
  function fit() {
    if (!surface.width || !stage.clientWidth || !stage.clientHeight) return;
    const k=Math.min((stage.clientWidth-48)/surface.width,(stage.clientHeight-48)/surface.height);
    sheet.style.width=Math.max(1,Math.round(surface.width*k))+'px';
    sheet.style.height=Math.max(1,Math.round(surface.height*k))+'px';
  }
  function renderCorners() {
    const f=active(), {points,edges}=f.scan, ctx=surface.getContext('2d');
    const {width:w,height:h}=surface;
    ctx.drawImage(source,0,0);
    const path=new Path2D();
    path.moveTo(points[0][0]*w,points[0][1]*h);
    for(let i=0;i<4;i++) {
      const a=points[i],b=points[(i+1)%4];
      if (edges) path.quadraticCurveTo((2*edges[i][0]-(a[0]+b[0])/2)*w,(2*edges[i][1]-(a[1]+b[1])/2)*h,b[0]*w,b[1]*h);
      else path.lineTo(b[0]*w,b[1]*h);
    }
    path.closePath();
    const mask=new Path2D(path); mask.rect(0,0,w,h);
    ctx.fillStyle=themeValue('bg-overlay'); ctx.fill(mask,'evenodd');
    ctx.lineWidth=2.4*w/Math.max(1,sheet.clientWidth);
    ctx.strokeStyle=f.scanLocked?themeValue('amber-400'):themeValue('teal-400');ctx.stroke(path);
    const values=coords(f);
    handles().forEach((b,i)=>{
      if (!values[i]) return;
      const [x,y]=values[i];
      b.style.left=(100*x)+'%'; b.style.top=(100*y)+'%';
      b.setAttribute('aria-label',s(handlesByName[i])+' '+(x*100).toFixed(1)+'%, '+(y*100).toFixed(1)+'%');
    });
  }
  async function update() {
    renderJob?.abort();
    const file=active();
    if (!file) return;
    const {signal}=renderJob=new AbortController();
    sync();
    sheet.style.visibility='hidden';
    try {
      if(source?.dataset.id!==id){
        const img=await photo(file);
        if(signal.aborted) { img.width=0; return; }
        if(source)source.width=0;
        source=img; source.dataset.id=id;
        file.scanWarnings=Object.entries(PdfScanImage.quality(source)).filter(([,v])=>v).map(([key])=>key);
        sync();
      }
      const img=mode==='raw'?source:await PdfScanImage.render(source,{...file.scan,maxEdge:1200,signal});
      if (signal.aborted) return;
      surface.width=img.width; surface.height=img.height; fit();
      if (mode==='raw') renderCorners();
      else { surface.getContext('2d').drawImage(img,0,0); img.width=0; }
      sheet.style.visibility='visible';
    } catch {
      if(!signal.aborted) $('scanNotes').textContent=s('failed');
    }
  }

  function select(file) {
    if (busy() || file.id===id) return;
    id=file.id; update(); showPage(state.files.indexOf(file));
  }
  function rebuild() {
    if (root.hidden) return;
    if (!state.files.length) { reset(); return; }
    if (!active()) id=state.files[0].id;
    destroyWithin(strip); strip.replaceChildren();
    state.files.forEach((f,i)=>{
      const label=s('select',{n:i+1});
      const b=mountComponent('BasicButton',strip,{type:'custom',variant:'plain',showIcon:false,
        customLabel:String(i+1),onClick:()=>select(f)}).element;
      b.dataset.pageId=f.id; b.setAttribute('aria-label',label);
      const img=new Image(); img.loading='lazy'; img.src=f.url; img.alt=''; b.prepend(img);
    });
    update();
    const selected=strip.children[state.files.indexOf(active())];
    strip.scrollLeft=selected.offsetLeft+(selected.offsetWidth-strip.clientWidth)/2;
  }
  function reset() {
    book.close(); renderJob?.abort(); detectJob?.abort(); boundary.reset();
    PdfScanDetector.dispose();
    if (source) source.width=0;
    source=null; id=replaceId=drag=null; mode='raw';
    surface.width=$('scanLens').width=0; $('scanLens').hidden=true;
    $('scanCamera').value='';
    destroyWithin(strip); strip.replaceChildren();
    $('workspace').classList.remove('scan-filled');
    sync();
  }

  // Pointer capture also keeps the handle active when a finger covers the
  // corner. A magnified crosshair stays on the opposite side of the stage.
  function place(i,x,y) {
    const file=active();
    if(!file || file.scanLocked || mode!=='raw') return false;
    const {points,edges}=file.scan;
    const next=points.slice();
    let adjusted=edges?.slice();
    const target=[clamp(x),clamp(y)];
    if(i<4) {
      next[i]=target;
      // Moving a corner preserves how far the two curved edges bow.
      if (edges) {
        const base=PdfScanImage.midpoints(points), moved=PdfScanImage.midpoints(next);
        adjusted=edges.map((p,k)=>p.map((v,j)=>clamp(v+(moved[k][j]-base[k][j]))));
      }
    } else if(edges) adjusted[i-4]=target;
    else return false;
    if (!PdfScanImage.valid(next,adjusted)) return false;
    setBoundary(file,next,adjusted);
    renderCorners();
    return true;
  }
  sheet.addEventListener('pointerdown',e=>{
    const handle=e.target.closest('[data-handle]');
    if (!handle || active()?.scanLocked || busy() || drag || !e.isPrimary || e.button!==0 || !source) return;
    e.preventDefault(); handle.focus({preventScroll:true});
    const i=Number(handle.dataset.handle),[x,y]=coords(active())[i];
    drag={i,pointer:e.pointerId,x,y,startX:e.clientX,startY:e.clientY,rect:sheet.getBoundingClientRect()};
    handle.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener('pointermove',e=>{
    if (!drag || e.pointerId!==drag.pointer || busy()) return;
    const {i,x,y,startX,startY,rect}=drag;
    const u=clamp(x+(e.clientX-startX)/rect.width),v=clamp(y+(e.clientY-startY)/rect.height);
    if(!place(i,u,v)) return;
    if (!drag.moved) { drag.moved=true; invalidate(); }
    const lens=$('scanLens');
    lens.hidden=false; lens.width=192;
    lens.style.left=u>.5?'10px':'auto'; lens.style.right=u>.5?'auto':'10px';
    const ctx=lens.getContext('2d'), k=3*rect.width/source.width;
    ctx.fillStyle=themeValue('blue-grey-900');ctx.fillRect(0,0,192,192);
    ctx.drawImage(source,96-u*source.width*k,96-v*source.height*k,source.width*k,source.height*k);
    ctx.fillStyle=themeValue('teal-400'); ctx.fillRect(95,0,2,192); ctx.fillRect(0,95,192,2);
  });
  function finish(e) {
    if(!drag || drag.pointer!==e.pointerId) return;
    const {moved}=drag; drag=null; $('scanLens').hidden=true;
    if (moved) { sync(); changed(); }
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture']) sheet.addEventListener(name,finish);
  sheet.addEventListener('keydown',e=>{
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!d || busy() || !e.target.closest('[data-handle]')) return;
    e.preventDefault();
    const i=Number(e.target.closest('[data-handle]').dataset.handle), [x,y]=coords(active())[i];
    const k=e.shiftKey ? .02 : .002;
    if(place(i,x+k*d[0],y+k*d[1])) { sync(); changed(); }
  });

  $('scanCamera').onchange=e=>{
    const files=Array.from(e.target.files), target=replaceId;
    e.target.value=''; replaceId=null;
    if(files.length) add(files,target);
  };
  root.addEventListener('click',e=>{
    const key=e.target.closest('[data-scan]')?.dataset.scan;
    if(!key) return;
    if(key==='stop') { detectJob?.abort(); return; }
    if(busy()) return;
    const f=active(), index=state.files.indexOf(f);
    if(key==='camera' || key==='retake') {
      replaceId=key==='retake'?id:null;
      $('scanCamera').click(); return;
    }
    if(key==='series') return begin();
    if(key==='album'){ $('fileInput').click(); return; }
    if (!f) return;
    if (key==='remove') { id=(state.files[index+1] || state.files[index-1])?.id; remove(index); return; }
    if (key==='earlier'||key==='later') { move(index,key==='earlier'?-1:1); return; }
    if (f.scanLocked && ['detect','full'].includes(key)) return;
    if (key==='detect') {
      state.loading=true; invalidate(); refresh(); detect([f],true); return;
    }
    if (key==='raw' || key==='processed') { mode=key; update(); return; }
    if (key==='full') { setBoundary(f,frame()); mode='raw'; }
    if (key==='rotate') { f.scan.rotation=(f.scan.rotation+90)%360; mode='processed'; }
    if (filters.includes(key)) { f.scan.filter=key; mode='processed'; }
    if (key==='all') { for(const file of state.files)file.scan.filter=f.scan.filter; notify(s('applied')); }
    update(); changed();
  });
  return {
    reset,sync,rebuild,importVideo:book.load,
    open(enabled) {
      root.hidden=!enabled;
      $('workspace').classList.toggle('scan-mode',enabled);
      sync();
    },
    async prepare(files,replaceId) {
      const previous=state.files.find(file=>file.id===replaceId);
      for(const f of files) f.scan={points:frame(),rotation:previous?.scan.rotation||0,filter:previous?.scan.filter||'original'};
      if(!boundary.prepare(files,previous) && automatic) await detect(files);
      id=files[0].id; mode='raw';
    },
    pageIndex:()=>Math.max(0,state.files.indexOf(active()))
  };
}
