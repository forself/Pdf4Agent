// Focused offline tests of the same module used by live capture and imports.
// No camera, codecs beyond browser JPEG support, web service or media fixtures.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const source=await readFile(new URL('../js/scan-video-engine.js',import.meta.url),'utf8');
const channel=process.argv[2]||process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome';
const browser=await chromium.launch({channel});
try {
  const page=await browser.newPage({offline:true});
  const report=await page.evaluate(async source=>{
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    const {sampleFrame,captureFrame,frameChange,buildPage,extractVideo}=await import(url);
    URL.revokeObjectURL(url);
    const w=960,h=720;
    async function sample(time,{row,dx=0,dimmer=0,variant=false}={}) {
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#24272b';ctx.fillRect(0,0,w,h);
      ctx.translate(dx,0);
      ctx.fillStyle='#fdfdfd';ctx.fillRect(190,20,580,680);
      const words=variant?'OTHER INVOICE 3791 / Totals':'Meeting minutes / Project 543';
      ctx.fillStyle='#101010';ctx.font='bold 27px sans-serif';
      for(let i=0;i<10;i++)ctx.fillText(words+' '+i,231,83+i*63);
      if (row!=null) {
        ctx.fillStyle='#d1885c';
        ctx.fillRect(150,53+row*63,235,42);
      }
      if (dimmer) {
        ctx.resetTransform();
        ctx.fillStyle='rgba(0,0,0,'+dimmer+')';ctx.fillRect(0,0,w,h);
      }
      const frame=sampleFrame(canvas,time);
      frame.image=await captureFrame(canvas,time);
      return frame;
    }

    const clear=await sample(0),dim=await sample(1,{dimmer:.04});
    const different=await sample(2,{variant:true});
    const blocked=await sample(3,{row:3});
    const moved=await sample(4,{row:6,dx:2});
    const movedAgain=await sample(5,{row:8,dx:-1});
    const fusion=await buildPage([blocked,moved,movedAgain]);
    const visible=await createImageBitmap(fusion.image);
    const output=sampleFrame(visible,fusion.time);
    visible.close();
    const fixed=await buildPage([blocked,blocked,blocked]);
    const unstable=await buildPage([blocked,await sample(6,{row:2,dx:30}),await sample(7,{row:5,dx:-25})]);
    const cancel=new AbortController();
    const waiting=extractVideo(document.createElement('video'),null,{signal:cancel.signal});
    cancel.abort();
    const reason=promise=>promise.then(()=>'not cancelled',e=>e.name);
    return {
      duplicate:frameChange(clear,dim),turn:frameChange(clear,different),
      single:frameChange(clear,blocked),sharp:!clear.blur,
      size:[output.w,output.h],coverage:output.coverage,recovered:fusion.warnings,
      covered:fixed.frames.map(f=>f.covered),staticWarning:fixed.warnings,
      fixedKept:fixed.image===blocked.image,
      refused:unstable.warnings,unaltered:unstable.frames.some(f=>f.image===unstable.image),
      abort:await Promise.all([waiting,buildPage([clear],{signal:cancel.signal})].map(reason))
    };
  },source);
  assert.equal(report.duplicate,'still');
  assert.equal(report.turn,'page');
  assert.notEqual(report.single,'page');
  assert.ok(report.sharp);
  assert.deepEqual(report.size,[960,720]);
  assert.ok(report.coverage<.003,JSON.stringify(report));
  assert.deepEqual(report.recovered,['recovered']);
  assert.deepEqual(report.covered,[true,true,true]);
  assert.deepEqual(report.staticWarning,['cover']);
  assert.ok(report.fixedKept && report.unaltered);
  assert.deepEqual(report.refused,['motion','cover']);
  assert.deepEqual(report.abort,['AbortError','AbortError']);
  console.log('PASS',channel,'exposure, page changes, small translated frames, fixed cover, alignment refusal, cancellation');
} finally {await browser.close();}
