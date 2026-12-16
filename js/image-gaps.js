// Measure a narrow strip of samples along each source axis. Keep alpha so a
// transparent gutter remains distinct even between two white sheets of paper.
const difference=(pixels,i,j)=>Math.max(
  Math.abs(pixels[i]-pixels[j]),Math.abs(pixels[i+1]-pixels[j+1]),
  Math.abs(pixels[i+2]-pixels[j+2]),Math.abs(pixels[i+3]-pixels[j+3])
);

function profile(img,vertical){
  const length=vertical?img.naturalWidth:img.naturalHeight;
  const across=vertical?img.naturalHeight:img.naturalWidth;
  const w=Math.min(320,across),h=Math.min(8192,length);
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('Canvas unavailable');
  let pixels;
  try{
    if(vertical)ctx.setTransform(0,1,1,0,0,0);
    ctx.drawImage(img,0,0,vertical?h:w,vertical?w:h);
    pixels=ctx.getImageData(0,0,w,h).data;
  }finally{
    canvas.width=canvas.height=0;
  }
  const color=new Uint32Array(h),flat=new Uint8Array(h),paper=new Uint8Array(h);
  for(let r=0;r<h;r++){
    const from=r*w*4,to=from+w*4;
    // Pick a majority colour without a histogram per row, then measure actual
    // coverage. Small marks, JPEG noise and an intersecting gap are tolerated.
    let ref=from,votes=0;
    for(let i=from;i<to;i+=28){
      if(!votes)ref=i;
      votes+=difference(pixels,i,ref)<=10?1:-1;
    }
    color[r]=ref;
    let same=0,white=0;
    for(let i=from;i<to;i+=4){
      if(difference(pixels,i,ref)<=10)same++;
      if(pixels[i+3]<16||Math.min(pixels[i],pixels[i+1],pixels[i+2])>=239)white++;
    }
    flat[r]=same>=w*.94;
    paper[r]=white>=w*.992;
  }
  // A gutter has two edges across most of the image. A change in page
  // background alone has one edge, and a normal text row has neither.
  function edge(ref,from,step,reach){
    for(let row=from;row>=0&&row<h&&Math.abs(row-from)<reach;row+=step){
      const start=row*w*4;
      let count=0;
      for(let i=start;i<start+w*4;i+=4)if(difference(pixels,i,ref)>=10)count++;
      if(count<w*.68)continue;
      // A header rule next to a white margin may look like a second gap.
      // Check that the new background lasts past a thin stroke.
      const beyond=row+step*Math.min(6,reach);
      if(beyond<0||beyond>=h)return null;
      const away=beyond*w*4;
      let sustained=0;
      for(let i=away;i<away+w*4;i+=4)if(difference(pixels,i,ref)>=10)sustained++;
      if(sustained>=w*.58)return color[row];
    }
    return null;
  }
  const bands=[];
  const scale=h/length,cross=across*scale;
  const minWidth=Math.max(2,Math.ceil(3*scale),Math.ceil(.0025*Math.min(h,cross)));
  const minSpan=Math.max(6,Math.min(cross*.22,h*.14));
  for(let start=0;start<h;){
    if(!flat[start]){start++;continue;}
    let end=start+1;
    while(end<h&&flat[end]&&difference(pixels,color[start],color[end])<=9)end++;
    const width=end-start,mid=(end+start)/2;
    const ref=color[Math.floor(mid)],reach=Math.max(2,Math.ceil(width*.22));
    if(width>=minWidth&&width<=Math.min(h*.115,cross*.18)&&
        mid>=minSpan&&h-mid>=minSpan){
      const left=edge(ref,start-1,-1,reach),right=edge(ref,end,1,reach);
      if(left!==null&&right!==null){
        const matching=difference(pixels,left,right)<18;
        bands.push({mid,width,score:(matching?1:0)+width/h});
      }
    }
    start=end;
  }
  // Closely repeated thin rules are more likely to be a table than pages.
  const rules=bands.filter(b=>b.width<=Math.min(cross,h)*.012);
  const dense=new Set();
  for(let i=1;i<rules.length-1;i++){
    const prev=rules[i-1],current=rules[i],next=rules[i+1];
    if(next.mid-prev.mid<Math.min(cross,h)*.32){
      dense.add(prev);dense.add(current);dense.add(next);
    }
  }
  // Shadows can create several adjacent runs. Prefer matching page backgrounds,
  // never a pair of near-duplicate lines that would export a sliver.
  const distinct=[];
  for(const band of bands){
    if(dense.has(band))continue;
    const last=distinct.at(-1);
    if(last&&band.mid-last.mid<minSpan*.55){
      if(band.score>last.score)distinct[distinct.length-1]=band;
    }else distinct.push(band);
  }
  return {h,length,across,paper,vertical,distinct};
}

// Without a contrasting gutter, look for repeated full-width whitespace at
// plausible page boundaries. Never split on the largest paragraph gap alone.
function whiteGaps({h,length,across,paper,vertical},otherCount){
  const ratio=length*otherCount/across;
  const minRatio=vertical ? .52 : .86,maxRatio=vertical?1.35:2.05;
  const maxPages=Math.min(100,Math.floor(ratio/minRatio));
  if(maxPages<2)return [];
  const runs=[];
  for(let i=0;i<h;){
    if(!paper[i]){i++;continue;}
    const start=i;
    while(i<h&&paper[i])i++;
    if(start>0&&i<h)runs.push({start,end:i});
  }
  const ink=new Uint32Array(h+1);
  for(let i=0;i<h;i++)ink[i+1]=ink[i]+1-paper[i];
  for(let pages=maxPages;pages>=2;pages--){
    if(ratio/pages>maxRatio||runs.length<pages-1)continue;
    const span=h/pages,positions=[];
    let last=0;
    for(let p=1;p<pages;p++){
      const target=span*p;
      const gap=runs.find(({start,end})=>start<target-span*.018&&end>target+span*.018);
      if(!gap)break;
      const width=gap.end-gap.start,mid=(gap.end+gap.start)/2;
      if(width<span*.078||width>span*.48||Math.abs(mid-target)>span*.055)break;
      const pos=Math.round(Math.abs(mid-target)<=width*.18?mid:target);
      if(ink[pos]-ink[last]<span*.035)break;
      positions.push(pos);last=pos;
    }
    if(positions.length===pages-1&&ink[h]-ink[last]>=span*.035)return positions;
  }
  return [];
}

export function detectPageGaps(image){
  const {naturalWidth:w,naturalHeight:h}=image;
  if(!w||!h||w*h>48000000)throw Error('Unsupported image dimensions');
  if(w<24||h<24)return {x:[],y:[]};
  const horizontal=profile(image,false),vertical=profile(image,true);
  function cuts(axis,other){
    const {distinct,length,h}=axis;
    const centers=distinct.length?distinct.map(b=>b.mid):whiteGaps(axis,other.distinct.length+1);
    return centers.map(center=>Math.round(center*length/h));
  }
  return {x:cuts(vertical,horizontal),y:cuts(horizontal,vertical)};
}
