// node tests/scan-unwarp.mjs [chrome|msedge] [path to Pdf4Agent-uvdoc.zip] [extracted app]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const repo=fileURLToPath(new URL('../',import.meta.url));
const channel=process.argv[2] || process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome';
const pack=path.resolve(process.argv[3] || path.join(repo,'dist/Pdf4Agent-uvdoc.zip'));
const cwd=path.resolve(process.argv[4] || repo);
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd,env:{...process.env,PORT:'0'},windowsHide:true,
  stdio:['ignore','pipe','inherit']});

async function exercise() {
  const picker=document.getElementById('testUvPack');
  const model=await PdfUVPack.load(picker.files[0]);
  picker.remove();
  const source=document.createElement('canvas');
  const paper=document.createElement('canvas');
  source.width=paper.width=1000;
  source.height=paper.height=1450;
  const {width:W,height:H}=source;
  const ctx=source.getContext('2d');
  const flat=paper.getContext('2d');
  flat.fillStyle='#faf8ee';
  flat.fillRect(0,0,W,H);
  flat.fillStyle='#222';
  flat.font='bold 48px serif';
  flat.fillText('REFERENCE DOCUMENT  01',90,140);
  flat.font='24px serif';
  for (let j=0;j<33;j++) flat.fillText('The curved image grid should be straight after geometric restoration '+(j+1),90,200+34*j);
  flat.fillStyle='#999';
  flat.fillRect(80,168,830,3);
  flat.fillRect(80,1340,830,3);
  function draw(amplitude) {
    ctx.fillStyle='#654';
    ctx.fillRect(0,0,W,H);
    for (let i=0;i<W;i++) {
      const y=amplitude*Math.sin(Math.PI*i/(W-1));
      ctx.drawImage(paper,i,0,1,H,i,Math.max(0,-amplitude)+y,1,H-Math.abs(amplitude));
    }
  }

  // Known original y displacement. For each corrected row calculate the
  // standard deviation of recovered vertical positions in source pixels,
  // excluding the border. A global page translation does not reduce curvature.
  function rowResidual(grid,amplitude) {
    const {width:w,height:h,data}=grid;
    let sum=0, rows=0;
    for (let j=6; j<h-6; j++) {
      const ys=[];
      for (let i=3; i<w-3; i++) {
        const k=2*(j*w+i);
        const x=data?data[k]:i/(w-1),y=data?data[k+1]:j/(h-1);
        ys.push(y*H-amplitude*Math.sin(Math.PI*x));
      }
      const mean=ys.reduce((a,b)=>a+b,0)/ys.length;
      sum+=Math.sqrt(ys.reduce((n,y)=>n+(y-mean)**2,0)/ys.length);
      rows++;
    }
    return sum/rows;
  }
  const results=[];
  for (const amplitude of [84,-64,0]) {
    draw(amplitude);
    const start=performance.now(),progress=[];
    const grid=await PdfScanUnwarp.infer(source,{model,onProgress:p=>progress.push(p)});
    const {width,height,data}=grid;
    if (!(data instanceof Float32Array) || data.length!==2*width*height ||
        !data.every(x=>x>=0 && x<=1)) throw Error('Grid format');
    let folds=0;
    for (let j=0; j<height-1; j++) for (let i=0; i<width-1; i++) {
      const k=2*(j*width+i),v=k+2*width;
      const area=(data[k+2]-data[k])*(data[v+1]-data[k+1])-(data[k+3]-data[k+1])*(data[v]-data[k]);
      if (area<=0) folds++;
    }
    results.push({amplitude,width,height,folds,ms:Math.round(performance.now()-start),
      before:rowResidual({width,height},amplitude),after:rowResidual(grid,amplitude),progress});
  }
  async function failure(options) {
    try { await PdfScanUnwarp.infer(source,options); }
    catch (e) { return e.name; }
    return 'unexpected success';
  }
  const ac=new AbortController();
  const cancelled=await failure({model,signal:ac.signal,onProgress:p=>{if (p>=0.60) ac.abort();}});
  const disposed=await failure({model,onProgress:p=>{if (p>=0.40) PdfScanUnwarp.dispose();}});
  const changed=model.slice(0);
  new Uint8Array(changed)[1000]^=1;
  const invalid=await failure({model:changed});
  draw(84);
  const retry=await PdfScanUnwarp.infer(source,{model});
  PdfScanUnwarp.dispose();
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',model)),v=>v.toString(16).padStart(2,'0')).join('');
  return {results,cancelled,disposed,invalid,retry:rowResidual(retry,84),intact:sha===PdfUVPack.modelSha256};
}

try {
  const [message]=await once(server.stdout,'data');
  const origin=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  const offline=pathToFileURL(path.join(cwd,'index.html')).href+'?sensitive=1';
  for (const url of [offline,origin]) {
    const local=url===offline;
    const page=await browser.newPage({offline:local,hasTouch:true,serviceWorkers:'block',viewport:{width:390,height:844}});
    const network=[],errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',r=>{
      if (/^https?:/.test(r.url()) && (local || !r.url().startsWith(origin) || r.method()!=='GET')) {
        network.push(r.resourceType());
      }
    });
    await page.goto(url);
    await page.waitForFunction(()=>!!globalThis.pdfToolboxDiagnostics,null,{timeout:15000});
    if (local) assert.equal(await page.locator('html').getAttribute('data-privacy-gate'),'open');
    await page.locator('[data-tool=scan]').click();
    await page.waitForFunction(()=>globalThis.PdfUVPack&&globalThis.PdfScanUnwarp);
    // A separate picker tests the engine against the actual release pack
    // without injecting the weights as a large string or posting to a server.
    await page.evaluate(()=>{
      const input=document.createElement('input');
      input.id='testUvPack';
      input.type='file';
      document.body.append(input);
    });
    await page.locator('#testUvPack').setInputFiles(pack);
    // Keep a worker lifecycle check independent of the model's own progress.
    // Idle WASM arenas must not outlive explicit cancellation and disposal.
    const stopped=[];
    page.on('worker',worker=>{
      if (worker.url().startsWith('blob:') || worker.url().endsWith('/js/scan-unwarp.js')) {
        stopped.push(new Promise(resolve=>worker.once('close',resolve)));
      }
    });
    const report=await page.evaluate(exercise);
    assert.ok(stopped.length>=3,'Expected distinct workers after cancellation and disposal');
    let timer;
    try {
      await Promise.race([Promise.all(stopped),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Leaked UVDoc worker')),5000);
      })]);
    } finally { clearTimeout(timer); }
    for (const item of report.results) {
      assert.deepEqual([item.width,item.height,item.folds],[31,45,0]);
      assert.ok(item.amplitude ? item.after<item.before : item.after<12,JSON.stringify(item));
      assert.equal(item.progress.at(-1),1);
      assert.ok(item.progress.every((p,i,a)=>p>=0 && p<=1 && (!i || p>=a[i-1])));
    }
    assert.equal(report.intact,true);
    assert.equal(report.cancelled,'AbortError');
    assert.equal(report.disposed,'AbortError');
    assert.equal(report.invalid,'Error');
    assert.ok(Math.abs(report.retry-report.results[0].after)<0.02);
    assert.deepEqual(errors,[]);
    assert.deepEqual(network,[]);
    assert.deepEqual((await page.evaluate(()=>Pdf4AgentMonitor.snapshot())).events,[]);
    console.log('PASS UVDoc',channel,local?'offline sensitive file':'HTTP loopback',report.results);
    await page.close();
  }
} finally { server.kill(); await browser.close(); }
