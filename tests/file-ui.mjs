/** Exercise a cold offline file:// origin or a static HTTP(S) installation.
 * node tests/file-ui.mjs [--mobile] [--root path/to/extracted/zip | --url https://host/path/] [--report path/to/result.json] [--record] [tool-id ...]
 * See file-inspect.py for the independent output-reader dependencies.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {auditBricks, verifyBricksGuard} from './bricks-runtime.mjs';

const repo = path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const argv = process.argv.slice(2);
let app = repo, record = false, mobileRun = false, reportPath, site;
const requested = new Set();
for (let i=0;i<argv.length;i++) {
  if (argv[i]==='--root') app=path.resolve(argv[++i]);
  else if (argv[i]==='--url') site=new URL(argv[++i]);
  else if (argv[i]==='--record') record=true;
  else if (argv[i]==='--mobile') mobileRun=true;
  else if (argv[i]==='--report') reportPath=path.resolve(argv[++i]);
  else requested.add(argv[i]);
}
assert.ok(!record || !requested.size, 'Record only a complete run');
const browserChannel=process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome';
const device=mobileRun?'phone':'desktop';
const dimensions=mobile=>mobile?{width:390,height:844}:{width:1440,height:960};
const recordFile=path.join(repo,'tests','file-'+(mobileRun?'mobile-':'')+(browserChannel==='msedge'?'edge-':'')+'ui-report.json');
// A short or hosted run must never replace a release report.
if(reportPath && path.dirname(reportPath).toLowerCase()===path.join(repo,'tests').toLowerCase()
  && /^file-(mobile-)?(edge-)?ui-report\.json$/i.test(path.basename(reportPath))){
  assert.ok(!site && !requested.size && reportPath.toLowerCase()===recordFile.toLowerCase(),'Wrong release report for this run');
  record=true;
  reportPath=undefined;
}
const staticURLs=new Set();
if(site){
  assert.ok(!record && !argv.includes('--root'),'Hosted runs use local fixtures and --report, not --root or --record');
  assert.ok(['http:','https:'].includes(site.protocol) && !site.username && !site.password && !site.search && !site.hash,
    'Use a static HTTP(S) installation URL without credentials, queries or fragments');
  if(site.pathname.endsWith('/index.html'))site=new URL('./',site);
  if(!site.pathname.endsWith('/'))site.pathname+='/';
  await import('../js/privacy-hashes.js');
  const pins=globalThis.Pdf4AgentPins;
  for(const name of ['',...pins.paths,...pins.imports])staticURLs.add(new URL(name,site).href);
}
const entry=site?.href || pathToFileURL(path.join(app,'index.html')).href;
const fixtures=path.join(app,'tests/fixtures');
const output=path.join(repo,'output/file-ui',[new Date().toISOString().replace(/[:.]/g,'-'),device,process.pid].join('-'));
await mkdir(output,{recursive:true});
const simple='sample-three-pages.pdf', advanced='advanced-source.pdf', source='reverse-office-source.pdf';
const password='Local-ui-2026';
const blankFixture='blank-page-fixture.pdf', generated=new Set(['password-fixture.pdf',blankFixture]);
const scenarios = [
  ['merge',[simple,'sample-two-pages.pdf']],
  ['split',simple,{splitMode:'every',every:2}],
  ['images',['sample.png','sample.jpg'],{paper:'A5',orientation:'landscape',margin:12}],
  ['pdf-images',simple,{range:'2',format:'png',scale:1}],
  ['extract',simple,{range:'3,1'}],
  ['reorder',simple], ['delete',simple,{range:'2'}], ['rotate',simple,{range:'2',rotation:90}],
  ['watermark',simple,{range:'1',text:'測試文字',angle:0,size:22,position:'top'}],
  ['page-numbers',simple,{start:7,format:'P{page}/{total}',position:'bottom-right'}],
  ['encrypt',simple,{password,confirmPassword:password}], ['decrypt','password-fixture.pdf',{password}],
  ['crop',advanced,{left:30,right:50,top:60,bottom:40}],
  ['compress',advanced,{compressMode:'raster',scale:1,quality:'0.5'}], ['repair','advanced-missing-eof.pdf'],
  ['edit',advanced,{text:'EDIT 文字 2026',x:10,y:40,width:60,height:15}],
  ['sign',advanced,{signatureImage:'advanced-signature.png',x:10,y:40,width:60,height:20}],
  ['redact-raster',advanced,{x:10,y:18,width:60,height:12,scale:1}],
  ['compare',[advanced,'advanced-changed.pdf']], ['extract-text',advanced], ['pdf-markdown',advanced],
  ['forms','advanced-form.pdf',{'form-0':'LOCAL 測試','form-1':'true','form-2':'Engineering'}],
  ['ocr','advanced-scan.pdf',{language:'eng',scale:'1.5'}], ['html','advanced-local.html'],
  ['scan',['advanced-ocr.png','sample.jpg'],{paper:'A4',orientation:'portrait',margin:20}],
  ...['docx','xlsx','pptx'].map(ext=>[ext+'-pdf','office-sample.'+ext,{officeMode:'light'}]),
  ...['docx','xlsx','pptx'].map(ext=>['pdf-'+ext,source,{range:'3,1',ocrMode:'off'}]),
  ['redact',advanced,{x:10,y:18,width:60,height:12,scale:'1'}],
  ['optimize',advanced], ['sanitize','advanced-form.pdf'],
  ['metadata',simple,{title:'UI META 2026',author:'UI 作者'}],
  ['bookmarks',simple,{outline:'1:UI Cover; >2:UI Child; 3:UI End'}],
  ['attachments',simple,{attachmentMode:'add',attachmentFile:'sample.png'}],
  ['layout',simple,{layoutMode:'nup',perSheet:'4'}], ['resize',simple,{paper:'A4'}],
  ['blank-pages',blankFixture], ['pdfa',simple],
];
const ids=scenarios.map(([id])=>id);
for (const id of requested) assert.ok(ids.includes(id),'Unknown tool: '+id);
const selected=scenarios.filter(([id])=>!requested.size || requested.has(id));
const report = {suite:site?'static-hosted-ui':'direct-file-offline-ui',version:JSON.parse(await readFile(path.join(app,'package.json'),'utf8')).version,
  started:new Date().toISOString(),entryProtocol:new URL(entry).protocol,networkOffline:!site,networkRequests:[],pageErrors:[],cases:[],checks:[],pass:false};
if(site) report.hosted={url:entry,staticGets:0,blockedAtStartup:[],baseline:[]};
report.device={mobile:mobileRun,...dimensions(mobileRun),hasTouch:mobileRun};
let browser;
const safeError=err=>String(err?.message || err).split('\n')[0].replaceAll(repo,'<repo>').replaceAll(app,'<app>').replace(/file:\/\/\/\S+/g,'<file>');
function python(args) {
  const result=spawnSync(process.env.PYTHON || 'python',['-X','utf8',...args],{encoding:'utf8',windowsHide:true});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error((result.stderr.trim().split('\n').at(-1) || 'Python reader failed').trim());
  return result.stdout;
}
async function fingerprint() {
  const files=['index.html'];
  async function collect(dir){
    for(const entry of await readdir(path.join(app,dir),{withFileTypes:true})){
      const name=dir+'/'+entry.name;
      if(entry.isDirectory())await collect(name);
      else if(entry.isFile())files.push(name);
    }
  }
  const directories=['portable','js','css','vendor','fonts','lib','knowledge'];
  for(const dir of directories)await collect(dir);
  const hash=createHash('sha256');
  for(const file of files.sort())hash.update(file,'utf8').update(Buffer.from([0])).update(await readFile(path.join(app,file)));
  return {algorithm:'SHA-256',scope:['index.html',...directories.map(dir=>dir+'/')],count:files.length,sha256:hash.digest('hex')};
}
const touches=new WeakMap();
async function activate(locator,options) {
  const page=locator.page();
  if(!touches.has(page))return locator.click(options);
  await locator.tap(options);
  touches.set(page,touches.get(page)+1);
}
async function choose(page,files,secondaryInput) {
  const input=secondaryInput || page.locator('#fileInput');
  // Older ZIPs use a label around the picker. Current workspaces have a dedicated button.
  const trigger=secondaryInput || page.locator('button#uploadTitle, label#dropzone');
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),activate(trigger)]);
  assert.ok(await input.evaluate((el,selected)=>el===selected,picker.element()),'Wrong file picker opened');
  await picker.setFiles(files);
}
async function contextAt(mobile=false) {
  const context=await browser.newContext({
    viewport:dimensions(mobile),
    hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1,offline:!site,
    acceptDownloads:true,bypassCSP:false,serviceWorkers:'block'
  });
  let startup=true;
  const previousBlocks=report.hosted?.blockedAtStartup.length;
  await context.route(/^https?:/i,route=>{
    const req=route.request();
    if(site && req.method()==='GET' && staticURLs.has(req.url())){
      report.hosted.staticGets++;
      return route.continue();
    }
    const issue={method:req.method(),host:new URL(req.url()).host};
    // Some HTTPS environments inject an extra script before the app loads.
    // Block it and disclose its presence separately, before selecting any files.
    if(startup && site?.protocol==='https:' && !req.url().startsWith(entry))
      report.hosted.blockedAtStartup.push(issue);
    else report.networkRequests.push(issue);
    return route.abort('internetdisconnected');
  });
  await context.routeWebSocket(/.*/,socket=>{
    report.networkRequests.push({method:'WebSocket',host:new URL(socket.url()).host});
    return socket.close();
  });
  if(site)context.on('response',response=>{
    if(staticURLs.has(response.url()) && response.status()>=400)
      report.pageErrors.push('HTTP '+response.status()+' '+response.url().slice(entry.length));
  });
  const page=await context.newPage();
  if(mobile)touches.set(page,0);
  page.on('pageerror',err=>report.pageErrors.push(safeError(err)));
  page.on('console',msg=>{if(msg.type()==='error') console.error(safeError(msg.text()).slice(0,400));});
  page.setDefaultTimeout(site?90000:25000);
  const response=await page.goto(entry,{waitUntil:'domcontentloaded'});
  if(site)assert.ok(response.ok(),'Site returned '+response.status());
  await page.locator('[data-tool="merge"][data-bricks-mounted="FeatureCard"]').waitFor();
  startup=false;
  assert.equal(page.url(),entry);
  assert.equal(await page.evaluate(()=>navigator.onLine),!!site);
  const viewport=await page.evaluate(async()=>{
    await document.fonts.ready;
    return {width:innerWidth,height:innerHeight};
  });
  const actual=viewport.width+'x'+viewport.height;
  assert.deepEqual(viewport,dimensions(mobile),'Unexpected '+(mobile?'phone':'desktop')+' viewport '+actual);
  // A desktop can have a touch display even without touch emulation.
  if(mobile)assert.ok(await page.evaluate(()=>navigator.maxTouchPoints>0 && matchMedia('(pointer: coarse)').matches),
    'Mobile context is missing touch support');
  assert.deepEqual((await page.locator('[data-tool]').evaluateAll(els=>els.map(el=>el.dataset.tool))).sort(),[...ids].sort());
  if(site){
    const matches=await page.evaluate(hashes=>JSON.stringify(Pdf4AgentPins.hashes)===JSON.stringify(hashes),globalThis.Pdf4AgentPins.hashes);
    assert.ok(matches,'Hosted integrity manifest differs from this checkout');
  }
  const baseline=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
  if(site) report.hosted.baseline.push(baseline);
  if(report.hosted?.blockedAtStartup.length===previousBlocks) assert.deepEqual(baseline,{supported:true,events:[],scripts:0,connections:0});
  assert.ok(baseline.supported,'Browser cannot monitor runtime resources');
  const mounts=await auditBricks(page,'home');
  assert.equal(mounts.types.FeatureCard,ids.length);
  report.checks.push({id:mobile?'phone-home-bricks':'desktop-home-bricks',pass:true,bricks:mounts});
  return {context,page,baseline};
}
async function dialogs(page,mobile=false){
  const device=mobile?'phone':'desktop';
  const panels=[
    ['privacy','#privacyOpen','#privacyDialog','#privacyClose'],
    ['workflow','[data-flow=new]','#flowDialog','[data-flow=close]'],
    ['extraction','[data-flow=forms]','#flowDialog','[data-flow=close]'],
    ['dictionary','[data-flow=terms]','#personalDictionary','#personalDictionaryClose'],
    ['translation','#translateOpen','#translationDialog','[data-mt=close]']
  ];
  for(const [id,trigger,root,close] of panels){
    const panel=page.locator(root);
    await activate(page.locator(trigger));
    await panel.waitFor({state:'visible'});
    const bricks=await auditBricks(page,device+' '+id);
    assert.ok(await panel.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=-1 && rect.right<=innerWidth+1 && el.scrollWidth<=el.clientWidth+1;
    }),device+' '+id+' overflows');
    await activate(panel.locator(close));
    await panel.waitFor({state:'hidden'});
    if(root==='#flowDialog')await page.locator(root+' > *').first().waitFor({state:'detached'});
    report.checks.push({id:device+'-'+id+'-bricks',pass:true,bricks});
  }
}
const visibleOptions='[role="listbox"]:visible [role="option"]';
async function languages(page) {
  for(const language of ['en','ja','zh-TW']){
    await activate(page.locator('#language-select'));
    await activate(page.locator(visibleOptions+'[data-value="'+language+'"]'));
    assert.equal(await page.locator('html').getAttribute('lang'),language==='zh-TW'?'zh-Hant':language);
    await auditBricks(page,language+' home');
  }
}
async function field(page,name,value) {
  const input=page.locator('[name="'+name+'"]').first();
  if(name==='signatureImage' || name==='attachmentFile') {
    await choose(page,path.join(fixtures,value),input);
    return;
  }
  const select=page.locator('#select-'+name);
  if(await select.count()){
    if(name==='officeMode')assert.equal(await input.inputValue(),site?'':'light','Incorrect initial Office mode');
    await activate(select);
    const item=page.locator(visibleOptions+'[data-value="'+value+'"]');
    await item.waitFor({state:'visible'});
    if(name==='officeMode')assert.deepEqual(
      await page.locator(visibleOptions).evaluateAll(items=>items.map(item=>item.dataset.value).filter(Boolean)),
      site?['light','full']:['light'],'Wrong Office engines for this edition');
    await activate(item);
    return;
  }
  if(touches.has(page))await activate(input);
  await input.fill(String(value));
  await input.dispatchEvent('change');
}
async function rendered(page,tool){
  await page.waitForFunction(tool=>{
    if(tool==='encrypt')return !document.querySelector('#previewEmpty').classList.contains('hidden');
    const img=document.querySelector('#resultPreviewImg');
    return (img && !img.classList.contains('hidden') && img.complete && img.naturalWidth>0) ||
      !document.querySelector('#resultPreviewText').classList.contains('hidden') ||
      !document.querySelector('#resultPreviewOffice').classList.contains('hidden');
  },tool,{timeout:90000});
  return page.evaluate(async()=>{
    const d=await window.pdfToolboxDiagnostics();
    return {current:d.revision===d.previewRevision && d.previewReady,results:d.previewResults,
      view:d.rendered?.format ?? (d.rendered?'rendered':'password-protected')};
  });
}
async function checkSectionLinks(page){
  if(await page.locator('label#dropzone').count())return [];
  const sections=['uploadPanel','previewPanel','workOptions','resultPanel'];
  for(const id of sections){
    const link=page.locator('#workspace nav [aria-controls="'+id+'"]');
    assert.ok(await link.isVisible(),'Missing phone navigation to '+id);
    await activate(link);
    // Scrolling updates the active section on the next rendered frame.
    await page.waitForFunction(id=>document.querySelector('#workspace nav [aria-current="location"]')
      ?.getAttribute('aria-controls')===id,id,{timeout:3000});
    const heading=page.locator('#'+id+' h2').first();
    assert.ok(await heading.evaluate(el=>{
      const box=el.getBoundingClientRect();
      const top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
      return document.activeElement===el && box.top>=0 && box.bottom<=innerHeight && el.contains(top);
    }),'Phone navigation did not focus and reveal '+id);
    await page.screenshot({path:path.join(output,'phone-'+id+'.png'),animations:'disabled'});
  }
  return sections;
}
async function exercise(page,[tool,inputFiles,options={}],suffix=''){
  if(await page.locator('#workspace').isVisible())await activate(page.locator('#backBtn'));
  const before=touches.get(page);
  await activate(page.locator('[data-tool="'+tool+'"]'));
  await page.locator('#workspace').waitFor();
  assert.equal(await page.evaluate(async()=>(await pdfToolboxDiagnostics()).tool),tool);
  const files=(Array.isArray(inputFiles)?inputFiles:[inputFiles]).map(name=>path.join(generated.has(name)?output:fixtures,name));
  await choose(page,files);
  await page.waitForFunction(n=>document.querySelectorAll('#fileList .file-row').length===n&&!document.getElementById('fileInput').disabled,files.length);
  if(tool==='reorder')await activate(page.locator('#reverseBtn'));
  if(tool==='forms')await page.locator('[name="form-0"]').waitFor();
  if(tool==='decrypt'){
    await field(page,'password','no such password');await activate(page.locator('#runBtn'));
    await page.locator('#status.error').waitFor();
    assert.equal(await page.locator('[data-save]').count(),0);
  }
  for(const [name,value] of Object.entries(options))await field(page,name,value);
  const bricks={input:await auditBricks(page,tool+' input')};
  await activate(page.locator('#runBtn'),{timeout:30000});
  await page.waitForFunction(()=>!document.getElementById('resultPanel').classList.contains('hidden') ||
    (document.getElementById('status').classList.contains('error')&&!document.getElementById('runBtn').disabled),null,{timeout:180000});
  assert.equal(await page.locator('#status.error').count(),0,await page.locator('#status').innerText());
  await page.waitForFunction(()=>!document.getElementById('runBtn').disabled);
  const preview=await rendered(page,tool);
  bricks.result=await auditBricks(page,tool+' result');
  assert.ok(preview.current,'UI preview revision differs from generated result');
  if(tool==='ocr'){
    const text=page.locator('#resultPreviewText');
    assert.ok(await text.isVisible(),'Expected the recognized text to be visible');
    assert.ok(await page.locator('#resultPreviewImg').isHidden(),'OCR result displayed a page image');
    const recognized=(await text.innerText()).replace(/\s+/g,' ').trim();
    for(const phrase of ['OFFLINE OCR TEST','2026','HELLO WORLD'])assert.ok(recognized.includes(phrase),'Missing OCR preview text: '+phrase);
    preview.view='recognized-text';
  }
  const saves=page.locator('[data-save]'), count=await saves.count();
  assert.equal(count,tool==='split'?2:1);
  const outputs=[];
  for(let i=0;i<count;i++){
    const [download]=await Promise.all([page.waitForEvent('download'),activate(saves.nth(i))]);
    const name=download.suggestedFilename();
    const target=path.join(output,tool+suffix+'-'+i+path.extname(name));
    // Chromium may briefly keep its completed download locked on Windows.
    const downloadedPath=await download.path();
    const deadline=Date.now()+10000;
    let bytes;
    for(;;){
      try{bytes=await readFile(downloadedPath);break;}
      catch(error){
        if(!['EPERM','EBUSY','EACCES','EBADF'].includes(error.code) || Date.now()>=deadline)throw error;
        await delay(100);
      }
    }
    assert.ok(bytes.length,'Browser saved an empty download');
    await writeFile(target,bytes);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha256,preview.results[i].sha256,'Preview/download digest mismatch');
    const verification=JSON.parse(python([path.join(repo,'tests/file-inspect.py'),tool,target,String(i)]));
    outputs.push({name,bytes:bytes.length,sha256,verification});
  }
  if(tool==='attachments'){
    // Feed the exported PDF back into the default extraction path. The PNG
    // must round-trip without being opened by an image decoder in the UI.
    await activate(page.locator('#backBtn'));
    await activate(page.locator('[data-tool="attachments"]'));
    await page.locator('#workspace').waitFor();
    assert.equal(await page.evaluate(async()=>(await pdfToolboxDiagnostics()).tool),'attachments');
    await choose(page,path.join(output,'attachments-0.pdf'));
    await page.waitForFunction(()=>document.querySelectorAll('#fileList .file-row').length===1&&!document.getElementById('fileInput').disabled);
    await field(page,'attachmentMode','extract');
    await activate(page.locator('#runBtn'));
    const save=page.locator('[data-save]');
    await save.waitFor({state:'visible'});
    assert.ok(await page.locator('#resultPreviewImg').isHidden());
    assert.ok(await page.locator('#resultPreviewText').isHidden());
    assert.ok(await page.locator('#previewEmpty').isVisible());
    const [download]=await Promise.all([page.waitForEvent('download'),activate(save)]);
    assert.deepEqual(await readFile(await download.path()),await readFile(path.join(fixtures,'sample.png')));
    report.checks.push({id:'attachment-download-only',pass:true,bricks:await auditBricks(page,'attachment extract')});
  }
  const result={tool,pass:true,bricks,previewMatchesDownload:true,view:preview.view,outputs};
  if(touches.has(page)){
    if(tool==='merge')result.sections=await checkSectionLinks(page);
    result.taps=touches.get(page)-before;
    assert.ok(result.taps>=4,'Incomplete touch interaction for '+tool);
  }
  return result;
}
async function phoneCheck(page,check) {
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(output,'phone-merge.png')});
  report.checks.push({id:'phone-touch-layout-and-merge',pass:true,width:390,languages:['en','ja','zh-TW'],bricks:check.bricks,
    outputs:check.outputs,taps:check.taps,sections:check.sections});
}
try{
  if(!site)report.testedAssets=await fingerprint();
  python(['-c','import fitz,PIL,docx,openpyxl,pptx']);
  if(!requested.size||requested.has('decrypt'))python(['-c',
    "import fitz,sys; d=fitz.open(sys.argv[1]); d.save(sys.argv[2],encryption=fitz.PDF_ENCRYPT_AES_256,user_pw=sys.argv[3],owner_pw='test-owner-password')",
    path.join(fixtures,simple),path.join(output,'password-fixture.pdf'),password]);
  if(!requested.size||requested.has('blank-pages'))python(['-c',
    "import fitz,sys; d=fitz.open(sys.argv[1]); d.new_page(1,width=320,height=440); d.save(sys.argv[2])",
    path.join(fixtures,simple),path.join(output,blankFixture)]);
  browser=await chromium.launch({channel:browserChannel,ignoreDefaultArgs:['--allow-file-access-from-files']});
  report.browser={channel:browserChannel,version:browser.version()};
  const versionTab=await browser.newPage();
  await versionTab.goto('chrome://version');
  const command=await versionTab.locator('#command_line').innerText();
  assert.ok(!/--(?:allow-file-access-from-files|disable-web-security)(?:\s|=|$)/.test(command),'Browser security flags changed');
  await versionTab.context().close();
  const {context,page,baseline}=await contextAt(mobileRun);
  await page.screenshot({path:path.join(output,mobileRun?'phone-home.png':'desktop.png'),animations:'disabled'});
  await verifyBricksGuard(page);
  report.checks.push({id:'unmounted-control-rejected',pass:true});
  if(!requested.size){
    await dialogs(page,mobileRun);
    if(mobileRun)await languages(page);
  }
  for(const scenario of selected){
    const id=scenario[0];
    try {
      const completed=await exercise(page,scenario);
      const status=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
      assert.deepEqual(status,baseline,'Unexpected privacy signal during '+id+' '+JSON.stringify(status));
      if(!requested.size && mobileRun && id==='merge')await phoneCheck(page,completed);
      report.cases.push(completed);
      console.log('PASS',id);
    }catch(err){
      const state=await page.locator('#status').innerText().catch(()=>'');
      const message=safeError(err)+' '+safeError(state);
      console.error('FAIL',id,message);
      report.cases.push({tool:id,pass:false,error:message});
      await page.screenshot({path:path.join(output,'failed-'+id+'.png')}).catch(()=>{});
      await page.reload({waitUntil:'domcontentloaded'});await page.locator('[data-tool="merge"]').waitFor();
    }
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  report.checks.push({id:device+'-layout',pass:true,width:report.device.width});
  // html2canvas reads the page's computed colors. A theme can break this
  // conversion even when every control in the preview looks correct.
  if(!requested.size || requested.has('html')){
    await activate(page.locator('#themeBtn'));
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    const dark=await exercise(page,scenarios.find(([id])=>id==='html'),'-dark');
    assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),baseline);
    report.checks.push({id:device+'-dark-html',pass:true,bricks:dark.bricks,outputs:dark.outputs});
  }
  await context.close();
  if(!requested.size && !mobileRun){
    const {context:phone,page:mobile,baseline:phoneBaseline}=await contextAt(true);
    assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await mobile.screenshot({path:path.join(output,'phone-home.png'),animations:'disabled'});
    await dialogs(mobile,true);
    await languages(mobile);
    const check=await exercise(mobile,scenarios[0],'-phone');
    assert.deepEqual(await mobile.evaluate(()=>Pdf4AgentMonitor.snapshot()),phoneBaseline);
    await phoneCheck(mobile,check);
    await phone.close();
  }
  assert.equal(report.networkRequests.length,0,'Unexpected requests: '+JSON.stringify(report.networkRequests));
  assert.equal(report.pageErrors.length,0,'Browser reported uncaught JavaScript errors');
  assert.ok(report.cases.length===selected.length&&report.cases.every(x=>x.pass),'One or more outputs failed');
  if(!site)assert.deepEqual(await fingerprint(),report.testedAssets,'Runtime resources changed during the test; rebuild and rerun');
  report.pass=true;
}catch(err){
  report.error=safeError(err);
  console.error(report.error);
  const active=browser?.contexts().at(-1)?.pages().at(-1);
  if(active)await active.screenshot({path:path.join(output,'failed-ui.png')}).catch(()=>{});
  process.exitCode=1;
}
finally{
  await browser?.close();
  report.finished=new Date().toISOString();
  const json=JSON.stringify(report,null,2)+'\n';
  await writeFile(path.join(output,'report.json'),json);
  if(reportPath){await mkdir(path.dirname(reportPath),{recursive:true});await writeFile(reportPath,json);}
  if(record&&report.pass)await writeFile(recordFile,json);
  console.log(site?'Hosted UI:':'File UI:',report.cases.filter(c=>c.pass).length+'/'+selected.length,report.pass?'PASS':'FAIL');
}
