import {mountComponent, destroyWithin, setDisabled, notify} from './bricks-ui.js';
import {personalLabel as l} from './personal-copy.js';
import {confirmCopy,withLibrary,libraryLabel as k} from './knowledge-bridge.js';
import {readPersonalState, exportPersonalDictionary, replacePersonalEntries, setPersonalEnabled, removePersonalEntry,
  confirmPersonalEntry, compatiblePersonalEntries, appendPersonalEntries, validateDictionary, fileLimit, isTermCharacter, entryLimit} from './personal-state.js';
export {exportPersonalDictionary, getPersonalTerms} from './personal-state.js';

const el = (tag,host,cls,text) => {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  if (text != null) item.textContent = text;
  host.append(item);
  return item;
};
const block = (host,cls) => el('div',host,cls);
const note = (host,key) => el('p',host,'personal-note',l(key));
const reset = box => { destroyWithin(box); box.replaceChildren(); };
function button(host,label,id,onClick,variant='secondary') {
  const {element} = mountComponent('BasicButton',host,{type:'custom',variant,customLabel:label,showIcon:false,onClick});
  if (id) element.id = id;
  element.type = 'button';
  return element;
}
function field(host,key,id,length,value='') {
  const {element,input} = mountComponent('TextInput',host,{label:l(key),value,maxLength:length*2,
    width:'100%',enableSecurity:false,autocomplete:'off'});
  input.id = id; input.autocomplete = 'off'; input.spellcheck = false;
  element.querySelector('label').htmlFor = id;
  return input;
}
function check(host,key,id,checked,onChange) {
  const component = mountComponent('Checkbox',host,{label:l(key),checked,onChange});
  component.input.id = id;
  return component;
}
function modal(id,title) {
  const root = mountComponent('NativeDialog',document.body).element;
  root.classList.add('personal-dialog');
  root.id = id;
  const header=block(root,'personal-row');
  const heading=el('h2',header,'',l(title));
  heading.id = id+'Title'; root.setAttribute('aria-labelledby',heading.id);
  button(header,l('close'),id+'Close',()=>root.close());
  const closed = new Promise(resolve=>root.addEventListener('close',()=>{
    destroyWithin(root,true); resolve();
  },{once:true}));
  return {root,closed};
}
function notice(host) {
  const output=el('p',host,'personal-note');
  output.setAttribute('role','status');
  return (key,isError=false,text='') => {
    output.classList.toggle('personal-warning',isError);
    output.textContent = key ? l(key) : text;
  };
}
function download(data) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
  const link=el('a',document.body); link.href=url; link.download='Pdf4Agent-dictionary.json';
  link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export async function importPersonalDictionary(data) {
  if (globalThis.Pdf4AgentPrivacy?.sensitive) return false;
  const {entries} = validateDictionary(data);
  if (!window.confirm(l('replacePrompt',{count:entries.length}))) return false;
  const result=await replacePersonalEntries(entries);
  if (!result.persistent) notify(l('volatile'));
  return true;
}

