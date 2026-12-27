/*! Model4Agent | MIT | Approval UI and one-use loopback connector. */
(() => {
  'use strict';
  const api=globalThis.Model4AgentProviders;
  const here=new URL('.',document.currentScript.src);
  const modes={device:'瀏覽器離線',local:'本機伺服器',cloud:'雲端 API',hybrid:'混合模式'};
  const reasons={
    inventory:'重試後仍無法讀取模型清單，請確認本機服務已啟動。',
    pair:'請填入本機中繼程式顯示的 32 位配對碼，請勿輸入 API 金鑰。',
    auth:'服務拒絕驗證。請檢查中繼程式的金鑰或帳戶權限。',
    missing:'本機中繼程式沒有這個服務的金鑰。請設定環境變數後重新啟動。',
    limit:'服務流量或額度已達上限。請稍後再試。',
    timeout:'連線或推論逾時，請確認本機服務或稍後再試。',
    connect:'無法連線。請檢查中繼程式、瀏覽器本機網路權限與服務的跨來源設定。',
    model:'模型不在可用清單中，請確認模型代號、下載狀態與權限。',
    busy:'本機中繼程式正在處理其他請求。',
    input:'請確認模型代號、問題與輸出上限。',
    upstream:'服務沒有完成請求。請確認服務、模型代號、額度與網路狀態。',
    format:'服務回應格式不符或沒有文字內容。請確認模型與輸出上限。',
    private:'敏感模式禁止連線。'
  };
  const failure=reason=>Object.assign(new Error(reasons[reason]||reasons.connect),{safeMessage:reasons[reason]||reasons.connect});
  const abort=()=>new DOMException('已取消。','AbortError');
  let sealed=location.hash==='#private';
  const connections=new Set();
  function seal(){
    if(location.hash!=='#private')return;
    sealed=true;
    for(const item of connections)item.lock();
  }
  addEventListener('hashchange',seal);
  addEventListener('pagehide',()=>{for(const item of connections)item.reset();});
  const blocked=()=>sealed||location.hash==='#private';
  // The app's CSP cannot connect externally. Only the bundled connector can access loopback.
  function exchange(data,signal){
    return new Promise((resolve,reject)=>{
      if(blocked()||signal.aborted)return reject(abort());
      const frame=document.createElement('iframe'), channel=new MessageChannel();
      const url=new URL('bridge.html',here);
      frame.hidden=true;
      frame.title='Model4Agent 本機連線';
      frame.referrerPolicy='no-referrer';
      const timer=setTimeout(()=>done(failure('timeout')),125000);
      let settled=false;
      function done(error,result) {
        if(settled)return;
        settled=true;
        clearTimeout(timer);
        signal.removeEventListener('abort',stop);
        channel.port1.close();
        frame.remove();
        if(error)reject(error);else resolve(result);
      }
      function stop(){channel.port1.postMessage('abort');done(abort());}
      channel.port1.onmessage=({data:reply})=>{
        if(blocked()||signal.aborted)return stop();
        done(reply?.error?failure(reply.error):null,reply?.result);
      };
      frame.addEventListener('load',()=>{
        if(settled||blocked()||signal.aborted)return stop();
        try{
          frame.contentWindow.postMessage({kind:'m4a-request',...data},url.protocol==='file:'?'*':url.origin,[channel.port2]);
        }catch{done(failure('connect'));}
      },{once:true});
      frame.onerror=()=>done(failure('connect'));
      signal.addEventListener('abort',stop,{once:true});
      frame.src=url.href;
      document.body.append(frame);
    });
  }
  function mount(host,{privateSession=false,onChange=()=>{}}={}) {
    const ui=globalThis.ModelBricks||globalThis.KnowledgeBricks;
    const components=[],controls=[];
    let locked=privateSession||blocked(),mode='device',service=api.find('ollama'),route='relay',disabled=false,job=null;
    const el=(parent,tag,cls,text)=>{
      const node=document.createElement(tag);
      if(cls)node.className=cls;
      if(text)node.textContent=text;
      parent.append(node);
      return node;
    };
    function brick(slot,type,opts,id,group=components){
      const v=new ui[type](opts);
      v.mount(slot);
      v.element.dataset.bricksMounted=type;
      if(id)v.element.id=id;
      group.push(v);
      if(group===components)controls.push(v);
      return v;
    }
    const items=obj=>Object.entries(obj).map(([value,label])=>({value,label}));
    function dropdown(slot,id,label,choices,value,handler){
      const box=el(slot,'div','m4a-field');
      el(box,'span',null,label);
      const v=brick(box,'Dropdown',{size:'large',items:choices,value,onChange:x=>{
        if(!x){v.setValue(v.last);return;}
        if(v.last!==x){v.last=x;handler(x);}
      }},id);
      v.last=value;
      v.selector.setAttribute('aria-label',label);
      v.box=box;
      return v;
    }
    function set(v,value){v.last=value;v.setValue(value);}
    function input(slot,id,label,opts) {
      const box=el(slot,'div','m4a-field');
      el(box,'label',null,label).htmlFor=id;
      const v=brick(box,'TextInput',{size:'large',autocomplete:'off',enableSecurity:false,...opts});
      v.input.id=id;
      v.input.spellcheck=false;
      v.box=box;
      v.input.addEventListener('input',changed);
      return v;
    }
    function button(slot,id,label,handler,variant='secondary',group) {
      return brick(slot,'BasicButton',{type:'custom',styleMode:'stylesheet',variant,
        customLabel:label,showIcon:false,onClick:handler},id,group);
    }
    const root=el(host,'section','m4a-connection');
    root.setAttribute('aria-label','選擇問答方式');
    if(locked){
      el(root,'p',null,'敏感模式只使用瀏覽器離線模型，已停用所有伺服器連線。');
      return Object.freeze({mode:'device',remote:false,label:modes.device,setDisabled(){},cancel(){},reset(){},
        destroy(){root.remove();},generate:async()=>{throw failure('private');}});
    }
    const main=el(root,'div','m4a-top');
    const chooseMode=dropdown(main,'m4a-mode','問答方式',items(modes),mode,value=>{
      mode=value;
      pickProvider(mode==='local'||mode==='device'?'ollama':'openai');
    });
    const detail=el(main,'p','m4a-description');
    const config=el(root,'div','m4a-config');
    const services=()=>api.services.filter(x=>!!x.local===(mode==='local')).map(s=>({label:s.name,value:s.id}));
    const provider=dropdown(config,'m4a-provider','服務',services(),service.id,pickProvider);
    const path=dropdown(config,'m4a-route','連線方式',items({relay:'本機中繼',direct:'直接連線'}),route,value=>{
      route=value;
      pair.clear();
      sync();
      changed();
    });
    const pair=input(config,'m4a-pair','本次配對碼',{type:'password',autocomplete:'new-password',maxLength:64,placeholder:'中繼程式顯示的 32 位代碼'});
    const model=input(config,'m4a-model','實際使用的模型代號',{maxLength:160,placeholder:'輸入完整模型代號'});
    const tokens=input(config,'m4a-max','回覆詞元上限',{type:'number',value:'512'});
    tokens.input.min='1';tokens.input.max='2048';tokens.input.step='1';
    const scan=button(config,'m4a-list','讀取本機模型',list);
    const options=dropdown(config,'m4a-choices','從清單帶入代號',[],null,id=>{model.setValue(id);changed();});
    model.input.addEventListener('input',()=>{if(model.input.value!==options.last)set(options,null);});
    const help=el(root,'p','m4a-help'),docs=el(root,'a','m4a-docs','查看配對與金鑰設定');
    docs.href=new URL('CONNECT.md',here).href;
    docs.target='_blank';docs.rel='noreferrer noopener';
    const info=el(root,'p','m4a-feedback');
    info.setAttribute('role','status');
    let count=0;
    function changed(){
      if(job)cancel();
      info.textContent='';
      if(!locked)onChange();
    }
    function fillOptions(names){
      count=names.length;
      options.setItems(names.map(value=>({value,label:value})));
      set(options,names[0]||null);
      model.setValue(names[0]||'');
      options.box.hidden=!count;
    }
    function pickProvider(id){
      service=api.find(id);
      provider.setItems(services());
      set(provider,id);
      route='relay';
      set(path,route);
      fillOptions(service.examples||[]);
      sync();
      changed();
    }
    function sync(){
      if(locked)return;
      const offline=mode==='device',local=mode==='local';
      config.hidden=help.hidden=docs.hidden=offline;
      path.box.hidden=scan.element.hidden=!local;
      pair.box.hidden=route==='direct';
      options.box.hidden=!count;
      const text={
        device:'只在這個分頁處理。模型檔由你選取，不需連線。',
        local:'在本機伺服器生成回答。只選擇可信任的本機模型，請確認伺服器沒有轉送設定。',
        cloud:'在瀏覽器選出原文，確認後交給雲端模型回答。供應商可能保留內容或計費。',
        hybrid:'先在本機檢索，可搭配向量與重排模型。確認後只傳送預覽中的問題與原文給雲端。'
      };
      detail.textContent=text[mode];
      help.textContent=route==='direct'?'直接連到 '+new URL(service.url).origin+'。需要服務允許此網頁來源。若受限，請改用本機中繼。':
        '在模型資料夾執行 node relay.mjs，填入本次配對碼。'+
        (local?'「讀取本機模型」只取得清單，沒有文件內容。':'在中繼端設定 '+service.key+'。請勿在網頁填寫 API 金鑰。模型範例依帳號權限而定。');
      for(const v of controls)v.setDisabled(disabled||!!job);
    }
    const getCode=()=>{
      const code=route==='direct'?'':pair.input.value.trim();
      if(route!=='direct'&&!/^[a-f0-9]{32}$/.test(code))throw failure('pair');
      return code;
    };
    function cancel(){
      if(job){const prev=job;job=null;prev.abort();}
      info.textContent='';
      sync();
    }
    function reset(){
      cancel();
      if(locked)return;
      mode='device';route='relay';service=api.find('ollama');
      pair.clear();model.clear();tokens.setValue('512');
      set(chooseMode,mode);
      set(path,route);
      fillOptions([]);
      sync();
    }
    async function list(e){
      if(!e.isTrusted||locked||blocked()||job||disabled||mode!=='local')return;
      const task=job=new AbortController();
      sync();
      info.textContent='正在讀取本機模型清單…';
      try{
        const result=await exchange({provider:service.id,route,code:getCode(),action:'models'},task.signal);
        if(task!==job)return;
        fillOptions(result.models);
        info.textContent=(result.retried?'已重試一次。':'')+(count?'已取得 '+count+' 個模型，請確認選用的模型支援對話。':'本機服務沒有可用的模型。');
        onChange();
      }catch(e){if(task===job)info.textContent=e.safeMessage||reasons.connect;}
      finally{if(task===job){job=null;sync();}}
    }
    function approve(payload,signal) {
      return new Promise((resolve,reject)=>{
        if(signal.aborted||locked||blocked())return reject(abort());
        const group=[],body=document.createDocumentFragment();
        const heading=el(body,'h2',null,'確認本次傳送');
        heading.id='m4a-review';
        el(body,'p',null,modes[mode]+' · '+service.name+' · '+payload.body.model);
        el(body,'p','m4a-dest',(route==='relay'?api.relay+' → ':'')+service.url);
        el(body,'p',null,service.local?'這些文字會離開分頁，交由指定的本機服務處理。':
          '這些文字會送到雲端。請先核對是否含個資或機密內容，服務商可能保留資料並計費。');
        el(body,'h3',null,'完整請求內容');
        const shown=JSON.stringify(payload.body,null,2).replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
        el(body,'pre',null,shown).id='m4a-payload';
        el(body,'p',null,'只授權這一次。送出後停止等待無法收回已傳送的內容。');
        const actions=el(body,'div','m4a-approval');
        const dlg=brick(document.body,'NativeDialog',{labelledBy:heading.id,content:body,
          onCancel:e=>{e.preventDefault();finish(false);},onClose:()=>finish(false)},'m4a-preview',group);
        let done=false;
        function finish(yes) {
          if(done)return;
          done=true;
          signal.removeEventListener('abort',decline);
          const allow=yes&&!locked&&!blocked()&&!signal.aborted&&dlg.element.open&&document.visibilityState!=='hidden';
          group.reverse().forEach(v=>v.destroy());
          if(allow)resolve();else reject(abort());
        }
        const decline=()=>finish(false);
        const back=button(actions,'m4a-decline','取消',decline,'secondary',group);
        button(actions,'m4a-confirm','確認並送出',e=>{if(e.isTrusted)finish(true);},'primary',group);
        signal.addEventListener('abort',decline,{once:true});
        dlg.showModal();
        back.element.focus({preventScroll:true});
        dlg.element.scrollTop=0;
      });
    }
    async function generate({system='',prompt},{signal,onProgress}={}) {
      if(locked||blocked()||mode==='device')throw failure('private');
      if(job)throw failure('busy');
      if(signal?.aborted)throw abort();
      const code=getCode();
      let body;
      try{body=api.encode(service,model.input.value.trim(),system,prompt,Number(tokens.input.value));}
      catch{throw failure('input');}
      const task=job=new AbortController();
      const payload={provider:service.id,route,code,body,action:'chat'};
      const stop=()=>task.abort();
      signal?.addEventListener('abort',stop,{once:true});
      sync();
      try{
        onProgress?.({phase:'請核對本次傳送內容'});
        await approve(payload,task.signal);
        if(task!==job||blocked()||task.signal.aborted)throw abort();
        onProgress?.({phase:'已確認，正在等待模型回覆…'});
        const reply=await exchange(payload,task.signal);
        if(task!==job||blocked()||task.signal.aborted)throw abort();
        return reply.text;
      }finally{
        signal?.removeEventListener('abort',stop);
        if(task===job){job=null;sync();}
      }
    }
    const control=Object.freeze({
      get mode(){return mode;},get busy(){return !!job;},get remote(){return mode!=='device'&&!locked;},
      get label(){return mode==='device'?modes.device:service.name;},
      cancel,reset,generate,setDisabled(value){disabled=!!value;sync();},
      lock(){reset();locked=true;root.hidden=true;},
      destroy(){reset();connections.delete(control);components.reverse().forEach(c=>c.destroy());root.remove();}
    });
    connections.add(control);
    sync();
    return control;
  }
  globalThis.Model4AgentConnection=Object.freeze({mount});
})();
