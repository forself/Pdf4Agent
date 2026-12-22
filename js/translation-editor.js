import {t,mountComponent,destroyWithin,setDisabled,setButtonLabel} from './bricks-ui.js';
import {previewLens,lensMarkup} from './translation-lens.js';
import {qualityReview,reviewMarkup} from './translation-review.js';
import {recognizeRegion} from './translation-region.js';
import {translatePages,exportTranslation} from './translation.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const round=n=>Math.round(n*10)/10;
const rect=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y)});
const bounds=(box,point)=>rect(point(box.x,box.y),point(box.x+box.width,box.y+box.height));
const intersects=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
const setRect=(node,r)=>{
  for(const [key,value] of Object.entries({left:r.x,top:r.y,width:r.width,height:r.height}))node.style[key]=(value*100)+'%';
};

// Display offsets are always in points, measured right/down on the viewed page.
// Keep all source masks anchored to the original PDF user-space rectangle.
export function pageGeometry(page){
  const [left,bottom,right,top]=page.view,unit=page.userUnit||1;
  const rotation=page.rotation||0;
  const width=(rotation%180?top-bottom:right-left)*unit;
  const height=(rotation%180?right-left:top-bottom)*unit;
  const origin=({0:[left,top],90:[left,bottom],180:[right,bottom],270:[right,top]})[rotation];
  function orient(x,y){
    switch(rotation){
      case 90:return {x:y,y:x};
      case 180:return {x:-x,y};
      case 270:return {x:-y,y:-x};
      default:return {x,y:-y};
    }
  }
  return {width,height,unit,
    toView:b=>bounds(b,(x,y)=>{
      const v=orient(x-origin[0],y-origin[1]);return {x:v.x*unit/width,y:v.y*unit/height};
    }),
    toPdf:b=>bounds(b,(x,y)=>{
      const v=orient(x*width/unit,y*height/unit);return {x:v.x+origin[0],y:v.y+origin[1]};
    }),
    offsets:({dx=0,dy=0}={})=>orient(dx*unit,dy*unit),
    move:(x,y)=>{const p=orient(x/unit,y/unit);return {dx:p.x,dy:p.y};}
  };
}

export function editorMarkup(btn){
  return `<div id="mtCanvasTools" hidden>
      <div class="mt-actions">${btn('quality')}${btn('region')}${btn('undoRegion')}${btn('hideRegions')}
        <div class="mt-zoom">${btn('zoomOut')}<span id="mtZoomValue"></span>${btn('zoomIn')}</div>
      </div>
      ${lensMarkup(btn)}
      <small id="mtCanvasHint"></small>
      ${reviewMarkup(btn)}
    </div>
    <div id="mtWorkspace">
      <div id="mtViewport">
        <div id="mtCanvas">
          <img id="mtPageImage" alt="" draggable="false">
          <div id="mtZones"></div><div id="mtMask" hidden></div><div id="mtOutline" hidden></div>
        </div>
      </div>
      <aside id="mtInspector" hidden aria-labelledby="mtBlockTitle">
        <h3 id="mtBlockTitle"></h3>
        <div id="mtIssueSummary" hidden></div>
        <div class="mt-actions"><label for="mtRegionSource" data-i18n="trans.regionSource"></label>${btn('retryOcr')}</div>
        <div id="mtRegionFrom"></div><small id="mtConfidence" role="status"></small><div id="mtReviewed" hidden></div>
        <div class="mt-actions"><label for="mtRegionText" data-i18n="trans.regionText"></label>${btn('regionTranslate')}${btn('pickModel')}</div>
        <div id="mtRegionTo"></div>
        <b4a-slot component="Disclosure" id="mtPivotBox" hidden><b4a-summary data-i18n="trans.english"></b4a-summary><span id="mtPivotText" lang="en" translate="no" data-user-content></span></b4a-slot>
        <div id="mtRegionKeep"></div><div id="mtRemember"></div>
        <div id="mtPositionFields">${['Size','X','Y'].map(field=>`<div><label for="mtRegion${field}" data-i18n="trans.region${field}"></label><div id="mtInput${field}"></div></div>`).join('')}</div>
        ${btn('resetPlacement')}
        <small id="mtOverlayNote"></small>${btn('removeRegion')}
      </aside>
    </div>`;
}

