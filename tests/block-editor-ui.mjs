// node tests/block-editor-ui.mjs [chrome|msedge] [extracted directory or HTTPS URL]
import {auditBricks} from './bricks-runtime.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {chromium} from 'playwright';
import {downloadBytes} from './translation-download.mjs';

const channel=process.argv[2]||'chrome';
const target=process.argv[3]||fileURLToPath(new URL('../',import.meta.url));
const hosted=target.startsWith('https://');
const original='Original heading to replace',updated='新標題 2026 PDF';
const subtitle='Keep this subtitle',other='Untouched second page';
const blue=[18,91,166],orange=[218,81,25];

async function fixture(page){
  const [first,second]=await page.evaluate(colors=>colors.map(rgb=>{
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    c.width=148;c.height=98;
    ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(0,0,148,98);
    ctx.fillStyle='white';ctx.fillRect(14,14,50,4);
    return c.toDataURL('image/png').split(',')[1];
  }),[blue,orange]);
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  const shared=await pdf.embedPng(Buffer.from(first,'base64'));
  // One embedded image is drawn twice here and shared by another page.
  const a=pdf.addPage([420,540]),b=pdf.addPage([420,540]);
  a.drawText(original,{x:42,y:465,font,size:22});
  a.drawText(subtitle,{x:42,y:400,font,size:16});
  a.drawImage(shared,{x:42,y:195,width:148,height:98});
  a.drawImage(shared,{x:230,y:195,width:148,height:98});
  b.drawText(other,{x:42,y:465,font,size:22});
  b.drawImage(shared,{x:42,y:195,width:148,height:98});
  return {input:Buffer.from(await pdf.save()),replacement:Buffer.from(second,'base64')};
}

// Check the actual rendered preview, including the other occurrence beside
// the edited image. Preview scale can vary according to screen size.
function samplePreview(){
  const img=document.getElementById('resultPreviewImg');
  const c=document.createElement('canvas'),ctx=c.getContext('2d');
  c.width=420;c.height=540;
  ctx.drawImage(img,0,0,420,540);
  return [116,304].map(x=>Array.from(ctx.getImageData(x,296,1,1).data.slice(0,3)));
}

async function inspectDownload({source,output}){
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const sourcePDF=bytes(source),editedPDF=bytes(output);
  const doc=await PDFTools.renderDocument(editedPDF);
  try{
    const text=[];
    for(let i=1;i<=doc.numPages;i++){
      const items=await (await doc.getPage(i)).getTextContent();
      text.push(items.items.map(item=>item.str).join('').replace(/\s/g,''));
    }
    const first=await PDFTools.thumbnail(editedPDF,0,1);
    const second=await PDFTools.thumbnail(editedPDF,1,1);
    const img=new Image();img.src=first.url;await img.decode();
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    c.width=420;c.height=540;ctx.drawImage(img,0,0);
    const colors=[116,304].map(x=>Array.from(ctx.getImageData(x,296,1,1).data.slice(0,3)));
    // A hidden text layer alone would satisfy extraction. The replacement
    // must paint in the title area and erase the old, much longer ending.
    const ink=(x,w)=>ctx.getImageData(x,43,w,54).data.filter((v,i)=>i%4===0&&v<160).length;
    const headingInk=ink(38,186),remainingTail=ink(244,102);
    const untouched=second.url===(await PDFTools.thumbnail(sourcePDF,1,1)).url;
    const preview=document.getElementById('resultPreviewImg');
    const scale=preview.naturalWidth/420;
    const samePreview=preview.src===(scale===1?first:await PDFTools.thumbnail(editedPDF,0,scale)).url;
    return {text,colors,untouched,samePreview,headingInk,remainingTail};
  }finally{await doc.destroy();}
}

