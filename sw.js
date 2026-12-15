/* Only shipped static resources are cached. User documents never enter CacheStorage. */
'use strict';
const prefix='pdf4agent-static-'+encodeURIComponent(self.registration.scope)+'-';
const optional=file=>file.startsWith('vendor/tesseract/')||file.startsWith('vendor/office-full/')||file==='js/office-lite.js'||file==='js/office-full.js';
function isolated(response,publicAPI){const headers=new Headers(response.headers);headers.set('Cross-Origin-Opener-Policy','same-origin');headers.set('Cross-Origin-Embedder-Policy','require-corp');headers.set('Cross-Origin-Resource-Policy',publicAPI?'cross-origin':'same-origin');if(publicAPI)headers.set('Access-Control-Allow-Origin','*');return new Response(response.body,{status:response.status,statusText:response.statusText,headers});}
const scope = new URL(self.registration.scope);
const version = new URL(self.location.href).searchParams.get('v');
const cacheName = prefix + version;
const manifestURL = new URL('offline-manifest.json',scope);
let metadata;
// A worker may restart while a different release is being deployed. Its
// allowlist and resources always belong to the version it registered with.
async function manifest(cache) {
  if (!metadata) {
    metadata = (async () => {
      const response = await cache.match(manifestURL) || await fetch(manifestURL,{cache:'no-store'});
      if (!response.ok) throw Error('Offline manifest unavailable');
      const info = await response.json();
      if (!version || info.version !== version || !info.files.every(file =>
          /^sha256-[A-Za-z0-9+/]{43}=$/.test(info.integrity?.[file]) &&
          new URL(file,scope).href.startsWith(scope.href))) throw Error('Offline manifest mismatch');
      return info;
    })().catch(error => { metadata = null; throw error; });
  }
  return metadata;
}
// Keep late-opening clients in sync without broadcasting a message for every file.
let installProgress, lastReport = 0;
async function reportInstall(loaded, total) {
  installProgress = {type:'pdf4agent-cache-progress', loaded, total};
  if (loaded && loaded < total && Date.now() - lastReport < 200) return;
  lastReport = Date.now();
  try {
    const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of clients) if (client.url.startsWith(self.registration.scope)) client.postMessage(installProgress);
  } catch { /* A tab closing does not affect the installation. */ }
}
self.addEventListener('message', event => {
  if (event.data?.type === 'pdf4agent-cache-progress-request' && installProgress && event.source?.url?.startsWith(self.registration.scope))
    event.source.postMessage(installProgress);
});
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 const installed=await cache.match(manifestURL);
 // Bounded groups avoid overwhelming phones. Installation is atomic: a failure
 // keeps the previous active worker and its cache intact.
 try{
  const info=await manifest(cache);
  const initial=info.files.filter(file=>!optional(file));
  await reportInstall(0,initial.length);
  for(let index=0;index<initial.length;index+=12){
    const batch=initial.slice(index,index+12);
    await cache.addAll(batch.map(file=>new Request(new URL(file,scope),{
      integrity:info.integrity[file], cache:'reload'
    })));
    await reportInstall(index+batch.length,initial.length);
  }
  await cache.put(manifestURL,new Response(JSON.stringify(info),{headers:{'Content-Type':'application/json'}}));await self.skipWaiting();
 }catch(error){if(!installed)await caches.delete(cacheName);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 if(url.searchParams.has('release')||url.pathname===new URL('release-manifest.json',scope).pathname)return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName);
  const relative=decodeURIComponent(url.pathname.slice(scope.pathname.length))||'index.html',publicAPI=relative.startsWith('api/');
  // The release descriptor must be fresh while online; otherwise a cache-first
  // manifest would prevent an installed app from discovering future releases.
  if(relative==='offline-manifest.json'){
    try{const response=await fetch(event.request,{cache:'no-store'});if(response.ok)return isolated(response,publicAPI);}catch{}
    const fallback=await cache.match(manifestURL);if(fallback)return isolated(fallback,publicAPI);
  }
  const cached=await cache.match(new URL(relative,scope));
  if(cached)return isolated(cached,publicAPI);
  // OCR models/cores load only when selected and are then reusable offline.
  // The allowlist prevents caching inputs, results or dynamic test artifacts.
  const info=await manifest(cache);
  if(!info.files.includes(relative))return isolated(await fetch(event.request),publicAPI);
  const response=await fetch(new URL(relative,scope),{integrity:info.integrity[relative]});
  if(response.ok){try{await cache.put(new URL(relative,scope),response.clone());}catch{/* Large optional engines may exceed the device cache quota; keep the live response usable. */}}
  return isolated(response,publicAPI);
 })());
});
