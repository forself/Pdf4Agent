import './knowledge-copy.js';
import {createLoader} from './engine-loader.js';
import {mountComponent, destroyWithin, setDisabled, t} from './bricks-ui.js';

export const libraryLabel=(key,params)=>t('knowledge.'+key,params);
const el=id=>document.getElementById(id);
const permitted=()=>globalThis.Pdf4AgentPrivacy?.sensitive===false;
const load=createLoader({});

// Only explicit user actions open storage. A transient fallback cannot be
// shared with a second tab, so never report a successful copy to memory.
export async function withLibrary(operation) {
  if(!permitted())throw new Error('Library unavailable');
  await load({id:'knowledge'});
  const db=await globalThis.Knowledge4Agent.open({persistent:true,guard:permitted});
  try {
    if(!db.persistent || !permitted())throw new Error('Persistent library unavailable');
    return await operation(db);
  } finally {await db.close();}
}

// Use text nodes even for filenames or rules loaded from other applications.
export function confirmCopy(title,description,items) {
  if(!permitted() || el('knowledgeDialog'))return Promise.resolve(false);
  const dialog=mountComponent('NativeDialog',document.body).element;
  dialog.id='knowledgeDialog';
  dialog.classList.add('personal-dialog');
  const row=document.createElement('div'), heading=document.createElement('h2');
  heading.id='knowledgeTitle';
  heading.textContent=libraryLabel(title);
  dialog.setAttribute('aria-labelledby',heading.id);
  row.className='personal-row';
  row.append(heading);
  dialog.append(row);
  let approved=false;
  function action(host,id,label,onClick,variant) {
    const {element}=mountComponent('BasicButton',host,{
      type:'custom',variant,customLabel:libraryLabel(label),showIcon:false,onClick
    });
    element.id=id;
  }
  action(row,'knowledgeCancel','cancel',()=>dialog.close(),'plain');
  const note=document.createElement('p');
  note.className='personal-note';
  note.textContent=libraryLabel(description,{count:items.length});
  note.id='knowledgeDescription';
  dialog.setAttribute('aria-describedby',note.id);
  const list=document.createElement('ul');
  list.dataset.userContent='';
  for(const text of items) {
    const li=document.createElement('li');
    li.textContent=text;
    list.append(li);
  }
  dialog.append(note,list);
  action(dialog,'knowledgeConfirm','confirm',()=>{approved=true;dialog.close();},'primary');
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      destroyWithin(dialog,true);
      resolve(approved && permitted());
    },{once:true});
    dialog.showModal();
  });
}

export function initKnowledge(current) {
  if(!permitted())return ()=>{};
  // Do not pass document names or identifiers via the URL or opener.
  function open(hash='') {
    if(permitted())window.open('knowledge/index.html'+hash,'_blank','noopener,noreferrer');
  }
  el('knowledgeOpen').hidden=false;
  el('knowledgeOpen').onclick=()=>open();
  el('knowledgeView').onclick=()=>open('#library');
  const statuses=new WeakMap();
  function refresh(){
    const result=current();
    el('knowledgeOcr').hidden=!result;
    const status=statuses.get(result);
    setDisabled(el('knowledgeSave'),status==='busy' || status==='saved');
    el('knowledgeView').hidden=status!=='saved';
    el('knowledgeStatus').textContent=status?libraryLabel(status):'';
  }
  el('knowledgeSave').onclick=async()=>{
    const result=current();
    if(!result || ['busy','saved'].includes(statuses.get(result)))return;
    if(!await confirmCopy('save','consent',[result.name]) || current()!==result)return;
    statuses.set(result,'busy');
    refresh();
    try {
      await withLibrary(db=>db.add({title:result.name,type:result.mime,
        pages:result.ocrTextPages,bytes:result.bytes}));
      statuses.set(result,'saved');
    } catch {statuses.set(result,'failed');}
    refresh();
  };
  return refresh;
}
