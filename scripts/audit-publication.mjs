import { readFile, writeFile, lstat, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const checkOnly = process.argv.includes('--check');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = relative => readFile(path.join(root, relative));
const checks = [], findings = [];
function check(name, passed, detail) { checks.push({ name, passed, detail }); }
for (const script of ['verify-licenses.mjs', 'vendor-bricks.mjs', 'vendor-office-full.mjs', 'audit-upstream-licenses.mjs']) {
  const args = [path.join(root, 'scripts', script)];
  if (/^vendor-/.test(script)) args.push('--verify');
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  check(script, result.status === 0, (result.stdout + result.stderr).trim());
}
let candidates, candidateSource;
let localGit = false;
try { await lstat(path.join(root, '.git')); localGit = true; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (localGit) {
  const git = spawnSync('git', ['-c', 'core.quotepath=false', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (git.status !== 0) throw Error('Cannot inspect Git publication candidates');
  candidates = [...new Set(git.stdout.split('\0').filter(Boolean))].sort();
  candidateSource = 'git';
} else {
  // ZIP recipients need neither Git nor an ancestor repository. Traverse only
  // this directory, never follow symlinks, and apply the shipped simple ignore
  // patterns. Fail closed if future ignore syntax needs a real Git interpreter.
  const patterns = (await read('.gitignore')).toString().split(/\r?\n/)
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  for (const pattern of patterns)
    if (/[!\[\]{}?\\]/.test(pattern) || pattern.includes('**'))
      throw Error('Unsupported standalone publication ignore pattern: ' + pattern);
  const ignored = relative => relative.split('/').some(segment => segment === '.git') || patterns.some(pattern => {
    const directory = pattern.endsWith('/');
    const normalized = pattern.replace(/^\//, '').replace(/\/$/, '');
    const expression = normalized.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');
    if (normalized.includes('/')) return new RegExp('^' + expression + (directory ? '(?:/|$)' : '$')).test(relative);
    return relative.split('/').some(segment => new RegExp('^' + expression + '$').test(segment));
  });
  candidates = [];
  async function collect(relative = '') {
    for (const name of await readdir(path.join(root, relative))) {
      const child = relative ? relative + '/' + name : name;
      if (ignored(child)) continue;
      const stat = await lstat(path.join(root, child));
      if (stat.isSymbolicLink()) { findings.push({ path: child, rule: 'symlink' }); continue; }
      if (stat.isDirectory()) await collect(child);
      else if (stat.isFile()) candidates.push(child);
      else findings.push({ path: child, rule: 'unsupported-file-type' });
    }
  }
  await collect();
  candidates.sort();
  candidateSource = 'filesystem';
}
const exclusions = JSON.parse(await read('scripts/bricks/distribution-exclusions.json'));
const forbiddenHashes = new Set(exclusions.entries.map(entry => entry.sha256));
const office = JSON.parse(await read('vendor/office-full/RUNTIME.json'));
for (const entry of office.assets.filter(entry => !entry.bundled)) forbiddenHashes.add(entry.sha256);

const rules = [
  ['private-key', /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ['api-key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/g],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['private-account-path', /(?:[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|\/(?:Users|home)\/)[A-Za-z0-9_.-]+[\\/]/g],
];
const textExtensions = new Set(['.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.html', '.css', '.py', '.ps1', '.cmd', '.yml', '.yaml', '.xml', '.lock', '.ts', '.sh']);
let textFiles = 0, totalBytes = 0;
for (const relative of candidates) {
  const stat = await lstat(path.join(root, relative));
  if (stat.isSymbolicLink()) { findings.push({ path: relative, rule: 'symlink' }); continue; }
  if (!stat.isFile()) continue;
  if (/^(?:node_modules|output|dist|\.playwright-cli|\.git)\//.test(relative) ||
      /(?:^|\/)(?:\.env(?:\.[^/]*)?|id_rsa|id_ed25519|[^/]+\.(?:pem|p12|pfx|key))$/.test(relative))
    findings.push({ path: relative, rule: 'private-development-file' });
  if (/^soffice\.(?:js|wasm|data|data\.js\.metadata)$/.test(path.posix.basename(relative)))
    findings.push({ path: relative, rule: 'unapproved-office-native-binary' });
  const bytes = await read(relative);
  totalBytes += bytes.length;
  if (forbiddenHashes.has(sha(bytes))) findings.push({ path: relative, rule: 'excluded-asset-content' });
  if (relative === 'tests/publication-license-audit.json') continue; // The previous report is not an input to itself.
  if (textExtensions.has(path.extname(relative).toLowerCase()) || ['LICENSE', '.gitignore', '.gitattributes'].includes(relative)) {
    textFiles++;
    const text = bytes.toString('utf8');
    for (const [rule, pattern] of rules) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        // Vyukov's BSD attribution links to a public 1024cores article whose
        // URL begins with /home/. Preserve the exact upstream license bytes.
        if (rule === 'private-account-path' && relative === 'licenses/translation/THIRD-PARTY.txt' &&
            text.slice(0,match.index).endsWith('http://www.1024cores.net') &&
            sha(bytes) === '3cb46bbe25ee3a5bfda9eb4924ee538417ebbb3ef8c510e23c496e6cfa75269c') continue;
        findings.push({ path: relative, line: text.slice(0, match.index).split('\n').length, rule });
      }
    }
  }
}
for (const entry of exclusions.entries)
  if (candidates.includes('lib/' + entry.path)) findings.push({ path: 'lib/' + entry.path, rule: 'excluded-unverified-map-or-icon' });
check('public-file-and-privacy-scan', findings.length === 0,
  candidates.length + ' publication candidates (' + candidateSource + '), ' + textFiles + ' text files; exact excluded hashes, native Office files, private development files, common credential formats and private account paths checked. Only path/line/category are emitted on failure. This is a defined-pattern audit, not proof that arbitrary credentials or copyright issues cannot exist.');
const license = (await read('LICENSE')).toString();
const scope = (await read('licenses/PROJECT-LICENSE-SCOPE.md')).toString();
const notice = (await read('THIRD_PARTY_NOTICES.md')).toString();
check('original-project-MIT-with-exceptions', license.startsWith('MIT License\n') &&
  license.includes('Copyright (c) 2026 Pdf4Agent contributors') && scope.includes('不宣稱') &&
  notice.includes('MIT 不取代'), 'MIT covers the original project and owner-authorized included Bricks4Agent source only; third-party notices, fonts and data retain their own terms. No assertion of a license for the entire upstream B4A repository.');
const report = { schemaVersion: 1, auditedAt: new Date().toISOString(), passed: checks.every(item => item.passed),
  scope: 'Current publication candidates from Git, or a safe local traversal of a standalone extraction with the shipped ignores, plus complete vendored runtime and notices. Ignored private development folders are not publication inputs. No source repository is modified, staged, committed or pushed by this script.',
  candidateSource,
  counts: { files: candidates.length, textFiles, bytes: totalBytes, excludedUnverifiedAssets: exclusions.entries.length, excludedOfficeNativeAssets: 4 },
  checks, findings,
  limitations: [
    'MIT grant for included original Bricks4Agent code relies on the project owner\'s explicit ownership and licensing instruction. The pinned upstream tree itself has no root LICENSE; this audit does not assert ownership of every upstream contribution.',
    'Unknown-source legacy map/icon assets are excluded, not licensed. Unused map components reference external providers; no map datasets are distributed and provider service/data terms are not covered by MIT.',
    'Exact Qt build/relinking provenance for the optional native Office runtime is unresolved. Native redistribution is not approved. User-initiated verified direct provider downloads are separate from this Git/ZIP distribution.',
    'Native QPDF/OCR provenance is based on published package bytes and upstream build/submodule evidence; reproducible native builds were not independently established.',
    'Generated fixtures contain original synthetic data. Public fixture passwords are test values, not user secrets. Upstream copyright contacts are intentionally retained.',
    'Pattern scans cannot establish absence of all personal information, credentials, unmarked copied code, patents or third-party claims. No blanket legal assurance or third-party endorsement is made.'
  ] };
if (!checkOnly) await writeFile(path.join(root, 'tests/publication-license-audit.json'), JSON.stringify(report, null, 2) + '\n');
for (const finding of findings) console.error(JSON.stringify(finding));
for (const item of checks) console.log((item.passed ? 'PASS ' : 'FAIL ') + item.name);
console.log((report.passed ? 'PASS ' : 'FAIL ') + ' publication license/privacy audit; ' +
  (checkOnly ? 'check only, no report or timestamp written.' : 'tests/publication-license-audit.json'));
if (!report.passed) process.exitCode = 1;
