import './translation-copy.js';
import {projectMarkup,projectDesk} from './translation-desk.js';
import {editorMarkup,previewEditor} from './translation-editor.js';
import {t,setHTML,setDisabled,setButtonLabel,mountComponent,destroyWithin} from './bricks-ui.js';
import {readPages,readLayout,pack,verifyPack,translatePages,languages,pivoted,exportTranslation} from './translation.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);
const names={'zh-Hant':'繁體中文',en:'English',ja:'日本語'};
const btn=key=>'<b4a-slot component="BasicButton" data-mt="'+key+'" data-i18n="trans.'+key+'"></b4a-slot>';
const plain=(key,label)=>'<b4a-slot component="BasicButton" data-mt="'+key+'">'+label+'</b4a-slot>';

const row=()=>({page:1,source:'',ocr:false});
const secure=()=>!globalThis.Pdf4AgentPrivacy?.sensitive ||
  (!navigator.onLine && document.documentElement.dataset.privacyGate==='open');

function markup(){
  return `<header><h2 id="mtTitle" data-i18n="trans.title"></h2>${btn('close')}</header>
    <div class="mt-body">
      <section id="mtEdit">
        <div class="mt-route">
          <div id="mtFrom"></div><b4a-slot component="BasicButton" data-mt="swap" data-i18n-aria-label="trans.swap">⇄</b4a-slot>
          <div id="mtTo"></div>
        </div>
        <div id="mtVia" data-i18n="trans.via" hidden></div>
        <div class="mt-row"><span data-i18n="trans.device"></span><div id="mtCompute"></div><small id="mtActual" role="status"></small></div>
        <small id="mtComputeHint" data-i18n="trans.deviceHint" hidden></small>
        <div id="mtPackRow">
          <div class="mt-model-title"><strong id="mtPackLabel"></strong><a id="mtDownload" target="_blank" rel="noreferrer noopener" hidden></a></div>
          <div class="mt-pack-controls"><small id="mtPackIntro"></small>${btn('select')}</div>
          <b4a-slot component="FileInput" accept=".zip,application/zip" id="mtPack" hidden></b4a-slot>
        </div>
        <div class="mt-row mt-inputs">
          ${btn('upload')}<b4a-slot component="FileInput" accept=".pdf,application/pdf" id="mtFile" hidden></b4a-slot>
          <div id="mtOcr"></div>
          <div id="mtLayoutTools"><div id="mtLayout"></div><small id="mtLayoutHelp" data-i18n="trans.layoutHelp" hidden></small></div>
          ${btn('reset')}
        </div>
        <div class="mt-row mt-pages" id="mtNav" hidden>${btn('back')}<span id="mtPage"></span>${btn('next')}</div>
        <section id="mtBlocks" hidden>
          <div id="mtBlockNav" class="mt-row">${btn('prevBlock')}<strong id="mtPosition"></strong>${btn('nextBlock')}</div>
          <div id="mtKeep"></div><small id="mtSkipped" role="status"></small>
        </section>
        <div class="mt-pair" id="mtPair">
          <section><div class="mt-row"><label for="mtSource" data-i18n="trans.source"></label><small id="mtCount"></small></div><div id="mtInput"></div></section>
          <section><div class="mt-row"><label for="mtTranslation" data-i18n="trans.target"></label>${btn('copy')}</div><div id="mtResult"></div></section>
        </div>
        <div class="mt-actions" id="mtMemoryBar">${btn('remember')}<div id="mtSuggestions" hidden></div></div>
        <b4a-slot component="Disclosure" id="mtIntermediate" hidden open><b4a-summary data-i18n="trans.english"></b4a-summary><pre id="mtEnglish" lang="en" data-user-content></pre></b4a-slot>
        <div class="mt-row" id="mtExports" hidden>
          <div id="mtBilingual"></div>${plain('txt','TXT')}${plain('json','JSON')}${btn('preview')}
        </div>
        <small id="mtNote" data-i18n="trans.notice"></small>
      </section>
      <section id="mtPdf" hidden>
        <div class="mt-row mt-pages">${btn('back')}<span id="mtSheet"></span>${btn('next')}</div>
        <div id="mtReport" hidden><div id="mtSummary"></div><small id="mtDetails"></small>${btn('reviewBlock')}</div>
        <small id="mtGuide" data-i18n="trans.qaGuide" hidden></small>${btn('editOriginal')}
        ${editorMarkup(btn)}
      </section>
      ${projectMarkup(btn)}
    </div>
    <footer><div class="mt-message"><div role="status" id="mtStatus"></div><b4a-slot component="Progress" id="mtProgress" max="1" aria-labelledby="mtStatus" hidden></b4a-slot></div>
      ${btn('cancel')}${btn('applyRegion')}${btn('discardRegion')}${btn('run')}${btn('editing')}${btn('save')}
    </footer>`;
}

