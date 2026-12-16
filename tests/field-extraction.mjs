/** Synthetic form and scan tests. Run with node tests/field-extraction.mjs.
 * The test page uses the installed vendor scripts and isolated local browser.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {validateTemplate,exportRows} from '../js/field-extraction.js';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const dir='output/playwright/field-extraction';
await mkdir(dir,{recursive:true});
const region={name:'Value',page:1,type:'text',x:.1,y:.1,width:.7,height:.12};
const spec={version:1,mode:'regions',fields:[region]};
for (const invalid of [{...spec,version:2},{...spec,ocr:'other'},{...spec,fields:[region,region]},
  {mode:'acroform',version:1,fields:[region]},{...spec,extra:'ignored'},
  ...[{name:'__proto__'},{name:'constructor'},{name:'   '},{name:'bad\nline'}, {page:0},{page:.5},
    {x:-.1},{width:1},{height:0},{y:Infinity},{type:'password'},{unknown:true},
    {after:/Code/},{after:'a'.repeat(81)},{after:'bad\n'}]
    .map(changes=>({...spec,fields:[{...region,...changes}]}))]) {
  assert.throws(()=>validateTemplate(invalid),e=>e.code==='VALIDATION_ERROR');
}
assert.equal(validateTemplate().mode,'acroform');
assert.equal(validateTemplate(spec).fields[0].x,.1);

globalThis.JSZip=JSZip;
const rows=[{'=unsafe':'=SUM(1,2)',中文:'逗,號"\n次行',號碼:'0930123456',金額:-12.5,勾選:true},
  {中文:'\t@escape',後加:'+1',備註:'  -123'}];
const decoder=new TextDecoder();
assert.deepEqual(JSON.parse(decoder.decode(await exportRows(rows,'json'))),rows);
const csv=decoder.decode(await exportRows(rows,'csv'));
assert.ok(csv.includes("'=unsafe") && csv.includes("'=SUM(1,2)") && csv.includes("'\t@escape") &&
  csv.includes("'+1") && csv.includes("'  -123") && csv.includes('逗,號""\n次行'));
assert.match(csv,/\r\n/);
const spreadsheet=await exportRows(rows,'xlsx');
await writeFile(dir+'/fields.xlsx',spreadsheet);
const workbook=await JSZip.loadAsync(spreadsheet);
const xml=await workbook.file('xl/worksheets/sheet1.xml').async('string');
assert.doesNotMatch(xml,/<f(?:\s|>)/);
assert.ok(xml.includes('=SUM(1,2)') && xml.includes('0930123456') && xml.includes('逗,號') && xml.includes('<v>-12.5</v>'));
await assert.rejects(exportRows([{v:'a'.repeat(32768)}],'xlsx'));
await assert.rejects(exportRows(rows,'html'));
console.log('PASS validation, typed JSON, CSV quoting, XLSX literal cells and injection guards.');

const server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:'0'},windowsHide:true});
let browser;
try {
  const [started]=await once(server.stdout,'data');
  const origin=started.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome'});
  const context=await browser.newContext({viewport:{width:880,height:975},hasTouch:true,locale:'zh-TW'});
  const page=await context.newPage(),errors=[],outside=[];
  await context.route(/^https?:/,route=>{
    const url=new URL(route.request().url());
    if (url.origin!==origin) {outside.push(url.href);return route.abort();}
    if (url.pathname!=='/forms-test.html') return route.continue();
    return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      ['lib/ui_components/theme.css','css/app.css','css/field-editor.css'].map(path=>'<link rel="stylesheet" href="'+path+'">').join('')+
      ['vendor/pdf-lib.min.js','vendor/fontkit.umd.min.js','vendor/jszip.min.js','js/pdf-tools.js','js/pdf-advanced.js','js/pdf-ocr.js']
        .map(path=>'<script src="'+path+'"></script>').join('')+
      '<body style="display:block;padding:16px"><div id="editor"></div></body></html>'});
  });
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/forms-test.html');
  const data=await page.evaluate(async()=>{
    const {PDFDocument,degrees}=window.PDFLib;
    const {extractRows}=await import('/js/field-extraction.js');
    const formDoc=await PDFDocument.create();
    const p=formDoc.addPage([600,400]),form=formDoc.getForm();
    const name=form.createTextField('Name');name.setText('Ada');name.addToPage(p,{x:40,y:300,width:180,height:24});
    const yes=form.createCheckBox('OK');yes.addToPage(p,{x:40,y:250,width:22,height:22});yes.check();
    const choice=form.createDropdown('Color');choice.addOptions(['Blue','Red']);choice.select('Blue');
    choice.addToPage(p,{x:40,y:200,width:130,height:24});
    window.formBytes=await formDoc.save();
    const formRows=await extractRows(window.formBytes);
    const doc=await PDFDocument.create(),first=doc.addPage([600,400]);
    first.drawText('ALPHA 42',{x:80,y:328,size:22});
    first.drawText('120,000.52',{x:80,y:252,size:22});
    first.drawText('113/02/29',{x:340,y:252,size:22});
    first.drawText('0930-123-456',{x:80,y:175,size:22});
    first.drawText('112/02/29',{x:340,y:175,size:22});
    first.drawText('Code: VALUE',{x:80,y:87,size:22});
    const second=doc.addPage([420,310]);
    second.drawText('TURN',{x:140,y:191,size:20});
    second.setCropBox(40,10,340,280);second.setRotation(degrees(90));
    const scan=doc.addPage([600,400]);
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=800;
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,800);
    ctx.fillStyle='black';ctx.font='bold 64px Arial';ctx.fillText('BATCH 123',100,158);
    ctx.fillText('OUTSIDE',100,430);
    scan.drawImage(await doc.embedPng(canvas.toDataURL()),{x:0,y:0,width:600,height:400});
    const bytes=window.regionBytes=await doc.save();
    const fields=[
      ['name','text',1,.1,.1,.5,.13],['total','number',1,.1,.27,.34,.16],
      ['date','date',1,.5,.27,.44,.16],['phone','phone',1,.1,.48,.36,.15],
      ['bad','date',1,.5,.48,.44,.15],['part','text',1,.234,.7,.36,.15],
      ['turn','text',2,.57,.23,.18,.45],['scan','text',3,.04,.04,.52,.21],
    ].map(([name,type,page,x,y,width,height])=>({name,type,page,x,y,width,height}));
    const template={version:1,mode:'regions',fields,ocr:'eng'};
    const full={page:1,type:'text',x:0,y:0,width:1,height:1};
    const labels=await extractRows(bytes,{version:1,mode:'regions',fields:[
      {...full,name:'found',after:'Code'},{...full,name:'absent',after:'Unknown'},
    ]});
    const warnings=[],progress=[];
    const [row]=await extractRows(bytes,template,{onWarning:s=>warnings.push(s),onProgress:n=>progress.push(n)});
    const ac=new AbortController();ac.abort();
    let aborted=false,missing=false,noFields=false;
    try {await extractRows(bytes,template,{signal:ac.signal});}catch(e){aborted=e.name==='AbortError';}
    try {await extractRows(bytes,{...template,fields:[{...fields[0],page:7}]});}catch(e){missing=e.code==='VALIDATION_ERROR';}
    try {await extractRows(bytes);}catch(e){noFields=e.code==='VALIDATION_ERROR';}
    const [blank]=await extractRows(bytes,{...template,ocr:'off',fields:[fields.at(-1)]});
    return {formRows,row,warnings,aborted,missing,noFields,blank,labels,progress:progress.at(-1)};
  });
  assert.deepEqual(data.formRows,[{Name:'Ada',OK:true,Color:'Blue'}]);
  assert.deepEqual(data.row,{name:'ALPHA 42',total:120000.52,date:'2024-02-29',phone:'0930-123-456',
    bad:'112/02/29',part:'VALUE',turn:'TURN',scan:'BATCH 123'});
  assert.equal(data.warnings.length,1);assert.match(data.warnings[0],/bad/);
  assert.ok(data.aborted&&data.missing&&data.noFields);
  assert.equal(data.blank.scan,'');
  assert.equal(data.progress,1);
  assert.deepEqual(data.labels,[{found:'VALUE',absent:''}]);
  console.log('PASS AcroForm values, rotated CropBox, partial text, numbers, ROC dates, regional OCR, cancellation and bounds.');

  await page.evaluate(async()=>{
    const {createFieldEditor}=await import('/js/field-editor.js');
    window.b4a=await import('/js/bricks-ui.js');
    window.template={version:1,mode:'acroform'};
    window.file=window.formBytes;
    window.fieldsEditor=createFieldEditor(document.querySelector('#editor'),{
      getTemplate:()=>window.template,
      onChange:value=>window.template=value,
      getFile:()=>new File([window.file],'test.pdf',{type:'application/pdf'}),
    });
  });
  const root=page.locator('#editor');
  const action=key=>root.locator('[data-field-action="'+key+'"]');
  const control=key=>root.locator('[data-field-control="'+key+'"]');
  async function choose(key,value) {
    await control(key).click();
    await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
  }
  const list=root.locator('.field-results dd');
  await list.first().waitFor();
  assert.deepEqual(await list.allTextContents(),['Ada','true','Blue']);
  await page.evaluate(()=>{window.file=window.regionBytes;});
  await choose('mode','regions');
  const board=root.locator('.field-board');
  await board.waitFor();
  await board.scrollIntoViewIfNeeded();
  const b=await board.boundingBox();
  await page.mouse.move(b.x+b.width*.1,b.y+b.height*.1);
  await page.mouse.down();
  await page.mouse.move(b.x+b.width*.55,b.y+b.height*.23,{steps:12});
  await page.mouse.up();
  await control('name').fill('名稱');
  await control('name').press('Tab');
  await action('sample').click();
  await list.first().waitFor();
  assert.equal(await list.first().textContent(),'ALPHA 42');
  assert.equal(await page.evaluate(()=>window.template.fields[0].name),'名稱');
  await page.screenshot({path:dir+'/editor.png',fullPage:true});
  const [download]=await Promise.all([page.waitForEvent('download'),action('export').click()]);
  const raw=await readFile(await download.path());
  const expected=JSON.parse(raw);
  assert.equal(expected.fields[0].name,'名稱');
  assert.ok(!raw.toString().includes('ALPHA'));
  await action('delete').click();
  assert.equal(await control('name').count(),0);
  await root.locator('input[type="file"]').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:raw});
  await control('name').waitFor();
  await board.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.template),expected);
  await page.setViewportSize({width:320,height:790});
  await board.scrollIntoViewIfNeeded();
  const small=await board.boundingBox();
  const cdp=await context.newCDPSession(page);
  for (const [type,x,y] of [['touchStart',.1,.29],['touchMove',.44,.4],['touchEnd']]) {
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:small.x+small.width*x,y:small.y+small.height*y}]:[]});
  }
  await page.waitForFunction(()=>window.template.fields.length===2);
  await control('name').fill('金額');await control('name').press('Tab');
  await choose('type','number');
  await control('width').fill('35');await control('width').press('Tab');
  await action('sample').click();
  await list.first().waitFor();
  assert.deepEqual(await list.allTextContents(),['ALPHA 42','120000.52']);
  assert.equal(await page.evaluate(()=>window.template.fields[1].width),.35);
  await page.screenshot({path:dir+'/mobile.png',fullPage:true});
  await action('full').click();
  await choose('type','text');
  await control('after').fill('Code');
  await action('sample').click();
  await list.first().waitFor();
  assert.deepEqual(await list.allTextContents(),['ALPHA 42','VALUE']);
  for (const language of ['ja','en','zh-TW']) {
    await page.evaluate(lang=>{window.b4a.setLanguage(lang);window.fieldsEditor.refresh();},language);
    await board.waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await control('name').inputValue(),'金額');
  }
  await action('next').click();
  await board.waitFor();
  await action('add').click();
  assert.equal(await page.evaluate(()=>window.template.fields[2].page),2);
  await action('previous').click();
  await board.waitFor();
  await root.locator('input[type="file"]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await root.locator('.field-error').waitFor();
  assert.equal(await page.evaluate(()=>window.template.fields.length),3);
  assert.equal(await root.locator('button:not([data-bricks-mounted])').count(),0);
  await page.evaluate(()=>window.fieldsEditor.destroy());
  assert.equal(await root.locator('*').count(),0);
  console.log('PASS mouse/touch selection, keyboard editing, import/export, invalid-file retention, three languages and 320px layout.');
  assert.deepEqual(outside,[]);
  assert.deepEqual(errors,[]);
  if (process.argv.includes('--record')) {
    const scripts=['js/field-extraction.js','js/field-editor.js','css/field-editor.css','js/office-export-writers.js'];
    const assets={};
    for (const name of scripts) assets[name]=createHash('sha256').update(await readFile(name)).digest('hex');
    const version=JSON.parse(await readFile('package.json','utf8')).version;
    const report={version,pass:true,assets,browser:browser.version(),outsideRequests:outside,pageErrors:errors,
      method:'Local HTTP with vendor scripts, generated forms and a synthetic English scan. No user documents or model downloads.',
      checks:{acroForm:true,rotatedCropBox:true,partialLabel:true,regionOcr:true,rocDates:true,invalidPreserved:true,
        missingLabelBlank:true,literalLabel:true,cancellation:true,fileRoundTrip:true,rejectedInvalidTemplate:true,
        mouseAndTouch:true,keyboard:true,widths:[880,320],languages:['zh-TW','en','ja'],
        formats:['json','csv','xlsx'],formulaInjectionGuards:true}};
    await writeFile('tests/field-extraction-report.json',JSON.stringify(report,null,2)+'\n');
  }
} finally {
  await browser?.close();
  server.kill();
}
