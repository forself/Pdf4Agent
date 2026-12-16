/** Exercise the published iframe client and the stdio MCP with real local model bytes.
 * node tests/handwriting-api-mcp.mjs [--mode handwriting|glm] [--pack ZIP] [--pdf SCAN --expect TEXT]
 * The default scan is the repository fixture. Supply handwriting to test a specific script.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findBrowser } from '../mcp/browser.mjs';
import { serveAssets } from '../mcp/static.mjs';
import { MCPClient } from './mcp-client.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  assert.ok(process.argv[index + 1] && !process.argv[index + 1].startsWith('--'), 'Missing value for ' + name);
  return process.argv[index + 1];
}
const mode = option('--mode','handwriting');
assert.ok(['handwriting','glm'].includes(mode));
const modelKey = mode === 'glm' ? 'glmPack' : 'handwritingPack';
const pack = path.resolve(option('--pack',path.join(repo,'dist',mode === 'glm' ? 'Pdf4Agent-glm-ocr.zip' : 'Pdf4Agent-handwriting.zip')));
const scan = path.resolve(option('--pdf', path.join(repo, 'tests/fixtures/advanced-scan.pdf')));
const expected = option('--expect', 'HELLO WORLD');
const rawExpected = option('--expect-raw');
if (rawExpected) assert.equal(mode,'handwriting');
const compact = text => text.normalize('NFC').replace(/\s+/gu, '').toLowerCase();
function verifyPDF(file, target=expected) {
  const script = 'import fitz,sys\nwith fitz.open(sys.argv[1]) as doc:\n print("\\n".join(page.get_text() for page in doc))';
  const processResult = spawnSync(process.env.PYTHON || 'python', ['-X', 'utf8', '-c', script, file], {encoding:'utf8', windowsHide:true});
  if (processResult.error) throw processResult.error;
  assert.equal(processResult.status, 0, processResult.stderr);
  assert.ok(!processResult.stdout.includes('\u0000'),'The searchable PDF contains an unmapped glyph.');
  assert.ok(compact(processResult.stdout).includes(compact(target)), 'Independent PDF text extraction: ' + processResult.stdout.trim());
  return processResult.stdout.trim();
}
const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf4agent-handwriting-'));
let assets, browser, client, caller;
try {
  const pdfName = 'scan.pdf', packName = 'model.zip';
  await Promise.all([fs.copyFile(scan, path.join(workspace, pdfName)), fs.copyFile(pack, path.join(workspace, packName))]);
  const executable = await findBrowser();
  assets = await serveAssets(repo);
  // A separate origin uses its own static client and the provider's processing iframe.
  caller=http.createServer(async(req,res)=>{
    if(req.url==='/client.js'){
      res.setHeader('Content-Type','text/javascript');
      return res.end(await fs.readFile(path.join(repo,'api/client.js')));
    }
    if(req.url!=='/')return res.writeHead(404).end();
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><html><head><link rel="icon" href="data:,"></head><body></body></html>');
  });
  await new Promise((resolve,reject)=>{caller.once('error',reject);caller.listen(0,'127.0.0.1',resolve);});
  const callerOrigin='http://127.0.0.1:'+caller.address().port;
  browser = await chromium.launch({executablePath:executable, headless:true});
  const ctx = await browser.newContext({serviceWorkers:'block'});
  const external = [];
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['http:', 'https:'].includes(url.protocol) && ![assets.origin,callerOrigin].includes(url.origin)) {
      external.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  const page = await ctx.newPage();
  await page.goto(callerOrigin);
  await page.evaluate(async hostUrl => {
    const {Pdf4AgentClient} = await import('./client.js');
    window.pdf4agent = new Pdf4AgentClient({hostUrl});
    await window.pdf4agent.ready();
    const input = document.body.appendChild(document.createElement('input'));
    input.type = 'file'; input.multiple = true;
  },assets.origin + '/api/host.html');
  await page.locator('input').setInputFiles([scan, pack]);
  const pdf = await page.evaluate(async ({mode,modelKey}) => {
    const [scan, pack] = document.querySelector('input').files;
    const run = options => window.pdf4agent.run({tool:'ocr', files:[{name:scan.name, bytes:scan}], options:{ocrMode:mode, ...options}});
    const failures = [];
    for (const options of [{}, {[modelKey]:{name:'wrong.zip', bytes:new Blob([new Uint8Array([1,2,3])])}}]) {
      try { await run(options); failures.push('unexpected success'); }
      catch (error) { failures.push(error.code); }
    }
    if(mode==='glm'){
      try {
        await window.pdf4agent.run({tool:'extract-text', files:[{name:'oversized.pdf',bytes:pack}]});
        failures.push('unexpected success');
      } catch(error) { failures.push(error.code); }
      try { await run({[modelKey]:{name:'wrong.zip',bytes:new Uint8Array([1])}}); failures.push('unexpected success'); }
      catch(error) { failures.push(error.code); }
    }
    const result = await run({[modelKey]:{name:pack.name, bytes:pack}});
    const output = result.outputs[0];
    const text = await window.pdf4agent.run({tool:'extract-text', files:[{name:output.name, bytes:output.bytes}]});
    const reader = new FileReader();
    const encoded = new Promise((resolve, reject) => { reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(reader.error); });
    reader.readAsDataURL(new Blob([output.bytes]));
    return {encoded:await encoded, text:new TextDecoder().decode(text.outputs[0].bytes), failures};
  },{mode,modelKey});
  assert.deepEqual(pdf.failures, ['VALIDATION_ERROR','ENGINE_ERROR', ...(mode==='glm'?['RESOURCE_LIMIT','VALIDATION_ERROR']:[])]);
  assert.ok(!pdf.text.includes('\u0000'),'PDF.js extracted an unmapped glyph.');
  assert.ok(compact(pdf.text).includes(compact(expected)), pdf.text);
  const apiOutput = path.join(workspace, 'api.pdf');
  await fs.writeFile(apiOutput, Buffer.from(pdf.encoded, 'base64'));
  const apiText = verifyPDF(apiOutput);
  let rawText;
  if (rawExpected) {
    rawText = await page.evaluate(async () => {
      const [scan,pack]=document.querySelector('input').files;
      const result=await window.pdf4agent.run({tool:'ocr',files:[{name:scan.name,bytes:scan}],
        options:{ocrMode:'handwriting',smartCorrection:false,handwritingPack:{name:pack.name,bytes:pack}}});
      const [pdf]=result.outputs;
      const text=await window.pdf4agent.run({tool:'extract-text',files:[{name:pdf.name,bytes:pdf.bytes}]});
      return new TextDecoder().decode(text.outputs[0].bytes);
    });
    assert.equal(compact(rawText),compact(rawExpected));
    assert.notEqual(compact(rawText),compact(apiText));
  }
  const browserVersion=browser.version();
  assert.deepEqual(external, []);
  await browser.close(); browser = null;

  client = new MCPClient(workspace, ['--browser', executable]);
  const args = options => ({inputs:[{path:pdfName}], options:{ocrMode:mode, ...options}});
  const list = await client.request('tools/list').promise;
  const schema = list.result.tools.find(tool => tool.name === 'pdf4agent.ocr').inputSchema.properties.options;
  assert.equal(schema.properties.smartCorrection.type,'boolean');
  assert.equal(schema.properties.smartCorrection.default,true);
  assert.deepEqual(schema.properties[modelKey].required, ['path']);
  const missing = await client.request('tools/call', {name:'pdf4agent.ocr', arguments:args({})}).promise;
  assert.equal(missing.error.code, -32602);
  const outside = await client.call('ocr', args({[modelKey]:{path:'../model.zip'}}));
  assert.equal(outside.structuredContent.error.code, 'PATH');
  const wrong = await client.call('ocr', args({[modelKey]:{path:pdfName}}));
  assert.ok(wrong.isError);
  assert.equal(wrong.structuredContent.error.code, 'ENGINE_ERROR');
  if(mode==='glm'){
    const ordinary = await client.call('extract-text',{inputs:[{path:packName}]});
    assert.equal(ordinary.structuredContent.error.code,'LIMIT');
  }
  const result = await client.call('ocr', args({[modelKey]:{path:packName}}));
  assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
  const output = result.structuredContent.outputs[0];
  const mcpText = verifyPDF(path.join(workspace, output.path));
  assert.equal(compact(mcpText), compact(apiText));
  if (rawExpected) {
    const raw = await client.call('ocr',args({handwritingPack:{path:packName},smartCorrection:false}));
    assert.equal(raw.isError,false);
    const file = path.join(workspace, raw.structuredContent.outputs[0].path);
    assert.equal(compact(verifyPDF(file,rawExpected)),compact(rawText));
  }
  const extracted = await client.call('extract-text', {inputs:[{path:output.path}]});
  assert.equal(extracted.isError, false, JSON.stringify(extracted.structuredContent));
  const text = await fs.readFile(path.join(workspace, extracted.structuredContent.outputs[0].path), 'utf8');
  assert.ok(compact(text).includes(compact(expected)), text);
  if(process.argv.includes('--record')){
    const sha256=async filename=>{
      const digest=createHash('sha256');
      for await(const chunk of createReadStream(filename))digest.update(chunk);
      return digest.digest('hex');
    };
    const report={
      suite:mode+'-api-mcp',pass:true,browser:browserVersion,
      pack:{bytes:(await fs.stat(pack)).size,sha256:await sha256(pack)}, inputSHA256:await sha256(scan),
      api:{crossOrigin:true,externalRequests:external.length,checked:'File attachment, missing and wrong model, PDF.js and PyMuPDF readback'},
      mcp:{checked:'Workspace path, missing and wrong model, traversal refusal, chained extraction and PyMuPDF readback'},
      ...(mode==='glm'?{ordinaryLimitsChecked:true,modelRequiresFileOrBlob:true}:{}),
      ...(rawExpected ? {rawText,smartCorrectionRoundTrip:true} : {}),
      extractedText:apiText,apiAndMcpExtractionMatch:true
    };
    await fs.writeFile(path.join(repo,'tests',mode+'-api-mcp-report.json'),JSON.stringify(report,null,2)+'\n');
  }
  console.log('PASS ' + mode + ' model ZIP via browser API and stdio MCP. Verified missing/invalid packages, workspace boundary, chained text extraction and PDF readback.\n' + apiText);
} finally {
  await client?.close();
  await browser?.close();
  if(caller) await new Promise(resolve=>caller.close(resolve));
  await assets?.close();
  await fs.rm(workspace, {recursive:true, force:true, maxRetries:3, retryDelay:150});
}
