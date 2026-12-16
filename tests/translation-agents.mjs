// node tests/translation-agents.mjs — requires the separate dist/Pdf4Agent-translation.zip.
// Both transports run the real offline engines and read back the bilingual PDF text.
import assert from 'node:assert/strict';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument} from 'pdf-lib';
import {chromium} from 'playwright';
import {normalizeOptions} from '../api/catalog.js';
import {findBrowser} from '../mcp/browser.mjs';
import {serveAssets} from '../mcp/static.mjs';
import {MCPClient} from './mcp-client.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const workspace=await mkdtemp(path.join(tmpdir(),'pdf4agent-translation-'));
const local=name=>path.join(workspace,name);
const pack='Pdf4Agent-translation.zip', pdf='input.pdf', bad='bad.zip';
const sentence='今天的天氣很好。';
const pair={source:'zh-Hant',target:'ja'};
let client,assets,caller,browser;

async function prepare(){
  const doc=await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font=await doc.embedFont(await readFile(path.join(root,'fonts/NotoSansTC-Regular.otf')),{subset:true});
  doc.addPage().drawText(sentence,{x:54,y:730,size:20,font});
  await writeFile(local(pdf),await doc.save());
  await writeFile(local(bad),'Invalid ZIP');
  await copyFile(path.join(root,'dist',pack),local(pack));
}

function checkTranslation(json,bilingual,warnings){
  assert.equal(json.source,pair.source);
  assert.equal(json.target,pair.target);
  assert.equal(json.pages.length,1);
  const page=json.pages[0];
  assert.equal(page.page,1);
  assert.equal(page.ocr,false);
  assert.equal(page.source,sentence);
  assert.match(page.pivot,/weather/i);
  assert.match(page.translation,/天気/);
  assert.match(page.translation,/\p{Script=Hiragana}/u);
  assert.ok(warnings.some(w=>/English/.test(w)));
  const compact=text=>text.replace(/\s/g,'');
  for(const value of [sentence,page.translation])assert.ok(compact(bilingual).includes(compact(value)),bilingual);
}

