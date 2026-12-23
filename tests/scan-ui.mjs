// Real document engine + Chromium's generated video source. No camera hardware or private documents.
import {chromium} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {auditBricks} from './bricks-runtime.mjs';
import assert from 'node:assert/strict';
import {fixtures} from './scan-fixture.mjs';

const channel=process.argv[2]||'chrome', home=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(process.argv[3]||home);
const output=path.join(home,'output/scan-'+channel);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
try {
  const [data]=await once(server.stdout,'data');
  const site=data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  for (const [url,width,height] of [[pathToFileURL(path.join(root,'index.html')).href,390,844],[site,1440,1000]]) {
    const local=url.startsWith('file:');
    const p=await browser.newPage({hasTouch:true,viewport:{width,height},offline:local,serviceWorkers:'block'});
    p.setDefaultTimeout(20000);
    const issues=[];
    const btn=key=>p.locator('[data-scan="'+key+'"]');
    const action=key=>p.locator('#scanLive [data-action="'+key+'"]');
    const corner=p.locator('[data-handle="0"]');
    const pos=()=>corner.evaluate(b=>parseFloat(b.style.left));
    const ready=()=>p.waitForFunction(()=>!document.querySelector('#runBtn').disabled && document.querySelector('#cancelBtn').classList.contains('hidden'));
    const pageCount=n=>p.waitForFunction(n=>document.querySelectorAll('#scanStrip button').length===n,n);
    p.on('pageerror',e=>issues.push(e.message));
    p.on('request',r=>{if (/^https?:/.test(r.url()) && (local || !r.url().startsWith(site+'/') || r.method()!=='GET'))issues.push(r.method()+' '+r.url());});
    await p.goto(url);
    await p.tap('[data-tool="scan"]');
    await p.locator('#workspace').waitFor();
    const [note,blank]=(await p.evaluate(fixtures)).map((base,i)=>({name:(i?'blank':'scan')+'.png',mimeType:'image/png',buffer:Buffer.from(base,'base64')}));
    assert.equal(await p.locator('#fileInput').getAttribute('capture'),null);
    assert.equal(await p.locator('#scanCamera').getAttribute('capture'),'environment');
    await p.setInputFiles('#fileInput',[note,blank]);
    await pageCount(2); await ready();
    assert.ok(await pos()>10 && await pos()<30,'expected automatic alignment');
    const screenshot=async label=>{
      await p.locator('#scanEditor').evaluate(e=>e.scrollIntoView({block:'start'}));
      await p.waitForTimeout(150);
      await p.screenshot({path:path.join(output,width+'-'+label+'.png')});
    };
    await screenshot('corners');
    const scanControls=await auditBricks(p,'scan corners');
    assert.ok(scanControls.types.NativeDialog>=2 && scanControls.types.FileInput>=2);
    const box=await corner.boundingBox();
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await p.mouse.down();
    const old=await pos();
    await p.mouse.move(box.x+box.width/2+15,box.y+box.height/2+3,{steps:5});
    assert.equal(await p.locator('#scanLens').isVisible(),true);
    await p.mouse.up();
    assert.ok(await pos()>old);
    const moved=await pos();
    await corner.press('ArrowLeft');assert.ok(await pos()<moved);
    await btn('full').tap();await p.waitForFunction(()=>parseFloat(document.querySelector('[data-handle="0"]').style.left)===0);
    await btn('detect').tap();await ready();assert.ok(await pos()>10);
    await btn('enhance').tap();await ready();
    await screenshot('corrected');
    await btn('all').tap();
    await btn('later').tap();
    await ready();
    assert.equal(await p.locator('#scanStrip button').last().getAttribute('aria-pressed'),'true');
    await p.locator('#scanStrip button').first().tap();
    assert.equal(await btn('enhance').getAttribute('aria-pressed'),'true');
    await btn('bw').tap();
    await p.locator('#scanStrip button').last().tap();
    assert.equal(await btn('enhance').getAttribute('aria-pressed'),'true');
    await btn('rotate').tap();await ready();
    await p.waitForFunction(()=>document.querySelector('#scanSurface').width>document.querySelector('#scanSurface').height);
    for (const locale of ['zh-Hant','en','ja']) {
      if(locale!=='zh-Hant') {
        await p.locator('#language-select').focus();
        for (const key of ['Enter','ArrowDown','Enter']) await p.keyboard.press(key);
        await p.waitForFunction(lang=>document.documentElement.lang===lang,locale);
      }
      if (locale==='en') await p.tap('#themeBtn');
      for (const [w,h] of [[320,740],[390,844],[768,1024],[1024,768],[1440,920]]) {
        await p.setViewportSize({width:w,height:h});
        await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),locale+' overflow '+w);
        assert.equal(await btn('enhance').getAttribute('aria-pressed'),'true');
        if(local && w===390)await screenshot(locale+'-mobile');
      }
    }
    await p.setViewportSize({width,height});
    const preview=await p.evaluate(()=>pdfToolboxDiagnostics());
    await p.tap('#runBtn');
    const [download]=await Promise.all([p.waitForEvent('download'),p.locator('[data-save="0"]').tap()]);
    const bytes=await readFile(await download.path());
    assert.equal((await PDFDocument.load(bytes)).getPageCount(),2);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),preview.previewResults[0].sha256);
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),btn('retake').tap()]);
    await chooser.setFiles(note);await ready();await pageCount(2);
    await btn('remove').tap();await pageCount(1);
    await p.tap('#clearBtn');await pageCount(0);
    await p.tap('label[for="scanAutoInput"]');
    await p.setInputFiles('#fileInput',note);await ready();assert.equal(await pos(),0);
    await p.tap('#clearBtn');
    if (await btn('series').isVisible()) {
      await btn('series').tap();
      await p.waitForFunction(()=>document.querySelector('#scanLive video').readyState>=2);
      await p.evaluate(()=>{ window.cameraTrack=document.querySelector('#scanLive video').srcObject.getVideoTracks()[0]; });
      await action('snap').tap();await action('snap').tap();await action('undo').tap();await action('snap').tap();
      await action('done').tap();
      assert.equal(await p.evaluate(()=>window.cameraTrack.readyState),'ended');
      await pageCount(2);await ready();
      console.log('PASS multi-shot, undo, track stopped');
    } else throw Error('Camera API missing in test browser');
    await p.tap('#runBtn');await p.tap('#scanToOcr');
    await p.waitForFunction(()=>document.querySelector('#ocrStartBtn').offsetWidth>0 && !document.querySelector('#runBtn').disabled);
    assert.deepEqual(issues,[]);
    assert.deepEqual((await p.evaluate(()=>Pdf4AgentMonitor.snapshot())).events,[]);
    console.log('PASS',channel,local?'file offline':'HTTP','corners, keys, filters, reorder, rotate, same PDF bytes, retake, manual, OCR handoff');
    await p.close();
  }
} finally {server.kill();await browser.close();}
