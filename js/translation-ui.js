import './translation-copy.js';
import {t,setHTML,setDisabled,mountComponent,destroyWithin} from './bricks-ui.js';
import {readPages,pack,verifyPack,translatePages,languages,pivoted,exportTranslation} from './translation.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);
const names={'zh-Hant':'繁體中文',en:'English',ja:'日本語'};
const btn=key=>'<button type="button" data-mt="'+key+'" data-i18n="trans.'+key+'"></button>';
const plain=(key,label)=>'<button type="button" data-mt="'+key+'">'+label+'</button>';

const row=()=>({page:1,source:'',ocr:false});
const secure=()=>!globalThis.Pdf4AgentPrivacy?.sensitive ||
  (!navigator.onLine && document.documentElement.dataset.privacyGate==='open');

function markup(){
  return `<header><h2 id="mtTitle" data-i18n="trans.title"></h2>${btn('close')}</header>
    <div class="mt-body">
      <section id="mtEdit">
        <div class="mt-route">
          <div id="mtFrom"></div><button type="button" data-mt="swap" data-i18n-aria-label="trans.swap">⇄</button>
          <div id="mtTo"></div>
        </div>
        <div id="mtVia" data-i18n="trans.via" hidden></div>
        <div id="mtPackRow">
          <div class="mt-model-title"><strong id="mtPackLabel"></strong><a id="mtDownload" target="_blank" rel="noreferrer noopener" hidden></a></div>
          <div class="mt-pack-controls"><small id="mtPackIntro"></small>${btn('select')}</div>
          <input type="file" accept=".zip,application/zip" id="mtPack" hidden>
        </div>
        <div class="mt-row mt-inputs">
          ${btn('upload')}<input type="file" accept=".pdf,application/pdf" id="mtFile" hidden>
          <div id="mtOcr"></div>
          ${btn('reset')}
        </div>
        <div class="mt-row mt-pages" id="mtNav" hidden>${btn('back')}<span id="mtPage"></span>${btn('next')}</div>
        <div class="mt-pair">
          <section><div class="mt-row"><label for="mtSource" data-i18n="trans.source"></label><small id="mtCount"></small></div><div id="mtInput"></div></section>
          <section><div class="mt-row"><label for="mtTranslation" data-i18n="trans.target"></label>${btn('copy')}</div><div id="mtResult"></div></section>
        </div>
        <details id="mtIntermediate" hidden open><summary data-i18n="trans.english"></summary><pre id="mtEnglish" lang="en" data-user-content></pre></details>
        <div class="mt-row" id="mtExports" hidden>
          <div id="mtBilingual"></div>${plain('txt','TXT')}${plain('json','JSON')}${btn('preview')}
        </div>
        <small id="mtNote" data-i18n="trans.notice"></small>
      </section>
      <section id="mtPdf" hidden>
        <div class="mt-row mt-pages">${btn('back')}<span id="mtSheet"></span>${btn('next')}</div>
        <img id="mtPageImage" alt="">
      </section>
    </div>
    <footer><div class="mt-message"><div role="status" id="mtStatus"></div><progress id="mtProgress" max="1" aria-labelledby="mtStatus" hidden></progress></div>
      ${btn('cancel')}${btn('run')}${btn('editing')}${btn('save')}
    </footer>`;
}

