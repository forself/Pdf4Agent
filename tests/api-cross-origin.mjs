/** A parent with worker-src/style-src 'none' uses its own copy of the client. */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {BrowserEngine} from '../mcp/browser.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const report={suite:'cross-origin-iframe-parent-CSP',checks:[],started:new Date().toISOString()};
const provider=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe'],windowsHide:true});
const origin=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('Provider server startup timeout')),10000);provider.stdout.on('data',data=>{text+=data;const match=text.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});provider.once('error',reject);provider.once('exit',code=>reject(Error('Provider server exited '+code)));});
const parent=http.createServer(async(req,res)=>{
  try{
    if(req.url==='/client.js'){res.setHeader('Content-Type','text/javascript');res.end(await fs.readFile(path.join(root,'api/client.js')));return;}
    if(req.url==='/parent.js'){res.setHeader('Content-Type','text/javascript');res.end(`import {Pdf4AgentClient} from './client.js';window.violations=[];addEventListener('securitypolicyviolation',e=>violations.push(e.effectiveDirective));window.pdf4agent=new Pdf4AgentClient({hostUrl:${JSON.stringify(origin+'/api/host.html')}});window.pdf4agentReady=pdf4agent.ready();try{const w=new Worker('/blocked-worker.js');w.onerror=e=>e.preventDefault();}catch(e){window.workerError=e.name;}`);return;}
    if(req.url!=='/'){res.writeHead(404).end();return;}
    res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self'; frame-src ${origin}; worker-src 'none'; style-src 'none'; connect-src 'self'; img-src data:; base-uri 'none'`);res.end('<!doctype html><html><head><link rel="icon" href="data:,"><script type="module" src="/parent.js"></script></head><body>Strict parent CSP</body></html>');
  }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>parent.listen(0,'127.0.0.1',resolve));
const parentOrigin='http://127.0.0.1:'+parent.address().port,browser=new BrowserEngine();
const original=browser.event.bind(browser);
browser.event=async packet=>{
  if(packet.method==='Fetch.requestPaused'){
    try{if([origin,parentOrigin].includes(new URL(packet.params.request.url).origin)){await browser.cdp.send('Fetch.continueRequest',{requestId:packet.params.requestId},packet.sessionId).catch(()=>{});return;}}catch{}
  }return original(packet);
};
async function check(name,fn){await fn();report.checks.push({name,pass:true});console.log('PASS',name);}
try{
  await browser.ready();await browser.cdp.send('Page.navigate',{url:parentOrigin+'/'},browser.session);let ready=false;
  for(let n=0;n<100&&!ready;n++){ready=await browser.evaluate('typeof window.pdf4agent?.ready==="function"').catch(()=>false);if(!ready)await new Promise(resolve=>setTimeout(resolve,100));}
  await browser.evaluate('window.pdf4agent.ready()',30000);
  await check('cross-origin host initialization',async()=>assert.equal(await browser.evaluate('(new URL(document.querySelector("iframe").src)).origin'),origin));
  await check('ordinary parent has no isolation requirement for core tools',async()=>assert.equal(await browser.evaluate('window.crossOriginIsolated'),false));
  await check('strict worker-src none actually blocks a parent worker',async()=>assert.ok(await browser.evaluate('window.violations.includes("worker-src")||!!window.workerError')));
  const source={name:'sample.pdf',bytes:new Uint8Array(await fs.readFile(path.join(root,'tests/fixtures/sample-three-pages.pdf')))};
  await check('QPDF worker encryption succeeds inside cross-origin host',async()=>{const result=await browser.execute({tool:'encrypt',files:[source],options:{password:'Cross-Origin-2026'}});assert.ok(result.outputs[0].bytes.length>1000);});
  await check('local OCR worker+WASM succeeds despite parent worker ban',async()=>{const bytes=new Uint8Array(await fs.readFile(path.join(root,'tests/fixtures/advanced-scan.pdf')));const result=await browser.execute({tool:'ocr',files:[{name:'scan.pdf',bytes}],options:{language:'eng'}});assert.ok(result.outputs[0].bytes.length>10000);});
  await check('HTML rendering has nonempty page image under parent style-src none',async()=>{const bytes=new Uint8Array(await fs.readFile(path.join(root,'tests/fixtures/advanced-local.html')));const result=await browser.execute({tool:'html',files:[{name:'local.html',bytes}]});assert.ok(result.outputs[0].bytes.length>3000);});
  await check('no parent style-src violations from iframe placement',async()=>assert.ok(!(await browser.evaluate('window.violations')).some(v=>v.startsWith('style-src'))));
  await check('no unexpected external requests',async()=>assert.deepEqual(browser.blocked,[]));
  report.pass=true;
}catch(error){report.pass=false;report.error={message:error.message,stack:error.stack};process.exitCode=1;console.error(error);}
finally{await browser.close();await new Promise(resolve=>parent.close(resolve));provider.kill();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'tests/api-cross-origin-report.json'),JSON.stringify(report,null,2)+'\n');console.log(`${report.pass?'PASS':'FAIL'} cross-origin CSP ${report.checks.length} checks.`);}
