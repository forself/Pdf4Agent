import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, copyFile, lstat, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const output = path.resolve(root, 'output');
const temporary = path.resolve(output, 'publication-audit-standalone');
assert.equal(path.dirname(temporary), output, 'Temporary deletion stays within this workspace output directory');
const reportNames = ['tests/publication-license-audit.json', 'tests/upstream-license-audit.json', 'licenses/license-files.json'];
const before = await Promise.all(reportNames.map(name => readFile(path.join(root, name))));
function run(directory) {
  return spawnSync(process.execPath, ['scripts/audit-publication.mjs', '--check'],
    { cwd: directory, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
}
const current = run(root);
assert.equal(current.status, 0, current.stdout + current.stderr);
for (let i = 0; i < reportNames.length; i++)
  assert.ok(before[i].equals(await readFile(path.join(root, reportNames[i]))), 'Check mode must not modify ' + reportNames[i]);

await rm(temporary, { recursive: true, force: true });
await mkdir(temporary, { recursive: true });
const listing = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
assert.equal(listing.status, 0, 'Fixture copying requires a Git development checkout');
try {
  for (const name of new Set(listing.stdout.split('\0').filter(Boolean))) {
    const source = path.resolve(root, name), target = path.resolve(temporary, name);
    assert.ok(source.startsWith(root + path.sep) && target.startsWith(temporary + path.sep), 'Copy stays inside its source and target');
    const stat = await lstat(source);
    assert.ok(!stat.isSymbolicLink(), 'No symlinks in standalone fixture');
    if (!stat.isFile()) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
  }
  await assert.rejects(lstat(path.join(temporary, '.git')), { code: 'ENOENT' });
  // It is nested under a Git checkout on purpose. The audit must inspect the
  // extracted directory rather than accidentally querying its ancestor repo.
  const standalone = run(temporary);
  assert.equal(standalone.status, 0, standalone.stdout + standalone.stderr);
  for (let i = 0; i < reportNames.length; i++)
    assert.ok(before[i].equals(await readFile(path.join(temporary, reportNames[i]))), 'Standalone check mode must not change reports');
  const synthetic = 'ghp_' + 'x'.repeat(40);
  await writeFile(path.join(temporary, 'synthetic-credential.txt'), synthetic);
  const rejected = run(temporary);
  assert.notEqual(rejected.status, 0, 'Standalone audit must reject an untracked synthetic credential');
  assert.ok(rejected.stderr.includes('github-token'));
  assert.ok(!rejected.stderr.includes(synthetic) && !rejected.stdout.includes(synthetic), 'Potential credential values must never be printed');
  await rm(path.join(temporary, 'synthetic-credential.txt'));
  await writeFile(path.join(temporary, 'vendor/office-full/soffice.js'), 'synthetic forbidden runtime');
  const native = run(temporary);
  assert.notEqual(native.status, 0, 'Standalone audit must reject forbidden native Office content');
  assert.ok((native.stderr + native.stdout).includes('soffice.js'));
  console.log('PASS publication audit: Git and standalone extraction, read-only check mode, ancestor-Git isolation, secret redaction and native Office rejection.');
} finally {
  assert.equal(path.dirname(temporary), output, 'Cleanup remains inside the intended output directory');
  await rm(temporary, { recursive: true, force: true });
}
