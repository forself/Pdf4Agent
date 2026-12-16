import {validateTemplate,fieldTypes,fieldOcr,openFieldPdf,paintFieldCanvas,extractRows} from './field-extraction.js';
import {getLanguage,registerMessages,t,mountComponent,destroyWithin} from './bricks-ui.js';

const copy={
  fitWidth:['符合寬度','Fit width','幅に合わせる'],
  mode:['擷取方式','Field source','抽出方法'],
  acroform:['電子表單（AcroForm）','Interactive form (AcroForm)','電子フォーム（AcroForm）'],
  acroHint:['依欄位名稱擷取文字、勾選及選項。掃描表格請改選框選範本。','Read named fields, checkboxes and selections. For scans use regions.','項目名ごとに文字、チェックと選択内容を取得します。スキャンには範囲指定をご利用ください。'],
  regions:['框選範本','Draw regions','範囲指定'],
  import:['匯入範本','Import template','テンプレート読込'],
  export:['匯出範本','Export template','テンプレート保存'],
  bad:['請匯入有效的欄位範本 JSON（上限 256 KiB）。','Select a valid template JSON file up to 256 KiB.','有効なテンプレート JSON を選択してください（最大 256 KiB）。'],
  file:['請先加入 PDF，將以第一份檔案預覽。','Add a PDF to preview the first document.','PDF を追加してください。最初の文書でプレビューします。'],
  preview:['範本預覽僅使用第一份原始 PDF。執行時請以各步驟的實際結果為準。','Template preview uses the first original PDF. Earlier steps can change the input.','最初の元 PDF でプレビューします。先行処理で入力が変わることがあります。'],
  wait:['正在讀取範例…','Reading the sample…','サンプルを読み込み中…'],
  regionsHint:['在紙面拖曳框選，或新增欄位後輸入位置。點選範圍可修改。座標以頁面左上角為起點，單位為百分比。','Drag over a value or add a field and enter its position. Tap a box to edit. Positions are percentages from the top left.','ドラッグで範囲指定、または項目を追加して位置を入力します。枠をタップすると編集できます。位置は左上からの割合です。'],
  after:['關鍵字（選填）','Keyword (optional)','キーワード（任意）'],
  afterHint:['有填時，只取範圍內第一個關鍵字右方的同列文字。欄位位置不固定時，可框選整頁。','Read the rest of the line after the first exact match. Select the whole page for labels that move.','範囲内で最初に一致した語の右側の同じ行を取得します。位置が変わる場合はページ全体を指定できます。'],
  full:['使用整頁','Use entire page','ページ全体を指定'],
  noFields:['請先新增欄位再匯出範本。','Add a field before exporting.','保存する前に項目を追加してください。'],
  ocr:['無文字時使用印刷 OCR','Printed OCR for empty regions','文字がない範囲に印刷 OCR'],
  ocrHint:['辨識手寫時，請先在工作流程加入手寫 OCR。','For handwriting, add an earlier handwriting OCR step.','手書き文書には事前に手書き OCR ステップを追加してください。'],
  off:['關閉','Off','オフ'], chi_tra:['繁體中文','Traditional Chinese','繁体字中国語'],eng:['英文','English','英語'],jpn:['日文','Japanese','日本語'],
  previous:['上一頁','Previous','前へ'], next:['下一頁','Next','次へ'],
  pageOf:['第 {page} / {count} 頁','Page {page} of {count}','{page} / {count} ページ'],
  add:['新增欄位','Add field','項目を追加'],
  delete:['移除欄位','Remove field','項目を削除'],
  sample:['試擷取','Test extraction','抽出テスト'],
  stop:['停止試擷取','Stop test','テスト中止'],
  name:['欄位名稱','Field name','項目名'],type:['資料型別','Data type','データ型'],
  field:['欄位 {n}','Field {n}','項目 {n}'],
  selected:['編輯欄位（共 {count} 個）','Edit field ({count} total)','項目を編集（全 {count} 件）'],
  text:['文字','Text','文字'],number:['數值','Number','数値'],date:['日期','Date','日付'],phone:['電話','Phone','電話'],
  x:['左距 %','Left %','左 %'],y:['上距 %','Top %','上 %'],width:['寬度 %','Width %','幅 %'],height:['高度 %','Height %','高さ %'],
  page:['所在頁碼','Field page','項目のページ'],
  blank:['（空白）','(blank)','（空欄）'],
  check:['姓名、日期及金額請核對原件。部分字型與連字的位置為估算。','Check names, dates and amounts against the original. Positions for some fonts and ligatures are approximate.','氏名、日付、金額を原本と照合してください。一部のフォントや合字は位置を推定します。'],
  failed:['無法預覽，請檢查檔案、頁碼及範本。','Check the file, page number and template.','ファイル、ページ番号、テンプレートを確認してください。'],
};
['zh-TW','en','ja'].forEach((lang,index)=>registerMessages(lang,'fieldEditor',
  Object.fromEntries(Object.entries(copy).map(([key,values])=>[key,values[index]]))));
