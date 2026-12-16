// Offline and HTTP smoke tests using generated shapes only. No hand images or camera.
import {chromium} from 'playwright';
import {buildSync} from 'esbuild';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const channel=process.argv[2] || 'chrome';
const root=path.resolve(process.argv[3]||fileURLToPath(new URL('../',import.meta.url)));
const code=buildSync({entryPoints:[path.join(root,'js/scan-palm.js')],bundle:true,write:false,
  format:'iife',globalName:'testPalm'}).outputFiles[0].text;

async function inspect() {
  const {palmScore,disposePalm}=globalThis.testPalm;
  async function shape(angle,finger=false) {
    const c=document.createElement('canvas');
    c.width=c.height=192;
    const g=c.getContext('2d');
    g.fillStyle='#999';g.fillRect(0,0,192,192);
    g.fillStyle='#fff';g.fillRect(22,12,148,168);
    g.fillStyle='#333';g.font='10px sans-serif';
    for (let i=0;i<10;i++) g.fillText('Illustrated demo '+i,36,32+14*i);
    if (angle!==undefined) {
      g.translate(96,96);g.rotate(angle*Math.PI/4);g.translate(-96,-96);
      const paint=g.createLinearGradient(65,105,128,105);
      paint.addColorStop(0,'#d7834d');paint.addColorStop(.45,'#eebc91');paint.addColorStop(1,'#d9916b');
      g.fillStyle=g.strokeStyle=paint;g.lineWidth=13;g.lineCap='round';
      if (finger) {
        g.beginPath();g.moveTo(94,202);g.lineTo(94,136);g.stroke();
      } else {
        g.beginPath();g.roundRect(65,85,62,62,21);g.fill();g.fillRect(77,137,40,64);
        for (const [x,d,h] of [[72,-6,48],[87,-2,37],[103,4,42],[119,12,60],[69,-29,88]]) {
          g.beginPath();g.moveTo(x,x===69?124:95);g.lineTo(x+d,h);g.stroke();
        }
      }
    }
    return new Promise(resolve=>c.toBlob(resolve));
  }
  const text=await shape(),progress=[];
  const negative=await palmScore(text,{onProgress:p=>progress.push(p)});
  const values=[],fingers=[],ms=[];
  for (let i=0;i<7;i++) {
    const blob=await shape(i),start=performance.now();
    values.push(await palmScore(blob));
    ms.push(Math.round(performance.now()-start));
    fingers.push(await palmScore(await shape(i,true)));
  }
  const interrupts=[];
  for (const mode of ['abort','dispose']) {
    const ac=new AbortController();
    try {
      await palmScore(text,{signal:ac.signal,onProgress:p=>{
        if (p>=.85) mode==='abort'?ac.abort():disposePalm();
      }});
    } catch (e) { interrupts.push(e.name); }
  }
  // Mutate one byte after the script is loaded. A corrupted weight tensor
  // must fail digest verification before it reaches model initialization.
  let corrupt,tampered=false;
  Object.defineProperty(globalThis,'Pdf4AgentPalmWeights',{
    configurable:true,
    set:v=>{corrupt=v.slice(0,50000)+(v[50000]==='a'?'b':'a')+v.slice(50001);},
    get:()=>corrupt
  });
  try { await palmScore(text); } catch { tampered=true; }
  finally { delete globalThis.Pdf4AgentPalmWeights; }
  const retry=await palmScore(text);
  disposePalm();
  return {negative,values,fingers,progress,interrupts,ms,retry,tampered,
    released:!globalThis.Pdf4AgentPalmWeights&&!globalThis.Pdf4AgentScanAssets};
}
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},
  windowsHide:true,stdio:['ignore','pipe','inherit']});
try {
  const [data]=await once(server.stdout,'data');
  const origin=data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for (const offline of [true,false]) {
    const page=await browser.newPage({offline,serviceWorkers:'block'});
    const issues=[];
    let loads=0;
    page.on('pageerror',e=>issues.push(e.message));
    page.on('request',r=>{
      if (r.url().endsWith('/vendor/scan/palm.js')) loads++;
      if (/^https?:/.test(r.url()) && (offline || !r.url().startsWith(origin) || r.method()!=='GET')) issues.push(r.resourceType());
    });
    await page.goto(offline?pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1':origin);
    await page.waitForFunction(()=>!!globalThis.pdfToolboxDiagnostics);
    await page.evaluate(code);
    assert.equal(loads,0);
    const report=await page.evaluate(inspect);
    console.log(channel,offline?'offline':'HTTP',report);
    assert(report.negative<.25 && Math.abs(report.negative-report.retry)<.001);
    assert(report.values.every(v=>v>=0&&v<=1) && report.fingers.every(v=>v>=0&&v<=1));
    assert(report.values.filter(v=>v>.5).length>=3);
    assert(report.fingers.some(v=>v<.5));
    assert(report.progress.every((v,i,a)=>v>=0&&v<=1&&(!i||v>=a[i-1])));
    assert.equal(report.progress.at(-1),1);
    assert.deepEqual(report.interrupts,['AbortError','AbortError']);
    assert(report.released);
    assert(report.tampered);
    assert.equal(loads,4);
    assert.deepEqual(issues,[]);
    assert.deepEqual((await page.evaluate(()=>Pdf4AgentMonitor.snapshot())).events,[]);
    await page.close();
  }
} finally { server.kill();await browser.close(); }
