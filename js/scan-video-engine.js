// Both the file sampler and the camera use the same descriptors. Keep the
// original composition so a fixed scan boundary applies across the whole batch.
const side=256, tile=16;

function check(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException('Cancelled','AbortError');
}

function context(w,h) {
  const canvas=document.createElement('canvas');
  canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  if (!ctx) throw Error('video');
  ctx.imageSmoothingQuality='high';
  return ctx;
}

async function encode(canvas,signal) {
  check(signal);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));
  check(signal);
  if (!blob) throw Error('video');
  return blob;
}

function dimensions(video) {
  const w=video.videoWidth||video.width, h=video.videoHeight||video.height;
  if (!(w && h)) throw Error('video');
  const k=Math.min(1,2560/Math.max(w,h),Math.sqrt(3600000/(w*h)));
  return [Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k))];
}

export async function captureFrame(video,time,{signal}={}) {
  check(signal);
  const [w,h]=dimensions(video);
  const ctx=context(w,h);
  try {
    ctx.drawImage(video,0,0,w,h);
    return await encode(ctx.canvas,signal);
  } finally {ctx.canvas.width=0;}
}

// A warm region over paper is a *possible* obstruction. This is intentionally
// advisory: a photo, a stamp or a wood desk can have similar colours. A colour
// match alone must never be a reason to retouch the document.
function warm(r,g,b) {
  return r>65 && r-b>=20 && r-g>=8 && g+10>b && g<235;
}

function paperMask(signature,data) {
  const cols=new Uint16Array(side),rows=new Uint16Array(side);
  for (let i=0;i<signature.length;i++) {
    if (signature[i]<150 || Math.abs(data[i*4]-data[i*4+2])>50) continue;
    cols[i%side]++; rows[Math.floor(i/side)]++;
  }
  const stripe=n=>n>side*.24;
  let l=cols.findIndex(stripe),r=cols.findLastIndex(stripe);
  let t=rows.findIndex(stripe),b=rows.findLastIndex(stripe);
  if (r-l<side*.2 || b-t<side*.2) {l=t=0; r=b=side-1;}
  const mask=new Uint8Array(signature.length);
  let count=0;
  for (let y=t;y<=b;y++) for(let x=l;x<=r;x++) {
    const i=y*side+x,j=i*4;
    if (warm(data[j],data[j+1],data[j+2])) {mask[i]=1;count++;}
  }
  return {mask,coverage:count/((r-l+1)*(b-t+1)),bounds:[l,t,r,b]};
}

export function sampleFrame(video,time) {
  const [w,h]=dimensions(video);
  const ctx=context(side,side);
  ctx.drawImage(video,0,0,side,side);
  const {data}=ctx.getImageData(0,0,side,side);
  ctx.canvas.width=0;
  const signature=new Uint8Array(side*side);
  let lap=0,grad=0;
  for (let i=0,j=0;i<signature.length;i++,j+=4) {
    signature[i]=(77*data[j]+150*data[j+1]+29*data[j+2])>>8;
  }
  for (let y=1;y<side-1;y++) for (let x=1;x<side-1;x++) {
    const i=y*side+x,v=signature[i];
    const dx=v-signature[i+1],dy=v-signature[i+side];
    const d=dx+dy+2*v-signature[i-1]-signature[i-side];
    lap+=d*d; grad+=dx*dx+dy*dy;
  }
  const sharpness=lap/signature.length;
  return {time,w,h,signature,sharpness,blur:sharpness<65 || lap<grad*.5,...paperMask(signature,data)};
}

