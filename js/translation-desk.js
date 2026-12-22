import {t,mountComponent,destroyWithin,setDisabled} from './bricks-ui.js';
import {projectControls,protectionMarkup,projectProtection} from './translation-protection.js';
import {upsertEntry,suggestEntries,planEntry,planMemories,applyPlan,encodeLibrary,decodeLibrary,
  mergeLibrary,libraryLimit} from './translation-memory.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);
const short=value=>value.length>96?value.slice(0,95)+'…':value;
const scopes={scopeBlock:'current',scopePage:'page',scopeAll:'document'};
const hasText=s=>!!(s.file||s.library.length||s.pages.some(p=>p.source||p.translation));
const comparable=(a,b)=>a.kind===b.kind&&a.from===b.from&&a.to===b.to&&
  (a.kind==='memory'?a.source===b.source:a.source.toLowerCase()===b.source.toLowerCase());

export function projectMarkup(btn){
  const field=(id,key)=>`<div><label for="mtTerm${id}" data-i18n="trans.${key}"></label><div id="mtField${id}"></div></div>`;
  return `<div id="mtProjectBar">
    <div class="mt-actions">${btn('openProject')}${btn('saveProject')}${btn('library')}<span id="mtLibraryCount"></span></div>
    <bdi id="mtProjectName" translate="no" data-user-content></bdi>
    ${projectControls(btn)}
    <small id="mtProjectNote"></small>
    <b4a-slot component="FileInput" id="mtProject" hidden accept=".p4a,application/zip"></b4a-slot>
  </div>
  ${protectionMarkup(btn)}
  <section id="mtReplace" hidden aria-labelledby="mtReplaceLabel">
    <h3 id="mtReplaceLabel" data-i18n="trans.replaceTitle"></h3>
    <p id="mtReplaceName" data-user-content></p><p data-i18n="trans.replaceHelp"></p>
    <div class="mt-actions">${btn('cancelProject')}${btn('replaceProject')}</div>
  </section>
  <section id="mtLibrary" aria-labelledby="mtLibraryTitle" hidden>
    <div class="mt-row"><h3 id="mtLibraryTitle" data-i18n="trans.libraryTitle"></h3>${btn('closeLibrary')}</div>
    <p id="mtLibraryRoute"></p>
    <div id="mtLibraryWorkspace">
      <section id="mtShelf">
        <div class="mt-actions">${btn('libraryImport')}${btn('libraryExport')}</div>
        <b4a-slot component="FileInput" id="mtLibraryFile" hidden accept=".json,application/json"></b4a-slot>
        <small data-i18n="trans.libraryNote"></small>
        <div id="mtFilter"></div><div id="mtEntries"></div>
        ${btn('moreEntries')}
      </section>
      <section id="mtTermEditor">
        <div class="mt-actions">${btn('addTerm')}${btn('addMemory')}</div>
        <small id="mtEntryHint"></small>
        <div class="mt-fields">${field('Source','termSource')}${field('Target','newTarget')}${field('Previous','oldTarget')}</div>
        <div class="mt-actions">${btn('storeEntry')}${btn('deleteEntry')}${btn('undoDelete')}</div>
        <section id="mtBatch">
          <h4 data-i18n="trans.applyScope"></h4>
          <div class="mt-actions">${btn('scopeBlock')}${btn('scopePage')}${btn('scopeAll')}</div>
          <div id="mtIncludeEdited"></div>
          <div class="mt-actions">${btn('previewMatches')}${btn('previewMemory')}${btn('undoMatches')}</div>
          <p id="mtMatchCount" role="status"></p>
          <small id="mtSkip"></small>
          <div id="mtMatches"></div><div class="mt-actions">${btn('moreMatches')}${btn('applyMatches')}</div>
        </section>
      </section>
    </div>
  </section>`;
}

function textElement(tag,text){
  const el=document.createElement(tag);el.textContent=text;return el;
}
function excerpt(host,text){
  const el=textElement('bdi',short(text));
  el.setAttribute('translate','no');el.dataset.userContent='';
  host.append(el);
}

