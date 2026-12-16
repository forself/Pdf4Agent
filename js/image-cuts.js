import {mountComponent,registerMessages,destroyWithin,t} from './bricks-ui.js';
import {detectPageGaps} from './image-gaps.js';

const messages={
  enable:['一張圖片分成多頁','Split images into pages','画像を複数ページに分割'],
  intro:['自動偵測間隔或手動加線','Detect page gaps or add lines manually','ページの間隔を自動検出、または手動で線を追加'],
  detect:['自動偵測分割線','Detect page gaps','分割線を自動検出'],
  detectHelp:['尋找這張圖的水平與垂直間隔，保留已有的線。','Find horizontal and vertical gaps in this image. Keep existing lines.','この画像の縦横の余白を検出します。既存の線は残ります。'],
  busy:['正在偵測頁面間隔…','Looking for page gaps…','ページの間隔を検出中…'],
  done:['已加 {n} 條線，可拖曳微調或復原。','Added {n} lines. Drag to adjust or choose Undo.','分割線を {n} 本追加しました。ドラッグで調整できます。'],
  one:['已加 1 條線，可拖曳微調或復原。','Added one line. Drag to adjust or choose Undo.','分割線を 1 本追加しました。ドラッグで調整できます。'],
  none:['找不到明顯的頁面間隔。請點圖手動加線。','No clear page gaps found. Tap the image to add lines.','明確な間隔が見つかりません。画像をタップして線を追加してください。'],
  unchanged:['沒有新的間隔。已保留原有分割線。','No new gaps. Existing lines were kept.','新しい間隔はありません。既存の線はそのままです。'],
  overflow:['分割後會超過 100 頁，未加線。請手動分割。','More than 100 pages would result. No lines added. Place lines manually.','100 ページを超えるため追加できません。手動で線を追加してください。'],
  detectError:['無法偵測，請點圖手動加線。','Detection failed. Tap the image to place lines manually.','検出できませんでした。手動で線を追加してください。'],
  choose:['先加入圖片，再點選要分割的位置。','Add an image, then tap to place a cut.','画像を追加してから分割する位置をタップしてください。'],
  previous:['上一張','Previous image','前の画像'],next:['下一張','Next image','次の画像'],
  source:['編輯圖片','Edit image','編集する画像'],
  order:['出頁順序','Page order','ページ順'],
  ltr:['橫排 · 由左至右','Rows · left to right','横方向・左から右'],
  rtl:['橫排 · 由右至左','Rows · right to left','横方向・右から左'],
  column:['直排 · 由左至右','Columns · left to right','縦方向・左から右'],
  'column-rtl':['直排 · 由右至左','Columns · right to left','縦方向・右から左'],
  horizontal:['水平線','Horizontal','水平線'],vertical:['垂直線','Vertical','垂直線'],
  bisect:['對半分','Bisect','二等分'],
  bisectHelp:['將所選方向最寬的區段對半分','Bisect the largest span on this axis','選択した方向の最大区間を二等分'],
  clear:['清除分割線','Clear lines','分割線を消去'],
  undo:['復原','Undo','元に戻す'],
  delete:['刪除此線','Delete line','線を削除'],
  up:['放大原圖','Zoom in','拡大'],down:['縮小原圖','Zoom out','縮小'],
  place:['點圖加線，拖曳調整位置。點頁碼預覽該頁。','Tap to add a line, drag to adjust. Tap a page number to preview it.','タップで線を追加し、ドラッグで調整します。ページ番号でプレビューできます。'],
  x:['距左緣','From left','左端から'],y:['距上緣','From top','上端から'],
  left:['減少 1 像素','Decrease by one pixel','1 ピクセル減らす'],
  right:['增加 1 像素','Increase by one pixel','1 ピクセル増やす'],
  line:['{axis} · 第 {n} 條','{axis} line {n}','{axis} {n} 本目'],
  count:['這張 {n} 頁 · 共 {total} 頁','This image {n} · {total} pages total','この画像 {n} ページ · 全 {total} ページ'],
  only:['共 {n} 頁','{n} pages','全 {n} ページ'],
  first:['共 1 頁','1 page','全 1 ページ'],
  jump:['預覽 PDF 第 {n} 頁','Preview PDF page {n}','PDF の {n} ページをプレビュー'],
  invalid:['請在圖片內加線，分割線不能重疊。','Place a line inside the image, away from other lines.','画像内で他の線と重ならない位置を選んでください。'],
  max:['每張圖片最多可分割成 100 頁。','Each image can produce up to 100 pages.','画像 1 枚につき 100 ページまで分割できます。'],
  limit:['請輸入 {a} 到 {b} 之間的整數。','Enter a whole number from {a} to {b}.','{a} から {b} までの整数を入力してください。'],
  load:['正在載入原圖…','Loading image…','画像を読み込んでいます…'],
  failed:['圖片無法讀取，請改用有效的 PNG 或 JPG。','Cannot read this image. Choose a valid PNG or JPEG.','画像を読み込めません。PNG または JPEG を選択してください。']
};
for(const [index,locale] of ['zh-TW','en','ja'].entries()){
  registerMessages(locale,'cuts',Object.fromEntries(Object.entries(messages).map(([k,v])=>[k,v[index]])));
}

