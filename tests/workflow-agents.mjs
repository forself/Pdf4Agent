/** Browser-to-iframe and stdio round-trip on the same batch with real local files.
 * node tests/workflow-agents.mjs [--handwriting] [--record]
 * Needs Python's standard zipfile module. --handwriting also needs the PP pack
 * in dist/ and the pangchisang-sector form crop per handwriting-corpus.md.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {PDFDocument} from 'pdf-lib';
import {MCPClient} from './mcp-client.mjs';
import {findBrowser} from '../mcp/browser.mjs';
import {serveAssets} from '../mcp/static.mjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
process.chdir(repo);
const handwriting=process.argv.includes('--handwriting');
const workspace=await mkdtemp(path.join(os.tmpdir(),'pdf4agent-flow-'));
const local=name=>path.join(workspace,name);
const names=['one.pdf','broken.pdf','two.pdf'];
const plan={version:1,steps:[
  {type:'extract',format:'all'},
  {type:'split',pages:1},
  {type:'rename',pattern:'{field:Case}-{part}'},
  {type:'folder',pattern:'案件'}
]};
const ppPlan={version:1,steps:[{type:'ocr',ocrMode:'handwriting'},{type:'rename',pattern:'{firstLine}'}]};
const regionPlan={version:1,steps:[
  {type:'extract',format:'json',template:{version:1,mode:'regions',fields:[
    {name:'Trailing',type:'text',page:2,x:.02,y:.15,width:.88,height:.45,after:'SECOND'}
  ]}},
  {type:'rename',pattern:'{field:Trailing}'}
]};
const badPlan={version:1,steps:[{type:'folder',pattern:'../bad'}]};
const expected=['案件/A-1.pdf','案件/A-2.pdf','案件/B-1.pdf','案件/B-2.pdf','data.json','data.csv','data.xlsx'];

async function fixture(name,value) {
  const doc=await PDFDocument.create();
  const first=doc.addPage();
  doc.addPage().drawText('SECOND PAGE',{x:48,y:520,size:32});
  const field=doc.getForm().createTextField('Case');
  field.setText(value);field.addToPage(first);
  await writeFile(local(name),await doc.save());
}
async function verifyRegion(bytes) {
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files),['PAGE.pdf','data.json']);
  assert.equal((await PDFDocument.load(await zip.file('PAGE.pdf').async('uint8array'))).getPageCount(),2);
  assert.deepEqual(JSON.parse(await zip.file('data.json').async('string')),[{Trailing:'PAGE'}]);
}
async function verify(filename,pp=false) {
  const result=spawnSync(process.env.PYTHON||'python',['-X','utf8','-c',
    'import sys,json,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as archive:\n assert archive.testzip() is None\n print(json.dumps(archive.namelist()))',filename],
    {encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  const entries=pp?['設計.pdf']:expected;
  assert.deepEqual(JSON.parse(result.stdout),entries);
  const zip=await JSZip.loadAsync(await readFile(filename),{checkCRC32:true});
  for (const entry of entries.filter(name=>name.endsWith('.pdf'))) {
    assert.equal((await PDFDocument.load(await zip.file(entry).async('uint8array'))).getPageCount(),1);
  }
  if (!pp) {
    assert.deepEqual(JSON.parse(await zip.file('data.json').async('string')),[{Case:'A'},{Case:'B'}]);
    assert.equal((await zip.file('data.csv').async('string')).trim(),'"Case"\r\n"A"\r\n"B"');
    const book=await JSZip.loadAsync(await zip.file('data.xlsx').async('uint8array'));
    const xml=await book.file('xl/worksheets/sheet1.xml').async('string');
    for (const value of ['Case','A','B']) assert.ok(xml.includes('>'+value+'<'));
  }
}
let assets,caller,browser,client;
try {
  await fixture(names[0],'A');
  await writeFile(local(names[1]),'%PDF-1.7\ninvalid');
  await fixture(names[2],'B');
  if (handwriting) {
    await copyFile('output/handwriting-corpus/pangchisang-sector.pdf',local('scan.pdf'));
    await copyFile('dist/Pdf4Agent-handwriting.zip',local('model.zip'));
    await writeFile(local('rules.json'),JSON.stringify({kind:'pdf4agent-personal-dictionary',version:1,
      entries:[{from:'社',to:'師',left:'設',right:'',count:2}]}));
  }
  const executable=await findBrowser();
  assets=await serveAssets(repo);
  caller=createServer(async(req,res)=>{
    if (req.url==='/client.js') {
      res.setHeader('Content-Type','text/javascript');
      return res.end(await readFile('api/client.js'));
    }
    if (req.url!=='/') return res.writeHead(404).end();
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><link rel="icon" href="data:,"><input type="file" multiple>');
  });
  await new Promise((resolve,reject)=>{
    caller.once('error',reject);caller.listen(0,'127.0.0.1',resolve);
  });
  const origin='http://127.0.0.1:'+caller.address().port;
  browser=await chromium.launch({executablePath:executable});
  const context=await browser.newContext({serviceWorkers:'block'});
  const external=[];
  await context.route(/^https?:/,route=>{
    const request=route.request();
    if (request.method()==='GET'&&[origin,assets.origin].includes(new URL(request.url()).origin)) return route.continue();
    external.push(request.url());return route.abort();
  });
  const page=await context.newPage();
  await page.goto(origin);
  const apiInputs=handwriting?[...names,'scan.pdf','model.zip','rules.json']:names;
  await page.locator('input').setInputFiles(apiInputs.map(local));
  const api=await page.evaluate(async ({hostUrl,plan,badPlan,ppPlan,regionPlan,handwriting})=>{
    const {Pdf4AgentClient}=await import('./client.js');
    const client=new Pdf4AgentClient({hostUrl});
    const catalog=await client.getCatalog();
    const [one,broken,two,scan,pack,rules]=document.querySelector('input').files;
    const files=[one,broken,two].map(item=>({name:item.name,bytes:item}));
    const run=(plan,extra={},opts={})=>client.run({tool:'workflow',files,options:{plan,...extra}},opts);
    const rejected=async action=>{
      try {await action();return 'NOT_REJECTED';} catch (error) {return error.code;}
    };
    const controller=new AbortController();
    const codes=[
      await rejected(()=>run(badPlan)),
      await rejected(()=>run(ppPlan)),
      await rejected(()=>run(plan,{}, {signal:controller.signal,onProgress:()=>controller.abort()}))
    ];
    const events=[];
    const result=await run(plan,{}, {onProgress:event=>events.push(event.phase)});
    const binary=async result=>{
      const output=result.outputs[0];
      if (result.outputs.length!==1||output.mime!=='application/zip') throw Error('Expected one ZIP');
      const reader=new FileReader();
      return new Promise((resolve,reject)=>{
        reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(new Blob([output.bytes]));
      });
    };
    const region=await binary(await client.run({tool:'workflow',files:[files[0]],options:{plan:regionPlan}}));
    let pp;
    if (handwriting) pp=await binary(await client.run({tool:'workflow',files:[{name:scan.name,bytes:scan}],
      options:{plan:ppPlan,handwritingPack:{name:pack.name,bytes:pack}}}));
    let personal;
    if (handwriting) {
      const custom=bytes=>client.run({tool:'workflow',files:[{name:scan.name,bytes:scan}],options:{plan:ppPlan,
        handwritingPack:{name:pack.name,bytes:pack},dictionaryFile:{name:rules.name,bytes}}});
      if (await rejected(()=>custom(new Blob(['{}'])))!=='VALIDATION_ERROR') throw Error('Expected bad dictionary rejection');
      personal=await binary(await custom(rules));
    }
    client.dispose();
    return {declared:catalog.operations?.some(op=>op.id==='workflow'),codes,entries:result.entries,
      errors:result.errors,warnings:result.warnings,events,zip:await binary(result),region,pp,personal};
  },{hostUrl:assets.origin+'/api/host.html',plan,ppPlan,badPlan,regionPlan,handwriting});
  assert.ok(api.declared);
  assert.deepEqual(api.codes,['VALIDATION_ERROR','VALIDATION_ERROR','ABORTED']);
  assert.deepEqual(api.entries,expected);
  assert.equal(api.errors.length,1);
  assert.equal(api.errors[0].index,1);
  assert.ok(api.warnings.some(s=>s.includes(names[1])));
  for (const phase of [...plan.steps.map(step=>step.type),'zip']) assert.ok(api.events.includes(phase));
  await writeFile(local('api.zip'),Buffer.from(api.zip,'base64'));
  await verify(local('api.zip'));
  await verifyRegion(Buffer.from(api.region,'base64'));
  if (handwriting) {
    await writeFile(local('api-pp.zip'),Buffer.from(api.pp,'base64'));
    await verify(local('api-pp.zip'),true);
    assert.ok((await JSZip.loadAsync(Buffer.from(api.personal,'base64'))).file('設師.pdf'));
  }
  assert.deepEqual(external,[]);
  const version=browser.version();
  await browser.close();browser=null;
  console.log('PASS cross-origin plan, cancellation, retry, mixed input, PDFs and all exported tables.');

  client=new MCPClient(workspace,['--browser',executable]);
  const list=await client.request('tools/list').promise;
  const schema=list.result.tools.find(t=>t.name==='pdf4agent.workflow').inputSchema;
  assert.ok(schema.properties.options.properties.plan);
  const inputs=names.map(path=>({path}));
  const args=plan=>({inputs,options:{plan}});
  const invalid=await client.request('tools/call',{name:'pdf4agent.workflow',arguments:args({version:1,steps:[{type:'bad'}]})}).promise;
  assert.equal(invalid.error.code,-32602);
  const escaped=await client.call('workflow',{inputs:[{path:'../outside.pdf'}],options:{plan}});
  assert.equal(escaped.structuredContent.error.code,'PATH');
  const unsafe=await client.call('workflow',args(badPlan));
  assert.equal(unsafe.isError,true);
  const mcp=await client.call('workflow',args(plan),{_meta:{progressToken:'workflow'}});
  assert.equal(mcp.isError,false,JSON.stringify(mcp.structuredContent.error));
  assert.ok(mcp.structuredContent.warnings.some(s=>s.includes(names[1])));
  assert.equal(mcp.structuredContent.outputs.length,1);
  assert.ok(client.notifications.some(n=>n.params.progressToken==='workflow'));
  await verify(local(mcp.structuredContent.outputs[0].path));
  const region=await client.call('workflow',{inputs:[inputs[0]],options:{plan:regionPlan}});
  assert.equal(region.isError,false,JSON.stringify(region.structuredContent.error));
  await verifyRegion(await readFile(local(region.structuredContent.outputs[0].path)));
  if (handwriting) {
    const pp=await client.call('workflow',{inputs:[{path:'scan.pdf'}],options:{plan:ppPlan,handwritingPack:{path:'model.zip'}}});
    assert.equal(pp.isError,false,JSON.stringify(pp.structuredContent.error));
    await verify(local(pp.structuredContent.outputs[0].path),true);
    const personal=await client.call('workflow',{inputs:[{path:'scan.pdf'}],options:{
      plan:ppPlan,handwritingPack:{path:'model.zip'},dictionaryFile:{path:'rules.json'}}});
    assert.equal(personal.isError,false);
    assert.ok((await JSZip.loadAsync(await readFile(local(personal.structuredContent.outputs[0].path)))).file('設師.pdf'));
  }
  console.log('PASS MCP workflow schema, progress, workspace policy and identical ZIP contents.');
  if (process.argv.includes('--record')) {
    const report={version:JSON.parse(await readFile('package.json')).version,browser:version,
      suite:'workflow-agents',pass:true,externalRequests:external.length,handwriting,explicitDictionary:handwriting,regionAfterLabelAndRename:true,
      batch:{inputs:3,partialFailure:1,pdfs:4,formats:['json','csv','xlsx'],zipReadback:['JSZip','Python zipfile']},
      api:{crossOrigin:true,discovery:true,unsafePlanRejected:true,missingModelRejected:true,cancelledThenRetried:true,progress:true},
      mcp:{discovery:true,invalidStepRejected:true,unsafePlanRejected:true,escapedPathRejected:true,progress:true}};
    await writeFile('tests/workflow-agents-report.json',JSON.stringify(report,null,2)+'\n');
  }
} finally {
  await browser?.close();
  await client?.close();
  if(caller) await new Promise(resolve=>caller.close(resolve));
  await assets?.close();
  if(path.dirname(workspace)===path.resolve(os.tmpdir()) && path.basename(workspace).startsWith('pdf4agent-flow-')) {
    await rm(workspace,{recursive:true,force:true,maxRetries:4,retryDelay:150});
  }
}