export function frameChange(a,b) {
  if (!a || !b) return 'motion';
  if (a.w!==b.w || a.h!==b.h) return 'page';
  const l=a.signature,r=b.signature;
  let hot=0,rows=0,diff=0,peak=0;
  const muted=(a.coverage>.003 || b.coverage>.003) && Math.max(a.coverage,b.coverage)<.35;
  // Compare the union of the likely paper regions. Ignore uniform changes in
  // illumination per tile so auto-exposure doesn't look like a page turn.
  const left=Math.min(a.bounds[0],b.bounds[0]),top=Math.min(a.bounds[1],b.bounds[1]);
  const right=Math.max(a.bounds[2],b.bounds[2]),bottom=Math.max(a.bounds[3],b.bounds[3]);
  const values=new Int16Array(tile*tile);
  for(let y=top;y<=bottom;y+=tile) {
    let changed=0;
    for(let x=left;x<=right;x+=tile) {
      let mean=0,n=0,delta=0;
      for(let yy=y; yy<=bottom && yy<y+tile; yy++) {
        const end=yy*side+Math.min(x+tile,right+1);
        for(let i=yy*side+x;i<end;i++) {
          if (muted && (a.mask[i] || b.mask[i])) continue;
          values[n++]=l[i]-r[i];
          mean+=l[i]-r[i];
        }
      }
      if(!n) continue;
      mean/=n;
      for(let j=0;j<n;j++)delta+=Math.abs(values[j]-mean);
      diff+=delta;peak=Math.max(peak,delta);
      if(delta>tile*tile*4) {hot++;changed++;}
    }
    if(changed>=2)rows++;
  }
  if(hot>=16 && rows>=5) return 'page';
  return diff>(right-left+1)*(bottom-top+1)*1.5 || hot>=4 || peak>tile*tile*12?'motion':'still';
}

function rank(frame) {
  return frame.sharpness/(1+frame.coverage*10);
}

// Prefer an equally sharp frame whose suspected obstruction is *not* shared
// by most alternatives. This matters when a finger paused above one line.
function rankSelection(selection) {
  const counts=new Uint8Array(side*side);
  for(const frame of selection) if (frame.coverage>.003) {
    for(let i=0;i<counts.length;i++) counts[i]+=frame.mask[i];
  }
  const scores=new Map(selection.map(frame=>{
    let unavailable=0,covered=0;
    if(frame.coverage>.003) for(let i=0;i<counts.length;i++) if(frame.mask[i]) {
      covered++;
      if(counts[i]*2>=selection.length) unavailable++;
    }
    return [frame,rank(frame)/(1+.4*unavailable/Math.max(1,covered))];
  }));
  return selection.slice().sort((a,b)=>scores.get(b)-scores.get(a));
}

async function decode(ctx,blob,signal) {
  check(signal);
  const img=await createImageBitmap(blob);
  try {
    check(signal);
    if (img.width!==ctx.canvas.width || img.height!==ctx.canvas.height) throw Error('video');
    ctx.drawImage(img,0,0);
    return ctx.getImageData(0,0,img.width,img.height);
  } finally {img.close();}
}

// Estimate small integer translations from sparse, high-contrast page details.
// Require distributed agreement at full resolution before borrowing any pixels.
// If a page bends, rotates or changes, keep the original sharp frame for review.
function align(reference,other,base,peer) {
  const {w,h,mask}=base;
  const radius=Math.min(8,Math.ceil(Math.min(w,h)/160)), margin=radius+2;
  const step=Math.max(2,Math.round(Math.sqrt(w*h/30000)));
  const features=[];
  let minX=w,maxX=0,minY=h,maxY=0;
  for(let y=margin;y<h-margin;y+=step) for(let x=margin;x<w-margin;x+=step) {
    const m=Math.floor(y*side/h)*side+Math.floor(x*side/w);
    const j=4*(y*w+x)+1,v=reference[j];
    if (mask[m] || peer.mask[m] || Math.max(Math.abs(v-reference[j+4]),Math.abs(v-reference[j+w*4]))<55) continue;
    features.push(j);
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  if(features.length<32 || maxX-minX<w*.2 || maxY-minY<h*.2) return;
  let best=Infinity,offset;
  for(let y=-radius;y<=radius;y++) for(let x=-radius;x<=radius;x++) {
    const shift=(y*w+x)*4;
    let error=0;
    for(const i of features) {
      error+=Math.min(60,Math.abs(reference[i]-other[i+shift]));
      if(error>best)break;
    }
    if(error<best || (error===best && !shift)) {best=error;offset={x,y,shift};}
  }
  if(best/features.length<9) return offset;
}

// Expand the thumbnail mask slightly for JPEG colour bleed. Image changes
// outside this area are never candidates for recovery.
function repairMask(mask) {
  const area=new Uint8Array(mask.length);
  for(let y=0;y<side;y++) for(let x=0;x<side;x++) if(mask[y*side+x]) {
    for(let dy=Math.max(y-2,0);dy<=Math.min(y+2,side-1);dy++)
      area.fill(1,dy*side+Math.max(0,x-2),dy*side+Math.min(side,x+3));
  }
  return area;
}

function distance(a,i,b,j) {
  return Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2]);
}

