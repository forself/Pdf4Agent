import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, mkdir, writeFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {sha256, readDescriptor, descriptor} from '../js/release-archive.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const ids=JSON.parse(await readFile(path.join(root,'api/catalog.json'),'utf8')).tools.map(t=>t.id).sort();
async function checkCatalog(page) {
  await page.waitForFunction(n=>document.querySelectorAll('#toolGrid [data-tool]').length===n,ids.length);
  assert.deepEqual(await page.locator('#toolGrid [data-tool]').evaluateAll(nodes=>nodes.map(n=>n.dataset.tool).sort()),ids);
}
const temp = await mkdtemp(path.join(os.tmpdir(), 'pdf4agent-dist-'));
const evidence = path.join(root, 'output/release');
await mkdir(evidence, {recursive:true});
const canonical = await readFile(path.join(root, 'dist/Pdf4Agent.zip'));
const expected = await sha256(canonical);
const servers = [];
let browser;
async function local(folder) {
  const server = spawn(process.execPath, ['scripts/serve.mjs'], {cwd:folder, env:{...process.env,PORT:'0'}, stdio:['ignore','pipe','pipe'], windowsHide:true});
  servers.push(server);
  const ready = once(server.stdout,'data').then(([chunk]) => {
    const url = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(url, chunk.toString());
    return url + '/';
  });
  return Promise.race([ready,once(server,'exit').then(() => { throw Error('Static server exited before listening'); })]);
}
async function clickDownload(page, label) {
  const button = page.locator('#packageBtn[data-bricks-mounted="BasicButton"]');
  const [download] = await Promise.all([page.waitForEvent('download',{timeout:180000}), button.click()]);
  assert.equal(download.suggestedFilename(),'Pdf4Agent.zip');
  assert.equal(await sha256(await readFile(await download.path())),expected,label);
  console.log('PASS ' + label + ' · ' + expected);
}
try {
  for (const channel of [process.env.PDF4AGENT_BROWSER_CHANNEL,'chrome','msedge',undefined].filter((c,i,a)=>a.indexOf(c)===i)) {
    try { browser=await chromium.launch({channel,headless:true}); break; } catch (error) { if (channel===undefined && !process.env.PDF4AGENT_BROWSER_CHANNEL && process.platform !== 'win32') console.error(error.message); }
  }
  assert.ok(browser,'Install Chrome, Edge, or Playwright Chromium');
  const url = process.argv[2] || await local(root);
  const ctx = await browser.newContext({viewport:{width:1366,height:850},serviceWorkers:'allow'});
  const page = await ctx.newPage();
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',msg=>{if(msg.type()==='error' && msg.text().includes('offline ZIP'))console.error(msg.text());});
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.locator('#packageBtn[data-bricks-mounted]').waitFor();
  await checkCatalog(page);
  await page.screenshot({path:path.join(evidence,'desktop.png')});
  await clickDownload(page, 'Browser rebuilt the published ZIP from its verified source bundle');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller, null, {timeout:300000});
  await ctx.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await clickDownload(page,'Offline page reload and repeat download');
  await ctx.close();

  const site = path.join(temp,'extracted');
  const archive = await JSZip.loadAsync(canonical);
  const info = await readDescriptor(await archive.file(descriptor).async('uint8array'));
  assert.ok(!archive.file('downloads/Pdf4Agent.zip'));
  for (const file of [...info.files.map(entry=>entry.path), descriptor]) {
    const target=path.resolve(site,file);
    assert.ok(target.startsWith(site+path.sep));
    await mkdir(path.dirname(target),{recursive:true});
    await writeFile(target,await archive.file(file).async('uint8array'));
  }
  const localURL=await local(site);
  const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const external=[];
  await mobile.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(localURL).origin)return route.continue();
    external.push(url.origin);return route.abort();
  });
  const phone=await mobile.newPage();
  await phone.goto(localURL,{waitUntil:'domcontentloaded'});
  await phone.locator('#packageBtn[data-bricks-mounted]').waitFor();
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await phone.screenshot({path:path.join(evidence,'mobile.png')});
  await clickDownload(phone,'Fresh extraction without seed ZIP or internet, at mobile width');
  assert.deepEqual(external,[]);
  await mobile.close();

  const direct = await browser.newContext({offline:true, serviceWorkers:'block'});
  const network = [];
  await direct.route(/^https?:\/\//, route => { network.push(route.request().url()); return route.abort(); });
  const disk = await direct.newPage();
  await disk.goto(pathToFileURL(path.join(site, 'index.html')).href,{waitUntil:'domcontentloaded'});
  await disk.locator('#packageBtn[data-bricks-mounted]').waitFor();
  await checkCatalog(disk);
  const chooser = disk.waitForEvent('filechooser');
  const rebuilt = clickDownload(disk,'Direct file: rebuilt the identical ZIP with no server or network');
  await (await chooser).setFiles(site);
  await rebuilt;
  assert.deepEqual(network,[]);
  await direct.close();
} finally {
  await browser?.close();
  await Promise.all(servers.map(server=>{
    if(server.exitCode!==null || server.signalCode!==null)return;
    const closed=once(server,'close');server.kill();return closed;
  }));
  if(path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith('pdf4agent-dist-'))await rm(temp,{recursive:true,force:true});
}
