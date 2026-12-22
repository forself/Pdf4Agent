import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {deploymentProfile} from '../api/deployment-profile.js';
import {catalogFor,resolveProfile} from '../api/tiers.js';

const base=new URL(process.argv[2] || 'https://forself.github.io/Pdf4Agent/');
const local=JSON.parse(await readFile(new URL('../api/catalog.json',import.meta.url),'utf8'));
const profile=resolveProfile(deploymentProfile);
const ids=tools=>tools.map(tool=>tool.id).sort();
const expected=ids(catalogFor(local,profile).tools);
assert.equal(new Set(expected).size,expected.length,'Duplicate tool IDs in local catalog');
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Independent API caller</title>');});
server.listen(0,'127.0.0.1');await once(server,'listening');
const caller='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome'});
  const context=await browser.newContext({serviceWorkers:'block'});
  const unexpected=[];
  await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url());
    if(['http:','https:'].includes(url.protocol) && (!['GET','HEAD','OPTIONS'].includes(request.method()) || ![caller,base.origin].includes(url.origin))){
      unexpected.push({origin:url.origin,method:request.method()});return route.abort();
    }
    return route.continue();
  });
  const page=await context.newPage();await page.goto(caller);
  const source=await readFile(new URL('./fixtures/reverse-office-source.pdf',import.meta.url));
  const result=await page.evaluate(async({base,data})=>{
    const response=await fetch(new URL('api/catalog.json',base));
    if(!response.ok)throw Error('Catalog returned HTTP '+response.status);
    const catalog=await response.json();
    const {default:Client}=await import(new URL('api/client.js',base).href);
    const client=new Client({initializationTimeoutMs:100000});
    try {
      const capabilities=await client.capabilities();
      const tools=await client.listTools(),file={name:'source.pdf',bytes:Uint8Array.from(data)};
      const info=await client.inspectPdf(file);
      const {outputs}=await client.run({tool:'pdf-docx',files:[file],options:{range:'1',ocrMode:'off'}});
      return {catalog:catalog.tools.map(t=>t.id).sort(),tools:tools.map(t=>t.id).sort(),capabilities,
        count:info.pageCount,name:outputs[0].name,bytes:Array.from(new Uint8Array(outputs[0].bytes))};
    }finally{client.dispose();}
  },{base:base.href,data:[...source]});
  assert.deepEqual(result.catalog,ids(local.tools),'Hosted catalog differs from api/catalog.json');
  assert.deepEqual(result.tools,expected,'Runtime tools differ from the local deployment profile');
  assert.equal(result.capabilities.toolCount,expected.length);
  assert.equal(result.capabilities.tier,profile.tier);
  assert.equal(result.capabilities.apiVersion,local.apiVersion);
  assert.equal(result.capabilities.protocolVersion,local.protocolVersion);
  assert.ok(result.count>=3,JSON.stringify({count:result.count}));assert.match(result.name,/\.docx$/i);
  const zip=await JSZip.loadAsync(Uint8Array.from(result.bytes));
  assert.match(await zip.file('word/document.xml').async('string'),/R1 ORIGINAL PAGE/);
  assert.deepEqual(unexpected,[]);
  console.log('PASS cross-origin catalog, '+result.tools.length+' API tools at tier '+profile.tier+', PDF inspection ('+result.count+' pages), editable DOCX with source text; static GET only: '+base.href);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
