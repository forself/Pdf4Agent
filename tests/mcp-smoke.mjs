/** Real stdio + installed Chromium, no SDK/Playwright/npm runtime dependency. */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {MCPClient} from './mcp-client.mjs';
import {Workspace,inside} from '../mcp/paths.mjs';
import {BrowserEngine} from '../mcp/browser.mjs';
import {pngPixels} from './mcp-png.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const workspace=await fs.mkdtemp(path.join(os.tmpdir(),'pdf4agent-mcp-test-'));
const fixtures=path.join(root,'tests/fixtures');
const cases=[];let client,driver;
const report={started:new Date().toISOString(),runtime:process.version,transport:'stdio',browser:'installed Chromium via native CDP',cases};
async function test(name,run){const start=Date.now();try{const details=await run();cases.push({name,status:'PASS',durationMs:Date.now()-start,...(details?{details}:{})});console.log(`PASS ${name}`);}catch(error){cases.push({name,status:'FAIL',durationMs:Date.now()-start,error:error.message});console.error(`FAIL ${name}: ${error.message}`);}}
const args=(...inputs)=>({inputs:inputs.map(p=>({path:p}))});
const readOutput=async result=>{assert.equal(result.isError,false,JSON.stringify(result.structuredContent));const meta=result.structuredContent.outputs[0];const bytes=await fs.readFile(path.join(workspace,meta.path));assert.equal(bytes.length,meta.size);assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);return {bytes,meta};};
const inspect=async relative=>{const r=await client.call('inspect',{input:relative});assert.equal(r.isError,false,JSON.stringify(r));return r.structuredContent;};
// The 2026-07-28 schema requires both fields; strict clients reject a result without them.
const cacheHints=result=>{assert(Number.isSafeInteger(result.ttlMs)&&result.ttlMs>=0);assert(['public','private'].includes(result.cacheScope));};
const pageCount=info=>info.pageCount??info.pages?.length??info.numPages;
try{
  for(const name of ['sample-three-pages.pdf','sample-two-pages.pdf','advanced-scan.pdf','broken.pdf','advanced-form.pdf','sample.png','advanced-signature.png','office-sample.docx','reverse-office-source.pdf','advanced-local.html'])await fs.copyFile(path.join(fixtures,name),path.join(workspace,name));
  client=new MCPClient(workspace);
  await test('modern discovery without initialize',async()=>{const r=await client.request('server/discover').promise;assert.equal(r.result.resultType,'complete');assert(r.result.supportedVersions.includes('2026-07-28'));cacheHints(r.result);assert.equal(r.result._meta['io.modelcontextprotocol/serverInfo'].name,'Pdf4Agent');return {supportedVersions:r.result.supportedVersions};});
  await test('complete generated tool catalog and local schemas',async()=>{const r=await client.request('tools/list').promise;assert(!r.error,JSON.stringify(r.error));cacheHints(r.result);const catalog=JSON.parse(await fs.readFile(path.join(root,'api/catalog.json'),'utf8'));assert.equal(r.result.tools.length,catalog.tools.length+catalog.operations.length+2);for(const t of [...catalog.tools,...catalog.operations])assert(r.result.tools.some(s=>s.name===`pdf4agent.${t.id}`));const image=r.result.tools.find(t=>t.name==='pdf4agent.watermark');assert(image.inputSchema.properties.options.properties.watermarkImage.properties.path);assert.equal(r.result.tools.find(t=>t.name==='pdf4agent.docx-pdf').inputSchema.properties.options.properties.officeMode.enum.join(','),'light');return {count:r.result.tools.length};});
  await test('protocol version and required metadata errors',async()=>{const version=await client.request('ping',{_meta:{'io.modelcontextprotocol/protocolVersion':'1900-01-01'}}).promise;assert.equal(version.error.code,-32022);const missing=await client.request('ping',{},false).promise;assert.equal(missing.error.code,-32602);const method=await client.request('does/not/exist').promise;assert.equal(method.error.code,-32601);const invalid=await client.request('tools/call',{name:'pdf4agent.reorder',arguments:args('sample-three-pages.pdf')}).promise;assert.equal(invalid.error.code,-32602);});
  await test('legacy initialize and initialized notification',async()=>{const r=await client.request('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Legacy-verifier',version:'1'}},false).promise;assert.equal(r.result.protocolVersion,'2025-11-25');assert(!r.result.resultType);client.notify('notifications/initialized',{});assert((await client.request('tools/list',{},false).promise).result.tools.length>30);});
  await test('UTF-8 framing, parse errors, invalid batches and modern metadata isolation',async()=>{
    const start=client.messages.length;
    client.child.stdin.write('{bad}\n[]\n');client.child.stdin.write(Buffer.from([255,10]));
    const frame=Buffer.from(JSON.stringify({jsonrpc:'2.0',id:'split-utf8',method:'ping',params:{_meta:{...client.meta(),'io.modelcontextprotocol/clientInfo':{name:'繁體中文',version:'1'}}}})+'\n');
    const split=frame.indexOf(Buffer.from('繁'))+1;client.child.stdin.write(frame.subarray(0,split));client.child.stdin.write(frame.subarray(split));
    const deadline=Date.now()+10000;while(!client.messages.some(m=>m.id==='split-utf8')&&Date.now()<deadline)await delay(10);
    assert.equal(client.messages.find(m=>m.id==='split-utf8')?.result.resultType,'complete');
    const errors=client.messages.slice(start).filter(m=>m.error);assert.equal(errors.filter(m=>m.error.code===-32700).length,2);assert.equal(errors.filter(m=>m.error.code===-32600).length,1);
    const partial=await client.request('ping',{_meta:{'io.modelcontextprotocol/clientCapabilities':{}}},false).promise;assert.equal(partial.error.code,-32602);
    const modernInitialize=await client.request('initialize',{protocolVersion:'2026-07-28'}).promise;assert.equal(modernInitialize.error.code,-32601);
  });
  await test('workspace traversal, absolute paths, hardlinks and symlinks blocked',async()=>{
    for(const p of ['../secret.pdf',path.join(workspace,'sample-three-pages.pdf'),'sub/../../secret.pdf']){const r=await client.call('inspect',{input:p});assert.equal(r.isError,true);}
    await fs.link(path.join(workspace,'sample-three-pages.pdf'),path.join(workspace,'hardlink.pdf'));assert.equal((await client.call('inspect',{input:'hardlink.pdf'})).isError,true);await fs.unlink(path.join(workspace,'hardlink.pdf'));
    const target=await fs.mkdtemp(path.join(os.tmpdir(),'pdf4agent-link-target-'));await fs.copyFile(path.join(fixtures,'sample-two-pages.pdf'),path.join(target,'outside.pdf'));
    try{await fs.symlink(target,path.join(workspace,'escape'),process.platform==='win32'?'junction':'dir');assert.equal((await client.call('inspect',{input:'escape/outside.pdf'})).isError,true);}finally{await fs.unlink(path.join(workspace,'escape')).catch(()=>{});await fs.rm(target,{recursive:true,force:true});}
  });
  await test('real browser inspect including form schema',async()=>{const info=await inspect('advanced-form.pdf');assert.equal(pageCount(info),1);assert(JSON.stringify(info).includes('FullName'));return info;});
  await test('merge actual PDFs and inspect five output pages',async()=>{const r=await client.call('merge',args('sample-three-pages.pdf','sample-two-pages.pdf'));const {bytes,meta}=await readOutput(r);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');const info=await inspect(meta.path);assert.equal(pageCount(info),5);return {output:meta,pages:pageCount(info)};});
  await test('per-input range and reorder preserve selected actual pages',async()=>{const merged=await client.call('merge',{inputs:[{path:'sample-three-pages.pdf',range:'2-3'},{path:'sample-two-pages.pdf',range:'2'}]});const {meta}=await readOutput(merged);assert.equal(pageCount(await inspect(meta.path)),3);const reordered=await client.call('reorder',{...args(meta.path),options:{indices:[2,0,1]}});const {meta:ordered}=await readOutput(reordered);assert.equal(pageCount(await inspect(ordered.path)),3);const text=await readOutput(await client.call('extract-text',args(ordered.path)));const content=text.bytes.toString();assert.match(content,/B2/);assert.match(content,/A2/);assert.match(content,/A3/);assert(content.indexOf('B2')<content.indexOf('A2')&&content.indexOf('A2')<content.indexOf('A3'));return {output:ordered};});
  await test('image attachment, PNG to PDF and actual output rendering',async()=>{const marked=await readOutput(await client.call('watermark',{...args('sample-three-pages.pdf'),options:{watermarkType:'image',watermarkImage:{path:'advanced-signature.png'},opacity:1}}));const rendered=await readOutput(await client.call('pdf-images',{...args(marked.meta.path),options:{range:'1',format:'png',scale:1}}));assert.deepEqual(Array.from(rendered.bytes.subarray(0,8)),[137,80,78,71,13,10,26,10]);const pngPdf=await readOutput(await client.call('images',args('sample.png')));assert.equal(pageCount(await inspect(pngPdf.meta.path)),1);return {rendered:rendered.meta};});
  await test('HTML conversion in API iframe has visible rendered document pixels',async()=>{const html=await readOutput(await client.call('html',args('advanced-local.html')));assert.equal(pageCount(await inspect(html.meta.path)),1);const png=await readOutput(await client.call('pdf-images',{...args(html.meta.path),options:{range:'1',format:'png',scale:1}}));const pixels=pngPixels(png.bytes);assert(pixels.darkPixels>1000,`HTML result is blank: ${JSON.stringify(pixels)}`);return {output:html.meta,rendered:png.meta,...pixels};});
  await test('encryption, wrong password and successful decryption',async()=>{const encrypted=await readOutput(await client.call('encrypt',{...args('sample-two-pages.pdf'),options:{password:'MCP-local-test-安全'}}));const wrong=await client.call('decrypt',{...args(encrypted.meta.path),options:{password:'wrong'}});assert.equal(wrong.isError,true);const decrypted=await readOutput(await client.call('decrypt',{...args(encrypted.meta.path),options:{password:'MCP-local-test-安全'}}));assert.equal(pageCount(await inspect(decrypted.meta.path)),2);return {encrypted:encrypted.meta,decrypted:decrypted.meta};});
  await test('offline lightweight DOCX input and editable PDF-to-DOCX output',async()=>{const source=await readOutput(await client.call('docx-pdf',{...args('office-sample.docx'),options:{officeMode:'light'}}));assert.equal(pageCount(await inspect(source.meta.path)),2);const docx=await readOutput(await client.call('pdf-docx',{...args('reverse-office-source.pdf'),options:{range:'1-2',ocrMode:'off'}}));assert.equal(docx.bytes.subarray(0,2).toString(),'PK');return {output:docx.meta};});
  await test('malformed files, out-of-range pages, invalid options and missing paths',async()=>{for(const [tool,input] of [['extract',{...args('sample-two-pages.pdf'),options:{range:'999'}}],['merge',args('broken.pdf')],['inspect',{input:'missing.pdf'}]])assert.equal((await client.call(tool,input)).isError,true);const invalid=await client.request('tools/call',{name:'pdf4agent.rotate',arguments:{...args('sample-two-pages.pdf'),options:{rotation:'not-a-number'}}}).promise;assert.equal(invalid.error.code,-32602);const full=await client.request('tools/call',{name:'pdf4agent.docx-pdf',arguments:{...args('office-sample.docx'),options:{officeMode:'full'}}}).promise;assert.equal(full.error.code,-32602);});
  await test('genuine scan OCR produces searchable text using local worker/model',async()=>{const r=await client.call('ocr',{...args('advanced-scan.pdf'),options:{language:'eng',scale:1.5,layout:'block'}},{_meta:{progressToken:'scan-1'}});const {meta}=await readOutput(r);const text=await readOutput(await client.call('extract-text',args(meta.path)));assert.match(text.bytes.toString(),/OFFLINE OCR TEST/);assert.match(text.bytes.toString(),/2026/);const notes=client.notifications.filter(n=>n.params?.progressToken==='scan-1');assert(notes.length>0);for(let i=1;i<notes.length;i++)assert(notes[i].params.progress>notes[i-1].params.progress);return {output:meta,progressMessages:notes.length,text:text.bytes.toString().trim()};});
  await test('cancel active OCR: no response/output and reusable frontend client',async()=>{const before=(await fs.readdir(workspace)).filter(n=>n.startsWith('pdf4agent-output-')).length;let active,cancelled=false,received;client.onNotification=packet=>{if(packet.params?.progressToken==='cancel-active'&&!cancelled){cancelled=true;client.notify('notifications/cancelled',{requestId:active.id,reason:'Verification cancellation'});}};active=client.request('tools/call',{name:'pdf4agent.ocr',arguments:{...args('advanced-scan.pdf'),options:{language:'eng',scale:2}},_meta:{progressToken:'cancel-active'}},true,120000);active.promise.then(r=>{received=r;});const deadline=Date.now()+40000;while(!cancelled&&!received&&Date.now()<deadline)await delay(20);assert(cancelled,JSON.stringify(received)||'No OCR progress before timeout.');client.onNotification=null;const info=await inspect('sample-two-pages.pdf');assert.equal(pageCount(info),2);await delay(300);assert(!client.messages.some(m=>m.id===active.id));assert.equal((await fs.readdir(workspace)).filter(n=>n.startsWith('pdf4agent-output-')).length,before);const p=client.pending.get(active.id);if(p){clearTimeout(p.timer);client.pending.delete(active.id);}return {cancelledRequest:active.id};});
  await test('all outputs unique, original inputs unchanged, pure JSON stdout',async()=>{const a=await readOutput(await client.call('extract',{...args('sample-two-pages.pdf'),options:{range:'1',outputName:'same'}}));const b=await readOutput(await client.call('extract',{...args('sample-two-pages.pdf'),options:{range:'1',outputName:'same'}}));assert.notEqual(a.meta.path,b.meta.path);assert.deepEqual(await fs.readFile(path.join(workspace,'sample-two-pages.pdf')),await fs.readFile(path.join(fixtures,'sample-two-pages.pdf')));assert.deepEqual(client.invalid,[]);assert.equal(client.stderr,'');return {first:a.meta.path,second:b.meta.path};});
  await client.close();
  await test('closed stdin and termination signals stop the server and remove its browser profile',async()=>{
    // Windows cannot deliver these signals to a Node child; there the client closes stdin.
    const details={};
    for(const how of process.platform==='win32'?['stdin']:['stdin','SIGINT','SIGTERM'])for(const started of [false,true]){
      const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'pdf4agent-mcp-exit-'));
      const other=new MCPClient(workspace,[],{TMPDIR:temporary,TEMP:temporary,TMP:temporary});
      try{
        await other.request('ping').promise;
        const profiles=async()=>(await fs.readdir(temporary)).filter(n=>n.startsWith('pdf4agent-browser-')).length;
        if(started){assert.equal((await other.call('inspect',{input:'sample-two-pages.pdf'})).isError,false);assert.equal(await profiles(),1);}
        const exited=new Promise(resolve=>other.child.once('exit',(code,signal)=>resolve({code,signal}))),start=Date.now();
        if(how==='stdin')other.child.stdin.end();else other.child.kill(how);
        const result=await Promise.race([exited,delay(8000)]);
        assert.deepEqual(result,{code:0,signal:null},`${how} did not stop the server`);
        assert.equal(await profiles(),0,`${how} left the browser profile behind`);
        details[`${how}${started?' with browser':''}`]=Date.now()-start;
      }finally{if(other.exitCode===undefined)other.child.kill('SIGKILL');await fs.rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
    }
    return {exitMs:details};
  });
  await test('browser external network blocked in page and worker; static server confines assets',async()=>{
    driver=new BrowserEngine();await driver.ready();
    const page=await driver.evaluate(`fetch('https://example.com/mcp-verification').then(()=>false,()=>true)`);assert.equal(page,true);
    const worker=await driver.evaluate(`new Promise(resolve=>{const worker=new Worker(URL.createObjectURL(new Blob(["fetch('https://example.com/mcp-worker').then(()=>postMessage(false),()=>postMessage(true))"],{type:'text/javascript'})));worker.onmessage=e=>{worker.terminate();resolve(e.data);};worker.onerror=()=>resolve(true);setTimeout(()=>{worker.terminate();resolve(false);},8000);})`);assert.equal(worker,true);
    const exposed=await fetch(`${driver.assets.origin}/mcp/server.mjs`);assert.equal(exposed.status,404);
    const result={blockedRequests:driver.blocked.filter(s=>s.includes('mcp-'))};assert(result.blockedRequests.length>=1);return result;
  });
}finally{
  await client?.close();await driver?.close();
  report.finished=new Date().toISOString();report.passed=cases.filter(c=>c.status==='PASS').length;report.failed=cases.filter(c=>c.status==='FAIL').length;
  // Keep actual products alongside the portable report for byte-level review.
  const artifact=path.join(root,'output/mcp/latest');
  if(path.dirname(artifact)===path.join(root,'output/mcp'))await fs.rm(artifact,{recursive:true,force:true});
  await fs.mkdir(artifact,{recursive:true});
  for(const name of await fs.readdir(workspace))if(name.startsWith('pdf4agent-output-'))await fs.cp(path.join(workspace,name),path.join(artifact,name),{recursive:true,errorOnExist:true,force:false});
  await fs.writeFile(path.join(root,'tests/mcp-verification-report.json'),`${JSON.stringify(report,null,2)}\n`);
  if(path.dirname(workspace)===path.resolve(os.tmpdir())&&path.basename(workspace).startsWith('pdf4agent-mcp-test-')&&inside(os.tmpdir(),workspace))await fs.rm(workspace,{recursive:true,force:true});
}
if(report.failed)process.exitCode=1;
