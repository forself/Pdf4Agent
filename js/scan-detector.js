/* DocAligner LCNet100. Predictions are suggestions; the four handles remain editable.
 * Weights, run-time attribution and corresponding source: licenses/scan/.
 */
(() => {
  'use strict';
  function detectorWorker() {
    const hashes = {
      ortJS:'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d',
      wasmLoader:'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
      wasmBinary:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
      model:'f4117b786e3a18470f3865c93f3c2bd69d9b998edd60f385574a5c665e79594e'
    };
    let session;
    async function unpack(key, value) {
      let compressed;
      if (Uint8Array.fromBase64) compressed = Uint8Array.fromBase64(value);
      else {
        const bytes = atob(value);
        compressed = new Uint8Array(bytes.length);
        for (let i=0; i<bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
      }
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      const bytes = await new Response(stream).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('') !== hashes[key]) {
        throw Error('Invalid scan resource');
      }
      return bytes;
    }
    async function initialize(assets) {
      const urls = [];
      async function resource(key, type) {
        const url = URL.createObjectURL(new Blob([await unpack(key,assets[key])], {type}));
        urls.push(url);
        return url;
      }
      try {
        importScripts(await resource('ortJS','text/javascript'));
        const wasm = self.ort.env.wasm;
        wasm.numThreads = 1;
        wasm.proxy = false;
        wasm.wasmPaths = {
          mjs:await resource('wasmLoader','text/javascript'),
          wasm:await resource('wasmBinary','application/wasm')
        };
        self.postMessage({progress:0.55});
        const model = await unpack('model',assets.model);
        self.postMessage({progress:0.7});
        session = await self.ort.InferenceSession.create(model,{executionProviders:['wasm']});
      } finally {
        for (const url of urls) URL.revokeObjectURL(url);
      }
    }

    // Find the dominant connected peak in each heatmap. Avoid averaging peaks
    // on two competing documents, which can put a handle through printed text.
    function peak(map,w,h) {
      const queue = new Int32Array(map.length);
      let best = 0, point = null;
      for (let i=0; i<map.length; i++) {
        if (!(map[i] >= 0.3)) continue;
        let count=1, x=0, y=0, sum=0;
        queue[0] = i;
        map[i] = -map[i];
        for (let j=0; j<count; j++) {
          const k=queue[j], u=k%w, v=Math.floor(k/w), weight=-map[k];
          x += (u+0.5)*weight;
          y += (v+0.5)*weight;
          sum += weight;
          for (let row=Math.max(0,v-1); row<=Math.min(h-1,v+1); row++) {
            for (let col=Math.max(0,u-1); col<=Math.min(w-1,u+1); col++) {
              const next = row*w+col;
              if (map[next]>=0.3) { map[next]=-map[next]; queue[count++]=next; }
            }
          }
        }
        if (sum>best) { best=sum; point=[x/(sum*w),y/(sum*h)]; }
      }
      return point;
    }
    // The model may miss a sheet, or take a block of print for one. So believe a
    // side only where the photo shows a paper edge, or where nothing beyond it
    // could be print. Otherwise report no paper: every caller then keeps the
    // whole photo and says so, instead of cutting off the ends of the lines.
    const SIZE=256, STEPS=Array.from({length:33},(_,k)=>0.1+0.025*k);
    const inside=(x,y)=>x>=0 && y>=0 && x<SIZE && y<SIZE;
    const at=(map,x,y)=>inside(x,y) ? map[Math.floor(y)*SIZE+Math.floor(x)] : NaN;
    const colour=(maps,x,y)=>inside(x,y) ? maps.map(map=>map[Math.floor(y)*SIZE+Math.floor(x)]) : null;
    const apart=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
    // A side, with its unit normal pointing out of the clockwise quad.
    function side([ax,ay],[bx,by]) {
      const len=Math.hypot(bx-ax,by-ay);
      return {x:ax,y:ay,dx:bx-ax,dy:by-ay,nx:(by-ay)/len,ny:(ax-bx)/len,len};
    }
    // Continuous lighter-to-darker edges beyond a side, nearest first. 33 rays
    // look outward. An edge counts when 22 of them agree on one line.
    function paperEdges(a,b,lum,from=-4) {
      const {x,y,dx,dy,nx,ny,len}=side(a,b), edges=[];
      let hits=[];
      for (const t of STEPS) {
        const along=d=>at(lum,x+dx*t+d*nx,y+dy*t+d*ny);
        let best=0, distance;
        for (let s=from; s<=SIZE; s++) {
          // Thin black rules have no sustained change across this strip.
          const drop=Math.min(along(s-2),along(s-4))-Math.max(along(s+2),along(s+4));
          const score=drop>16 ? (drop+along(s-1)-along(s+1))/2 : 0;
          if (score>24) { if (score>best) { best=score; distance=s; } }
          else if (best) { hits.push([t,distance,best]); best=0; }
        }
      }
      while (edges.length<4) {
        let inliers=[];
        for (const [t,d] of hits) {
          for (const [t2,d2] of hits) {
            if (t2-t<0.4) continue;
            const slope=(d2-d)/(t2-t);
            if (Math.abs(slope)>0.33*len) continue;
            const rays=new Map();
            for (const hit of hits) if (Math.abs(hit[1]-d-(hit[0]-t)*slope)<2) rays.set(hit[0],hit);
            if (rays.size>inliers.length) inliers=[...rays.values()];
          }
        }
        if (inliers.length<22) break;
        hits=hits.filter(hit=>!inliers.includes(hit));
        let st=0,sd=0,stt=0,std=0;
        for (const [t,d] of inliers) { st+=t; sd+=d; stt+=t*t; std+=t*d; }
        const n=inliers.length, slope=(n*std-st*sd)/(n*stt-st*st), offset=(sd-st*slope)/n, end=offset+slope;
        edges.push({distance:offset+slope/2,strength:inliers.reduce((sum,hit)=>sum+hit[2],0)/n,line:[[x+offset*nx,y+offset*ny],[x+dx+end*nx,y+dy+end*ny]]});
      }
      return edges.sort((p,q)=>p.distance-q.distance);
    }
    // A faint edge, such as white paper on a pale desk: the same small change of
    // the ground at nearly every point of the predicted side. Paper is not much
    // darker than what it lies on: that would be a heading above white paper.
    function faintEdge(a,b,ground) {
      const {x,y,dx,dy,nx,ny}=side(a,b);
      for (let s=-4; s<=4; s++) {
        const steps=[];
        for (const t of STEPS) {
          const [p,q,u,v]=[-5,-3,3,5].map(d=>colour(ground,x+dx*t+(s+d)*nx,y+dy*t+(s+d)*ny));
          if (p && q && u && v) steps.push(p.map((_,i)=>(p[i]+q[i]-u[i]-v[i])/2));
        }
        const mean=[0,1,2].map(i=>steps.reduce((sum,v)=>sum+v[i],0)/steps.length), size=Math.hypot(...mean);
        if (size>10 && mean[0]+2*mean[1]+mean[2]>-100 && steps.filter(v=>(v[0]*mean[0]+v[1]*mean[1]+v[2]*mean[2])/size>8).length>=27) return true;
      }
      return false;
    }
    function meet(lines) {
      return lines.map(([[x,y],[x2,y2]],i)=>{
        const [[u,v],[u2,v2]]=lines[(i+3)%4], dx=x2-x, dy=y2-y, du=u2-u, dv=v2-v;
        const t=((u-x)*dv-(v-y)*du)/(dx*dv-dy*du);
        return [x+t*dx,y+t*dy];
      });
    }
    // Do both neighbouring paper edges carry on past this side? Then it is a
    // coloured heading or a panel on the sheet, not the end of the sheet.
    function carriesOn(quad,i,rgb) {
      return [[(i+3)%4,i],[(i+2)%4,(i+1)%4]].every(([from,corner])=>{
        const {dx,dy,nx,ny,len}=side(quad[from],quad[corner]), [x,y]=quad[corner];
        let edge=0;
        for (let d=4; d<=12; d++) {
          const u=x+d*dx/len, v=y+d*dy/len;
          edge+=[-2,0,2].some(w=>{
            const [p,q,r,s]=[-5,-3,3,5].map(e=>colour(rgb,u+(w+e)*nx,v+(w+e)*ny));
            return p && q && r && s && Math.min(apart(p,r),apart(p,s),apart(q,r),apart(q,s))>28;
          });
        }
        return edge>=7;
      });
    }
    // Small marks on an even ground, as print looks at this scale.
    function separate(rgb,lum) {
      // The highest (sign 1) or lowest (-1) value within 4 pixels, by rows and columns.
      function spread(src,sign) {
        let from=src;
        for (const step of [1,SIZE]) {
          const out=new Uint8Array(src.length);
          for (let i=0; i<out.length; i++) {
            const place=step===1 ? i%SIZE : Math.floor(i/SIZE), end=Math.min(SIZE-1-place,4);
            let v=from[i];
            for (let d=-Math.min(place,4); d<=end; d++) {
              const w=from[i+d*step];
              if (sign>0 ? w>v : w<v) v=w;
            }
            out[i]=v;
          }
          from=out;
        }
        return from;
      }
      const close=map=>spread(spread(map,1),-1), closed=close(lum), opened=spread(spread(lum,-1),1);
      return {ground:rgb.map(close),dark:lum.map((v,i)=>closed[i]-v>22),light:lum.map((v,i)=>v-opened[i]>30)};
    }
    // Print beyond a side. Where an edge was seen, look only at ground that could
    // be more of the paper. Where none was, look as far as the photo goes, and
    // take another ground there for a part of the sheet too.
    function printBeyond(quad,i,ink,seen) {
      const {x,y,dx,dy,nx,ny,len}=side(quad[i],quad[(i+1)%4]);
      const rows=new Uint16Array(2*SIZE);
      let touching=0, other=0, rays=0;
      for (let t=0; t<=1; t+=0.8/len) {
        const u=x+dx*t, v=y+dy*t, paper=colour(ink.ground,u-7*nx,v-7*ny);
        let near=0, shadow=true, change=false;
        rays++;
        for (let d=1; inside(u+d*nx,v+d*ny); d++) {
          const ground=colour(ink.ground,u+d*nx,v+d*ny);
          if (seen && d>3 && paper && apart(paper,ground)>62) break;
          if (!seen && paper && apart(paper,ground)>62) change=true;
          if (!at(ink.dark,u+d*nx,v+d*ny) && (seen || !at(ink.light,u+d*nx,v+d*ny))) { if (d>3) shadow=false; }
          else if (d<4) near=1;
          else if (!shadow) rows[d]++;
        }
        touching+=near; other+=change;
      }
      // Not print: a shadow that starts at the side, or marks all along it.
      const print=rows.reduce((sum,n)=>n<0.7*rays ? sum+n : sum,0);
      return print>=12 || (!seen && (other>0.2*rays || (touching>=6 && touching<0.8*rays)));
    }
    function settle(found,rgba) {
      const rgb=[0,1,2].map(c=>Uint8Array.from({length:SIZE*SIZE},(_,i)=>rgba[i*4+c]));
      const lum=rgb[0].map((v,i)=>(v+2*rgb[1][i]+rgb[2][i])/4), ink=separate(rgb,lum);
      const scaled=quad=>quad.map(p=>p.map(v=>v/SIZE));
      const possible=quad=>quad.every(p=>p.every(v=>v>-0.05*SIZE && v<1.05*SIZE)) && convex(scaled(quad));
      // Move each side out to the nearest paper edge, over any edge that the
      // sheet visibly carries on beyond.
      function follow(quad) {
        let seen=[];
        for (let round=0; round<5; round++) {
          const lines=quad.map((p,i)=>{
            const edges=paperEdges(p,quad[(i+1)%4],lum);
            // At first take the strongest edge close by: a pale panel on the
            // sheet has weaker edges than the sheet. Then only settle in.
            const close=round ? [] : edges.filter(e=>e.distance<46).sort((e,f)=>f.strength-e.strength);
            const edge=close[0] || edges[0];
            seen[i]=!!edge;
            return edge ? edge.line : [p,quad[(i+1)%4]];
          });
          let next=meet(lines);
          for (let i=0; i<4 && possible(next); i++) {
            if (!seen[i] || !(carriesOn(next,i,rgb) || printBeyond(next,i,ink,true))) continue;
            const edge=paperEdges(next[i],next[(i+1)%4],lum,6)[0];
            seen[i]=!!edge;
            if (edge) { lines[i]=edge.line; next=meet(lines); }
          }
          if (!possible(next)) return null;
          const moved=Math.max(...next.map((p,i)=>Math.hypot(p[0]-quad[i][0],p[1]-quad[i][1])));
          quad=next;
          if (moved<0.7) break;
        }
        return {quad,seen};
      }
      const check=candidate=>{
        if (!candidate) return null;
        const {quad}=candidate, seen=candidate.seen.map((v,i)=>v || faintEdge(quad[i],quad[(i+1)%4],ink.ground));
        return quad.some((p,i)=>carriesOn(quad,i,rgb) || printBeyond(quad,i,ink,seen[i])) ? null
          : {quad,clear:candidate.seen.every(Boolean),outlined:seen.every(Boolean)};
      };
      let best=found && check(follow(found.map(p=>p.map(v=>v*SIZE))));
      if (!best?.outlined) {
        // Without a full outline from the prediction, look outward from the middle.
        const wide=check(follow([[.35,.35],[.65,.35],[.65,.65],[.35,.65]].map(p=>p.map(v=>v*SIZE))));
        if (wide?.clear) best=wide;
      }
      return best ? convex(scaled(best.quad).map(p=>p.map(v=>Math.min(1,Math.max(0,v))))) : null;
    }
    function corners(output) {
      const [batch,channels,h,w] = output.dims, size=h*w;
      if (batch!==1 || channels!==4 || !size) throw Error('Unexpected scan output');
      const points = [0,1,2,3].map(i=>peak(output.data.subarray(i*size,(i+1)*size),w,h));
      if (points.some(p=>!p)) return null;
      return convex(points);
    }
    function convex(points) {
      // Require four distinct, convex corners, clockwise in image coordinates.
      let area=0;
      for (let i=0; i<4; i++) {
        const [ax,ay]=points[i], [bx,by]=points[(i+1)%4], [cx,cy]=points[(i+2)%4];
        if ((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)<0.008 || Math.hypot(bx-ax,by-ay)<0.055) return null;
        area += ax*by-bx*ay;
      }
      return area>0.1 ? points : null;
    }
    self.onmessage = async ({data:{assets,rgba}}) => {
      let input, outputs;
      try {
        if (!session) await initialize(assets);
        self.postMessage({progress:0.88});
        // Reproduce DocAligner's OpenCV BGR input, 256 x 256 NCHW, range [0,1].
        const n=256*256, values=new Float32Array(3*n);
        for (let i=0; i<n; i++) {
          values[i]=rgba[4*i+2]/255;
          values[n+i]=rgba[4*i+1]/255;
          values[n*2+i]=rgba[i*4]/255;
        }
        input = new self.ort.Tensor('float32',values,[1,3,256,256]);
        outputs = await session.run({img:input});
        self.postMessage({points:settle(corners(outputs.heatmap),rgba)});
      } catch {
        self.postMessage({error:true});
      } finally {
        input?.dispose();
        for (const output of Object.values(outputs||{})) output.dispose();
      }
    };
  }

  if (typeof document==='undefined') return detectorWorker();
  const src = document.currentScript.src;
  const assetsURL = new URL('../vendor/scan/docaligner.js',src);
  const cancelled = () => new DOMException('Cancelled','AbortError');
  let worker, active, generation=0, queue=Promise.resolve(), idle;
  function release() {
    clearTimeout(idle);
    worker?.terminate();
    worker=null;
  }
  function dispose() {
    generation++;
    active?.abort();
    release();
  }
  function load(signal) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const clean=()=>{
        script.remove();
        script.onload=script.onerror=null;
        signal.removeEventListener('abort',abort);
      };
      const abort=()=>{
        clean();
        // Removing a pending script cannot always cancel a cache read.
        script.onload=()=>{ delete globalThis.Pdf4AgentScanAssets; };
        reject(cancelled());
      };
      script.onerror=()=>{ clean(); reject(Error('Scan resource unavailable')); };
      script.onload=()=>{
        const assets=globalThis.Pdf4AgentScanAssets;
        delete globalThis.Pdf4AgentScanAssets;
        clean();
        if (assets) resolve(assets);
        else reject(Error('Empty scan resource'));
      };
      const pin=globalThis.Pdf4AgentPins?.hashes['vendor/scan/docaligner.js'];
      if (location.protocol!=='file:' && pin) {
        script.integrity='sha256-'+btoa(pin.match(/../g).map(hex=>String.fromCharCode(parseInt(hex,16))).join(''));
      }
      script.src=assetsURL.href;
      signal.addEventListener('abort',abort,{once:true});
      document.head.append(script);
    });
  }
  function createWorker() {
    // HTTP pages forbid blob script imports. A dedicated same-origin worker
    // uses its own policy. For file:// the blob worker is entirely local.
    if (location.protocol!=='file:') return new Worker(src);
    const url=URL.createObjectURL(new Blob(['(',detectorWorker.toString(),')()'],{type:'text/javascript'}));
    try { return new Worker(url); }
    finally { URL.revokeObjectURL(url); }
  }
  async function run(canvas,signal,progress) {
    clearTimeout(idle);
    signal.throwIfAborted();
    const small=document.createElement('canvas');
    small.width=small.height=256;
    const ctx=small.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,256,256);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(canvas,0,0,256,256);
    const rgba=ctx.getImageData(0,0,256,256).data;
    small.width=small.height=0;
    progress(0.05);
    signal.throwIfAborted();
    const assets=worker ? null : await load(signal);
    signal.throwIfAborted();
    progress(assets ? 0.4 : 0.8);
    signal.throwIfAborted();
    worker ??= createWorker();
    const points=await new Promise((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(cancelled()),{once:true});
      const fail=()=>reject(Error('Scan detector unavailable'));
      worker.onerror=worker.onmessageerror=fail;
      worker.onmessage=({data})=>{
        if (data.error) fail();
        else if (data.progress) progress(data.progress);
        else resolve(data.points);
      };
      worker.postMessage({assets,rgba},[rgba.buffer]);
    });
    signal.throwIfAborted();
    worker.onmessage=worker.onerror=worker.onmessageerror=null;
    idle=setTimeout(release,60000);
    progress(1);
    return points;
  }
  function detect(canvas,{signal,onProgress=()=>{}}={}) {
    const batch=generation;
    const job=queue.then(async()=>{
      if (signal?.aborted || generation!==batch) throw cancelled();
      const control=active=new AbortController();
      const abort=()=>control.abort();
      signal?.addEventListener('abort',abort,{once:true});
      try { return await run(canvas,control.signal,onProgress); }
      catch (error) { release(); throw error; }
      finally { active=null; signal?.removeEventListener('abort',abort); }
    });
    queue=job.catch(()=>{});
    return job;
  }
  globalThis.PdfScanDetector=Object.freeze({detect,dispose});
})();
