import './privacy-copy.js';
import {t, setButtonLabel, setDisabled, getLanguage} from './bricks-ui.js';
import {createMeter} from './progress-meter.js';

const $ = id => document.getElementById('privacy'+id);
const word = (key,params) => t('privacy.'+key,params);
const text = (id, value) => { if ($(id).textContent !== value) $(id).textContent=value; };
function label(id, key, disabled=false) {
  const button=$(id);
  if (button.getAttribute('aria-label')!==word(key)) setButtonLabel(button,'privacy.'+key);
  setDisabled($(id),disabled);
}

export function initPrivacy() {
  const {local,sensitive} = globalThis.Pdf4AgentPrivacy || {local:location.protocol==='file:',sensitive:false};
  const dialog=$('Dialog'), bar=$('Bar'), root=document.documentElement;
  const meter=createMeter($('Meter'),'privacyResult');
  let controller, progress, result, error, locked=false;
  // Bricks removes mounted controls during pagehide, before Chrome dispatches
  // the final visibilitychange. A restored bfcache document keeps its UI.
  let disposed=false;
  window.addEventListener('pagehide',event=>{
    if (!event.persisted) {disposed=true;controller?.abort();}
  });
  function status() {
    const stats=globalThis.Pdf4AgentMonitor?.snapshot();
    const network=navigator.onLine===false?'offline':navigator.onLine===true?'online':'unknown';
    const unsupported=!globalThis.Pdf4AgentPrivacy || !stats?.supported || !globalThis.Pdf4AgentIntegrity || !globalThis.crypto?.subtle;
    const alert=unsupported?'unsupported':stats.scripts || stats.connections?'incident':
      result?.failed.length || result?.missing.length?'mismatch':'';
    return {stats,network,alert};
  }

  function details(stats) {
    const list=$('History').querySelector('ol');
    $('History').hidden=!stats?.events.length;
    const fragment=document.createDocumentFragment();
    for (const {time,type,kind} of (stats?.events || []).reverse()) {
      const item=document.createElement('li');
      item.textContent=new Date(time).toLocaleTimeString(getLanguage())+' · '+word(type==='script'?'scripts':'connections')+' · '+kind;
      fragment.append(item);
    }
    list.replaceChildren(fragment);
  }

  function verification() {
    if (disposed) return;
    const pending=!!controller;
    const issues=result && [...result.failed,...result.missing];
    const unsupported=!globalThis.Pdf4AgentIntegrity || !globalThis.crypto?.subtle ||
      (local && !('webkitdirectory' in $('Folder')));
    label('Check',pending?'cancel':local?'pick':'verify',unsupported || locked);
    const state=pending?'checking':error?'error':!result?'pending':issues.length?'failed':'verified';
    const description=word(state,{
      done:progress?.checked||0,total:progress?.total||0,n:result?.total,
      bad:result?.failed.length,missing:result?.missing.length
    });
    text('Result',description);
    $('Result').dataset.state=state;
    $('Issues').hidden=!issues?.length;
    text('Issues',issues?.length ? issues.slice(0,5).join(' · ')+(issues.length>5?' …':'') : '');
    if (pending) meter.show(progress?.total ? Math.floor(progress.checked*100/progress.total):undefined,description);
    else meter.clear();
  }

  function render() {
    if (disposed) return;
    const {stats,network,alert}=status();
    const wasLocked=locked;
    locked=!!(sensitive && (alert || network!=='offline'));
    if (sensitive) root.dataset.privacyGate=locked?'locked':'open';
    const level=alert?'warn':sensitive?'sensitive':'normal';
    bar.dataset.level=level;
    const summary=[word(sensitive?'mode':local?'file':'web'),word(network)];
    if (alert) summary.push(word('warning'));
    text('State',summary.join(' · '));
    text('Context',word(local?'file':'web'));
    text('Network',word(network));
    for (const [id,n] of [['Scripts',stats?.scripts],['Connections',stats?.connections]]) {
      text(id,n?word('count',{n}):stats?.supported?word('none'):word('unknown'));
    }
    $('Alert').hidden=!alert&&!locked;
    text('Alert',[alert && word(alert),locked && word(alert?'stopped':'locked')].filter(Boolean).join(' '));
    $('Close').hidden=locked;
    text('Hint',word(local?'hintFile':'hintWeb'));
    text('ModeText',word(sensitive?'active':!local?'needFile':network==='offline'?'ready':'needOffline'));
    label('Mode',sensitive?'exit':local?'enter':'get',!sensitive && (!!controller || (local && (!!alert || network!=='offline'))));
    details(stats);
    verification();
    if (locked && !dialog.open) { dialog.showModal(); dialog.scrollTop=0; }
    if (locked && !wasLocked) { dialog.scrollTop=0; $('Title').tabIndex=-1; $('Title').focus({preventScroll:true}); }
    if (wasLocked && !locked && dialog.open) dialog.close();
  }

  async function check(files) {
    if (controller || locked) return;
    const task=controller=new AbortController();
    // Keep a failed verdict until a successful recheck. Never present a prior
    // clean result as the verdict on a different folder after cancellation.
    if (!result?.failed.length && !result?.missing.length) result=null;
    progress=null;error=false;
    render();
    try {
      result=await globalThis.Pdf4AgentIntegrity.check({files,signal:task.signal,onProgress:value=>{
        progress=value;
        verification();
      }});
    } catch (cause) {
      if (!task.signal.aborted) error=true;
    } finally {
      controller=null;
      $('Folder').value='';
      render();
    }
  }
  $('Open').onclick=()=>{render(); if (!dialog.open) dialog.showModal();dialog.scrollTop=0;};
  $('Close').onclick=()=>{if (!locked) dialog.close();};
  $('Check').onclick=()=>{
    if (controller) {controller.abort();return;}
    if (local) $('Folder').click(); else check();
  };
  $('Folder').onchange=event=>{if (event.target.files.length) check(event.target.files);};
  $('Mode').onclick=()=>{
    if (!local) {dialog.close();document.getElementById('packageBtn').click();return;}
    const {alert,network}=status();
    if (!sensitive && (alert || network!=='offline' || controller)) return render();
    // A new document has no old previews, in-flight state or private dictionary
    // references. Replace the current history entry to avoid a Back restoration.
    const next=new URL(location.href);
    next.search=sensitive?'':'?sensitive=1';
    next.hash='';
    location.replace(next.href);
  };
  dialog.addEventListener('cancel',event=>{if (locked) event.preventDefault();});
  dialog.addEventListener('close',()=>{if (locked) render();});
  for (const event of ['online','offline','pageshow','pdf4agent-privacy','app-language-changed']) {
    window.addEventListener(event,render);
  }
  document.addEventListener('visibilitychange',render);
  render();
}
