// Synthetic photo and blank page for the scan UI, API and MCP.
export function fixtures() {
  function make(w,h,color) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    const ctx=c.getContext('2d');
    ctx.fillStyle=color; ctx.fillRect(0,0,w,h);
    return ctx;
  }
  const desk=make(1000,1100,'#705139');
  const page=make(840,1000,'#f4f1e7');
  page.strokeStyle='#232d34'; page.lineWidth=3;
  page.strokeRect(30,30,780,940);
  page.fillStyle='#c32121';
  page.fillRect(77,100,130,120);
  page.fillStyle='#18242b';
  page.font='bold 46px sans-serif';
  page.fillText('DELIVERY NOTE',250,156);
  page.font='24px sans-serif';
  page.fillText('Warehouse 07     Order 012845',250,201);
  page.font='22px sans-serif';
  for (let row=0; row<14; row++) {
    const y=272+row*36;
    page.fillText('Box '+(row+10)+'       Paper supplies      Stationery       '+(30+row),88,y);
    page.lineWidth=1;
    page.beginPath();page.moveTo(85,y+9);page.lineTo(760,y+9);page.stroke();
  }
  page.fillStyle='#10205d';
  page.fillRect(625,788,158,126);
  // Project a flat page onto a tabletop one scanline at a time. The known
  // outline is 590px across the top and 840px along the lower edge.
  for (let row=0; row<924; row++) {
    const t=(row+0.5)/924;
    const v=t*840/(590+250*t);
    desk.drawImage(page.canvas,0,Math.floor(v*1000),840,1,210-130*t,99+row,590+250*t,1);
  }
  return [desk,make(360,280,'white')].map(c=>c.canvas.toDataURL().split(',')[1]);
}
