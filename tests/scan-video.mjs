// node tests/scan-video.mjs [chrome|msedge] [extracted app root]
// Exercise the production scan and OCR tools. No microphone, hardware camera,
// uploaded document or sample binary is needed. Only getUserMedia is replaced.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {chromium} from 'playwright';
import {videoFixture} from './scan-video-fixture.mjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
const channel=process.argv[2]||'chrome',root=path.resolve(process.argv[3]||repo);
const out=path.join(repo,'output/playwright/scan-video-'+channel);
const compact=s=>s.replace(/\s/gu,'');
await mkdir(out,{recursive:true});

async function readPDF(data,n) {
  const pdf=await getDocument({data:new Uint8Array(data),isEvalSupported:false}).promise;
  try {
    assert.equal(pdf.numPages,n);
    const pages=[];
    for(let i=1;i<=n;i++) {
      const page=await pdf.getPage(i);
      const text=await page.getTextContent();
      pages.push(compact(text.items.map(item=>item.str).join('')));
    }
    return pages;
  } finally {await pdf.destroy();}
}

// Decode two known, unobstructed pages from the generated clip. Stream them
// individually until the app announces each capture. This avoids depending on
// a specific CPU speed and also exercises duplicate suppression.
async function installCamera(encoded) {
  const v=document.createElement('video');
  const once=name=>new Promise((resolve,reject)=>{
    v.addEventListener(name,()=>resolve(),{once:true});
    v.onerror=()=>reject(Error(v.error.message));
  });
  const blob=new Blob([Uint8Array.from(atob(encoded),a=>a.charCodeAt(0))],{type:'video/webm'});
  v.src=URL.createObjectURL(blob);
  await once('loadeddata');
  const canvas=()=>{
    const c=document.createElement('canvas');
    c.width=v.videoWidth;c.height=v.videoHeight;
    return c;
  };
  const output=canvas(),frames=[];
  for(const time of [1,4.2]) {
    v.currentTime=time;await once('seeked');
    const c=canvas();
    c.getContext('2d').drawImage(v,0,0);
    frames.push(c);
  }
  URL.revokeObjectURL(v.src);
  v.removeAttribute('src');v.load();
  const camera=window.testCamera={page:0,tracks:[],calls:[]};
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async config=>{
    camera.calls.push(config);
    if(camera.reject)throw new DOMException('Test denial','NotAllowedError');
    if(camera.wait)await new Promise(resolve=>camera.grant=resolve);
    const stream=output.captureStream(12),track=stream.getVideoTracks()[0];
    camera.tracks.push(track);
    const timer=setInterval(()=>{
      if(track.readyState==='ended')return clearInterval(timer);
      output.getContext('2d').drawImage(frames[camera.page],0,0);
    },80);
    return stream;
  }});
}