export function previewEditor(s,{dialog,work,status,settings,sheet,refresh,command}){
  const canvas=$('Canvas'),zones=$('Zones'),outline=$('Outline'),viewport=$('Viewport');

  const lens=previewLens(s,{canvas,zones,command,status,select});
  const review=qualityReview(s,{command,zones,jump});
  async function jump(page,index,issue){
    if(!canAct()||draft||drawing||!s.pages[page]?.blocks[index])return;
    if(s.pdf.index!==page)await work(signal=>sheet(s.pdf,page,signal));
    if(!dialog.open||!canAct()||s.pdf.index!==page)return;
    select(index,null,issue);
    if(!draft)return;
    $('IssueSummary').scrollTop=0;
    // Center in the scrollable PDF, not only in the outer dialog. Focus the
    // inspector without bringing up the soft keyboard on touch screens.
    outline.scrollIntoView({block:'center',inline:'center'});
    const heading=$('BlockTitle');
    heading.tabIndex=-1;
    if(innerWidth<860){
      heading.focus({preventScroll:true});
      viewport.scrollIntoView({block:'start'});
    }else{
      fields.text.textarea.focus({preventScroll:true});
      $('Inspector').scrollTop=0;
    }
  }
  let drawing=false,drag=null,draft=null,fields=null,shown=null,geometry,zoom=1,visible=true;
  const active=()=>s.pages[s.pdf.index];
  const detail=()=>s.pdf.file.report.pages[s.pdf.index];
  const canAct=()=>!!s.pdf&&s.preserve&&!!geometry&&!s.controller;
  const setLabel=(key,text)=>{
    const button=command(key);
    if(button.getAttribute('aria-label')!==w(text))setButtonLabel(button,'trans.'+text);
  };
  function reset(){
    lens.reset();review.reset();
    setLabel('save','save');
    drawing=false;draft=null;drag=null;shown=null;geometry=null;
    destroyWithin(zones);zones.replaceChildren();
    if(fields){
      fields.source.setValue('');fields.text.setValue('');$('PivotText').textContent='';
    }
    $('Inspector').hidden=$('CanvasTools').hidden=$('Mask').hidden=outline.hidden=true;
    dialog.classList.remove('mt-preserving','mt-inspecting','mt-reviewing');
    canvas.classList.remove('mt-drawing','mt-selected');canvas.style.removeProperty('width');
    zoom=1;
  }
  function setZoom(value){
    zoom=clamp(value,1,3);
    canvas.style.width=(zoom*100)+'%';
    $('ZoomValue').textContent=Math.round(100*zoom)+'%';
    setDisabled(command('zoomOut'),!!s.controller||zoom===1);
    setDisabled(command('zoomIn'),!!s.controller||zoom===3);
  }
  function showPage(){
    const info=detail();
    if(info===shown)return;
    destroyWithin(zones);zones.replaceChildren();
    geometry=active().view?pageGeometry(active()):null;
    if(shown?.page!==info.page)viewport.scrollTop=viewport.scrollLeft=0;
    shown=info;
    if(!geometry)return;
    for(const [i,box] of info.boxes.entries()){
      const c=mountComponent('BasicButton',zones,{type:'custom',variant:'plain',showIcon:false,customLabel:' '});
      const el=c.element;
      el.dataset.zone=i;el.setAttribute('aria-label',w('regionPage',{i:info.page,j:i+1}));
      el.classList.toggle('mt-retained',!box.changed);
      setRect(el,geometry.toView(box));
    }
  }
  function paintDraft(){
    if(!draft)return;
    const {block,text,custom,keep}=draft;
    const x=Number(fields.X.input.value),y=Number(fields.Y.input.value);
    const size=custom?Number(fields.Size.input.value)/geometry.unit:0;
    // Measure once per edit. Pointer moves translate the bounds without
    // re-shaping any glyphs or rendering another PDF.
    const prev=draft.metrics;
    if(!prev||prev.text!==text||prev.size!==size||prev.keep!==keep){
      const placement=custom?{size}:{};
      const box=!keep&&text.trim()&&s.pdf.file.measure?.({...block,translation:text,keep,placement},active());
      draft.metrics={text,size,keep,box:box||block};
      if(!custom&&box&&document.activeElement!==fields.Size.input){
        fields.Size.setValue(clamp(round(box.size*geometry.unit),1,720));
      }
    }
    const r=geometry.toView(draft.metrics.box);
    if(!keep){
      r.x+=x/geometry.width;
      r.y+=y/geometry.height;
    }
    setRect(outline,r);
  }
  function refreshControls(){
    if(!s.pdf||!s.preserve)return;
    const busy=!!s.controller,editing=!!draft,locked=drawing||editing;
    dialog.classList.add('mt-preserving');
    dialog.classList.toggle('mt-inspecting',editing);
    dialog.classList.toggle('mt-reviewing',!!draft?.issue);
    showPage();
    $('CanvasTools').hidden=!geometry;
    $('Inspector').hidden=!editing;
    $('Report').hidden=locked||!detail().kept;
    $('CanvasHint').textContent=w(drawing?'drawHint':editing?'draftHint':'zoneHint');
    canvas.classList.toggle('mt-drawing',drawing);
    canvas.classList.toggle('mt-selected',editing);
    zones.classList.toggle('mt-unmarked',!visible);
    zones.inert=busy||locked;
    outline.hidden=!editing;
    for(const k of ['save','editing'])command(k).hidden=busy||locked;
    for(const k of ['applyRegion','discardRegion'])command(k).hidden=busy||!editing;
    command('region').hidden=editing;
    command('undoRegion').hidden=command('hideRegions').hidden=locked;
    setDisabled(command('undoRegion'),busy||!s.history.length);
    setLabel('region',drawing?'stopRegion':'region');
    setLabel('hideRegions',visible?'hideRegions':'showRegions');
    if(locked)for(const el of $('Pdf').querySelectorAll('[data-mt=back],[data-mt=next]'))setDisabled(el,true);
    $('Mask').hidden=!draft?.block.manual;
    if(draft?.block.manual)setRect($('Mask'),geometry.toView(draft.block));
    setLabel('save','lensSave');
    setZoom(zoom);
    lens.refresh(locked,geometry);
    review.refresh(locked,draft);
    if(!editing)return;
    const manual=!!draft.block.manual;
    fields.source.setReadonly(busy);
    fields.text.setReadonly(busy||draft.keep);
    fields.keep.setDisabled(busy);
    fields.remember.setDisabled(busy||draft.keep);
    $('Remember').hidden=draft.keep;
    fields.reviewed.setDisabled(busy);
    $('Reviewed').hidden=!(draft.block.confidence<85)||draft.keep;
    $('RegionKeep').hidden=manual;
    command('removeRegion').hidden=!manual||draft.fresh;
    command('pickModel').hidden=!!s.pack;
    command('regionTranslate').hidden=!s.pack;
    $('PivotBox').hidden=!draft.pivot;
    $('PivotText').textContent=draft.pivot||'';
    $('OverlayNote').hidden=!manual;
    $('OverlayNote').textContent=(draft.block.complex?w('complex')+' ':'')+w('overlayNote');
    for(const id of ['X','Y','Size'])fields[id].setDisabled(busy||draft.keep);
    for(const k of ['regionTranslate','resetPlacement'])setDisabled(command(k),busy||draft.keep);
    paintDraft();
  }
  function initFields(){
    if(fields)return;
    fields={};
    function area(host,id,key){
      const f=mountComponent('TextArea',$(host),{rows:3,sizing:'fixed',sizingToggle:false,onInput:value=>{
        if(!draft||s.controller)return;
        draft[key]=value;
        if(key==='source'){
          draft.block.ocrReviewed=false;fields.reviewed.setChecked(false);
          draft.pivot=null;$('PivotBox').hidden=true;draft.stale=true;
        }else{draft.stale=false;paintDraft();}
        status(draft.stale?'regionStale':'');
      }});
      const el=f.textarea;
      el.id='mtRegion'+id;el.spellcheck=false;el.setAttribute('translate','no');
      el.setAttribute('autocomplete','off');el.dataset.userContent='';
      return f;
    }
    fields.source=area('RegionFrom','Source','source');
    fields.text=area('RegionTo','Text','text');
    fields.remember=mountComponent('Checkbox',$('Remember'),{label:w('rememberApply')});
    fields.reviewed=mountComponent('Checkbox',$('Reviewed'),{label:w('qaReviewed'),onChange:value=>{
      if(draft)draft.block.ocrReviewed=value;
    }});
    fields.keep=mountComponent('Checkbox',$('RegionKeep'),{label:w('keep'),onChange:value=>{
      if(draft){draft.keep=value;refresh();}
    }});
    for(const id of ['Size','X','Y']){
      const size=id==='Size';
      const f=fields[id]=mountComponent('NumberInput',$('Input'+id),{width:'100%',value:size?12:0,
        step:size ? .5 : 1,precision:1,min:size?1:-50000,max:size?720:50000,showButtons:false,
        onChange:()=>{if(size&&draft)draft.custom=true;paintDraft();}});
      f.input.id='mtRegion'+id;
      f.input.setAttribute('inputmode','decimal');
      f.input.addEventListener('input',()=>{if(size&&draft)draft.custom=true;paintDraft();});
    }
  }
  function select(index,added,issue){
    if(!canAct()||draft)return;
    const fresh=!!added,block=added||active().blocks[index];
    if(!block)return;
    initFields();
    const box=fresh?block:detail().boxes[index];
    const offset=geometry.offsets(block.placement);
    const savedSize=block.placement?.size||box.size;
    const initial={x:round(offset.x),y:round(offset.y),
      size:clamp(round(savedSize?savedSize*geometry.unit:geometry.toView(block).height*geometry.height*.88),1,720)};
    draft={fresh,issue,block:{...block},index,keep:!!block.keep,source:block.source||'',
      text:block.translation||'',pivot:block.pivot,custom:!!block.placement?.size};
    drawing=false;
    fields.source.textarea.lang=s.from;fields.text.textarea.lang=s.to;
    fields.source.setValue(draft.source);fields.text.setValue(draft.text);fields.keep.setChecked(draft.keep);
    fields.X.setValue(initial.x);fields.Y.setValue(initial.y);fields.Size.setValue(initial.size);
    fields.remember.setChecked(false);
    fields.reviewed.setChecked(!!block.ocrReviewed);
    $('Confidence').textContent=Number.isFinite(block.confidence)?w('confidence',{n:Math.round(block.confidence)}):'';
    $('Inspector').scrollTop=0;
    $('BlockTitle').textContent=issue?w('regionPage',{i:s.pdf.index+1,j:index+1}):
      fresh?w('newRegion'):w('regionName',{i:index+1});
    status('');refresh();
    if(!issue&&innerWidth<860)$('Inspector').scrollIntoView({block:'nearest'});
  }
  async function ocr(){
    const edit=draft;
    const r=geometry.toView(edit.block);
    const x=Math.max(0,r.x),y=Math.max(0,r.y);
    const rect={x,y,width:Math.min(1,r.x+r.width)-x,height:Math.min(1,r.y+r.height)-y};
    await work(async(signal,onProgress)=>{
      const result=await recognizeRegion(s.original,s.pdf.index,rect,{source:s.from,signal,onProgress});
      signal.throwIfAborted();
      edit.block.originalText??=edit.source;
      edit.block.ocrReviewed=false;
      fields.reviewed.setChecked(false);
      edit.block.confidence=result.confidence;
      edit.block.ocrText=result.text;
      if(result.text.trim()){
        if(result.text!==edit.source){edit.stale=true;edit.pivot=null;}
        edit.source=result.text;
        fields.source.setValue(edit.source);
        if(edit.stale)status(edit.text.trim()?'regionStale':'regionReady');
      }
      if(edit.block.manual){
        edit.block.background=result.background;edit.block.complex=result.complex;
      }
      $('Confidence').textContent=result.text.trim()?w('confidence',{n:Math.round(result.confidence)}):w('noReading');
      if(!result.text.trim())status('noReading');
    });
  }
  function translate(){
    const edit=draft;
    if(!edit.source.trim()){status('noReading',{},true);return;}
    return work(async(signal,onProgress)=>{
      const [result]=await translatePages([{page:s.pdf.index+1,source:edit.source}],{...settings(s),layout:'reflow',signal,onProgress});
      signal.throwIfAborted();
      edit.text=result.translation;edit.pivot=result.pivot;edit.stale=false;
      fields.text.setValue(edit.text);status('done');
    });
  }

  function modify(mode){
    const undo=mode==='undoRegion',remove=mode==='removeRegion';
    const history=s.history;
    let memory;
    if(undo&&!history.length||!undo&&!draft)return;
    const previous=history.at(-1),index=undo?previous.page:s.pdf.index;
    const page=s.pages[index],blocks=undo?previous.blocks:page.blocks.slice();
    if(remove)blocks.splice(draft.index,1);
    if(!remove&&!undo){
      const {block,source,text,keep,stale,custom,pivot}=draft;
      if(!keep&&stale){status('regionStale',{},true);return;}
      const [x,y,size]=['X','Y','Size'].map(id=>parseFloat(fields[id].input.value));
      if(!keep&&(!text.trim()||![x,y,size].every(Number.isFinite)||size<1||size>720)){
        status('regionInvalid',{},true);return;
      }
      if(text.length>3000||source.length>20000){status('limit',{},true);return;}
      if(!keep&&fields.remember.isChecked()){
        try{memory=s.desk.memory(source,text);}
        catch{status('invalidEntry',{},true);return;}
      }
      const placement=geometry.move(x,y);
      if(custom)placement.size=size/geometry.unit;
      const originalText=block.originalText??block.source;
      blocks[draft.index]={...block,originalText,source,translation:text,edited:true,pivot,keep,placement};
    }
    return work(async(signal,onProgress)=>{
      const pages=s.pages.slice();
      pages[index]={...page,blocks};
      const file=await exportTranslation(pages,{...settings(s),format:'pdf',signal,onProgress});
      signal.throwIfAborted();
      if(!remove&&!undo&&!draft.keep&&!file.report.pages[index].boxes[draft.index].changed){
        status('regionFit',{},true);return;
      }
      await sheet({file,total:pages.length},index,signal);
      if(memory)s.library=memory;
      s.desk.invalidate(false);
      if(undo)history.pop();
      else{
        history.push({page:index,blocks:page.blocks});
        if(history.length>20)history.shift();
      }
      s.pages=pages;s.index=index;s.block=clamp(draft?.index||0,0,Math.max(0,blocks.length-1));
      draft=null;drag=null;status(undo?'restored':memory?'appliedRemember':'applied');
    });
  }
  function point(e){
    const box=canvas.getBoundingClientRect();
    return {x:clamp((e.clientX-box.left)/box.width,0,1),y:clamp((e.clientY-box.top)/box.height,0,1)};
  }
  function move(e){
    if(!drag||drag.id!==e.pointerId||!canAct())return;
    const p=point(e);
    if(drawing){
      setRect(outline,rect(drag.start,p));outline.hidden=false;
    }else if(draft){
      fields.X.setValue(round(drag.x+(p.x-drag.start.x)*geometry.width));
      fields.Y.setValue(round(drag.y+(p.y-drag.start.y)*geometry.height));
      paintDraft();
    }
  }
  function cancelDrag(){
    if(!drag)return;
    if(draft){fields.X.setValue(drag.x);fields.Y.setValue(drag.y);paintDraft();}
    else outline.hidden=true;
    drag=null;
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!canAct()||!e.isPrimary||e.button!==0||drag||!(drawing||draft&&e.target===outline))return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,start:point(e),x:fields?.X.getValue()||0,y:fields?.Y.getValue()||0};
  });
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointercancel',cancelDrag);
  canvas.addEventListener('lostpointercapture',cancelDrag);
  canvas.addEventListener('pointerup',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    move(e);
    const {start}=drag;drag=null;
    if(!canAct()||!drawing)return;
    outline.hidden=true;
    const r=rect(start,point(e)),b=geometry.toPdf(r);
    if(r.width*canvas.clientWidth<6||r.height*canvas.clientHeight<5){
      status('regionSmall',{},true);return;
    }
    if(active().blocks.some(t=>intersects(t,b))||detail().boxes.some(t=>intersects(t,b))){
      status('regionOverlap',{},true);return;
    }
    if(s.pages.reduce((n,p)=>n+p.blocks.length,0)>=25000){status('limit',{},true);return;}
    select(active().blocks.length,{...b,manual:true,source:'',translation:'',background:[255,255,255],complex:true});
    ocr();
  });
  zones.addEventListener('click',e=>{
    const zone=e.target.closest('[data-zone]');
    if(zone&&canAct()&&!drawing&&!draft)select(Number(zone.dataset.zone));
  });
  function dismissDraft(){
    cancelDrag();drawing=false;draft=null;status('');refresh();
  }
  function action(key){
    if(!s.pdf||!s.preserve)return false;
    if(!draft&&!drawing&&(review.action(key)||lens.action(key)))return true;
    switch(key){
      case 'region':
        drawing=!drawing;status('');refresh();break;
      case 'hideRegions':
        visible=!visible;refresh();break;
      case 'zoomIn':case 'zoomOut':
        setZoom(zoom+(key==='zoomIn' ? .5 : -.5));break;
      case 'retryOcr':ocr();break;
      case 'regionTranslate':translate();break;
      case 'pickModel':$('Pack').click();break;
      case 'resetPlacement':
        fields.X.setValue(0);fields.Y.setValue(0);
        fields.Size.setValue(clamp(round(geometry.toView(draft.block).height*geometry.height*(active().ocr||draft.block.manual ? .88 : 1)),1,720));
        draft.custom=false;paintDraft();break;
      case 'applyRegion':case 'removeRegion':case 'undoRegion':modify(key);break;
      case 'discardRegion':dismissDraft();break;
      default:
        if(!draft&&!drawing)return false;
        status('regionLocked',{},true);
    }
    return true;
  }
  function escape(){
    if(!s.pdf)return false;
    if(!draft&&!drawing)return !s.controller&&(review.escape()||lens.escape());
    if(s.controller)s.controller.abort();else dismissDraft();
    return true;
  }
  return {action,refresh:refreshControls,reset,escape,locked:()=>!!(draft||drawing)};
}
