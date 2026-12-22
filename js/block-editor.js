import {mountComponent,destroyWithin,notify,setDisabled} from './bricks-ui.js';
import {tr} from './block-copy.js';
import {openBlockSource,writeBlocks} from './block-writer.js';

const el=id=>document.getElementById('block'+id);
const host=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rounded=n=>Math.round(n*100)/100;
const keys=['x','y','width','height'];
const rect=block=>Object.fromEntries(keys.map(k=>[k,block[k]]));
const match=(a,b)=>a.page===b.page&&a.id===b.id;
function clear(root){destroyWithin(root);root.replaceChildren();}
function node(root,tag,cls,text){
  const item=document.createElement(tag);
  if(cls)item.className=cls;
  if(text!=null)item.textContent=text;
  root.append(item);
  return item;
}
function button(root,id,key,fn,symbol){
  const control=mountComponent('BasicButton',root,{type:'custom',variant:'plain',showIcon:false,
    customLabel:symbol||tr(key),onClick:fn});
  const b=control.element;
  b.type='button';
  if(id)b.id='block'+id;
  if(symbol){b.setAttribute('aria-label',tr(key));b.title=tr(key);}
  return b;
}
function label(root,id,key){
  const l=node(root,'label','block-label',tr(key));
  l.htmlFor='block'+id;
}
function asNumber(root,id,key,value,minimum,maximum,update){
  const group=node(root,'div','block-field');
  label(group,id,key);
  const control=mountComponent('TextInput',group,{type:'number',value:String(rounded(value)),width:'100%',autocomplete:'off'});
  const input=control.input;
  input.id='block'+id;input.step='any';input.min=minimum;input.max=maximum;input.inputMode='decimal';
  input.addEventListener('input',()=>update(input.valueAsNumber));
  return control;
}
function asColor(root,id,key,value,update){
  const group=node(root,'div','block-field');
  label(group,id,key);
  const input=mountComponent('ColorPicker',group,{controlOnly:true,value}).element;
  input.id='block'+id;
  input.oninput=()=>update(input.value);
}
function pin(item,box,page){
  const {x,y,width,height}=box;
  item.style.left=(100*x/page.width)+'%';item.style.top=(100*y/page.height)+'%';
  item.style.width=(100*width/page.width)+'%';item.style.height=(100*height/page.height)+'%';
}