async function test(browser,url,width,offline=false,sensitive=false){
  const touch=width<600,tag=(offline?'offline':hosted?'HTTPS':'HTTP')+' '+width+(sensitive?' sensitive':'');
  const context=await browser.newContext({viewport:{width,height:touch?844:1000},isMobile:touch,
    hasTouch:touch,offline,acceptDownloads:true,serviceWorkers:'block',locale:'zh-TW'});
  const page=await context.newPage(),issues=[];
  page.setDefaultTimeout(40000);page.setDefaultNavigationTimeout(90000);
  const loc=s=>page.locator(s);
  const press=s=>touch?loc(s).first().tap():loc(s).first().click();
  const block=kind=>'#blockStage [data-block-kind="'+kind+'"]';
  async function layout(){
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#workspace,.upload-panel,.settings-panel,#previewPanel')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className));
    assert.deepEqual(overflow,[]);
  }
  async function checkEdits(count,leftColor){
    await page.waitForFunction(n=>{
      const img=document.getElementById('resultPreviewImg');
      return document.querySelectorAll('#blockStage [data-block-edited=true]').length===n&&
        img.complete&&img.naturalWidth&&!img.classList.contains('hidden')&&!document.getElementById('runBtn').disabled;
    },count);
    await page.waitForFunction(async()=> (await pdfToolboxDiagnostics()).previewReady);
    assert.deepEqual(await page.evaluate(samplePreview),[leftColor,blue]);
    await layout();
  }
  let active=false;
  try{
    page.on('pageerror',e=>issues.push(e.message));
    page.on('websocket',()=>issues.push('WebSocket'));
    await context.route(/^https?:/,route=>{
      const r=route.request();
      if(!offline&&r.method()==='GET'&&r.url().startsWith(url))return route.continue();
      if(!hosted||active)issues.push(r.method());
      return route.abort();
    });
    const response=await page.goto(url);
    if(hosted)assert.ok(response.ok(),'Site returned '+response.status());
    if(sensitive)await loc('html[data-privacy-gate=open]').waitFor();
    await press('#toolGrid [data-tool=edit]');active=true;
    await page.locator('#workspace').waitFor();
    const before=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
    const {input,replacement}=await fixture(page);
    await press('#blockMode');
    assert.ok(await loc('#blockMode').evaluate(el=>!!el.closest('[data-bricks-mounted=BasicButton]')));
    await loc('#fileInput').setInputFiles({name:'blocks.pdf',mimeType:'application/pdf',buffer:input});
    await loc(block('image')).nth(1).waitFor();
    assert.equal(await loc(block('text')).count(),2);
    assert.equal(await loc(block('image')).count(),2);
    await press(block('text'));
    await loc('#blockText').waitFor();
    const textControls=await auditBricks(page,'text block');
    assert.ok(textControls.types.ColorPicker>=1 && textControls.types.Disclosure>=1);
    assert.equal(await loc('#blockText').inputValue(),original);
    await layout();
    await loc('#blockText').fill(updated);
    await press('#blockApply');await checkEdits(1,blue);

    await press(block('image'));
    await auditBricks(page,'image block');
    await loc('#blockImage').setInputFiles({name:'orange.png',mimeType:'image/png',buffer:replacement});
    await layout();
    await press('#blockApply');await checkEdits(2,orange);
    await press('#blockUndo');await checkEdits(1,blue);
    await press('#blockRedo');await checkEdits(2,orange);

    if(!touch){
      // Unapplied edits may never leak into the current export.
      await press(block('text'));
      assert.equal(await loc('#blockText').inputValue(),updated);
      await loc('#blockText').fill('');
      await press('#blockApply');
      assert.ok((await loc('#blockError').textContent()).trim());
      assert.ok(await loc('#runBtn').isDisabled());
      await press('#blockCancel');await checkEdits(2,orange);

      // Removing a reused image affects just the selected occurrence.
      await press(block('image'));
      await press('#blockDelete');await checkEdits(1,[255,255,255]);
      assert.equal(await loc(block('image')).count(),1);
      await press('#blockUndo');await checkEdits(2,orange);
      await press('#previewNextBtn');
      await page.waitForFunction(()=>document.querySelectorAll('#blockStage [data-block-kind]').length===2&&
        !document.getElementById('previewPrevBtn').disabled);
      await press(block('text'));
      assert.equal(await loc('#blockText').inputValue(),other);
      await press('#blockCancel');await press('#previewPrevBtn');
      await checkEdits(2,orange);
      console.log('PASS',channel,tag,'invalid input, cancel, image delete, undo and navigation');
    }

    const preview=await page.evaluate(()=>pdfToolboxDiagnostics());
    await press('#runBtn');
    const [download]=await Promise.all([page.waitForEvent('download'),press('#resultList [data-save]')]);
    const data=await downloadBytes(download);
    if(!sensitive)assert.equal(createHash('sha256').update(data).digest('hex'),preview.previewResults[0].sha256);
    const pdf=await PDFDocument.load(data);
    assert.equal(pdf.getPageCount(),2);
    const result=await page.evaluate(inspectDownload,{source:input.toString('base64'),output:data.toString('base64')});
    const clean=s=>s.replace(/\s/g,'');
    assert.ok(result.text[0].includes(clean(updated)),result.text[0]);
    assert.ok(result.text[0].includes(clean(subtitle)),result.text[0]);
    assert.ok(!result.text[0].includes(clean(original)),result.text[0]);
    assert.equal(result.text[1],clean(other));
    assert.ok(result.headingInk>70,'Replacement text is not visible');
    assert.equal(result.remainingTail,0,'Original heading is still painted');
    assert.deepEqual(result.colors,[orange,blue]);
    assert.ok(result.untouched,'Unedited page changed');
    assert.ok(result.samePreview,'Preview and downloaded PDF disagree');

    await press('#clearBtn');
    assert.equal(await loc('#blockStage [data-block-kind]').count(),0);
    assert.equal(await loc('#resultList [data-save]').count(),0);
    await press('#backBtn');
    assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    console.log('PASS',channel,tag,'text, shared image, undo/redo, preview, PDF text/pixels, second page, reset and privacy');
  }catch(error){
    console.error(channel,tag,issues,await loc('#status,#previewStatus,#blockStatus,#blockError').allTextContents().catch(()=>[]));
    throw error;
  }finally{await context.close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,target,channel==='chrome'?390:1440);
  else{
    const root=path.resolve(target);
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    const file=pathToFileURL(path.join(root,'index.html')).href;
    const runs=await Promise.allSettled([test(browser,url,1440),test(browser,file,390,true),test(browser,file+'?sensitive=1',320,true,true)]);
    for(const run of runs)if(run.status==='rejected')throw run.reason;
  }
}finally{server?.kill();await browser.close();}
