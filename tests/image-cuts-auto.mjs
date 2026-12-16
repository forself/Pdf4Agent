// node tests/image-cuts-auto.mjs [chrome|msedge] [extracted directory]
// Render fixtures from scratch and decode the actual PNG / JPEG in the browser.
// Coordinates refer to the source image, even for the long downsampled cases.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const channel=process.argv[2]||'chrome';
const root=process.argv[3]||fileURLToPath(new URL('../',import.meta.url));
const source=await readFile(path.resolve(root,'js/image-gaps.js'),'utf8');

async function exercise(source){
  const moduleURL=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  const {detectPageGaps}=await import(moduleURL);
  URL.revokeObjectURL(moduleURL);
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  function text(str,x,y,font,color='#253341'){
    ctx.font=font;ctx.fillStyle=color;ctx.fillText(str,x,y);
  }
  function sheet(w,h,n,kind){
    const colored=kind==='color';
    rect(colored?['#9ac6bd','#ebaf86','#a2c4ea','#cec7ee'][n%4]:'#fff',0,0,w,h);
    if(kind==='blank')return;
    if(kind==='rules'){
      for(let y=95;y<h-60;y+=50)rect('#222',0,y,w,4);
      return;
    }
    if(kind==='invoice')rect('#075fbc',32,45,w-64,3);
    const margin=48;
    text('Field notes   /   '+(n+1),margin,75,'bold 26px sans-serif');
    text('A walk along the riverside',margin,106,'17px sans-serif');
    if(kind==='table'){
      const left=32,top=135,bottom=h-85,rows=12,step=(bottom-top)/rows;
      for(let col=0;col<=4;col++)rect('#333',left+col*(w-2*left)/4,top,1,bottom-top);
      for(let r=0;r<=rows;r++){
        const y=top+r*step;
        rect('#333',left,y,w-2*left,1);
        if(r<rows)for(let c=0;c<4;c++)text(String((r+11)*(c+23)),left+c*(w-2*left)/4+14,y+22,'15px monospace');
      }
    }else{
      ctx.save();ctx.beginPath();ctx.rect(margin,120,w-2*margin,h-205);ctx.clip();
      const lines=['The trail begins by the stone bridge near the station. Follow the river',
        'east for an hour and turn north at the first fork in the footpath.',
        'A bench overlooks the valley and its wide gravel road.',
        'Stop here to refill your bottle.'];
      for(let y=154,r=0;y<h-85;r++){
        text(lines[(r+n)%lines.length],margin,y,'16px sans-serif');
        y+=r%4===3?38:23;
      }
      ctx.restore();
    }
    text('Survey journal     /     '+(n+1),margin,h-55,'14px sans-serif');
  }
  const cases=[
    {name:'white bands between colored pages',kind:'color',rows:[620,700,590],dy:27},
    {name:'gray reader with outer frame',rows:[720,720,720],dy:18,bg:'#c2c3c5',frame:12},
    {name:'light gray reader',rows:[720,720],dy:12,bg:'#f4f4f4'},
    {name:'wide white margins before blue header rules',kind:'invoice',rows:[665,665,665],dy:14,bg:'#ccc'},
    {name:'narrow dark band',rows:[610,610],dy:6,bg:'#272930'},
    {name:'facing pages',cols:[470,512],dx:24,bg:'#aaa'},
    {name:'four page grid',cols:[430,430],rows:[608,608],dx:16,dy:22,bg:'#b3b7bd',frame:8},
    {name:'JPEG reader',rows:[735,735],dy:19,bg:'#a5a6a8',jpeg:true},
    {name:'transparent band on white sheets',rows:[620,685],dy:28,bg:null},
    {name:'extra whitespace across stacked documents',rows:[730,730,730],tol:18},
    {name:'long reader screenshot',rows:Array(7).fill(800),dy:25,bg:'#b1b5b9',tol:8},
    {name:'very tall capture',rows:Array(14).fill(760),dy:14,bg:'#bbb',tol:4},
    {name:'one page with paragraphs'},
    {name:'repeated full width table rules',kind:'rules'},
    {name:'one blank page',kind:'blank'},
    {name:'one ruled table',kind:'table',rows:[700]}
  ];
  // Compute ground truth from sheet rectangles, independent of the image analysis.
  function axis(sizes,gap,frame){
    let pos=frame;
    const positions=sizes.map(size=>{const start=pos;pos+=size+gap;return start;});
    return {positions,size:pos-gap+frame,cuts:positions.slice(1).map(p=>p-gap/2)};
  }
  const results=[];
  for(const {name,cols=[525],rows=[748],dx=0,dy=0,frame=0,bg='#fff',kind='paper',jpeg=false,tol} of cases){
    const horizontal=axis(cols,dx,frame),vertical=axis(rows,dy,frame);
    canvas.width=horizontal.size;canvas.height=vertical.size;
    if(bg)rect(bg,0,0,canvas.width,canvas.height);
    rows.forEach((h,r)=>cols.forEach((w,c)=>{
      ctx.save();ctx.translate(horizontal.positions[c],vertical.positions[r]);
      sheet(w,h,r*cols.length+c,kind);ctx.restore();
    }));
    const img=new Image();
    img.src=canvas.toDataURL(jpeg?'image/jpeg':'image/png',.8);
    await img.decode();
    const start=performance.now();
    const {x,y}=detectPageGaps(img);
    const ms=performance.now()-start;
    const expected={x:horizontal.cuts,y:vertical.cuts};
    const match=(actual,target,gap)=>Array.isArray(actual)&&actual.length===target.length&&
      actual.every((v,i)=>Number.isInteger(v)&&Math.abs(v-target[i])<=(tol??Math.min(5,gap/2-1)));
    results.push({name,expected,actual:{x,y},ms,pass:match(x,expected.x,dx)&&match(y,expected.y,dy)});
  }
  return results;
}

const browser=await chromium.launch({channel});
try{
  const page=await browser.newPage({offline:true,serviceWorkers:'block'});
  const requests=[];
  await page.route(/^https?:/,route=>{requests.push(route.request().url());return route.abort();});
  const results=await page.evaluate(exercise,source);
  for(const {pass,name,actual,expected,ms} of results){
    console.log(pass?'PASS':'FAIL',channel,name,JSON.stringify(actual),'target',JSON.stringify(expected),ms.toFixed(1)+' ms');
  }
  assert.deepEqual(requests,[]);
  assert.deepEqual(results.filter(r=>!r.pass).map(r=>r.name),[]);
}finally{await browser.close();}
