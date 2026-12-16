// node tests/scan-image.mjs [chrome|msedge]. Purely synthetic inputs, no downloaded fixtures.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const channel=process.argv[2] || process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome';
const browser=await chromium.launch({channel});
try {
  const page=await browser.newPage({offline:true});
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  await page.addScriptTag({path:fileURLToPath(new URL('../js/scan-image.js',import.meta.url))});
  const report=await page.evaluate(async()=>{
    const {valid,render,quality}=PdfScanImage;
    function canvas(w,h,colour) {
      const el=document.createElement('canvas');
      el.width=w; el.height=h;
      if (colour) {
        const ctx=el.getContext('2d',{willReadFrequently:true});
        ctx.fillStyle=colour;
        ctx.fillRect(0,0,w,h);
      }
      return el;
    }
    const read=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    const pixel=(c,x,y)=>Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
    const frame=[[0,0],[1,0],[1,1],[0,1]];
    const trap=[[0.25,0.1],[0.75,0.1],[1,0.9],[0,0.9]];
    const tests=[frame,trap,[],null,[...frame].reverse(),[frame[0],frame[2],frame[1],frame[3]],
      [[0,0],[1,0],[0.3,0.3],[0,1]],[[0,0],[1,0],[1,0],[0,1]],[[NaN,0],...frame.slice(1)],
      [[-0.01,0],...frame.slice(1)],Array(4),[[0,0],[1,0],[1,1],[0,1.1]]];

    // A coordinate field makes every output sample independently verifiable.
    // The trapezoid doubles in width, so nonlinear foreshortening is measurable
    // on both axes and an affine approximation cannot pass this comparison.
    const coord=canvas(80,100);
    const ctx=coord.getContext('2d',{willReadFrequently:true});
    const image=ctx.createImageData(80,100);
    for (let y=0; y<100; y++) for (let x=0; x<80; x++) {
      image.data.set([x*3,y*2,x+y,255],(y*80+x)*4);
    }
    ctx.putImageData(image,0,0);
    const corrected=await render(coord,{points:trap});
    const {width:w,height:h}=corrected;
    const samples=read(corrected);
    let maxError=0;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const u=(x+0.5)/w,v=(y+0.5)/h;
      const px=40+(40*u-20)/(1-0.5*v)-0.5, py=10+40*v/(1-0.5*v)-0.5, i=(y*w+x)*4;
      maxError=Math.max(maxError,Math.abs(samples[i]-3*px),Math.abs(samples[i+1]-2*py),
        Math.abs(samples[i+2]-px-py),Math.abs(samples[i+3]-255));
    }
    const preview=await render(coord,{points:trap,rotation:90,maxEdge:41});
    const inset=await render(coord,{points:[[0.25,0.1],[0.75,0.1],[0.75,0.9],[0.25,0.9]]});
    const tiny=canvas(3,2);
    const tinyCtx=tiny.getContext('2d',{willReadFrequently:true});
    for (let i=0; i<6; i++) {
      tinyCtx.fillStyle='rgb('+(i+1)+',0,0)';
      tinyCtx.fillRect(i%3,Math.floor(i/3),1,1);
    }
    const rotations=[];
    for (const rotation of [0,90,180,270]) {
      const out=await render(tiny,{rotation});
      rotations.push([out.width,out.height,Array.from(read(out)).filter((_,i)=>!(i%4))]);
    }
    const alpha=canvas(8,4);
    const a=alpha.getContext('2d');
    a.fillStyle='rgba(255,0,0,0.5)';
    a.fillRect(0,0,1,1);
    const opaque=await render(alpha,{rotation:180});

    // Tinted paper, gently changing illumination and fine dark annotations.
    const original=canvas(640,420);
    const orig=original.getContext('2d',{willReadFrequently:true});
    const gradient=orig.createLinearGradient(0,0,640,0);
    gradient.addColorStop(0,'rgb(125,112,103)');
    gradient.addColorStop(1,'rgb(244,227,207)');
    orig.fillStyle=gradient; orig.fillRect(0,0,640,420);
    orig.fillStyle='rgb(30,25,22)';
    for (let i=12; i<410; i+=24) orig.fillRect(16,i,610,2);
    orig.fillStyle='rgb(180,22,22)';
    orig.fillRect(80,78,5,5);
    const enhanced=await render(original,{filter:'enhance'});
    const bw=await render(original,{filter:'bw'});
    const gray=await render(original,{filter:'gray'});
    const shadow=Array.from({length:56},(_,i)=>pixel(enhanced,40+i*10,55).slice(0,3)).flat();
    const binary=read(bw), mono=read(gray);
    const sheet=canvas(400,350,'white');
    const sharp=sheet.getContext('2d');
    sharp.fillStyle='#444';
    for(let i=20;i<340;i+=31) sharp.fillRect(36,i,300,7);
    const blurred=canvas(400,350,'white');
    const soft=blurred.getContext('2d');
    soft.filter='blur(4px)'; soft.drawImage(sheet,0,0);
    const errors=[];
    async function reject(input,options) {
      try { await render(input,options); errors.push('accepted'); }
      catch (err) { errors.push(err.name); }
    }
    for (const options of [{rotation:45},{points:[]},{filter:'bogus'},{maxEdge:0}]) await reject(original,options);
    const controller=new AbortController();
    controller.abort();
    await reject(coord,{signal:controller.signal});
    const busy=new AbortController(),large=canvas(2048,2200,'#aba');
    setTimeout(()=>busy.abort(),0);
    await reject(large,{filter:'enhance',points:trap,signal:busy.signal});
    return {
      valid:tests.map(valid), maxError, size:[w,h], preview:[preview.width,preview.height],
      inset:[inset.width,inset.height,pixel(inset,0,0),pixel(inset,39,79)],
      sourceUnchanged:read(coord).every((v,i)=>image.data[i]===v), rotations,
      alpha:[pixel(opaque,7,3),pixel(opaque,0,0)], paper:[Math.min(...shadow),Math.max(...shadow)],
      stamp:pixel(enhanced,81,80), text:pixel(enhanced,50,12),
      mono:mono.every((v,i)=>i%4===3?v===255:v===mono[i-i%4]),
      binary:binary.every((v,i)=>i%4===3?v===255:(v===0 || v===255) && v===binary[i-i%4]),
      binaryText:[pixel(bw,60,12)[0],pixel(bw,590,12)[0]],
      binaryPaper:[pixel(bw,60,55)[0],pixel(bw,590,55)[0]],
      quality:[sheet,blurred,canvas(40,40,'#242424'),canvas(40,40,'#fafafa')].map(quality),errors
    };
  });
  assert.deepEqual(report.valid,[true,true,...Array(10).fill(false)]);
  assert.deepEqual(report.size,[80,82]);
  assert.deepEqual(report.preview,[41,40]);
  assert.deepEqual(report.inset,[40,80,[60,20,30,255],[177,178,148,255]]);
  assert.ok(report.maxError<=0.501,'Maximum channel error '+report.maxError);
  assert.ok(report.sourceUnchanged);
  assert.deepEqual(report.rotations,[
    [3,2,[1,2,3,4,5,6]], [2,3,[4,1,5,2,6,3]], [3,2,[6,5,4,3,2,1]], [2,3,[3,6,2,5,1,4]]
  ]);
  assert.deepEqual(report.alpha,[[255,127,127,255],[255,255,255,255]]);
  assert.ok(report.paper[0]>245,'Paper levels '+report.paper);
  assert.ok(report.text[0]<80 && report.stamp[0]-report.stamp[1]>100);
  assert.ok(report.mono && report.binary);
  assert.deepEqual(report.binaryText,[0,0]);
  assert.deepEqual(report.binaryPaper,[255,255]);
  assert.deepEqual(report.quality,[
    {blur:false,dark:false,bright:false},{blur:true,dark:false,bright:false},
    {blur:false,dark:true,bright:false},{blur:false,dark:false,bright:true}
  ]);
  assert.deepEqual(report.errors,[...Array(4).fill('RangeError'),'AbortError','AbortError']);
  assert.deepEqual(requests,[]);
  console.log('PASS scan pixels',channel,browser.version(),'max channel error',report.maxError,'paper range',report.paper);
} finally { await browser.close(); }
