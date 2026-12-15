import {t} from './bricks-ui.js';
import {createMeter} from './progress-meter.js';
if('serviceWorker'in navigator&&location.protocol!=='file:'){
 const base = new URL('../',import.meta.url);
 const manifestPromise = fetch(new URL('offline-manifest.json',base),{cache:'no-store'}).then(response=>{if(!response.ok)throw Error('Offline manifest unavailable');return response.json();});
 // The user may finish a conversion before the first service worker controls
 // this tab. Save only that selected engine in the new release's cache.
 const pending = new Map();
 window.primeEarlyPdfAssets = (group) => {
   if (navigator.serviceWorker.controller) return;
   if (!pending.has(group)) pending.set(group, manifestPromise.then(async info => {
     const groupFiles = info.files.filter(file => {
       if (group==='light') return file==='js/office-lite.js';
       if (group==='full') return file==='js/office-full.js' || file.startsWith('vendor/office-full/');
       return file.startsWith('vendor/tesseract/') && (!file.includes('/lang/') || file.endsWith('/'+group+'.traineddata.gz'));
     });
     const cache = await caches.open('pdf4agent-static-'+encodeURIComponent(base.href)+'-'+info.version);
     await Promise.all(groupFiles.map(async file=>{
       const url = new URL(file,base);
       if (!await cache.match(url)) await cache.add(new Request(url,{integrity:info.integrity[file]}));
     }));
   }).catch(()=>{pending.delete(group);}));
   return pending.get(group);
 };
 const environment=document.getElementById('environment'), host=document.getElementById('offlineCacheProgress');
 const meter=createMeter(host, 'environment');
 let observed, phase='advanced.offlinePreparing', counts;
 function render() {
   environment.removeAttribute('data-i18n');
   environment.textContent=t(counts ? 'work.offlineCount' : phase, counts);
   const preparing=phase==='advanced.offlinePreparing';
   host.classList.toggle('hidden',!preparing);
   if (counts) {
     host.dataset.loaded=counts.loaded; host.dataset.total=counts.total;
   } else { delete host.dataset.loaded; delete host.dataset.total; }
   if (preparing) meter.show(counts ? Math.floor(100*counts.loaded/counts.total) : undefined, environment.textContent);
   else meter.clear();
 }
 function state(key) { phase=key; counts=undefined; render(); }
 function watch(worker) {
   if (!worker || worker===observed) return;
   observed=worker;
   function changed() {
     if (worker!==observed) return;
     if (worker.state==='activated') state('advanced.offlineReady');
     else if (worker.state==='redundant') state('advanced.offlineFailed');
   }
   state('advanced.offlinePreparing');
   worker.addEventListener('statechange',changed);
   changed();
   if (worker.state==='installing' || worker.state==='installed') worker.postMessage({type:'pdf4agent-cache-progress-request'});
 }
 navigator.serviceWorker.addEventListener('message', event=>{
   const data=event.data;
   if (!observed || event.source!==observed || phase!=='advanced.offlinePreparing' || data?.type!=='pdf4agent-cache-progress') return;
   if (!Number.isInteger(data.loaded) || !Number.isInteger(data.total) || data.total<=0 || data.loaded<0 || data.loaded>data.total || (counts && data.loaded<counts.loaded)) return;
   counts={loaded:data.loaded,total:data.total}; render();
 });
 window.addEventListener('app-language-changed',render);
 render();
 manifestPromise.then(manifest=>{
   const workerURL=new URL('../sw.js',import.meta.url);workerURL.searchParams.set('v',manifest.version);
   return navigator.serviceWorker.register(workerURL,{updateViaCache:'none'});
 }).then(registration=>{
   registration.addEventListener('updatefound',()=>watch(registration.installing));
   watch(registration.installing || registration.waiting || registration.active);
 }).catch(()=>state('advanced.offlineFailed'));
}
