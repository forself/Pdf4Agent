import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import JSZip from 'jszip';

const base=new URL(process.argv[2] || 'https://forself.github.io/Pdf4Agent/');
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
    const catalog=await (await fetch(new URL('api/catalog.json',base))).json();
    const {default:Client}=await import(new URL('api/client.js',base).href);
    const client=new Client({initializationTimeoutMs:100000});
    try {
      const tools=await client.listTools(),file={name:'source.pdf',bytes:Uint8Array.from(data)};
      const info=await client.inspectPdf(file);
      const {outputs}=await client.run({tool:'pdf-docx',files:[file],options:{range:'1',ocrMode:'off'}});
      return {catalog:catalog.tools.length,tools:tools.length,count:info.pageCount,name:outputs[0].name,bytes:Array.from(new Uint8Array(outputs[0].bytes))};
    }finally{client.dispose();}
  },{base:base.href,data:[...source]});
  assert.equal(result.catalog,31);assert.equal(result.tools,31);assert.ok(result.count>=3,JSON.stringify({count:result.count}));assert.match(result.name,/\.docx$/i);
  const zip=await JSZip.loadAsync(Uint8Array.from(result.bytes));
  assert.match(await zip.file('word/document.xml').async('string'),/R1 ORIGINAL PAGE/);
  assert.deepEqual(unexpected,[]);
  console.log('PASS cross-origin catalog, 31 API tools, PDF inspection ('+result.count+' pages), editable DOCX with source text; static GET only: '+base.href);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
