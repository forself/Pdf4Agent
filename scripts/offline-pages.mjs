// Preserve release bytes, including line endings and any original license text.
// The index copy travels in the worker. Secondary pages stay off the startup path.
import {createHash} from 'node:crypto';
export const archivePath='js/offline-html.json';
const marker='// Generated offline HTML pins. Rebuild with scripts/build-integrity.mjs.';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function offlinePages(paths,read) {
  const entry=await read('index.html');
  const secondary={},pins={'index.html':hash(entry)};
  const names=[...paths].filter(name=>/^(?:api|vendor|knowledge)\/.*\.html$/i.test(name)).sort();
  for (const name of names) {
    const data=await read(name);
    secondary[name]=data.toString('base64');
    pins[name]=hash(data);
  }
  const archive=JSON.stringify(secondary)+'\n';
  const source=(await read('sw.js')).toString('utf8');
  const cut=source.indexOf(marker);
  if (cut<0) throw Error('Missing service worker build marker');
  const worker=source.slice(0,cut)+[
    marker,
    "const entryBase64='"+entry.toString('base64')+"';",
    "const entrySHA256='"+pins['index.html']+"';",
    'const pagePins=Object.freeze('+JSON.stringify(pins)+');',
    'const archivePath='+JSON.stringify(archivePath)+';',
    "const archiveSHA256='"+hash(archive)+"';",
    ''
  ].join('\n');
  return {archive,worker,pins};
}