// Require a strict majority of all selected frames to agree on the replacement,
// then copy the closest *observed* RGB triplet. No inpainting or OCR guessing.
async function recover(reference,donors,base,required,signal) {
  const {w,h}=base,area=repairMask(base.mask);
  let count=0,deadline=performance.now()+16;
  for(let y=0;y<h;y++) {
    if(performance.now()>deadline) {
      await new Promise(resolve=>setTimeout(resolve,0));
      check(signal);deadline=performance.now()+16;
    }
    const row=Math.floor(y*side/h)*side;
    for(let x=0,i=y*w*4;x<w;x++,i+=4) {
      if(!area[row+Math.floor(x*side/w)]) continue;
      let best,loss=Infinity;
      for(const a of donors) {
        if(x+a.x<0 || x+a.x>=w || y+a.y<0 || y+a.y>=h ||
           distance(reference,i,a.data,i+a.shift)<58) continue;
        let votes=0,total=0;
        for(const b of donors) {
          if(x+b.x<0 || x+b.x>=w || y+b.y<0 || y+b.y>=h)continue;
          const d=distance(a.data,i+a.shift,b.data,i+b.shift);
          if(d<45) {votes++;total+=d;}
        }
        if(votes>=required && total<loss) {best=a;loss=total;}
      }
      if (!best)continue;
      for(let j=i;j<i+3;j++)reference[j]=best.data[j+best.shift];
      count++;
    }
  }
  return count;
}

export async function buildPage(selection,{signal}={}) {
  check(signal);
  const sorted=rankSelection(selection);
  const base=sorted[0],{w,h,time}=base;
  const warnings=[];
  if (base.blur) warnings.push('blur');
  if (Math.min(w,h)<480 || sorted.length<3) warnings.push('low');
  let image=base.image,covered=base.coverage>.003;
  if (covered && base.coverage<.4 && sorted.length>=3 && typeof createImageBitmap==='function') {
    const ctx=context(w,h);
    try {
      const original=await decode(ctx,image,signal);
      const donors=[], required=Math.floor(sorted.length/2)+1;
      for(const peer of sorted.slice(1)) {
        if (peer.w!==w || peer.h!==h || peer.blur) continue;
        const {data}=await decode(ctx,peer.image,signal);
        const match=align(original.data,data,base,peer);
        if(match) donors.push({...match,data});
      }
      if(donors.length<required) warnings.push('motion');
      else {
        const changed=await recover(original.data,donors,base,required,signal);
        if(changed>w*h*.0005 && changed<w*h*.25) {
          ctx.putImageData(original,0,0);
          image=await encode(ctx.canvas,signal);
          covered=sampleFrame(ctx.canvas,time).coverage>.003;
          warnings.push('recovered');
        }
      }
    } finally {ctx.canvas.width=0;}
  }
  if (covered) warnings.push('cover');
  return {image,time,frames:sorted.map(({image,time,coverage})=>({image,time,covered:coverage>.003})),warnings};
}

