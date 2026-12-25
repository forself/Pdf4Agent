// Product tiers: one codebase, a deployment profile picks what is offered.
// Runs in Node without a browser.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, readFile, rm, rmdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {TIERS, MODULES, DEFAULT_TIER, resolveProfile, requestModules, catalogFor, excludedPath, assertRequest} from '../api/tiers.js';
import {deploymentProfile} from '../api/deployment-profile.js';
import {createRuntime} from '../api/runtime.js';
import {collectReleasePaths} from '../scripts/build-integrity.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = JSON.parse(await readFile(path.join(root, 'api/catalog.json'), 'utf8'));
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
const pdf = {name: 'a.pdf', bytes: new Uint8Array([37, 80, 68, 70])};
const code = async promise => { try { await promise; return 'OK'; } catch (error) { return error.code; } };

await check('tiers are cumulative and the default keeps every static feature', () => {
  for (let tier = 1; tier <= 5; tier++) assert.deepEqual(TIERS[tier], MODULES.slice(0, tier));
  assert.equal(DEFAULT_TIER, 3);
  assert.equal(resolveProfile(deploymentProfile).tier, 3, 'the shipped profile stays at tier 3 until a deployer changes it');
  for (const bad of [0, 6, 2.5, '3', NaN]) assert.throws(() => resolveProfile({tier: bad}), /integer from 1 to 5/);
});

await check('catalog marks what each tool and mode needs', () => {
  const entries = [...catalog.tools, ...catalog.operations];
  assert.ok(entries.every(entry => Array.isArray(entry.requires) && entry.requires.every(name => MODULES.includes(name))));
  assert.deepEqual(entries.filter(entry => entry.requires.join() !== 'core').map(entry => entry.id + ':' + entry.requires).sort(), ['handwriting-dictionary:packs', 'ocr-review:packs', 'translate:packs', 'translation-edit:packs', 'translation-project:packs', 'workflow:pipeline']);
  const ocr = catalog.tools.find(tool => tool.id === 'ocr'), scan = catalog.tools.find(tool => tool.id === 'scan');
  assert.deepEqual(ocr.modeRequirements.handwriting.requires, ['packs']);
  assert.deepEqual(ocr.modeRequirements.glm.requires, ['packs']);
  assert.equal(ocr.modeRequirements.print.requires, undefined);
  assert.deepEqual(scan.optionRequirements, {uvdocPack: ['packs']});
  assert.deepEqual(catalog.tiers['1'], ['core']);
});

await check('request modules follow the options a caller selects', () => {
  const byId = id => [...catalog.tools, ...catalog.operations].find(entry => entry.id === id);
  assert.deepEqual(requestModules(byId('ocr'), {ocrMode: 'print'}), ['core']);
  assert.deepEqual(requestModules(byId('ocr'), {ocrMode: 'glm'}), ['core', 'packs']);
  assert.deepEqual(requestModules(byId('scan'), {uvdocPack: {}}), ['core', 'packs']);
  assert.deepEqual(requestModules(byId('workflow'), {plan: {steps: [{type: 'split'}]}}), ['pipeline']);
  assert.deepEqual(requestModules(byId('workflow'), {plan: {steps: [{type: 'ocr', ocrMode: 'handwriting'}]}}), ['packs', 'pipeline']);
  assert.throws(() => assertRequest(resolveProfile({tier: 2}), byId('workflow'), {}), error => error.code === 'TIER_UNAVAILABLE' && error.details.missing.join() === 'pipeline');
});

await check('a tier catalog lists only what that tier offers', () => {
  const counts = {}, ocrModes = {};
  for (const tier of [1, 2, 3, 4, 5]) {
    const view = catalogFor(catalog, resolveProfile({tier}));
    counts[tier] = view.tools.length + ':' + view.operations.map(entry => entry.id).join('+');
    const ocr = view.tools.find(tool => tool.id === 'ocr');
    ocrModes[tier] = ocr.optionsSchema.properties.ocrMode.enum.join('+');
    assert.equal(ocr.inputSchema.properties.options.properties.ocrMode.enum.join('+'), ocrModes[tier]);
    const packFields = ['handwritingPack', 'glmPack'].filter(field => field in ocr.optionsSchema.properties);
    assert.equal(packFields.length, tier === 1 ? 0 : 2);
    const scan = view.tools.find(tool => tool.id === 'scan');
    assert.equal('uvdocPack' in scan.optionsSchema.properties, tier > 1);
    assert.deepEqual(view.profile, {tier, modules: [...TIERS[tier]]});
  }
  // Tier 1 keeps the operations that need neither a model pack nor a plan.
  const core = 'video-pages+view+analyze-images+read-blocks+edit-blocks', library = 'library-update+library-query';
  const all = '41:workflow+translate+' + core + '+ocr-review+handwriting-dictionary+translation-project+translation-edit+' + library;
  assert.deepEqual(counts, {1: '41:' + core + '+' + library, 2: all.replace('workflow+', ''), 3: all, 4: all, 5: all});
  assert.deepEqual(ocrModes, {1: 'print', 2: 'print+handwriting+glm', 3: 'print+handwriting+glm', 4: 'print+handwriting+glm', 5: 'print+handwriting+glm'});
  assert.equal(catalog.tools.find(tool => tool.id === 'ocr').optionsSchema.properties.ocrMode.enum.length, 3, 'the published catalog is not modified');
});

