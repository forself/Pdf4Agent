// Run against an extracted ZIP, directly from disk and from a loopback HTTP server.
// Delay the UI script separately to expose any movement of the boot progress indicator.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
const {values}=parseArgs({options:{root:{type:'string',default:'.'},report:{type:'string',default:'output/layout-startup.json'},runs:{type:'string',default:'3'},baseline:{type:'boolean'}}});
const app=path.resolve(values.root),report=path.resolve(values.report),runs=Number(values.runs);
assert(Number.isInteger(runs)&&runs>0);
const catalog=JSON.parse(await readFile(path.join(app,'api/catalog.json'),'utf8'));
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:app,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
const results=[];
function observe(){
  const state=window.layoutStudy={shifts:[],longTasks:[]};
  new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)
    state.shifts.push({ms:e.startTime,score:e.value,sources:e.sources.map(s=>({element:s.node?.id||s.node?.parentElement?.id||s.node?.nodeName,
      from:[s.previousRect.x,s.previousRect.y],to:[s.currentRect.x,s.currentRect.y]}))});
  }).observe({type:'layout-shift',buffered:true});
  new PerformanceObserver(list=>{for(const t of list.getEntries())state.longTasks.push(Math.round(t.duration))}).observe({type:'longtask',buffered:true});
  new PerformanceObserver(list=>{state.lcp=Math.round(list.getEntries().at(-1).startTime)}).observe({type:'largest-contentful-paint',buffered:true});
  requestAnimationFrame(function frame(){
    const loading=document.getElementById('startupStatus');
    if(loading?.offsetHeight&&!state.meter)state.meter=Math.round(performance.now());
    const card=document.querySelector('[data-tool="merge"][data-bricks-mounted="FeatureCard"]');
    if(loading?.hidden&&card?.offsetWidth&&document.querySelector('#toolSearch:enabled')?.offsetWidth&&getComputedStyle(card).visibility==='visible')state.ready=Math.round(performance.now());
    else requestAnimationFrame(frame);
  });
}
try{
 const [msg]=await once(server.stdout,'data');
 const base=msg.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
 for(const [channel,w,h] of [['chrome',1440,900],['msedge',1024,768],['chrome',768,1024],['msedge',390,844]]){
  const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
  try{
   for(const mode of ['http','file','delayed'])for(let i=0;i<(mode==='delayed'?1:runs);i++){
    const local=mode==='file',delayed=mode==='delayed';
    const context=await browser.newContext({viewport:{width:w,height:h},isMobile:w<=1024,hasTouch:w<=1024,offline:local,serviceWorkers:'block'});
    try{
     const page=await context.newPage(),errors=[],requests=[];
     page.on('pageerror',e=>errors.push(e.message));
     page.on('request',r=>requests.push(new URL(r.url()).pathname.split('/').at(-1)));
     await context.route(/^https?:/,async r=>{
       const u=r.request().url();
       if(local||!u.startsWith(base)){errors.push('unexpected request');return r.abort()}
       if(delayed)await new Promise(ok=>setTimeout(ok,u.endsWith('/portable/app.js')?350:65));
       return r.continue();
     });
     await page.addInitScript(observe);
     await page.goto(local?pathToFileURL(path.join(app,'index.html')).href:base);
     await page.waitForFunction(()=>window.layoutStudy.ready>0);
     await page.waitForTimeout(750);
     const state=await page.evaluate(()=>({
       ...window.layoutStudy, fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
       width:document.documentElement.scrollWidth,online:navigator.onLine,
       cards:document.querySelectorAll('#toolGrid [data-tool][data-bricks-mounted="FeatureCard"]').length,
       deferred:!!(window.PDFLib||window.PDFTools||window.PDFOCR||window.JSZip),
       app:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/portable/app.js')).map(e=>[Math.round(e.startTime),Math.round(e.responseEnd)])
     }));
     const sum=state.shifts.reduce((n,s)=>n+s.score,0);
     const row={channel,w,h,mode,run:i+1,...state,sum,errors,requests};
     results.push(row);
     console.log(channel,w,mode,i+1,state.ready+'ms',requests.length,'requests',sum.toFixed(5),'shift',state.cards,'cards');
     assert.equal(state.cards,catalog.tools.length);
     assert.equal(state.online,!local);assert(!state.deferred);assert.deepEqual(errors,[]);
     if(!values.baseline){assert(state.width<=w);assert(sum<=.01);assert.equal(requests.filter(name=>name==='app.js').length,1)}
    }finally{await context.close()}
   }
  }finally{await browser.close()}
 }
}finally{
 server.kill();await mkdir(path.dirname(report),{recursive:true});await writeFile(report,JSON.stringify(results,null,2)+'\n');
}