// Wait for decodable pixels, not just a changed currentTime. Failed seeks,
// camera roll files without durations, cancellation and decode errors must all
// finish promptly and release event handlers.
function waitMedia(video,event,signal,start) {
  check(signal);
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(failed,15000);
    function clear() {
      clearTimeout(timeout);
      video.removeEventListener(event,done);
      video.removeEventListener('error',failed);
      signal?.removeEventListener('abort',failed);
    }
    function done() { clear(); resolve(); }
    function failed() { clear(); reject(signal?.reason || Error('video')); }
    video.addEventListener(event,done);
    video.addEventListener('error',failed);
    signal?.addEventListener('abort',failed);
    if (video.error) failed();
    else try { start?.(); } catch { failed(); }
  });
}

async function seek(video,time,signal) {
  check(signal);
  if (video.seeking || video.currentTime!==time || video.readyState<2)
    await waitMedia(video,'seeked',signal,()=>{video.currentTime=time;});
  check(signal);
  if (video.readyState<2 || !video.videoWidth) throw Error('video');
}

function choices(frames) {
  // Sample across the whole pause, so distinct hand positions have a vote.
  // Keep a clear, uncovered frame even when it was only briefly visible.
  const best=list=>list.reduce((a,b)=>rank(a)>=rank(b)?a:b);
  const n=Math.min(5,frames.length), selected=[];
  for (let i=0;i<n;i++) selected.push(best(frames.slice(
    Math.floor(i*frames.length/n),Math.floor((i+1)*frames.length/n))));
  return selected;
}

async function groups(video,count,signal,onProgress) {
  const list=[];
  let previous,anchor,active,interrupted=false;
  const remember=({time,sharpness,coverage=0})=>({time,sharpness,coverage});
  for(let i=0;i<count;i++) {
    const time=(i+.5)*video.duration/count;
    await seek(video,time,signal);
    const frame=sampleFrame(video,time);
    const change=frameChange(frame,previous);
    if (change==='page') interrupted=true;
    if (previous && change==='still' && !frame.blur && !previous.blur) {
      const relative=frameChange(frame,anchor);
      if (!anchor || relative==='page' || (interrupted && relative==='motion')) {
        const similar=!!anchor && relative==='motion';
        active={frames:[remember(previous)],similar};
        list.push(active);
        anchor=previous;
      } else if (active.frames.at(-1).time!==previous.time) {
        active.frames.push(remember(previous));
      }
      active.frames.push(remember(frame));
      interrupted=false;
    }
    previous=frame;
    onProgress((i+1)/count*.64);
  }
  return list.filter(group=>group.frames.length>=3);
}

export async function extractVideo(video,file,{signal,onProgress=()=>{},onPage,maxBytes=Infinity}) {
  check(signal);
  video.pause();
  if (video.readyState<1) await waitMedia(video,'loadedmetadata',signal);
  // Some MediaRecorder WebM files have no index duration until an end seek.
  if (video.duration===Infinity) await waitMedia(video,'seeked',signal,()=>{video.currentTime=1e9;});
  const duration=video.duration;
  if (!(duration>0) || !Number.isFinite(duration) || !video.videoWidth) throw Error('video');
  const count=Math.max(1,Math.ceil(duration*(duration>180?4:8)));
  if (count>5760) throw Error('limit');
  onProgress(0);
  const scenes=await groups(video,count,signal,onProgress);
  let total=0;
  for (let i=0;i<scenes.length;i++) {
    check(signal);
    if (i>=200) throw Error('limit');
    const {frames,similar}=scenes[i];
    const picks=choices(frames), selection=[];
    for(const {time} of picks) {
      await seek(video,time,signal);
      const frame=sampleFrame(video,time);
      frame.image=await captureFrame(video,time,{signal});
      selection.push(frame);
      onProgress(.64+.36*(i+selection.length/(picks.length+1))/scenes.length);
    }
    const page=await buildPage(selection,{signal});
    if (similar) page.warnings.push('similar');
    for (const image of new Set([page.image,...page.frames.map(f=>f.image)])) total+=image.size;
    if (total>maxBytes) throw Error('limit');
    check(signal);
    onPage(page);
    onProgress(.64+.36*(i+1)/scenes.length);
  }
  check(signal);
  onProgress(1);
}