const label=(key,params)=>t('fieldEditor.'+key,params);
function node(parent,tag,className='',text='') {
  const el=document.createElement(tag);
  if (className) el.className=className;
  if (text!=='') el.textContent=text;
  parent.append(el);
  return el;
}
function clear(container) {
  destroyWithin(container);
  container.replaceChildren();
}
function button(parent,key,fn,disabled=false) {
  const control=mountComponent('BasicButton',parent,{type:'custom',variant:'plain',showIcon:false,
    customLabel:label(key),disabled,onClick:fn});
  control.element.dataset.fieldAction=key;
  return control;
}
function input(parent,key,control,options,params) {
  const wrap=node(parent,'div','field-item');
  const title=label(key,params);
  node(wrap,'span','field-item-title',title);
  const instance=mountComponent(control,wrap,{width:'100%',clearable:false,...options});
  const element=instance.input||instance.selector;
  element.dataset.fieldControl=key;
  element.setAttribute('aria-label',title);
  return instance;
}
function select(parent,key,value,items,onChange,params) {
  const choices=items.map(item=>typeof item==='string'?{label:label(item),value:item}:item);
  let current=value;
  const choice=input(parent,key,'Dropdown',{value,items:choices,onChange:next=>{
    if (next==null || next==='') {choice.setValue(current);return;}
    current=next;
    onChange(next);
  }},params);
  return choice;
}
function saveTemplate(spec) {
  const blob=new Blob([JSON.stringify(spec,null,2)+'\n'],{type:'application/json'});
  const anchor=document.createElement('a');
  const url=URL.createObjectURL(blob);
  anchor.href=url;
  anchor.download='Pdf4Agent-fields.json';
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const rounded=value=>Math.round(value*10000)/10000;
function place(box,{x,y,width,height}) {
  box.style.left=x*100+'%'; box.style.top=y*100+'%';
  box.style.width=width*100+'%'; box.style.height=height*100+'%';
}

// Only the template crosses the workflow boundary. The PDF, canvas, warnings
// and extracted values belong to this editor and are discarded on refresh.
export function createFieldEditor(host,options) {
  host.classList.add('field-editor');
  let spec,draft,disposed=false,viewPage=1,selected=0,bytes,pageCount=0;
  let preview,details,results,status,sampleBar,board,controls,load,trial,render,doc;
  const validate=value=>validateTemplate(value,getLanguage());
  function error(e) {
    if (e?.name==='AbortError' || disposed) return;
    status.textContent=e?.message||label('failed');
    status.classList.add('field-error');
  }
  function resetMessage() {
    status.classList.remove('field-error');
    status.textContent='';
  }
  function cancelTrial() {
    trial?.abort(); trial=null;
    if (results) clear(results);
  }
  function commit(value) {
    spec=validate(value);
    cancelTrial();
    resetMessage();
    options.onChange(spec);
    showSampleButton();
  }
  function changeMode(mode) {
    if (spec.mode==='regions') draft=spec;
    commit(mode==='regions'&&draft?draft:{version:1,mode});
    refresh();
  }
  function showSampleButton() {
    if (!sampleBar) return;
    // Blur commits numeric and name edits just before pointerup. Preserve the
    // target of that click if the action and its enabled state haven't changed.
    const disabled=!bytes || (spec.mode==='regions' && !spec.fields.length);
    const current=sampleBar.querySelector('[data-field-action]');
    if (current?.dataset.fieldAction===(trial?'stop':'sample') &&
        current.disabled===(trial?false:disabled)) return;
    clear(sampleBar);
    if (trial) button(sampleBar,'stop',()=>{cancelTrial();resetMessage();showSampleButton();});
    else button(sampleBar,'sample',sample,disabled);
  }
  async function sample() {
    if (!bytes || trial) return;
    resetMessage();
    const controller=trial=new AbortController();
    clear(results);
    status.textContent=label('wait');
    showSampleButton();
    const warnings=[];
    try {
      const [row]=await extractRows(bytes,spec,{language:getLanguage(),signal:controller.signal,
        onWarning:line=>warnings.push(line),onProgress:(_,message)=>{if (controller===trial) status.textContent=message;}});
      if (trial!==controller) return;
      const table=node(results,'dl','field-results');
      for (const [key,value] of Object.entries(row)) {
        node(table,'dt','',key);
        node(table,'dd','',value===''?label('blank'):String(value));
      }
      for (const warning of warnings) node(results,'p','field-error',warning);
      node(results,'p','help',label('check'));
      resetMessage();
    } catch (e) { if (trial===controller) error(e); }
    finally { if (trial===controller) {trial=null;showSampleButton();} }
  }
  function showBoxes() {
    if (!board) return;
    board.querySelectorAll('.field-box').forEach(box=>box.remove());
    spec.fields.forEach((field,index)=>{
      if (field.page!==viewPage) return;
      const side=field.x>=.11?' is-left':field.y>=.1?' is-above':field.x+field.width<=.88?' is-right':'';
      const box=node(board,'div','field-box'+(selected===index?' is-active':'')+side);
      box.setAttribute('aria-hidden','true');
      node(box,'span','',String(index+1));
      place(box,field);
    });
  }
  function choose(index) {
    selected=index;
    showDetails();
    const field=spec.fields[selected];
    if (field && field.page!==viewPage && field.page<=pageCount) {
      viewPage=field.page;
      drawPreview();
    } else showBoxes();
  }
  function add(rect={x:.1,y:.1,width:.45,height:.1}) {
    let n=spec.fields.length+1;
    while (spec.fields.some(field=>field.name===label('field',{n}))) n++;
    try {
      const field={name:label('field',{n}),page:viewPage,type:'text',...rect};
      commit({...spec,fields:[...spec.fields,field]});
      choose(spec.fields.length-1);
    } catch(e) {error(e);}
  }
  function remove() {
    commit({...spec,fields:spec.fields.filter((_,i)=>i!==selected)});
    choose(Math.max(0,Math.min(selected,spec.fields.length-1)));
  }
  function showDetails() {
    clear(details);
    const field=spec.fields[selected];
    if (!field) return;
    const picker=node(details,'div');
    function updateChoices() {
      clear(picker);
      const items=spec.fields.map((f,i)=>({value:String(i),label:(i+1)+' · '+f.name+'  /  p.'+f.page}));
      select(picker,'selected',String(selected),items,v=>choose(Number(v)),{count:items.length});
    }
    function edit(key,value,control) {
      const previous=spec.fields[selected];
      const fields=spec.fields.slice();
      fields[selected]={...previous,[key]:value};
      try {
        commit({...spec,fields});
        if (key==='name' || key==='page') updateChoices();
        if (key==='page' && value!==viewPage && value<=pageCount) {viewPage=value;drawPreview();}
        else showBoxes();
      } catch (e) {
        if (control) control.setValue(['x','y','width','height'].includes(key)?previous[key]*100:previous[key]);
        error(e);
      }
    }
    updateChoices();
    const row=node(details,'div','field-pair');
    const name=input(row,'name','TextInput',{value:field.name,enableSecurity:false,maxLength:128,autocomplete:'off'});
    name.input.addEventListener('change',()=>{
      edit('name',name.input.value.trim(),name);
      name.setValue(spec.fields[selected].name);
    });
    select(row,'type',field.type,fieldTypes,type=>edit('type',type));
    const after=input(details,'after','TextInput',{value:field.after||'',enableSecurity:false,maxLength:80,autocomplete:'off'});
    after.input.addEventListener('change',()=>{
      edit('after',after.input.value.trim(),after);
      after.setValue(spec.fields[selected].after||'');
    });
    node(details,'p','help',label('afterHint'));
    const numbers=node(details,'div','field-numbers');
    for (const key of ['page','x','y','width','height']) {
      const page=key==='page';
      const control=input(numbers,key,'NumberInput',{showButtons:false,min:page?1:['x','y'].includes(key)?0:.01,
        max:page?(pageCount||10000):100,step:page?1:.1,precision:page?0:2,value:page?field[key]:field[key]*100,
        onChange:value=>edit(key,page?value:rounded(value/100),control)});
    }
    const toolbar=node(details,'div','field-actions');
    button(toolbar,'full',()=>{
      const fields=spec.fields.slice();
      fields[selected]={...fields[selected],x:0,y:0,width:1,height:1};
      commit({...spec,fields});
      choose(selected);
    });
    button(toolbar,'delete',remove);
  }

  function bindDrawing(target) {
    let start;
    const clamp=value=>Math.max(0,Math.min(1,value));
    function point(event) {
      const rect=target.getBoundingClientRect();
      return {x:clamp((event.clientX-rect.left)/rect.width),y:clamp((event.clientY-rect.top)/rect.height)};
    }
    function rectangle(end) {
      const left=rounded(Math.min(start.x,end.x)),top=rounded(Math.min(start.y,end.y));
      return {x:left,y:top,width:rounded(Math.max(start.x,end.x)-left),height:rounded(Math.max(start.y,end.y)-top)};
    }
    target.onpointerdown=event=>{
      if (event.button!==0 || !event.isPrimary || start) return;
      event.preventDefault();
      target.setPointerCapture(event.pointerId);
      start={...point(event),id:event.pointerId,box:node(target,'div','field-box is-new')};
    };
    target.onpointermove=event=>{
      if (start?.id===event.pointerId) place(start.box,rectangle(point(event)));
    };
    target.onpointerup=event=>{
      if (start?.id!==event.pointerId) return;
      const end=point(event),rect=rectangle(end);
      start.box.remove();start=null;
      if (rect.width*target.clientWidth>=4 && rect.height*target.clientHeight>=4) add(rect);
      else {
        const index=spec.fields.findLastIndex(f=>f.page===viewPage && end.x>=f.x && end.x<=f.x+f.width &&
          end.y>=f.y && end.y<=f.y+f.height);
        if (index>=0) choose(index);
      }
    };
    target.onlostpointercapture=target.onpointercancel=event=>{
      if (start?.id===event.pointerId) {start.box.remove();start=null;}
    };
  }
  async function drawPreview() {
    if (!doc || !preview) return;
    render?.abort();
    const controller=render=new AbortController();
    clear(preview);
    board=null;
    const nav=node(preview,'div','field-nav');
    const turn=delta=>{
      viewPage+=delta;
      const next=spec.fields.findIndex(field=>field.page===viewPage);
      if (next>=0) {selected=next;showDetails();}
      drawPreview();
    };
    button(nav,'previous',()=>turn(-1),viewPage===1);
    const pageText=label('pageOf',{page:viewPage,count:pageCount});
    node(nav,'span','',pageText);
    button(nav,'next',()=>turn(1),viewPage===pageCount);
    const pending=node(preview,'p','help',label('wait'));
    let page;
    try {
      page=await doc.getPage(viewPage);
      if (controller!==render) return;
      const view=page.getViewport({scale:1});
      const scale=Math.min(1280/view.width,1800/view.height);
      if (!Number.isFinite(scale) || scale<=0) throw Error(label('failed'));
      const canvas=document.createElement('canvas');
      await paintFieldCanvas(page,canvas,{scale,signal:controller.signal});
      if (controller!==render) return;
      board=node(preview,'div','field-board');
      // Fit the page between the dialog header and actions by default. A
      // wider view helps with small print without changing normalized boxes.
      const fit='min(1024px, calc(max(280px, 90dvh - 214px) * '+(canvas.width/canvas.height)+'))';
      board.style.maxWidth=fit;
      const widthButton=button(nav,'fitWidth',()=>{
        const wide=widthButton.getAttribute('aria-pressed')!=='true';
        widthButton.setAttribute('aria-pressed',String(wide));
        board.style.maxWidth=wide?'1024px':fit;
      }).element;
      widthButton.setAttribute('aria-pressed','false');
      canvas.setAttribute('aria-label',pageText);
      board.append(canvas);
      bindDrawing(board);
      showBoxes();
    } catch (e) { if (controller===render) error(e); }
    finally { pending.remove(); page?.cleanup(); }
  }

  function release() {
    load?.abort();load=null;
    render?.abort();render=null;
    cancelTrial();
    doc?.destroy().catch(()=>{}); doc=null;
    bytes=null;
    pageCount=0;
    controls=preview=board=details=sampleBar=results=null;
    clear(host);
  }
  async function openSource() {
    const controller=load=new AbortController();
    status.textContent=label('wait');
    try {
      const file=await options.getFile?.();
      // File.bytes() is a function in modern browsers. A descriptor instead
      // supplies the bytes property. Keep the original PDF unmodified.
      const raw=file instanceof Blob?file:file?.bytes??file;
      if (controller!==load) return;
      if (!raw) {status.textContent=label('file');return;}
      if ((raw.size??raw.byteLength)>64*1024*1024) throw Error(label('failed'));
      const data=raw instanceof Blob?await raw.arrayBuffer():raw;
      if (controller!==load) return;
      bytes=new Uint8Array(data);
      if (spec.mode==='regions') {
        const opened=await openFieldPdf(bytes,controller.signal,getLanguage());
        if (controller!==load) {await opened.destroy();return;}
        doc=opened;
        pageCount=doc.numPages;
        viewPage=Math.min(pageCount,Math.max(1,spec.fields[selected]?.page||viewPage));
        resetMessage();
        showDetails();
        showSampleButton();
        await drawPreview();
      } else {
        showSampleButton();
        await sample();
      }
    } catch (e) {if (controller===load) error(e);}
  }
  function refresh() {
    if (disposed) return;
    release();
    spec=validate(options.getTemplate?.());
    if (spec.mode==='regions') draft=spec;
    if (selected>=spec.fields.length) selected=0;
    const top=node(host,'div','field-top');
    select(top,'mode',spec.mode,['acroform','regions'],changeMode);
    const toolbar=node(top,'div','field-actions');
    const picker=node(toolbar,'input');
    picker.hidden=true;
    picker.type='file';picker.accept='.json,application/json';
    picker.setAttribute('aria-label',label('import'));
    picker.onchange=async()=>{
      const file=picker.files[0];
      if (!file) return;
      picker.value='';
      try {
        if (file.size>262144) throw Error(label('bad'));
        const data=JSON.parse(await file.text());
        if (disposed || !host.contains(picker)) return;
        if (!data || data.mode==='regions' && !data.fields?.length) throw Error(label('bad'));
        commit(data);
        draft=null;selected=0;viewPage=1;
        refresh();
      } catch(e) {error(e instanceof SyntaxError?Error(label('bad')):e);}
    };
    button(toolbar,'import',()=>picker.click());
    button(toolbar,'export',()=>{
      if (spec.mode==='regions' && !spec.fields.length) {error(Error(label('noFields')));return;}
      saveTemplate(spec);
    });
    node(host,'p','help',label('preview'));
    if (spec.mode==='regions') {
      const settings=node(host,'div','field-top');
      select(settings,'ocr',spec.ocr,fieldOcr,ocr=>commit({...spec,ocr}));
      node(settings,'p','help',label('ocrHint'));
      node(host,'p','help',label('regionsHint'));
      preview=node(host,'div','field-preview');
      controls=node(host,'div','field-actions');
      button(controls,'add',()=>add());
      details=node(host,'div','field-details');
      showDetails();
    } else node(host,'p','help',label('acroHint'));
    sampleBar=node(host,'div','field-actions');
    status=node(host,'p','help');
    status.setAttribute('role','status');
    results=node(host,'div','field-output');
    showSampleButton();
    openSource();
  }
  refresh();
  return {refresh,destroy(){disposed=true;release();draft=null;host.classList.remove('field-editor');}};
}