async function browserApi(){
  assets=await serveAssets(root);
  const module=await readFile(path.join(root,'api/client.js'));
  caller=createServer((req,res)=>{
    if(req.url==='/client.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(module);
    if(req.url!=='/')return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><link rel="icon" href="data:,"><input type="file" multiple>');
  });
  await new Promise((resolve,reject)=>{caller.once('error',reject);caller.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+caller.address().port;
  browser=await chromium.launch({executablePath:await findBrowser()});
  const context=await browser.newContext({serviceWorkers:'block'});
  const blocked=[];
  await context.route(/^https?:/,route=>{
    const req=route.request();
    if(req.method()==='GET'&&[origin,assets.origin].includes(new URL(req.url()).origin))return route.continue();
    blocked.push(req.url());return route.abort();
  });
  const page=await context.newPage();
  await page.goto(origin);
  await page.locator('input').setInputFiles([pdf,pack].map(local));
  const result=await page.evaluate(async({hostUrl,pair})=>{
    const {Pdf4AgentClient}=await import('./client.js');
    const api=new Pdf4AgentClient({hostUrl});
    try{
      const {operations}=await api.getCatalog();
      const schema=operations.find(op=>op.id==='translate').optionsSchema;
      const [file,bytes]=document.querySelector('input').files;
      const files=[{name:file.name,bytes:file}],translationPack={name:bytes.name,bytes};
      const events=[];
      const run=options=>api.run({tool:'translate',files,options:{...pair,translationPack,...options}},
        {onProgress:event=>events.push(event.phase)});
      async function rejected(options){
        try{await run(options);return 'NOT_REJECTED';}catch(e){return e.code;}
      }
      const invalid=[
        await rejected({target:pair.source}),
        await rejected({translationPack:{name:bytes.name,bytes:new Uint8Array(2)}}),
        await rejected({translationPack:{name:bytes.name,bytes:new Blob([bytes,bytes])}}),
        await rejected({translationPack:{name:bytes.name,bytes:new Blob(['bad!',bytes.slice(4)])}})
      ];
      const json=await run({format:'json'});
      const translated=await run({});
      const text=await api.run({tool:'extract-text',files:[{name:'translated.pdf',bytes:translated.outputs[0].bytes}]});
      const decode=r=>new TextDecoder().decode(r.outputs[0].bytes);
      return {required:schema.properties.translationPack.required,events,invalid,
        types:[json,translated].map(r=>r.outputs[0].mime),
        json:JSON.parse(decode(json)),bilingual:decode(text),warnings:translated.warnings};
    }finally{api.dispose();}
  },{pair,hostUrl:assets.origin+'/api/host.html'});
  assert.deepEqual(blocked,[]);
  assert.deepEqual(result.required,['name','bytes']);
  assert.deepEqual(result.types,['application/json','application/pdf']);
  assert.deepEqual(result.invalid,['VALIDATION_ERROR','VALIDATION_ERROR','RESOURCE_LIMIT','VALIDATION_ERROR']);
  for(const phase of ['verify','translating','done'])assert.ok(result.events.includes(phase),phase);
  checkTranslation(result.json,result.bilingual,result.warnings);
  console.log('PASS cross-origin translation, model bounds and integrity, progress, pivot JSON and bilingual PDF readback');
  return result.json;
}

async function stdio(expected){
  client=new MCPClient(workspace);
  const listing=await client.request('tools/list').promise;
  const schema=listing.result.tools.find(t=>t.name==='pdf4agent.translate').inputSchema;
  assert.deepEqual(schema.properties.options.properties.translationPack.required,['path']);
  const run=(model,options={})=>client.call('translate',{inputs:[{path:pdf}],options:{...pair,translationPack:{path:model},...options}});
  await assert.rejects(run(pack,{source:pair.target}),/-32602/);
  for(const [model,code] of [['../escape.zip','PATH'],[bad,'VALIDATION_ERROR']]){
    const result=await run(model);
    assert.equal(result.isError,true);
    assert.equal(result.structuredContent.error.code,code);
  }
  function output(result,mime){
    assert.equal(result.isError,false,JSON.stringify(result.structuredContent.error));
    const [file]=result.structuredContent.outputs;
    assert.equal(file.mime.split(';')[0],mime);
    return file.path;
  }
  const json=JSON.parse(await readFile(local(output(await run(pack,{format:'json'}),'application/json')),'utf8'));
  assert.deepEqual(json,expected);
  const translated=await run(pack);
  const text=await client.call('extract-text',{inputs:[{path:output(translated,'application/pdf')}]});
  const readback=await readFile(local(output(text,'text/plain')),'utf8');
  checkTranslation(json,readback,translated.structuredContent.warnings);
  const plain=await run(pack,{format:'txt',bilingual:false});
  assert.equal(await readFile(local(output(plain,'text/plain')),'utf8'),json.pages[0].translation);
  console.log('PASS MCP translation, workspace path and invalid pack rejection, pivot JSON, bilingual PDF readback and translation-only TXT');
}

try{
  for(const source of ['zh-Hant','ja','en'])for(const target of ['zh-Hant','ja','en']){
    const options={source,target,translationPack:{name:pack,bytes:new Blob(['placeholder'])}};
    if(source===target)assert.throws(()=>normalizeOptions('translate',options),{code:'VALIDATION_ERROR'});
    else assert.deepEqual(normalizeOptions('translate',options),{...options,ocr:true,bilingual:true,format:'pdf'});
  }
  await prepare();
  const result=await browserApi();
  await browser.close();browser=undefined;
  await stdio(result);
}finally{
  await browser?.close();
  caller?.close();
  await assets?.close();
  await client?.close();
  await rm(workspace,{recursive:true,force:true});
}
