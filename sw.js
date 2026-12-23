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
const entryBase64='PCFkb2N0eXBlIGh0bWw+CjxodG1sIGxhbmc9InpoLUhhbnQiIGRhdGEtdGhlbWU9ImxpZ2h0IiBkYXRhLXR5cGU9InNvZnR3YXJlIiBkYXRhLXJhZGl1cz0ic29mdCI+CjxoZWFkPgogIDxtZXRhIG5hbWU9InBhZ2UtdHlwZSIgY29udGVudD0ic29mdHdhcmUiPgogIDxtZXRhIG5hbWU9InNpdGUta2luZCIgY29udGVudD0ic29mdHdhcmUiPgogIDxtZXRhIGNoYXJzZXQ9IlVURi04Ij4KICA8bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSx2aWV3cG9ydC1maXQ9Y292ZXIiPgogIDxtZXRhIGh0dHAtZXF1aXY9IkNvbnRlbnQtU2VjdXJpdHktUG9saWN5IiBjb250ZW50PSJkZWZhdWx0LXNyYyAnc2VsZic7IHNjcmlwdC1zcmMgJ3NlbGYnIGJsb2I6ICd3YXNtLXVuc2FmZS1ldmFsJzsgc3R5bGUtc3JjICdzZWxmJyAnc2hhMjU2LVVQMFFaZzdpcnZTTXZPQno5bUgyUElJRTI4KzU3VWlhdlJmZVZlYTBsM2c9JzsgaW1nLXNyYyAnc2VsZicgYmxvYjogZGF0YTo7IG1lZGlhLXNyYyBibG9iOjsgZm9udC1zcmMgJ3NlbGYnIGJsb2I6IGRhdGE6OyBjb25uZWN0LXNyYyAnc2VsZicgYmxvYjogZGF0YTo7IHdvcmtlci1zcmMgJ3NlbGYnIGJsb2I6OyBvYmplY3Qtc3JjICdub25lJzsgYmFzZS11cmkgJ3NlbGYnOyBmb3JtLWFjdGlvbiAnbm9uZSciPgogIDxzY3JpcHQgc3JjPSJqcy9lbnRyeS1wb2xpY3kuanMiPjwvc2NyaXB0PgogIDxzY3JpcHQgc3JjPSJqcy9wcml2YWN5LWhhc2hlcy5qcyI+PC9zY3JpcHQ+CiAgPHNjcmlwdCBzcmM9ImpzL3ByaXZhY3ktbW9uaXRvci5qcyI+PC9zY3JpcHQ+CiAgPHNjcmlwdCBzcmM9ImpzL3ByaXZhY3ktaW50ZWdyaXR5LmpzIj48L3NjcmlwdD4KICA8bWV0YSBuYW1lPSJkZXNjcmlwdGlvbiIgY29udGVudD0i5Zyo54CP6Ka95Zmo5YWn5ZCI5L2144CB5YiG5Ymy6IiH6L2J5o+bIFBERu+8jOaUr+aPtOacrOapnyBPQ1LjgIHooajllq7mk7flj5boiIfmibnmrKHomZXnkIbjgIIiPgogIDx0aXRsZT5QZGY0QWdlbnQgwrcgUERGIOW3peWFt+eusTwvdGl0bGU+CiAgPGxpbmsgcmVsPSJpY29uIiBocmVmPSJkYXRhOiwiPgogIDxsaW5rIHJlbD0iZGVzY3JpYmVkYnkiIHR5cGU9ImFwcGxpY2F0aW9uL2pzb24iIGhyZWY9ImFwaS9jYXRhbG9nLmpzb24iIHRpdGxlPSJQZGY0QWdlbnQgdG9vbCBjYXRhbG9nIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImxpYi91aV9jb21wb25lbnRzL3RoZW1lLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJsaWIvdWlfY29tcG9uZW50cy9jb21tb24vQmFzaWNCdXR0b24vQmFzaWNCdXR0b24udGhlbWUuY3NzIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImxpYi91aV9jb21wb25lbnRzL2NvbW1vbi9GZWF0dXJlQ2FyZC9GZWF0dXJlQ2FyZC50aGVtZS5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL2FwcC5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL2VkaXRvci5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3N0dWRpby5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL2ZpZWxkLWVkaXRvci5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3BlcnNvbmFsLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJjc3MvcHJpdmFjeS5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL2Rlc2suY3NzIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImNzcy9kaWFsb2dzLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJjc3Mvd29ya3Jvb20uY3NzIj4KICA8bGluayByZWw9InN0eWxlc2hlZXQiIGhyZWY9ImNzcy9pbWFnZS1jdXRzLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJjc3MvYmxvY2stZWRpdG9yLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJjc3Mvc2Nhbi5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3RyYW5zbGF0aW9uLmNzcyI+CiAgPGxpbmsgcmVsPSJzdHlsZXNoZWV0IiBocmVmPSJjc3MvdHJhbnNsYXRpb24tbGVucy5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3RyYW5zbGF0aW9uLXJldmlldy5jc3MiPgogIDxsaW5rIHJlbD0ic3R5bGVzaGVldCIgaHJlZj0iY3NzL3RyYW5zbGF0aW9uLWRlc2suY3NzIj4KICA8c2NyaXB0IHNyYz0ianMvYm9vdC1tZXRlci5qcyI+PC9zY3JpcHQ+CiAgPHNjcmlwdCBkZWZlciBzcmM9ImpzL2VudHJ5LmpzIj48L3NjcmlwdD4KPC9oZWFkPgo8Ym9keT4KICA8aGVhZGVyIGlkPSJtYXN0IiBjbGFzcz0ibmF2Ij4KICAgIDxhIGNsYXNzPSJkZXNrLXNraXAiIGhyZWY9IiNtYWluIiBkYXRhLWkxOG49Indvcmsuc2tpcCI+PC9hPgogICAgPGRpdiBjbGFzcz0id3JhcCBtYXN0LWJhciI+CiAgICAgIDxhIGNsYXNzPSJicmFuZCIgaHJlZj0iI21haW4iPjxzcGFuIGNsYXNzPSJicmFuZC1tYXJrIiBhcmlhLWhpZGRlbj0idHJ1ZSI+PGk+PC9pPjwvc3Bhbj48c3BhbiBkYXRhLWkxOG49IndvcmsuYnJhbmQiPjwvc3Bhbj48L2E+CiAgICAgIDxzZWN0aW9uIGlkPSJwcml2YWN5QmFyIiBhcmlhLWxhYmVsbGVkYnk9InByaXZhY3lPcGVuIj4KICAgICAgICA8ZGl2IGlkPSJwcml2YWN5U3VtbWFyeSI+PHNwYW4gY2xhc3M9InByaXZhY3ktc2hpZWxkIiBhcmlhLWhpZGRlbj0idHJ1ZSI+PC9zcGFuPjxzcGFuIGlkPSJwcml2YWN5U3RhdGUiIHJvbGU9InN0YXR1cyI+PC9zcGFuPjwvZGl2PgogICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icHJpdmFjeU9wZW4iIGNsYXNzPSJ0ZXh0LWJ1dHRvbiIgZGF0YS1pMThuPSJwcml2YWN5Lm9wZW4iIGFyaWEtaGFzcG9wdXA9ImRpYWxvZyI+PC9iNGEtc2xvdD4KICAgICAgPC9zZWN0aW9uPgogICAgICA8ZGl2IGNsYXNzPSJtYXN0LWFjdGlvbnMiPgogICAgICAgIDxkaXYgaWQ9Imxhbmd1YWdlQ29udHJvbCI+PC9kaXY+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ0aGVtZUJ0biIgY2xhc3M9InRleHQtYnV0dG9uIiBkYXRhLWkxOG49IndvcmsuZGFyayI+PC9iNGEtc2xvdD4KICAgICAgICA8ZGl2IGNsYXNzPSJkaXN0cmlidXRpb24iPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icGFja2FnZUJ0biIgY2xhc3M9InNlY29uZGFyeSIgZGF0YS1pMThuPSJ3b3JrLmRvd25sb2FkQXBwIj48L2I0YS1zbG90PjwvZGl2PgogICAgICA8L2Rpdj4KICAgIDwvZGl2PgogICAgPGRpdiBpZD0ic3RhcnR1cFN0YXR1cyIgY2xhc3M9InN0YXJ0dXAtc3RhdHVzIiByb2xlPSJzdGF0dXMiPgogICAgICA8c3BhbiBpZD0ic3RhcnR1cExhYmVsIj7mraPlnKjovInlhaXlt6XlhbfnrrHigKY8L3NwYW4+CiAgICAgIDxub3NjcmlwdD7oq4vllZ/nlKggSmF2YVNjcmlwdCDlvozph43mlrDplovllZ8gUGRmNEFnZW5044CCRW5hYmxlIEphdmFTY3JpcHQgYW5kIHJlb3BlbiB0aGUgdG9vbGJveC4gSmF2YVNjcmlwdCDjgpLmnInlirnjgavjgZfjgabplovjgY3nm7TjgZfjgabjgY/jgaDjgZXjgYTjgII8L25vc2NyaXB0PgogICAgICA8c3BhbiBpZD0ic3RhcnR1cE1ldGVyIj48L3NwYW4+CiAgICA8L2Rpdj4KICAgIDxzcGFuIGlkPSJwYWNrYWdlU3RhdHVzIiBjbGFzcz0id3JhcCIgcm9sZT0ic3RhdHVzIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9zcGFuPgogICAgPGRpdiBpZD0idG9vbExvYWRpbmciIHJvbGU9InN0YXR1cyIgaGlkZGVuPjwvZGl2PgogICAgPGRpdiBjbGFzcz0iYnJlYWRjcnVtYiIgaWQ9ImJyZWFkY3J1bWIiIGRhdGEtaTE4bj0id29yay5kZXNrIj48L2Rpdj4KICA8L2hlYWRlcj4KICA8bWFpbiBpZD0ibWFpbiIgdGFiaW5kZXg9Ii0xIj4KICAgIDxzZWN0aW9uIGlkPSJob21lVmlldyIgYXJpYS1sYWJlbGxlZGJ5PSJkZXNrVGl0bGUiPgogICAgICA8ZGl2IGNsYXNzPSJ3cmFwIj4KICAgICAgICA8aGVhZGVyIGNsYXNzPSJkZXNrLWhlYWQiIGRhdGEtZW50ZXI+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJkZXNrLXR5cGUiPgogICAgICAgICAgICA8aDEgaWQ9ImRlc2tUaXRsZSI+PHNwYW4+UERGPC9zcGFuPiA8c3BhbiBkYXRhLWkxOG49IndvcmsudG9vbGJveCI+PC9zcGFuPjwvaDE+CiAgICAgICAgICAgIDxwIGRhdGEtaTE4bj0id29yay5kZXNrTGVhZCI+PC9wPgogICAgICAgICAgICA8ZGl2IGNsYXNzPSJkZXNrLWZpbmQiIHJvbGU9InNlYXJjaCI+CiAgICAgICAgICAgICAgPGxhYmVsIGZvcj0idG9vbFNlYXJjaCIgZGF0YS1pMThuPSJ3b3JrLmZpbmQiPjwvbGFiZWw+CiAgICAgICAgICAgICAgPGRpdiBpZD0ic2VhcmNoQ29udHJvbCI+PC9kaXY+CiAgICAgICAgICAgICAgPGtiZCBhcmlhLWhpZGRlbj0idHJ1ZSI+Q3RybCBLPC9rYmQ+CiAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJnb3RvUmVzdWx0IiBkYXRhLWkxOG49IndvcmsuZ290b1Jlc3VsdCIgYXJpYS1jb250cm9scz0idG9vbEdyaWQiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPC9kaXY+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJxdWljay1sYXVuY2giPgogICAgICAgICAgICA8ZGl2IGlkPSJzdHVkaW9MYXVuY2giPjwvZGl2PgogICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InRyYW5zbGF0ZU9wZW4iIHR5cGU9ImJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLnRyYW5zbGF0ZU9wZW4iIGFyaWEtaGFzcG9wdXA9ImRpYWxvZyI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJrbm93bGVkZ2VPcGVuIiB0eXBlPSJidXR0b24iIGRhdGEtaTE4bj0ia25vd2xlZGdlLm9wZW4iIGRhdGEtaTE4bi1hcmlhLWxhYmVsPSJrbm93bGVkZ2Uub3BlbkxhYmVsIiBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgICAgIDwvZGl2PgogICAgICAgIDwvaGVhZGVyPgogICAgICAgIDxzZWN0aW9uIGNsYXNzPSJjYXRhbG9ndWUiIGFyaWEtbGFiZWxsZWRieT0idG9vbHNUaXRsZSI+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJ0b29scy1oZWFkaW5nIj4KICAgICAgICAgICAgPGRpdiBjbGFzcz0idG9vbHMtY291bnQiIGFyaWEtbGl2ZT0icG9saXRlIiBhcmlhLWF0b21pYz0idHJ1ZSI+PGgyIGlkPSJ0b29sc1RpdGxlIiBkYXRhLWkxOG49IndvcmsuYWxsIj48L2gyPiA8c3BhbiBpZD0idG9vbENvdW50Ij48L3NwYW4+PC9kaXY+CiAgICAgICAgICAgIDxkaXYgaWQ9ImRlc2tOYXYiPgogICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBjbGFzcz0ibmF2LWhvbWUgYWN0aXZlIiBpZD0iaG9tZUJ0biIgZGF0YS1pMThuPSJ3b3JrLnRhYkFsbCI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgICA8bmF2IGlkPSJjYXRlZ29yeU5hdiIgZGF0YS1pMThuLWFyaWEtbGFiZWw9IndvcmsuY2F0ZWdvcmllcyI+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgZGF0YS1jYXRlZ29yeT0icGFnZXMiIGRhdGEtaTE4bj0id29yay50YWJQYWdlcyI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBkYXRhLWNhdGVnb3J5PSJpbWFnZXMiIGRhdGEtaTE4bj0id29yay50YWJJbWFnZXMiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgZGF0YS1jYXRlZ29yeT0iZWRpdCIgZGF0YS1pMThuPSJ3b3JrLnRhYkVkaXQiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgZGF0YS1jYXRlZ29yeT0ic2VjdXJpdHkiIGRhdGEtaTE4bj0id29yay50YWJTZWN1cml0eSI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBkYXRhLWNhdGVnb3J5PSJjb252ZXJ0IiBkYXRhLWkxOG49IndvcmsudGFiQ29udmVydCI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgICA8L25hdj4KICAgICAgICAgICAgPC9kaXY+CiAgICAgICAgICAgIDxkaXYgY2xhc3M9InRvb2xzLWRpc3BsYXkiPgogICAgICAgICAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBjbGFzcz0idGV4dC1idXR0b24iIGlkPSJyZXNldEZpbHRlciIgZGF0YS1pMThuPSJ3b3JrLnJlc2V0RmlsdGVyIiBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgICAgICAgICA8ZGl2IGNsYXNzPSJ2aWV3LXN3aXRjaCIgcm9sZT0iZ3JvdXAiIGRhdGEtaTE4bi1hcmlhLWxhYmVsPSJ3b3JrLmFwcGVhcmFuY2UiPgogICAgICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ2aWV3R3JpZCIgZGF0YS1pMThuPSJ3b3JrLmdyaWRWaWV3IiBhcmlhLXByZXNzZWQ9InRydWUiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InZpZXdMaXN0IiBkYXRhLWkxOG49IndvcmsubGlzdFZpZXciIGFyaWEtcHJlc3NlZD0iZmFsc2UiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgICAgPC9kaXY+CiAgICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPC9kaXY+CiAgICAgICAgICA8ZGl2IGlkPSJ0b29sR3JpZCIgY2xhc3M9InRvb2wtZ3JpZCI+PC9kaXY+CiAgICAgICAgICA8cCBpZD0iZW1wdHlTZWFyY2giIGNsYXNzPSJlbXB0eSBoaWRkZW4iIGRhdGEtaTE4bj0id29yay5ub1Rvb2xzIiByb2xlPSJzdGF0dXMiPjwvcD4KICAgICAgICA8L3NlY3Rpb24+CiAgICAgIDwvZGl2PgogICAgPC9zZWN0aW9uPgogICAgPHNlY3Rpb24gaWQ9IndvcmtzcGFjZSIgY2xhc3M9IndyYXAgaGlkZGVuIiBhcmlhLWxhYmVsbGVkYnk9IndvcmtUaXRsZSI+CiAgICAgIDxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBjbGFzcz0iYmFjay1saW5rIiBpZD0iYmFja0J0biIgZGF0YS1pMThuPSJ3b3JrLmJhY2siPjwvYjRhLXNsb3Q+CiAgICAgIDxkaXYgY2xhc3M9IndvcmstaGVhZGluZyI+PGRpdj48aDEgaWQ9IndvcmtUaXRsZSI+PC9oMT48cCBpZD0id29ya0Rlc2NyaXB0aW9uIj48L3A+PC9kaXY+PC9kaXY+CiAgICAgIDxkaXYgaWQ9ImJsb2NrTW9kZXMiIGNsYXNzPSJibG9jay1zd2l0Y2giIGhpZGRlbj48L2Rpdj4KICAgICAgPG5hdiBjbGFzcz0id29yay1qdW1wIiBkYXRhLWkxOG4tYXJpYS1sYWJlbD0icm9vbS5uYXZpZ2F0ZSI+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGFyaWEtY29udHJvbHM9InVwbG9hZFBhbmVsIiBkYXRhLWkxOG49InJvb20uZmlsZXMiPjwvYjRhLXNsb3Q+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGFyaWEtY29udHJvbHM9InByZXZpZXdQYW5lbCIgZGF0YS1pMThuPSJyb29tLnByZXZpZXciPjwvYjRhLXNsb3Q+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGFyaWEtY29udHJvbHM9IndvcmtPcHRpb25zIiBkYXRhLWkxOG49InJvb20uc2V0dGluZ3MiPjwvYjRhLXNsb3Q+CiAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGFyaWEtY29udHJvbHM9InJlc3VsdFBhbmVsIiBkYXRhLWkxOG49InJvb20ucmVzdWx0cyI+PC9iNGEtc2xvdD4KICAgICAgPC9uYXY+CiAgICAgIDxkaXYgY2xhc3M9IndvcmtzcGFjZS1ncmlkIj48ZGl2IGNsYXNzPSJmaWxlLWFyZWEiPgogICAgICAgIDxkaXYgY2xhc3M9InBhbmVsIHVwbG9hZC1wYW5lbCIgaWQ9InVwbG9hZFBhbmVsIj48ZGl2IGNsYXNzPSJzZWN0aW9uLXRpdGxlIj48aDIgZGF0YS1pMThuPSJ3b3JrLmFkZEZpbGVzIj48L2gyPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0iY2xlYXJCdG4iIGNsYXNzPSJ0ZXh0LWJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLmNsZWFyIj48L2I0YS1zbG90PjwvZGl2PgogICAgICAgICAgPGRpdiBpZD0iZHJvcHpvbmUiIGNsYXNzPSJkcm9wem9uZSIgcm9sZT0iZ3JvdXAiIGFyaWEtbGFiZWxsZWRieT0idXBsb2FkVGl0bGUiIGFyaWEtZGVzY3JpYmVkYnk9ImZpbGVIaW50Ij4KICAgICAgICAgICAgPHNwYW4gY2xhc3M9InVwbG9hZC1pY29uIiBhcmlhLWhpZGRlbj0idHJ1ZSI+PC9zcGFuPgogICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9InByaW1hcnkiIGlkPSJ1cGxvYWRUaXRsZSIgZGF0YS1pMThuPSJ3b3JrLnNlbGVjdFBkZiIgYXJpYS1kZXNjcmliZWRieT0iZmlsZUhpbnQiPjwvYjRhLXNsb3Q+CiAgICAgICAgICAgIDxzcGFuIGNsYXNzPSJkcm9wLWhpbnQiIGRhdGEtaTE4bj0icm9vbS5kcm9wIj48L3NwYW4+CiAgICAgICAgICAgIDxzcGFuIGlkPSJmaWxlSGludCIgY2xhc3M9ImZpbGUtaGludCIgZGF0YS1pMThuPSJ3b3JrLnBkZkhpbnQiPjwvc3Bhbj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iRmlsZUlucHV0IiBpZD0iZmlsZUlucHV0IiBhY2NlcHQ9Ii5wZGYsYXBwbGljYXRpb24vcGRmIiBhcmlhLWxhYmVsbGVkYnk9InVwbG9hZFRpdGxlIiBtdWx0aXBsZSBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPHNlY3Rpb24gaWQ9InNjYW5FZGl0b3IiIGhpZGRlbiBhcmlhLWxhYmVsbGVkYnk9IndvcmtUaXRsZSI+PC9zZWN0aW9uPgogICAgICAgICAgPGRpdiBpZD0iZmlsZUxpc3QiIGNsYXNzPSJmaWxlLWxpc3QiPjwvZGl2PjxkaXYgY2xhc3M9ImZpbGUtc3VtbWFyeSIgaWQ9ImZpbGVTdW1tYXJ5IiBkYXRhLWkxOG49Indvcmsubm9GaWxlcyI+PC9kaXY+CiAgICAgICAgICA8c2VjdGlvbiBpZD0iaW1hZ2VDdXRzIiBoaWRkZW4gYXJpYS1sYWJlbGxlZGJ5PSJpbWFnZUN1dHNUb2dnbGUiPjwvc2VjdGlvbj4KICAgICAgICA8L2Rpdj4KICAgICAgICA8ZGl2IGlkPSJwcmV2aWV3UGFuZWwiIGNsYXNzPSJwYW5lbCBoaWRkZW4iIGFyaWEtbGFiZWxsZWRieT0icHJldmlld1RpdGxlIj4KICAgICAgICAgIDxkaXYgY2xhc3M9InNlY3Rpb24tdGl0bGUiPjxoMiBpZD0icHJldmlld1RpdGxlIiB0YWJpbmRleD0iLTEiIGRhdGEtaTE4bj0id29yay5wcmV2aWV3VGl0bGUiPjwvaDI+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJvY3JTdGFydEJ0biIgY2xhc3M9InNlY29uZGFyeSBoaWRkZW4iIGRhdGEtaTE4bj0id29yay5zdGFydE9jclByZXZpZXciPjwvYjRhLXNsb3Q+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJ0cmFuc2xhdGVPY3IiIHR5cGU9ImJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLnRyYW5zbGF0ZVNlbmQiIGNsYXNzPSJzZWNvbmRhcnkgaGlkZGVuIiBhcmlhLWhhc3BvcHVwPSJkaWFsb2ciPjwvYjRhLXNsb3Q+PC9kaXY+PGRpdiBpZD0icmVzb3VyY2VQcm9ncmVzcyIgY2xhc3M9InJlc291cmNlLXByb2dyZXNzIGhpZGRlbiI+CiAgICAgICAgICAgIDxkaXYgY2xhc3M9InJlc291cmNlLXByb2dyZXNzLWhlYWRpbmciPjxzcGFuIGlkPSJyZXNvdXJjZVByb2dyZXNzTGFiZWwiIHJvbGU9InN0YXR1cyI+PC9zcGFuPjxzcGFuIGlkPSJyZXNvdXJjZVByb2dyZXNzVmFsdWUiPjwvc3Bhbj48L2Rpdj4KICAgICAgICAgICAgPGRpdiBpZD0icmVzb3VyY2VQcm9ncmVzc1RyYWNrIj48L2Rpdj4KICAgICAgICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJyZXNvdXJjZUNhbmNlbEJ0biIgY2xhc3M9InRleHQtYnV0dG9uIiBkYXRhLWkxOG49IndvcmsuY2FuY2VsIj48L2I0YS1zbG90PgogICAgICAgICAgPC9kaXY+PGRpdiBpZD0icHJldmlld091dHB1dENvbnRyb2wiPjwvZGl2PgogICAgICAgICAgPGRpdiBpZD0iYmxvY2tUb29sYmFyIiBoaWRkZW4+PC9kaXY+CiAgICAgICAgICA8ZGl2IGNsYXNzPSJwcmV2aWV3LXRvb2xiYXIiPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBpZD0icHJldmlld1ByZXZCdG4iIGNsYXNzPSJzZWNvbmRhcnkiIGRhdGEtaTE4bj0id29yay5wcmV2aW91cyI+PC9iNGEtc2xvdD48c3BhbiBpZD0icHJldmlld1BhZ2VMYWJlbCIgYXJpYS1saXZlPSJwb2xpdGUiPjwvc3Bhbj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InByZXZpZXdOZXh0QnRuIiBjbGFzcz0ic2Vjb25kYXJ5IiBkYXRhLWkxOG49IndvcmsubmV4dCI+PC9iNGEtc2xvdD48L2Rpdj4KICAgICAgICAgIDxkaXYgY2xhc3M9InJlc3VsdC1wcmV2aWV3LXN0YWdlIiBpZD0icmVzdWx0UHJldmlldyI+PGRpdiBpZD0iYmxvY2tTdGFnZSIgaGlkZGVuPjxkaXYgaWQ9ImJsb2NrTGF5ZXIiPjwvZGl2PjwvZGl2PjxpbWcgaWQ9InJlc3VsdFByZXZpZXdJbWciIGNsYXNzPSJoaWRkZW4iIGFsdD0iIj48cHJlIGlkPSJyZXN1bHRQcmV2aWV3VGV4dCIgY2xhc3M9ImhpZGRlbiI+PC9wcmU+PGRpdiBpZD0icmVzdWx0UHJldmlld09mZmljZSIgY2xhc3M9ImhpZGRlbiIgZGF0YS11c2VyLWNvbnRlbnQ+PC9kaXY+PHAgaWQ9InByZXZpZXdFbXB0eSIgZGF0YS1pMThuPSJ3b3JrLnByZXZpZXdFbXB0eSI+PC9wPjwvZGl2PjxwIGlkPSJwcmV2aWV3U3RhdHVzIiBjbGFzcz0iaGVscCBwcmV2aWV3LXN0YXR1cyIgcm9sZT0ic3RhdHVzIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9wPjxwIGlkPSJyZXN1bHRXYXJuaW5ncyIgY2xhc3M9ImhlbHAgb3V0cHV0LXdhcm5pbmdzIiByb2xlPSJzdGF0dXMiPjwvcD4KICAgICAgICAgIDxkaXYgaWQ9Imtub3dsZWRnZU9jciIgaGlkZGVuPgogICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9Imtub3dsZWRnZVNhdmUiIGNsYXNzPSJzZWNvbmRhcnkiIGRhdGEtaTE4bj0ia25vd2xlZGdlLnNhdmUiIGFyaWEtaGFzcG9wdXA9ImRpYWxvZyI+PC9iNGEtc2xvdD4KICAgICAgICAgICAgPHNwYW4gY2xhc3M9ImhlbHAiIGlkPSJrbm93bGVkZ2VTdGF0dXMiIHJvbGU9InN0YXR1cyI+PC9zcGFuPgogICAgICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9Imtub3dsZWRnZVZpZXciIGNsYXNzPSJ0ZXh0LWJ1dHRvbiIgZGF0YS1pMThuPSJrbm93bGVkZ2UudmlldyIgZGF0YS1pMThuLWFyaWEtbGFiZWw9Imtub3dsZWRnZS52aWV3TGFiZWwiIGhpZGRlbj48L2I0YS1zbG90PgogICAgICAgICAgPC9kaXY+CiAgICAgICAgICA8c2VjdGlvbiBpZD0ib2NyUmV2aWV3IiBjbGFzcz0iaGlkZGVuIiBhcmlhLWJ1c3k9ImZhbHNlIiBhcmlhLWxhYmVsbGVkYnk9Im9jclJldmlld1RpdGxlIj48L3NlY3Rpb24+CiAgICAgICAgPC9kaXY+CiAgICAgICAgPGRpdiBpZD0ic291cmNlUGFuZWwiIGNsYXNzPSJwYW5lbCBoaWRkZW4iPjxkaXYgY2xhc3M9InNlY3Rpb24tdGl0bGUiPjxoMiBkYXRhLWkxOG49Indvcmsuc291cmNlVGl0bGUiPjwvaDI+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJyZXZlcnNlQnRuIiBjbGFzcz0idGV4dC1idXR0b24gaGlkZGVuIiBkYXRhLWkxOG49IndvcmsucmV2ZXJzZSI+PC9iNGEtc2xvdD48L2Rpdj48cCBjbGFzcz0iaGVscCIgaWQ9InByZXZpZXdIZWxwIiBkYXRhLWkxOG49Indvcmsuc291cmNlSGVscCI+PC9wPjxkaXYgaWQ9InBhZ2VHcmlkIiBjbGFzcz0icGFnZS1ncmlkIj48L2Rpdj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9Im1vcmVQYWdlc0J0biIgY2xhc3M9InNlY29uZGFyeSBoaWRkZW4iIGRhdGEtaTE4bj0id29yay5tb3JlIj48L2I0YS1zbG90PjwvZGl2PgogICAgICA8L2Rpdj48YXNpZGUgY2xhc3M9InNldHRpbmdzLWFyZWEiPjxkaXYgY2xhc3M9InBhbmVsIHNldHRpbmdzLXBhbmVsIj48ZGl2IGNsYXNzPSJzZWN0aW9uLXRpdGxlIj48aDIgZGF0YS1pMThuPSJ3b3JrLm9wdGlvbnMiPjwvaDI+PC9kaXY+PGRpdiBpZD0iYmxvY2tJbnNwZWN0b3IiIGhpZGRlbj48L2Rpdj48Zm9ybSBpZD0ic2V0dGluZ3NGb3JtIj48ZGl2IGlkPSJ0b29sT3B0aW9ucyI+PC9kaXY+PC9mb3JtPjxkaXYgY2xhc3M9ImFjdGlvbi16b25lIj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InNob3dQcmV2aWV3QnRuIiBjbGFzcz0ic2Vjb25kYXJ5IiBkYXRhLWkxOG49Indvcmsuc2hvd1ByZXZpZXciPjwvYjRhLXNsb3Q+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJydW5CdG4iIGNsYXNzPSJwcmltYXJ5IiBkaXNhYmxlZCBkYXRhLWkxOG49IndvcmsuZ2VuZXJhdGUiPjwvYjRhLXNsb3Q+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJjYW5jZWxCdG4iIGNsYXNzPSJzZWNvbmRhcnkgaGlkZGVuIiBkYXRhLWkxOG49IndvcmsuY2FuY2VsIj48L2I0YS1zbG90PjxkaXYgY2xhc3M9InByb2dyZXNzIGhpZGRlbiIgaWQ9InByb2dyZXNzQXJlYSI+PC9kaXY+PHAgaWQ9InN0YXR1cyIgcm9sZT0ic3RhdHVzIiBhcmlhLWxpdmU9InBvbGl0ZSIgZGF0YS1pMThuPSJ3b3JrLnN0YXJ0SGludCI+PC9wPjwvZGl2PjxwIGNsYXNzPSJwcml2YWN5LWxpbmUiIGRhdGEtaTE4bj0id29yay5wcml2YWN5Qm9keSI+PC9wPjwvZGl2PjwvYXNpZGU+PC9kaXY+CiAgICAgIDxzZWN0aW9uIGlkPSJyZXN1bHRQYW5lbCIgY2xhc3M9InBhbmVsIHJlc3VsdC1wYW5lbCBoaWRkZW4iIGFyaWEtbGFiZWxsZWRieT0icmVzdWx0VGl0bGUiPjxkaXYgY2xhc3M9InNlY3Rpb24tdGl0bGUiPjxoMiBpZD0icmVzdWx0VGl0bGUiIGRhdGEtaTE4bj0id29yay5yZXN1bHRUaXRsZSI+PC9oMj48YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9InppcEJ0biIgY2xhc3M9InNlY29uZGFyeSBoaWRkZW4iIGRhdGEtaTE4bj0id29yay56aXAiPjwvYjRhLXNsb3Q+PC9kaXY+PGRpdiBpZD0icmVzdWx0TGlzdCI+PC9kaXY+PHAgY2xhc3M9ImhlbHAiIGRhdGEtaTE4bj0id29yay5yZXN1bHRIaW50Ij48L3A+PC9zZWN0aW9uPgogICAgPC9zZWN0aW9uPgogIDwvbWFpbj4KICA8Zm9vdGVyIGNsYXNzPSJjbG9zaW5nIj4KICAgIDxkaXYgY2xhc3M9IndyYXAgc2l0ZS1mb290Ij4KICAgICAgPGRpdiBjbGFzcz0iZm9vdGVyLW1ldGEiPgogICAgICAgIDxzdHJvbmc+UGRmNEFnZW50IMK3IHYxLjMwLjA8L3N0cm9uZz4KICAgICAgICA8c3BhbiBkYXRhLWkxOG49IndvcmsuZm9vdGVyUHJpdmFjeSI+PC9zcGFuPgogICAgICA8L2Rpdj4KICAgICAgPGRpdiBjbGFzcz0iZm9vdGVyLWxpbmtzIj4KICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9ImhlbHBCdG4iIGNsYXNzPSJmb290ZXItbGluayIgZGF0YS1pMThuPSJ3b3JrLmhlbHAiPjwvYjRhLXNsb3Q+CiAgICAgICAgPGEgY2xhc3M9ImFnZW50LWRvY3MiIGhyZWY9ImFwaS9SRUFETUUubWQiIGRhdGEtaTE4bj0id29yay5hZ2VudEFQSSI+PC9hPgogICAgICAgIDxhIGhyZWY9IlRISVJEX1BBUlRZX05PVElDRVMubWQiIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIiBkYXRhLWkxOG49ImFkdmFuY2VkLmxpY2Vuc2VzIj48L2E+CiAgICAgIDwvZGl2PgogICAgICA8ZGl2IGNsYXNzPSJjYWNoZS1zdHJpcCI+CiAgICAgICAgPGRpdiBjbGFzcz0ibG9jYWwtc3RhdHVzIj48c3BhbiBpZD0iZW52aXJvbm1lbnQiIGRhdGEtaTE4bj0id29yay5sb2NhbCIgcm9sZT0ic3RhdHVzIj48L3NwYW4+PGkgYXJpYS1oaWRkZW49InRydWUiPjwvaT48L2Rpdj4KICAgICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgaWQ9ImNhY2hlQnRuIiBjbGFzcz0ic2Vjb25kYXJ5IiBkYXRhLWkxOG49IndvcmsuY2FjaGVQcmVwYXJlIiBoaWRkZW4+PC9iNGEtc2xvdD4KICAgICAgICA8ZGl2IGlkPSJvZmZsaW5lQ2FjaGVQcm9ncmVzcyIgY2xhc3M9ImNhY2hlLXByb2dyZXNzIGhpZGRlbiI+PC9kaXY+CiAgICAgIDwvZGl2PgogICAgPC9kaXY+CiAgPC9mb290ZXI+CiAgPGI0YS1zbG90IGNvbXBvbmVudD0iTmF0aXZlRGlhbG9nIiBpZD0iaGVscERpYWxvZyI+PGRpdiBjbGFzcz0ic2VjdGlvbi10aXRsZSI+PGgyIGRhdGEtaTE4bj0id29yay5oZWxwVGl0bGUiPjwvaDI+PGI0YS1zbG90IGNvbXBvbmVudD0iQmFzaWNCdXR0b24iIGlkPSJjbG9zZUhlbHBCdG4iIGNsYXNzPSJpY29uLWJ1dHRvbiIgZGF0YS1pMThuPSJ3b3JrLmNsb3NlIj48L2I0YS1zbG90PjwvZGl2PjxwIGRhdGEtaTE4bj0id29yay5oZWxwRmxvdyI+PC9wPjxwIGRhdGEtaTE4bj0id29yay5oZWxwUGFnZXMiPjwvcD48cCBkYXRhLWkxOG49IndvcmsuaGVscFNlY3VyaXR5Ij48L3A+PHAgZGF0YS1pMThuPSJ3b3JrLmhlbHBQcml2YWN5Ij48L3A+PHAgZGF0YS1pMThuPSJ3b3JrLmhlbHBMaW1pdCI+PC9wPjwvYjRhLXNsb3Q+CiAgPGI0YS1zbG90IGNvbXBvbmVudD0iTmF0aXZlRGlhbG9nIiBpZD0icHJpdmFjeURpYWxvZyIgYXJpYS1sYWJlbGxlZGJ5PSJwcml2YWN5VGl0bGUiPgogICAgPGRpdiBjbGFzcz0icHJpdmFjeS1oZWFkIj48aDIgaWQ9InByaXZhY3lUaXRsZSIgZGF0YS1pMThuPSJwcml2YWN5LnRpdGxlIj48L2gyPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBjbGFzcz0idGV4dC1idXR0b24iIGlkPSJwcml2YWN5Q2xvc2UiIGRhdGEtaTE4bj0id29yay5jbG9zZSI+PC9iNGEtc2xvdD48L2Rpdj4KICAgIDxwIGlkPSJwcml2YWN5QWxlcnQiIHJvbGU9ImFsZXJ0IiBoaWRkZW4+PC9wPgogICAgPGRsIGNsYXNzPSJwcml2YWN5LWdyaWQiPgogICAgICA8ZGl2PjxkdCBkYXRhLWkxOG49InByaXZhY3kuY29udGV4dCI+PC9kdD48ZGQgaWQ9InByaXZhY3lDb250ZXh0Ij48L2RkPjwvZGl2PgogICAgICA8ZGl2PjxkdCBkYXRhLWkxOG49InByaXZhY3kubmV0d29yayI+PC9kdD48ZGQgaWQ9InByaXZhY3lOZXR3b3JrIj48L2RkPjwvZGl2PgogICAgICA8ZGl2PjxkdCBkYXRhLWkxOG49InByaXZhY3kuc2NyaXB0cyI+PC9kdD48ZGQgaWQ9InByaXZhY3lTY3JpcHRzIj48L2RkPjwvZGl2PgogICAgICA8ZGl2PjxkdCBkYXRhLWkxOG49InByaXZhY3kuY29ubmVjdGlvbnMiPjwvZHQ+PGRkIGlkPSJwcml2YWN5Q29ubmVjdGlvbnMiPjwvZGQ+PC9kaXY+CiAgICA8L2RsPgogICAgPGI0YS1zbG90IGNvbXBvbmVudD0iRGlzY2xvc3VyZSIgaWQ9InByaXZhY3lIaXN0b3J5IiBoaWRkZW4+PGI0YS1zdW1tYXJ5IGRhdGEtaTE4bj0icHJpdmFjeS5oaXN0b3J5Ij48L2I0YS1zdW1tYXJ5PjxvbD48L29sPjwvYjRhLXNsb3Q+CiAgICA8c2VjdGlvbiBjbGFzcz0icHJpdmFjeS1ibG9jayI+CiAgICAgIDxoMyBkYXRhLWkxOG49InByaXZhY3kuaW50ZWdyaXR5Ij48L2gzPgogICAgICA8cCBpZD0icHJpdmFjeUhpbnQiPjwvcD4KICAgICAgPGRpdiBjbGFzcz0icHJpdmFjeS1yb3ciPjxiNGEtc2xvdCBjb21wb25lbnQ9IkJhc2ljQnV0dG9uIiBjbGFzcz0ic2Vjb25kYXJ5IiBpZD0icHJpdmFjeUNoZWNrIj48L2I0YS1zbG90PjxzcGFuIGlkPSJwcml2YWN5UmVzdWx0IiByb2xlPSJzdGF0dXMiPjwvc3Bhbj48L2Rpdj4KICAgICAgPGI0YS1zbG90IGNvbXBvbmVudD0iRmlsZUlucHV0IiBpZD0icHJpdmFjeUZvbGRlciIgd2Via2l0ZGlyZWN0b3J5IG11bHRpcGxlIGhpZGRlbj48L2I0YS1zbG90PgogICAgICA8ZGl2IGlkPSJwcml2YWN5TWV0ZXIiPjwvZGl2PjxwIGlkPSJwcml2YWN5SXNzdWVzIiBoaWRkZW4+PC9wPgogICAgPC9zZWN0aW9uPgogICAgPHNlY3Rpb24gY2xhc3M9InByaXZhY3ktYmxvY2siPgogICAgICA8aDMgZGF0YS1pMThuPSJwcml2YWN5Lm1vZGUiPjwvaDM+PHAgaWQ9InByaXZhY3lNb2RlVGV4dCI+PC9wPgogICAgICA8YjRhLXNsb3QgY29tcG9uZW50PSJCYXNpY0J1dHRvbiIgY2xhc3M9InNlY29uZGFyeSIgaWQ9InByaXZhY3lNb2RlIj48L2I0YS1zbG90PgogICAgPC9zZWN0aW9uPgogICAgPHAgY2xhc3M9InByaXZhY3ktbm90ZSIgZGF0YS1pMThuPSJwcml2YWN5Lm5vdGUiPjwvcD4KICA8L2I0YS1zbG90Pgo8L2JvZHk+CjwvaHRtbD4KCg==';
const entrySHA256='a0d461d40a35e3f6cc39421f1ad343b99d92e334afccb6de0e97410de710d130';
const pagePins=Object.freeze({"index.html":"a0d461d40a35e3f6cc39421f1ad343b99d92e334afccb6de0e97410de710d130","api/host.html":"09de3fd6fda4efad3022d66759aa5b5990509528bf6eadeb2cf1976da0f26371","api/runner.html":"cacc366a77aa188f3ce6de6abc1b5867a2946757d583ea42b02d3ad4a5c2e1a5","knowledge/index.html":"781cc0ce359a8c4124d39018b02b075ecc6897362feded0d41b735ad0246b2de","knowledge/models/bridge.html":"d3f6002352e71f4cd7c84b66d9f55c3cb7c0d338535072767720feb551209ca7","vendor/licenses/office-full/LibreOffice-third-party-license.html":"0fc511d0cdf0b1098b2000f186840629f4a4740a0efe9a8cf60753d7de0f6af8","vendor/licenses/standard-fonts/MustRead.html":"b226bfc00e1b8b8a80c7b3cfbbc322d13b4b0401f94cdeafdd93b2210ad802eb","vendor/office-full/frame.html":"12a87a1a2888df0def1a2022a33b612f039f829209e903f0934f4dd9953b8a0c"});
const archivePath="js/offline-html.json";
const archiveSHA256='caa2698f3f9ee2bc14972a29c409c9e6b015680f4e715dfa18451a18e2cc008c';
