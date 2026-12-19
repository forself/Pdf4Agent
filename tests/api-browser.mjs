/** Real Chromium -> MessageChannel -> iframe -> actual bundled engines. No mocks. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inflateRawSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {BrowserEngine} from '../mcp/browser.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'output/api',new Date().toISOString().replace(/[:.]/g,'-'));
await fs.mkdir(output,{recursive:true});
const report={suite:'41-tools-public-browser-api',started:new Date().toISOString(),transport:'iframe + MessageChannel',tools:[],checks:[],errors:[]};
const browser=new BrowserEngine({timeout:240000});
const file=async name=>({name,bytes:new Uint8Array(await fs.readFile(path.join(root,'tests/fixtures',name)))});
function zipEntries(bytes){
  let end=bytes.length-22;while(end>=Math.max(0,bytes.length-65557)&&bytes.readUInt32LE(end)!==0x06054b50)end--;
  assert.ok(end>=0,'OOXML ZIP end record');const entries=new Map();let offset=bytes.readUInt32LE(end+16);
  for(let n=0;n<bytes.readUInt16LE(end+10);n++){
    assert.equal(bytes.readUInt32LE(offset),0x02014b50);const method=bytes.readUInt16LE(offset+10),size=bytes.readUInt32LE(offset+20),length=bytes.readUInt16LE(offset+28),extra=bytes.readUInt16LE(offset+30),comment=bytes.readUInt16LE(offset+32),local=bytes.readUInt32LE(offset+42);
    const name=bytes.subarray(offset+46,offset+46+length).toString();const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28),data=bytes.subarray(start,start+size);entries.set(name,method===8?inflateRawSync(data):data);offset+=46+length+extra+comment;
  }return entries;
}
async function pdfInfo(bytes){
  await browser.upload({name:'result.pdf',bytes},'window.__apiInspect');
  return browser.evaluate(`(async()=>{const m=await import('/vendor/pdfjs/pdf.mjs');m.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';const d=await m.getDocument({data:window.__apiInspect.bytes.slice(),isEvalSupported:false,cMapUrl:'/vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/vendor/pdfjs/standard_fonts/'}).promise;try{let text=[],sizes=[],firstPageInkPixels=0;for(let n=1;n<=d.numPages;n++){const p=await d.getPage(n),v=p.getViewport({scale:1});sizes.push([v.width,v.height]);text.push((await p.getTextContent()).items.map(i=>i.str).join(' '));if(n===1){const c=document.createElement('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);const ctx=c.getContext('2d',{willReadFrequently:true});await p.render({canvasContext:ctx,viewport:v}).promise;const pixels=ctx.getImageData(0,0,c.width,c.height).data;for(let i=0;i<pixels.length;i+=4)if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<220)firstPageInkPixels++;c.width=c.height=0;}}return {pageCount:d.numPages,text,sizes,firstPageInkPixels};}finally{await d.destroy();delete window.__apiInspect;}})()`,60000);
}
async function withBlankPage(){
  const P=await vendoredPdfLib(),doc=await P.PDFDocument.create(),font=await doc.embedFont(P.StandardFonts.Helvetica);
  for(const label of ['API A',null,'API C']){const page=doc.addPage([400,500]);if(label)page.drawText(label,{x:40,y:420,size:32,font});}
  return {name:'with-blank.pdf',bytes:new Uint8Array(await doc.save())};
}
async function vendoredPdfLib(){if(!globalThis.PDFLib){const vm=await import('node:vm');globalThis.window??=globalThis;vm.runInThisContext(await fs.readFile(path.join(root,'vendor/pdf-lib.min.js'),'utf8'));}return globalThis.PDFLib;}
async function run(id,files,options={},verify){
  const start=Date.now();const result=await browser.execute({tool:id,files,options});assert.ok(result.outputs.length);
  const outputs=[];
  for(let index=0;index<result.outputs.length;index++){
    const item=result.outputs[index],bytes=Buffer.from(item.bytes);assert.ok(bytes.length>20);const saved=`${id}-${index}-${path.basename(item.name)}`;await fs.writeFile(path.join(output,saved),bytes);
    const info={name:item.name,mime:item.mime,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
    if(item.mime==='application/pdf'&&id!=='encrypt')info.pdf=await pdfInfo(bytes);
    if(item.mime.includes('openxmlformats')){const entries=zipEntries(bytes),xml=[...entries].filter(([name])=>name.endsWith('.xml')).map(([,data])=>data.toString()).join('\n');assert.ok(entries.has('[Content_Types].xml'));info.ooxml={entries:entries.size,editableText:xml.includes('REVERSE')||xml.includes('Page')||xml.includes('PAGE'),hasDocument:entries.has('word/document.xml'),hasWorkbook:entries.has('xl/workbook.xml'),hasPresentation:entries.has('ppt/presentation.xml')};assert.ok(info.ooxml.editableText,'Actual editable XML text');}
    if(item.mime==='image/png')assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    if(item.mime.startsWith('text/')){info.text=bytes.toString();assert.ok(info.text.trim().length);}
    outputs.push(info);
  }
  await verify?.(outputs,result);
  report.tools.push({id,pass:true,milliseconds:Date.now()-start,outputs,warnings:result.warnings,warningKeys:result.warningKeys});console.log('PASS',id,outputs.map(o=>o.size).join(','));return result;
}
async function check(name,callback){await callback();report.checks.push({name,pass:true});console.log('PASS',name);}
try{
  await browser.ready();const catalog=await browser.evaluate('window.pdf4agent.getCatalog()');assert.equal(catalog.tools.length,41);report.apiVersion=catalog.apiVersion;
  const source=await file('sample-three-pages.pdf'),two=await file('sample-two-pages.pdf'),png=await file('sample.png'),jpeg=await file('sample.jpg'),advanced=await file('advanced-source.pdf'),signature=await file('advanced-signature.png');
  await run('merge',[{...source,range:'3,1'},two],{},o=>assert.equal(o[0].pdf.pageCount,4));
  await run('split',[source],{splitMode:'every',every:2},o=>assert.deepEqual(o.map(x=>x.pdf.pageCount),[2,1]));
  await run('images',[png,jpeg],{},o=>assert.equal(o[0].pdf.pageCount,2));
  await run('pdf-images',[source],{range:'2',scale:1},o=>assert.equal(o.length,1));
  await run('extract',[source],{range:'3,1'},o=>assert.equal(o[0].pdf.pageCount,2));
  await run('reorder',[source],{indices:[2,0,1]},o=>assert.equal(o[0].pdf.pageCount,3));
  await run('delete',[source],{range:'2'},o=>assert.equal(o[0].pdf.pageCount,2));
  await run('rotate',[source],{range:'1',rotation:90},o=>assert.ok(o[0].pdf.sizes[0][0]>o[0].pdf.sizes[0][1]));
  await run('watermark',[source],{text:'API WATERMARK 2026',size:14,angle:0,range:'1'},o=>assert.ok(o[0].pdf.text[0].includes('API WATERMARK 2026')));
  await run('page-numbers',[source],{format:'API {page}/{total}',start:7},o=>assert.ok(o[0].pdf.text[0].includes('API 7/3')));
  const encrypted=await run('encrypt',[source],{password:'API-Secure-2026',outputName:'encrypted'});
  await run('decrypt',[{name:'encrypted.pdf',bytes:encrypted.outputs[0].bytes}],{password:'API-Secure-2026'},o=>assert.equal(o[0].pdf.pageCount,3));
  await run('compress',[advanced],{scale:1,quality:0.5},o=>assert.ok(o[0].pdf.pageCount));
  await run('crop',[advanced],{left:10,right:10,top:10,bottom:10},o=>assert.ok(o[0].pdf.sizes[0][0]<600));
  await run('edit',[advanced],{kind:'text',text:'API EDIT TEXT',x:10,y:30},o=>assert.ok(o[0].pdf.text.join(' ').includes('API EDIT TEXT')));
  await run('sign',[advanced],{signatureImage:signature});
  await run('redact-raster',[advanced],{range:'1',x:5,y:5,width:30,height:20,scale:1});
  await run('repair',[await file('advanced-missing-eof.pdf')]);
  await run('compare',[advanced,await file('advanced-changed.pdf')],{},o=>assert.ok(o[0].pdf.pageCount));
  await run('extract-text',[advanced]);
  await run('pdf-markdown',[advanced]);
  const form=await file('advanced-form.pdf'),fields=await browser.execute({inspect:true,files:[form]});assert.ok(fields.forms.length);report.formFields=fields.forms.map(f=>({name:f.name,type:f.type}));
  await run('forms',[form],{formValues:{FullName:'API FORM 2026',Accepted:true,Department:'Engineering'},flatten:true},o=>assert.ok(o[0].pdf.text.join(' ').includes('API FORM 2026')));
  await run('ocr',[await file('advanced-scan.pdf')],{language:'eng',layout:'auto',scale:1.5},o=>assert.ok(/OFFLINE\s+OCR\s+TEST/i.test(o[0].pdf.text.join(' '))&&o[0].pdf.text.join(' ').includes('2026')));
  await run('html',[await file('advanced-local.html')],{},o=>{assert.ok(o[0].pdf.pageCount);assert.ok(o[0].pdf.firstPageInkPixels>1000,'HTML must render visible content, not a blank PDF');});
  await run('scan',[png,jpeg],{},o=>assert.equal(o[0].pdf.pageCount,2));
  for(const format of ['docx','xlsx','pptx'])await run(format+'-pdf',[await file('office-sample.'+format)],{officeMode:'light'},o=>{assert.ok(o[0].pdf.pageCount>=2);assert.ok(/ORIGINAL|ALPHA|SLIDE/.test(o[0].pdf.text.join(' ')));});
  const reverse=await file('reverse-office-source.pdf');
  for(const format of ['docx','xlsx','pptx'])await run('pdf-'+format,[reverse],{range:'3,1',ocrMode:'off',language:'eng'});
  await run('redact',[advanced],{range:'1',x:5,y:5,width:30,height:20},o=>assert.ok(o[0].pdf.pageCount));
  await run('optimize',[advanced],{linearize:true},(o,r)=>{assert.equal(o[0].pdf.pageCount,1);assert.equal(r.outputs[0].report.linearized,true);});
  await run('metadata',[source],{title:'API META 2026',author:'API'},(o,r)=>{assert.equal(r.outputs[0].report.after.Title,'API META 2026');assert.equal(o[0].pdf.pageCount,3);});
  await run('sanitize',[await file('advanced-form.pdf')],{removeLinks:true},o=>assert.ok(o[0].pdf.pageCount));
  const marked=await run('bookmarks',[source],{outline:'1:API Cover; >2:API Child; 3:API End'},(o,r)=>{assert.equal(r.outputs[0].report.bookmarks,3);assert.equal(o[0].pdf.pageCount,3);});
  const attached=await run('attachments',[{name:'bookmarked.pdf',bytes:marked.outputs[0].bytes}],{attachmentMode:'add',attachmentFile:png},o=>assert.equal(o[0].pdf.pageCount,3));
  await run('attachments',[{name:'attached.pdf',bytes:attached.outputs[0].bytes}],{attachmentMode:'extract'},o=>{assert.equal(o.length,1);assert.equal(o[0].sha256,crypto.createHash('sha256').update(png.bytes).digest('hex'));});
  await run('layout',[source],{layoutMode:'nup',perSheet:4},o=>assert.equal(o[0].pdf.pageCount,1));
  await run('resize',[source],{paper:'A4'},o=>assert.ok(o[0].pdf.sizes.every(([w,h])=>Math.abs(Math.min(w,h)-595.28)<1&&Math.abs(Math.max(w,h)-841.89)<1)));
  await run('blank-pages',[await withBlankPage()],{},(o,r)=>{assert.deepEqual(r.outputs[0].report.removedPages,[2]);assert.equal(o[0].pdf.pageCount,2);});
  await run('pdfa',[source],{},(o,r)=>{assert.equal(r.outputs[0].report.selfCheck,'passed');assert.equal(o[0].pdf.pageCount,3);});
  // attachments runs twice (add, then extract), so compare the set of IDs exercised.
  await check('all 41 IDs exercised',()=>assert.deepEqual([...new Set(report.tools.map(t=>t.id))].sort(),catalog.tools.map(t=>t.id).sort()));
  await check('default fullOffice network denial before provider access',async()=>{await browser.upload(await file('office-sample.docx'),'window.__fullOfficeInput');const value=await browser.evaluate(`window.pdf4agent.run({tool:'docx-pdf',files:[window.__fullOfficeInput],options:{officeMode:'full'}}).then(()=>({unexpected:true}),e=>({code:e.code}))`);assert.equal(value.code,'NETWORK_DISABLED');});
  await check('caller Uint8Array remains attached after transferable request',async()=>{await browser.upload(source,'window.__retain');await browser.evaluate(`window.pdf4agent.run({tool:'extract',files:[window.__retain],options:{range:'1'}})`);assert.equal(await browser.evaluate('window.__retain.bytes.byteLength'),source.bytes.length);});
  await check('unknown options rejected with validation code',async()=>{const value=await browser.evaluate(`window.pdf4agent.run({tool:'merge',files:[],options:{notAnOption:true}}).then(()=>({unexpected:true}),e=>({code:e.code}))`);assert.equal(value.code,'VALIDATION_ERROR');});
  await check('abort before start and subsequent client reuse',async()=>{await browser.upload(source,'window.__cancelInput');assert.equal(await browser.evaluate(`(async()=>{const c=new AbortController();c.abort();try{await window.pdf4agent.run({tool:'extract',files:[window.__cancelInput]},{signal:c.signal});return 'unexpected';}catch(e){return e.name;}})()`),'AbortError');const next=await browser.execute({tool:'extract',files:[source],options:{range:'1'}});assert.ok(next.outputs[0].bytes.length);});
  await check('no external page, iframe or worker requests',()=>assert.deepEqual(browser.blocked,[]));
  await check('nonce fallback when secure-context randomUUID is unavailable',async()=>{assert.equal(await browser.evaluate(`(async()=>{const original=Object.getOwnPropertyDescriptor(crypto,'randomUUID');Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true});const other=new window.Pdf4AgentClient();try{await other.ready();return (await other.listTools()).length;}finally{other.dispose();if(original)Object.defineProperty(crypto,'randomUUID',original);else delete crypto.randomUUID;}})()`),41);});
  report.pass=true;
}catch(error){report.pass=false;report.errors.push({message:error.message,stack:error.stack});console.error(error);process.exitCode=1;}
finally{report.finished=new Date().toISOString();report.blockedRequests=browser.blocked;await browser.close();await fs.writeFile(path.join(root,'tests/api-verification-report.json'),JSON.stringify(report,null,2)+'\n');console.log(`${report.pass?'PASS':'FAIL'} ${new Set(report.tools.map(t=>t.id)).size}/41 API tools (${report.tools.length} runs); ${report.checks.length} checks.`);}
