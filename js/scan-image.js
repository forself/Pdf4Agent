// Scan editor. Corners are clockwise image *edges* in [0,1], starting at top left.
// Work on private pixel buffers so that every edit can start again from the photo.
(() => {
  'use strict';
  const frame = [[0,0],[1,0],[1,1],[0,1]];

  function normalized(points) {
    if (!Array.isArray(points) || points.length !== 4) return false;
    for (const p of points) {
      if (!Array.isArray(p) || p.length !== 2 ||
          !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
          p[0]<0 || p[0]>1 || p[1]<0 || p[1]>1) return false;
    }
    return true;
  }

  function midpoints(points) {
    return points.map(([x,y],i)=>{
      const [a,b]=points[(i+1)%4];
      return [(x+a)/2,(y+b)/2];
    });
  }

  // Inverse homography plus four quadratic boundary displacements. The weight
  // products compensate for perspective: a handle sits halfway along the
  // source chord, even when that isn't half the distance in the output.
  function mapping(quad,edges) {
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=quad;
    const dx=x0-x1+x2-x3, dy=y0-y1+y2-y3;
    const det=(x1-x2)*(y3-y2)-(x3-x2)*(y1-y2);
    const g=(dx*(y3-y2)-dy*(x3-x2))/det;
    const h=((x1-x2)*dy-(y1-y2)*dx)/det;
    const ax=x1*(1+g)-x0, bx=x3*(1+h)-x0;
    const ay=y1*(1+g)-y0, by=y3*(1+h)-y0;
    const weights=[1,1+g,1+g+h,1+h];
    const bend=edges && midpoints(quad).map(([x,y],i)=>{
      const k=4*weights[i]*weights[(i+1)%4];
      return [(edges[i][0]-x)*k,(edges[i][1]-y)*k];
    });
    return {x0,y0,ax,ay,bx,by,g,h,bend};
  }

  // After multiplying by the positive homography denominator cubed, the
  // u tangent is linear in u and quadratic in v, and vice versa. Bound each
  // by its Bézier control vectors on four strips rather than sampling pixels.
  function controls({x0,y0,ax,ay,bx,by,g,h,bend},horizontal) {
    function tangent(s,t) {
      const u=horizontal?s:t, v=horizontal?t:s, z=1+g*u+h*v;
      const p=u*(1-u), q=v*(1-v), dz=horizontal?g:h;
      const [top,right,bottom,left]=bend;
      function component(o,a,b,i) {
        const dv=bottom[i]-top[i], du=right[i]-left[i];
        const A=top[i]+v*dv, B=left[i]+u*du;
        const dc=horizontal?(1-2*u)*A+q*du:(1-2*v)*B+p*dv;
        return ((horizontal?a:b)*z-(o+a*u+b*v)*dz+dc)*z-2*(p*A+q*B)*dz;
      }
      return [component(x0,ax,bx,0),component(y0,ay,by,1)];
    }
    const result=[];
    for (const side of [0,1]) {
      let a=tangent(side,0);
      result.push(a);
      for (let i=1; i<=4; i++) {
        const b=tangent(side,i/4), m=tangent(side,(i-0.5)/4);
        result.push([2*m[0]-(a[0]+b[0])/2,2*m[1]-(a[1]+b[1])/2],b);
        a=b;
      }
    }
    return result;
  }

  function valid(points,edges) {
    if (!normalized(points)) return false;
    // Positive turns in screen coordinates exclude crossings and near-flat corners.
    for (let i=0; i<4; i++) {
      const [x,y]=points[i], [a,b]=points[(i+1)%4], [c,d]=points[(i+2)%4];
      if ((a-x)*(d-y) - (b-y)*(c-x) <= 1e-5) return false;
    }
    if (edges==null) return true;
    if (!normalized(edges)) return false;
    // A quadratic can leave the photograph between two in-bounds handles.
    for (let i=0; i<4; i++) for (let k=0; k<2; k++) {
      const a=points[i][k], b=points[(i+1)%4][k], d=4*edges[i][k]-2*(a+b);
      if (!d) continue;
      const t=0.5+(b-a)/(2*d), value=a+(b-a)*t+d*t*(1-t);
      if (t>0 && t<1 && (value < -1e-9 || value>1+1e-9)) return false;
    }
    // Every pair of horizontal and vertical tangents must have positive
    // cross product. This also separates all horizontal and vertical chords,
    // ruling out both local folds and global overlaps. Conservative by design.
    const m=mapping(points,edges), vertical=controls(m,false);
    for (const [a,b] of controls(m,true)) {
      for (const [c,d] of vertical) if (!(a*d-b*c>0)) return false;
    }
    return true;
  }

  function context(w,h) {
    const canvas=document.createElement('canvas');
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    if (!ctx) throw Error('Canvas unavailable');
    return ctx;
  }

  function draw(ctx,src,sx,sy,sw,sh) {
    const {width:w,height:h}=ctx.canvas;
    ctx.fillStyle='white';
    ctx.fillRect(0,0,w,h);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(src,sx,sy,sw,sh,0,0,w,h);
  }

  function check(signal) {
    if (signal?.aborted) throw signal.reason || new DOMException('Cancelled','AbortError');
  }

  // Cooperate with pointer moves, cancellation and the progress display on long scans.
  function schedule(signal) {
    let deadline=performance.now()+16;
    return async () => {
      check(signal);
      if (performance.now()<deadline) return;
      await new Promise(resolve=>setTimeout(resolve,0));
      check(signal);
      deadline=performance.now()+16;
    };
  }

  // Restrict the source readback to the crop. For a reduced-size preview, let the
  // browser low-pass filter first, retaining a small margin for bilinear sampling.
  async function readCrop(src,points,edges,scale,pause) {
    // The Bézier control polygon contains the whole arc, including bows
    // outside the box of the original four corners.
    const bounds=edges ? points.concat(midpoints(points).map(([x,y],i)=>
      [2*edges[i][0]-x,2*edges[i][1]-y])) : points;
    const xs=bounds.map(p=>p[0]), ys=bounds.map(p=>p[1]);
    const left=Math.max(0,Math.floor(Math.min(...xs))-1);
    const top=Math.max(0,Math.floor(Math.min(...ys))-1);
    const w=Math.min(src.width,Math.ceil(Math.max(...xs))+1)-left;
    const h=Math.min(src.height,Math.ceil(Math.max(...ys))+1)-top;
    const k=Math.min(1,scale*1.25,Math.sqrt(16e6/(w*h)),8192/Math.max(w,h));
    const cw=Math.max(1,Math.round(w*k)), ch=Math.max(1,Math.round(h*k));
    const local=([x,y])=>[(x-left)*cw/w,(y-top)*ch/h];
    const map=mapping(points.map(local),edges?.map(local));
    let pixels;
    if (cw!==w || ch!==h) {
      const ctx=context(cw,ch);
      draw(ctx,src,left,top,w,h);
      pixels=ctx.getImageData(0,0,cw,ch);
      ctx.canvas.width=0;
    } else {
      pixels=src.getContext('2d').getImageData(left,top,w,h);
      // Composite transparency *before* interpolation to avoid black fringes.
      const data=pixels.data;
      for (let i=0; i<data.length; i+=4) {
        if (!(i%1048576)) await pause();
        if (data[i+3]===255) continue;
        const a=data[i+3]/255;
        for (let c=i; c<i+3; c++) data[c]=255+(data[c]-255)*a;
      }
    }
    return {pixels,map};
  }

  // UVDoc nodes are interleaved XY pairs, row-major, align_corners=true.
  // They index the unrotated manual crop, never the original photograph.
  function prepareGrid(grid,strength) {
    if (grid==null) return null;
    const {width:w,height:h,data}=grid;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<2 || h<2 || w>512 || h>512 ||
        !(data instanceof Float32Array) || data.length!==2*w*h) throw new RangeError('Invalid scan grid');
    const uv=new Float64Array(data.length);
    for (let y=0,i=0; y<h; y++) for (let x=0; x<w; x++,i+=2) {
      const a=data[i], b=data[i+1];
      if (!(a>=0 && a<=1 && b>=0 && b<=1)) throw new RangeError('Invalid scan coordinate');
      uv[i]=(1-strength)*x/(w-1)+strength*a;
      uv[i+1]=(1-strength)*y/(h-1)+strength*b;
    }
    if (!strength) return null;
    // A bilinear cell's Jacobian is affine. Test the four corner determinants.
    // Allow clipped nodes on a boundary, but reject inverted or collapsed cells.
    for (let y=0; y<h-1; y++) for (let x=0; x<w-1; x++) {
      const a=2*(y*w+x), b=a+2, d=a+2*w, c=d+2;
      const tx=uv[b]-uv[a], ty=uv[b+1]-uv[a+1], bx=uv[c]-uv[d], by=uv[c+1]-uv[d+1];
      const lx=uv[d]-uv[a], ly=uv[d+1]-uv[a+1], rx=uv[c]-uv[b], ry=uv[c+1]-uv[b+1];
      const tl=tx*ly-ty*lx, tr=tx*ry-ty*rx, bl=bx*ly-by*lx, br=bx*ry-by*rx;
      if (Math.min(tl,tr,bl,br)<-1e-12 || tl+br<1e-12) throw new RangeError('Folded scan grid');
    }
    return {cols:w-1,rows:h-1,uv};
  }

  // Compose inverse rotation, grid, curved edges and perspective in coordinate
  // space. Sample colour only once from the high-resolution source.
  async function project(input,map,out,rotation,mesh,pause) {
    const {x0,y0,ax,ay,bx,by,g,h,bend}=map;
    const {cols,rows,uv}=mesh||{};
    const {width:w,height:ht,data:src}=input;
    const {width:ow,height:oh,data:dst}=out;
    let i=0;
    for (let y=0; y<oh; y++) {
      if (!(y%32)) await pause();
      const t=(y+0.5)/oh;
      for (let x=0; x<ow; x++) {
        const s=(x+0.5)/ow;
        let u=s, v=t;
        if (rotation===90) { u=t; v=1-s; }
        else if (rotation===180) { u=1-s; v=1-t; }
        else if (rotation===270) { u=1-t; v=s; }
        if (mesh) {
          const gx=u*cols, gy=v*rows, col=gx|0, line=gy|0;
          const dx=gx-col, dy=gy-line;
          const a=2*(line*(cols+1)+col), b=a+2*(cols+1);
          const tl=(1-dx)*(1-dy), tr=dx*(1-dy), bl=(1-dx)*dy, br=dx*dy;
          u=uv[a]*tl+uv[a+2]*tr+uv[b]*bl+uv[b+2]*br;
          v=uv[a+1]*tl+uv[a+3]*tr+uv[b+1]*bl+uv[b+3]*br;
        }
        const z=1/(1+g*u+h*v);
        let px=(x0+ax*u+bx*v)*z, py=(y0+ay*u+by*v)*z;
        if (bend) {
          const p=u*(1-u)*z*z, q=v*(1-v)*z*z;
          px+=p*((1-v)*bend[0][0]+v*bend[2][0])+q*((1-u)*bend[3][0]+u*bend[1][0]);
          py+=p*((1-v)*bend[0][1]+v*bend[2][1])+q*((1-u)*bend[3][1]+u*bend[1][1]);
        }
        const xx=Math.min(w-1,Math.max(0,px-0.5));
        const yy=Math.min(ht-1,Math.max(0,py-0.5));
        const ix=xx|0, iy=yy|0, fx=xx-ix, fy=yy-iy;
        const a=(iy*w+ix)*4, b=a+(ix<w-1?4:0), row=iy<ht-1?w*4:0;
        const wa=(1-fx)*(1-fy), wb=fx*(1-fy), wc=(1-fx)*fy, wd=fx*fy;
        for (let c=0; c<3; c++) {
          dst[i++]=wa*src[a+c]+wb*src[b+c]+wc*src[a+row+c]+wd*src[b+row+c];
        }
        dst[i++]=255;
      }
    }
  }

  // Estimate the paper colour locally using a bright percentile in each tile.
  // Ignore isolated highlights and restrict colour casts so that a solid stamp
  // isn't mistaken for tinted paper. A small grid avoids a full-page blur buffer.
  async function paper({width:w,height:h,data},pause) {
    const step=Math.max(12,Math.ceil(Math.max(w,h)/52));
    const cols=Math.ceil(w/step), rows=Math.ceil(h/step);
    const grid=new Float32Array(cols*rows*3), hist=new Uint32Array(3*256);
    const stride=Math.ceil(step/24);
    let i=0;
    for (let r=0; r<rows; r++) {
      await pause();
      const y0=Math.floor(r*h/rows),y1=Math.floor((r+1)*h/rows);
      for (let c=0; c<cols; c++) {
        const x0=Math.floor(c*w/cols),x1=Math.floor((c+1)*w/cols);
        hist.fill(0);
        let samples=0;
        for (let y=y0; y<y1; y+=stride) for (let x=x0; x<x1; x+=stride) {
          const j=(y*w+x)*4;
          hist[data[j]]++;
          hist[256+data[j+1]]++;
          hist[512+data[j+2]]++;
          samples++;
        }
        for (let k=0; k<3; k++) {
          let value=255, left=samples*0.15;
          while (value>0 && (left-=hist[k*256+value])>0) value--;
          grid[i+k]=value;
        }
        const light=0.299*grid[i]+0.587*grid[i+1]+0.114*grid[i+2];
        for (let k=i; k<i+3; k++) grid[k]=Math.max(92,light-30,Math.min(light+30,grid[k]));
        i+=3;
      }
    }
    return {cols,rows,grid};
  }

  async function filterImage(image,filter,pause) {
    const {data,width:w,height:h}=image;
    if (filter==='gray') {
      for (let i=0; i<data.length; i+=4) {
        if (!(i%1048576)) await pause();
        data[i]=data[i+1]=data[i+2]=(77*data[i]+150*data[i+1]+29*data[i+2]+128)>>8;
      }
      return;
    }
    const {grid,cols,rows}=await paper(image,pause);
    const binary=filter==='bw';
    let i=0;
    for (let y=0; y<h; y++) {
      if (!(y%32)) await pause();
      const v=Math.max(0,(y+0.5)*rows/h-0.5), r=v|0, dy=v-r;
      const row=r<rows-1?cols*3:0;
      for (let x=0; x<w; x++,i+=4) {
        const u=Math.max(0,(x+0.5)*cols/w-0.5), c=u|0, dx=u-c;
        const a=(r*cols+c)*3, b=a+(c<cols-1?3:0);
        const wa=(1-dx)*(1-dy),wb=dx*(1-dy),wc=(1-dx)*dy,wd=dx*dy;
        // Saturated ink and stamps should keep their original hue and density.
        const span = Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2]);
        if (!binary && span>=70) continue;
        const mix = Math.min(1,(70-span)/42);
        let threshold=0;
        for (let k=0; k<3; k++) {
          const bg=wa*grid[a+k]+wb*grid[b+k]+wc*grid[a+row+k]+wd*grid[b+row+k];
          if (binary) threshold+=bg*(k===0?77:k===1?150:29);
          else data[i+k]+=mix*(data[i+k]*275/bg-16-data[i+k]);
        }
        if (binary) {
          const ink=77*data[i]+150*data[i+1]+29*data[i+2] < threshold*0.86;
          data[i]=data[i+1]=data[i+2]=ink?0:255;
        }
      }
    }
  }

  async function render(src,{points=frame,edges,grid,strength=1,filter='original',rotation=0,maxEdge=8192,signal}={}) {
    check(signal);
    if (!src?.width || !src.height || !valid(points,edges) || ![0,90,180,270].includes(rotation) ||
        !Number.isFinite(strength) || strength<0 || strength>1 ||
        !['original','enhance','gray','bw'].includes(filter) || !Number.isFinite(maxEdge) || maxEdge<1) {
      throw new RangeError('Invalid scan settings');
    }
    const mesh=prepareGrid(grid,strength);
    if (edges && midpoints(points).every(([x,y],i)=>x===edges[i][0] && y===edges[i][1])) edges=null;
    const pixelsFor=([x,y])=>[x*src.width,y*src.height];
    const corners=points.map(pixelsFor), handles=edges?.map(pixelsFor);
    // Keep the same crop size across all adjustments, strengths and previews.
    // The longer opposing chords determine the pre-rotation aspect ratio.
    const side=([x,y],[a,b])=>Math.hypot(x-a,y-b);
    const [tl,tr,br,bl]=corners;
    let w=Math.max(side(tl,tr),side(bl,br)), h=Math.max(side(tl,bl),side(tr,br));
    if (rotation%180) [w,h]=[h,w];
    const scale=Math.min(1,Math.min(Math.floor(maxEdge),8192)/Math.max(w,h),Math.sqrt(16e6/(w*h)));
    const ow=Math.max(1,Math.round(w*scale)), oh=Math.max(1,Math.round(h*scale));
    const pause=schedule(signal);
    const ctx=context(ow,oh);
    try {
      let image;
      if (!rotation && !mesh && !handles && points.every(([x,y],i)=>x===frame[i][0] && y===frame[i][1])) {
        draw(ctx,src,0,0,src.width,src.height);
        if (filter==='original') return ctx.canvas;
        image=ctx.getImageData(0,0,ow,oh);
      } else {
        const {pixels,map}=await readCrop(src,corners,handles,scale,pause);
        image=ctx.createImageData(ow,oh);
        await project(pixels,map,image,rotation,mesh,pause);
      }
      if (filter!=='original') await filterImage(image,filter,pause);
      check(signal);
      ctx.putImageData(image,0,0);
      return ctx.canvas;
    } catch (error) {
      ctx.canvas.width=0;
      throw error;
    }
  }

  // Advisory only. Measure on a consistent thumbnail to avoid a warning simply
  // because a phone produced a high-resolution photograph of small text.
  function quality(canvas) {
    if (!canvas?.width || !canvas.height) throw new RangeError('Empty scan');
    const scale=Math.min(1,512/Math.max(canvas.width,canvas.height));
    const w=Math.max(1,Math.round(canvas.width*scale)), h=Math.max(1,Math.round(canvas.height*scale));
    const ctx=context(w,h);
    draw(ctx,canvas,0,0,canvas.width,canvas.height);
    const {data}=ctx.getImageData(0,0,w,h);
    ctx.canvas.width=0;
    const luma=new Uint8Array(w*h);
    let total=0, ink=0, lap=0, gradient=0;
    for (let i=0; i<luma.length; i++) {
      const p=i*4;
      const lum=luma[i]=(77*data[p]+150*data[p+1]+29*data[p+2])>>8;
      total+=lum;
      if (lum<190) ink++;
    }
    for (let y=1; y<h-1; y++) for (let x=1; x<w-1; x++) {
      const i=y*w+x, v=luma[i];
      gradient+=(luma[i+1]-v)**2+(luma[i+w]-v)**2;
      lap+=(4*v-luma[i-1]-luma[i+1]-luma[i-w]-luma[i+w])**2;
    }
    const mean=total/luma.length;
    const dark=mean<78;
    const bright=mean>238 && ink<luma.length*0.002;
    const blur=!dark && !bright && (lap<luma.length*16 || lap<gradient*0.42);
    return {blur,dark,bright};
  }

  function validGrid(grid) {
    if (!grid) return false;
    try { for (const level of [1,.75,.5]) prepareGrid(grid,level); }
    catch { return false; }
    return true;
  }
  globalThis.PdfScanImage=Object.freeze({valid,midpoints,render,quality,validGrid});
})();
