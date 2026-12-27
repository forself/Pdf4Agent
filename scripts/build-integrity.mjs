/** Pin the application code shipped in both browser editions. No document data. */
import {offlinePages,archivePath} from './offline-pages.mjs';
import {engineFiles} from '../js/engine-loader.js';
import {createHash} from 'node:crypto';
import {lstat, readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {excludedOfficeRuntime} from './office-distribution.mjs';
import {resolveProfile, excludedPath} from '../api/tiers.js';
import {deploymentProfile} from '../api/deployment-profile.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.join(root, name));
const output = 'js/privacy-hashes.js';

// The self-packager can read all of these paths via ?release=<digest> on
// installations without a seed ZIP. Use the very same inventory for both.
// Server modules (tier 4 and 5) live under modules/. A build below their tier
// leaves them out entirely, so a static copy cannot contain upload code.
export async function collectReleasePaths(profile = deploymentProfile) {
  const tier = resolveProfile(profile);
  const paths = ['.gitattributes', '.gitignore', '.nojekyll', 'index.html', 'sw.js',
    'offline-manifest.json', 'LICENSE', 'package.json', 'package-lock.json', 'b4a.lock.json', 'start.cmd'];
  for (const entry of await readdir(root)) if (entry.endsWith('.md')) paths.push(entry);
  async function walk(relative) {
    const stat = await lstat(path.join(root, relative));
    if (stat.isSymbolicLink()) throw Error('Unsupported release symlink: ' + relative);
    if (stat.isFile()) { paths.push(relative); return; }
    if (!stat.isDirectory()) throw Error('Unsupported release entry: ' + relative);
    for (const name of await readdir(path.join(root, relative))) {
      const child = relative + '/' + name;
      if (excludedOfficeRuntime(child) || excludedPath(child, tier) || name.endsWith('.download') || name === '__pycache__') continue;
      await walk(child);
    }
  }
  for (const directory of ['api','css','fonts','js','knowledge','lib','licenses','mcp','portable','scripts','tests','vendor']) {
    await walk(directory);
  }
  const modules = await lstat(path.join(root, 'modules')).catch(() => null);
  if (modules && !excludedPath('modules', tier)) await walk('modules');
  return paths.sort();
}

function isCode(name) {
  // The pin table is the comparison baseline. It cannot contain its own hash.
  if (name === output || name.startsWith('vendor/licenses/')) return false;
  if (['index.html', 'sw.js', 'vendor/office-full/frame.html'].includes(name) || /^knowledge\/.*\.html$/i.test(name)) return true;
  return /^(?:js|css|knowledge|lib|portable|vendor|api)\/.*\.(?:js|css|wasm|mjs)$/.test(name) && name !== 'api/build-catalog.mjs';
}

async function build() {
  const paths = new Set(await collectReleasePaths());
  for (const item of [output, 'release-manifest.json', 'downloads/Pdf4Agent.zip', 'downloads/Pdf4Agent.zip.sha256']) {
    paths.add(item);
  }
  const {archive,worker}=await offlinePages(paths,read);
  for (const [name,content] of [[archivePath,archive],['sw.js',worker]]) {
    paths.add(name);
    const prior=await read(name).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(prior?.equals(Buffer.from(content)))continue;
    if(process.argv.includes('--check'))throw Error('Stale offline HTML backup: '+name);
    await writeFile(path.join(root,name),content);
  }
  const index = (await read('index.html')).toString();
  const boot = Array.from(index.matchAll(/<script\b[^>]*?\ssrc=["']([^"']+)["']/gi), match => match[1]);
  if (!boot.length || !boot.every(name => paths.has(name) && (name === output || isCode(name)))) {
    throw Error('Unknown bootstrap script in index.html');
  }
  if (!engineFiles.every(file=>paths.has(file)&&isCode(file)&&!boot.includes(file)))
    throw Error('Missing or eager engine entry');
  const files = [], imports = new Set();
  const code = new Set([...paths].filter(isCode));
  for (const name of [...code].sort()) {
    const content = await read(name);
    // A Bricks module can re-export a sibling with a pinned cache version.
    // Allow only exact URLs derived from the vendored source, never arbitrary queries.
    if (name.startsWith('lib/') && name.endsWith('.js')) {
      for (const [, specifier] of content.toString().matchAll(/\bfrom\s*['"](\.{1,2}\/[^'"\s?#]+\.js\?v=[0-9-]+)['"]/g)) {
        const target = path.posix.join(path.posix.dirname(name), specifier);
        if (!target.startsWith('lib/') || !code.has(target.split('?')[0])) throw Error('Unknown Bricks import: ' + name);
        imports.add(target);
      }
    }
    files.push([name, content.length, createHash('sha256').update(content).digest('hex')]);
    paths.delete(name);
  }
  const languages={};
  for (const file of paths) if (/^vendor\/tesseract\/lang\/(eng|chi_tra|jpn)\.traineddata\.gz$/.test(file)) {
    const data=await read(file);
    languages[file]=[data.length,createHash('sha256').update(data).digest('hex')];
  }
  const source = [
    '// Generated by scripts/build-integrity.mjs from the distributable static files.',
    '(() => {',
    '  const code = [',
    files.map(entry => '    ' + JSON.stringify(entry)).join(',\n'),
    '  ];',
    '  const boot = Object.freeze(' + JSON.stringify(boot) + ');',
    '  const engines = Object.freeze(' + JSON.stringify(engineFiles) + ');',
    '  const imports = Object.freeze(' + JSON.stringify([...imports].sort()) + ');',
    '  const languages = Object.freeze(' + JSON.stringify(languages) + ');',
    '  Object.values(languages).forEach(Object.freeze);',
    '  const hashes = Object.freeze(Object.fromEntries(code.map(([name, , hash]) => [name,hash])));',
    '  const sizes = Object.freeze(Object.fromEntries(code.map(([name, size]) => [name,size])));',
    '  const paths = Object.freeze([...Object.keys(hashes),',
    [...paths].sort().map(name => '    ' + JSON.stringify(name)).join(',\n'),
    '  ]);',
    '  Object.defineProperty(globalThis, "Pdf4AgentPins", {value:Object.freeze({boot, imports, hashes, sizes, paths, engines, languages})});',
    '})();',
    ''
  ].join('\n');
  if (process.argv.includes('--check')) {
    if ((await read(output)).toString() !== source) throw Error('Stale privacy hashes. Run node scripts/build-integrity.mjs');
  } else await writeFile(path.join(root, output), source);
  console.log('Integrity baseline: ' + files.length + ' code files, ' + (files.length + paths.size) + ' static paths.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();
