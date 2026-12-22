import {mountComponent,destroyWithin} from './bricks-ui.js';
import {descriptor, makeArchive, readDescriptor, sha256} from './release-archive.js';

const base = location.protocol === 'file:' ? new URL('./', document.baseURI) : new URL('../', import.meta.url);
const cacheName = 'Pdf4Agent-distribution-' + base.href;

// file: pages may open a user-selected directory but cannot fetch sibling
// source files. Only read the files named in that directory's release manifest.
function chooseReleaseDirectory() {
  return new Promise((resolve, reject) => {
    const picker = mountComponent('FileInput',document.body,{directory:true}).element;
    picker.hidden = true;
    const finish = (callback, value) => { destroyWithin(picker,true); callback(value); };
    picker.oncancel = () => finish(reject, new DOMException('Directory selection cancelled', 'AbortError'));
    picker.onchange = () => {
      const files = new Map();
      for (const file of picker.files) {
        const relative = file.webkitRelativePath;
        files.set(relative.slice(relative.indexOf('/') + 1), file);
      }
      finish(resolve, files);
    };
    picker.click();
  });
}

async function buildFromDirectory(onProgress) {
  const files = await chooseReleaseDirectory();
  async function read(path) {
    const file = files.get(path);
    if (!file) throw Error('Missing release file: ' + path);
    return new Uint8Array(await file.arrayBuffer());
  }
  const archive = await makeArchive(JSZip, await read(descriptor), read, onProgress);
  return new Blob([archive], {type:'application/zip'});
}

async function getBytes(url) {
  const response = await fetch(url, {cache:'no-store'});
  if (!response.ok) throw Error('Cannot read ' + url.pathname + ' (' + response.status + ')');
  return new Uint8Array(await response.arrayBuffer());
}

export async function buildOfflineBundle(onProgress) {
  if (location.protocol === 'file:') return buildFromDirectory(onProgress);
  const cache = await globalThis.caches?.open(cacheName).catch(() => null);
  const manifestURL = new URL(descriptor, base);
  let bytes;
  try { bytes = await getBytes(manifestURL); }
  catch (error) {
    const previous = await cache?.match(manifestURL);
    if (!previous) throw error;
    bytes = new Uint8Array(await previous.arrayBuffer());
  }
  await readDescriptor(bytes);
  const revision = await sha256(bytes);
  const key = new URL('downloads/Pdf4Agent.zip', base);
  key.searchParams.set('release', revision);
  const saved = await cache?.match(key);
  if (saved) return saved.blob();

  // A published site can supply all source bytes in one request. An extracted
  // site has no seed ZIP and rebuilds from its own static files.
  let seed;
  try {
    const candidate = await JSZip.loadAsync(await getBytes(key));
    const embedded = candidate.file(descriptor);
    if (embedded && await sha256(await embedded.async('uint8array')) === revision) seed = candidate;
  } catch { /* A seed is optional. */ }
  const result = await makeArchive(JSZip, bytes, async path => {
    if (seed) return seed.file(path).async('uint8array');
    const url = new URL(path.split('/').map(encodeURIComponent).join('/'), base);
    url.searchParams.set('release', revision);
    return getBytes(url);
  }, onProgress);
  const blob = new Blob([result], {type:'application/zip'});
  if (cache) {
    try {
      await cache.put(key, new Response(blob));
      await cache.put(manifestURL, new Response(bytes));
      for (const request of await cache.keys()) {
        if (request.url !== key.href && request.url !== manifestURL.href) await cache.delete(request);
      }
    } catch { /* Low storage still allows the current download. */ }
  }
  return blob;
}

export async function downloadOfflineBundle(onProgress) {
  const blob = await buildOfflineBundle(onProgress);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'Pdf4Agent.zip';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
