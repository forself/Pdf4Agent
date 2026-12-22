// Relate PDF.js's decoded glyphs to the existing page content operators. The
// written document keeps the original graphics, resources and page geometry.
// This is an editing operation, not a way to redact confidential information.
const maxBytes=8*1024*1024;
const stale=new WeakMap();
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
const requireSafe=value=>{if(!value)throw Error('unsupported content');};
const space=c=>c===0||c===9||c===10||c===12||c===13||c===32;
const delimiter=c=>space(c)||c===40||c===41||c===60||c===62||c===91||c===93||c===47||c===37;

// Restrict decoding to ordinary page content. Read compressed data in bounded
// chunks rather than expanding an entire stream before applying the limit.
async function contents(page,signal){
  const {PDFName,PDFArray,PDFRawStream,decodePDFRawStream}=globalThis.PDFLib;
  const original=page.node.get(PDFName.of('Contents'));
  const list=page.node.context.lookup(original);
  const sources=list instanceof PDFArray?list.asArray():[original];
  requireSafe(sources.length>0 && sources.length<=2048);
  const chunks=[];
  let size=0;
  function add(bytes){
    size+=bytes.length;
    requireSafe(size<=maxBytes);
    if(bytes.length)chunks.push(bytes);
  }
  for(const source of sources){
    signal?.throwIfAborted();
    const stream=page.node.context.lookup(source);
    requireSafe(stream instanceof PDFRawStream && stream.getContentsSize()<=maxBytes);
    const filter=stream.dict.lookup(PDFName.of('Filter'));
    const names=filter instanceof PDFArray?filter.asArray().map(x=>String(stream.dict.context.lookup(x))):filter?[String(filter)]:[];
    const flate=names.at(-1)==='/FlateDecode';
    if(flate)names.pop();
    requireSafe(!stream.dict.has(PDFName.of('F')) && !stream.dict.lookup(PDFName.of('DecodeParms')));
    let data=stream.getContents();
    if(names.length){
      requireSafe(names.length===1 && ['/ASCII85Decode','/ASCIIHexDecode'].includes(names[0]));
      const wrapped=stream.dict.context.stream(data,{Filter:PDFName.of(names[0].slice(1))});
      data=decodePDFRawStream(wrapped).decode();
    }
    if(flate){
      const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
      try{
        for(;;){
          signal?.throwIfAborted();
          const {value,done}=await reader.read();
          if(done)break;
          add(value);
        }
      }finally{await reader.cancel().catch(()=>{});}
    }else add(data);
    add(Uint8Array.of(10));
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return {bytes,sources,original};
}

// Byte positions must survive literal strings with escapes and nested
// parentheses, hex strings, kerning arrays, comments and marked content.
function showOperands(bytes,draws){
  let i=0,run=0,inText=false;
  const shows=[],marks=[];
  let actualText;
  function skip(){
    while(i<bytes.length){
      if(space(bytes[i]))i++;
      else if(bytes[i]===37)while(i<bytes.length && bytes[i]!==10 && bytes[i]!==13)i++;
      else return;
    }
  }
  function token(depth){
    requireSafe(depth<32);
    const start=i,c=bytes[i++];
    if(c===40){
      let nested=1;
      while(nested && i<bytes.length){
        const b=bytes[i++];
        if(b===92)i++;
        else if(b===40)nested++;
        else if(b===41)nested--;
      }
      requireSafe(!nested);
      return 'string';
    }
    if(c===60 && bytes[i]!==60){
      i=bytes.indexOf(62,i)+1;
      requireSafe(i>0);
      return 'string';
    }
    if(c===91 || c===60){
      const array=c===91;
      if(!array)i++;
      for(;;){
        skip();
        requireSafe(i<bytes.length);
        if(array && bytes[i]===93){i++;return 'array';}
        if(!array && bytes[i]===62 && bytes[i+1]===62){i+=2;return 'dict';}
        token(depth+1);
      }
    }
    requireSafe(c===47||!delimiter(c));
    while(i<bytes.length && !delimiter(bytes[i]))i++;
    if(c===47){
      // ActualText can override the removed operator's logical text.
      if(i-start<=64){
        const name=String.fromCharCode(...bytes.subarray(start,i)).replace(/#([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)));
        if(name==='/ActualText'){
          // Chrome sometimes wraps a single ideograph in a UTF-16BE
          // ActualText span. Require one matching show before clearing both.
          requireSafe(depth===1 && !actualText);
          skip();
          const at=i;
          requireSafe(token(depth+1)==='string');
          actualText={blocked:true};
          if(bytes[at]===60 && i-at<8192){
            const hex=String.fromCharCode(...bytes.subarray(at+1,i-1)).replace(/\s/g,'');
            if(/^feff(?:[\da-f]{4})+$/i.test(hex)){
              const value=String.fromCharCode(...hex.slice(4).match(/.{4}/g).map(h=>parseInt(h,16)));
              actualText={range:[at,i],text:canonical(value)};
            }
          }
        }
      }
      return 'name';
    }
    if(depth || i-start>12)return 'operand';
    return String.fromCharCode(...bytes.subarray(start,i));
  }
  let last;
  while(i<bytes.length){
    skip();
    if(i===bytes.length)break;
    actualText=null;
    const start=i,key=token(0);
    if(key==='BDC'||key==='BMC'){
      requireSafe(marks.length<32);
      marks.push(key==='BDC'?(last?.actualText||(last?.key==='name'?{blocked:true}:null)):null);
    }else if(key==='EMC')requireSafe(marks.pop()!==undefined);
    else if(key==='Do'){
      for(const mark of marks)if(mark)mark.blocked=true;
      if(draws){
        requireSafe(!inText&&last?.key==='name'&&last.end-last.start<=512&&draws.length<4096);
        const name=String.fromCharCode(...bytes.subarray(last.start+1,last.end));
        draws.push({name,start:last.start,end:i,tagged:marks.some(Boolean)});
      }
    }
    // Do not attempt to tokenize a binary inline image by scanning for EI.
    requireSafe(key!=='BI' && key!=='ID' && key!=='EI');
    if(key==='BT'){requireSafe(!inText);inText=true;run++;}
    if(key==='ET'){requireSafe(inText);inText=false;}
    if(inText && (key==='q'||key==='Q'))throw Error('nested graphics state');
    if(key==='Tm'||key==='Td'||key==='TD'||key==='T*'||key==="'"||key==='"')run++;
    if(key==='Tj'||key==='TJ'||key==="'"||key==='"'){
      requireSafe(inText && last?.key===(key==='TJ'?'array':'string') && shows.length<100000);
      const tagged=marks.filter(Boolean);
      for(const mark of tagged){
        if(mark.active||tagged.length>1)mark.blocked=true;
        mark.active=true;
      }
      shows.push({run,start:last.start,end:last.end,actual:tagged[0]});
    }
    last={key,start,end:i,actualText};
  }
  requireSafe(!inText && !marks.length);
  return shows;
}

// PDF.js resolves encodings, ToUnicode maps, font subsets and TJ kerning.
// Group operators whose text positions depend on earlier glyph advances.
// Keep nested form content in the alignment, but never edit shared XObjects.
const canonical=s=>s.normalize('NFKD').replace(/\s/gu,'');
function decodeRuns(ops,shows,OPS){
  const runs=[],stack=[];
  let cursor=0,depth=0,state={fill:'#000000',mode:0,opaque:true};
  for(let j=0;j<ops.fnArray.length;j++){
    const fn=ops.fnArray[j],args=ops.argsArray[j];
    if(fn===OPS.paintFormXObjectBegin){depth++;continue;}
    if(fn===OPS.paintFormXObjectEnd){requireSafe(--depth>=0);continue;}
    if(fn===OPS.showText){
      const raw=depth?null:shows[cursor++];
      requireSafe(depth||raw);
      const glyphs=args[0];
      let value='';
      for(const g of glyphs){
        if(typeof g==='number')continue;
        requireSafe(typeof g?.unicode==='string');
        value+=g.unicode;
      }
      const visible=raw && state.mode===0 && state.opaque && /^#[\da-f]{6}$/i.test(state.fill);
      const color=visible?state.fill:null;
      let run=runs.at(-1);
      if(!raw || !run || run.id!==raw.run){
        run={id:raw?.run,color,text:'',ranges:[]};
        runs.push(run);
      }
      if(color!==run.color || /[\u0000\ufffd]/.test(value))run.color=null;
      const text=canonical(value);
      if(raw?.actual){
        if(raw.actual.blocked||raw.actual.text!==text)run.color=null;
        else run.ranges.push(raw.actual.range);
      }
      run.text+=text;
      if(raw)run.ranges.push([raw.start,raw.end]);
      continue;
    }
    if(depth)continue;
    switch(fn){
      case OPS.save: stack.push({...state});break;
      case OPS.restore: state=stack.pop();requireSafe(state);break;
      case OPS.setTextRenderingMode: state.mode=args[0];break;
      case OPS.setFillRGBColor: state.fill=args[0];break;
      case OPS.setFillColorN: case OPS.setFillTransparent: state.fill=null;break;
      case OPS.setGState:
        for(const [key,v] of args[0]){
          if((key==='ca'&&v!==1)||(key==='BM'&&v!=='source-over')||(key==='SMask'&&v))state.opaque=false;
        }
        break;
      case OPS.showSpacedText: case OPS.nextLineShowText: case OPS.nextLineSetSpacingShowText:
        throw Error('unexpected show operator');
    }
  }
  requireSafe(!depth && !stack.length && cursor===shows.length);
  return runs.filter(r=>r.text);
}

// PDF.js can emit many text items from one TJ or combine separately drawn
// fragments. A boundary is editable only if both views agree on its position.
function align(runs,items){
  const parts=[];
  for(const [index,item] of items.entries()){
    const text=canonical(item.str||'');
    if(text)parts.push({index,text});
  }
  const groups=[];
  let a=0,b=0;
  while(a<runs.length && b<parts.length){
    const indices=[],ranges=[],left=[],right=[];
    let lenA=0,lenB=0;
    const color=runs[a].color;
    let valid=!!color;
    do{
      if(lenA<=lenB){
        const run=runs[a++];
        requireSafe(run);
        left.push(run.text);lenA+=run.text.length;
        valid=valid && color===run.color;
        for(const interval of run.ranges)ranges.push(interval);
      }else{
        const item=parts[b++];
        requireSafe(item);
        right.push(item.text);lenB+=item.text.length;
        indices.push(item.index);
      }
    }while(lenA!==lenB);
    requireSafe(left.join('')===right.join(''));
    if(valid)groups.push({indices,ranges,color:[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255)});
  }
  requireSafe(a===runs.length && b===parts.length);
  return groups;
}

// Image paints use a unit square in the current transformation matrix.
// Track saved graphics states and nested forms without decoding any pixels.
function imageBounds(ops,O,trace) {
  const boxes=[],stack=[];
  let matrix=[1,0,0,1,0,0],depth=0;
  function concat([a,b,c,d,e,f],[u,v,w,x,y,z]){
    return [a*u+c*v,b*u+d*v,a*w+c*x,b*w+d*x,a*y+c*z+e,b*y+d*z+f];
  }
  function paint([a,b,c,d,e,f],external=false){
    const x=e+Math.min(0,a)+Math.min(0,c),y=f+Math.min(0,b)+Math.min(0,d);
    const width=Math.abs(a)+Math.abs(c),height=Math.abs(b)+Math.abs(d);
    const visible=Number.isFinite(x+y+width+height)&&width>1&&height>1&&boxes.length<4096;
    if(trace&&external&&!depth)trace.push({index:visible?boxes.length:null,matrix:[a,b,c,d,e,f]});
    if(visible)boxes.push({x,y,width,height});
  }
  for(let i=0;i<ops.fnArray.length&&boxes.length<4096;i++){
    const args=ops.argsArray[i];
    switch(ops.fnArray[i]){
      case O.save: stack.push(matrix);break;
      case O.paintFormXObjectEnd:depth--;matrix=stack.pop()||matrix;break;
      case O.restore:matrix=stack.pop()||matrix;break;
      case O.transform:matrix=concat(matrix,args);break;
      case O.paintFormXObjectBegin:
        depth++;
        stack.push(matrix);
        if(args[0])matrix=concat(matrix,args[0]);
        break;
      case O.paintImageXObject:paint(matrix,true);break;
      case O.paintInlineImageXObject:case O.paintImageMaskXObject:
        paint(matrix);break;
      case O.paintImageXObjectRepeat:{
        const [,sx,sy,positions]=args;
        for(let j=0;j<positions.length&&boxes.length<4096;j+=2)
          paint(concat(matrix,[sx,0,0,sy,positions[j],positions[j+1]]),true);
        break;
      }
      case O.paintInlineImageXObjectGroup:
        for(const item of args[1])paint(concat(matrix,item.transform));
        break;
    }
  }
  return boxes;
}

export async function planNative(pdfLibPage,pdfJsPage,items,signal){
  try{
    signal?.throwIfAborted();
    if(!items?.length)return {groups:[]};
    const {bytes}=await contents(pdfLibPage,signal);
    const shows=showOperands(bytes);
    if(!shows.length)return {groups:[]};
    const ops=await pdfJsPage.getOperatorList({annotationMode:0});
    const {OPS}=await globalThis.PDFTools.pdfjs();
    signal?.throwIfAborted();
    const groups=align(decodeRuns(ops,shows,OPS),items);
    const digest=await sha(bytes);
    signal?.throwIfAborted();
    let images=[];
    try{images=imageBounds(ops,OPS);}catch{ /* A missing image hint must never discard a valid text plan. */ }
    return {groups,digest,images};
  }catch(error){
    signal?.throwIfAborted();
    return {groups:[]};
  }
}

// The block editor needs the same byte tokenizer and graphics-state walk on
// image-only pages, even when the text on a page cannot be aligned.
export {contents,sha as contentDigest,showOperands,decodeRuns,align,imageBounds};

export async function applyNative(page,plan,chosen,signal,draws=[]){
  if(!chosen.size&&!draws.length)return true;
  try{
    const {PDFName,PDFRef}=globalThis.PDFLib;
    const {bytes,sources,original}=await contents(page,signal);
    requireSafe(plan.digest===await sha(bytes));
    for(const {start,end} of draws){
      requireSafe(start>=0&&end<=bytes.length&&bytes[start]===47&&bytes[end-2]===68&&bytes[end-1]===111);
      bytes.fill(32,start,end);
    }
    for(const index of chosen){
      const group=plan.groups[index];
      requireSafe(group?.ranges.length);
      for(const [start,end] of group.ranges){
        requireSafe(start>=0 && end<=bytes.length && end-start>=2 && [40,60,91].includes(bytes[start]));
        // Retain the original show operator, including quote operators' line
        // movement and spacing side effects, with an empty string/array.
        const array=bytes[start]===91;
        bytes.fill(32,start,end);
        bytes[start]=array?91:40;
        bytes[start+1]=array?93:41;
      }
    }
    signal?.throwIfAborted();
    const context=page.node.context;
    const ref=context.register(context.flateStream(bytes));
    const previous=stale.get(context)||new Set();
    for(const key of [original,...sources])if(key instanceof PDFRef)previous.add(key);
    stale.set(context,previous);
    page.node.set(PDFName.of('Contents'),context.obj([ref]));
    return true;
  }catch(error){
    signal?.throwIfAborted();
    return false;
  }
}

// Replaced /Contents may be shared by multiple pages. Delete only objects
// exclusively referenced by obsolete /Contents arrays, never shared objects.
export function pruneNative(doc){
  const {PDFArray,PDFDict,PDFRef,PDFStream}=globalThis.PDFLib;
  const context=doc.context,previous=stale.get(context);
  if(!previous?.size)return;
  const seen=new Set(),pending=Object.values(context.trailerInfo);
  for(const [ref,obj] of context.enumerateIndirectObjects())if(!previous.has(ref))pending.push(obj);
  while(pending.length){
    const obj=pending.pop();
    if(!obj || seen.has(obj))continue;
    seen.add(obj);
    if(obj instanceof PDFRef){
      if(previous.delete(obj))pending.push(context.lookup(obj));
    }else if(obj instanceof PDFDict){
      for(const value of obj.values())pending.push(value);
    }else if(obj instanceof PDFArray){
      for(const value of obj.asArray())pending.push(value);
    }else if(obj instanceof PDFStream)pending.push(obj.dict);
  }
  for(const ref of previous)context.delete(ref);
  stale.delete(context);
}
