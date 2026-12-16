import {t,setButtonLabel,mountComponent,destroyWithin,setDisabled} from './bricks-ui.js';
import {createProtection,encryptProject,decryptProject,isEncryptedProject} from './translation-crypto.js';
import {saveProject,loadProject} from './translation-project.js';
import {autosaver} from './translation-autosave.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);
const restricted=()=>globalThis.Pdf4AgentPrivacy?.sensitive===true||
  document.documentElement.dataset.sensitive==='true'||new URLSearchParams(location.search).get('sensitive')==='1';
const when=(time,full=false)=>new Date(time).toLocaleString(document.documentElement.lang||undefined,
  {dateStyle:full?'medium':undefined,timeStyle:'medium'});

export function projectControls(btn){
  return `<div class="mt-storage">
    ${btn('protection')}<div id="mtAutosave"></div><small id="mtAutoState" role="status"></small>
    ${btn('recovery')}
  </div>`;
}

export function protectionMarkup(btn){
  return `<section id="mtVault" hidden aria-labelledby="mtVaultTitle">
    <div class="mt-row"><h3 id="mtVaultTitle"></h3>${btn('closeRecovery')}</div>
    <p id="mtVaultInfo"></p>
    <section id="mtCredentials" hidden>
      <div class="mt-passwords">
        <div><label id="mtPasswordLabel" for="mtPassword"></label><div id="mtSecret"></div></div>
        <div id="mtRepeat"><label for="mtConfirmPassword" data-i18n="trans.repeatPassword"></label><div id="mtConfirmSecret"></div></div>
      </div>
    </section>
    <div id="mtPasswordError" role="alert" hidden></div>
    <div class="mt-actions" id="mtVaultActions">
      ${btn('applyPassword')}${btn('unlockProject')}${btn('confirmRemoval')}${btn('confirmDelete')}
      ${btn('cancelPassword')}${btn('removePassword')}
    </div>
    <div id="mtDraftList"></div>
  </section>`;
}

async function archive(data,protection,signal,onProgress){
  const file=await saveProject(data,{signal,onProgress});
  if(!protection)return file;
  signal?.throwIfAborted();
  const bytes=await encryptProject(file.bytes,protection);
  return {bytes,mime:'application/octet-stream',name:'Pdf4Agent.p4a'};
}

