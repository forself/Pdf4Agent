// node tests/translation-ui.mjs [chrome|msedge] [extracted application root]
// Uses the unmodified dist/Pdf4Agent-translation.zip and the application's own UI.
import {auditBricks} from './bricks-runtime.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {chromium} from 'playwright';

const repo=fileURLToPath(new URL('../',import.meta.url));
const noGPU=process.env.PDF4AGENT_NO_WEBGPU==='1';
const channel=process.argv[2]||'chrome',root=path.resolve(process.argv[3]||repo);
const pack=path.join(repo,'dist/Pdf4Agent-translation.zip');
const samples={'zh-Hant':'今天的天氣很好。',en:'The weather is nice today.',ja:'今日は天気がいいです。'};
const expected={'zh-Hant':/天氣/,en:/weather/i,ja:/天気/};
const sources=[samples.en,'I am reading a book at the library.'];

async function fixture(){
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  for(const text of sources)pdf.addPage().drawText(text,{font,size:16,x:60,y:680});
  return {name:'reading.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())};
}

async function readback(bytes,translations){
  const pdf=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise;
  const compact=text=>text.replace(/\s/gu,'');
  try{
    assert.equal(pdf.numPages,sources.length);
    for(const [i,line] of sources.entries()){
      const content=await (await pdf.getPage(i+1)).getTextContent();
      const text=compact(content.items.map(item=>item.str).join(''));
      for(const value of [line,translations[i]])assert.ok(text.includes(compact(value)),text);
    }
  }finally{await pdf.destroy();}
}

async function exercise(browser,site,offline){
  const viewport=offline?{width:390,height:844}:{width:1440,height:1000};
  const page=await browser.newPage({viewport,offline,hasTouch:offline,isMobile:offline,serviceWorkers:'block',locale:'zh-TW'});
  const issues=[];
  page.setDefaultTimeout(20000);
  page.on('pageerror',error=>issues.push(error.message));
  page.on('websocket',()=>issues.push('WebSocket'));
  await page.context().route(/^https?:/,route=>{
    const request=route.request();
    if(!offline&&request.method()==='GET'&&request.url().startsWith(site+'/'))return route.continue();
    issues.push(request.method()+' '+request.url());
    return route.abort();
  });
  const at=selector=>page.locator(selector);
  const press=selector=>offline?at(selector).tap():at(selector).click();
  const action=key=>press('[data-mt="'+key+'"]:visible');
  const source=at('#mtSource'),result=at('#mtTranslation'),status=at('#mtStatus');
  async function check(){
    assert.deepEqual(issues,[]);
    assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot().events),[]);
    assert.equal(await at('#privacyDialog[open]').count(),0);
    if(offline)assert.ok(await at('html[data-privacy-gate="open"] #privacyBar[data-level="sensitive"]').isVisible());
    const overflows=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#translationDialog[open],#mtEdit,.mt-body,#mtPdf')]
      .filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>[el.id||el.tagName,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(overflows,[],viewport.width+'px horizontal overflow');
  }
  async function ready(error=false){
    await at('#mtProgress[hidden]').waitFor({state:'attached',timeout:120000});
    assert.equal(await at('#mtStatus.mt-error').isVisible(),error,await status.textContent());
  }
  async function choose(key,file){
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),action(key)]);
    await chooser.setFiles(file);
  }
  async function download(key,extension){
    const [file]=await Promise.all([page.waitForEvent('download'),action(key)]);
    assert.ok(file.suggestedFilename().endsWith('.'+extension));
    return readFile(await file.path());
  }
  async function route(from,to){
    for(const [field,value] of [['From',from],['To',to]]){
      const id='#mt'+field;
      await press(id+'Language');
      await press(id+' [role="option"][data-value="'+value+'"]');
    }
    assert.equal(await source.getAttribute('lang'),from);
    assert.equal(await result.getAttribute('lang'),to);
    assert.equal(await at('#mtVia').isVisible(),from!=='en'&&to!=='en');
  }
  async function run(){
    await action('run');await ready();
    assert.ok(await result.isEditable(),await status.textContent());
    assert.ok(await at('#mtExports').isVisible());
  }
  try{
    await page.goto(offline?pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1':site);
    if(offline)await at('html[data-privacy-gate="open"]').waitFor();
    await press('#translateOpen');
    await at('#translationDialog[open]').waitFor();
    const dialog=await auditBricks(page,'translation controls');
    for(const [type,count] of Object.entries({Dropdown:3,Checkbox:offline?4:5,TextArea:2,FileInput:4,Disclosure:2,Progress:1,Slider:1})){
      assert.ok(dialog.types[type]>0,type);
      assert.equal(await at('#translationDialog [data-bricks-mounted="'+type+'"]').count(),count,type);
    }
    assert.equal(await at('#mtAutosaveInput').count(),offline?0:1);
    assert.equal(await at('#mtDownload').isVisible(),!offline);
    assert.equal(await result.isEditable(),false);
    if(offline)assert.equal(await at('#mtDownload').getAttribute('href'),null);
    await check();

    assert.ok(await at('#mtComputeSelect').isVisible());
    const processor=async value=>{
      await press('#mtComputeSelect');
      await press('#mtCompute [role="option"][data-value="'+value+'"]');
      assert.equal(await at('#mtComputeHint').isVisible(),value==='gpu');
    };
    await processor('gpu');await processor('cpu');await processor('auto');
    if(noGPU)await processor('gpu');
    await page.evaluate(()=>{window.selectedProcessors=[];addEventListener('model4agent-translation-backend',e=>selectedProcessors.push(e.detail));});
    await source.fill(samples['zh-Hant']);
    await action('run');await ready(true);
    await choose('select',{name:'broken.zip',mimeType:'application/zip',buffer:Buffer.from('PK incomplete')});
    await ready(true);
    assert.match(await status.textContent(),/Pdf4Agent-translation\.zip/);
    assert.equal(await at('#mtPackRow.mt-ready').count(),0);
    await choose('select',pack);
    await at('#mtPackRow.mt-ready').waitFor();
    await ready();
    assert.ok(await at('#mtPackRow.mt-ready').isVisible());
    const long=Array(30).fill(samples['zh-Hant']).join('\n');
    await source.fill(long);
    await action('run');
    await at('#mtProgress:visible').waitFor();
    await action('cancel');await ready();
    assert.match(await status.textContent(),/取消/);
    assert.equal(await source.inputValue(),long);
    assert.equal(await at('#mtExports').isVisible(),false);

    await run();
    assert.match(await result.inputValue(),expected.en);
    assert.match(await at('#mtActual').textContent(),/CPU/);
    const device=await page.evaluate(()=>selectedProcessors.at(-1));
    assert.equal(device.requested,noGPU?'gpu':'auto');
    assert.equal(device.backend,'cpu');
    if(noGPU){assert.equal(device.reason,'gpu-unavailable');await processor('auto');}
    assert.equal((await result.inputValue()).split('\n').length,30);
    await action('reset');
    assert.equal(await source.inputValue(),'');
    assert.ok(await at('#mtPackRow.mt-ready').isVisible());

    for(const from of Object.keys(samples))for(const to of Object.keys(samples)){
      if(from===to)continue;
      await route(from,to);
      await source.fill(samples[from]);await run();
      const translation=await result.inputValue();
      assert.match(translation,expected[to]);
      if(to==='ja')assert.match(translation,/\p{Script=Hiragana}/u);
      const pivoted=from!=='en'&&to!=='en';
      assert.equal(await at('#mtIntermediate').isVisible(),pivoted);
      const row={page:1,source:samples[from],translation,ocr:false};
      if(pivoted){
        row.pivot=await at('#mtEnglish').innerText();
        assert.match(row.pivot,expected.en);
      }
      assert.deepEqual(JSON.parse(await download('json','json')),{source:from,target:to,pages:[row]});
      await check();
      await source.fill(samples[from]+' 987');
      assert.equal(await result.inputValue(),'');
      assert.equal(await result.isEditable(),false);
      assert.equal(await at('#mtExports').isVisible(),false);
      assert.equal(await at('#mtIntermediate').isVisible(),false);
      console.log('PASS',channel,viewport.width,from,'→',to,translation);
    }

    await route('en','ja');
    await choose('upload',await fixture());await ready();
    assert.equal(await source.inputValue(),sources[0]);
    await run();
    const first=await result.inputValue();
    assert.match(first,expected.ja);
    const edited=first+' 確認済み 8721';
    await result.fill(edited);
    await action('next');
    assert.equal(await source.inputValue(),sources[1]);
    const second=await result.inputValue();
    assert.match(second,/図書館/);
    await source.fill(sources[1]+' 987');
    await source.fill(sources[1]);
    await run();
    assert.equal(await result.inputValue(),second);
    await action('back');
    assert.equal(await result.inputValue(),edited);
    const txt=await download('txt','txt');
    assert.equal(txt.toString(),sources[0]+'\n\n'+edited+'\n\f\n'+sources[1]+'\n\n'+second);
    await action('preview');await ready();
    const image=at('#mtPageImage');
    await image.waitFor();
    await image.evaluate(img=>img.decode());
    const preview=await image.getAttribute('src');
    await check();
    await action('next');await ready();
    assert.notEqual(await image.getAttribute('src'),preview);
    await action('back');await ready();
    assert.equal(await image.getAttribute('src'),preview);
    const bytes=await download('save','pdf');
    await readback(bytes,[edited,second]);
    assert.ok(await page.evaluate(async data=>{
      const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
      return (await PDFTools.thumbnail(bytes,0,1.25)).url===document.querySelector('#mtPageImage').src;
    },bytes.toString('base64')),'Rendered download differs from the preview');
    await action('editing');
    assert.equal(await result.inputValue(),edited);
    await action('swap');
    assert.equal(await source.getAttribute('lang'),'ja');
    assert.equal(await result.getAttribute('lang'),'en');
    assert.equal(await at('#mtExports').isVisible(),false);
    await action('close');await press('#translateOpen');
    assert.equal(await source.inputValue(),'');
    assert.equal(await at('#mtPackRow.mt-ready').count(),0);
    await action('close');await check();
    console.log('PASS',channel,offline?'file offline sensitive':'HTTP','pack verification, cancellation, pivot JSON, edits, TXT and matching PDF preview, privacy');
  }catch(error){
    console.error(channel,viewport,issues,await status.allTextContents());
    throw error;
  }finally{await page.close();}
}

const browser=await chromium.launch({channel,args:noGPU?['--disable-gpu']:[],ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
try{
  const [line]=await once(server.stdout,'data');
  const site=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  for(const offline of [false,true])await exercise(browser,site,offline);
}finally{server.kill();await browser.close();}