export async function openPersonalDictionary() {
  if (globalThis.Pdf4AgentPrivacy?.sensitive || document.getElementById('personalDictionary')) return;
  const {root,closed} = modal('personalDictionary','title');
  const memory = note(root,'volatile'); memory.hidden=true; memory.classList.add('personal-warning');
  const enabled = check(root,'enable','personalEnabled',false,value=>commit(()=>setPersonalEnabled(value)));
  note(root,'intro'); const privacy=note(root,'privacy');
  const toolbar=block(root,'personal-row');
  const pick=mountComponent('FileInput',toolbar,{accept:'.json,application/json'}).element; pick.hidden=true; pick.id='personalFile';
  const status=notice(root);
  button(toolbar,l('import'),'personalImport',()=>pick.click());
  pick.onchange=async()=>{
    const [file] = pick.files;
    pick.value='';
    if (!file) return;
    try {
      if (file.size>fileLimit) throw new RangeError();
      if (await importPersonalDictionary(JSON.parse(await file.text()))) await commit(readPersonalState,'imported');
    } catch { status('invalid',true); }
  };
  button(toolbar,l('export'),'personalExport',async()=>{
    try { download(await exportPersonalDictionary()); } catch { status('error',true); }
  });
  const libraryImport=button(toolbar,k('import'),'personalKnowledgeImport',async()=>{
    setDisabled(libraryImport,true);
    try {
      const pairs=await withLibrary(db=>db.corrections());
      if(!root.open)return;
      const eligible=compatiblePersonalEntries(entries,pairs);
      if(!eligible.length)return status('',false,k('noNew'));
      if(entries.length+eligible.length>entryLimit)return status('full',true);
      if(!await confirmCopy('import','importConsent',eligible.map(({from,to})=>from+' → '+to)) || !root.open)return;
      if(await commit(()=>appendPersonalEntries(eligible))) {
        status('',false,k('added',{count:eligible.length}));
      }
    } catch {status('',true,k('unavailable'));}
    finally {if(root.open)setDisabled(libraryImport,false);}
  });
  const clear=button(toolbar,l('deleteAll'),'personalClear',()=>{
    if (window.confirm(l('clearPrompt'))) commit(()=>replacePersonalEntries([]));
  });

  const addForm=block(root,'personal-add');
  note(addForm,'rule');
  const grid=block(addForm,'personal-grid');
  const from=field(grid,'from','personalFrom',16), to=field(grid,'to','personalTo',16);
  const left=field(grid,'left','personalLeft',1), right=field(grid,'right','personalRight',1);
  button(addForm,l('remember'),'personalRemember',async()=>{
    const entry={from:from.value.trim(),to:to.value.trim(),left:left.value.trim(),right:right.value.trim()};
    if (await commit(()=>confirmPersonalEntry(entry),'saved')) {
      for(const box of [from,to,left,right]) { box.value=''; box.dispatchEvent(new Event('input',{bubbles:true})); }
      from.focus();
    }
  },'primary');
  note(addForm,'next');
  const search=field(root,'search','personalSearch',32);
  const list=block(root,'personal-list');
  const perPage=20;
  let page=0, entries=[];
  search.addEventListener('input',()=>{page=0; renderList();});
  function renderList() {
    reset(list);
    const query=search.value.trim();
    const visible=entries.filter(item=>[item.from,item.to,item.left+item.from+item.right].some(word=>word.includes(query)));
    const pages=Math.ceil(visible.length/perPage);
    page=Math.min(page,Math.max(0,pages-1));
    const row=block(list,'personal-row');
    el('strong',row,'',l('entries',{count:entries.length}));
    if (pages>1) {
      setDisabled(button(row,l('prev'),'personalPrev',()=>{page--;renderList();}),page<=0);
      el('span',row,'',(page+1)+' / '+pages);
      setDisabled(button(row,l('nextPage'),'personalNext',()=>{page++;renderList();}),page+1>=pages);
    }
    for (const entry of visible.slice(page*perPage,(page+1)*perPage)) {
      const line=block(list,'personal-row personal-entry');
      const info=block(line,'');
      el('span',info,'',entry.left+'['+entry.from+']'+entry.right+' → '+entry.to);
      el('small',info,'',l('times',{count:entry.count}));
      if(!entry.left && !entry.right && entry.from!==entry.to) {
        const pair=entry.from+' → '+entry.to;
        const learn=button(line,k('learn'),'',async()=>{
          if(!await confirmCopy('learn','learnConsent',[pair]) || !root.open)return;
          setDisabled(learn,true);
          try {
            await withLibrary(db=>db.learn(entry.from,entry.to));
            status('',false,k('copied'));
          } catch {status('',true,k('unavailable'));}
          finally {if(learn.isConnected)setDisabled(learn,false);}
        });
        learn.dataset.knowledgeLearn='';
        learn.setAttribute('aria-label',k('learn')+' '+pair);
      }
      const remove=button(line,l('remove'),'',()=>commit(()=>removePersonalEntry(entry)));
      remove.dataset.personalRemove='';
      remove.setAttribute('aria-label',l('remove')+' '+entry.from+' → '+entry.to);
    }
  }
  async function commit(operation,key) {
    root.inert=true;
    try {
      const result=await operation();
      if (!root.isConnected) return;
      entries=result.entries;
      memory.hidden=result.persistent;
      privacy.hidden=!result.persistent;
      enabled.setChecked(result.enabled);
      addForm.hidden=!result.enabled;
      setDisabled(clear,!entries.length);
      status(key); renderList(); return true;
    } catch (error) {
      status(error instanceof RangeError?'full':error instanceof TypeError?'invalidRule':'error',true);
      return false;
    } finally {root.inert=false;}
  }
  await commit(readPersonalState);
  root.showModal();
  return closed;
}

