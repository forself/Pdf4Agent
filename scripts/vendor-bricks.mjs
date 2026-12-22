/**
 * Portable Bricks4Agent snapshot for an application whose entry is root index.html.
 * Export committed Git objects, without any local code modifications.
 * Never copy unrelated changes from a dirty upstream working tree.
 *
 * node scripts/vendor-bricks.mjs --source <Bricks4Agent repository> [--ref <commit>]
 * node scripts/vendor-bricks.mjs --verify   # offline; no upstream repository needed
 *
 * Consumer adapter, not an invocation of upstream create-project/publish.mjs.
 * Uses the upstream snapshot-integrity implementation and full-library layout.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import JSZip from 'jszip';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const libraries = ['ui_components', 'page-generator', 'custom_components'];
const browserPath = 'packages/javascript/browser';
const inventoryPath = 'tools/create-project/template/scripts/snapshot-integrity.mjs';
const mechanismPath = 'tools/create-project/template/scripts/mechanism.json';
const lib = path.join(root, 'lib');
const helper = path.join(root, 'scripts/bricks/snapshot-integrity.mjs');
const exclusionsFile = path.join(root, 'scripts/bricks/distribution-exclusions.json');
const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : ''; };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'));
async function distributionExclusions(){
  let body;try{body=await fs.readFile(exclusionsFile);}catch(error){if(error.code==='ENOENT')return null;throw error;}
  const policy=JSON.parse(body.toString('utf8'));
  if(policy.version!==1||typeof policy.reason!=='string'||!Array.isArray(policy.entries))throw new Error('Invalid distribution exclusion policy.');
  const entries=policy.entries.map(entry=>{
    if(!libraries.includes(entry.path?.split('/')[0])||entry.path.split('/').some(part=>!part||part==='.'||part==='..')||!/^[a-f0-9]{64}$/.test(entry.sha256)||typeof entry.reason!=='string')throw new Error('Invalid distribution exclusion entry.');
    return {path:entry.path,sha256:entry.sha256,reason:entry.reason};
  }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  if(new Set(entries.map(entry=>entry.path)).size!==entries.length)throw new Error('Duplicate distribution exclusion target.');
  return {version:1,policy:'scripts/bricks/distribution-exclusions.json',policySha256:hash(body),reason:policy.reason,entries};
}
async function applyDistributionExclusions(candidate,policy){
  for(const entry of policy?.entries||[]){
    const target=path.resolve(candidate,...entry.path.split('/'));
    if(!target.startsWith(candidate+path.sep))throw new Error('Distribution exclusion escaped snapshot.');
    let bytes;try{bytes=await fs.readFile(target);}catch(error){if(error.code==='ENOENT')continue;throw error;}
    if(hash(bytes)!==entry.sha256)throw new Error('Distribution exclusion hash mismatch: '+entry.path);
    if(!(await fs.lstat(target)).isFile())throw new Error('Distribution exclusions must target regular files.');
    await fs.unlink(target);
  }
}
function requireInside(file) {
  if (!path.resolve(file).startsWith(root + path.sep)) throw new Error('Refusing a path outside this project: ' + file);
}
async function assertNoLinks(directory) {
  const queue = [directory];
  while (queue.length) {
    const current = queue.pop();
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) throw new Error('Portable snapshot cannot contain a link: ' + current);
    if (stat.isDirectory()) for (const name of await fs.readdir(current)) queue.push(path.join(current, name));
  }
}
async function buildPortableContentManifest(directory) {
  const { buildLibraryContentManifest } = await import(pathToFileURL(helper));
  const files=[];
  let ambiguousDirectoryEntry=false;
  async function inspect(current) {
    for(const entry of await fs.readdir(current,{withFileTypes:true})) {
      const source=path.join(current,entry.name), status=await fs.lstat(source);
      if(status.isSymbolicLink())throw new Error('Inventory refuses a symbolic link: '+source);
      if(status.isDirectory()) {
        if(!entry.isDirectory())ambiguousDirectoryEntry=true;
        await inspect(source);
      } else if(status.isFile()) {
        if(!entry.isFile())ambiguousDirectoryEntry=true;
        files.push({source,relative:path.relative(directory,source)});
      } else throw new Error('Inventory refuses a non-regular filesystem entry: '+source);
    }
  }
  for(const library of libraries)await inspect(path.join(directory,library));
  if(!ambiguousDirectoryEntry)return buildLibraryContentManifest(directory);
  // Windows OneDrive cloud files can be regular according to lstat while
  // readdir's Dirent calls them links. The unchanged official helper only
  // includes Dirent.isFile(), so inventory an identical ordinary-file copy.
  const temporaryRoot=await fs.realpath(os.tmpdir());
  const temporary=await fs.mkdtemp(path.join(temporaryRoot,'pdf-bricks-inventory-'));
  const resolvedTemporary=await fs.realpath(temporary);
  if(!resolvedTemporary.startsWith(temporaryRoot+path.sep))throw new Error('Temporary inventory directory escaped its root.');
  try {
    for(const {source,relative}of files) {
      const target=path.resolve(resolvedTemporary,relative);
      if(!target.startsWith(resolvedTemporary+path.sep))throw new Error('Temporary inventory path escaped its root.');
      const current=await fs.lstat(source);
      if(!current.isFile()||current.isSymbolicLink())throw new Error('Inventory source changed type: '+source);
      await fs.mkdir(path.dirname(target),{recursive:true});
      await fs.writeFile(target,await fs.readFile(source));
    }
    const result=buildLibraryContentManifest(resolvedTemporary);
    console.log('Inventory compatibility: verified regular OneDrive files using a byte-identical temporary copy and the unchanged upstream helper.');
    return result;
  } finally {
    // Both the original root and the final resolved target were checked above.
    if(!resolvedTemporary.startsWith(temporaryRoot+path.sep))throw new Error('Refusing unsafe temporary cleanup.');
    await fs.rm(resolvedTemporary,{recursive:true,force:true});
  }
}
function git(source, ...parameters) {
  const result = spawnSync('git', ['-C', source, ...parameters], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Git failed: ' + (result.stderr || result.error?.message || parameters.join(' ')));
  return result.stdout.trim();
}
async function verify() {
  await assertNoLinks(lib);
  const snapshot = await readJSON(path.join(lib, 'SNAPSHOT.json'));
  const lock = await readJSON(path.join(root, 'b4a.lock.json'));
  if (lock.version !== 2 || lock.tree !== snapshot.bricks4agent.tree || snapshot.bricks4agent.dirty !== false)
    throw new Error('Bricks4Agent snapshot provenance/lock mismatch.');
  if (hash(await fs.readFile(helper)) !== snapshot.upstreamInventoryTool.sha256)
    throw new Error('Upstream inventory implementation changed.');
  if (!/^[a-f0-9]{40}$/.test(lock.repositoryCommit) || lock.repositoryCommit !== snapshot.bricks4agent.repositoryCommit ||
      lock.contentDigest !== snapshot.content.combinedDigest || snapshot.localPatches?.length !== 0 || lock.localPatches?.length !== 0)
    throw new Error('Expected a locked, unmodified Bricks4Agent commit.');
  const exclusions=await distributionExclusions();
  if(JSON.stringify(snapshot.distributionExclusions||null)!==JSON.stringify(exclusions)||JSON.stringify(lock.distributionExclusions||null)!==JSON.stringify(exclusions))throw new Error('Distribution exclusion provenance/lock mismatch.');
  for(const entry of exclusions?.entries||[]){try{await fs.lstat(path.join(lib,entry.path));throw new Error('Excluded asset is still distributed: '+entry.path);}catch(error){if(error.code!=='ENOENT')throw error;}}
  const { compareManifestInventory } = await import(pathToFileURL(helper));
  const actual = await buildPortableContentManifest(lib);
  if (actual.combinedDigest !== snapshot.content.combinedDigest) throw new Error('Library content digest mismatch.');
  for (const library of libraries) {
    const expected = snapshot.content.libraries[library];
    const current = actual.libraries[library];
    const checked = compareManifestInventory(expected.entries, current);
    if (!checked.equal) throw new Error(`Library ${library} changed: ${JSON.stringify(checked)}`);
  }
  // The inventory helper follows upstream publication exclusions; the adapter
  // also exports an exact file list so additions cannot hide behind exclusions.
  const physical = [];
  async function collect(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await collect(file);
      else physical.push(path.relative(lib, file).split(path.sep).join('/'));
    }
  }
  for (const library of libraries) await collect(path.join(lib, library));
  const expectedFiles = libraries.flatMap(library => snapshot.content.libraries[library].entries.map(entry => `${library}/${entry.path}`));
  if (JSON.stringify(physical.sort()) !== JSON.stringify(expectedFiles.sort())) throw new Error('Unexpected or missing snapshot files.');
  console.log(`PASS Bricks4Agent snapshot: ${snapshot.fileCount} files, ${(snapshot.totalBytes / 1048576).toFixed(1)} MB; base commit ${snapshot.bricks4agent.repositoryCommit}; local patches 0; excluded assets ${exclusions?.entries.length||0}`);
}

if (args.includes('--verify')) {
  await verify();
} else {
  const sourceArg = option('--source') || process.env.B4A_ROOT;
  if (!sourceArg) throw new Error('Supply --source <Bricks4Agent repository> (or B4A_ROOT). Existing lib can be verified without source using --verify.');
  const source = path.resolve(sourceArg);
  const reference = option('--ref') || 'HEAD';
  const commit = git(source, 'rev-parse', `${reference}^{commit}`);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Expected a full committed Git object ID.');
  const tree = git(source, 'rev-parse', `${commit}^{tree}`);
  const sourceDirty = !!git(source, 'status', '--porcelain', '--', '.');
  if (sourceDirty) console.log('Upstream has uncommitted changes; exporting committed Git objects only and leaving the working tree unchanged.');
  const tmpRoot = path.join(root, 'output');
  await fs.mkdir(tmpRoot, { recursive: true });
  const stage = await fs.mkdtemp(path.join(tmpRoot, 'bricks-export-'));
  requireInside(stage);
  try {
    const archiveFile = path.join(stage, 'source.zip');
    const archivePaths = [...libraries.map(name => `${browserPath}/${name}`), inventoryPath, mechanismPath];
    git(source, 'archive', '--format=zip', `--output=${archiveFile}`, commit, '--', ...archivePaths);
    const archive = await JSZip.loadAsync(await fs.readFile(archiveFile));
    const candidate = path.join(stage, 'lib');
    await fs.mkdir(candidate, { recursive: true });
    for (const entry of Object.values(archive.files)) {
      if (entry.dir || !entry.name.startsWith(browserPath + '/')) continue;
      const relative = entry.name.slice(browserPath.length + 1);
      const parts = relative.split('/');
      if (!libraries.includes(parts[0]) || parts.some(part => !part || part === '.' || part === '..')) throw new Error('Unsafe archive path.');
      // Same exclusions as upstream publish.mjs and snapshot-integrity.mjs.
      if (parts.includes('node_modules') || relative.endsWith('.test.mjs') || (parts[0] === 'page-generator' && parts[1] === 'examples')) continue;
      if ((Number(entry.unixPermissions) & 0o170000) === 0o120000) throw new Error('Upstream archive contains a symbolic link.');
      const target = path.resolve(candidate, ...parts);
      if (!target.startsWith(candidate + path.sep)) throw new Error('Archive path escaped snapshot.');
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, await entry.async('nodebuffer'));
    }
    await assertNoLinks(candidate);
    const exclusions=await distributionExclusions();
    await applyDistributionExclusions(candidate,exclusions);
    const inventoryCode = await archive.file(inventoryPath).async('nodebuffer');
    await fs.mkdir(path.dirname(helper), { recursive: true });
    await fs.writeFile(helper, inventoryCode);
    const mechanism = JSON.parse(await archive.file(mechanismPath).async('string'));
    const content = await buildPortableContentManifest(candidate);
    const fileCount = libraries.reduce((sum, name) => sum + content.libraries[name].fileCount, 0);
    const totalBytes = libraries.reduce((sum, name) => sum + content.libraries[name].totalBytes, 0);
    const now = new Date().toISOString();
    const libraryTrees = Object.fromEntries(libraries.map(name => [name, git(source, 'rev-parse', `${commit}:${browserPath}/${name}`)]));
    const snapshot = {
      schemaVersion: 1,
      adapter: { name: 'root-index-committed-export', version: 4, officialPublishInvoked: false,
        description: 'Committed library snapshot with unmodified source and explicit hash-pinned asset omissions. Root index.html consumer adapter; official publisher not invoked.' },
      mechanismVersion: mechanism.mechanismVersion,
      source: 'Bricks4Agent/' + browserPath,
      bricks4agent: { tree, repositoryCommit: commit, dirty: false, libraryTrees,
        sourceWorkingTreeDirtyAtExport: sourceDirty, uncommittedChangesIncluded: false },
      upstreamInventoryTool: { path: inventoryPath, sha256: hash(inventoryCode) },
      localPatches:[],
      distributionExclusions:exclusions,
      content, publishPolicy: null, snapshotTimeUtc: now, fileCount, totalBytes
    };
    await fs.writeFile(path.join(candidate, 'SNAPSHOT.json'), JSON.stringify(snapshot, null, 2) + '\n');
    await fs.writeFile(path.join(candidate, 'UPSTREAM.md'), `# Bricks4Agent committed snapshot\n\nBase commit: \`${commit}\`. Base root tree: \`${tree}\`.\n\nExported from committed Git objects; unrelated upstream uncommitted changes are excluded. No local code patches are applied. The commit and content digest are locked in b4a.lock.json. This is a root-index consumer adapter, not an invocation of official create-project/publish. No junctions, symlinks, or upstream machine paths are required at runtime.\n\n- HTML stylesheet: \`lib/ui_components/theme.css\` (imports adjacent palette.css), followed by lib/ui_components/common/BasicButton/BasicButton.theme.css and lib/ui_components/common/FeatureCard/FeatureCard.theme.css.\n- JavaScript from js/: \`../lib/ui_components/index.js\`.\n- Generator: \`../lib/page-generator/index.js\`.\n- Custom component runtime: \`../lib/custom_components/index.js\`.\n\nVerify offline: \`node scripts/vendor-bricks.mjs --verify\`. Rebuild from committed source with \`--source <repo> --ref <commit>\`.\n\nThe library source, documentation, manifests and vendored upstream notices are preserved under the original directories. No third-party UI dependency has been added.\n`);
    if(exclusions)await fs.appendFile(path.join(candidate,'UPSTREAM.md'),`\n## Explicit distribution exclusions\n\n${exclusions.entries.length} unused assets are not distributed. Policy: \`${exclusions.policy}\`; SHA-256: \`${exclusions.policySha256}\`. Reason: ${exclusions.reason}\n\nEvery omitted source path and SHA-256 is recorded in SNAPSHOT.json distributionExclusions. These omissions do not modify or delete upstream source assets. The effective included-file manifest is intentionally a reviewed subset of the committed base.\n`);
    // Replace only this project's exact lib directory. Refuse linked targets.
    requireInside(lib);
    try { if ((await fs.lstat(lib)).isSymbolicLink()) throw new Error('Refusing to replace linked lib directory.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const backup = path.join(stage, 'previous-lib');
    let hadPrevious = false;
    try { await fs.rename(lib, backup); hadPrevious = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { await fs.rename(candidate, lib); }
    catch (error) { if (hadPrevious) await fs.rename(backup, lib); throw error; }
    await fs.writeFile(path.join(root, 'b4a.lock.json'), JSON.stringify({ version: 2, source: '.', tree, repositoryCommit:commit, contentDigest:content.combinedDigest, pinnedAtUtc: now,localPatches:[],distributionExclusions:exclusions }, null, 2) + '\n');
    await verify();
  } finally {
    // stage was created under the verified project-local output directory.
    requireInside(stage);
    await fs.rm(stage, { recursive: true, force: true });
  }
}