export function initBlockEditor({state,changed,refresh,clearResults}){
  const active=()=>state.tool==='edit'&&enabled;
  let enabled=false,file,reader,controller,revision=0,index=0,page,focus,drag,picking=false,hidden=false,zoom=1;
  let edits=[],history=[],future=[],dirty=false,pending=false,serial=0,fields={},selected,flat=[];
  const narrow=()=>matchMedia('(max-width:960px)').matches;
  const blocked=()=>state.busy||state.loading||pending;
  const closeReader=()=>{
    controller?.abort();controller=null;
    if(reader)reader.then(r=>r.close()).catch(()=>{});
    reader=null;
  };
  function reset(){
    closeReader();
    revision++;serial=0;index=0;zoom=1;page=file=focus=drag=selected=null;
    edits=[];history=[];future=[];flat=[];fields={};picking=hidden=pending=dirty=false;
    for(const id of ['Layer','Inspector','Toolbar'])clear(el(id));
    el('Stage').hidden=true;
    if(active())mount();
  }
  function open(){
    enabled=false;
    mount();
  }
  function toggle(value){
    if(value===enabled||blocked())return;
    if(dirty){notify(tr('discard'));return;}
    enabled=value;focus=null;page=null;selected=null;
    revision++;picking=false;hidden=false;
    if(!enabled)closeReader();
    mount();changed();
  }
  function mount(){
    const modes=el('Modes');
    clear(modes);
    modes.hidden=state.tool!=='edit';
    const on=active();
    host('workspace').toggleAttribute('data-block-edit',on);
    for(const id of ['Toolbar','Inspector'])el(id).hidden=!on;
    el('Stage').hidden=true;
    const img=host('resultPreviewImg');
    if(on)el('Stage').prepend(img);
    else if(img.parentElement===el('Stage'))el('Stage').before(img);
    if(modes.hidden)return;
    button(modes,'Overlay','add',()=>toggle(false)).setAttribute('aria-pressed',String(!on));
    button(modes,'Mode','mode',()=>toggle(true)).setAttribute('aria-pressed',String(on));
    if(!on){clear(el('Layer'));clear(el('Inspector'));clear(el('Toolbar'));return;}
    toolbar();inspector();refreshButtons();
  }
  function toolbar(){
    const bar=el('Toolbar');
    clear(bar);
    const row=node(bar,'div','block-row'),tools=node(row,'div','block-buttons');
    button(tools,'Area','area',()=>{
      if(dirty){notify(tr('discard'));return;}
      picking=!picking;hidden=false;focus=null;drag=null;toolbar();draw();inspector();refreshButtons();
    }).setAttribute('aria-pressed',String(picking));
    button(tools,'Outlines',hidden?'show':'hide',()=>{
      hidden=!hidden;picking=false;toolbar();draw();refreshButtons();
    });
    const zooms=node(row,'div','block-buttons');
    for(const [n,name,key,sign] of [[.5,'Minus','zoomOut','−'],[2,'Plus','zoomIn','+']]){
      if(n===2)node(zooms,'span','block-scale',zoom+'×');
      button(zooms,name,key,()=>{
        const root=host('resultPreview');
        const ratios=['Width','Height'].map((s,i)=>(root[i?'scrollTop':'scrollLeft']+root['client'+s]/2)/root['scroll'+s]);
        zoom=clamp(zoom*n,1,4);
        el('Stage').style.width=zoom*100+'%';toolbar();refreshButtons();
        root.scrollLeft=ratios[0]*root.scrollWidth-root.clientWidth/2;
        root.scrollTop=ratios[1]*root.scrollHeight-root.clientHeight/2;
      },sign);
    }
    const sub=node(bar,'div','block-row');
    const status=node(sub,'p','help');status.id='blockStatus';status.setAttribute('role','status');
    const undo=node(sub,'div','block-buttons');
    button(undo,'Undo','undo',()=>revert(history,future));
    button(undo,'Redo','redo',()=>revert(future,history));
    hint();
  }
  function hint(){
    const status=el('Status');
    if(!status)return;
    const blocks=page?.blocks||[];
    const texts=blocks.filter(b=>b.kind==='text').length;
    status.textContent=picking?tr('grab'):!page?tr('progress'):!blocks.length?tr('none'):
      blocks.length>350?tr('more'):tr('count',{texts,images:blocks.length-texts});
  }
  function refreshButtons(){
    if(state.tool!=='edit'||!el('Mode'))return;
    for(const k of ['Overlay','Mode'])setDisabled(el(k),blocked());
    if(!active()||!el('Undo'))return;
    const lock=blocked()||dirty;
    setDisabled(el('Undo'),lock||!history.length);
    setDisabled(el('Redo'),lock||!future.length);
    setDisabled(el('Area'),!page||lock);
    setDisabled(el('Plus'),zoom===4||!page);setDisabled(el('Minus'),zoom===1||!page);
    if(el('Apply'))setDisabled(el('Apply'),blocked());
    if(lock||!file||!edits.length||!state.rendered)setDisabled(host('runBtn'),true);
    if(lock||!file||!state.rendered){
      setDisabled(host('previewPrevBtn'),true);setDisabled(host('previewNextBtn'),true);
    }else{
      setDisabled(host('previewPrevBtn'),index===0);
      setDisabled(host('previewNextBtn'),index>=file.pageCount-1);
    }
  }
  function invalidate(){
    revision++;drag=null;
    el('Stage').hidden=true;
    clear(el('Layer'));
  }
  async function preview(pageIndex){
    if(!active())return;
    const token=++revision;
    if(index!==pageIndex){focus=null;dirty=false;index=pageIndex;zoom=1;page=null;}
    file=state.files[0];
    el('Stage').hidden=false;el('Stage').style.width=zoom*100+'%';
    clear(el('Layer'));hint();
    try{
      if(!reader){
        controller=new AbortController();
        reader=openBlockSource(file,controller.signal);
      }
      const source=await reader;
      if(token!==revision)return;
      const next=await source.read(index+1);
      if(token!==revision)return;
      page=next;
      draw();hint();inspector();refresh();
    }catch(error){
      if(token!==revision)return;
      closeReader();page=null;el('Status').textContent=tr('error');refreshButtons();
    }
  }
  // Work from the original on every revision. The real output bytes feed the
  // existing result preview and are reused for the download.
  async function process({files,options,signal,onProgress}){
    const input=files[0];
    const {bytes,flattened}=edits.length?await writeBlocks({file:input,edits,signal,onProgress}):
      {bytes:input.bytes,flattened:[]};
    signal.throwIfAborted();flat=flattened;
    return [{name:(options.outputName||'edited').replace(/\.pdf$/i,'')+'.pdf',mime:'application/pdf',bytes}];
  }
  function mark(){
    if(!dirty){dirty=true;clearResults();refresh();}
  }
  function inspect(block){
    if(blocked()||!page)return;
    if(dirty){notify(tr('discard'));return;}
    const previous=edits.find(e=>e.page===index+1&&e.id===block.id);
    const source=previous?.source||rect(block);
    focus={page:index+1,id:block.id,source,manual:!!block.manual,
      kind:block.kind,text:block.text||'',fontSize:Math.max(2,Math.min(500,block.fontSize||16)),
      color:block.color||'#182c32',background:'#ffffff',fit:'contain',...previous,
      box:{...previous?.box||source}};
    selected=block;hidden=false;picking=false;
    if(focus.manual&&!previous)mark();
    draw();inspector();refreshButtons();
    if(narrow())el('Inspector').scrollIntoView({block:'start',behavior:'instant'});
  }
  function draw(){
    const layer=el('Layer');clear(layer);layer.hidden=hidden;
    el('Stage').classList.toggle('drawing',picking);
    if(!page||hidden)return;
    const list=[...page.blocks,...edits.filter(e=>e.page===index+1&&e.manual)];
    const current=edits.filter(e=>e.page===index+1);
    const byId=new Map(current.map(item=>[item.id,item]));
    let order=0;
    for(const item of list){
      const edit=byId.get(item.id);
      if(edit?.kind==='delete'||(order>=350&&!edit))continue;
      const kind=edit?.kind||item.kind;
      const box=edit?.box||item;
      const b=button(layer,null,kind,()=>inspect(item));
      b.dataset.blockKind=kind;
      b.dataset.blockEdited=String(!!edit);
      b.dataset.blockId=item.id;
      const name=tr(kind)+' '+(++order);
      b.setAttribute('aria-label',name);b.title=name;
      b.classList.add('block-hit');
      if(focus?.id===item.id)b.setAttribute('aria-pressed','true');
      pin(b,box,page);
    }
    if(focus){
      const marker=node(layer,'div','block-rect');marker.id='blockFocus';
      pin(marker,focus.box,page);
      for(const [role,symbol] of [['move','✥'],['resize','↘']]){
        const b=button(marker,null,role,()=>{},symbol);
        b.dataset.grip=role;
      }
    }
  }
  function sourceHint(){
    const warnings=flat.length?tr('flat',{pages:flat.join(', ')}):'';
    if(active())host('resultWarnings').textContent=warnings;
  }
  function inspector(){
    const root=el('Inspector');clear(root);fields={};
    if(!active())return;
    sourceHint();
    if(!focus){
      node(root,'p','block-lead',tr(!file?'start':picking?'grab':'choose'));
      if(edits.length){
        node(root,'h3','block-list-title',tr('edits',{n:edits.length}));
        const list=node(root,'div','block-list');
        for(const entry of edits){
          const row=node(list,'div','block-row');
          const caption=node(row,'div','block-caption',tr('changed',{page:entry.page,kind:tr(entry.kind)}));
          const detail=entry.text||entry.fileName||('x '+rounded(entry.source.x)+' · y '+rounded(entry.source.y));
          node(caption,'span','block-line',detail).dataset.userContent='';
          button(row,null,'restore',()=>commit(null,entry));
        }
      }
      node(root,'p','help',tr('help'));
      node(root,'p','help',tr('unsafe'));
      return;
    }
    const draft=focus;
    const types=node(root,'div','block-switch');
    types.setAttribute('role','group');types.setAttribute('aria-label',tr('kind'));
    for(const kind of ['text','image']){
      const b=button(types,kind==='text'?'AsText':'AsImage',kind,()=>{
        if(draft.kind===kind)return;
        draft.kind=kind;mark();inspector();
      });
      b.setAttribute('aria-pressed',String(draft.kind===kind));
    }
    const detail=node(root,'div','block-detail');
    detail.dataset.userContent='';
    if(draft.kind==='text'){
      label(detail,'Text','value');
      const text=mountComponent('TextArea',detail,{value:draft.text,rows:3,maxLength:10000,
        onInput:value=>{draft.text=value;mark();}});
      text.textarea.id='blockText';text.textarea.spellcheck=false;
      text.textarea.setAttribute('autocomplete','off');
      const row=node(detail,'div','block-grid');
      asNumber(row,'FontSize','size',draft.fontSize,2,500,n=>{draft.fontSize=n;mark();});
      asColor(row,'Color','color',draft.color,value=>{draft.color=value;mark();});
    }else{
      label(detail,'Image','pick');
      const picker=mountComponent('FileInput',detail,{accept:'image/png,image/jpeg,.png,.jpg,.jpeg'}).element;
      picker.id='blockImage';
      const name=node(detail,'span','block-filename',draft.imageFile?.name||draft.fileName||'');
      picker.onchange=()=>{
        if(!picker.files[0])return;
        draft.imageFile=picker.files[0];name.textContent='';mark();
      };
      if(!draft.manual&&selected?.kind==='image'&&!draft.imageBytes)node(detail,'p','help',tr('keep'));
      label(detail,'Fit','fit');
      const fit=mountComponent('Dropdown',detail,{value:draft.fit,clearable:false,width:'100%',
        items:['contain','cover','stretch'].map(value=>({value,label:tr(value)})),
        onChange:value=>{if(value!==draft.fit){draft.fit=value;mark();}}});
      fit.selector.id='blockFit';fit.selector.setAttribute('aria-label',tr('fit'));
    }
    const placement=mountComponent('Disclosure',root,{summary:tr('bounds')}).element;
    placement.classList.add('block-placement');
    const coords=node(placement,'div','block-grid');
    for(const k of keys)fields[k]=asNumber(coords,k[0].toUpperCase()+k.slice(1),k,draft.box[k],
      k==='x'||k==='y'?0:.01,k==='x'||k==='width'?page.width:page.height,n=>{
        draft.box[k]=n;
        if(validBox(draft.box)&&el('Focus'))pin(el('Focus'),draft.box,page);
        mark();
      });
    if(draft.manual||!selected?.native){
      node(root,'p','block-warning',tr('warn'));
      asColor(root,'Background','background',draft.background,value=>{draft.background=value;mark();});
    }
    const status=node(root,'p','block-error');status.id='blockError';status.setAttribute('role','alert');
    const actions=node(root,'div','block-buttons block-main');
    const applyButton=button(actions,'Apply','apply',apply);
    // After a touch drag the browser may suppress the next synthetic click.
    // Only activate a stationary, single-finger tap within this control.
    let tap;
    applyButton.addEventListener('touchstart',e=>{
      tap=e.touches.length===1?e.touches[0]:null;
    },{passive:true});
    applyButton.addEventListener('touchcancel',()=>{tap=null;});
    applyButton.addEventListener('touchend',e=>{
      const start=tap,end=e.changedTouches[0];tap=null;
      if(!start||e.touches.length||!end||!e.cancelable||start.identifier!==end.identifier)return;
      if(Math.hypot(start.clientX-end.clientX,start.clientY-end.clientY)>8)return;
      if(!applyButton.contains(document.elementFromPoint(end.clientX,end.clientY)))return;
      e.preventDefault();applyButton.click();
    },{passive:false});
    button(actions,'Cancel','cancel',cancel);
    const extra=node(root,'div','block-buttons block-extra');
    button(extra,'Delete','delete',()=>commit({...baseEdit(draft),kind:'delete'},draft));
    if(edits.some(e=>match(e,draft)))button(extra,'Restore','reset',()=>commit(null,draft));
  }
  function baseEdit(d){
    return {page:d.page,id:d.id,kind:d.kind,source:d.source,box:{...d.box},manual:d.manual,background:d.background};
  }
  function validBox(b){
    return keys.every(k=>Number.isFinite(b[k]))&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&
      b.x+b.width<=page.width+.01&&b.y+b.height<=page.height+.01;
  }
  async function apply(){
    const d=focus;
    if(!d||blocked())return;
    const error=key=>{if(d===focus&&el('Error'))el('Error').textContent=tr(key);};
    if(!validBox(d.box))return error('range');
    const edit=baseEdit(d);
    if(edit.kind==='text'){
      if(!d.text.trim())return error('empty');
      if(!(d.fontSize>=2&&d.fontSize<=500))return error('range');
      Object.assign(edit,{text:d.text,color:d.color,fontSize:d.fontSize});
    }else{
      const old=edits.find(e=>match(e,d));
      const {imageFile:image}=d;
      if(!image&&!d.imageBytes&&(d.manual||selected?.kind!=='image'))return error('invalid');
      if(image){
        if(image.size>20*1048576||image.size===0)return error('invalid');
        pending=true;refresh();
        try{
          const bytes=new Uint8Array(await image.arrayBuffer());
          if(d!==focus)return;
          const mime=bytes[0]===255&&bytes[1]===216?'image/jpeg':
            bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'image/png':'';
          if(!mime)return error('invalid');
          const bitmap=await createImageBitmap(image);
          const area=bitmap.width*bitmap.height;
          bitmap.close();
          if(d!==focus)return;
          if(area>48000000)return error('invalid');
          d.imageBytes=bytes;d.imageType=mime;d.fileName=image.name;
        }catch{return error('invalid');}
        finally{if(d===focus){pending=false;refresh();}}
      }
      const total=edits.reduce((n,e)=>n+(e===old?0:e.imageBytes?.length||0),d.imageBytes?.length||0);
      if(total>100*1048576)return error('tooMany');
      Object.assign(edit,{imageBytes:d.imageBytes,imageType:d.imageType,fit:d.fit,fileName:d.fileName});
    }
    commit(edit,d);
  }
  function cancel(){
    focus=selected=null;dirty=pending=false;
    draw();inspector();refresh();
    if(narrow())host('previewPanel').scrollIntoView({block:'start'});
  }
  function update(next,target){
    edits=next;focus=selected=drag=null;dirty=pending=hidden=picking=false;flat=[];
    index=target-1;page=null;
    toolbar();inspector();changed();
    if(narrow())host('previewPanel').scrollIntoView({block:'start',behavior:'instant'});
  }
  function commit(next,key){
    if(blocked())return;
    history.push({edits,page:key.page});
    // Bound retained image data across undo snapshots as well as active edits.
    if(history.length>40)history.shift();
    const seen=new Set();
    let bytes=0;
    for(let i=history.length-1;i>=0;i--){
      for(const {imageBytes} of history[i].edits){
        if(!imageBytes||seen.has(imageBytes))continue;
        seen.add(imageBytes);bytes+=imageBytes.length;
      }
      if(bytes>128*1048576){history.splice(0,i+1);break;}
    }
    future=[];
    const list=edits.filter(e=>!match(e,key));
    if(next)list.push(next);
    update(list,key.page);
  }
  function revert(from,to){
    if(!from.length||blocked()||dirty)return;
    const record=from.pop();
    to.push({edits,page:record.page});
    update(record.edits,record.page);
  }
  const stage=el('Stage');
  function point(e){
    const r=stage.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)/r.width,0,1)*page.width,
      y:clamp((e.clientY-r.top)/r.height,0,1)*page.height};
  }
  stage.addEventListener('pointerdown',e=>{
    const grip=e.target.closest('[data-grip]')?.dataset.grip;
    if(!page||!active()||!e.isPrimary||e.button!==0||blocked()||drag||(!picking&&!grip))return;
    const start=point(e);
    const marker=picking?node(el('Layer'),'div','block-rect'):el('Focus');
    drag={id:e.pointerId,grip,start,old:focus?.box,marker};
    stage.setPointerCapture(e.pointerId);
    if(e.pointerType==='mouse')e.preventDefault();
  });
  stage.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const end=point(e),{grip,start,old}=drag,dx=end.x-start.x,dy=end.y-start.y;
    if(grip==='move'){
      drag.box={...old,x:clamp(old.x+dx,0,page.width-old.width),y:clamp(old.y+dy,0,page.height-old.height)};
    }else if(grip==='resize'){
      drag.box={...old,width:clamp(old.width+dx,2,page.width-old.x),height:clamp(old.height+dy,2,page.height-old.y)};
    }else{
      drag.box={x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),width:Math.abs(dx),height:Math.abs(dy)};
    }
    pin(drag.marker,drag.box,page);
  });
  function finish(e){
    if(!drag||e.pointerId!==drag.id)return;
    const {box,grip}=drag;drag=null;
    if(e.type!=='pointerup'||!box||box.width<2||box.height<2){draw();return;}
    if(grip){
      focus.box=box;
      for(const k of keys)fields[k].setValue(String(rounded(box[k])));
      mark();
    }else{
      inspect({id:'m'+(++serial),kind:'text',manual:true,native:false,...box});
      toolbar();refreshButtons();
    }
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(event,finish);
  return {open,reset,active,preview,process,invalidate,refresh:refreshButtons,language:mount,
    page:()=>index,dirty:()=>dirty||pending,discard:()=>notify(tr('discard'))};
}
