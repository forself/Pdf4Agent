// node tests/translation-project-ui.mjs [chrome|msedge] [extracted site root or HTTPS URL]
// Exercise downloads and real file choosers. A second browser context starts
// empty, so restored work cannot come from a model cache or in-memory state.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {downloadBytes} from './translation-download.mjs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import JSZip from 'jszip';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const repo=fileURLToPath(new URL('../',import.meta.url));
const arg=process.argv[3]||repo,hosted=arg.startsWith('https://'),root=hosted?null:path.resolve(arg);
const out=path.join(repo,'output/pdf/project-'+channel);
await mkdir(out,{recursive:true});
const source='The weather is nice today.',manual='今天的天氣宜人。';
const finalText='今天晴朗，適合散步。',finalScan='今日圖書館開館。';
const hash=content=>createHash('sha256').update(content).digest('hex');

async function fixture(text){
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  // Repetition across and within pages distinguishes all three scopes.
  for(const count of [4,1]){
    const page=pdf.addPage([540,400]);
    for(let n=0;n<count;n++)page.drawText(text,{x:60,y:320-n*80,size:20,font,color:rgb(.04,.27,.28)});
    if(count===1)page.drawText('Daily forecast',{x:60,y:240,size:20,font,color:rgb(.04,.27,.28)});
  }
  const c=document.createElement('canvas');
  c.width=1500;c.height=1100;
  const ctx=c.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#10494a';ctx.fillRect(0,0,c.width,170);
  ctx.fillStyle='#ffffff';ctx.font='bold 52px Arial';ctx.fillText('LIBRARY',156,106);
  ctx.fillStyle='#151515';ctx.font='58px Arial';ctx.fillText('The library is open today.',156,426);
  ctx.fillStyle='#e8f3f2';ctx.fillRect(156,620,1188,252);
  ctx.fillStyle='#173e3f';ctx.font='44px Arial';
  ctx.fillText('Reading room',210,720);ctx.fillText('09:00 - 18:00',210,790);
  const scan=pdf.addPage([540,396]);
  scan.drawImage(await pdf.embedPng(c.toDataURL()),{x:0,y:0,width:540,height:396});
  return pdf.saveAsBase64();
}

async function inspect({encoded,index}){
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const preview=document.querySelector('#mtPageImage').src;
  const pdf=await PDFTools.renderDocument(bytes),pages=[];
  try{
    for(let n=0;n<pdf.numPages;n++){
      const page=await pdf.getPage(n+1),{items}=await page.getTextContent();
      const {url}=await PDFTools.thumbnail(bytes,n,1.25);
      if(n===index&&url!==preview)throw Error('Rendered download differs from preview');
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
      pages.push({pixels:Array.from(new Uint8Array(digest)),items:items.filter(t=>t.str.trim()).map(t=>({
        text:t.str,x:t.transform[4],y:t.transform[5],size:Math.hypot(t.transform[0],t.transform[1])
      }))});
    }
    return pages;
  }finally{await pdf.destroy();}
}

async function unpack(buffer,original){
  const zip=await JSZip.loadAsync(buffer,{checkCRC32:true});
  const expected=['manifest.json','project.json'];
  if(original)expected.push('original.pdf');
  assert.deepEqual(Object.keys(zip.files).sort(),expected.sort());
  const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
  assert.equal(manifest.format,'Pdf4Agent');
  const json=await zip.file('project.json').async('nodebuffer');
  assert.equal(manifest.project.sha256,hash(json));
  if(original){
    assert.equal(manifest.original.sha256,hash(original));
    assert.ok((await zip.file('original.pdf').async('nodebuffer')).equals(original));
  }
  assert.ok(buffer.length<(original?.length||0)+100000,'Unexpected payload for this small project');
  return JSON.parse(json.toString());
}

