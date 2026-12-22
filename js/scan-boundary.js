import {t,setDisabled} from './bricks-ui.js';
import {hasModule} from './tier.js';

const $=id=>document.getElementById(id);
const s=(key,params)=>t('scan.'+key,params);
const action=key=>'<b4a-slot component="BasicButton" data-boundary="'+key+'" data-i18n="scan.'+key+'"></b4a-slot>';
const actions=keys=>keys.map(action).join('');
const byKey=key=>$('scanPage').querySelector('[data-boundary="'+key+'"]');
const strengths=[.5,.75,1];

export function boundaryControls() {
  return `
  <div id="scanBoundary" class="scan-choice">${hasModule('packs')?actions(['straight','bend','ai']):actions(['straight','bend','ai']).replace('data-boundary="ai"','data-boundary="ai" class="hidden" disabled')}</div>
  <div id="uvPanel" hidden>
    <div class="scan-uv-heading"><strong>UVDoc</strong>
      <a id="uvDownload" rel="noopener noreferrer" target="_blank" data-i18n="scan.download" hidden></a>
    </div>
    <p id="uvSummary"></p>
    <b4a-slot component="FileInput" id="uvPack" hidden accept=".zip,application/zip"></b4a-slot>
    <p role="status" id="uvStatus"></p>
    <b4a-slot component="Progress" id="uvProgress" aria-labelledby="uvStatus" max="1" hidden></b4a-slot>
    <div id="uvLevels" role="group" data-i18n-aria-label="scan.uvStrength" hidden>
      <span data-i18n="scan.uvStrength"></span>
      ${strengths.map(k=>'<b4a-slot component="BasicButton" data-level="'+k+'">'+Math.round(k*100)+'%</b4a-slot>').join('')}
    </div>
    <div class="scan-lock-actions">${actions(['loadUV','uvRun','uvCompare','uvResume','uvUndo','uvCancel'])}</div>
  </div>`;
}

export function lockControls() {
  return `<div id="scanLocks">
    <div class="scan-lock-actions">${actions(['lock','unlock','batch','restore'])}</div>
    <div id="lockSummary" role="status"></div>
  </div>`;
}

const copy=points=>points?.map(pair=>pair.slice());
function geometry(file) {
  const {points,edges}=file.scan;
  return {points:copy(points),edges:copy(edges)};
}
function lockTo(file,shape) {
  setBoundary(file,copy(shape.points),copy(shape.edges));
  file.scanLocked=true;
}

// No grid is portable between photographs, even for the same fixed camera.
export function setBoundary(file,points,edges) {
  if (file.scan.grid) file.uvStatus='uvOld';
  Object.assign(file.scan,{points,edges,grid:undefined,strength:undefined});
  file.scanNotice=null;
}

