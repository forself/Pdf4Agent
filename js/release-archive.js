// This module runs unchanged in the browser and in the release command.
const decoder = new TextDecoder('utf-8', {fatal: true});
const timestamp = new Date('2000-01-01T00:00:00Z');
export const descriptor = 'release-manifest.json';

export async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function readDescriptor(bytes) {
  const info = JSON.parse(decoder.decode(bytes));
  if (info.product !== 'Pdf4Agent' || info.format !== 1 || !Array.isArray(info.files) || !info.files.length) throw Error('Invalid release manifest');
  const seen = new Set([descriptor]);
  for (const entry of info.files) {
    if (typeof entry.path !== 'string' || /[\\:%?#\x00-\x1f]/.test(entry.path)
        || entry.path.split('/').some(segment => !segment || ['.','..','.git','node_modules'].includes(segment))
        || seen.has(entry.path) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0
        || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw Error('Invalid release file');
    seen.add(entry.path);
  }
  return info;
}

export async function makeArchive(JSZip, manifestBytes, loadFile, onProgress = () => {}) {
  const manifest = await readDescriptor(manifestBytes);
  const zip = new JSZip();
  const options = {date:timestamp, createFolders:false};
  const fileCount = manifest.files.length;
  let lastPercent = -1;
  function report(value) {
    const percent = Math.floor(value);
    if (percent !== lastPercent) { lastPercent = percent; onProgress(percent); }
  }
  // Read concurrently but insert in manifest order, including on mobile.
  for (let start = 0; start < fileCount; start += 12) {
    const group = manifest.files.slice(start, start + 12);
    const files = await Promise.all(group.map(async entry => {
      const data = await loadFile(entry.path);
      if (data.byteLength !== entry.bytes || await sha256(data) !== entry.sha256) throw Error('Integrity mismatch: ' + entry.path);
      return data;
    }));
    group.forEach((entry, i) => zip.file(entry.path, files[i], options));
    report((start + group.length) / fileCount * 60);
  }
  zip.file(descriptor, manifestBytes, options);
  return zip.generateAsync({type:'uint8array', compression:'DEFLATE', compressionOptions:{level:6}}, meta => report(60 + meta.percent * .4));
}
