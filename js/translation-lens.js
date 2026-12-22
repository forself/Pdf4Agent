import {mountComponent,t} from './bricks-ui.js';

const modes=['lensTranslation','lensOriginal','lensOcr','lensCompare'];
const w=key=>t('trans.'+key);
const raw=b=>b.ocrText??b.text??b.originalText??b.source;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function lensMarkup(btn){
  return `<div id="mtLensTools" hidden>
    <strong id="mtLensTitle" data-i18n="trans.lensName"></strong>
    <div role="group" aria-labelledby="mtLensTitle">${modes.map(btn).join('')}</div>
  </div>`;
}

// All layers stay outside #mtPageImage, which always represents the PDF download.
export function previewLens(s,{canvas,zones,command,select}){
  const dialog=canvas.closest('dialog');
  const tools=dialog.querySelector('#mtLensTools'),hint=dialog.querySelector('#mtCanvasHint');
  const view=canvas.parentNode;
  const add=(host,tag,id)=>{
    const el=document.createElement(tag);
    el.id='mtLens'+id;host.append(el);return el;
  };
  const original=add(canvas,'img','Original'),ocr=add(canvas,'div','Ocr');
  const handle=add(canvas,'div','Handle'),peek=add(canvas,'aside','Peek');
  const crop=add(peek,'canvas','Crop');
  const sourceLabel=add(peek,'strong','SourceLabel'),source=add(peek,'div','PeekSource');
  const targetLabel=add(peek,'strong','TargetLabel'),target=add(peek,'div','PeekText');
  original.draggable=false;original.alt=w('lensOriginal');
  original.hidden=ocr.hidden=peek.hidden=handle.hidden=true;
  sourceLabel.textContent=w('lensSource');targetLabel.textContent=w('lensTranslation');
  for(const node of [ocr,source,target]){
    node.setAttribute('translate','no');node.dataset.userContent='';
  }
  peek.setAttribute('role','tooltip');
  const slider=mountComponent('Slider',handle,{min:0,max:100,value:50,controlOnly:true,onInput:split});
  const divider=slider.input;
  divider.id='mtLensDivider';divider.setAttribute('aria-label',w('lensDivider'));
  let mode=modes[0],page=null,geometry=null,cache=null,painted=null;
  let locked=true,drag=null,press=null,over=null,timer=0,suppress=0;
  const active=()=>canvas.isConnected&&!s.controller&&s.pdf&&s.preserve&&geometry&&!locked;
  const isSplit=()=>mode===modes[3];
  function split(v){
    const ratio=clamp(Math.round(v),0,100);
    slider.setValue(ratio);
    divider.setAttribute('aria-valuenow',String(ratio));
    handle.style.left=ratio+'%';
    original.style.clipPath=isSplit()?'inset(0 '+(100-ratio)+'% 0 0)':'none';
  }
  function move(e){
    if(!drag||drag.id!==e.pointerId)return;
    const b=canvas.getBoundingClientRect();
    split((e.clientX-b.left)/b.width*100);
  }
  handle.addEventListener('pointerdown',e=>{
    if(!active()||!isSplit()||!e.isPrimary||e.button!==0)return;
    e.stopPropagation();e.preventDefault();hidePeek();
    divider.focus({preventScroll:true});
    drag={id:e.pointerId};
    handle.setPointerCapture(e.pointerId);move(e);
  });
  handle.addEventListener('pointermove',move);
  handle.addEventListener('pointerup',e=>{move(e);drag=null;});
  handle.addEventListener('lostpointercapture',()=>{drag=null;});
  divider.addEventListener('keydown',e=>{
    const offset={ArrowLeft:-5,ArrowRight:5,ArrowUp:5,ArrowDown:-5}[e.key];
    if(offset){e.preventDefault();split(slider.getValue()+offset);}
  });

  function clearPage(){
    hidePeek();cache=painted=null;
    original.removeAttribute('src');ocr.replaceChildren();
    original.hidden=ocr.hidden=handle.hidden=true;
  }

  // Cache one original thumbnail per page. A late result cannot paint into a
  // different page, a new preview, or a closed dialog.
  function load(){
    if(cache)return cache;
    const task=PDFTools.thumbnail(s.original,s.pdf.index,1.25).then(async({url})=>{
      if(cache!==task||!canvas.isConnected)return false;
      original.src=url;
      await original.decode();
      return cache===task&&canvas.isConnected;
    }).catch(()=>{
      if(cache===task)cache=null;
      return false;
    });
    cache=task;
    return task;
  }

  function recognized(){
    if(painted===page)return;
    const frag=document.createDocumentFragment();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font='100px sans-serif';
    for(const [i,b] of page.blocks.entries()){
      const cell=document.createElement('span'),r=geometry.toView(b);
      const text=raw(b);
      cell.dataset.recognized=String(i);
      cell.textContent=text;
      const lines=text.split(/\r?\n/);
      const widest=lines.reduce((n,l)=>Math.max(n,ctx.measureText(l).width),1);
      // Container units scale with the zoomed PDF, including on rotated pages.
      const font=Math.min(100*r.height*geometry.height/(1.12*lines.length*geometry.width),10000*r.width/widest);
      Object.assign(cell.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.width*100+'%',height:r.height*100+'%',fontSize:font+'cqw'});
      frag.append(cell);
    }
    ocr.lang=s.from;ocr.replaceChildren(frag);painted=page;
  }

  function paint(){
    for(const key of modes)command(key).setAttribute('aria-pressed',String(key===mode));
    original.hidden=ocr.hidden=handle.hidden=true;
    zones.style.visibility='';
    if(!active())return;
    if(mode===modes[0]){hint.textContent=w('lensHint');return;}
    hint.textContent=w('lensLoading');
    const current=page,key=mode;
    load().then(ok=>{
      if(!active()||current!==page||key!==mode)return;
      if(!ok){
        mode=modes[0];paint();hint.textContent=w('lensError');return;
      }
      const text=mode===modes[2];
      if(text)recognized();
      original.hidden=false;ocr.hidden=!text;handle.hidden=!isSplit();
      // In original coordinates the visual target can differ from the edited
      // glyphs. Hit test those positions directly, without moving the editor.
      zones.style.visibility=isSplit()?'':'hidden';
      split(slider.getValue());
      hint.textContent=w(text&&!page.blocks.length?'lensEmpty':mode+'Hint');
    });
  }


  function hit(e){
    if(!active()||drag)return;
    const zone=e.target.closest('[data-zone]');
    if(zone)return Number(zone.dataset.zone);
    const cell=e.target.closest('[data-recognized]');
    if(cell)return Number(cell.dataset.recognized);
    if(e.target!==original&&e.target!==ocr)return;
    const rect=canvas.getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
    const i=page.blocks.findIndex(b=>{
      const r=geometry.toView(b);
      return x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height;
    });
    if(i!==-1)return i;
  }

  function hidePeek(){
    clearTimeout(timer);press=over=null;
    if(!peek.hidden){
      peek.hidden=true;
      crop.width=crop.height=1;source.textContent=target.textContent='';
    }
  }
  function place(r){
    const a=canvas.getBoundingClientRect(),b=view.getBoundingClientRect();
    const left=Math.max(a.left,b.left),right=Math.min(a.right,b.right);
    const top=Math.max(a.top,b.top,dialog.querySelector('header').getBoundingClientRect().bottom);
    const bottom=Math.min(a.bottom,b.bottom,dialog.querySelector('footer').getBoundingClientRect().top);
    const x=a.left+a.width*(r.x+r.width/2),y=a.top+a.height*r.y;
    const after=y+a.height*r.height;
    peek.style.width=Math.min(340,Math.max(0,right-left-20))+'px';
    peek.style.maxHeight=Math.min(250,Math.max(0,bottom-top-16))+'px';
    const width=peek.offsetWidth,height=peek.offsetHeight;
    const preferred=after+height+14<=bottom||bottom-after>y-top?after+10:y-height-10;
    peek.style.left=(clamp(x-width/2,left+8,right-width-8)-a.left)+'px';
    peek.style.top=(clamp(preferred,top+6,bottom-height-6)-a.top)+'px';
  }
  function showPeek(index,atSource){
    if(!active()||over!==index)return;
    const block=page.blocks[index];
    const r=geometry.toView(block);
    const box=atSource?r:geometry.toView(s.pdf.file.report.pages[s.pdf.index].boxes[index]);
    source.lang=s.from;source.textContent=raw(block);
    target.lang=s.to;target.textContent=block.translation||'';
    targetLabel.hidden=target.hidden=!block.translation||!!block.keep;
    crop.hidden=true;peek.hidden=false;place(box);
    const current=page;
    load().then(ok=>{
      if(!ok||!active()||current!==page||over!==index||peek.hidden)return;
      const w=original.naturalWidth,h=original.naturalHeight;
      const width=r.width*w,height=r.height*h;
      const scale=Math.min(2,900/width,200/height);
      crop.width=Math.max(1,Math.round(width*scale));
      crop.height=Math.max(1,Math.round(height*scale));
      crop.getContext('2d').drawImage(original,r.x*w,r.y*h,width,height,0,0,crop.width,crop.height);
      crop.hidden=false;place(box);
    });
  }
  function schedule(e,delay){
    const index=hit(e);
    if(index===over)return;
    hidePeek();
    if(index===undefined)return;
    const atSource=!e.target.closest('[data-zone]');
    over=index;
    timer=setTimeout(()=>showPeek(index,atSource),delay);
  }
  canvas.addEventListener('pointerover',e=>{
    if(e.pointerType==='mouse'&&!e.buttons)schedule(e,170);
  });
  canvas.addEventListener('pointermove',e=>{
    if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)hidePeek();
    else if(!e.buttons&&e.pointerType==='mouse'&&e.target===original)schedule(e,170);
  });
  canvas.addEventListener('pointerleave',hidePeek);
  canvas.addEventListener('pointercancel',hidePeek);
  zones.addEventListener('focusin',e=>{
    if(e.target.matches(':focus-visible'))schedule(e,0);
  });
  zones.addEventListener('focusout',hidePeek);
  canvas.addEventListener('pointerdown',e=>{
    suppress=0;
    if(!e.isPrimary||e.pointerType==='mouse'||hit(e)===undefined)return;
    hidePeek();schedule(e,460);
    press={id:e.pointerId,x:e.clientX,y:e.clientY};
  });
  canvas.addEventListener('pointerup',e=>{
    if(!press||press.id!==e.pointerId)return;
    if(!peek.hidden)suppress=performance.now()+750;
    hidePeek();
  });
  canvas.addEventListener('contextmenu',e=>{if(press)e.preventDefault();});
  canvas.addEventListener('click',e=>{
    if(suppress>performance.now()&&e.detail){
      e.preventDefault();e.stopImmediatePropagation();suppress=0;return;
    }
    if(e.target.closest('[data-zone]'))return;
    const index=hit(e);
    if(index!==undefined){hidePeek();select(index);}
  },true);
  view.addEventListener('scroll',hidePeek,{passive:true});
  dialog.addEventListener('scroll',hidePeek,{passive:true});
  dialog.addEventListener('close',()=>dialog.removeEventListener('scroll',hidePeek),{once:true});

  function refresh(busy,layout){
    locked=busy;
    geometry=layout;
    const next=s.pages[s.pdf.index];
    if(next!==page){clearPage();page=next;}
    tools.hidden=locked||!geometry;
    if(locked||s.controller){hidePeek();drag=null;}
    if(locked)mode=modes[0];
    paint();
  }
  function reset(){
    locked=true;drag=null;
    page=geometry=null;clearPage();
    mode=modes[0];split(50);
    zones.style.visibility='';
    tools.hidden=true;
  }
  function action(key){
    if(!modes.includes(key))return false;
    if(active()){
      hidePeek();drag=null;mode=key;paint();
    }
    return true;
  }
  function escape(){
    if(!peek.hidden){hidePeek();return true;}
    if(active()&&mode!==modes[0])return action(modes[0]);
    return false;
  }
  return {refresh,action,reset,escape};
}