await check('JS API runtime refuses what the tier does not include, before any engine loads', async () => {
  const one = createRuntime({profile: {tier: 1}}), two = createRuntime({profile: {tier: 2}}), three = createRuntime({profile: {tier: 3}});
  assert.deepEqual([one, two, three].map(runtime => runtime.capabilities().tier), [1, 2, 3]);
  assert.deepEqual(one.capabilities().modules, ['core']);
  assert.ok(one.getCatalog().operations.every(entry => entry.requires.join() === 'core'));
  const workflow = {tool: 'workflow', files: [pdf], options: {plan: {version: 1, steps: [{type: 'split'}]}}};
  const handwriting = {tool: 'ocr', files: [pdf], options: {ocrMode: 'handwriting', handwritingPack: {name: 'h.zip', bytes: new Uint8Array([1])}}};
  const translate = {tool: 'translate', files: [pdf], options: {source: 'en', target: 'ja', translationPack: {name: 't.zip', bytes: new Blob([new Uint8Array([1])])}}};
  assert.equal(await code(one.run(workflow)), 'TIER_UNAVAILABLE');
  assert.equal(await code(two.run(workflow)), 'TIER_UNAVAILABLE');
  assert.equal(await code(one.run(handwriting)), 'TIER_UNAVAILABLE');
  assert.equal(await code(one.run(translate)), 'TIER_UNAVAILABLE');
  // Allowed requests pass the tier gate and fail later only because Node has no browser engine.
  assert.notEqual(await code(two.run(handwriting)), 'TIER_UNAVAILABLE');
  assert.notEqual(await code(three.run(workflow)), 'TIER_UNAVAILABLE');
});

function mcpList(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'mcp/server.mjs'), ...args], {stdio: ['pipe', 'pipe', 'pipe']});
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(Error('MCP timeout')); }, 20000);
    child.stdout.on('data', chunk => {
      out += chunk;
      const line = out.split('\n').slice(0, -1).find(item => item.includes('"id":2'));
      if (line) { clearTimeout(timer); child.stdin.end(); resolve(JSON.parse(line).result.tools.map(tool => tool.name)); }
    });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('exit', status => { clearTimeout(timer); if (status) resolve({status, err}); });
    for (const packet of [
      {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'tiers-test', version: '1'}}},
      {jsonrpc: '2.0', method: 'notifications/initialized'},
      {jsonrpc: '2.0', id: 2, method: 'tools/list'}]) child.stdin.write(JSON.stringify(packet) + '\n');
  });
}

await check('local MCP lists tools per tier and cannot raise the deployment tier', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'pdf4agent-tiers-'));
  try {
    const lists = {};
    for (const tier of ['1', '2', '3']) lists[tier] = await mcpList(['--workspace', workspace, '--tier', tier]);
    const plain = await mcpList(['--workspace', workspace]);
    assert.equal(lists[1].length, 50); assert.equal(lists[2].length, 55); assert.equal(lists[3].length, 56);
    assert.deepEqual(plain, lists[3]);
    assert.ok(!lists[1].includes('pdf4agent.translate') && lists[2].includes('pdf4agent.translate'));
    assert.ok(!lists[2].includes('pdf4agent.workflow') && lists[3].includes('pdf4agent.workflow'));
    const raised = await mcpList(['--workspace', workspace, '--tier', '4']);
    assert.equal(raised.status, 1); assert.match(raised.err, /exceeds this deployment's tier 3/);
    const invalid = await mcpList(['--workspace', workspace, '--tier', 'x']);
    assert.equal(invalid.status, 1); assert.match(invalid.err, /integer from 1 to 5/);
  } finally { await rm(workspace, {recursive: true, force: true}); }
});

await check('release paths leave out server modules below their tier', async () => {
  const probe = ['modules/library/probe.js', 'modules/review/probe.js'];
  assert.equal(excludedPath('modules/library/x.js', resolveProfile({tier: 3})), true);
  assert.equal(excludedPath('modules/library/x.js', resolveProfile({tier: 4})), false);
  assert.equal(excludedPath('modules/review/x.js', resolveProfile({tier: 4})), true);
  assert.equal(excludedPath('modules/libraryX/x.js', resolveProfile({tier: 1})), false);
  // Only remove the disposable files this run created. A checkout may already
  // contain real library and review modules, including untracked data.
  const folders = [], created = [];
  const createdRoot = await mkdir(path.join(root,'modules'),{recursive:true});
  try {
    for (const name of probe) {
      const dir = path.join(root,path.dirname(name));
      if (await mkdir(dir,{recursive:true})) folders.push(dir);
      const file = path.join(root,name);
      await writeFile(file,'// tier probe\n',{flag:'wx'});
      created.push(file);
    }
    const listed = async tier => (await collectReleasePaths({tier})).filter(name => name.startsWith('modules/'));
    assert.deepEqual(await listed(3), []);
    assert.deepEqual(await listed(4), ['modules/library/probe.js']);
    assert.deepEqual(await listed(5), probe);
  } finally {
    for (const file of created) await rm(file);
    for (const dir of folders) await rmdir(dir);
    if (createdRoot) await rmdir(path.join(root,'modules')).catch(e=>{ if(e.code!=='ENOTEMPTY') throw e; });
  }
});

await check('interface code reads the same profile', async () => {
  const sources = Object.fromEntries(await Promise.all(['js/tier.js', 'js/app.js', 'js/bricks-ui.js', 'js/scan-boundary.js']
    .map(async name => [name, await readFile(path.join(root, name), 'utf8')])));
  assert.match(sources['js/tier.js'], /deployment-profile\.js/);
  assert.match(sources['js/app.js'], /if \(hasModule\('pipeline'\)\) initStudio\(\)/);
  assert.match(sources['js/app.js'], /\$\('translateOpen'\)\.classList\.toggle\('hidden', !hasModule\('packs'\)\)/);
  assert.match(sources['js/bricks-ui.js'], /tool==='ocr'&&definition\.name==='ocrMode'&&!hasModule\('packs'\)/);
  assert.match(sources['js/scan-boundary.js'], /hasModule\('packs'\)/);
});

console.log(passed + '/8 passed');
