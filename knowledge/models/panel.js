/*! Model4Agent · MIT · Uses public Bricks4Agent components in both hosts. */
(() => {
  'use strict';
  const api=globalThis.Model4Agent;
  const kinds={llm:'文件問答',embedding:'語意向量',reranker:'段落重排'};
  const labels={llm:'LLM',embedding:'Embedding',reranker:'Reranker'};
  const size=m=>m.bytes>=2**30?(m.bytes/2**30).toFixed(2)+' GiB':(m.bytes/2**20).toFixed(1)+' MiB';
  function mount(host,{compact=false,privateSession=false,onChange=()=>{},onSelect=()=>{}}={}) {
    const ui=globalThis.ModelBricks||globalThis.KnowledgeBricks;
    const instances=[], controls=[], rows=[], states=[];
    let disabled=false, loading=null, destroyed=false, selected=api.catalog[0], selector;
    function el(parent,tag,cls,text) {
      const node=document.createElement(tag);
      if(cls)node.className=cls;
      if(text)node.textContent=text;
      parent.append(node);
      return node;
    }
    function brick(parent,type,options,id) {
      const view=new ui[type](options);
      view.mount(parent);
      view.element.dataset.bricksMounted=type;
      if (id) view.element.id=id;
      instances.push(view);
      return view;
    }
    function button(parent,id,label,onClick,variant='plain',icon) {
      const b=brick(parent,'BasicButton',{styleMode:'stylesheet',type:'custom',customLabel:label,
        showIcon:!!icon,icon,variant,onClick},id);
      controls.push(b);
      return b;
    }
    const root=el(host,'div','m4a'+(compact?' m4a-compact':''));
    const list=el(root,'div','m4a-list');
    if(compact) {
      selector=brick(list,'Dropdown',{size:'large',value:selected.id,
        items:api.catalog.map(m=>({value:m.id,label:kinds[m.kind]+' · '+m.name})),
        onChange:value=>choose(api.catalog.find(m=>m.id===value))},'m4a-select');
      selector.selector.setAttribute('aria-label','選擇要下載的模型');
      controls.push(selector);
    } else {
      for(const kind of Object.keys(kinds)){
        const group=el(list,'section','m4a-group');
        const title=el(group,'h3',null,kinds[kind]);
        el(title,'span',null,labels[kind]);
        for(const m of api.catalog.filter(e=>e.kind===kind)){
          const line=el(group,'div','m4a-row');
          const item=button(line,'m4a-pick-'+m.id,m.name,()=>choose(m),'text');
          const detail=el(line,'span','m4a-meta',size(m));
          item.element.setAttribute('aria-describedby',detail.id='m4a-size-'+m.id);
          rows.push({m,line,item,detail});
        }
      }
    }
    const detail=el(root,'section','m4a-detail');
    detail.setAttribute('aria-label','模型資訊與載入');
    const headline=el(detail,'div','m4a-headline');
    const origin=el(headline,'span','m4a-origin');
    const badge=el(headline,'span','m4a-badge');
    const title=el(detail,'h2','m4a-title');
    const description=el(detail,'p','m4a-desc');
    const stats=el(detail,'dl','m4a-spec');
    const specs=['下載大小','記憶體','語言','授權'].map(key=>{
      const cell=el(stats,'div');el(cell,'dt',null,key);return el(cell,'dd');
    });
    let route='auto';
    const compute=brick(detail,'Dropdown',{size:'large',value:route,
      items:[{value:'auto',label:'自動選擇運算裝置'},{value:'gpu',label:'優先使用 WebGPU'},{value:'cpu',label:'只使用 CPU'}],
      onChange:value=>{route=value}},'m4a-compute');
    compute.selector.setAttribute('aria-label','下次載入模型使用的運算裝置');
    controls.push(compute);
    const guidance=el(detail,'p','m4a-desc');
    compute.selector.setAttribute('aria-describedby',guidance.id='m4a-device-hint');
    const deviceName=kind=>{
      const state=api.backend(kind);
      if(!state)return '';
      if(state.backend==='webgpu')return 'WebGPU';
      if(['int8-cpu','requested'].includes(state.reason))return 'CPU';
      if(state.reason==='gpu-resource')return 'CPU（加速檔載入失敗）';
      if(state.reason==='gpu-integrity')return 'CPU（加速檔驗證失敗）';
      if(state.reason?.endsWith('-timeout'))return 'CPU（加速逾時）';
      if(state.reason==='gpu-worker')return 'CPU（執行緒啟動失敗）';
      if(state.reason==='gpu-device'||state.reason==='gpu-adapter')return 'CPU（顯示裝置未就緒）';
      if(state.reason==='gpu-session')return 'CPU（模型初始化失敗）';
      if(state.reason==='gpu-no-dispatch')return 'CPU（GPU 未執行運算）';
      if(state.reason==='gpu-run')return 'CPU（GPU 運算中斷）';
      if(['gpu-lost','gpu-validation','gpu-init'].includes(state.reason))return 'CPU（GPU 啟動失敗）';
      return 'CPU（自動切換）';
    };
    const actions=el(detail,'div','m4a-actions');
    const download=el(actions,'a','m4a-link');
    download.id='m4a-download';
    download.rel='noopener noreferrer';
    download.referrerPolicy='no-referrer';
    download.hidden=privateSession;
    const picker=brick(actions,'FileInput',{multiple:false,accept:'.zip,application/zip',onChange(files) {
      const [file]=Array.from(files);
      picker.clear();
      if(file&&!loading&&!disabled)load(file);
    }},'m4a-file');
    picker.element.hidden=true;
    button(actions,'m4a-import','載入模型 ZIP',()=>picker.element.click(),'primary','upload');
    const cancelBtn=button(actions,'m4a-cancel','取消載入',cancel,'secondary');
    controls.pop();
    const note=el(detail,'p','m4a-note');
    note.textContent=privateSession?'敏感模式僅可使用現有 ZIP，關閉問答即卸載。':
      '下載進度請看瀏覽器。保留 ZIP 原檔，載入時會自動辨識模型。';
    const progress=brick(detail,'Progress',{controlOnly:true,max:100,value:0},'m4a-progress');
    progress.element.setAttribute('aria-label','核對與載入進度');
    const status=el(detail,'p','m4a-status');
    status.id='m4a-status';
    status.setAttribute('role','status');
    const source=el(detail,'details','m4a-source');
    el(source,'summary',null,compact?'規格、授權、來源與 SHA-256':'來源與 SHA-256');
    if(compact)source.append(stats);
    const repo=el(source,privateSession?'span':'a');
    if (!privateSession) {repo.target='_blank';repo.rel='noopener noreferrer';}
    const hash=el(source,'code');
    const shelf=el(root,'section','m4a-shelf');
    shelf.setAttribute('aria-label','本次已載入模型');
    if(!compact)el(shelf,'h2',null,'本次載入');
    for (const kind of Object.keys(kinds)) {
      const row=el(shelf,'div','m4a-active');
      el(row,'span',null,kinds[kind]);
      const current=el(row,'strong');
      const remove=button(row,'m4a-unload-'+kind,'卸載',()=>api.unload(kind),'text');
      remove.element.setAttribute('aria-label','卸載'+kinds[kind]+'模型');
      states.push({kind,row,current,remove});
    }
    function selectInfo() {
      const m=selected;
      title.textContent=m.name;
      guidance.textContent='下次載入時套用。'+(m.kind==='llm'?'自動模式優先使用支援半精度的顯示卡。':'向量與重排預設使用 CPU，短文通常較快。')+'WebGPU 無法執行時會改用 CPU。';
      origin.textContent=m.publisher+' · '+m.variant;
      badge.textContent=api.active(m.kind)?.id===m.id?'已載入':labels[m.kind];
      description.textContent=m.use+(compact?' '+m.memory+'。':'');
      [size(m),m.memory,m.languages,m.license].forEach((value,i)=>specs[i].textContent=value);
      download.textContent='下載 '+size(m);
      if(!privateSession)download.href=m.url;
      repo.textContent=m.repo;
      if(!privateSession)repo.href='https://huggingface.co/'+m.repo+'/tree/'+m.revision;
      hash.textContent=m.archive+'\n'+m.sha256;
      for(const {m:model,item,line,detail} of rows) {
        const active=api.active(model.kind)?.id===model.id;
        line.dataset.selected=String(model.id===m.id);
        item.element.setAttribute('aria-pressed',String(model.id===m.id));
        detail.textContent=active?'已載入':size(model);
      }
      for(const {kind,row,current,remove} of states) {
        const entry=api.active(kind);
        current.textContent=entry?entry.name+' · '+deviceName(kind):'尚未載入';
        row.hidden=compact&&!entry;
        row.dataset.loaded=String(!!entry);
        remove.element.hidden=!entry;
      }
      shelf.hidden=compact&&!states.some(s=>!s.row.hidden);
    }
    function choose(m) {
      if(!m){selector?.setValue(selected.id);return;}
      if(m===selected)return;
      selected=m;
      selector?.setValue(m.id);
      if (!loading) announce('');
      source.open=false;
      selectInfo();
      onSelect(m);
    }
    function sync(){
      controls.forEach(b=>b.setDisabled(disabled||!!loading));
      cancelBtn.element.hidden=!loading;
      progress.element.hidden=!loading;
      picker.element.disabled=disabled||!!loading;
      selectInfo();
    }
    function announce(text,error=false) {
      status.textContent=text;
      status.dataset.error=String(error);
      status.hidden=!text;
    }
    function event(state,entry,message='') {
      if(destroyed)return;
      announce(message,state==='error');
      sync();
      onChange({state,kind:entry?.kind,entry,message});
    }
    function cancel(){
      if(!loading)return;
      const {entry}=loading;
      loading=null;
      api.unload(entry.kind);
      event('abort',entry,'已取消載入。');
    }
    async function load(file) {
      let entry;
      try {entry=api.identify(file);}
      catch(e){event('error',null,e.message);return}
      choose(entry);
      const job=loading={entry};
      progress.setValue(0);
      event('loading',entry,'核對離線包…');
      if(loading!==job)return;
      try {
        await api.load(file,{id:entry.id,backend:route,onProgress:({phase,percent})=>{
          if(loading!==job)return;
          progress.setValue(percent);
          announce(phase+' · '+percent+'%');
        }});
        if(loading!==job)return;
        loading=null;
        event('ready',entry,entry.name+' 已就緒，使用 '+deviceName(entry.kind)+'。');
      } catch(e) {
        if(loading!==job)return;
        loading=null;
        event(e.name==='AbortError'?'abort':'error',entry,e.message);
      }
    }
    const off=api.subscribe(({state,kind,entry})=>{
      if(state==='backend'&&!loading)announce(entry.name+' 已改用 CPU。');
      if(!loading && state==='unload')event(state,entry,'已卸載'+kinds[kind]+'模型。');
      else selectInfo();
    });
    sync();
    return {get busy(){return !!loading;},get selected(){return selected;},
      setDisabled(value){disabled=!!value;sync();},cancel,
      destroy(){destroyed=true;off();cancel();instances.reverse().forEach(c=>c.destroy());root.remove();}};
  }
  globalThis.Model4AgentPanel=Object.freeze({mount,kinds:Object.freeze(kinds)});
})();
