import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = await readFile(path.join(root, 'dist/Pdf4Agent-handwriting.zip'));
const scratch = await mkdtemp(path.join(os.tmpdir(), 'pdf4agent-handwriting-audit-'));
const archiveName = path.join(scratch, 'candidate.zip');
const verify = file => spawnSync(process.execPath, ['scripts/handwriting-pack.mjs', '--verify', file], { cwd: root, encoding: 'utf8' });
try {
  const good = verify(path.join(root, 'dist/Pdf4Agent-handwriting.zip'));
  assert.equal(good.status, 0, good.stderr);
  for (const [label, modify, reason] of [
    ['missing English notice', archive => archive.remove('README.en.md'), 'Unexpected ZIP file list'],
    ['missing Traditional Chinese notice', archive => archive.remove('README.zh-TW.md'), 'Unexpected ZIP file list'],
    ['missing corresponding Eigen source', archive => archive.remove('sources/Eigen-source.zip'), 'Unexpected ZIP file list'],
    ['missing modified thread pool source', archive => archive.remove('sources/onnxruntime/include/onnxruntime/core/platform/EigenNonBlockingThreadPool.h'), 'Unexpected ZIP file list'],
    ['edited runtime license', archive => archive.file('licenses/ONNXRuntime-LICENSE.txt', 'MIT', {createFolders: false}), 'Integrity mismatch'],
    ['altered character mapping', archive => archive.file('models/character-dictionary.json', '[]', {createFolders: false}), 'Integrity mismatch'],
    ['altered source manifest', archive => archive.file('SOURCES.json', '{}', {createFolders: false}), 'Stale ZIP entry']
  ]) {
    const archive = await JSZip.loadAsync(release);
    modify(archive);
    await writeFile(archiveName, await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const result = verify(archiveName);
    assert.equal(result.status, 1, label);
    assert.ok(result.stderr.includes(reason), label + ': ' + result.stderr);
    console.log('PASS rejected ' + label);
  }
} finally {
  await rm(archiveName, { force: true });
  await rmdir(scratch);
}
