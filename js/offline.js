import {t} from './bricks-ui.js';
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
       if (!await cache.match(url)) await cache.add(url);
     }));
   }).catch(()=>{pending.delete(group);}));
   return pending.get(group);
 };
 manifestPromise.then(manifest=>{
  const workerURL=new URL('../sw.js',import.meta.url);workerURL.searchParams.set('v',manifest.version);
  return navigator.serviceWorker.register(workerURL,{updateViaCache:'none'});
 }).then(registration=>{
  const worker=registration.installing;
  const environment=document.getElementById('environment');
  if(worker){environment.textContent=t('advanced.offlinePreparing');worker.addEventListener('statechange',()=>{
   if(worker.state==='activated')environment.textContent=t('advanced.offlineReady');
   else if(worker.state==='redundant')environment.textContent=t('advanced.offlineFailed');
  });}
  else if(registration.active)environment.textContent=t('advanced.offlineReady');
 }).catch(()=>{document.getElementById('environment').textContent=t('advanced.offlineFailed');});
}