export function showLesson(host,review,pageIndex,visibleText,onApply) {
  const lines=review.pages[pageIndex].lines;
  if (globalThis.Pdf4AgentPrivacy?.sensitive || !review.allowLearning || !lines.length) return;
  const learn=block(host,'personal-row personal-learn');
  el('span',learn,'',l('local'));
  button(learn,l('learn'),'personalTeach',()=>{
    const {root}=modal('personalLesson','learn');
    note(root,'learnHint');
    const rows=visibleText.split('\n');
    const {row:firstRow=0,column:firstColumn=0}=review.changes[pageIndex][0]||{};
    if (lines.length>1) {
      const selector=mountComponent('Dropdown',root,{items:lines.map((line,i)=>({value:String(i),
        label:l('line',{n:i+1})+' · '+line.text.slice(0,18)})),value:String(firstRow),clearable:false,
        width:'100%',onChange:value=>selectRow(Number(value),0)});
      selector.selector.id='personalLine';
      selector.selector.setAttribute('aria-label',l('line',{n:''}));
    }
    const letters=block(root,'personal-letters'), detail=block(root,'personal-detail');
    function selectRow(row,initial) {
      reset(letters); reset(detail);
      const source=Array.from(lines[row].originalText ?? lines[row].text);
      const displayed=Array.from(rows[row]);
      const context=i=>isTermCharacter(source[i]) ? source[i] : '';
      function select(column) {
        reset(detail);
        for (const glyph of letters.children) glyph.setAttribute('aria-pressed',String(+glyph.dataset.column===column));
        const original=source[column], left=context(column-1),right=context(column+1);
        const rowInfo=block(detail,'personal-row');
        el('strong',rowInfo,'',l('raw',{char:original}));
        el('span',rowInfo,'',left+'['+original+']'+right);
        const target=field(detail,'to','personalReplacement',1,displayed[column]);
        const limit=(left || right) && check(detail,'restrict','personalRestrict',true);
        const status=notice(detail);
        button(detail,l('apply'),'personalApply',async()=>{
          const replacement=target.value.trim();
          if (!isTermCharacter(replacement)) return status('invalidLetter',true);
          root.inert=true;
          try {
            const state=await confirmPersonalEntry({from:original,to:replacement,
              left:limit && limit.input.checked?left:'',right:limit && limit.input.checked?right:''});
            root.close();
            notify(l(state.persistent?'saved':'volatile'));
            onApply({row,column,replacement});
          } catch(error) {
            status(error instanceof RangeError?'full':error instanceof TypeError?'invalidRule':'error',true);
          } finally {root.inert=false;}
        },'primary');
      }
      source.forEach((char,column)=>{
        const glyph=button(letters,char,'',()=>select(column));
        glyph.dataset.column=String(column);
        setDisabled(glyph,!isTermCharacter(char));
      });
      const start=context(initial)?initial:source.findIndex(isTermCharacter);
      if (start>=0) select(start);
      else note(detail,'invalidLetter');
    }
    selectRow(firstRow,firstColumn);
    root.showModal();
  });
}
