import {setDisabled,t} from './bricks-ui.js';
import {createMeter} from './progress-meter.js';

if ('serviceWorker' in navigator && location.protocol!=='file:') {
  const service=navigator.serviceWorker;
  const base=new URL('../',import.meta.url);
  const host=document.getElementById('offlineCacheProgress');
  const environment=document.getElementById('environment');
  const meter=createMeter(host,'environment');
  let worker,version,counts,phase='demand';
  const keys={
    demand:'work.cacheOnDemand',preparing:'advanced.offlinePreparing',
    ready:'advanced.offlineReady',failed:'work.cacheFailed',update:'work.cacheUpdate'
  };

  function render() {
    const preparing=phase==='preparing';
    const button=document.getElementById('cacheBtn');
    if (button) {
      button.hidden=!worker || phase==='ready' || phase==='update';
      setDisabled(button,preparing);
    }
    environment.removeAttribute('data-i18n');
    environment.textContent=t(counts?'work.offlineCount':keys[phase],counts);
    host.classList.toggle('hidden',!preparing);
    host.dataset.state=phase;
    if (counts) {
      host.dataset.loaded=counts.loaded;host.dataset.total=counts.total;
    } else {
      delete host.dataset.loaded;delete host.dataset.total;
    }
    if (preparing) meter.show(counts?Math.floor(100*counts.loaded/counts.total):undefined,environment.textContent);
    else meter.clear();
  }

  function state(next,progress) {phase=next;counts=progress;render();}
  function post(type,extra={}) {worker.postMessage({type,version,...extra});}
  window.addEventListener('app-language-changed',render);
  document.addEventListener('click',event=>{
    if (!event.target.closest('#cacheBtn') || !worker || !['failed','demand'].includes(phase)) return;
    state('preparing');
    try {post('pdf4agent-cache-prepare');} catch {state('failed');}
  });
  service.addEventListener('message',event=>{
    const data=event.data;
    if (!worker || event.source!==worker || data?.type!=='pdf4agent-cache-progress' || phase==='update') return;
    if (data.state==='preparing') {
      const {loaded,total}=data;
      if (!Number.isInteger(loaded) || !Number.isInteger(total) || total<=0 ||
          loaded<0 || loaded>total || counts && loaded<counts.loaded) return;
      state('preparing',{loaded,total});
    } else if (data.state==='ready'||data.state==='failed'||(data.state==='demand'&&phase!=='preparing')) {
      state(data.state);
    }
  });

  // An immediate tool launch must not wait for the worker. Keep only names in
  // the release allowlist from this page's early resource timings.
  function captureEarly(info) {
    const allowed=new Map(info.files.filter(file=>!info.shell.includes(file))
      .map(file=>[new URL(file,base).href,file]));
    const cutoff=performance.now();
    const sent=new Set();
    function collect(entries) {
      const files=[];
      for (const entry of entries) {
        const file=allowed.get(entry.name);
        if (file && entry.startTime<=cutoff && !sent.has(file)) {
          sent.add(file);files.push(file);
        }
      }
      if (files.length) post('pdf4agent-cache-early',{files});
    }
    collect(performance.getEntriesByType('resource'));
    if ('PerformanceObserver' in window) {
      const observer=new PerformanceObserver(list=>collect(list.getEntries()));
      observer.observe({entryTypes:['resource']});
      setTimeout(()=>observer.disconnect(),30000);
    }
  }

  const firstVisit=!service.controller;
  const manifest=fetch(new URL('offline-manifest.json',base),{cache:'no-store'}).then(response=>{
    if (!response.ok) throw Error('Offline manifest unavailable');
    return response.json();
  });

  // OCR and Office can finish before the first worker is active. Retain only
  // the chosen edition and language, with the same scope-specific cache key.
  const pending=new Map();
  window.primeEarlyPdfAssets=group=>{
    if (service.controller) return;
    if (!pending.has(group)) pending.set(group,manifest.then(async info=>{
      const groupFiles=info.files.filter(file=>{
        if (group==='light') return file==='js/office-lite.js';
        if (group==='full') return file==='js/office-full.js' || file.startsWith('vendor/office-full/');
        return file.startsWith('vendor/tesseract/') && (!file.includes('/lang/') || file.endsWith('/'+group+'.traineddata.gz'));
      });
      const cache=await caches.open('pdf4agent-static-'+encodeURIComponent(base.href)+'-'+info.version);
      await Promise.all(groupFiles.map(async file=>{
        const url=new URL(file,base);
        if(!url.href.startsWith(base.href) || !info.hashes[file])throw Error('Unknown offline asset');
        if (file.endsWith('.html')) {
          // Let the verified worker own all HTML writes, including the Office frame.
          service.ready.then(registration=>{
            const target=registration.active;
            if (target && new URL(target.scriptURL).searchParams.get('v')===info.version)
              target.postMessage({type:'pdf4agent-cache-early',version:info.version,files:[file]});
          }).catch(()=>{});
          return;
        }
        if(await cache.match(url))return;
        const response=await fetch(url,{redirect:'error'});
        if (!response.ok || response.status===206)throw Error('Offline asset unavailable');
        const digest=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
        const sha=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
        if (sha!==info.hashes[file])throw Error('Unexpected offline asset');
        await cache.put(url,response);
      }));
    }).catch(()=>{pending.delete(group);}));
    return pending.get(group);
  };

  render();
  manifest.then(async info=>{
    version=info.version;
    const workerURL=new URL('sw.js',base);
    workerURL.searchParams.set('v',version);
    const registration=await service.register(workerURL,{updateViaCache:'none'});
    function changed() {
      const active=service.controller;
      if (registration.waiting && active) return state('update');
      if (active && active.scriptURL===workerURL.href && active!==worker) {
        worker=active;
        post('pdf4agent-cache-progress-request');
        if (firstVisit) captureEarly(info);
      }
    }
    function watch() {
      const installing=registration.installing;
      installing?.addEventListener('statechange',()=>{
        if (installing.state==='redundant') state('failed');
        else changed();
      });
      changed();
    }
    service.addEventListener('controllerchange',changed);
    registration.addEventListener('updatefound',watch);
    watch();
  }).catch(()=>state('failed'));
}