const tr=(key,params)=>t('cuts.'+key,params);
const find=id=>document.getElementById('imageCuts'+id);
const count=cuts=>cuts?(cuts.x.length+1)*(cuts.y.length+1):1;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const axisName=axis=>axis==='x'?'vertical':'horizontal';
const empty=order=>({x:[],y:[],order:order||'ltr'});

export function initImageCuts({state,changed,showPage}){
  const root=find('');
  // Each image owns an immutable layout independent of the order of the file list.
  let enabled=false,activeId,entries=new WeakMap(),controls={},drag,selected,view;
  let pending,axis='y',file,layout,zoom=1,loaded=false,observer,oldFiles=[],targetPage=0;
  const stored=f=>entries.get(f)?.cuts;
  const size=dir=>dir==='x'?view.width:view.height;
  const offset=()=>state.files.slice(0,state.files.indexOf(file)).reduce((n,f)=>n+count(stored(f)),0);
  const ready=()=>loaded&&enabled&&!state.busy&&!state.loading;
  const coords=dir=>layout.cuts[dir].map(v=>Math.round(v*size(dir)));
  const bounds=(dir,i)=>{
    const list=coords(dir);
    return [i?list[i-1]+1:1,(list[i+1]??size(dir))-1];
  };
  const summary=()=>{
    const n=count(layout.cuts),total=state.files.reduce((sum,f)=>sum+count(stored(f)),0);
    find('Count').textContent=tr(state.files.length===1?(n===1?'first':'only'):'count',{n,total});
  };
  function message(key,values){
    const el=find('Message');
    el.textContent=key?tr(key,values):'';el.hidden=!key;
  }
  // Keep a guide's original detected pixel even after a manual move. Attach
  // these to immutable axis arrays so undo, reordering and file switches keep
  // the association without changing the PDF engine's {x,y,order} schema.
  const origins=new WeakMap();
  function guides(dir){
    const values=layout.cuts[dir],source=origins.get(values);
    return coords(dir).map((px,i)=>({px,origin:source?.[i]}));
  }
  function positions(dir,lines){
    const values=lines.map(line=>line.px/size(dir));
    origins.set(values,lines.map(line=>line.origin));
    return values;
  }
  function detection(state='',n){
    const el=find('Detection');
    const keys={error:'detectError',limit:'overflow',done:n===1?'one':'done'};
    const key=keys[state]||state;
    el.hidden=!state;el.dataset.state=state;
    el.textContent=key?tr(key,{n}):'';
    find('Hint').hidden=!!state;
  }
  async function detect(){
    if(!ready()||drag||pending)return;
    const img=find('Bitmap').firstChild,token={};
    pending=token;
    message();detection('busy');refresh();
    // Let the busy state paint before reading the bitmap. Navigating away
    // or starting an edit invalidates this request.
    await new Promise(resolve=>setTimeout(resolve,24));
    if(pending!==token)return;
    pending=null;
    refresh();
    if(!ready()||drag||img!==find('Bitmap').firstChild){detection();return;}
    let gaps;
    try{gaps=detectPageGaps(img);}
    catch{detection('error');return;}
    const next={...layout.cuts};
    let added=0,focus;
    for(const dir of ['y','x']){
      const lines=guides(dir);
      const nearby=Math.max(3,Math.round(Math.min(view.width,view.height)*.02));
      for(const px of gaps[dir]){
        if(lines.some(line=>line.origin===px||Math.abs(line.px-px)<=nearby))continue;
        lines.push({px,origin:px});
        focus??={dir,px};
        added++;
      }
      lines.sort((a,b)=>a.px-b.px);
      if(focus?.dir===dir)focus.i=lines.findIndex(line=>line.px===focus.px);
      next[dir]=positions(dir,lines);
    }
    if(!added){detection(gaps.x.length+gaps.y.length?'unchanged':'none');return;}
    if(count(next)>100){detection('limit');return;}
    mode(focus.dir);
    commit(next,focus);
    detection('done',added);
  }
  function button(host,key,fn,label,tooltip){
    const control=mountComponent('BasicButton',find(host),{type:'custom',variant:'plain',showIcon:false,
      customLabel:label||tr(key),onClick:fn});
    const el=control.element;el.dataset.cut=key;el.type='button';
    if(label)el.setAttribute('aria-label',tr(key));
    el.title=tr(tooltip||key);
    controls[key]=control;
    return el;
  }
  function dropdown(host,key,value,items,onChange){
    const control=mountComponent('Dropdown',find(host),{clearable:false,width:'100%',value,items,onChange});
    control.selector.setAttribute('aria-label',tr(key));
    controls[key]=control;
    return control;
  }
  function refresh(){
    if(root.hidden)return;
    const locked=state.loading||state.busy;
    controls.toggle.setDisabled(locked);
    if(!enabled||!file)return;
    const index=state.files.indexOf(file);
    controls.previous.setDisabled(locked||index===0);
    controls.next.setDisabled(locked||index<0||index===state.files.length-1);
    controls.source.setDisabled(locked||state.files.length===1);
    for(const k of ['horizontal','vertical','bisect','order'])controls[k].setDisabled(!ready());
    controls.detect.setDisabled(!ready()||!!pending);
    controls.clear.setDisabled(!ready()||count(layout.cuts)===1);
    controls.undo.setDisabled(!ready()||!layout.undo.length);
    controls.up.setDisabled(!ready()||zoom>=4);
    controls.down.setDisabled(!ready()||zoom<=1);
    find('Adjust').hidden=!selected;
    if(selected&&loaded){
      const {dir,i}=selected,[a,b]=bounds(dir,i),v=coords(dir)[i];
      controls.position.input.disabled=locked;
      controls.left.setDisabled(locked||v<=a);
      controls.right.setDisabled(locked||v>=b);
      controls.delete.setDisabled(locked);
    }
  }
  function mode(dir){
    axis=dir;
    for(const key of ['horizontal','vertical'])controls[key].element.setAttribute('aria-pressed',String(key===axisName(axis)));
  }
  function position(){
    if(!selected||!loaded)return;
    const {dir,i}=selected,[a,b]=bounds(dir,i);
    find('From').textContent=tr(dir);
    const input=controls.position.input;
    input.min=a;input.max=b;input.step=1;
    controls.position.setValue(String(coords(dir)[i]));
  }
  function draw(){
    if(!loaded)return;
    const {width,height}=view;
    const layer=find('Lines'),cells=find('Cells');
    const start=offset();
    view.regions=PDFTools.imageRegions(width,height,layout.cuts);
    // Reuse slider nodes during drag so focus and pointer capture stay put.
    const existing=new Map(Array.from(layer.children,el=>[el.dataset.cutLine+el.dataset.index,el]));
    for(const dir of ['y','x']){
      coords(dir).forEach((v,i)=>{
        const key=dir+i;
        let line=existing.get(key);
        if(!line){
          line=document.createElement('div');line.tabIndex=0;
          line.dataset.cutLine=dir;line.dataset.index=i;
          line.setAttribute('role','slider');
          line.setAttribute('aria-orientation',dir==='x'?'horizontal':'vertical');
          line.setAttribute('aria-label',tr('line',{axis:tr(axisName(dir)),n:i+1}));
          line.append(document.createElement('i'));layer.append(line);
        }
        existing.delete(key);
        const [a,b]=bounds(dir,i);
        line.classList.toggle('chosen',selected?.dir===dir&&selected.i===i);
        line.setAttribute('aria-valuemin',a);line.setAttribute('aria-valuemax',b);
        line.setAttribute('aria-valuenow',v);line.setAttribute('aria-valuetext',v+' px');
        line.style[dir==='x'?'left':'top']=(100*v/size(dir))+'%';
      });
    }
    for(const orphan of existing.values())orphan.remove();
    if(cells.childElementCount!==view.regions.length||cells.dataset.start!==String(start)){
      destroyWithin(cells);cells.replaceChildren();cells.dataset.start=String(start);
      view.regions.forEach((_,index)=>{
        const cell=document.createElement('div'),n=start+index+1;
        const badge=mountComponent('BasicButton',cell,{type:'custom',variant:'plain',showIcon:false,customLabel:String(n),
          onClick:()=>{
            if(!ready())return;
            targetPage=index;
            showPage(start+index,true);
          }});
        badge.element.dataset.cutPage=String(n);
        badge.element.title=tr('jump',{n});
        badge.element.setAttribute('aria-label',badge.element.title);
        cells.append(cell);
      });
    }
    for(const [index,region] of view.regions.entries()){
      const cell=cells.children[index];
      cell.style.cssText='left:'+region.x/width*100+'%;top:'+region.y/height*100+'%;width:'+region.width/width*100+'%;height:'+region.height/height*100+'%';
    }
    position();summary();refresh();
  }
  function commit(next,focus=null,previous=layout.cuts){
    if(next===previous)return;
    pending=null;detection();
    layout.undo.push(previous);
    if(layout.undo.length>50)layout.undo.shift();
    layout.cuts=next;selected=focus;targetPage=0;
    message();draw();changed();
  }
  function add(dir,value){
    if(!ready())return;
    const list=coords(dir);
    if(value<=0||value>=size(dir)||list.includes(value)){message('invalid');return;}
    const sorted=[...guides(dir),{px:value}].sort((a,b)=>a.px-b.px);
    const next={...layout.cuts,[dir]:positions(dir,sorted)};
    if(count(next)>100){message('max');return;}
    commit(next,{dir,i:sorted.findIndex(line=>line.px===value)});
  }
  function bisect(){
    const edges=[0,...coords(axis),size(axis)];
    let best=0,middle;
    for(let i=1;i<edges.length;i++){
      const span=edges[i]-edges[i-1];
      if(span>best){best=span;middle=edges[i-1]+Math.round(span/2);}
    }
    add(axis,middle);
  }
  function removeLine(){
    if(!selected||!ready())return;
    const {dir,i}=selected;
    commit({...layout.cuts,[dir]:positions(dir,guides(dir).filter((_,n)=>n!==i))});
  }
  function shifted(dir,i,v){
    const values=layout.cuts[dir].slice();
    values[i]=v/size(dir);
    const source=origins.get(layout.cuts[dir]);
    if(source)origins.set(values,source);
    return {...layout.cuts,[dir]:values};
  }
  function moveTo(value){
    if(!selected||!ready())return;
    const {dir,i}=selected,[a,b]=bounds(dir,i);
    if(!Number.isInteger(value)||value<a||value>b){
      position();message('limit',{a,b});return;
    }
    message();
    if(value!==coords(dir)[i])commit(shifted(dir,i,value),selected);
  }
  function nudge(by){
    if(!selected)return;
    const {dir,i}=selected;
    moveTo(clamp(coords(dir)[i]+by,...bounds(dir,i)));
  }
  function undo(){
    if(!layout.undo.length)return;
    pending=null;detection();
    layout.cuts=layout.undo.pop();selected=null;targetPage=0;
    controls.order.setValue(layout.cuts.order);
    message();draw();changed();
  }
  function onLine(el){
    return {dir:el.dataset.cutLine,i:Number(el.dataset.index)};
  }
  function point(e){
    const rect=find('Stage').getBoundingClientRect();
    return {x:Math.round((e.clientX-rect.left)*view.width/rect.width),
      y:Math.round((e.clientY-rect.top)*view.height/rect.height)};
  }
  function start(e){
    if(!ready()||!e.isPrimary||drag||e.button!==0||e.target.closest('[data-cut-page]'))return;
    // Commit any pending numeric edit to its own guide before changing selection.
    if(document.activeElement===controls.position.input)controls.position.input.blur();
    const line=e.target.closest('[data-cut-line]');
    const cursor=point(e);
    drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,cursor,before:layout.cuts,line,
      selection:line?onLine(line):null,handle:e.target.tagName==='I'};
    if(line){
      selected=drag.selection;
      line.focus({preventScroll:true});message();draw();
    }
    find('Stage').setPointerCapture(e.pointerId);
  }
  function move(e){
    if(!drag||drag.id!==e.pointerId||!ready())return;
    if(!drag.moved&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<4)return;
    drag.moved=true;
    if(!drag.line)return;
    const {dir,i}=drag.selection,[a,b]=bounds(dir,i);
    const origin=Math.round(drag.before[dir][i]*size(dir));
    const next=clamp(origin+point(e)[dir]-drag.cursor[dir],a,b);
    if(coords(dir)[i]===next)return;
    layout.cuts=shifted(dir,i,next);
    draw();
  }
  function finish(e){
    if(!drag||drag.id!==e.pointerId)return;
    const op=drag;drag=null;
    if(e.type!=='pointerup'||!ready()){
      layout.cuts=op.before;draw();return;
    }
    if(op.moved){
      if(op.line){
        const {dir,i}=op.selection;
        if(layout.cuts[dir][i]!==op.before[dir][i])commit(layout.cuts,op.selection,op.before);
        else layout.cuts=op.before;
      }
    }else if(!op.line||op.selection.dir!==axis&&!op.handle){
      add(axis,op.cursor[axis]);
    }else mode(op.selection.dir);
  }
  function keydown(e){
    if(!e.target.dataset.cutLine||!ready())return;
    const {dir,i}=selected=onLine(e.target);
    const step=e.shiftKey?10:1;
    switch(e.key){
      case 'Left':case 'ArrowLeft':case 'ArrowUp':nudge(-step);break;
      case 'Right':case 'ArrowRight':case 'ArrowDown':nudge(step);break;
      case 'Home':moveTo(bounds(dir,i)[0]);break;
      case 'End':moveTo(bounds(dir,i)[1]);break;
      case 'Delete':case 'Backspace':removeLine();controls[axisName(dir)].element.focus();break;
      default:return;
    }
    e.preventDefault();
  }
  function scale(){
    if(!loaded)return;
    const w=find('Surface').clientWidth;
    const fit=Math.min(w,Math.max(300,innerHeight*.58*view.width/view.height));
    find('Stage').style.width=Math.max(1,Math.round(zoom*fit))+'px';
    find('Scale').textContent=zoom+'×';
  }
  function magnify(factor){
    const el=find('Surface');
    const ratios=['Width','Height'].map((dim,i)=>
      (el[i?'scrollTop':'scrollLeft']+el['client'+dim]/2)/el['scroll'+dim]);
    zoom=clamp(zoom*factor,1,4);scale();refresh();
    el.scrollLeft=el.scrollWidth*ratios[0]-el.clientWidth/2;
    el.scrollTop=el.scrollHeight*ratios[1]-el.clientHeight/2;
  }
  function select(id){
    const current=state.files.find(f=>f.id===id)||state.files[0];
    if(!current)return;
    discardDrag();
    detection();
    file=current;activeId=file.id;selected=null;zoom=1;loaded=false;targetPage=0;
    if(!entries.has(file))entries.set(file,{cuts:empty(),undo:[]});
    layout=entries.get(file);
    controls.order.setValue(layout.cuts.order);
    controls.source.setValue(activeId);
    summary();refresh();message('load');
    const img=new Image(),stage=find('Stage');
    stage.hidden=true;
    img.draggable=false;img.alt=file.name;img.dataset.userContent='';
    find('Bitmap').replaceChildren(img);find('Lines').replaceChildren();destroyWithin(find('Cells'));find('Cells').replaceChildren();
    img.onload=()=>{
      if(img!==find('Bitmap')?.firstChild||!enabled)return;
      view={width:img.naturalWidth,height:img.naturalHeight};
      loaded=true;message();stage.hidden=false;
      scale();find('Surface').scrollTo(0,0);draw();
    };
    img.onerror=()=>{if(img===find('Bitmap')?.firstChild)message('failed');};
    img.src=file.url;
  }
  function discardDrag(){
    pending=null;
    if(drag)layout.cuts=drag.before;
    drag=null;
  }
  function build(){
    root.innerHTML=`
      <div class="cut-head"><div id="imageCutsToggle"></div><span id="imageCutsCount" role="status"></span></div>
      <div id="imageCutsEditor" hidden>
        <div class="cut-nav" id="imageCutsNav">
          <div class="cut-picker" id="imageCutsSource" data-user-content></div>
          <div id="imageCutsArrows"></div>
        </div>
        <div id="imageCutsAuto"></div>
        <div class="cut-bar">
          <div id="imageCutsAxes" role="group"></div>
          <div id="imageCutsTools"></div>
        </div>
        <p class="help" id="imageCutsHint"></p>
        <p class="help" id="imageCutsDetection" role="status" hidden></p>
        <div id="imageCutsSurface">
          <div id="imageCutsStage" hidden>
            <div id="imageCutsBitmap"></div>
            <div id="imageCutsCells"></div>
            <div id="imageCutsLines"></div>
          </div>
        </div>
        <div class="cut-row">
          <div id="imageCutsAdjust" hidden>
            <label for="imageCutsPosition" id="imageCutsFrom"></label>
            <div id="imageCutsStep"></div>
            <span>px</span>
          </div>
          <div id="imageCutsZoom"><span id="imageCutsScale">1×</span></div>
        </div>
        <div class="cut-row cut-order"><span id="imageCutsOrderLabel"></span><div id="imageCutsOrder"></div></div>
        <p id="imageCutsMessage" class="help" role="status" hidden></p>
      </div>`;
    controls.toggle=mountComponent('Checkbox',find('Toggle'),{checked:enabled,label:tr('enable'),onChange:checked=>{
      enabled=checked;render(true);changed();
      controls.toggle.input.focus({preventScroll:true});
    }});
    controls.toggle.input.id='imageCutsEnabled';
    find('Count').textContent=tr(enabled?'choose':'intro');
    if(!enabled||!state.files.length)return;
    find('Editor').hidden=false;
    find('Hint').textContent=tr('place');
    find('OrderLabel').textContent=tr('order');
    const go=id=>{select(id);showPage(offset());};
    dropdown('Source','source',activeId,state.files.map((f,i)=>({value:f.id,label:(i+1)+' / '+state.files.length+' · '+f.name})),go);
    const step=delta=>{const f=state.files[state.files.indexOf(file)+delta];if(f)go(f.id);};
    button('Arrows','previous',()=>step(-1),'‹');
    button('Arrows','next',()=>step(1),'›');
    find('Nav').hidden=state.files.length<2;
    button('Auto','detect',detect,undefined,'detectHelp');
    for(const dir of ['y','x'])button('Axes',axisName(dir),()=>mode(dir));
    mode(axis);
    button('Tools','bisect',bisect,undefined,'bisectHelp');
    button('Tools','undo',undo);
    button('Tools','clear',()=>commit(empty(layout.cuts.order)));
    button('Step','left',()=>nudge(-1),'−');
    const positionInput=controls.position=mountComponent('TextInput',find('Step'),{type:'number',width:'100%',autocomplete:'off'});
    const input=positionInput.input;
    input.id='imageCutsPosition';input.inputMode='numeric';
    input.addEventListener('change',()=>moveTo(input.valueAsNumber));
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter'){e.preventDefault();moveTo(input.valueAsNumber);}
      if(e.key==='Escape'){e.preventDefault();position();}
    });
    button('Step','right',()=>nudge(1),'+');
    button('Adjust','delete',removeLine);
    button('Zoom','down',()=>magnify(.5),'−');
    find('Zoom').append(find('Scale'));
    button('Zoom','up',()=>magnify(2),'+');
    dropdown('Order','order','ltr',['ltr','rtl','column','column-rtl'].map(value=>({value,label:tr(value)})),order=>{
      if(ready()&&order!==layout.cuts.order)commit({...layout.cuts,order},selected);
    });
    const stage=find('Stage');
    stage.addEventListener('pointerdown',start);
    stage.addEventListener('pointermove',move);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,finish);
    stage.addEventListener('keydown',keydown);
    stage.addEventListener('focusin',e=>{
      if(e.target.dataset.cutLine&&!drag){selected=onLine(e.target);draw();}
    });
    observer=new ResizeObserver(scale);observer.observe(find('Surface'));
    select(activeId);
  }
  function render(force=false){
    if(state.tool!=='images')return;
    if(!force&&!root.hidden&&state.files.length===oldFiles.length&&state.files.every((f,i)=>f===oldFiles[i]))return;
    oldFiles=state.files.slice();
    discardDrag();
    if(!state.files.length&&file){enabled=false;activeId=null;entries=new WeakMap();}
    observer?.disconnect();
    file=layout=selected=view=null;loaded=false;controls={};
    destroyWithin(root);root.replaceChildren();root.hidden=false;
    build();refresh();
  }
  function reset(){
    discardDrag();observer?.disconnect();observer=null;
    destroyWithin(root);root.replaceChildren();root.hidden=true;
    enabled=false;activeId=null;axis='y';loaded=false;controls={};oldFiles=[];
    entries=new WeakMap();file=layout=selected=view=null;
  }
  function options(){
    if(!enabled||state.tool!=='images')return;
    return state.files.map(f=>{
      const cuts=f===file&&drag?drag.before:stored(f);
      return count(cuts)>1?cuts:null;
    });
  }
  return {render,refresh,reset,options,page:()=>enabled&&file?offset()+targetPage:0};
}