export function projectProtection(s,{dialog,command,work,refresh,status,snapshot,hasContent,accept}){
  let key=null,mode='',opening=null,rows=[],target=null,autoCheck=null,busyChange=false,alive=true;
  let secret,repeat;
  const allowed=()=>alive&&!restricted();
  const label=(id,k,params)=>{
    const button=command(id);
    if(button.getAttribute('aria-label')!==w(k,params))setButtonLabel(button,'trans.'+k,params);
  };
  const failure=k=>{
    $('PasswordError').hidden=!k;
    $('PasswordError').textContent=k?w(k):'';
  };
  function state(code,time){
    const el=$('AutoState');
    el.dataset.state=code;
    el.textContent=w('auto_'+code,{time:time?when(time):''});
    if(autoCheck)autoCheck.setChecked(auto.enabled());
  }
  function records(list){
    rows=list;
    command('recovery').hidden=!!s.pdf||!rows.length;
    if(rows.length)label('recovery','countDrafts',{n:rows.length});
    if(mode==='list')showRows();
  }
  const auto=autosaver({allowed,snapshot,archive,state,records,hasContent});
  function decorate(){
    label('protection',key?'protected':'protection');
    command('protection').setAttribute('aria-pressed',String(!!key));
    $('ProjectNote').textContent=w(key?'lockedNote':'projectNote');
  }
  function hide(){
    if(secret){secret.setValue('');repeat.setValue('');}
    mode='';opening=null;target=null;
    $('Vault').hidden=true;
    destroyWithin($('DraftList'));$('DraftList').replaceChildren();
    failure('');
  }
  function password(host,id){
    const control=mountComponent('TextInput',$(host),{type:'password',width:'100%',autocomplete:'off'});
    const input=control.input;
    input.id='mt'+id;input.spellcheck=false;input.autocapitalize='none';
    input.setAttribute('aria-describedby','mtVaultInfo mtPasswordError');
    input.setAttribute('translate','no');
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing||s.controller)return;
      e.preventDefault();
      if(mode==='set'&&control===secret)repeat.input.focus();
      else if(mode==='set'||mode==='unlock')submit();
    });
    return control;
  }
  function showRows(){
    const host=$('DraftList');destroyWithin(host);host.replaceChildren();
    for(const [i,row] of rows.entries()){
      const item=document.createElement('div');
      const title=document.createElement('strong');
      title.textContent=when(row.updated,true);
      const note=document.createElement('small');
      note.textContent=w(row.encrypted?'protected':'notProtected');
      item.append(title,note);
      for(const action of ['restoreDraft','deleteDraft']){
        const button=mountComponent('BasicButton',item,{type:'custom',variant:'plain',showIcon:false,customLabel:w(action)}).element;
        button.dataset.mt=action;button.dataset.row=i;
        button.setAttribute('aria-label',w(action)+' · '+title.textContent);
        setDisabled(button,!!s.controller);
      }
      host.append(item);
    }
    if(!rows.length)host.textContent=w('noDrafts');
  }
  function show(view){
    mode=view;
    failure('');status('');dialog.scrollTop=0;
    const unlock=view==='unlock',setting=view==='set',list=view==='list';
    const title=setting?(key?'changePassword':'protection'):({unlock:'unlockProject',remove:'removePassword',list:'recovery',delete:'deleteDraft'})[view];
    $('VaultTitle').textContent=w(title);
    $('VaultInfo').textContent=w('help_'+view,{time:target?when(target.updated,true):''});
    $('Vault').hidden=false;
    $('Credentials').hidden=!unlock&&!setting;
    $('Repeat').hidden=unlock;
    $('PasswordLabel').textContent=w(unlock?'enterPassword':'newPassword');
    $('VaultActions').hidden=list;
    $('DraftList').hidden=!list;
    command('closeRecovery').hidden=!list;
    command('applyPassword').hidden=!setting;
    command('removePassword').hidden=!setting||!key;
    command('confirmRemoval').hidden=view!=='remove';
    command('confirmDelete').hidden=view!=='delete';
    command('unlockProject').hidden=!unlock;
    if(setting||unlock){
      secret??=password('Secret','Password');
      repeat??=password('ConfirmSecret','ConfirmPassword');
    }
    if(secret){secret.setValue('');repeat.setValue('');}
    if(list)showRows();
    refresh();
    if(!s.controller)focusPanel();
  }
  function focusPanel(){
    if(mode==='set'||mode==='unlock')secret.input.focus();
    else if(mode)command(mode==='list'?'closeRecovery':'cancelPassword').focus();
  }
  function complete(data,protection,file,row){
    hide();
    accept({data,protection,row},row?w('draftAt',{time:when(row.updated,true)}):file.name);
  }
  async function read(file,signal,progress,row=null){
    const encrypted=await isEncryptedProject(file);
    signal.throwIfAborted();
    if(row&&row.encrypted!==encrypted)throw Error('project');
    if(encrypted){
      opening={file,row};show('unlock');
      return;
    }
    const data=await loadProject(file,{signal,onProgress:f=>progress(f,'openingProject')});
    signal.throwIfAborted();
    complete(data,null,file,row);
  }
  async function openFile(file){
    await work(async(signal,progress)=>{
      await auto.flush();signal.throwIfAborted();
      await read(file,signal,progress);
    });
    if(alive)focusPanel();
  }
  function change(next,signal){
    signal.throwIfAborted();
    busyChange=true;refresh();
    return auto.change(next,signal).finally(()=>{busyChange=false;});
  }
  async function submit(){
    failure('');
    const unlock=mode==='unlock';
    let value=secret.input.value;
    if(!value||(!unlock&&Array.from(value).length<8)||value.length>4096){
      failure(unlock?'wrongPassword':'passwordLength');secret.input.focus();return;
    }
    if(!unlock&&value!==repeat.input.value){
      failure('passwordMismatch');repeat.setValue('');repeat.input.focus();return;
    }
    secret.setValue('');repeat.setValue('');
    await work(async(signal,progress)=>{
      try{
        progress(.05,unlock?'decrypting':'protecting');
        if(unlock){
          const {file,row}=opening;
          const unpacked=await decryptProject(file,value);
          value='';
          signal.throwIfAborted();
          const data=await loadProject(unpacked,{signal,onProgress:f=>progress(.2+.8*f,'openingProject')});
          signal.throwIfAborted();
          complete(data,unpacked.protection,file,row);
        }else{
          const next=await createProtection(value);
          value='';
          await change(next,signal);
          if(!alive)return;
          key=next;decorate();hide();status('passwordSet');
        }
      }catch(error){
        if(signal.aborted||!alive)throw error;
        status('');
        failure(error.message==='crypto'?'cryptoUnavailable':unlock?'wrongPassword':
          error.message==='conflict'?'auto_conflict':'passwordFailed');
      }finally{value='';}
    });
    if(alive)focusPanel();
  }
  async function discardAuto(removeKey){
    await work(async signal=>{
      try{
        await change(null,signal);
        if(!alive)return;
        if(removeKey){key=null;decorate();hide();status('passwordRemoved');}
        else status('autoRemoved');
      }catch(error){
        if(!alive||signal.aborted)return;
        const message=error.message==='conflict'?'auto_conflict':'autoRemoveFailed';
        if(removeKey)failure(message);
        else status(message,{},true);
      }
    });
  }
  function openDraft(row){
    if(!allowed()||!row)return;
    work(async(signal,progress)=>{
      try{
        await auto.flush();signal.throwIfAborted();
        const item=await auto.get(row);
        signal.throwIfAborted();
        if(!item||item.updated!==row.updated)throw Error('conflict');
        await read({bytes:item.bytes},signal,progress,row);
      }catch(error){
        if(signal.aborted||!alive)throw error;
        status('');failure(error.message==='conflict'?'auto_conflict':'draftInvalid');
        auto.list();
      }
    }).then(()=>{if(alive)focusPanel();});
  }
  function removeDraft(){
    if(!allowed()||!target)return;
    work(async signal=>{
      try{
        await auto.remove(target);signal.throwIfAborted();
        records(rows.filter(row=>row!==target));
        target=null;show('list');status('draftDeleted');
      }catch(error){
        if(signal.aborted||!alive)throw error;
        failure(error.message==='conflict'?'auto_conflict':'autoRemoveFailed');
      }
    });
  }
  function cancel(){
    const back=mode==='delete'||mode==='unlock'&&opening?.row;
    hide();
    if(back){show('list');auto.list();}
    else{refresh();status('');command('protection').focus();}
  }
  function action(k,element){
    switch(k){
      case 'protection':show('set');break;
      case 'cancelPassword':case 'closeRecovery':cancel();break;
      case 'unlockProject':case 'applyPassword':submit();break;
      case 'removePassword':show('remove');break;
      case 'confirmRemoval':discardAuto(true);break;
      case 'recovery':if(allowed()){show('list');auto.list();}break;
      case 'restoreDraft':openDraft(rows[element.dataset.row]);break;
      case 'deleteDraft':target=rows[element.dataset.row];if(target)show('delete');break;
      case 'confirmDelete':removeDraft();break;
      default:return false;
    }
    return true;
  }
  function update(){
    const busy=!!s.controller;
    command('recovery').hidden=!!s.pdf||!rows.length;
    if(autoCheck)autoCheck.setDisabled(busy);
    if(mode){
      $('Pdf').hidden=true;
      for(const k of ['editing','save','preview'])command(k).hidden=true;
      if(secret){secret.input.disabled=busy;repeat.input.disabled=busy;}
    }
    if(busyChange){setDisabled(command('close'),true);setDisabled(command('cancel'),true);}
    auto.watch();
  }
  function adopt(project){
    key=project.protection;
    auto.adopt(project.row,key);decorate();
  }
  function close(){
    if(secret){secret.setValue('');repeat.setValue('');}
    alive=false;auto.close();key=opening=null;
  }
  command('recovery').hidden=true;
  if(allowed()){
    autoCheck=mountComponent('Checkbox',$('Autosave'),{label:w('autosave'),checked:false,onChange:checked=>{
      if(!allowed()||s.controller)return;
      if(checked)auto.enable(key);
      else discardAuto(false);
    }});
    autoCheck.input.id='mtAutosaveInput';
    autoCheck.input.setAttribute('aria-describedby','mtAutoState');
    state('off');auto.list();
  }else{
    $('Autosave').hidden=command('recovery').hidden=true;
    state('sensitive');
  }
  decorate();
  return {openFile,adopt,action,update,close,watch:auto.watch,flush:auto.flush,
    save:(signal,progress)=>archive(snapshot(),key,signal,f=>progress(f,'savingProject')),
    protected:()=>!!key,visible:()=>!!mode,committing:()=>busyChange,
    escape:()=>{if(!mode)return false;cancel();return true;}};
}