export function createTranslator(){
  const d=document.createElement('dialog');
  d.id='translationDialog';d.setAttribute('aria-labelledby','mtTitle');
  document.body.append(d);
  const selectors=key=>Array.from(d.querySelectorAll('[data-mt="'+key+'"]'));
  const command=key=>selectors(key)[0];
  let session;
  function dismiss(){
    const s=session;if(!s)return;
    session=null;s.controller?.abort();
    if(d.open)d.close();
    destroyWithin(d);d.replaceChildren();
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
    const p=s.pages[s.index], n=pdf?s.pdf.total:s.pages.length, i=pdf?s.pdf.index:s.index;
    $('Edit').hidden=pdf;$('Pdf').hidden=!pdf;
    $('Nav').hidden=s.pages.length===1;
    $('Via').hidden=!pivoted(s.from,s.to);
    $('Page').textContent=w('page',{i:s.index+1,n:s.pages.length})+(p.ocr?' · OCR':'');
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
        (k==='copy'&&!p.translation)||(k==='run'&&!s.pages.some(q=>q.source.trim())));
    }
    for(const c of [s.fromSelect,s.toSelect,s.ocr,s.bilingual])c.setDisabled(busy);
    s.input.setReadonly(busy);
    s.result.setReadonly(busy||!s.translated);
  }
  function page(){
    const s=session,p=s.pages[s.index];
    s.input.textarea.lang=s.from;s.result.textarea.lang=s.to;
    s.input.setValue(p.source);s.result.setValue(p.translation||'');
    s.input.textarea.placeholder=w(s.pages.length>1?'blank':'input');
    for(const field of [s.input,s.result])field.textarea.scrollTop=0;
    update();
  }
  function clearTranslation(changedPage){
    const s=session;
    // Keep the user's corrections on unrelated pages when fixing OCR text.
    for(const p of changedPage?[changedPage]:s.pages){delete p.translation;delete p.pivot;delete p.edited;}
    if(s.translated){s.translated=false;status('changed');}
    s.result.setValue(s.pages[s.index].translation||'');
  }
  function route(from,to){
    const s=session;if(s.controller||s.from===from&&s.to===to)return;
    s.from=from;s.to=to;
    clearTranslation();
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
    const s=session={from:source,to:source==='en'?'zh-Hant':'en',pages,index:0,translated:false};
    setHTML(d,markup());
    s.fromSelect=schema('From','source',s.from,v=>{if(names[v])route(v,s.to===v?s.from:s.to);});
    s.toSelect=schema('To','target',s.to,v=>{if(names[v])route(s.from===v?s.to:s.from,v);});
    for(const [key,id] of [['ocr','Ocr'],['bilingual','Bilingual']]){
      s[key]=mountComponent('Checkbox',$(id),{label:w(key==='ocr'?'ocr':'parallel'),checked:true});
      s[key].input.id='mt'+id+'Input';
    }
    function field(id,label,input){
      const c=mountComponent('TextArea',$(id),{rows:9,sizing:'fixed',sizingToggle:false,placeholder:w(input?'input':'result'),
        onInput:v=>{
          if(session!==s||s.controller)return;
          const p=s.pages[s.index];
          if(input){if(v!==p.source){p.source=v;clearTranslation(p);}}
          else if(s.translated){p.translation=v;p.edited=true;}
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
      const file=e.target.files[0];e.target.value='';if(!file)return;
      work(async(signal,onProgress)=>{
        const list=await readPages(file,{source:s.from,signal,onProgress,ocr:s.ocr.isChecked()});
        signal.throwIfAborted();
        s.pages=list;s.index=0;s.translated=false;
        const missing=list.filter(p=>!p.source.trim()).length;
        status(!missing?'':missing===list.length?'empty':'missing',{n:missing},!!missing);
        page();
      });
    };
    page();status('intro');d.showModal();d.scrollTop=0;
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
      const err=e.message==='pack'?'invalid':['engine','limit','empty'].includes(e.message)?e.message:'failed';
      status(signal.aborted?'cancelled':err,{},!signal.aborted);
    }finally{
      if(session===s){s.controller=null;update();}
    }
  }
  const settings=s=>({source:s.from,target:s.to,translationPack:s.pack,bilingual:s.bilingual.isChecked()});
  function translate(){
    const s=session;
    if(!s.pack){status('need',{},true);command('select').focus();return;}
    return work(async(signal,onProgress)=>{
      const pages=await translatePages(s.pages,{...settings(s),signal,onProgress});
      signal.throwIfAborted();
      for(const [i,p] of s.pages.entries())if(p.edited)pages[i]={...pages[i],translation:p.translation,edited:true};
      s.pages=pages;s.translated=true;
      status('done');page();
      if(innerWidth<700)s.result.textarea.scrollIntoView({block:'center'});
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
        await sheet({file,total:pageCount},0,signal);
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
    if(key==='close')return dismiss();
    if(s.controller||!secure())return;
    if(key==='select')$('Pack').click();
    else if(key==='upload')$('File').click();
    else if(key==='swap')route(s.to,s.from);
    else if(key==='reset'){
      s.pages=[row()];s.index=0;s.translated=false;page();status('intro');s.input.focus();
    }else if(key==='back'||key==='next'){
      const offset=key==='back'?-1:1;
      if(s.pdf)return work(signal=>sheet(s.pdf,s.pdf.index+offset,signal));
      s.index+=offset;page();
    }else if(key==='run')translate();
    else if(key==='copy'){
      try{
        await navigator.clipboard.writeText(s.pages[s.index].translation);
        if(session===s)status('copied');
      }catch{if(session===s){s.result.textarea.select();status('selected');}}
    }else if(key==='preview')output('pdf');
    else if(key==='editing'){
      s.pdf=null;$('PageImage').removeAttribute('src');d.scrollTop=0;update();
    }else if(key==='save')download(s.pdf.file);
    else if(key==='txt'||key==='json')output(key);
  });
  d.addEventListener('cancel',dismiss);d.addEventListener('close',()=>{if(!d.open)dismiss();});
  window.addEventListener('pagehide',dismiss);
  if(globalThis.Pdf4AgentPrivacy?.sensitive){
    const check=()=>{if(!secure())dismiss();};
    window.addEventListener('online',check);
    new MutationObserver(check).observe(document.documentElement,{attributes:true,attributeFilter:['data-privacy-gate']});
  }
  return open;
}