async function test(browser,url,offline){
  const sensitive=offline&&url.endsWith('?sensitive=1');
  const width=offline?390:1440,tag=hosted?'hosted':offline&&!sensitive?'normal390':String(width),issues=[];
  let p,cdp,active,before;
  const loc=s=>p.locator(s),press=s=>offline?loc(s).tap():loc(s).click();
  const button=key=>'[data-mt="'+key+'"]:visible',action=k=>press(button(k));
  const get=id=>loc('#mt'+id).inputValue();
  const fill=(id,text)=>loc('#mt'+id).fill(text);
  const shot=name=>p.screenshot({path:path.join(out,tag+'-'+name+'.png')});
  async function ready(){
    await loc('#mtProgress[hidden]').waitFor({state:'attached',timeout:120000});
    assert.equal(await loc('#mtStatus.mt-error').count(),0,await loc('#mtStatus').textContent());
    assert.ok(await loc('#translationDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Horizontal overflow');
  }
  async function task(k){await action(k);await ready();}
  async function open(){
    active=false;
    p=await browser.newPage({viewport:{width,height:offline?844:1000},offline,isMobile:offline,
      hasTouch:offline,serviceWorkers:'block',locale:'zh-TW'});
    p.setDefaultTimeout(40000);
    cdp=offline?await p.context().newCDPSession(p):null;
    if(cdp)await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    p.on('pageerror',e=>issues.push(e.message));
    p.on('websocket',()=>issues.push('websocket'));
    await p.context().route(/^https?:/,route=>{
      const r=route.request();
      if(!offline&&r.method()==='GET'&&r.url().startsWith(url))return route.continue();
      if(!hosted||active)issues.push(r.method());
      return route.abort();
    });
    await p.goto(url);
    if(sensitive)await loc('html[data-privacy-gate="open"]').waitFor();
    await loc('#toolGrid [data-tool]').first().waitFor();
    await press('#translateOpen');active=true;
    await p.locator('#translationDialog[open]').waitFor();
    before=await p.evaluate(()=>Pdf4AgentMonitor.snapshot());
    assert.equal(await loc('#mtPackRow.mt-ready').count(),0);
    assert.equal(await get('Source'),'');
    await ready();
  }
  async function close(){
    await action('close');await loc('#translationDialog').waitFor({state:'hidden'});
    assert.equal(await loc('#mtProject,#mtTermSource,#mtLibraryFile,#mtRegionText').count(),0);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot()),before);
    assert.deepEqual(issues,[]);
    await p.context().close();p=null;
  }
  async function choose(key,file){
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),action(key)]);
    await picker.setFiles(file);
  }
  async function download(key,ext,name){
    const [file]=await Promise.all([p.waitForEvent('download'),action(key)]);
    assert.ok(file.suggestedFilename().toLowerCase().endsWith('.'+ext));
    const data=await downloadBytes(file);
    if(name)await writeFile(path.join(out,tag+'-'+name+'.'+ext),data);
    await ready();
    return data;
  }
  async function readPDF(index,name){
    await loc('#mtPageImage').evaluate(e=>e.decode());
    const data=await download('save','pdf',name);
    return p.evaluate(inspect,{encoded:data.toString('base64'),index});
  }
  async function number(key,value){
    const field=loc('#mtRegion'+key);
    await field.fill(String(value));await field.press('Tab');
    assert.equal(Number(await field.inputValue()),value);
  }
  async function markScan(){
    await task('region');
    const image=loc('#mtPageImage');
    await image.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const area=await image.boundingBox();
    const x=area.x+area.width*.08,y=area.y+area.height*.31,dx=area.width*.54,dy=area.height*.11;
    if(cdp){
      for(let i=0;i<=8;i++){
        const point={x:x+i*dx/8,y:y+i*dy/8};
        await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[point]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await p.mouse.move(x,y);await p.mouse.down();
      await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up();
    }
    await loc('#mtInspector').waitFor();await ready();
    assert.match(await get('RegionSource'),/library is open today/i);
    await fill('RegionText',finalScan);await number('Size',16);
    await task('applyRegion');
  }

  const project=buffer=>({name:'proof.p4a',mimeType:'application/zip',buffer});
  const library=buffer=>({name:'phrases.json',mimeType:'application/json',buffer});
  const entries=buffer=>JSON.parse(buffer.toString().replace(/^\uFEFF/,'')).entries;
  async function requireCount(selector,n){
    const exact=await loc(selector).count();
    assert.equal(exact,n,selector+' expected '+n+' items, got '+exact);
  }
  async function matches(scope,n){
    await task(scope);await task('previewMatches');
    await requireCount('#mtMatches [data-match]',n);
  }
  async function updateTerm(target){
    await fill('TermTarget',target);await task('storeEntry');
  }
  async function plain(){
    const initial='我的翻譯草稿\n第一章 <圖書館> & California';
    await fill('Source',initial);
    const saved=await download('saveProject','p4a','draft');
    const {main}=await unpack(saved);
    assert.ok(!main.preserve&&!main.translated);
    assert.equal(main.pages[0].source,initial);
    const live='未儲存的修改';
    await fill('Source',live);
    await choose('openProject',project(saved.subarray(0,100)));
    await loc('#mtStatus.mt-error').waitFor();
    assert.equal(await get('Source'),live);
    assert.ok(!await loc(button('replaceProject')).isVisible());
    await choose('openProject',project(saved));
    await loc(button('cancelProject')).waitFor();await task('cancelProject');
    assert.equal(await get('Source'),live);
    await choose('openProject',project(saved));
    await loc(button('replaceProject')).waitFor();await task('replaceProject');
    assert.equal(await get('Source'),initial);
    await task('reset');assert.equal(await get('Source'),'');
    console.log('PASS',channel,tag,'plain draft, malformed archive rejection, cancel and confirmed replacement');
  }
  async function terminology(){
    const auto=await get('Translation');
    assert.match(auto,/天氣/);
    const expected=auto.replace('天氣','氣候');
    await task('nextBlock');await task('nextBlock');
    await fill('Translation',manual);
    await task('nextBlock');await press('#mtKeep label');
    assert.equal(await loc('#mtKeepInput').isChecked(),true);
    for(let n=0;n<3;n++)await task('prevBlock');
    await task('library');await loc('#mtLibrary').waitFor();
    // One preview can use several confirmed pairs, even when an unrelated
    // entry is selected. Protect the manually corrected and kept blocks.
    await task('addMemory');assert.equal(await get('TermSource'),source);
    await updateTerm('今天天氣晴朗。');
    await task('addMemory');await fill('TermSource','Daily forecast');
    await updateTerm('天氣日報');
    await task('previewMemory');await requireCount('#mtMatches [data-match]',4);
    await loc('#mtMatches').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('memory');
    await task('applyMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),'今天天氣晴朗。');
    await task('nextBlock');await task('nextBlock');
    assert.equal(await get('Translation'),manual);
    await task('nextBlock');assert.equal(await loc('#mtKeepInput').isChecked(),true);
    await task('next');assert.equal(await get('Translation'),'今天天氣晴朗。');
    await task('nextBlock');assert.equal(await get('Translation'),'天氣日報');
    await task('back');await task('library');await task('undoMatches');
    for(const name of ['Daily forecast',source]){
      await press('#mtEntries [data-entry=memory]:has-text("'+name+'")');
      await task('deleteEntry');
    }
    await requireCount('#mtEntries [data-entry]',0);
    console.log('PASS',channel,tag,'2 memories → 4 replacements on 2 pages, manual and kept excluded, batch undo');
    await task('addTerm');
    await fill('TermSource','weather');await fill('TermPrevious','天氣');await updateTerm('氣候');
    await requireCount('#mtEntries [data-entry]',1);
    await matches('scopeBlock',1);await matches('scopePage',2);await matches('scopeAll',3);
    for(const [selector,type] of [['#mtTermSource','TextArea'],['#mtIncludeEdited input','Checkbox'],
      ['#mtFilter input','TextInput'],['#mtEntries [data-entry=term]','BasicButton']]){
      assert.ok(await loc(selector).evaluate((el,type)=>!!el.closest('[data-bricks-mounted="'+type+'"]'),type));
    }
    await loc('#mtMatches').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('terms');
    await press('#mtIncludeEdited label');await matches('scopeAll',4);
    // Even with manual edits included, keep-original remains protected.
    await task('applyMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),expected);
    await task('nextBlock');await task('nextBlock');
    assert.equal(await get('Translation'),manual.replace('天氣','氣候'));
    await task('nextBlock');assert.equal(await loc('#mtKeepInput').isChecked(),true);
    for(let n=0;n<3;n++)await task('prevBlock');
    await task('library');await task('undoMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),auto);
    await task('nextBlock');await task('nextBlock');assert.equal(await get('Translation'),manual);
    await task('prevBlock');await task('prevBlock');
    // Use a suggestion to reopen the corresponding term, then apply the
    // protected set. Read back all affected pages, not just the count.
    await requireCount('#mtSuggestions [data-entry]',1);
    await press('#mtSuggestions [data-entry]');await loc('#mtLibrary').waitFor();
    assert.equal(await get('TermSource'),'weather');
    if(await loc('#mtIncludeEdited input').isChecked())await press('#mtIncludeEdited label');
    await matches('scopeAll',3);
    await task('applyMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),expected);
    await task('nextBlock');assert.equal(await get('Translation'),expected);
    await task('nextBlock');assert.equal(await get('Translation'),manual);
    await task('nextBlock');assert.equal(await loc('#mtKeepInput').isChecked(),true);
    await task('next');assert.equal(await get('Translation'),expected);
    await task('back');await task('remember');await task('remember');
    await requireCount('#mtSuggestions [data-entry]',2);
    await task('nextBlock');await task('nextBlock');
    await press('#mtSuggestions [data-entry=memory]');
    await loc('#mtLibrary').waitFor();
    assert.equal(await get('TermSource'),source);
    assert.equal(await get('TermTarget'),expected);
    await matches('scopeBlock',1);await task('applyMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),expected);
    await task('library');await task('undoMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),manual);
    await task('prevBlock');await task('prevBlock');
    console.log('PASS',channel,tag,'term and memory suggestions, duplicate record, scope 1/2/3/4, edited and keep protection, undo');
    return expected;
  }
  try{
    await open();await plain();
    const original=Buffer.from(await p.evaluate(fixture,source),'base64');
    await writeFile(path.join(out,tag+'-original.pdf'),original);
    await choose('select',path.join(repo,'dist/Pdf4Agent-translation.zip'));
    await loc('#mtPackRow.mt-ready').waitFor();await ready();
    await task('swap');await press('#mtLayout label');await press('#mtOcr label');
    await choose('upload',{name:'proof.pdf',mimeType:'application/pdf',buffer:original});
    await ready();await task('run');
    const expected=await terminology();
    await task('preview');
    const zone='#mtCanvas [data-zone="0"]';
    await press(zone);await loc('#mtInspector').waitFor();
    assert.equal(await get('RegionText'),expected);
    await fill('RegionText',finalText);
    await number('Size',22);await number('X',18);await number('Y',24);
    await press('#mtRemember label');await task('applyRegion');
    await task('next');await task('next');await markScan();
    const reference=await readPDF(2,'before');
    assert.equal(reference[0].items.filter(item=>item.text===source).length,1);
    const located=reference[0].items.find(item=>item.text===finalText);
    assert.ok(located&&Math.abs(located.x-78)<.1&&Math.abs(located.y-296)<.1&&Math.abs(located.size-22)<.1);
    assert.ok(reference[0].items.some(item=>item.text===manual));
    assert.equal(reference[1].items[0].text,expected);
    assert.equal(reference[2].items[0].text,finalScan);
    await shot('preview');
    const archive=await download('saveProject','p4a','reviewed');
    const state=await unpack(archive,original);
    assert.ok(!state.ocrEnabled&&state.main.preserve&&state.main.translated);
    assert.ok(state.main.history.length>=2);
    assert.equal(state.main.index,2);
    assert.equal(state.library.length,2);
    assert.ok(state.library.some(e=>e.kind==='memory'&&e.target===finalText&&e.source===source));
    const password='文件保護#校對-120';
    await task('protection');await fill('Password',password);await fill('ConfirmPassword',password);
    await task('applyPassword');
    const protectedFile=await download('saveProject','p4a','encrypted');
    assert.equal(protectedFile.subarray(0,7).toString(),'P4A-ENC');
    for(const v of ['%PDF','proof.pdf',finalText,password,'project.json'])assert.ok(!protectedFile.includes(v));
    await close();
    await open();
    await choose('openProject',project(protectedFile));await loc('#mtPassword').waitFor();
    await fill('Password',password);await task('unlockProject');
    await loc(button('preview')).waitFor();
    assert.equal(await get('Translation'),finalScan);
    assert.equal(await loc('#mtLibraryCount').textContent(),'共 2 筆');
    await task('preview');assert.deepEqual(await readPDF(2,'decrypted'),reference);
    if(!sensitive){
      await press('label:has(#mtAutosaveInput)');
      await loc('#mtAutoState[data-state=ready]').waitFor();
      await task('editing');
      await fill('Translation','編輯後再復原');
      await loc('#mtAutoState[data-state=ready]').waitFor();
      await fill('Translation',finalScan);
      // A deliberate close must also flush edits during the debounce window.
      await action('close');await loc('#translationDialog').waitFor({state:'hidden'});
      await press('#translateOpen');await task('recovery');await task('restoreDraft');
      await fill('Password',password);await task('unlockProject');
      assert.equal(await get('Translation'),finalScan);
      assert.equal(await loc('#mtLibraryCount').textContent(),'共 2 筆');
      await task('preview');assert.deepEqual(await readPDF(2,'recovered'),reference);
    }
    console.log('PASS',channel,tag,'encrypted PDF project, original, OCR, glossary, preview and rendered pages',sensitive?'sensitive':'autosave with close flush');
    await close();
    await open();
    await choose('openProject',project(archive));await ready();
    await loc(button('preview')).waitFor();
    assert.equal(await loc('#mtPackRow.mt-ready').count(),0);
    assert.equal(await loc('#mtLayoutInput').isChecked(),true);
    assert.equal(await loc('#mtOcrInput').isChecked(),false);
    assert.match(await get('Source'),/library is open today/i);
    assert.equal(await get('Translation'),finalScan);
    await shot('restored');
    await task('preview');
    assert.deepEqual(await readPDF(2,'after'),reference);
    await press(zone);await loc('#mtInspector').waitFor();
    assert.equal(await get('RegionText'),finalScan);assert.equal(Number(await get('RegionSize')),16);
    await task('discardRegion');await task('undoRegion');
    const partial=await readPDF(2);
    assert.deepEqual(partial.slice(0,2),reference.slice(0,2));
    assert.deepEqual(partial[2].items,[]);
    await task('undoRegion');
    const restored=await readPDF(0);
    assert.equal(restored[0].items.filter(item=>item.text===expected).length,2);
    assert.ok(!restored[0].items.some(item=>item.text===finalText));
    console.log('PASS',channel,tag,'project original, OCR, placement, all page geometry, identical output and 2 undo steps in fresh context without model');
    await task('editing');await task('library');
    await requireCount('#mtEntries [data-entry]',2);
    const shared=await download('libraryExport','json','library');
    assert.deepEqual(entries(shared),state.library);
    await close();
    await open();await task('swap');await task('library');
    await requireCount('#mtEntries [data-entry]',0);
    await choose('libraryImport',library(shared));await ready();
    await requireCount('#mtEntries [data-entry]',2);
    await choose('libraryImport',library(Buffer.from('{invalid}')));
    await loc('#mtStatus.mt-error').waitFor();
    await requireCount('#mtEntries [data-entry]',2);
    await loc('#mtFilter input').fill('氣候');
    await loc('#mtEntries [data-entry=memory]').waitFor({state:'detached',timeout:5000});
    await requireCount('#mtEntries [data-entry=term]',1);
    await loc('#mtFilter input').fill('');
    await loc('#mtEntries [data-entry=memory]').waitFor();
    await press('#mtEntries [data-entry=term]');
    assert.equal(await get('TermSource'),'weather');
    await updateTerm('氣象');
    await choose('libraryImport',library(shared));await ready();
    const kept=entries(await download('libraryExport','json'));
    assert.equal(kept.length,2);
    assert.ok(kept.some(e=>e.kind==='term'&&e.target==='氣象'));
    assert.ok(kept.some(e=>e.kind==='memory'&&e.target===finalText));
    await shot('import');
    await press('#mtEntries [data-entry=term]');
    await task('deleteEntry');await requireCount('#mtEntries [data-entry]',1);
    await task('undoDelete');await requireCount('#mtEntries [data-entry]',2);
    await task('closeLibrary');
    // An exact, confirmed memory is useful even without loading the translator.
    await fill('Source',source);
    await press('#mtSuggestions [data-entry=memory]');
    await matches('scopeBlock',1);await task('applyMatches');await task('closeLibrary');
    assert.equal(await get('Translation'),finalText);
    assert.equal(await loc('#mtPackRow.mt-ready').count(),0);
    const textState=await unpack(await download('saveProject','p4a','text'));
    assert.ok(textState.main.translated);
    assert.equal(textState.main.pages[0].translation,finalText);
    await close();
    console.log('PASS',channel,tag,'library JSON transfer, invalid import, scoped merge, search, delete/undo, memory-only translation and no document requests');
  }catch(error){
    if(p&&!p.isClosed()){
      await shot('failure');
      console.error(channel,tag,issues,await loc('#mtStatus').allTextContents());
    }
    throw error;
  }finally{await p?.context().close();}
}

const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let server;
try{
  if(hosted)await test(browser,arg,false);
  else{
    server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [line]=await once(server.stdout,'data');
    const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
    // Isolate HTTP, disconnected file and sensitive-mode file in clean profiles.
    const runs=await Promise.allSettled([test(browser,site,false),
      test(browser,pathToFileURL(path.join(root,'index.html')).href,true),
      test(browser,pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1',true)]);
    for(const run of runs)if(run.status==='rejected')throw run.reason;
  }
}finally{server?.kill();await browser.close();}