export function createTranslator(){
  const d=mountComponent('NativeDialog',document.body).element;
  d.id='translationDialog';d.setAttribute('aria-labelledby','mtTitle');
  const selectors=key=>Array.from(d.querySelectorAll('[data-mt="'+key+'"]'));
  const command=key=>selectors(key)[0];
  let session;
  const current=s=>s.preserve?s.pages[s.index].blocks[s.block]:s.pages[s.index];
  const units=s=>s.preserve?s.pages.flatMap(p=>p.blocks):s.pages;
  function dismiss(){
    const s=session;if(!s)return;
    session=null;s.controller?.abort();s.desk.vault.close();s.editor?.reset();
    if(d.open)d.close();
    destroyWithin(d);d.replaceChildren();
  }
  async function finish(){
    const s=session;
    if(!s||s.desk.vault.committing()||s.closing)return;
    s.closing=true;d.inert=true;
    s.controller?.abort();
    await s.desk.vault.flush();
    if(session===s){d.inert=false;dismiss();}
  }
  function status(key,params,bad=false){
    $('Status').textContent=key?w(key,params):'';
    $('Status').classList.toggle('mt-error',bad);
  }
  function meter(f,phase,route){
    const percent=Math.min(100,Math.max(0,Math.floor(f*100)));
    const info=route?(route.steps>1?route.step+'/'+route.steps+' · ':'')+names[route.from]+' → '+names[route.to]+' · ':'';
    $('Status').textContent=info+w(phase==='ocr'?'ocrRun':phase)+' · '+percent+'%';
    $('Progress').value=f;
  }
  function update(){
    const s=session, busy=!!s.controller, pdf=!!s.pdf;
    const sheet=s.pages[s.index],p=current(s)||row(),n=pdf?s.pdf.total:s.pages.length,i=pdf?s.pdf.index:s.index;
    const original=s.preserve,count=sheet.blocks?.length||0;
    $('LayoutTools').hidden=!s.file&&!!sheet.source;
    $('LayoutHelp').hidden=!s.layout.isChecked();
    $('Blocks').hidden=!original;
    $('Pair').hidden=original&&!count;
    $('BlockNav').hidden=!count;
    $('Keep').hidden=!count;
    s.keep.setChecked(!!p.keep);
    $('Position').textContent=w('block',{i:s.block+1,n:count});
    $('Skipped').textContent=!count?w('noBlocks'):sheet.skipped?w('skipped',{n:sheet.skipped}):'';
    $('Skipped').hidden=!$('Skipped').textContent;
    $('Bilingual').hidden=command('txt').hidden=command('json').hidden=original;
    $('Note').textContent=w(original?'layoutNotice':'notice');
    const copy=command('copy'),label=w(original?'copyBlock':'copy');
    if(copy.getAttribute('aria-label')!==label)setButtonLabel(copy,original?'trans.copyBlock':'trans.copy');
    const report=s.pdf?.file.report, detail=report?.pages[i];
    $('Report').hidden=!report;
    if(report){
      const pages=report.pages.filter(p=>p.kept).map(p=>p.page);
      $('Summary').textContent=w('summary',{n:report.changed,k:report.kept})+
        (pages.length?' '+w('reviewPages',{pages:pages.join(', ')}):'');
      $('Details').textContent=[detail.indices.length?w('retained',{blocks:detail.indices.join(', ')}):'',
        detail.skipped?w('skipped',{n:detail.skipped}):''].filter(Boolean).join(' ');
      command('reviewBlock').hidden=!detail.indices.length;
    }
    $('Edit').hidden=pdf;$('Pdf').hidden=!pdf;
    $('Nav').hidden=s.pages.length===1;
    $('Via').hidden=!pivoted(s.from,s.to);
    $('Page').textContent=w('page',{i:s.index+1,n:s.pages.length})+(sheet.ocr?' · OCR':'');
    $('Count').textContent=w('count',{n:p.source.length});
    $('PackLabel').textContent=w(s.pack?'verified':'pack');
    $('PackIntro').hidden=!!s.pack;
    $('Download').hidden=!!s.pack||globalThis.Pdf4AgentPrivacy?.sensitive===true;
    $('PackRow').classList.toggle('mt-ready',!!s.pack);
    $('Exports').hidden=!s.translated;
    $('Intermediate').hidden=p.pivot===undefined;
    $('English').textContent=p.pivot||'';
    $('Progress').hidden=!busy;
    command('cancel').hidden=!busy;
    command('run').hidden=pdf||busy;command('save').hidden=command('editing').hidden=!pdf||busy;
    for(const b of d.querySelectorAll('button[data-mt]')){
      const k=b.dataset.mt;
      setDisabled(b,(busy&&!['close','cancel'].includes(k))||(k==='back'&&i===0)||(k==='next'&&i>=n-1)||
        (k==='prevBlock'&&s.block===0)||(k==='nextBlock'&&s.block>=count-1)||
        (k==='copy'&&(!p.translation||p.keep))||(k==='run'&&!units(s).some(q=>q.source.trim())));
    }
    for(const c of [s.fromSelect,s.toSelect,s.compute,s.ocr,s.bilingual,s.layout,s.keep])c.setDisabled(busy);
    s.input.setReadonly(busy||!!p.keep);
    s.result.setReadonly(busy||!s.translated||!!p.keep);
    $('Guide').hidden=command('editOriginal').hidden=!pdf||original||!s.file;
    command('applyRegion').hidden=command('discardRegion').hidden=true;
    s.editor.refresh();s.desk.refresh();
  }
  function page(){
    const s=session,p=current(s)||row();
    s.input.textarea.lang=s.from;s.result.textarea.lang=s.to;
    s.input.setValue(p.source);s.result.setValue(p.translation||'');
    s.input.textarea.placeholder=w(s.pages.length>1?'blank':'input');
    for(const field of [s.input,s.result])field.textarea.scrollTop=0;
    update();
  }
  function clearTranslation(changedPage){
    const s=session;
    s.desk.invalidate();
    // Keep the user's corrections on unrelated pages when fixing OCR text.
    for(const p of changedPage?[changedPage]:units(s)){delete p.translation;delete p.pivot;delete p.edited;}
    if(s.translated){s.translated=false;status('changed');}
    s.result.setValue(current(s)?.translation||'');
  }
  function route(from,to){
    const s=session;if(s.controller||s.from===from&&s.to===to)return;
    s.from=from;s.to=to;s.other=null; $('Actual').textContent='';
    clearTranslation();
    if(s.preserve&&!units(s).length)s.translated=true;
    s.fromSelect.setValue(from);s.toSelect.setValue(to);
    page();
  }
  function schema(id,key,value,onChange){
    const field=mountComponent('Dropdown',$(id),{width:'100%',clearable:false,value,
      items:languages.map(lang=>({value:lang,label:names[lang]})),onChange});
    field.selector.setAttribute('aria-label',w(key));
    field.selector.id='mt'+id+'Language';
    return field;
  }
  function open(textPages,source='zh-Hant'){
    if(session||!secure())return;
    const pages=textPages?.length?textPages.map((line,i)=>({page:i+1,source:line||'',ocr:true})):[row()];
    const s=session={library:[],history:[],from:source,to:source==='en'?'zh-Hant':'en',pages,index:0,block:0,preserve:false,translated:false};
    d.inert=false;setHTML(d,markup());
    s.editor=previewEditor(s,{dialog:d,work,status,settings,sheet,refresh:update,command});
    s.desk=projectDesk(s,{command,work,page,current,dialog:d,refresh:update,status,download,names});
    s.backend='auto';
    s.compute=mountComponent('Dropdown',$('Compute'),{width:'100%',clearable:false,value:s.backend,
      items:[{value:'auto',label:w('deviceAuto')},{value:'gpu',label:w('deviceGPU')},{value:'cpu',label:w('deviceCPU')}],
      onChange:value=>{s.backend=value;$('ComputeHint').hidden=value!=='gpu';$('Actual').textContent='';}});
    s.compute.selector.id='mtComputeSelect';
    s.compute.selector.setAttribute('aria-label',w('device'));
    s.compute.selector.setAttribute('aria-describedby','mtComputeHint');
    s.onBackend=info=>{
      if(session!==s||s.controller?.signal.aborted)return;
      const label=info.backend==='webgpu'?'WebGPU + CPU':'CPU';
      if(!s.steps||info.from===s.from)s.steps=[];
      s.steps.push(names[info.from]+' → '+names[info.to]+' · '+label);
      $('Actual').textContent=s.steps.slice(-2).join(' / ');
      window.dispatchEvent(new CustomEvent('model4agent-translation-backend',{detail:info}));
    };
    s.fromSelect=schema('From','source',s.from,v=>{if(names[v])route(v,s.to===v?s.from:s.to);});
    s.toSelect=schema('To','target',s.to,v=>{if(names[v])route(s.from===v?s.to:s.from,v);});
    for(const [key,id] of [['ocr','Ocr'],['bilingual','Bilingual']]){
      s[key]=mountComponent('Checkbox',$(id),{label:w(key==='ocr'?'ocr':'parallel'),checked:true,onChange:s.desk.vault.watch});
      s[key].input.id='mt'+id+'Input';
    }
    s.layout=mountComponent('Checkbox',$('Layout'),{label:w('layout'),checked:false,onChange:value=>{
      if(s.file)loadFile(s.file,value,true);
      else update();
    }});
    s.layout.input.id='mtLayoutInput';
    s.keep=mountComponent('Checkbox',$('Keep'),{label:w('keep'),checked:false,onChange:value=>{
      const b=current(s);if(!b||!s.preserve)return;
      s.desk.invalidate();b.keep=value;
      if(!value&&b.translation===undefined)s.translated=false;
      update();
    }});
    s.keep.input.id='mtKeepInput';
    function field(id,label,input){
      const c=mountComponent('TextArea',$(id),{rows:9,sizing:'fixed',sizingToggle:false,placeholder:w(input?'input':'result'),
        onInput:v=>{
          if(session!==s||s.controller)return;
          const p=current(s);if(!p)return;
          if(input){if(v!==p.source){if(s.preserve){p.originalText??=p.source;p.ocrReviewed=false;}p.source=v;clearTranslation(p);if(!s.file)s.layout.setChecked(false);}}
          else if(s.translated){s.desk.invalidate();p.translation=v;p.edited=true;}
          update();
        }});
      c.textarea.id='mt'+label;
      c.textarea.spellcheck=false;c.textarea.setAttribute('autocomplete','off');
      c.textarea.setAttribute('translate','no');c.textarea.dataset.userContent='';
      return c;
    }
    s.input=field('Input','Source',true);s.result=field('Result','Translation',false);
    if(!globalThis.Pdf4AgentPrivacy?.sensitive){
      $('Download').href='https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/'+pack.filename;
      $('Download').textContent=w('download',{n:Math.ceil(pack.size/1048576)});
    }
    $('PackIntro').textContent=w(globalThis.Pdf4AgentPrivacy?.sensitive?'offline':'locally');
    $('Pack').onchange=e=>{
      const file=e.target.files[0];e.target.value='';if(!file)return;
      work(async(signal,onProgress)=>{
        await verifyPack(file,{signal,onProgress:f=>onProgress(f,'verify')});
        signal.throwIfAborted();s.pack=file;status('verified');
      });
    };
    $('File').onchange=e=>{
      const file=e.target.files[0];e.target.value='';
      if(file)loadFile(file,s.layout.isChecked(),false);
    };
    page();status('intro');d.showModal();d.scrollTop=0;
  }
  async function loadFile(file,preserve,switching){
    const s=session;
    await work(async(signal,onProgress)=>{
      const previous={pages:s.pages,history:s.history,index:s.index,translated:s.translated,block:s.block,original:s.original,preserve:s.preserve};
      let next=switching&&s.other;
      if(!next){
        const options={source:s.from,signal,onProgress:(f,k)=>onProgress(.99*f,k),ocr:s.ocr.isChecked()};
        const layout=preserve?await readLayout(file,options):null;
        const pages=layout?.pages||await readPages(file,options);
        const empty=preserve&&!pages.some(p=>p.blocks.length);
        next={pages,original:layout?.bytes,preserve,translated:empty,index:switching?s.index:0,block:0};
      }
      signal.throwIfAborted();
      s.desk.invalidate();
      Object.assign(s,next,{file,history:next.history||[],other:switching?previous:null});
      const missing=preserve?0:s.pages.filter(p=>!p.source.trim()).length;
      status(missing?(missing===s.pages.length?'empty':'missing'):
        preserve&&!units(s).length?'originalOnly':switching?'modes':'',{n:missing},missing===s.pages.length);
      page();
    });
    if(session===s&&s.file){
      s.layout.setChecked(s.preserve);update();
      if(switching&&s.preserve===preserve&&s.other?.translated&&!s.translated&&s.pack&&units(s).some(b=>b.source.trim()))await translate();
    }
  }
  async function work(fn){
    const s=session;
    if(!s||s.controller||!secure())return;
    s.controller=new AbortController();
    const {signal}=s.controller;
    $('Progress').value=0;status('');update();
    try{
      await fn(signal,(...args)=>{if(session===s&&!signal.aborted)meter(...args);});
    }catch(e){
      if(session!==s)return;
      const err=e.message==='pack'?(!s.pack&&s.translated?'need':'invalid'):e.message==='project'?'projectInvalid':e.message==='library'?'badLibrary':
        ['engine','limit','empty'].includes(e.message)?e.message:'failed';
      status(signal.aborted?'cancelled':err,{},!signal.aborted);
    }finally{
      if(session===s){s.controller=null;update();}
    }
  }
  const settings=s=>({interactive:true,backend:s.backend,onBackend:s.onBackend,source:s.from,target:s.to,translationPack:s.pack,bilingual:s.bilingual.isChecked(),layout:s.preserve?'preserve':'reflow',original:s.original});
  function translate(){
    const s=session;
    if(!s.pack){status('need',{},true);command('select').focus();return;}
    return work(async(signal,onProgress)=>{
      const pages=await translatePages(s.pages,{...settings(s),signal,onProgress});
      signal.throwIfAborted();
      for(const [i,p] of s.pages.entries())if(p.edited)pages[i]={...pages[i],translation:p.translation,edited:true};
      s.desk.invalidate();s.pages=pages;s.translated=true;
      status('done');page();
      if(innerWidth<700)(current(s)?s.result.textarea:$('Blocks')).scrollIntoView({block:'center'});
    });
  }
  function download(file){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([file.bytes],{type:file.mime}));
    link.download=file.name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  function output(format){
    const s=session;
    if(!s.translated)return;
    return work(async(signal,onProgress)=>{
      const clean=s.pages.map(({edited,...page})=>page);
      const file=await exportTranslation(clean,{...settings(s),format,signal,onProgress});
      signal.throwIfAborted();
      if(format==='pdf'){
        const {pageCount}=await PDFTools.inspectPDF(file.bytes);signal.throwIfAborted();
        await sheet({file,total:pageCount},s.preserve?s.index:0,signal);
      }else download(file);
      status('');
    });
  }
  async function sheet(pdf,i,signal){
    const preview=await PDFTools.thumbnail(pdf.file.bytes,i,1.25);
    signal.throwIfAborted();
    session.pdf={...pdf,index:i};
    $('PageImage').src=preview.url;
    $('Sheet').textContent=$('PageImage').alt=w('page',{i:i+1,n:pdf.total});
    d.scrollTop=0;
  }
  d.addEventListener('click',async event=>{
    const key=event.target.closest('[data-mt]')?.dataset.mt,s=session;
    if(!key||!s)return;
    if(key==='cancel')return s.controller?.abort();
    if(key==='close')return finish();
    if(s.controller||!secure())return;
    if(s.editor.action(key)||s.desk.action(key,event.target.closest('[data-mt]')))return;
    if(key==='select')$('Pack').click();
    else if(key==='upload')$('File').click();
    else if(key==='swap')route(s.to,s.from);
    else if(key==='reset'){
      s.desk.invalidate();
      Object.assign(s,{pages:[row()],index:0,block:0,translated:false,original:null,file:null,preserve:false,other:null});
      s.layout.setChecked(false);page();status('intro');s.input.focus();
    }else if(key==='back'||key==='next'){
      const offset=key==='back'?-1:1;
      if(s.pdf)return work(signal=>sheet(s.pdf,s.pdf.index+offset,signal));
      s.index+=offset;s.block=0;page();
    }else if(key==='prevBlock'||key==='nextBlock'){
      s.block+=key==='prevBlock'?-1:1;page();
    }else if(key==='run')translate();
    else if(key==='copy'){
      try{
        await navigator.clipboard.writeText(current(s).translation);
        if(session===s)status('copied');
      }catch{if(session===s){s.result.textarea.select();status('selected');}}
    }else if(key==='preview')output('pdf');
    else if(key==='editOriginal'){
      s.pdf=null;$('PageImage').removeAttribute('src');
      s.layout.setChecked(true);page();
      await loadFile(s.file,true,true);
      if(session===s&&s.preserve&&s.translated&&!s.controller)await output('pdf');
    }else if(key==='editing'||key==='reviewBlock'){
      if(s.preserve){
        if(s.pdf.index!==s.index)s.block=0;
        s.index=s.pdf.index;
        if(key==='reviewBlock')s.block=s.pdf.file.report.pages[s.index].indices[0]-1;
      }
      s.editor.reset();s.pdf=null;$('PageImage').removeAttribute('src');d.scrollTop=0;status('');page();
    }else if(key==='save')download(s.pdf.file);
    else if(key==='txt'||key==='json')output(key);
  });
  d.addEventListener('cancel',e=>{
    e.preventDefault();
    if(!session?.desk.escape()&&!session?.editor.escape())finish();
  });
  d.addEventListener('close',()=>{if(!d.open)dismiss();});
  window.addEventListener('pagehide',()=>{if(globalThis.Pdf4AgentPrivacy?.sensitive)dismiss();else finish();});
  if(globalThis.Pdf4AgentPrivacy?.sensitive){
    const check=()=>{if(!secure())dismiss();};
    window.addEventListener('online',check);
    new MutationObserver(check).observe(document.documentElement,{attributes:true,attributeFilter:['data-privacy-gate']});
  }
  return open;
}
