/* Cache only release assets. Never cache user documents, test fixtures, or generated output. */
'use strict';
const scope=new URL(self.registration.scope);
const version=new URL(self.location.href).searchParams.get('v');
const prefix='pdf4agent-static-'+encodeURIComponent(scope.href)+'-';
const name=prefix+version;
const fileURL=file=>new URL(file,scope).href;
const manifestURL=fileURL('offline-manifest.json');
const optional=file=>file.startsWith('vendor/tesseract/')||file.startsWith('vendor/office-full/')||
  file==='js/office-lite.js'||file==='js/office-full.js';

function isolated(response,publicAPI) {
  const headers=new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy','same-origin');
  headers.set('Cross-Origin-Embedder-Policy','require-corp');
  headers.set('Cross-Origin-Resource-Policy',publicAPI?'cross-origin':'same-origin');
  if (publicAPI) headers.set('Access-Control-Allow-Origin','*');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

let loading;
async function inventory() {
  if (!loading) loading=(async()=>{
    const cache=await caches.open(name);
    const response=await cache.match(manifestURL) || await fetch(manifestURL,{cache:'no-store'});
    if (!response.ok) throw Error('Offline manifest unavailable');
    const info=await response.json();
    if (!version || info.version!==version || !info.shell?.includes('index.html') ||
        !info.shell.every(file=>info.files.includes(file) && info.hashes[file])) throw Error('Unexpected release');
    return {info,cache,files:new Set(info.files),core:info.files.filter(file=>!optional(file))};
  })().catch(error=>{loading=undefined;throw error;});
  return loading;
}

async function matches(response,expected) {
  if (!response.ok || response.status===206 || response.redirected) return false;
  if (!expected) return true;
  const bytes=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')===expected;
}

async function readAsset(file,mode='default') {
  const {info}=await inventory();
  const url=fileURL(file);
  const first=await fetch(url,{cache:mode,redirect:'error'});
  if (await matches(first,info.hashes[file])) return first;
  // An HTTP cache may contain an earlier release after a site update.
  const fresh=await fetch(url,{cache:'reload',redirect:'error'});
  if (!await matches(fresh,info.hashes[file])) throw Error('Unexpected static resource: '+file);
  return fresh;
}

async function batches(files,save,after) {
  for (let index=0;index<files.length;index+=8) {
    const batch=files.slice(index,index+8);
    await Promise.all(batch.map(save));
    if (after) await after(index+batch.length);
  }
}

async function existing(cache) {
  return new Set((await cache.keys()).map(request=>request.url));
}

async function migrate(oldName,current) {
  const old=await caches.open(oldName);
  const oldInfo=await (await old.match(manifestURL))?.json();
  const previous=await existing(old);
  // Pre-lazy releases fetched everything except optional engines. Do not turn
  // that legacy bulk download into a new opt-in for every updated release.
  const candidates=Object.keys(current.info.hashes).filter(file=>
    !current.info.shell.includes(file) && previous.has(fileURL(file)) &&
    (oldInfo?.shell || optional(file)));
  await batches(candidates,async file=>{
    const response=await old.match(fileURL(file));
    if (response && await matches(response,current.info.hashes[file]))
      await current.cache.put(fileURL(file),response);
  });
}

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const current=await inventory();
  const {cache,info}=current;
  const previous=(await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==name);
  try {
    await batches(info.shell,async file=>{
      await cache.put(fileURL(file),await readAsset(file,'force-cache'));
    });
    for (const old of previous) {
      try {await migrate(old,current);} catch { /* Migration is optional on low storage devices. */ }
    }
    await cache.put(manifestURL,new Response(JSON.stringify(info),{headers:{'Content-Type':'application/json'}}));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  // Do not take over tabs running another version of the toolbox.
  if (!self.registration.active) await self.skipWaiting();
})()));

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await inventory();
  for (const key of await caches.keys()) if (key.startsWith(prefix)&&key!==name) await caches.delete(key);
  await self.clients.claim();
})()));

let preparing,progress,lastReport=0;
async function report(state,loaded,total) {
  progress={type:'pdf4agent-cache-progress',state,loaded,total};
  if (state==='preparing' && loaded && loaded<total && Date.now()-lastReport<200) return;
  lastReport=Date.now();
  for (const client of await self.clients.matchAll({type:'window'}))
    if (client.url.startsWith(scope.href)) client.postMessage(progress);
}

async function prepare() {
  try {
    const {cache,core}=await inventory();
    const present=await existing(cache);
    const missing=core.filter(file=>!present.has(fileURL(file)));
    const start=core.length-missing.length;
    await report('preparing',start,core.length);
    await batches(missing,async file=>{
      await cache.put(fileURL(file),await readAsset(file));
    },n=>report('preparing',start+n,core.length));
    await report('ready',core.length,core.length);
  } catch {
    // Keep the shell and completed batches available. Another click retries only missing resources.
    await report('failed');
  } finally {
    preparing=undefined;
  }
}

async function reply(client) {
  const {cache,core}=await inventory();
  const present=await existing(cache);
  const state=core.every(file=>present.has(fileURL(file)))?'ready':'demand';
  client.postMessage(preparing && progress || {type:'pdf4agent-cache-progress',state});
}

self.addEventListener('message',event=>{
  if (!event.source?.url?.startsWith(scope.href) || event.data?.version!==version) return;
  switch(event.data.type) {
    case 'pdf4agent-cache-progress-request':
      event.waitUntil(reply(event.source));
      break;
    case 'pdf4agent-cache-prepare':
      event.waitUntil(preparing ||= prepare());
      break;
    case 'pdf4agent-cache-early':
      // Resources requested before clients.claim() never generated a fetch event.
      event.waitUntil((async()=>{
        const {cache,files,info}=await inventory();
        const selected=event.data.files.filter(file=>files.has(file)&&!info.shell.includes(file));
        await batches(selected,async file=>{
          try {
            if (!await cache.match(fileURL(file))) await cache.put(fileURL(file),await readAsset(file,'force-cache'));
          } catch { /* A best-effort cache miss must not cancel the user's action. */ }
        });
      })());
      break;
  }
});

self.addEventListener('fetch',event=>{
  if (event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if (url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname) ||
      url.searchParams.has('release') || url.pathname===new URL('release-manifest.json',scope).pathname) return;
  event.respondWith((async()=>{
    const relative=decodeURIComponent(url.pathname.slice(scope.pathname.length))||'index.html';
    const publicAPI=relative.startsWith('api/');
    const {cache,files,info}=await inventory();
    if (relative==='offline-manifest.json') {
      try {
        const fresh=await fetch(event.request,{cache:'no-store'});
        if (fresh.ok) return isolated(fresh,publicAPI);
      } catch { /* Offline reload uses this active worker's manifest. */ }
      return isolated(await cache.match(manifestURL),publicAPI);
    }
    if (!files.has(relative)) return isolated(await fetch(event.request),publicAPI);
    const canonical=fileURL(relative);
    const saved=await cache.match(canonical);
    if (saved) return isolated(saved,publicAPI);
    let response=await fetch(event.request);
    if (response.ok && !url.search && !event.request.headers.has('range')) {
      // A previous release can outlive its HTTP freshness window in this
      // browser. Revalidate once before rejecting bytes from a different build.
      if (!await matches(response,info.hashes[relative])) {
        response=await fetch(event.request,{cache:'reload'});
        if (!await matches(response,info.hashes[relative])) return Response.error();
      }
      try { await cache.put(canonical,response.clone()); } catch { /* Live use still works if quota is exhausted. */ }
    }
    return isolated(response,publicAPI);
  })());
});
