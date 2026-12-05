/* Only shipped static resources are cached. User documents never enter CacheStorage. */
'use strict';
const prefix='pdf4agent-static-'+encodeURIComponent(self.registration.scope)+'-';
const optional=file=>file.startsWith('vendor/tesseract/')||file.startsWith('vendor/office-full/')||file==='js/office-lite.js'||file==='js/office-full.js';
function isolated(response,publicAPI){const headers=new Headers(response.headers);headers.set('Cross-Origin-Opener-Policy','same-origin');headers.set('Cross-Origin-Embedder-Policy','require-corp');headers.set('Cross-Origin-Resource-Policy',publicAPI?'cross-origin':'same-origin');if(publicAPI)headers.set('Access-Control-Allow-Origin','*');return new Response(response.body,{status:response.status,statusText:response.statusText,headers});}
let metadata;
async function manifest(){return metadata||(metadata=(async()=>{const url=new URL('offline-manifest.json',self.registration.scope);let response;try{response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error();}catch{response=await caches.match(url);}if(!response)throw Error('Offline manifest unavailable');return response.json();})());}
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
 const info=await manifest(),cache=await caches.open(prefix+info.version);
 // Bounded groups avoid overwhelming phones. Installation is atomic: a failure
 // keeps the previous active worker and its cache intact.
 const initial=info.files.filter(file=>!optional(file));
 try{
  await reportInstall(0,initial.length);
  for(let index=0;index<initial.length;index+=12){
    const batch=initial.slice(index,index+12);
    await cache.addAll(batch.map(file=>new URL(file,self.registration.scope).href));
    await reportInstall(index+batch.length,initial.length);
  }
  await cache.put(new URL('offline-manifest.json',self.registration.scope),new Response(JSON.stringify(info),{headers:{'Content-Type':'application/json'}}));await self.skipWaiting();
 }catch(error){await caches.delete(prefix+info.version);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const info=await manifest();for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==prefix+info.version)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url),scope=new URL(self.registration.scope);
 if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 if(url.searchParams.has('release')||url.pathname===new URL('release-manifest.json',scope).pathname)return;
 event.respondWith((async()=>{
  const relative=decodeURIComponent(url.pathname.slice(scope.pathname.length))||'index.html',publicAPI=relative.startsWith('api/');
  // The release descriptor must be fresh while online; otherwise a cache-first
  // manifest would prevent an installed app from discovering future releases.
  if(relative==='offline-manifest.json'){
    try{const response=await fetch(event.request,{cache:'no-store'});if(response.ok)return isolated(response,publicAPI);}catch{}
    const fallback=await caches.match(new URL(relative,self.registration.scope).href);if(fallback)return isolated(fallback,publicAPI);
  }
  const cached=await caches.match(new URL(relative,self.registration.scope).href);
  if(cached)return isolated(cached,publicAPI);
  const response=await fetch(event.request);
  // OCR models/cores load only when selected and are then reusable offline.
  // The allowlist prevents caching inputs, results or dynamic test artifacts.
  const info=await manifest();
  if(response.ok&&info.files.includes(relative)){try{const cache=await caches.open(prefix+info.version);await cache.put(new URL(relative,self.registration.scope),response.clone());}catch{/* Large optional engines may exceed the device cache quota; keep the live response usable. */}}
  return isolated(response,publicAPI);
 })());
});
