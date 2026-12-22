import {chromium} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {downloadBytes} from './translation-download.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const base=path.resolve(process.argv[2]||'.');
await mkdir('output/pdf',{recursive:true});
const browser=await chromium.launch({channel:process.argv[3]||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
for(const width of [1440,390]){
 const touch=width<500;
 const ctx=await browser.newContext({offline:true,hasTouch:touch,isMobile:touch,viewport:{width,height:touch?844:1000},locale:'zh-TW'});
 const p=await ctx.newPage(),l=s=>p.locator(s),press=s=>touch?l(s).first().tap():l(s).first().click();
 const cdp=touch?await ctx.newCDPSession(p):null;
 p.setDefaultTimeout(42000);
 const ready=n=>p.waitForFunction(n=>document.querySelectorAll('#blockStage [data-block-edited=true]').length===n&&!document.getElementById('runBtn').disabled,n);
 const drag=async(x1,y1,x2,y2)=>{
  if(cdp){
   for(let i=0;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:x1+(x2-x1)*i/8,y:y1+(y2-y1)*i/8}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
   await p.mouse.move(x1,y1);await p.mouse.down();await p.mouse.move(x2,y2,{steps:10});await p.mouse.up();
  }
 };
 try{
  await p.goto(pathToFileURL(path.join(base,'index.html')).href);
  await press('[data-tool=edit]');await press('#blockMode');
  const png=Buffer.from(await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=800;c.height=800;
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,800,800);x.font='bold 56px Arial';x.fillStyle='#003163';x.fillText('Original scan',90,185);x.fillText('Keep me',90,590);
    return c.toDataURL().split(',')[1];
  }),'base64');
  const doc=await PDFDocument.create(),page=doc.addPage([400,400]);
  page.drawImage(await doc.embedPng(png),{x:0,y:0,width:400,height:400});
  const b=doc.addPage([400,400]);b.drawText('Unchanged',{x:24,y:220});
  await l('#fileInput').setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())});
  await l('[data-block-kind=image]').waitFor();await press('#blockArea');
  await l('#blockStage').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const box=await l('#blockStage').boundingBox();
  await drag(box.x+.08*box.width,box.y+.12*box.height,box.x+.8*box.width,box.y+.3*box.height);
  await l('#blockText').waitFor();await l('#blockText').fill('手動置換');
  assert.equal(await l('#blockInspector .block-warning').isVisible(),true);
  await press('#blockApply');await ready(1);
  assert.ok((await l('#resultWarnings').textContent()).includes('1'));
  await press('#runBtn');
  const [download]=await Promise.all([p.waitForEvent('download'),press('#resultList [data-save]')]);
  const data=await downloadBytes(download);await writeFile('output/pdf/blocks-scan-'+width+'.pdf',data);
  const text=await p.evaluate(async b64=>{
    const doc=await PDFTools.renderDocument(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)));
    try{
      const result=[];
      for(let n=1;n<=doc.numPages;n++){
        const items=await (await doc.getPage(n)).getTextContent();
        result.push(items.items.map(i=>i.str).join('').replaceAll(' ',''));
      }
      return result;
    }finally{await doc.destroy()}
  },data.toString('base64'));
  assert.deepEqual(text,['手動置換','Unchanged']);
  await press('[data-block-kind=text]');await l('.block-placement summary').click();
  const y=await l('#blockY').inputValue();await l('#blockY').fill('145');await press('#blockApply');await ready(1);
  await press('[data-block-kind=text]');await l('.block-placement summary').click();
  assert.equal(await l('#blockY').inputValue(),'145');await press('#blockCancel');
  await press('#blockUndo');await ready(1);await press('[data-block-kind=text]');await l('.block-placement summary').click();
  assert.equal(await l('#blockY').inputValue(),y);await press('#blockCancel');
  console.log('PASS',width,'select manual scan, warning, searchable replacement, position and undo');
 }catch(e){
  console.log(await l('#blockStatus,#status,#blockError,#previewStatus,#resultWarnings').allTextContents());
  await p.screenshot({path:'output/pdf/blocks-scan-error-'+width+'.png'});throw e;
 }finally{await ctx.close()}
}
}finally{await browser.close()}