export function projectDesk(s,{command,work,page,current,dialog,refresh,status,download,names}){
  let pending=null,library=false,fields,kind='term',scope='current',selected=null;
  let undo=null,deleted=null,plan=null,matches=0,shown=0,filtered=[],last=null;
  const here=()=>current(s);
  const route=()=>({from:s.from,to:s.to});
  const sameRoute=e=>e.from===s.from&&e.to===s.to;
  const on=(key,checked)=>command(key).setAttribute('aria-pressed',String(checked));
  const go=id=>$(id).scrollIntoView({block:'nearest',behavior:'instant'});
  const memory=(source,target)=>upsertEntry(s.library,{...route(),kind:'memory',source,target});
  function clearPlan(){
    plan=null;matches=0;
    destroyWithin($('Matches'));$('Matches').replaceChildren();$('MatchCount').textContent=$('Skip').textContent='';
    command('applyMatches').hidden=command('moreMatches').hidden=true;
  }
  function clearLibraryView(){
    clearPlan();
    destroyWithin($('Entries'));$('Entries').replaceChildren();filtered=[];shown=0;
    if(fields){
      for(const key of ['Source','Target','Previous','filter'])fields[key].setValue('');
      fields.include.setChecked(false);
    }
    deleted=selected=null;
  }
  function invalidate(clearHistory=true){
    undo=null;if(clearHistory)s.history=[];
    last=null;
  }
  function snapshot(){
    const index=s.pdf&&s.preserve?s.pdf.index:s.index;
    return {...route(),pages:s.pages,index,block:index===s.index?s.block:0,
      translated:s.translated,preserve:s.preserve,original:s.original,file:s.file,other:s.other,
      history:s.history,library:s.library,ocrEnabled:s.ocr.isChecked(),bilingual:s.bilingual.isChecked()};
  }
  function accept(project,name){
    pending=project;$('ReplaceName').textContent=name;
    if(hasText(s)){status('');dialog.scrollTop=0;}
    else restore();
  }
  const vault=projectProtection(s,{dialog,command,work,refresh,status,snapshot,hasContent:()=>hasText(s),accept});
  function save(){
    return work(async(signal,progress)=>{
      const file=await vault.save(signal,progress);
      signal.throwIfAborted();
      if(s.file&&!vault.protected()&&!globalThis.Pdf4AgentPrivacy?.sensitive){
        const title=s.file.name.replace(/\.pdf$/i,'').replace(/[^\p{L}\p{N}\p{M} _-]/gu,'_').trim().slice(0,64);
        if(title)file.name=title+'-'+s.from+'-'+s.to+'.p4a';
      }
      download(file);status('projectSaved');
    });
  }
  function restore(){
    const project=pending,data=project.data;
    pending=null;
    clearLibraryView();last=undo=null;
    s.editor.reset();
    const {from,to,pages,index,block,preserve,translated,file,original,other,history,library:entries}=data;
    Object.assign(s,{from,to,pages,index,block,preserve,translated,file,original,other,library:entries,history:history||[],pdf:null});
    s.fromSelect.setValue(from);s.toSelect.setValue(to);
    s.ocr.setChecked(data.ocrEnabled);s.bilingual.setChecked(data.bilingual);
    s.layout.setChecked(preserve);vault.adopt(project);
    $('ReplaceName').textContent='';$('PageImage').removeAttribute('src');
    page();dialog.scrollTop=0;status(s.pack?'projectReady':'projectNoModel');
  }
  $('Project').onchange=e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file||pending||library||s.pdf)return;
    vault.openFile(file);
  };
  $('LibraryFile').onchange=e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file||!library)return;
    work(async signal=>{
      if(file.size>libraryLimit)throw Error('library');
      const text=await file.text();signal.throwIfAborted();
      const merged=mergeLibrary(s.library,decodeLibrary(text));
      s.library=merged.library;deleted=null;
      if(selected)selected=s.library.find(e=>comparable(e,selected))||null;
      fields.filter.setValue('');listEntries();
      status('imported',{n:merged.added,k:merged.conflicts});
    });
  };
  function init(){
    if(fields)return;
    fields={};
    for(const id of ['Source','Previous','Target']){
      const f=fields[id]=mountComponent('TextArea',$('Field'+id),{rows:2,sizing:'fixed',sizingToggle:false,
        onInput:()=>{clearPlan();status('');}});
      f.textarea.id='mtTerm'+id;f.textarea.setAttribute('translate','no');f.textarea.dataset.userContent='';
      f.textarea.autocomplete='off';f.textarea.spellcheck=false;
    }
    fields.include=mountComponent('Checkbox',$('IncludeEdited'),{label:w('includeEdited'),onChange:clearPlan});
    fields.filter=mountComponent('TextInput',$('Filter'),{width:'100%',placeholder:w('findEntry'),onChange:()=>listEntries()});
    fields.filter.input.setAttribute('aria-label',w('findEntry'));fields.filter.input.autocomplete='off';
  }
  function addButton(host,entry,which){
    const button=mountComponent('BasicButton',host,{type:'custom',variant:'plain',showIcon:false,customLabel:' '}).element;
    button.dataset.entry=entry.kind;
    button.replaceChildren(textElement('span',w(entry.kind==='term'?'term':'memory')));
    excerpt(button,entry.source+' → '+entry.target);
    button.setAttribute('aria-label',button.textContent);
    button.addEventListener('click',()=>{
      if(s.controller)return;
      if(which==='suggestion')openLibrary(entry);
      else {fill(entry);go('TermEditor');}
    });
  }
  function listEntries(more=false){
    if(!more){
      const q=fields.filter.input.value.trim().toLowerCase();
      filtered=s.library.filter(e=>sameRoute(e)&&(!q||[e.source,e.target,e.previous].some(v=>v?.toLowerCase().includes(q)))).reverse();
      destroyWithin($('Entries'));$('Entries').replaceChildren();shown=0;
      if(!filtered.length)$('Entries').append(textElement('small',w(q?'noMatches':'noEntries')));
    }
    const end=Math.min(filtered.length,shown+24);
    for(;shown<end;shown++)addButton($('Entries'),filtered[shown],'list');
    command('moreEntries').hidden=shown>=filtered.length;
    command('previewMemory').hidden=!s.library.some(e=>e.kind==='memory'&&sameRoute(e));
    $('LibraryRoute').textContent=names[s.from]+' → '+names[s.to]+' · '+w('entries',{n:s.library.filter(sameRoute).length,k:s.library.length});
    setDisabled(command('libraryExport'),!s.library.length||!!s.controller);
  }
  function selectScope(key){
    scope=scopes[key];
    for(const k of Object.keys(scopes))on(k,k===key);
    clearPlan();
  }
  function fill(entry){
    clearPlan();status('');
    kind=entry.kind;selected=s.library.find(e=>comparable(e,entry))||null;
    for(const id of ['Source','Previous','Target'])fields[id].setValue(entry[id.toLowerCase()]||'');
    $('FieldPrevious').parentElement.hidden=kind==='memory';
    $('EntryHint').textContent=w(kind==='term'?'termHint':'memoryHint');
    on('addTerm',kind==='term');on('addMemory',kind==='memory');
    command('deleteEntry').hidden=!selected;command('undoDelete').hidden=!deleted;
    fields.include.setChecked(false);selectScope('scopeBlock');
    command('undoMatches').hidden=!undo;
  }
  function openLibrary(entry){
    library=true;init();
    fields.filter.setValue('');listEntries();
    fill(entry||{kind:'term'});
    refresh();dialog.scrollTop=0;
    if(entry)go('TermEditor');
  }
  function closeLibrary(){
    library=false;clearLibraryView();page();dialog.scrollTop=0;status('');
  }
  function entryData(){
    const e={...route(),kind,source:fields.Source.textarea.value.trim(),target:fields.Target.textarea.value.trim()};
    if(kind==='term'&&fields.Previous.textarea.value.trim())e.previous=fields.Previous.textarea.value.trim();
    return e;
  }
  function storeEntry(){
    const entry=entryData();
    s.library=upsertEntry(s.library,entry);
    fields.filter.setValue('');listEntries();fill(entry);status('stored');
  }
  function moreMatches(){
    const end=Math.min(matches+24,plan.changes.length);
    for(;matches<end;matches++){
      const {page,index,before,after}=plan.changes[matches];
      const row=document.createElement('div');row.dataset.match=matches;
      row.append(textElement('strong',s.preserve?w('regionPage',{i:page+1,j:index+1}):w('page',{i:page+1,n:s.pages.length})));
      if(before.length+after.length<=92)excerpt(row,(before||'—')+' → '+after);
      else{
        let offset=0;
        while(offset<before.length&&before[offset]===after[offset])offset++;
        const context=text=>(offset>20?'…':'')+text.slice(Math.max(0,offset-20),offset+32)+(text.length>offset+32?'…':'');
        const box=mountComponent('Disclosure',row,{summary:(context(before)||'—')+' → '+context(after)}).element;
        box.setAttribute('translate','no');box.dataset.userContent='';
        // Expand full texts only on request so reviewing many long pages stays cheap.
        box.addEventListener('toggle',()=>{
          if(box.open&&box.childElementCount===1)box.append(textElement('p',before||'—'),textElement('p',after));
        });
      }
      $('Matches').append(row);
    }
    command('moreMatches').hidden=matches>=plan.changes.length;
  }
  function preview(all=false){
    clearPlan();status('');
    const options={...route(),bilingual:s.bilingual.isChecked(),includeEdited:fields.include.isChecked()};
    if(all){
      selectScope('scopeAll');
      plan=planMemories(s.pages,s.library,options);
    }else plan=planEntry(s.pages,entryData(),{...options,scope,page:s.index,index:s.block});
    const {changes,skipped}=plan;
    $('MatchCount').textContent=w(all?'memoryCount':'matchCount',{n:changes.length});
    $('Skip').textContent=Object.entries(skipped).filter(([,n])=>n).map(([k,n])=>w('skip_'+k,{n})).join(' · ');
    moreMatches();command('applyMatches').hidden=!changes.length;
    go('MatchCount');
  }
  function apply(){
    if(!plan?.changes.length)return;
    const n=plan.changes.length;
    const pages=applyPlan(s.pages,plan);
    undo={pages:s.pages,history:s.history,translated:s.translated};
    s.pages=pages;s.history=[];
    const blocks=s.preserve?pages.flatMap(p=>p.blocks):pages;
    s.translated=s.translated||blocks.every(b=>b.keep||!b.source.trim()||b.translation!==undefined);
    clearPlan();page();status('batchDone',{n});
  }
  function suggestions(){
    const host=$('Suggestions'),p=here();
    if(last&&last.p===p&&last.source===p?.source&&last.from===s.from&&last.to===s.to&&last.library===s.library)return;
    last={p,source:p?.source,library:s.library,...route()};
    destroyWithin(host);host.replaceChildren();
    const entries=p?.source&&s.library.length?suggestEntries(s.library,{...route(),source:p.source}):[];
    host.hidden=!entries.length;
    if(entries.length){
      host.append(textElement('small',w('suggested',{n:entries.length})));
      for(const entry of entries.slice(0,5))addButton(host,entry,'suggestion');
    }
  }
  function update(){
    const busy=!!s.controller,locked=!!s.editor.locked();
    const editing=!!pending||library||vault.visible();
    $('Replace').hidden=!pending;$('Library').hidden=!library;
    $('ProjectBar').hidden=editing||locked;
    command('openProject').hidden=command('library').hidden=!!s.pdf;
    setDisabled(command('saveProject'),busy||!hasText(s));
    $('ProjectName').textContent=s.file?.name||'';
    $('LibraryCount').textContent=s.library.length?w('libraryCount',{n:s.library.length}):'';
    const item=here();
    command('remember').hidden=!s.translated||item?.keep||!item?.source?.trim()||!item?.translation?.trim();
    // A restored translation can be previewed before the optional model
    // is loaded. Keep that action reachable on a small screen.
    const direct=!s.pack&&s.translated;
    const preview=command('preview'),host=direct?dialog.querySelector('footer'):$('Exports');
    if(preview.parentNode!==host)host.append(preview);
    preview.hidden=direct&&(editing||busy||!!s.pdf);
    if(direct)command('run').hidden=true;
    if(editing){
      $('Edit').hidden=true;command('run').hidden=true;
    }
    if(library){
      command('undoMatches').hidden=!undo;command('undoDelete').hidden=!deleted;
      setDisabled(command('libraryExport'),busy||!s.library.length);
      for(const id of ['Source','Target','Previous'])fields[id].setReadonly(busy);
      fields.include.setDisabled(busy);
    }else if(!editing&&!s.pdf)suggestions();
    vault.update();
  }
  function action(k,element){
    if(vault.action(k,element))return true;
    try{
      switch(k){
        case 'saveProject':save();break;
        case 'openProject':$('Project').click();break;
        case 'replaceProject':if(pending)restore();break;
        case 'cancelProject':pending=null;$('ReplaceName').textContent='';status('');refresh();break;
        case 'library':openLibrary();break;
        case 'closeLibrary':closeLibrary();break;
        case 'remember':
          s.library=memory(here().source,here().translation);refresh();status('stored');break;
        case 'libraryExport':
          download({bytes:new TextEncoder().encode(encodeLibrary(s.library)),name:'Pdf4Agent-library.json',mime:'application/json'});
          status('librarySaved');break;
        case 'libraryImport':$('LibraryFile').click();break;
        case 'addTerm':fill({kind:'term'});break;
        case 'addMemory':fill({...route(),kind:'memory',source:here()?.source,target:here()?.translation});break;
        case 'moreEntries':listEntries(true);break;
        case 'storeEntry':storeEntry();break;
        case 'deleteEntry':
          if(selected){deleted=selected;s.library=s.library.filter(e=>!comparable(e,selected));listEntries();fill({kind});status('removedEntry');}
          break;
        case 'undoDelete':
          if(deleted){const entry=deleted;deleted=null;s.library=upsertEntry(s.library,entry);listEntries();fill(entry);status('restored');}
          break;
        case 'scopeBlock':case 'scopePage':case 'scopeAll':selectScope(k);break;
        case 'previewMatches':preview();break;
        case 'previewMemory':preview(true);break;
        case 'moreMatches':if(plan)moreMatches();break;
        case 'applyMatches':apply();break;
        case 'undoMatches':
          if(undo){Object.assign(s,undo);undo=null;clearPlan();page();status('restored');}
          break;
        default:return false;
      }
    }catch(e){
      status(e.message==='stale'?'stalePlan':'invalidEntry',{},true);
    }
    vault.watch();
    return true;
  }
  function escape(){
    if(s.controller)return vault.committing();
    if(vault.escape())return true;
    if(pending)return action('cancelProject');
    if(library)return action('closeLibrary');
    return false;
  }
  return {action,refresh:update,escape,invalidate,memory,vault};
}