export function initBoundary({state,active,source,update,invalidate,refresh,changed,setMode}) {
  let fixed,model,job,expanded=false;
  const snapshots=new WeakMap();
  const picker=$('uvPack');
  const link=$('uvDownload');
  if (!globalThis.Pdf4AgentPrivacy?.sensitive) {
    link.href='https://github.com/forself/Pdf4Agent/releases/download/v1.13.0/Pdf4Agent-uvdoc.zip';
    link.hidden=false;
  }

  function lockBatch(f) {
    fixed=geometry(f);
    for (const other of state.files) {
      snapshots.set(other,{...geometry(other),grid:other.scan.grid,strength:other.scan.strength,
        locked:other.scanLocked,notice:other.scanNotice,status:other.uvStatus});
      if (other===f) other.scanLocked=true;
      else lockTo(other,fixed);
    }
  }

  function restore() {
    fixed=null;
    for (const file of state.files) {
      const old=snapshots.get(file);
      file.scanLocked=old?.locked || false;
      if (!old) continue;
      // Keep rotation and filters. Restore geometry and any grid belonging to it.
      const {points,edges,grid,strength,notice,status}=old;
      Object.assign(file.scan,{points,edges,grid,strength});
      file.scanNotice=notice; file.uvStatus=status;
      snapshots.delete(file);
    }
  }

  function sync(f) {
    const locked=!!f.scanLocked, curved=!!f.scan.edges, applied=!!f.scan.grid;
    const loading=!!job;
    $('scanLocks').dataset.locked=String(locked);
    byKey('lock').hidden=locked;
    byKey('unlock').hidden=!locked || !!fixed;
    byKey('batch').hidden=!!fixed;
    byKey('restore').hidden=!fixed;
    $('lockSummary').textContent=s(fixed?'batched':locked?'frozen':'batchHelp');
    $('scanBoundary').querySelectorAll('button').forEach(b=>{
      const key=b.dataset.boundary;
      b.setAttribute('aria-pressed',String(expanded ? key==='ai' : key===(curved?'bend':'straight')));
    });
    byKey('ai').setAttribute('aria-expanded',String(expanded));
    byKey('ai').setAttribute('aria-controls','uvPanel');
    $('uvPanel').hidden=!expanded;
    link.hidden=!!globalThis.Pdf4AgentPrivacy?.sensitive || !!model || loading;
    $('uvSummary').textContent=s(applied?'uvActive':model?'uvNeed':'needPack');
    byKey('uvRun').hidden=loading || !model || applied;
    byKey('uvUndo').hidden=loading || !applied;
    byKey('uvCompare').hidden=loading || !applied || !f.scan.strength;
    byKey('uvResume').hidden=loading || !applied || !!f.scan.strength;
    for(const k of ['straight','bend']) {
      setDisabled(byKey(k),!!(loading || state.loading || state.busy || locked && (k==='bend')!==curved));
    }
    byKey('loadUV').hidden=loading || !!model;
    byKey('uvCancel').hidden=!loading;
    $('uvProgress').hidden=!loading;
    $('uvLevels').hidden=!applied || loading;
    picker.disabled=loading || !!state.loading || !!state.busy;
    if (!loading) $('uvStatus').textContent=f.uvStatus ? s(f.uvStatus) : '';
    for(const b of $('uvLevels').querySelectorAll('button'))
      b.setAttribute('aria-pressed',String(Number(b.dataset.level)===f.scan.strength));
    const pages=$('scanStrip').children;
    state.files.forEach((file,i)=>pages[i]?.classList.toggle('scan-pinned',!!file.scanLocked));
  }

  function showProgress(name,value) {
    $('uvProgress').value=value;
    $('uvStatus').textContent=s(name)+' · '+Math.floor(value*100)+'%';
  }
  async function flatten(f,pack) {
    if(state.loading || state.busy || job || !f || !source() || source().dataset.id!==f.id) return;
    const {signal}=job=new AbortController();
    state.loading=true; f.uvStatus=null; invalidate(); refresh();
    try {
      if (!model) {
        showProgress('uvVerify',0);
        model=await PdfUVPack.load(pack,{signal,onProgress:v=>showProgress('uvVerify',.4*v)});
      }
      signal.throwIfAborted();
      const start=pack ? .4 : 0;
      showProgress('uvWork',start);
      const grid=await PDFTools.unwarpScan(source(),{...geometry(f),model,signal,
        onProgress:v=>showProgress('uvWork',start+(1-start)*v)});
      signal.throwIfAborted();
      if (active()!==f) return;
      if (!PdfScanImage.validGrid(grid)) throw Error('Invalid scan grid');
      f.scan.grid=grid; f.scan.strength=1; f.lastStrength=1;
      setMode('processed');
    } catch(error) {
      f.uvStatus=signal.aborted?'uvCancelled':error.code==='UV_PACK_INVALID'?'uvInvalid':'uvFail';
    } finally {
      state.loading=false; job=null; refresh(); update(); changed();
    }
  }

  picker.onchange=()=>{
    const pack=picker.files[0]; picker.value='';
    if (pack) flatten(active(),pack);
  };
  $('scanPage').addEventListener('click',event=>{
    const b=event.target.closest('[data-boundary],[data-level]');
    if(!b) return;
    const f=active(), key=b.dataset.boundary;
    if (key==='uvCancel') { job?.abort(); return; }
    if (state.busy || state.loading || !f || job) return;
    if (key==='loadUV') { picker.click(); return; }
    if (key==='uvRun') { flatten(f); return; }
    if (key==='ai') {
      expanded=!expanded;
      if (expanded && f.scan.grid) setMode('processed');
      update(); return;
    }
    if (key==='uvCompare' || key==='uvResume') {
      if (!f.scan.grid) return;
      if (key==='uvCompare') f.lastStrength=f.scan.strength;
      f.scan.strength=key==='uvResume' ? f.lastStrength || 1 : 0;
      setMode('processed');
    } else if (key==='uvUndo') {
      f.scan.grid=f.scan.strength=undefined; f.uvStatus=null;
      setMode('processed');
    } else if (b.dataset.level) {
      if(!f.scan.grid) return;
      f.scan.strength=Number(b.dataset.level); setMode('processed');
    } else if (key==='straight' || key==='bend') {
      expanded=false;
      setMode('raw');
      if (f.scanLocked || !!f.scan.edges===(key==='bend')) { update(); return; }
      const pts=f.scan.points;
      if(key==='bend') f.scan.edges=PdfScanImage.midpoints(pts);
      else setBoundary(f,pts);
    } else if(key==='lock' || key==='unlock') {
      if(!fixed) f.scanLocked=key==='lock';
      sync(f); update(); return;
    } else if (key==='batch' && !fixed) lockBatch(f);
    else if(key==='restore' && fixed) restore();
    else return;
    update(); changed();
  });

  return {
    sync,
    get fixed(){return !!fixed;},
    prepare(files,previous) {
      const shape=fixed || (previous?.scanLocked && geometry(previous));
      if (shape) for (const file of files) lockTo(file,shape);
      return !!shape;
    },
    reset() {
      job?.abort(); model=fixed=null; expanded=false;
      PdfScanUnwarp.dispose(); picker.value='';
    }
  };
}
