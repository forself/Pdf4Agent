import {getLanguage, setLanguage, mountComponent, destroyWithin, t} from './bricks-ui.js';
import {additionalSchemas} from './advanced-config.js';
import {runWorkflow, validatePlan} from './workflow.js';
import {createFieldEditor} from './field-editor.js';
import {getPersonalTerms, openPersonalDictionary, exportPersonalDictionary, importPersonalDictionary} from './personal-dictionary.js';
import {copy as w} from './studio-copy.js';

function el(parent,tag,cls,text) {
  const item=document.createElement(tag);
  if (cls) item.className=cls;
  if (text!=null) item.textContent=text;
  parent.append(item);
  return item;
}
function clear(host) {destroyWithin(host);host.replaceChildren();}
function button(host,id,text,onClick,{disabled=false,primary=false,aria=text}={}) {
  const item=mountComponent('BasicButton',host,{
    type:'custom',variant:'plain',showIcon:false,customLabel:text,disabled,onClick
  }).element;
  item.dataset.flow=id;
  item.title=aria;
  item.setAttribute('aria-label',aria);
  item.classList.add('flow-btn');
  if(primary)item.classList.add('flow-primary');
  return item;
}
function download(name,data,mime='application/json') {
  const link=document.createElement('a');
  link.download=name;
  link.href=URL.createObjectURL(new Blob([data],{type:mime}));
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
function select(host,id,title,value,items,change) {
  const group=el(host,'div','flow-field');
  el(group,'div','flow-title',title);
  const control=mountComponent('Dropdown',group,{width:'100%',clearable:false,value:String(value),
    items:items.map(([key,label])=>({value:String(key),label:label??w(key)})),onChange:next=>{if(next!=null&&next!=='')change(next);}});
  control.selector.dataset.flow=id;
  control.selector.setAttribute('aria-label',title);
}
function edit(host,id,title,initial,update,number=false) {
  const item=mountComponent(number?'NumberInput':'TextInput',el(host,'div','flow-field'),{
    label:title,value:initial,width:'100%',enableSecurity:false,
    ...(number?{min:1,max:1000,step:1,precision:0,preserveInvalidDraft:true,showButtons:true,onChange:update}:{maxLength:id==='keyword'?100:120})
  });
  item.input.dataset.flow=id;
  item.input.setAttribute('aria-label',title);
  item.input.addEventListener('input',()=>update(number?Number(item.input.value):item.input.value));
}
const defaults={
  ocr:()=>({type:'ocr',ocrMode:'print',language:'chi_tra',layout:'auto',smartCorrection:true}),
  split:()=>({type:'split',pages:1}),
  extract:()=>({type:'extract',format:'all',template:{version:1,mode:'acroform',fields:[]}}),
  rename:()=>({type:'rename',pattern:'{name}-{part}'}),
  folder:()=>({type:'folder',pattern:'{name}',keyword:'',otherwise:'Other'})
};
const localeItems=[['zh-TW','繁體中文'],['en','English'],['ja','日本語']];
const langItems=[['chi_tra','繁體中文'],['eng','English'],['jpn','日本語']];
const MiB=1048576;
const newSession=mode=>({mode,files:[],packs:{},selected:0,dirty:false,attempts:[],failed:[],
  steps:(mode==='forms'?['extract']:['split','rename','folder']).map(type=>defaults[type]())});

export function initStudio() {
  const sensitive=globalThis.Pdf4AgentPrivacy?.sensitive===true;
  const launch=document.getElementById('studioLaunch');
  const dialog=mountComponent('NativeDialog',document.body).element;
  dialog.classList.add('flow-dialog');
  dialog.id='flowDialog';dialog.setAttribute('aria-labelledby','flowTitle');
  let active, editor, controller, dragged, area, detail, nav, inputs, log, status, actions, progress, stale, attemptId=0;
  const sessions=new Map();
  function menu(){
    clear(launch);
    const lead=el(launch,'div','flow-lead');
    el(lead,'strong','',w('hub'));
    el(lead,'p','',w('intro'));
    const links=el(launch,'div','flow-actions');
    button(links,'new',w('create'),()=>open('batch'),{primary:true});
    button(links,'forms',w('forms'),()=>open('forms'));
    if(!sensitive)button(links,'terms',w('terms'),()=>openPersonalDictionary());
  }
  function open(mode){
    if(!sessions.has(mode))sessions.set(mode,newSession(mode));
    active=sessions.get(mode);
    dialog.showModal();
    render();
    dialog.querySelector('[data-flow="close"]').focus({preventScroll:true});
  }
  dialog.addEventListener('cancel',event=>{if(controller)event.preventDefault();});
  dialog.addEventListener('close',()=>{editor?.destroy();editor=null;clear(dialog);active=null;});
  window.addEventListener('app-language-changed',()=>{menu();if(dialog.open&&!controller)render();});
  window.addEventListener('beforeunload',event=>{
    if(controller||[...sessions.values()].some(s=>s.attempts.some(a=>a.output&&!a.saved))){
      event.preventDefault();event.returnValue='';
    }
  });
  function changed(){
    if(!active)return;
    active.dirty=true;
    if(stale)stale.hidden=!active.attempts.length;
  }
  function tell(message='',error=false){
    status.textContent=message;
    status.classList.toggle('flow-error',error);
  }
  function render(){
    editor?.destroy();editor=null;clear(dialog);
    const head=el(dialog,'div','flow-head');
    const title=el(head,'h2','',w(active.mode==='forms'?'forms':'hub'));
    title.id='flowTitle';
    const lang=el(head,'div','flow-language');
    select(lang,'locale',t('common.language'),getLanguage(),localeItems,setLanguage);
    button(head,'close','×',()=>dialog.close(),{aria:w('close')});
    area=el(dialog,'div','flow-scroll');
    const tools=el(area,'div','flow-actions flow-plans');
    const load=mountComponent('FileInput',tools,{accept:'.json,application/json'}).element;load.hidden=true;
    load.id='planInput'; load.onchange=()=>{const file=load.files[0];load.value='';if(file) void readPlan(file);};
    button(tools,'load',w(sensitive?'openPlan':'open'),()=>load.click());
    button(tools,'save',w('save'),()=>savePlan(false));
    if(!sensitive)button(tools,'profile',w('profile'),()=>savePlan(true));
    button(tools,'reset',w('reset'),()=>{
      if(active.attempts.some(a=>a.output&&!a.saved)&&!confirm(w('discard')))return;
      active=newSession(active.mode);sessions.set(active.mode,active);render();
    });
    el(area,'p','flow-tip',w('hint'));
    inputs=el(area,'section','flow-inputs');
    const layout=el(area,'div','flow-layout');
    nav=el(layout,'section','flow-panel flow-nav');
    detail=el(layout,'section','flow-panel flow-detail');
    log=el(area,'section','flow-log');
    el(area,'p','flow-tip',w('saved'));
    const foot=el(dialog,'div','flow-foot');
    const notices=el(foot,'div','flow-notices');
    status=el(notices,'span','',w('waiting'));status.id='flowStatus';status.setAttribute('role','status');
    progress=mountComponent('Progress',notices,{controlOnly:true,max:1}).element;progress.hidden=true;
    actions=el(foot,'div','flow-actions');
    renderFiles();renderSteps();renderResults();renderActions();
  }
  function renderActions(){
    clear(actions);
    if(controller){button(actions,'cancel',w('cancel'),()=>controller.abort());return;}
    if(active.attempts.length)button(actions,'results',w('show'),()=>log.scrollIntoView({block:'start'}));
    if(active.failed.length)button(actions,'retry',w('retry'),()=>execute(true));
    button(actions,'run',w('go'),()=>execute(false),{primary:true});
  }
  function renderFiles(){
    clear(inputs);
    const top=el(inputs,'div','flow-files');
    const label=el(top,'label','flow-drop');
    const picker=mountComponent('FileInput',label,{multiple:true,accept:'.pdf,application/pdf'}).element;
    picker.id='flowFiles';picker.setAttribute('aria-label',w('inputs'));
    el(label,'strong','','＋ '+w('pick'));
    const total=active.files.reduce((sum,file)=>sum+file.size,0);
    const size=total<MiB?Math.ceil(total/1024)+' KiB':(total/MiB).toFixed(2)+' MiB';
    el(top,'span','flow-tip',active.files.length?active.files.length+' PDF · '+size:w('limit'));
    function assign(files){
      active.files=files;active.failed=[];changed();renderFiles();editor?.refresh();renderActions();
    }
    function add(items){
      const next=[...active.files,...items];
      if(!items.length)return;
      if(next.length>100 || next.some(f=>!f.size||f.size>64*MiB||!/[.]pdf$/i.test(f.name))||next.reduce((n,f)=>n+f.size,0)>128*MiB){
        tell(w('limit'),true);picker.value='';return;
      }
      tell();assign(next);
    }
    picker.onchange=()=>add([...picker.files]);
    label.ondragover=e=>e.preventDefault();
    label.ondrop=e=>{e.preventDefault();add([...e.dataTransfer.files]);};
    if(!active.files.length)return;
    button(top,'clear',w('clear'),()=>assign([]));
    const list=el(inputs,'div','flow-file-list');
    active.files.forEach((file,index)=>{
      const chip=el(list,'div','flow-chip');
      el(chip,'span','',(index+1)+'. '+file.name);
      button(chip,'remove-file','×',()=>assign(active.files.filter((_,i)=>i!==index)),{aria:w('remove')+' '+file.name});
    });
  }
  function renderSteps(){
    editor?.destroy();editor=null;clear(nav);clear(detail);
    const steps=active.steps;
    el(nav,'h3','',w('order'));el(nav,'p','flow-tip',w('drag'));
    function focusStep(index,dirty=false,scroll=false){
      active.selected=index;if(dirty)changed();
      renderSteps();
      if(scroll && matchMedia('(max-width:760px)').matches)detail.scrollIntoView({block:'start'});
    }
    function move(from,to){
      if(from===to||!Number.isInteger(from)||from<0||from>=steps.length||to<0||to>=steps.length)return;
      steps.splice(to,0,...steps.splice(from,1));focusStep(to,true);
    }
    steps.forEach(({type},i)=>{
      const row=el(nav,'div','flow-row'+(i===active.selected?' chosen':''));
      row.dataset.step=type;row.draggable=true;
      row.ondragstart=e=>{dragged=i;e.dataTransfer.setData('text/plain',type);e.dataTransfer.effectAllowed='move';};
      row.ondragover=e=>{if(Number.isInteger(dragged)){e.preventDefault();row.classList.add('flow-target');}};
      row.ondragleave=()=>row.classList.remove('flow-target');
      row.ondrop=e=>{e.preventDefault();move(dragged,i);dragged=null;};
      row.ondragend=()=>{dragged=null;};
      button(row,'step',String(i+1).padStart(2,'0')+'   '+w(type),()=>focusStep(i,false,true)).setAttribute('aria-pressed',String(i===active.selected));
      for(const [id,icon,delta] of [['up','↑',-1],['down','↓',1]]){
        button(row,id,icon,()=>move(i,i+delta),{aria:w(id)+' '+w(type),disabled:!steps[i+delta]});
      }
      button(row,'remove','×',()=>{steps.splice(i,1);focusStep(Math.min(active.selected,steps.length-1),true);},
        {aria:w('remove')+' '+w(type),disabled:steps.length===1});
    });
    el(nav,'div','flow-archive','↳ '+w('zip'));
    const available=Object.keys(defaults).filter(type=>steps.every(s=>s.type!==type));
    if(available.length){
      el(nav,'div','flow-title',w('add'));
      const add=el(nav,'div','flow-actions');
      for(const type of available)button(add,'add-'+type,'＋ '+w(type),()=>{
        const index=type==='ocr'||type==='extract'?0:steps.length;
        steps.splice(index,0,defaults[type]());focusStep(index,true,true);
      });
    }
    function checkOrder(){
      nav.querySelector('.flow-caution')?.remove();
      const acro=steps.findIndex(s=>s.type==='extract'&&s.template.mode==='acroform');
      if(acro>0&&steps.slice(0,acro).some(s=>['ocr','split'].includes(s.type)))el(nav,'p','flow-caution',w('acroFirst'));
    }
    checkOrder();
    const step=steps[active.selected];
    const heading=el(detail,'div','flow-heading');
    el(heading,'span','flow-id',String(active.selected+1).padStart(2,'0'));
    el(heading,'h3','',w(step.type));
    const update=(key,refresh=false)=>value=>{step[key]=value;changed();if(refresh)renderSteps();};
    const group=el(detail,'div','flow-settings');
    if(step.type==='ocr'){
      select(group,'mode',w('source'),step.ocrMode,[['print'],['handwriting'],['glm','GLM-OCR']],mode=>{
        delete step.scale;update('ocrMode',true)(mode);
      });
      select(group,'scale',w('scale'),step.scale??'auto',[['auto'],...[1,1.5,2,3].map(n=>[n,n*72+' dpi'])],
        value=>{if(value==='auto')delete step.scale;else step.scale=Number(value);changed();});
      if(step.ocrMode==='print'){
        select(group,'language',w('lang'),step.language,langItems,update('language'));
        select(group,'layout',w('layout'),step.layout,[['auto'],['block'],['line']],update('layout'));
      }else{
        const glm=step.ocrMode==='glm', key=glm?'glmPack':'handwritingPack';
        const config=additionalSchemas.ocr.find(item=>item.name===key);
        if(glm)el(detail,'p','flow-caution',t(config.warningKey));
        const picker=el(detail,'label','flow-drop');
        el(picker,'strong','',w('pack'));
        const file=mountComponent('FileInput',picker,{accept:'.zip,application/zip'}).element;file.id='flowPack';
        const packLabel=el(detail,'p','flow-tip',active.packs[key]?.name||'');
        file.onchange=()=>{if(file.files.length){active.packs[key]=file.files[0];packLabel.textContent=file.files[0].name;changed();}};
        if(!sensitive){
          const link=el(detail,'a','flow-link',t(config.download.labelKey));
          link.href=config.download.href;link.target='_blank';link.rel='noopener noreferrer';
        }
        if(!glm)mountComponent('Checkbox',el(detail,'div','flow-field'),{
          label:w('smart'),checked:step.smartCorrection,onChange:update('smartCorrection')});
      }
    }else if(step.type==='split'){
      const by='pages' in step?'pages':'keyword';
      select(group,'by',w('by'),by,[['pages'],['keyword']],value=>{
        delete step[by];update(value,true)(value==='pages'?1:'');
      });
      edit(group,by,w(by),step[by],update(by),by==='pages');
      if(by==='keyword')el(detail,'p','flow-tip',w('section'));
    }else if(step.type==='extract'){
      select(group,'format',w('format'),step.format,[['all'],['json','JSON'],['csv','CSV'],['xlsx','Excel (.xlsx)']],update('format'));
      const session=active;
      editor=createFieldEditor(el(detail,'div','flow-fields'),{
        getFile:()=>session.files[0],getTemplate:()=>step.template,
        onChange:template=>{if(session===active){step.template=template;checkOrder();changed();}}
      });
    }else{
      const folder=step.type==='folder';
      edit(detail,'pattern',w(folder?'folderName':'name'),step.pattern,update('pattern'));
      el(detail,'p','flow-tip',w('tokens'));
      if(folder){
        edit(detail,'keyword',w('match'),step.keyword,update('keyword'));
        edit(detail,'otherwise',w('other'),step.otherwise,update('otherwise'));
      }
    }
  }
  function currentPlan(){return validatePlan({version:1,steps:active.steps},getLanguage());}
  async function savePlan(withDictionary){
    try{
      const plan=currentPlan();
      if(withDictionary&&!confirm(w('private')))return;
      const data=withDictionary?{version:1,kind:'pdf4agent-profile',plan,dictionary:await exportPersonalDictionary()}:plan;
      const json=JSON.stringify(data,null,2);
      if(new Blob([json]).size>4*MiB)throw Error(w('invalid'));
      download(withDictionary?'Pdf4Agent-profile.json':'Pdf4Agent-workflow.json',json);
      tell();
    }catch(error){tell(error.message,true);}
  }
  async function readPlan(file){
    const session=active;
    try{
      if(file.size>4*MiB)throw Error(w('invalid'));
      const data=JSON.parse(await file.text());
      if(session!==active||controller)return;
      const profile=data?.kind==='pdf4agent-profile';
      if(profile&&sensitive)throw Error(w('planOnly'));
      if(profile&&(data.version!==1||!data.dictionary||Object.keys(data).some(k=>!['version','kind','plan','dictionary'].includes(k))))throw Error(w('invalid'));
      const plan=validatePlan(profile?data.plan:data,getLanguage());
      if(profile&&!await importPersonalDictionary(data.dictionary))return;
      if(session!==active||controller)return;
      active.steps=plan.steps;active.selected=0;active.packs={};
      changed();renderSteps();tell(w('ready'));
    }catch(error){if(active===session)tell(error instanceof SyntaxError?w('invalid'):error.message,true);}
  }
  function renderResults(){
    clear(log);
    stale=el(log,'p','flow-caution',w('previous'));
    stale.hidden=!active.dirty||!active.attempts.length;
    if(!active.attempts.length)return;
    for(const a of active.attempts.slice().reverse()){
      const panel=el(log,'article','flow-panel');
      const head=el(panel,'div','flow-heading');
      el(head,'h3','',w('result')+' · '+w('done')+' '+(a.count-a.errors.length)+' / '+a.count);
      if(a.output)button(head,'download',w('download'),()=>{
        download('Pdf4Agent-'+a.id+'.zip',a.output.bytes,'application/zip');a.saved=true;
      },{primary:true});
      for(const error of a.errors)el(panel,'p','flow-error',error.name+' · '+error.message);
      for(const warning of a.warnings)el(panel,'p','flow-caution',warning);
      if(a.entries.length){
        const summary=mountComponent('Disclosure',panel,{summary:w('archive')+' · '+a.entries.length,open:true}).element;
        summary.classList.add('flow-info');
        el(summary,'pre','flow-entries',a.entries.join('\n'));
      }
      if(a.rows.length){
        const box=el(panel,'div','flow-table');
        const table=el(box,'table');
        const columns=[...new Set(a.rows.flatMap(Object.keys))];
        const header=el(el(table,'thead'),'tr');
        for(const key of columns)el(header,'th','',key);
        const body=el(table,'tbody');
        for(const row of a.rows.slice(0,50)){
          const tr=el(body,'tr');
          for(const key of columns)el(tr,'td','',Object.hasOwn(row,key)?String(row[key]??''):'').dataset.column=key;
        }
        if(a.rows.length>50)el(panel,'p','flow-tip','1–50 / '+a.rows.length);
      }
      if(!a.previews.length)continue;
      el(panel,'h4','',w('preview'));
      const host=el(panel,'div','flow-preview');
      for(const p of a.previews){
        const section=mountComponent('Disclosure',host,{summary:p.name+' · '+(p.step+1)+' '+w(p.type)}).element;
        section.classList.add('flow-info');
        section.dataset.preview=p.type;
        section.ontoggle=async()=>{
          if(!section.open||section.childElementCount>1)return;
          el(section,'pre','flow-entries',[p.paths.join('\n'),p.text,p.rows].filter(Boolean).join('\n\n'));
          if(!p.bytes)return;
          button(section,'step-download',w('stepFile'),()=>download('preview-'+(p.step+1)+'.pdf',p.bytes,'application/pdf'));
          try{
            const info=await PDFTools.inspectPDF(p.bytes.slice());
            const size=info.pages?.[0];
            const scale=size?Math.min(1,720/Math.max(size.width,size.height)):0.45;
            const {url}=await PDFTools.thumbnail(p.bytes.slice(),0,scale);
            if(section.isConnected){const image=el(section,'img');image.alt=p.name;image.src=url;}
          }catch{ /* The step text and downloadable PDF remain available. */ }
        };
      }
    }
  }
  async function execute(retry){
    if(controller)return;
    const session=active;
    if(!session.files.length){tell(w('missing'),true);return;}
    let plan;
    try{plan=currentPlan();}catch(error){tell(error.message,true);return;}
    const ocr=plan.steps.find(s=>s.type==='ocr');
    const packKey=ocr?.ocrMode==='handwriting'?'handwritingPack':ocr?.ocrMode==='glm'?'glmPack':null;
    if(packKey&&!session.packs[packKey]){
      session.selected=plan.steps.indexOf(ocr);renderSteps();tell(w('pack'),true);detail.scrollIntoView({block:'start'});return;
    }
    if(!retry&&session.attempts.some(a=>a.output&&!a.saved)&&!confirm(w('rerun')))return;
    const indices=retry?session.failed.slice():session.files.map((_,i)=>i);
    const previews=[];
    let remaining=48*MiB;
    controller=new AbortController();
    const signal=controller.signal;
    area.inert=true;dialog.firstElementChild.inert=true;
    renderActions();progress.hidden=false;progress.value=0;tell();
    try{
      const result=await runWorkflow({plan,signal,locale:getLanguage(),sourceIndices:indices,
        files:indices.map(i=>({name:session.files[i].name,bytes:session.files[i]})),
        ...(packKey?{[packKey]:session.packs[packKey]}:{}),
        ...(!sensitive&&ocr?.ocrMode==='handwriting'&&ocr.smartCorrection?{personalTerms:await getPersonalTerms()}:{}),
        onProgress:item=>{
          progress.value=item.progress;
          tell([Math.floor(100*item.progress)+'%',item.name,w(item.type),item.message].filter(Boolean).join(' · '));
        },
        onPreview:({name,type,step,paths,text,bytes,rows})=>{
          const keep=bytes?.length<=remaining;
          if(keep)remaining-=bytes.length;
          previews.push({name,type,step,paths,text:text?.slice(0,4000),bytes:keep?bytes:undefined,
            rows:rows?.length?JSON.stringify(rows.slice(0,5),null,2).slice(0,4000):''});
        }
      });
      signal.throwIfAborted();
      if(!retry)session.attempts=[];
      const {errors,entries,rows,warnings,outputs}=result;
      session.failed=errors.map(e=>indices[e.index]);session.dirty=false;
      session.attempts.push({id:++attemptId,count:indices.length,errors,entries,rows,warnings,previews,output:outputs[0]});
      renderResults();
      tell(w('done')+' · '+(indices.length-errors.length)+' / '+indices.length,Boolean(errors.length));
      log.scrollIntoView({block:'start'});
    }catch(error){
      tell(signal.aborted?w('cancelled'):error.message,!signal.aborted);
    }finally{
      area.inert=false;dialog.firstElementChild.inert=false;controller=null;
      progress.hidden=true;renderActions();
    }
  }
  menu();
}
