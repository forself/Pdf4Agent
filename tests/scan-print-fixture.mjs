// Printed sheets whose lines once made the detector cut off their ends, with the
// outline and the extent of the print. Runs in a page, so it must stand alone.
export function printedSheets(names) {
  const W=900, H=1200, all={};
  function add(name,{font='serif',size=26,desk='#4a3626',paper='#fbfaf5',text='Measured document line ',lines=99,turn=0,flat=false,draw}={}) {
    all[name]=()=>{
      const canvas=document.createElement('canvas'), ink=[];
      canvas.width=W; canvas.height=H;
      const ctx=canvas.getContext('2d'), w=flat?W:660, h=flat?H:920;
      ctx.fillStyle=desk; ctx.fillRect(0,0,W,H);
      ctx.translate(W/2,H/2); ctx.rotate(turn*Math.PI/180); ctx.translate(-w/2,-h/2);
      const place=(x,y)=>{const p=ctx.getTransform().transformPoint(new DOMPoint(x,y));return [p.x/W,p.y/H];};
      const write=(value,x,y,px=size)=>{
        ctx.font=px+'px '+font; ctx.fillText(value,x,y);
        const end=x+ctx.measureText(value).width;
        ink.push(place(x,y-px*0.6),place(end,y-px*0.6),place(end,y),place(x,y));
      };
      ctx.fillStyle=paper; ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#222';
      if (draw) draw(ctx,write,w,h);
      else for (let i=0; i<lines && 70+i*size*1.3<h-40; i++) write(text+i,50,70+i*size*1.3);
      return {name,png:canvas.toDataURL('image/png').split(',')[1],ink,outline:[place(0,0),place(w,0),place(w,h),place(0,h)]};
    };
  }
  for (const font of ['serif','Times New Roman','Arial','monospace']) for (const size of [18,26]) add(font+' '+size,{font,size});
  add('turned',{turn:4});
  add('half filled',{lines:14});
  add('numbers at the right',{draw:(ctx,write,w,h)=>{for (let y=90; y<h-60; y+=42) {write('Item '+y,50,y);write(String(1000+y),w-110,y);}}});
  add('panel',{paper:'#e6e2d6',desk:'#705139',draw:(ctx,write,w,h)=>{
    write('Title above the panel',50,80,38);
    ctx.fillStyle='#fff';ctx.fillRect(50,130,520,640);ctx.fillStyle='#222';
    for (let y=180; y<750; y+=40) write('Inside the panel '+y,80,y);
    write('Footer below the panel',50,h-60);
  }});
  add('heading band',{desk:'#b9a27f',paper:'#ffffff',draw:(ctx,write,w,h)=>{
    ctx.fillStyle='#1f4fa3';ctx.fillRect(0,0,w,190);
    ctx.fillStyle='#fff';write('ANNUAL REPORT 2026',50,115,48);
    ctx.fillStyle='#222';for (let y=260; y<h-60; y+=40) write('Body of the report '+y,50,y);
  }});
  add('white on white',{desk:'#ffffff',paper:'#ffffff'});
  add('whole page',{flat:true,desk:'#ffffff',paper:'#ffffff',size:26});
  return (names || Object.keys(all)).map(name=>all[name]());
}

/** Print that lies outside a clockwise crop, as a share of its corner points. */
export function printLost(corners,ink) {
  return ink.filter(([x,y])=>corners.some(([ax,ay],i)=>{
    const [bx,by]=corners[(i+1)%4];
    return ((bx-ax)*(y-ay)-(by-ay)*(x-ax))/Math.hypot(bx-ax,by-ay)<-0.004;
  })).length/ink.length;
}
