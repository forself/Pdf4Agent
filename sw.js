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
async function inventory(installing=false) {
  if (!loading) loading=(async()=>{
    const cache=await caches.open(name);
    const response=(!installing && await cache.match(manifestURL)) || await fetch(manifestURL,{cache:'no-store'});
    if (!response.ok) throw Error('Offline manifest unavailable');
    const info=await response.json();
    if (!version || info.version!==version || !info.shell?.includes('index.html') ||
        !info.shell.every(file=>info.files.includes(file) && info.hashes[file])) throw Error('Unexpected release');
    if (info.hashes['index.html']!==entrySHA256 || info.hashes[archivePath]!==archiveSHA256 ||
        !info.files.includes(archivePath) || !Object.entries(pagePins).every(([file,pin])=>
          info.files.includes(file) && info.hashes[file]===pin) ||
        info.files.some(file=>/\.html$/i.test(file) && !Object.hasOwn(pagePins,file)))
      throw Error('Offline HTML manifest mismatch');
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

// Never accept or rewrite injected markup. Only a complete HTML response at
// the expected URL is eligible for substitution with a separate pinned copy.
function checkPageResponse(response,file) {
  if (response.status!==200 || response.redirected || response.url!==fileURL(file) ||
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get('Content-Type')||'')) {
    throw Error('Invalid static HTML response: '+file);
  }
}

let secondary;
async function packagedHtml(file) {
  if (file==='index.html') return entryBase64;
  if (!secondary) secondary=(async()=>{
    const {cache}=await inventory();
    const saved=await cache.match(fileURL(archivePath));
    const response=saved||await readAsset(archivePath,'force-cache');
    if (!await matches(response,archiveSHA256)) throw Error('Invalid offline HTML archive');
    return response.json();
  })().catch(error=>{secondary=undefined;throw error;});
  const entries=await secondary;
  if (!Object.hasOwn(entries,file)) throw Error('Missing offline HTML copy');
  return entries[file];
}

async function verifiedCopy(file,response) {
  const {info}=await inventory();
  const expected=pagePins[file];
  if (!expected || expected!==info.hashes[file]) throw Error('HTML release mismatch');
  const data=Uint8Array.from(atob(await packagedHtml(file)),c=>c.charCodeAt(0));
  // Preserve site restrictions. Never copy refresh, link/preload, entity
  // validators, content length or encoding from the rejected representation.
  const headers=new Headers({'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});
  for (const key of ['Content-Security-Policy','Content-Security-Policy-Report-Only',
    'Permissions-Policy','Referrer-Policy','X-Frame-Options','Cross-Origin-Embedder-Policy',
    'Cross-Origin-Opener-Policy','Cross-Origin-Resource-Policy','Origin-Agent-Cluster',
    'Document-Policy','X-Permitted-Cross-Domain-Policies','Cache-Control']) {
    if (response.headers.has(key)) headers.set(key,response.headers.get(key));
  }
  const restored=new Response(data,{headers});
  if (!await matches(restored,expected)) throw Error('Invalid HTML copy: '+file);
  return restored;
}

async function readAsset(file,mode='default') {
  const {info}=await inventory();
  const url=fileURL(file),html=Object.hasOwn(pagePins,file);
  for (const cache of [mode,'reload']) {
    const response=await fetch(url,{cache,redirect:'error'});
    if (html) checkPageResponse(response,file);
    if (await matches(response,info.hashes[file])) return response;
    if (cache==='reload' && html) return verifiedCopy(file,response);
  }
  throw Error('Unexpected static resource: '+file);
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
    !Object.hasOwn(pagePins,file) && !current.info.shell.includes(file) && previous.has(fileURL(file)) &&
    (oldInfo?.shell || optional(file)));
  await batches(candidates,async file=>{
    const response=await old.match(fileURL(file));
    if (response && await matches(response,current.info.hashes[file]))
      await current.cache.put(fileURL(file),response);
  });
}

self.addEventListener('install',event=>event.waitUntil((async()=>{
  // An automatic update can fetch new worker bytes via the old version URL.
  // Never overwrite or delete the cache still owned by that active worker.
  const active=self.registration.active;
  if (active && new URL(active.scriptURL).searchParams.get('v')===version)
    throw Error('The active version already owns this cache');
  try {
    const current=await inventory(true);
    const {cache,info}=current;
    const previous=(await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==name);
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
    if (Object.hasOwn(pagePins,relative)) {
      // Recheck HTML even on cache hits. A local change must not be served
      // silently. In particular, never fall through to a raw HTML response.
      if (saved) {
        if (!await matches(saved,pagePins[relative]))return Response.error();
        return isolated(saved,publicAPI);
      }
      const verified=await readAsset(relative);
      try {await cache.put(canonical,verified.clone());} catch { /* Quota */ }
      return isolated(verified,publicAPI);
    }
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

// Generated offline HTML pins. Rebuild with scripts/build-integrity.mjs.
const entryBase64='PCFkb2N0eXBlIGh0bWw+CjxodG1sIGxhbmc9InpoLUhhbnQiIGRhdGEtdGhlbWU9ImxpZ2h0IiBkYXRhLXR5cGU9InNvZnR3YXJlIiBkYXRhLXJhZGl1cz0ic29mdCI+CjxoZWFkPgogIDxtZXRhIG5hbWU9InBhZ2UtdHlwZSIgY29udGVudD0ic29mdHdhcmUiPgogIDxtZXRhIG5hbWU9InNpdGUta2luZCIgY29udGVudD0ic29mdHdhcmUiPgogIDxtZXRhIGNoYXJzZXQ9IlVURi04Ij4KICA8bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSx2aWV3cG9ydC1maXQ9Y292ZXIiPgogIDxtZXRhIGh0dHAtZXF1aXY9IkNvbnRlbnQtU2VjdXJpdHktUG9saWN5IiBjb250ZW50PSJkZWZhdWx0LXNyYyAnc2VsZic7IHNjcmlwdC1zcmMgJ3NlbGYnIGJsb2I6ICd3YXNtLXVuc2FmZS1ldmFsJzsgc3R5bGUtc3JjICdzZWxmJyAnc2hhMjU2LVVQMFFaZzdpcnZTTXZPQno5bUgyUElJRTI4KzU3VWlhdlJmZVZlYTBsM2c9JzsgaW1nLXNyYyAnc2VsZicgYmxvYjogZGF0YTo7IG1lZGlhLXNyYyBibG9iOjsgZm9udC1zcmMgJ3NlbGYnIGJsb2I6IGRhdGE6OyBjb25uZWN0LXNyYyAnc2VsZicgYmxvYjogZGF0YTo7IHdvcmtlci1zcmMgJ3NlbGYnIGJsb2I6OyBvYmplY3Qtc3JjICdub25lJzsgYmFzZS11cmkgJ3NlbGYnOyBmb3JtLWFjdGlvbiAnbm9uZSciPgogIDxzY3JpcHQgc3JjPSJqcy9lbnRyeS1wb2xpY3kuanMiPjwvc2NyaXB0PgogIDwhLS0gRmV0Y2ggaW4gcGFyYWxsZWwgYWZ0ZXIgdGhlIHRyYW5zcG9ydCBwb2xpY3kuIEtlZXAgZXhlY3V0aW9uIG9yZGVyIHVuY2hhbmdlZC4gLS0+CiAgPGxpbmsgcmVsPSJwcmVsb2FkIiBocmVmPSJwb3J0YWJsZS9hcHAuanMiIGFzPSJzY3JpcHQiPgogIDxsaW5rIHJlbD0icHJlbG9hZCIgaHJlZj0ianMvcHJpdmFjeS1tb25pdG9yLmpzIiBhcz0ic2NyaXB0Ij4KICA8bGluayByZWw9InByZWxvYWQiIGhyZWY9ImpzL3ByaXZhY3ktaW50ZWdyaXR5LmpzIiBhcz0ic2NyaXB0Ij4KICA8c2NyaXB0IHNyYz0ianMvcHJpdmFjeS1oYXNoZXMuanMiPjwvc2NyaXB0PgogIDxzY3JpcHQgc3JjPSJqcy9wcml2YWN5LW1vbml0b3IuanMiPjwvc2NyaXB0PgogIDxzY3JpcHQgc3JjPSJqcy9wcml2YWN5LWludGVncml0eS5qcyI+PC9zY3JpcHQ+CiAgPG1ldGEgbmFtZT0iZGVzY3JpcHRpb24iIGNvbnRlbnQ9IuWcqOeAj+imveWZqOWFp+WQiOS9teOAgeWIhuWJsuiIh+i9ieaPmyBQREbvvIzmlK/mj7TmnKzmqZ8gT0NS44CB6KGo5Zau5pO35Y+W6IiH5om55qyh6JmV55CG44CCIj4KICA8dGl0bGU+UGRmNEFnZW50IMK3IFBERiDlt6XlhbfnrrE8L3RpdGxlPgogIDxsaW5rIHJlbD0iaWNvbiIgaHJlZj0iZGF0YTosIj4KICA8bGluayByZWw9ImRlc2NyaWJlZGJ5IiB0eXBlPSJhcHBsaWNhdGlvbi9qc29uIiBocmVmPSJhcGkvY2F0YWxvZy5qc29uIiB0aXRsZT0iUGRmNEFnZW50IHRvb2wgY2F0YWxvZyI+CiAgPGxpbmsgcmVsPSJwcmVsb2FkIiBocmVmPSJsaWIvdWlfY29tcG9uZW50cy9wYWxldHRlLmNzcyIgYXM9InN0eWxlIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImxpYi91aV9jb21wb25lbnRzL3RoZW1lLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJsaWIvdWlfY29tcG9uZW50cy9jb21tb24vQmFzaWNCdXR0b24vQmFzaWNCdXR0b24udGhlbWUuY3NzIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImxpYi91aV9jb21wb25lbnRzL2NvbW1vbi9GZWF0dXJlQ2FyZC9GZWF0dXJlQ2FyZC50aGVtZS5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3Rvb2xib3gubWluLmNzcyI+CiAgPHNjcmlwdCBzcmM9ImpzL2Jvb3QtbWV0ZXIuanMiPjwvc2NyaXB0PgogIDxzY3JpcHQgZGVmZXIgc3JjPSJqcy9lbnRyeS5qcyI+PC9zY3JpcHQ+CjwvaGVhZD4KPGJvZHk+CiAgPGhlYWRlciBpZD0ibWFzdCIgY2xhc3M9Im5hdiI+CiAgICA8YSBjbGFzcz0iZGVzay1za2lwIiBocmVmPSIjbWFpbiIgZGF0YS1pMThuPSJ3b3JrLnNraXAiPjwvYT4KICAgIDxkaXYgY2xhc3M9IndyYXAgbWFzdC1iYXIiPgogICAgICA8YSBjbGFzcz0iYnJhbmQiIGhyZWY9IiNtYWluIj48c3BhbiBjbGFzcz0iYnJhbmQtbWFyayIgYXJpYS1oaWRkZW49InRydWUiPjxpPjwvaT48L3NwYW4+PHNwYW4gZGF0YS1pMThuPSJ3b3JrLmJyYW5kIj48L3NwYW4+PC9hPgogICAgICA8c2VjdGlvbiBpZD0icHJpdmFjeUJhciIgYXJpYS1sYWJlbGxlZGJ5PSJwcml2YWN5T3BlbiI+CiAgICAgICAgPGRpdiBpZD0icHJpdmFjeVN1bW1hcnkiPjxzcGFuIGNsYXNzPSJwcml2YWN5LXNoaWVsZCIgYXJpYS1oaWRkZW49InRydWUiPjwvc3Bhbj48c3BhbiBpZD0icHJpdmFjeVN0YXRlIiByb2xlPSJzdGF0dXMiPjwvc3Bhbj48L2Rpdj4KICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InByaXZhY3lPcGVuIiBjbGFzcz0idGV4dC1idXR0b24iIGRhdGEtaTE4bj0icHJpdmFjeS5vcGVuIiBhcmlhLWhhc3BvcHVwPSJkaWFsb2ciPjwvYjRhLXNsb3Q+CiAgICAgIDwvc2VjdGlvbj4KICAgICAgPGRpdiBjbGFzcz0ibWFzdC1hY3Rpb25zIj4KICAgICAgICA8ZGl2IGlkPSJsYW5ndWFnZUNvbnRyb2wiPjwvZGl2PgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0idGhlbWVCdG4iIGNsYXNzPSJ0ZXh0LWJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLmRhcmsiPjwvYjRhLXNsb3Q+CiAgICAgICAgPGRpdiBjbGFzcz0iZGlzdHJpYnV0aW9uIj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InBhY2thZ2VCdG4iIGNsYXNzPSJzZWNvbmRhcnkiIGRhdGEtaTE4bj0id29yay5kb3dubG9hZEFwcCI+PC9iNGEtc2xvdD48L2Rpdj4KICAgICAgPC9kaXY+CiAgICA8L2Rpdj4KICAgIDxkaXYgaWQ9InN0YXJ0dXBTdGF0dXMiIGNsYXNzPSJzdGFydHVwLXN0YXR1cyIgcm9sZT0ic3RhdHVzIj4KICAgICAgPHNwYW4gaWQ9InN0YXJ0dXBMYWJlbCI+5q2j5Zyo6LyJ5YWl5bel5YW3566x4oCmPC9zcGFuPgogICAgICA8bm9zY3JpcHQ+6KuL5ZWf55SoIEphdmFTY3JpcHQg5b6M6YeN5paw6ZaL5ZWfIFBkZjRBZ2VudOOAgkVuYWJsZSBKYXZhU2NyaXB0IGFuZCByZW9wZW4gdGhlIHRvb2xib3guIEphdmFTY3JpcHQg44KS5pyJ5Yq544Gr44GX44Gm6ZaL44GN55u044GX44Gm44GP44Gg44GV44GE44CCPC9ub3NjcmlwdD4KICAgICAgPHNwYW4gaWQ9InN0YXJ0dXBNZXRlciI+PC9zcGFuPgogICAgPC9kaXY+CiAgICA8c3BhbiBpZD0icGFja2FnZVN0YXR1cyIgY2xhc3M9IndyYXAiIHJvbGU9InN0YXR1cyIgYXJpYS1saXZlPSJwb2xpdGUiPjwvc3Bhbj4KICAgIDxkaXYgaWQ9InRvb2xMb2FkaW5nIiByb2xlPSJzdGF0dXMiIGhpZGRlbj48L2Rpdj4KICAgIDxkaXYgY2xhc3M9ImJyZWFkY3J1bWIiIGlkPSJicmVhZGNydW1iIiBkYXRhLWkxOG49IndvcmsuZGVzayI+PC9kaXY+CiAgPC9oZWFkZXI+CiAgPG1haW4gaWQ9Im1haW4iIHRhYmluZGV4PSItMSI+CiAgICA8c2VjdGlvbiBpZD0iaG9tZVZpZXciIGFyaWEtbGFiZWxsZWRieT0iZGVza1RpdGxlIj4KICAgICAgPGRpdiBjbGFzcz0id3JhcCI+CiAgICAgICAgPGhlYWRlciBjbGFzcz0iZGVzay1oZWFkIiBkYXRhLWVudGVyPgogICAgICAgICAgPGRpdiBjbGFzcz0iZGVzay10eXBlIj4KICAgICAgICAgICAgPGgxIGlkPSJkZXNrVGl0bGUiPjxzcGFuPlBERjwvc3Bhbj4gPHNwYW4gZGF0YS1pMThuPSJ3b3JrLnRvb2xib3giPjwvc3Bhbj48L2gxPgogICAgICAgICAgICA8cCBkYXRhLWkxOG49IndvcmsuZGVza0xlYWQiPjwvcD4KICAgICAgICAgICAgPGRpdiBjbGFzcz0iZGVzay1maW5kIiByb2xlPSJzZWFyY2giPgogICAgICAgICAgICAgIDxsYWJlbCBmb3I9InRvb2xTZWFyY2giIGRhdGEtaTE4bj0id29yay5maW5kIj48L2xhYmVsPgogICAgICAgICAgICAgIDxkaXYgaWQ9InNlYXJjaENvbnRyb2wiPjwvZGl2PgogICAgICAgICAgICAgIDxrYmQgYXJpYS1oaWRkZW49InRydWUiPkN0cmwgSzwva2JkPgogICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0iZ290b1Jlc3VsdCIgZGF0YS1pMThuPSJ3b3JrLmdvdG9SZXN1bHQiIGFyaWEtY29udHJvbHM9InRvb2xHcmlkIj48L2I0YS1zbG90PgogICAgICAgICAgICA8L2Rpdj4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPGRpdiBjbGFzcz0icXVpY2stbGF1bmNoIj4KICAgICAgICAgICAgPGRpdiBpZD0ic3R1ZGlvTGF1bmNoIj48L2Rpdj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ0cmFuc2xhdGVPcGVuIiB0eXBlPSJidXR0b24iIGRhdGEtaTE4bj0id29yay50cmFuc2xhdGVPcGVuIiBhcmlhLWhhc3BvcHVwPSJkaWFsb2ciPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0ia25vd2xlZGdlT3BlbiIgdHlwZT0iYnV0dG9uIiBkYXRhLWkxOG49Imtub3dsZWRnZS5vcGVuIiBkYXRhLWkxOG4tYXJpYS1sYWJlbD0ia25vd2xlZGdlLm9wZW5MYWJlbCIgaGlkZGVuPjwvYjRhLXNsb3Q+CiAgICAgICAgICA8L2Rpdj4KICAgICAgICA8L2hlYWRlcj4KICAgICAgICA8c2VjdGlvbiBjbGFzcz0iY2F0YWxvZ3VlIiBhcmlhLWxhYmVsbGVkYnk9InRvb2xzVGl0bGUiPgogICAgICAgICAgPGRpdiBjbGFzcz0idG9vbHMtaGVhZGluZyI+CiAgICAgICAgICAgIDxkaXYgY2xhc3M9InRvb2xzLWNvdW50IiBhcmlhLWxpdmU9InBvbGl0ZSIgYXJpYS1hdG9taWM9InRydWUiPjxoMiBpZD0idG9vbHNUaXRsZSIgZGF0YS1pMThuPSJ3b3JrLmFsbCI+PC9oMj4gPHNwYW4gaWQ9InRvb2xDb3VudCI+PC9zcGFuPjwvZGl2PgogICAgICAgICAgICA8ZGl2IGlkPSJkZXNrTmF2Ij4KICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9Im5hdi1ob21lIGFjdGl2ZSIgaWQ9ImhvbWVCdG4iIGRhdGEtaTE4bj0id29yay50YWJBbGwiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgPG5hdiBpZD0iY2F0ZWdvcnlOYXYiIGRhdGEtaTE4bi1hcmlhLWxhYmVsPSJ3b3JrLmNhdGVnb3JpZXMiPgogICAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGRhdGEtY2F0ZWdvcnk9InBhZ2VzIiBkYXRhLWkxOG49IndvcmsudGFiUGFnZXMiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgZGF0YS1jYXRlZ29yeT0iaW1hZ2VzIiBkYXRhLWkxOG49IndvcmsudGFiSW1hZ2VzIj48L2I0YS1zbG90PgogICAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGRhdGEtY2F0ZWdvcnk9ImVkaXQiIGRhdGEtaTE4bj0id29yay50YWJFZGl0Ij48L2I0YS1zbG90PgogICAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGRhdGEtY2F0ZWdvcnk9InNlY3VyaXR5IiBkYXRhLWkxOG49IndvcmsudGFiU2VjdXJpdHkiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgZGF0YS1jYXRlZ29yeT0iY29udmVydCIgZGF0YS1pMThuPSJ3b3JrLnRhYkNvbnZlcnQiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgPC9uYXY+CiAgICAgICAgICAgIDwvZGl2PgogICAgICAgICAgICA8ZGl2IGNsYXNzPSJ0b29scy1kaXNwbGF5Ij4KICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9InRleHQtYnV0dG9uIiBpZD0icmVzZXRGaWx0ZXIiIGRhdGEtaTE4bj0id29yay5yZXNldEZpbHRlciIgaGlkZGVuPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgPGRpdiBjbGFzcz0idmlldy1zd2l0Y2giIHJvbGU9Imdyb3VwIiBkYXRhLWkxOG4tYXJpYS1sYWJlbD0id29yay5hcHBlYXJhbmNlIj4KICAgICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0idmlld0dyaWQiIGRhdGEtaTE4bj0id29yay5ncmlkVmlldyIgYXJpYS1wcmVzc2VkPSJ0cnVlIj48L2I0YS1zbG90PgogICAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ2aWV3TGlzdCIgZGF0YS1pMThuPSJ3b3JrLmxpc3RWaWV3IiBhcmlhLXByZXNzZWQ9ImZhbHNlIj48L2I0YS1zbG90PgogICAgICAgICAgICAgIDwvZGl2PgogICAgICAgICAgICA8L2Rpdj4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPGRpdiBpZD0idG9vbEdyaWQiIGNsYXNzPSJ0b29sLWdyaWQiPjwvZGl2PgogICAgICAgICAgPHAgaWQ9ImVtcHR5U2VhcmNoIiBjbGFzcz0iZW1wdHkgaGlkZGVuIiBkYXRhLWkxOG49Indvcmsubm9Ub29scyIgcm9sZT0ic3RhdHVzIj48L3A+CiAgICAgICAgPC9zZWN0aW9uPgogICAgICA8L2Rpdj4KICAgIDwvc2VjdGlvbj4KICAgIDxzZWN0aW9uIGlkPSJ3b3Jrc3BhY2UiIGNsYXNzPSJ3cmFwIGhpZGRlbiIgYXJpYS1sYWJlbGxlZGJ5PSJ3b3JrVGl0bGUiPgogICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9ImJhY2stbGluayIgaWQ9ImJhY2tCdG4iIGRhdGEtaTE4bj0id29yay5iYWNrIj48L2I0YS1zbG90PgogICAgICA8ZGl2IGNsYXNzPSJ3b3JrLWhlYWRpbmciPjxkaXY+PGgxIGlkPSJ3b3JrVGl0bGUiPjwvaDE+PHAgaWQ9IndvcmtEZXNjcmlwdGlvbiI+PC9wPjwvZGl2PjwvZGl2PgogICAgICA8ZGl2IGlkPSJibG9ja01vZGVzIiBjbGFzcz0iYmxvY2stc3dpdGNoIiBoaWRkZW4+PC9kaXY+CiAgICAgIDxuYXYgY2xhc3M9IndvcmstanVtcCIgZGF0YS1pMThuLWFyaWEtbGFiZWw9InJvb20ubmF2aWdhdGUiPgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBhcmlhLWNvbnRyb2xzPSJ1cGxvYWRQYW5lbCIgZGF0YS1pMThuPSJyb29tLmZpbGVzIj48L2I0YS1zbG90PgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBhcmlhLWNvbnRyb2xzPSJwcmV2aWV3UGFuZWwiIGRhdGEtaTE4bj0icm9vbS5wcmV2aWV3Ij48L2I0YS1zbG90PgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBhcmlhLWNvbnRyb2xzPSJ3b3JrT3B0aW9ucyIgZGF0YS1pMThuPSJyb29tLnNldHRpbmdzIj48L2I0YS1zbG90PgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBhcmlhLWNvbnRyb2xzPSJyZXN1bHRQYW5lbCIgZGF0YS1pMThuPSJyb29tLnJlc3VsdHMiPjwvYjRhLXNsb3Q+CiAgICAgIDwvbmF2PgogICAgICA8ZGl2IGNsYXNzPSJ3b3Jrc3BhY2UtZ3JpZCI+PGRpdiBjbGFzcz0iZmlsZS1hcmVhIj4KICAgICAgICA8ZGl2IGNsYXNzPSJwYW5lbCB1cGxvYWQtcGFuZWwiIGlkPSJ1cGxvYWRQYW5lbCI+PGRpdiBjbGFzcz0ic2VjdGlvbi10aXRsZSI+PGgyIGRhdGEtaTE4bj0id29yay5hZGRGaWxlcyI+PC9oMj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9ImNsZWFyQnRuIiBjbGFzcz0idGV4dC1idXR0b24iIGRhdGEtaTE4bj0id29yay5jbGVhciI+PC9iNGEtc2xvdD48L2Rpdj4KICAgICAgICAgIDxkaXYgaWQ9ImRyb3B6b25lIiBjbGFzcz0iZHJvcHpvbmUiIHJvbGU9Imdyb3VwIiBhcmlhLWxhYmVsbGVkYnk9InVwbG9hZFRpdGxlIiBhcmlhLWRlc2NyaWJlZGJ5PSJmaWxlSGludCI+CiAgICAgICAgICAgIDxzcGFuIGNsYXNzPSJ1cGxvYWQtaWNvbiIgYXJpYS1oaWRkZW49InRydWUiPjwvc3Bhbj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGNsYXNzPSJwcmltYXJ5IiBpZD0idXBsb2FkVGl0bGUiIGRhdGEtaTE4bj0id29yay5zZWxlY3RQZGYiIGFyaWEtZGVzY3JpYmVkYnk9ImZpbGVIaW50Ij48L2I0YS1zbG90PgogICAgICAgICAgICA8c3BhbiBjbGFzcz0iZHJvcC1oaW50IiBkYXRhLWkxOG49InJvb20uZHJvcCI+PC9zcGFuPgogICAgICAgICAgICA8c3BhbiBpZD0iZmlsZUhpbnQiIGNsYXNzPSJmaWxlLWhpbnQiIGRhdGEtaTE4bj0id29yay5wZGZIaW50Ij48L3NwYW4+CiAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkZpbGVJbnB1dCIgaWQ9ImZpbGVJbnB1dCIgYWNjZXB0PSIucGRmLGFwcGxpY2F0aW9uL3BkZiIgYXJpYS1sYWJlbGxlZGJ5PSJ1cGxvYWRUaXRsZSIgbXVsdGlwbGUgaGlkZGVuPjwvYjRhLXNsb3Q+CiAgICAgICAgICA8L2Rpdj4KICAgICAgICAgIDxzZWN0aW9uIGlkPSJzY2FuRWRpdG9yIiBoaWRkZW4gYXJpYS1sYWJlbGxlZGJ5PSJ3b3JrVGl0bGUiPjwvc2VjdGlvbj4KICAgICAgICAgIDxkaXYgaWQ9ImZpbGVMaXN0IiBjbGFzcz0iZmlsZS1saXN0Ij48L2Rpdj48ZGl2IGNsYXNzPSJmaWxlLXN1bW1hcnkiIGlkPSJmaWxlU3VtbWFyeSIgZGF0YS1pMThuPSJ3b3JrLm5vRmlsZXMiPjwvZGl2PgogICAgICAgICAgPHNlY3Rpb24gaWQ9ImltYWdlQ3V0cyIgaGlkZGVuIGFyaWEtbGFiZWxsZWRieT0iaW1hZ2VDdXRzVG9nZ2xlIj48L3NlY3Rpb24+CiAgICAgICAgPC9kaXY+CiAgICAgICAgPGRpdiBpZD0icHJldmlld1BhbmVsIiBjbGFzcz0icGFuZWwgaGlkZGVuIiBhcmlhLWxhYmVsbGVkYnk9InByZXZpZXdUaXRsZSI+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJzZWN0aW9uLXRpdGxlIj48aDIgaWQ9InByZXZpZXdUaXRsZSIgdGFiaW5kZXg9Ii0xIiBkYXRhLWkxOG49IndvcmsucHJldmlld1RpdGxlIj48L2gyPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0ib2NyU3RhcnRCdG4iIGNsYXNzPSJzZWNvbmRhcnkgaGlkZGVuIiBkYXRhLWkxOG49Indvcmsuc3RhcnRPY3JQcmV2aWV3Ij48L2I0YS1zbG90PjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0idHJhbnNsYXRlT2NyIiB0eXBlPSJidXR0b24iIGRhdGEtaTE4bj0id29yay50cmFuc2xhdGVTZW5kIiBjbGFzcz0ic2Vjb25kYXJ5IGhpZGRlbiIgYXJpYS1oYXNwb3B1cD0iZGlhbG9nIj48L2I0YS1zbG90PjwvZGl2PjxkaXYgaWQ9InJlc291cmNlUHJvZ3Jlc3MiIGNsYXNzPSJyZXNvdXJjZS1wcm9ncmVzcyBoaWRkZW4iPgogICAgICAgICAgICA8ZGl2IGNsYXNzPSJyZXNvdXJjZS1wcm9ncmVzcy1oZWFkaW5nIj48c3BhbiBpZD0icmVzb3VyY2VQcm9ncmVzc0xhYmVsIiByb2xlPSJzdGF0dXMiPjwvc3Bhbj48c3BhbiBpZD0icmVzb3VyY2VQcm9ncmVzc1ZhbHVlIj48L3NwYW4+PC9kaXY+CiAgICAgICAgICAgIDxkaXYgaWQ9InJlc291cmNlUHJvZ3Jlc3NUcmFjayI+PC9kaXY+CiAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icmVzb3VyY2VDYW5jZWxCdG4iIGNsYXNzPSJ0ZXh0LWJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLmNhbmNlbCI+PC9iNGEtc2xvdD4KICAgICAgICAgIDwvZGl2PjxkaXYgaWQ9InByZXZpZXdPdXRwdXRDb250cm9sIj48L2Rpdj4KICAgICAgICAgIDxkaXYgaWQ9ImJsb2NrVG9vbGJhciIgaGlkZGVuPjwvZGl2PgogICAgICAgICAgPGRpdiBjbGFzcz0icHJldmlldy10b29sYmFyIj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InByZXZpZXdQcmV2QnRuIiBjbGFzcz0ic2Vjb25kYXJ5IiBkYXRhLWkxOG49IndvcmsucHJldmlvdXMiPjwvYjRhLXNsb3Q+PHNwYW4gaWQ9InByZXZpZXdQYWdlTGFiZWwiIGFyaWEtbGl2ZT0icG9saXRlIj48L3NwYW4+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJwcmV2aWV3TmV4dEJ0biIgY2xhc3M9InNlY29uZGFyeSIgZGF0YS1pMThuPSJ3b3JrLm5leHQiPjwvYjRhLXNsb3Q+PC9kaXY+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJyZXN1bHQtcHJldmlldy1zdGFnZSIgaWQ9InJlc3VsdFByZXZpZXciPjxkaXYgaWQ9ImJsb2NrU3RhZ2UiIGhpZGRlbj48ZGl2IGlkPSJibG9ja0xheWVyIj48L2Rpdj48L2Rpdj48aW1nIGlkPSJyZXN1bHRQcmV2aWV3SW1nIiBjbGFzcz0iaGlkZGVuIiBhbHQ9IiI+PHByZSBpZD0icmVzdWx0UHJldmlld1RleHQiIGNsYXNzPSJoaWRkZW4iPjwvcHJlPjxkaXYgaWQ9InJlc3VsdFByZXZpZXdPZmZpY2UiIGNsYXNzPSJoaWRkZW4iIGRhdGEtdXNlci1jb250ZW50PjwvZGl2PjxwIGlkPSJwcmV2aWV3RW1wdHkiIGRhdGEtaTE4bj0id29yay5wcmV2aWV3RW1wdHkiPjwvcD48L2Rpdj48cCBpZD0icHJldmlld1N0YXR1cyIgY2xhc3M9ImhlbHAgcHJldmlldy1zdGF0dXMiIHJvbGU9InN0YXR1cyIgYXJpYS1saXZlPSJwb2xpdGUiPjwvcD48cCBpZD0icmVzdWx0V2FybmluZ3MiIGNsYXNzPSJoZWxwIG91dHB1dC13YXJuaW5ncyIgcm9sZT0ic3RhdHVzIj48L3A+CiAgICAgICAgICA8ZGl2IGlkPSJrbm93bGVkZ2VPY3IiIGhpZGRlbj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJrbm93bGVkZ2VTYXZlIiBjbGFzcz0ic2Vjb25kYXJ5IiBkYXRhLWkxOG49Imtub3dsZWRnZS5zYXZlIiBhcmlhLWhhc3BvcHVwPSJkaWFsb2ciPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgIDxzcGFuIGNsYXNzPSJoZWxwIiBpZD0ia25vd2xlZGdlU3RhdHVzIiByb2xlPSJzdGF0dXMiPjwvc3Bhbj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJrbm93bGVkZ2VWaWV3IiBjbGFzcz0idGV4dC1idXR0b24iIGRhdGEtaTE4bj0ia25vd2xlZGdlLnZpZXciIGRhdGEtaTE4bi1hcmlhLWxhYmVsPSJrbm93bGVkZ2Uudmlld0xhYmVsIiBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPHNlY3Rpb24gaWQ9Im9jclJldmlldyIgY2xhc3M9ImhpZGRlbiIgYXJpYS1idXN5PSJmYWxzZSIgYXJpYS1sYWJlbGxlZGJ5PSJvY3JSZXZpZXdUaXRsZSI+PC9zZWN0aW9uPgogICAgICAgIDwvZGl2PgogICAgICAgIDxkaXYgaWQ9InNvdXJjZVBhbmVsIiBjbGFzcz0icGFuZWwgaGlkZGVuIj48ZGl2IGNsYXNzPSJzZWN0aW9uLXRpdGxlIj48aDIgZGF0YS1pMThuPSJ3b3JrLnNvdXJjZVRpdGxlIj48L2gyPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icmV2ZXJzZUJ0biIgY2xhc3M9InRleHQtYnV0dG9uIGhpZGRlbiIgZGF0YS1pMThuPSJ3b3JrLnJldmVyc2UiPjwvYjRhLXNsb3Q+PC9kaXY+PHAgY2xhc3M9ImhlbHAiIGlkPSJwcmV2aWV3SGVscCIgZGF0YS1pMThuPSJ3b3JrLnNvdXJjZUhlbHAiPjwvcD48ZGl2IGlkPSJwYWdlR3JpZCIgY2xhc3M9InBhZ2UtZ3JpZCI+PC9kaXY+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJtb3JlUGFnZXNCdG4iIGNsYXNzPSJzZWNvbmRhcnkgaGlkZGVuIiBkYXRhLWkxOG49IndvcmsubW9yZSI+PC9iNGEtc2xvdD48L2Rpdj4KICAgICAgPC9kaXY+PGFzaWRlIGNsYXNzPSJzZXR0aW5ncy1hcmVhIj48ZGl2IGNsYXNzPSJwYW5lbCBzZXR0aW5ncy1wYW5lbCI+PGRpdiBjbGFzcz0ic2VjdGlvbi10aXRsZSI+PGgyIGRhdGEtaTE4bj0id29yay5vcHRpb25zIj48L2gyPjwvZGl2PjxkaXYgaWQ9ImJsb2NrSW5zcGVjdG9yIiBoaWRkZW4+PC9kaXY+PGZvcm0gaWQ9InNldHRpbmdzRm9ybSI+PGRpdiBpZD0idG9vbE9wdGlvbnMiPjwvZGl2PjwvZm9ybT48ZGl2IGNsYXNzPSJhY3Rpb24tem9uZSI+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJzaG93UHJldmlld0J0biIgY2xhc3M9InNlY29uZGFyeSIgZGF0YS1pMThuPSJ3b3JrLnNob3dQcmV2aWV3Ij48L2I0YS1zbG90PjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icnVuQnRuIiBjbGFzcz0icHJpbWFyeSIgZGlzYWJsZWQgZGF0YS1pMThuPSJ3b3JrLmdlbmVyYXRlIj48L2I0YS1zbG90PjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0iY2FuY2VsQnRuIiBjbGFzcz0ic2Vjb25kYXJ5IGhpZGRlbiIgZGF0YS1pMThuPSJ3b3JrLmNhbmNlbCI+PC9iNGEtc2xvdD48ZGl2IGNsYXNzPSJwcm9ncmVzcyBoaWRkZW4iIGlkPSJwcm9ncmVzc0FyZWEiPjwvZGl2PjxwIGlkPSJzdGF0dXMiIHJvbGU9InN0YXR1cyIgYXJpYS1saXZlPSJwb2xpdGUiIGRhdGEtaTE4bj0id29yay5zdGFydEhpbnQiPjwvcD48L2Rpdj48cCBjbGFzcz0icHJpdmFjeS1saW5lIiBkYXRhLWkxOG49IndvcmsucHJpdmFjeUJvZHkiPjwvcD48L2Rpdj48L2FzaWRlPjwvZGl2PgogICAgICA8c2VjdGlvbiBpZD0icmVzdWx0UGFuZWwiIGNsYXNzPSJwYW5lbCByZXN1bHQtcGFuZWwgaGlkZGVuIiBhcmlhLWxhYmVsbGVkYnk9InJlc3VsdFRpdGxlIj48ZGl2IGNsYXNzPSJzZWN0aW9uLXRpdGxlIj48aDIgaWQ9InJlc3VsdFRpdGxlIiBkYXRhLWkxOG49IndvcmsucmVzdWx0VGl0bGUiPjwvaDI+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ6aXBCdG4iIGNsYXNzPSJzZWNvbmRhcnkgaGlkZGVuIiBkYXRhLWkxOG49IndvcmsuemlwIj48L2I0YS1zbG90PjwvZGl2PjxkaXYgaWQ9InJlc3VsdExpc3QiPjwvZGl2PjxwIGNsYXNzPSJoZWxwIiBkYXRhLWkxOG49IndvcmsucmVzdWx0SGludCI+PC9wPjwvc2VjdGlvbj4KICAgIDwvc2VjdGlvbj4KICA8L21haW4+CiAgPGZvb3RlciBjbGFzcz0iY2xvc2luZyI+CiAgICA8ZGl2IGNsYXNzPSJ3cmFwIHNpdGUtZm9vdCI+CiAgICAgIDxkaXYgY2xhc3M9ImZvb3Rlci1tZXRhIj4KICAgICAgICA8c3Ryb25nPlBkZjRBZ2VudCDCtyB2MS4zMS4wPC9zdHJvbmc+CiAgICAgICAgPHNwYW4gZGF0YS1pMThuPSJ3b3JrLmZvb3RlclByaXZhY3kiPjwvc3Bhbj4KICAgICAgPC9kaXY+CiAgICAgIDxkaXYgY2xhc3M9ImZvb3Rlci1saW5rcyI+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJoZWxwQnRuIiBjbGFzcz0iZm9vdGVyLWxpbmsiIGRhdGEtaTE4bj0id29yay5oZWxwIj48L2I0YS1zbG90PgogICAgICAgIDxhIGNsYXNzPSJhZ2VudC1kb2NzIiBocmVmPSJhcGkvUkVBRE1FLm1kIiBkYXRhLWkxOG49IndvcmsuYWdlbnRBUEkiPjwvYT4KICAgICAgICA8YSBocmVmPSJUSElSRF9QQVJUWV9OT1RJQ0VTLm1kIiB0YXJnZXQ9Il9ibGFuayIgcmVsPSJub29wZW5lciIgZGF0YS1pMThuPSJhZHZhbmNlZC5saWNlbnNlcyI+PC9hPgogICAgICA8L2Rpdj4KICAgICAgPGRpdiBjbGFzcz0iY2FjaGUtc3RyaXAiPgogICAgICAgIDxkaXYgY2xhc3M9ImxvY2FsLXN0YXR1cyI+PHNwYW4gaWQ9ImVudmlyb25tZW50IiBkYXRhLWkxOG49IndvcmsubG9jYWwiIHJvbGU9InN0YXR1cyI+PC9zcGFuPjxpIGFyaWEtaGlkZGVuPSJ0cnVlIj48L2k+PC9kaXY+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJjYWNoZUJ0biIgY2xhc3M9InNlY29uZGFyeSIgZGF0YS1pMThuPSJ3b3JrLmNhY2hlUHJlcGFyZSIgaGlkZGVuPjwvYjRhLXNsb3Q+CiAgICAgICAgPGRpdiBpZD0ib2ZmbGluZUNhY2hlUHJvZ3Jlc3MiIGNsYXNzPSJjYWNoZS1wcm9ncmVzcyBoaWRkZW4iPjwvZGl2PgogICAgICA8L2Rpdj4KICAgIDwvZGl2PgogIDwvZm9vdGVyPgogIDxiNGEtc2xvdCBjb21wb25lbnQ9Ik5hdGl2ZURpYWxvZyIgaWQ9ImhlbHBEaWFsb2ciPjxkaXYgY2xhc3M9InNlY3Rpb24tdGl0bGUiPjxoMiBkYXRhLWkxOG49IndvcmsuaGVscFRpdGxlIj48L2gyPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0iY2xvc2VIZWxwQnRuIiBjbGFzcz0iaWNvbi1idXR0b24iIGRhdGEtaTE4bj0id29yay5jbG9zZSI+PC9iNGEtc2xvdD48L2Rpdj48cCBkYXRhLWkxOG49IndvcmsuaGVscEZsb3ciPjwvcD48cCBkYXRhLWkxOG49IndvcmsuaGVscFBhZ2VzIj48L3A+PHAgZGF0YS1pMThuPSJ3b3JrLmhlbHBTZWN1cml0eSI+PC9wPjxwIGRhdGEtaTE4bj0id29yay5oZWxwUHJpdmFjeSI+PC9wPjxwIGRhdGEtaTE4bj0id29yay5oZWxwTGltaXQiPjwvcD48L2I0YS1zbG90PgogIDxiNGEtc2xvdCBjb21wb25lbnQ9Ik5hdGl2ZURpYWxvZyIgaWQ9InByaXZhY3lEaWFsb2ciIGFyaWEtbGFiZWxsZWRieT0icHJpdmFjeVRpdGxlIj4KICAgIDxkaXYgY2xhc3M9InByaXZhY3ktaGVhZCI+PGgyIGlkPSJwcml2YWN5VGl0bGUiIGRhdGEtaTE4bj0icHJpdmFjeS50aXRsZSI+PC9oMj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9InRleHQtYnV0dG9uIiBpZD0icHJpdmFjeUNsb3NlIiBkYXRhLWkxOG49IndvcmsuY2xvc2UiPjwvYjRhLXNsb3Q+PC9kaXY+CiAgICA8cCBpZD0icHJpdmFjeUFsZXJ0IiByb2xlPSJhbGVydCIgaGlkZGVuPjwvcD4KICAgIDxkbCBjbGFzcz0icHJpdmFjeS1ncmlkIj4KICAgICAgPGRpdj48ZHQgZGF0YS1pMThuPSJwcml2YWN5LmNvbnRleHQiPjwvZHQ+PGRkIGlkPSJwcml2YWN5Q29udGV4dCI+PC9kZD48L2Rpdj4KICAgICAgPGRpdj48ZHQgZGF0YS1pMThuPSJwcml2YWN5Lm5ldHdvcmsiPjwvZHQ+PGRkIGlkPSJwcml2YWN5TmV0d29yayI+PC9kZD48L2Rpdj4KICAgICAgPGRpdj48ZHQgZGF0YS1pMThuPSJwcml2YWN5LnNjcmlwdHMiPjwvZHQ+PGRkIGlkPSJwcml2YWN5U2NyaXB0cyI+PC9kZD48L2Rpdj4KICAgICAgPGRpdj48ZHQgZGF0YS1pMThuPSJwcml2YWN5LmNvbm5lY3Rpb25zIj48L2R0PjxkZCBpZD0icHJpdmFjeUNvbm5lY3Rpb25zIj48L2RkPjwvZGl2PgogICAgPC9kbD4KICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkRpc2Nsb3N1cmUiIGlkPSJwcml2YWN5SGlzdG9yeSIgaGlkZGVuPjxiNGEtc3VtbWFyeSBkYXRhLWkxOG49InByaXZhY3kuaGlzdG9yeSI+PC9iNGEtc3VtbWFyeT48b2w+PC9vbD48L2I0YS1zbG90PgogICAgPHNlY3Rpb24gY2xhc3M9InByaXZhY3ktYmxvY2siPgogICAgICA8aDMgZGF0YS1pMThuPSJwcml2YWN5LmludGVncml0eSI+PC9oMz4KICAgICAgPHAgaWQ9InByaXZhY3lIaW50Ij48L3A+CiAgICAgIDxkaXYgY2xhc3M9InByaXZhY3ktcm93Ij48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9InNlY29uZGFyeSIgaWQ9InByaXZhY3lDaGVjayI+PC9iNGEtc2xvdD48c3BhbiBpZD0icHJpdmFjeVJlc3VsdCIgcm9sZT0ic3RhdHVzIj48L3NwYW4+PC9kaXY+CiAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkZpbGVJbnB1dCIgaWQ9InByaXZhY3lGb2xkZXIiIHdlYmtpdGRpcmVjdG9yeSBtdWx0aXBsZSBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgPGRpdiBpZD0icHJpdmFjeU1ldGVyIj48L2Rpdj48cCBpZD0icHJpdmFjeUlzc3VlcyIgaGlkZGVuPjwvcD4KICAgIDwvc2VjdGlvbj4KICAgIDxzZWN0aW9uIGNsYXNzPSJwcml2YWN5LWJsb2NrIj4KICAgICAgPGgzIGRhdGEtaTE4bj0icHJpdmFjeS5tb2RlIj48L2gzPjxwIGlkPSJwcml2YWN5TW9kZVRleHQiPjwvcD4KICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGNsYXNzPSJzZWNvbmRhcnkiIGlkPSJwcml2YWN5TW9kZSI+PC9iNGEtc2xvdD4KICAgIDwvc2VjdGlvbj4KICAgIDxwIGNsYXNzPSJwcml2YWN5LW5vdGUiIGRhdGEtaTE4bj0icHJpdmFjeS5ub3RlIj48L3A+CiAgPC9iNGEtc2xvdD4KPC9ib2R5Pgo8L2h0bWw+Cgo=';
const entrySHA256='e71606b0e336b5bd86d366d67306a113f7e2a18237aad3efd8d498d9c7631f5f';
const pagePins=Object.freeze({"index.html":"e71606b0e336b5bd86d366d67306a113f7e2a18237aad3efd8d498d9c7631f5f","api/host.html":"09de3fd6fda4efad3022d66759aa5b5990509528bf6eadeb2cf1976da0f26371","api/runner.html":"cacc366a77aa188f3ce6de6abc1b5867a2946757d583ea42b02d3ad4a5c2e1a5","knowledge/index.html":"47055377a7b31125017e650ae05161885bdd4b26e9dc39717a0cc8b4b6ea7079","knowledge/models/bridge.html":"d3f6002352e71f4cd7c84b66d9f55c3cb7c0d338535072767720feb551209ca7","vendor/licenses/office-full/LibreOffice-third-party-license.html":"0fc511d0cdf0b1098b2000f186840629f4a4740a0efe9a8cf60753d7de0f6af8","vendor/licenses/standard-fonts/MustRead.html":"b226bfc00e1b8b8a80c7b3cfbbc322d13b4b0401f94cdeafdd93b2210ad802eb","vendor/office-full/frame.html":"12a87a1a2888df0def1a2022a33b612f039f829209e903f0934f4dd9953b8a0c"});
const archivePath="js/offline-html.json";
const archiveSHA256='b0fc55cdf939e3ed518364a90bb89f76a8b594392f8f227e3fd2c63ebbad80ec';
