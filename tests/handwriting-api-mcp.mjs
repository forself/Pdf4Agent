/** Exercise the published iframe client and the stdio MCP with real local model bytes.
 * node tests/handwriting-api-mcp.mjs [--pack ZIP] [--pdf SCAN --expect TEXT]
 * The default scan is the repository fixture. Supply handwriting to test a specific script.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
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
const pack = path.resolve(option('--pack', path.join(repo, 'dist/Pdf4Agent-handwriting.zip')));
const scan = path.resolve(option('--pdf', path.join(repo, 'tests/fixtures/advanced-scan.pdf')));
const expected = option('--expect', 'HELLO WORLD');
const compact = text => text.normalize('NFC').replace(/\s+/gu, '').toLowerCase();
function verifyPDF(file) {
  const script = 'import fitz,sys\nwith fitz.open(sys.argv[1]) as doc:\n print("\\n".join(page.get_text() for page in doc))';
  const processResult = spawnSync(process.env.PYTHON || 'python', ['-X', 'utf8', '-c', script, file], {encoding:'utf8', windowsHide:true});
  if (processResult.error) throw processResult.error;
  assert.equal(processResult.status, 0, processResult.stderr);
  assert.ok(compact(processResult.stdout).includes(compact(expected)), 'Independent PDF text extraction: ' + processResult.stdout.trim());
  return processResult.stdout.trim();
}
const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf4agent-handwriting-'));
let assets, browser, client;
try {
  const pdfName = 'scan.pdf', packName = 'model.zip';
  await Promise.all([fs.copyFile(scan, path.join(workspace, pdfName)), fs.copyFile(pack, path.join(workspace, packName))]);
  const executable = await findBrowser();
  assets = await serveAssets(repo);
  browser = await chromium.launch({executablePath:executable, headless:true});
  const ctx = await browser.newContext({serviceWorkers:'block'});
  const external = [];
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== assets.origin) {
      external.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  const page = await ctx.newPage();
  await page.goto(assets.origin + '/api/runner.html');
  await page.waitForFunction(() => !!window.pdf4agent);
  await page.evaluate(async () => {
    await window.pdf4agent.ready();
    const input = document.body.appendChild(document.createElement('input'));
    input.type = 'file'; input.multiple = true;
  });
  await page.locator('input').setInputFiles([scan, pack]);
  const pdf = await page.evaluate(async () => {
    const [scan, pack] = document.querySelector('input').files;
    const run = options => window.pdf4agent.run({tool:'ocr', files:[{name:scan.name, bytes:scan}], options:{ocrMode:'handwriting', ...options}});
    const failures = [];
    for (const options of [{}, {handwritingPack:{name:'wrong.zip', bytes:new Uint8Array([1, 2, 3])}}]) {
      try { await run(options); failures.push('unexpected success'); }
      catch (error) { failures.push(error.code); }
    }
    const result = await run({handwritingPack:{name:pack.name, bytes:pack}});
    const output = result.outputs[0];
    const text = await window.pdf4agent.run({tool:'extract-text', files:[{name:output.name, bytes:output.bytes}]});
    const reader = new FileReader();
    const encoded = new Promise((resolve, reject) => { reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(reader.error); });
    reader.readAsDataURL(new Blob([output.bytes]));
    return {encoded:await encoded, text:new TextDecoder().decode(text.outputs[0].bytes), failures};
  });
  assert.deepEqual(pdf.failures, ['VALIDATION_ERROR','ENGINE_ERROR']);
  assert.ok(compact(pdf.text).includes(compact(expected)), pdf.text);
  const apiOutput = path.join(workspace, 'api.pdf');
  await fs.writeFile(apiOutput, Buffer.from(pdf.encoded, 'base64'));
  const apiText = verifyPDF(apiOutput);
  assert.deepEqual(external, []);
  await browser.close(); browser = null;

  client = new MCPClient(workspace, ['--browser', executable]);
  const args = options => ({inputs:[{path:pdfName}], options:{ocrMode:'handwriting', ...options}});
  const list = await client.request('tools/list').promise;
  const schema = list.result.tools.find(tool => tool.name === 'pdf4agent.ocr').inputSchema.properties.options;
  assert.deepEqual(schema.properties.handwritingPack.required, ['path']);
  const missing = await client.request('tools/call', {name:'pdf4agent.ocr', arguments:args({})}).promise;
  assert.equal(missing.error.code, -32602);
  const outside = await client.call('ocr', args({handwritingPack:{path:'../model.zip'}}));
  assert.equal(outside.structuredContent.error.code, 'PATH');
  const wrong = await client.call('ocr', args({handwritingPack:{path:pdfName}}));
  assert.ok(wrong.isError);
  assert.equal(wrong.structuredContent.error.code, 'ENGINE_ERROR');
  const result = await client.call('ocr', args({handwritingPack:{path:packName}}));
  assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
  const output = result.structuredContent.outputs[0];
  const mcpText = verifyPDF(path.join(workspace, output.path));
  assert.equal(compact(mcpText), compact(apiText));
  const extracted = await client.call('extract-text', {inputs:[{path:output.path}]});
  assert.equal(extracted.isError, false, JSON.stringify(extracted.structuredContent));
  const text = await fs.readFile(path.join(workspace, extracted.structuredContent.outputs[0].path), 'utf8');
  assert.ok(compact(text).includes(compact(expected)), text);
  console.log('PASS handwriting model ZIP via browser API and stdio MCP. Verified missing/invalid packages, workspace boundary, chained text extraction and PDF readback.\n' + apiText);
} finally {
  await client?.close();
  await browser?.close();
  await assets?.close();
  await fs.rm(workspace, {recursive:true, force:true, maxRetries:3, retryDelay:150});
}
