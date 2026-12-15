/** Check that interrupted deployments cannot replace the last usable offline copy. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const worker = await readFile(new URL('../sw.js', import.meta.url));
const hash = text => 'sha256-' + createHash('sha256').update(text).digest('base64');
let release = 'v1', mixed = false;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const files = {'index.html':'<!doctype html><title>Cache test</title>', 'app.js':release, 'js/office-lite.js':'office-'+release};
  const manifest = {version:release, files:Object.keys(files),
    integrity:Object.fromEntries(Object.entries(files).map(([name, body]) => [name,hash(body)]))};
  const key = path.slice('/tools/'.length) || 'index.html';
  const type = key.endsWith('.js') ? 'text/javascript' : key.endsWith('.json') ? 'application/json' : 'text/html';
  response.setHeader('Content-Type', type);
  response.setHeader('Cache-Control','no-store');
  if (key === 'sw.js') return response.end(worker);
  if (key === 'offline-manifest.json') return response.end(JSON.stringify(manifest));
  if (mixed && key === 'app.js') return response.end('stale copy');
  if (!Object.hasOwn(files,key)) response.statusCode = 404;
  response.end(files[key]);
});

let browser;
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  browser = await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome'});
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/tools/');
  // Simulate a second application with overlapping URL keys in this origin.
  await page.evaluate(async () => (await caches.open('other-app')).put('app.js',new Response('foreign')));
  async function install(version) {
    return page.evaluate(async version => {
      const registration = await navigator.serviceWorker.register('sw.js?v='+version,{updateViaCache:'none'});
      const worker = registration.installing || registration.waiting || registration.active;
      if (!worker.scriptURL.endsWith('='+version)) throw Error('Unexpected worker');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Installation timed out')),15000);
        function check() {
          if (!['activated','redundant'].includes(worker.state)) return;
          clearTimeout(timer);
          worker.removeEventListener('statechange',check);
          resolve(worker.state);
        }
        worker.addEventListener('statechange',check);
        check();
      });
    },version);
  }
  const read = name => page.evaluate(async name => (await fetch(name)).text(), name);
  assert.equal(await install('v1'),'activated');
  assert.equal(await read('app.js'),'v1');
  release = 'v2'; mixed = true;
  assert.equal(await install('v2'),'redundant');
  assert.equal(await read('app.js'),'v1');
  assert.equal(JSON.parse(await read('offline-manifest.json')).version,'v2');
  await page.context().setOffline(true);
  await page.reload();
  assert.equal(await read('app.js'),'v1');
  assert.equal(JSON.parse(await read('offline-manifest.json')).version,'v1');
  await page.context().setOffline(false);
  mixed = false;
  assert.equal(await install('v2'),'activated');
  assert.equal(await read('app.js'),'v2');
  assert.equal(await read('js/office-lite.js'),'office-v2');
  await page.context().setOffline(true);
  assert.equal(await read('js/office-lite.js'),'office-v2');
  const keys = await page.evaluate(() => caches.keys());
  assert.ok(keys.includes('other-app'));
  assert.equal(keys.length,2);
  console.log('PASS verified install, mixed-release rollback, scoped caches and offline recovery');
} finally {
  await browser?.close();
  server.close();
}
