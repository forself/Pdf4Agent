// Real local HTTP, pinned asset bytes, an intentional first-transfer failure,
// two refused script substitutions and cancellation during the retry delay.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../',import.meta.url));
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
const browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome'});
try{
  const site=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const page=await browser.newPage({serviceWorkers:'block'}),issues=[];
  page.on('pageerror',e=>issues.push(e.message));
  page.on('request',r=>{
    const u=new URL(r.url());
    if(/^https?:$/.test(u.protocol)&&(u.origin!==site||r.method()!=='GET'))issues.push(r.resourceType());
  });
  await page.goto(site);
  await page.locator('#knowledgeOpen').waitFor();
  const targets=['vendor/pdfjs/pdf.mjs','vendor/pdfjs/pdf.worker.mjs','vendor/tesseract/tesseract.esm.min.js',
    'js/pdf-ocr.js','js/ocr-runtime.js','vendor/tesseract/tesseract-core-lstm.wasm.js','vendor/tesseract/lang/eng.traineddata.gz'];
  const attempts={};
  for(const path of targets){
    const times=attempts[path]=[];
    await page.route(site+'/'+path,route=>{
      times.push(Date.now());
      return times.length===1?route.abort('connectionreset'):route.continue();
    });
  }
  const result=await page.evaluate(async()=>{
    await pdfToolboxPrepare('ocr');
    await Pdf4AgentResources.pdfjs();
    const canvas=document.createElement('canvas');
    canvas.width=600;canvas.height=160;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,600,160);
    ctx.fillStyle='black';ctx.font='54px Arial';ctx.fillText('HELLO WORLD',18,92);
    const response=await PDFOCR.recognizeLines(canvas,{language:'eng',layout:'line'});
    return response.map(row=>row.text).join(' ');
  });
  assert.match(result,/HELLO WORLD/);
  for(const [file,times] of Object.entries(attempts)){
    assert.equal(times.length,2,file);
    assert(times[1]-times[0]>=330,file);
  }
  let altered=0;
  await page.route(site+'/js/pdf-html.js',route=>{
    altered++;
    return route.fulfill({status:200,contentType:'text/javascript',body:'window.unverifiedCode=true;'});
  });
  const bad=await page.evaluate(async()=>{
    const reason=async path=>{
      try{await Pdf4AgentResources.script(path);return 'accepted';}catch(error){return error.reason;}
    };
    return [await reason('js/pdf-html.js'),!!window.unverifiedCode,await reason('https://invalid.example/untrusted.js')];
  });
  assert.deepEqual(bad,['gpu-resource',false,'gpu-origin']);
  assert.equal(altered,2);
  let cancelled=0;
  await page.route(site+'/js/pdf-security.js',async route=>{
    cancelled++;
    await route.abort('connectionreset');
    await page.evaluate(()=>setTimeout(()=>window.testAbort.abort(),45));
  });
  const code=await page.evaluate(async()=>{
    const control=window.testAbort=new AbortController();
    try{await Pdf4AgentResources.script('js/pdf-security.js',control.signal);return 'accepted';}
    catch(error){return error.name;}
  });
  assert.equal(code,'AbortError');
  await new Promise(resolve=>setTimeout(resolve,500));
  assert.equal(cancelled,1);
  assert.deepEqual(issues,[]);
  console.log('PASS same-origin retry, verified PDF.js and Tesseract, real OCR, invalid origin, tampering and cancelled retry');
}finally{await browser.close();server.kill();}