async function test(browser,url,width,height,clips) {
  const local=url.startsWith('file:');
  const p=await browser.newPage({offline:local,locale:'zh-TW',serviceWorkers:'block',hasTouch:true,viewport:{width,height}});
  p.setDefaultTimeout(25000);
  const issues=[];
  p.on('pageerror',e=>issues.push(e.message));
  p.on('websocket',()=>issues.push('WebSocket'));
  await p.route(/^https?:/,route=>{
    const r=route.request();
    if(!local && r.method()==='GET' && r.url().startsWith(url+'/'))return route.continue();
    issues.push(r.method()+' '+r.url());return route.abort();
  });

  const dialog=p.locator('#scanBook');
  const book=k=>p.locator('[data-book="'+k+'"]');
  const pages=p.locator('#bookStrip button');
  const choices=p.locator('#bookChoices button');
  const step=type=>p.locator('#scanBook[open][data-step="'+type+'"]').waitFor({timeout:90000});
  const status=()=>p.locator('#bookStatus').textContent({timeout:1000});
  const photoCount=n=>p.waitForFunction(n=>document.querySelectorAll('#scanStrip button').length===n,n);
  async function cancel() {
    await book('cancel').tap();
    await dialog.waitFor({state:'hidden'});
    await photoCount(0);
  }
  async function shot(label) {
    await p.screenshot({path:path.join(out,width+'-'+label+'.png')});
  }
  async function checkLayout() {
    for(const [w,h] of [[320,740],[390,844],[768,1024],[width,height]]) {
      await p.setViewportSize({width:w,height:h});
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1),
        'Dialog or page overflows at '+w+'px');
    }
  }
  async function videoReview(clip) {
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),book('import').tap()]);
    await picker.setFiles(clip);
    await p.waitForFunction(()=>document.querySelector('#bookProgress')?.value>0);
    await step('review');
    assert.equal(await pages.count(),3,await status());
    await pages.last().tap();
    await p.waitForFunction(()=>document.querySelector('#bookFrame')?.naturalWidth>0);
  }
  // Compare only within the paper, excluding the desk and the part of the
  // tab outside the document. DocAligner removes the desk in the next step.
  const tabPixels=()=>p.locator('#bookFrame').evaluate(async img=>{
    await img.decode();
    const c=document.createElement('canvas');
    c.width=720;c.height=900;
    const ctx=c.getContext('2d');
    ctx.drawImage(img,-280,-30);
    const {data}=ctx.getImageData(10,0,700,900);
    let n=0;
    for(let i=0;i<data.length;i+=4)if(data[i]-data[i+2]>64)n++;
    return n;
  });
  async function commit(n) {
    await book('apply').tap();
    await dialog.waitFor({state:'hidden'});
    await photoCount(n);
    await p.waitForFunction(()=>!document.querySelector('#runBtn').disabled &&
      document.querySelector('#cancelBtn').classList.contains('hidden'),null,{timeout:90000});
    await p.locator('#scanSheet').waitFor();
  }
  async function download() {
    const [d]=await Promise.all([p.waitForEvent('download'),p.tap('[data-save="0"]')]);
    assert.match(d.suggestedFilename(),/\.pdf$/i);
    return readFile(await d.path());
  }
  async function save(n) {
    const before=await p.evaluate(()=>pdfToolboxDiagnostics());
    await p.tap('#runBtn');
    const data=await download();
    if(!local)assert.equal(createHash('sha256').update(data).digest('hex'),before.previewResults[0].sha256);
    assert.deepEqual(await readPDF(data,n),Array(n).fill(''));
  }
  async function checkOCR() {
    await p.tap('#scanToOcr');
    await p.locator('#ocrStartBtn:enabled').waitFor();
    await p.tap('#select-layout');
    await p.tap('.dropdown__menu:visible [data-value="block"]');
    await p.tap('#ocrStartBtn');
    await p.locator('#resultPreviewText').waitFor({timeout:180000});
    const text=await readPDF(await download(),3);
    for(const [i,code] of ['2158','3612','7843'].entries()) {
      if(i)await p.tap('#previewNextBtn');
      assert.ok(text[i].includes(code),JSON.stringify(text));
      assert.match(text[i],/\p{Script=Han}/u);
      await p.waitForFunction(expected=>document.querySelector('#resultPreviewText').textContent.replace(/\s/gu,'')===expected,text[i]);
    }
    assert.ok(text[2].includes('十萬元'),text[2]);
    console.log('OCR',text);
  }
  async function camera() {
    await p.evaluate(installCamera,clips[0].buffer.toString('base64'));
    const stopped=async n=>p.waitForFunction(n=>testCamera.tracks.length===n &&
      testCamera.tracks.every(track=>track.readyState==='ended'),n);
    await p.evaluate(()=>testCamera.reject=true);
    await book('live').tap();await step('error');
    assert.match(await status(),/相機/);
    await cancel();
    await p.evaluate(()=>{testCamera.reject=false;testCamera.wait=true;});
    await book('live').tap();await p.waitForFunction(()=>!!testCamera.grant);
    await cancel();
    await p.evaluate(()=>{testCamera.wait=false;testCamera.grant();});
    await stopped(1);
    await book('live').tap();
    await p.waitForFunction(()=>document.querySelector('#scanBook video').readyState>=2);
    await cancel();await stopped(2);
    await book('live').tap();
    await p.waitForFunction(()=>document.querySelector('#scanBook video').readyState>=2);
    await p.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    await stopped(3);await cancel();
    await book('live').tap();
    await book('capture').tap();
    await p.locator('[data-book=finish]:enabled').waitFor();
    await p.waitForTimeout(1650);
    await book('finish').tap();await step('review');await stopped(4);
    assert.equal(await pages.count(),1,'Manual capture should suppress automatic duplicates');
    await cancel();
    await book('live').tap();
    await p.locator('[data-book=finish]:enabled').waitFor();
    await shot('live');
    // Leave the same page still for another full capture cycle.
    await p.waitForTimeout(1650);
    assert.match(await p.locator('#bookCount').innerText(),/1/);
    await p.evaluate(()=>testCamera.page=1);
    await p.waitForFunction(()=>/2/.test(document.querySelector('#bookCount').textContent));
    await book('finish').tap();await step('review');await stopped(5);
    assert.equal(await pages.count(),2);
    assert.ok(await p.evaluate(()=>testCamera.calls.length===6 && testCamera.calls.every(c=>c.audio===false && !!c.video)));
    await book('both').tap();
    await p.locator('#bookSpine').press('ArrowRight');
    await p.tap('label[for="bookRtl"]');
    await book('all').tap();
    await commit(4);
    const widths=await p.locator('#scanStrip img').evaluateAll(images=>Promise.all(images.map(async img=>{
      const copy=new Image();copy.src=img.src;await copy.decode();return copy.naturalWidth;
    })));
    assert.deepEqual(widths,[627,653,627,653],'51% gutter split, right page first');
    await save(4);
    await p.tap('#clearBtn');await photoCount(0);
    if(local) {
      await book('live').tap();
      await p.waitForFunction(()=>document.querySelector('#scanBook video').readyState>=2);
      await p.context().setOffline(false);
      await p.locator('#privacyDialog[open]').waitFor();
      await stopped(6);
      assert.equal(await dialog.evaluate(d=>d.open),false,'Reconnection must discard camera session');
      await p.context().setOffline(true);
      await p.locator('#privacyDialog').waitFor({state:'hidden'});
      await photoCount(0);
    }
  }

  try {
    await p.goto(url);
    await p.tap('[data-tool=scan]');
    await p.locator('#workspace').waitFor();
    assert.equal(await p.evaluate(()=>Pdf4AgentPrivacy.sensitive),local);
    await p.setInputFiles('#bookFile',{name:'broken.webm',mimeType:'video/webm',buffer:Buffer.from('invalid')});
    await step('error');assert.match(await status(),/影片/);await cancel();
    await p.setInputFiles('#fileInput',clips[0]);
    await p.locator('#bookProgress').waitFor();
    await cancel();

    await camera();
    if(local) {
      await videoReview(clips[1]);
      assert.match(await p.locator('#bookWarning').innerText(),/遮擋/);
      const kept=await tabPixels();
      assert.ok(kept>12000,'A persistent cover must remain visible');
      console.log('Fixed obstruction pixels on paper',kept);
      await shot('covered');
      await cancel();
    }
    await videoReview(clips[0]);
    await checkLayout();await shot('review');
    await Promise.all([step('checking'),book('palm').tap()]);
    await step('review');
    const result=await p.locator('#bookPalmResult').innerText();
    assert.match(result,/完成|手掌/);
    assert.doesNotMatch(result,/失敗/);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot().events),[]);
    assert.ok(await choices.count()>=3);
    const restored=await tabPixels();
    assert.ok(restored<500,'Temporary obstruction should clear');
    const initial=await p.locator('#bookFrame').getAttribute('src');
    await choices.last().tap();
    await p.waitForFunction(before=>document.querySelector('#bookFrame').src!==before,initial);
    const original=await tabPixels();
    console.log('Temporary obstruction pixels on paper',{original,restored});
    assert.ok(original>12000,'Candidate must be the original frame');
    await choices.first().tap();
    await book('both').tap();await book('single').tap();
    await book('seek').tap();
    await p.locator('#bookTime').press('ArrowLeft');
    await book('insert').tap();await step('review');
    assert.equal(await pages.count(),4);
    await book('seek').tap();
    await p.locator('#bookTime').press('ArrowRight');
    await book('replace').tap();await step('review');
    assert.equal(await pages.count(),4);
    await book('remove').tap();
    assert.equal(await pages.count(),3);

    await commit(3);
    const x=await p.locator('[data-handle="0"]').evaluate(b=>parseFloat(b.style.left));
    assert.ok(x>12 && x<31,'DocAligner expected to crop the desk, got '+x);
    await save(3);
    await checkOCR();
    assert.deepEqual(issues,[]);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot().events),[]);
    console.log('PASS',channel,local?'offline sensitive':'HTTP','cancel, live, spread, frame selection, video, PDF, OCR preview and searchable PDF');
  } catch(error) {
    await shot('failure');
    console.error('Status',await status().catch(()=>''),issues);
    throw error;
  } finally {await p.close();}
}

const browser=await chromium.launch({channel,args:['--use-fake-device-for-media-stream'],ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
try {
  const [data]=await once(server.stdout,'data');
  const site=data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const maker=await browser.newPage({offline:true});
  await maker.goto(pathToFileURL(path.join(root,'README.md')).href);
  const clips=[];
  for(const persistent of [false,true])clips.push({
    name:persistent?'covered.webm':'turn.webm',mimeType:'video/webm',
    buffer:Buffer.from(await maker.evaluate(videoFixture,persistent),'base64')
  });
  await maker.close();
  await test(browser,site,1440,1000,clips);
  await test(browser,pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1',390,844,clips);
} finally {server.kill();await browser.close();}
