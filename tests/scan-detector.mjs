// node tests/scan-detector.mjs [chrome|msedge] [extracted directory]
// Exercise the real model, service worker disabled, with known document boundaries.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {printedSheets,printLost} from './scan-print-fixture.mjs';

const channel=process.argv[2] || process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome';
const cwd=path.resolve(process.argv[3] || fileURLToPath(new URL('../',import.meta.url)));
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd,env:{...process.env,PORT:'0'},windowsHide:true,
  stdio:['ignore','pipe','inherit']});

async function checkSheets() {
  const canvas=document.createElement('canvas');
  canvas.width=1000;
  canvas.height=1100;
  const ctx=canvas.getContext('2d');
  function draw(points,background='#624937',fill='#f9f9f3') {
    ctx.fillStyle=background;
    ctx.fillRect(0,0,canvas.width,canvas.height);
    if (!points) return;
    const [a,b,d,e]=points;
    const mix=(p,q,t)=>p.map((v,i)=>v+(q[i]-v)*t);
    const project=(x,y)=>mix(mix(a,b,x),mix(e,d,x),y).map((v,i)=>v*(i===0?canvas.width:canvas.height));
    ctx.fillStyle=fill;
    ctx.beginPath();
    for (const [x,y] of [[0,0],[1,0],[1,1],[0,1]]) ctx.lineTo(...project(x,y));
    ctx.closePath();
    ctx.fill();
    // The inner block of rules is a competing rectangle. Detect the outside paper.
    for (let j=0; j<22; j++) {
      const t=0.14+j*0.035;
      ctx.beginPath();
      ctx.lineWidth=4;
      ctx.strokeStyle='#333';
      ctx.moveTo(...project(0.09,t));
      ctx.lineTo(...project(j%3?0.91:0.64,t));
      ctx.stroke();
    }
  }
  const trap=[[.22,.13],[.82,.08],[.94,.89],[.09,.95]];
  const sheet=[[.09,.1],[.91,.1],[.91,.91],[.09,.91]];
  const receipt=[[.35,.07],[.65,.08],[.71,.94],[.31,.87]];
  const measure=async ([coords,bg,fg])=>{
    draw(coords,bg,fg);
    const start=performance.now(),progress=[];
    const result=await PdfScanDetector.detect(canvas,{onProgress:p=>progress.push(p)});
    const error=result && coords ? Math.max(...result.flatMap((p,i)=>p.map((v,j)=>Math.abs(v-coords[i][j])))) : null;
    return {detected:!!result,error,ms:Math.round(performance.now()-start),progress};
  };
  const cases=[];
  for (const args of [[trap],[sheet],[receipt],[trap,'#9e9e94','#e8e8e4'],[null,'#fff'],[null,'#000'],[null,'#ccbbaa']]) {
    cases.push(await measure(args));
  }
  draw(trap);
  const interrupted=[];
  const ac=new AbortController();
  try {
    await PdfScanDetector.detect(canvas,{signal:ac.signal,onProgress:p=>{if (p>0.8) ac.abort();}});
  } catch (e) { interrupted.push(e.name); }
  try {
    await PdfScanDetector.detect(canvas,{onProgress:p=>{if (p>=0.55) PdfScanDetector.dispose();}});
  } catch (e) { interrupted.push(e.name); }
  const retry=await measure([trap]);
  PdfScanDetector.dispose();
  return {cases,interrupted,retry};
}

try {
  const [message]=await once(server.stdout,'data');
  const origin=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  const offline=pathToFileURL(path.join(cwd,'index.html')).href+'?sensitive=1';
  for (const url of [offline,origin]) {
    const local=url===offline;
    const page=await browser.newPage({offline:local,hasTouch:true,serviceWorkers:'block',viewport:{width:390,height:844}});
    const network=[],errors=[];
    let loads=0;
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{
      if (r.url().endsWith('/vendor/scan/docaligner.js')) loads++;
      if (/^https?:/.test(r.url()) && (local || !r.url().startsWith(origin) || r.method()!=='GET')) {
        network.push(r.resourceType());
      }
    });
    await page.goto(url);
    await page.waitForFunction(()=>!!globalThis.pdfToolboxDiagnostics,null,{timeout:15000});
    assert.equal(loads,0,'The model must not load at startup');
    await page.locator('[data-tool=scan]').tap();
    await page.waitForFunction(()=>!!globalThis.PdfScanDetector);
    assert.equal(loads,0,'The model must wait for a scan');
    if (!local) {
      // The first attempt fails before a worker exists. Retry without a page reload.
      await page.route('**/vendor/scan/docaligner.js',route=>route.abort('failed'),{times:1});
      const failed=await page.evaluate(()=>PdfScanDetector.detect(document.createElement('canvas')).then(()=>false,()=>true));
      assert.ok(failed);
    }
    const {cases,interrupted,retry}=await page.evaluate(checkSheets);
    for (const row of [...cases.slice(0,4),retry]) {
      assert.ok(row.detected && row.error<0.025,JSON.stringify(row));
      assert.equal(row.progress.at(-1),1);
      assert.ok(row.progress.every((v,i,a)=>v>=0 && v<=1 && (!i || v>=a[i-1])));
    }
    assert.ok(cases.slice(4).every(row=>!row.detected));
    assert.deepEqual(interrupted,['AbortError','AbortError']);
    const printed=await page.evaluate(async source=>{
      const rows=[];
      for (const {name,png,ink,outline} of Function('return '+source)()()) {
        const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=900;canvas.height=1200;
        canvas.getContext('2d').drawImage(image,0,0);
        rows.push({name,ink,outline,corners:await PdfScanDetector.detect(canvas)});
      }
      PdfScanDetector.dispose();
      return rows;
    },printedSheets.toString());
    for (const {name,ink,outline,corners} of printed) {
      // Unsure means the whole photo. It never means a crop through the print.
      if (corners) assert.equal(printLost(corners,ink),0,name+' lost print: '+JSON.stringify(corners));
      if (['heading band','white on white','whole page'].includes(name)) continue;
      assert.ok(corners,name+' was not found');
      const error=Math.max(...corners.flatMap((p,i)=>p.map((v,j)=>Math.abs(v-outline[i][j]))));
      assert.ok(error<0.02,name+' is off by '+error);
    }
    assert.equal(loads,local?4:5,'Reuse the model until a cancellation or disposal');
    assert.deepEqual(errors,[]);
    assert.deepEqual(network,[]);
    assert.deepEqual((await page.evaluate(()=>Pdf4AgentMonitor.snapshot())).events,[]);
    if (local) assert.equal(await page.locator('html').getAttribute('data-privacy-gate'),'open');
    console.log('PASS',channel,local?'offline file':'loopback HTTP','4 sheets, 3 blanks, '+printed.length+' printed pages, cancel, dispose, retry',
      {maxCoordinateError:Math.max(...cases.slice(0,4).map(c=>c.error)),ms:cases.map(c=>c.ms)});
    await page.close();
  }
} finally { server.kill(); await browser.close(); }
