/*! Model4Agent | MIT | One approved action per disposable connector. No storage or redirects. */
(() => {
  'use strict';
  const api=globalThis.Model4AgentProviders;
  if (parent===window) return;
  let used=false;
  addEventListener('message',async e=>{
    if(used||e.source!==parent||(location.protocol==='file:'?!['null','file://'].includes(e.origin):e.origin!==location.origin)||e.data?.kind!=='m4a-request'||!e.ports[0])return;
    used=true;
    const port=e.ports[0], ctl=new AbortController();
    port.onmessage=()=>ctl.abort();
    addEventListener('pagehide',()=>ctl.abort(),{once:true});
    const timeout=setTimeout(()=>ctl.abort(),120000);
    const {provider,route,action,code,body}=e.data;
    try {
      const service=api.find(provider);
      if(!['direct','relay'].includes(route)||!['chat','models'].includes(action)||
        (!service.local&&(route==='direct'||action!=='chat')))throw Error('input');
      const direct=route==='direct';
      if(!direct&&!/^[a-f0-9]{32}$/.test(code))throw Error('pair');
      if(action==='chat')api.validate(service,body);
      // Only explicit, read-only loopback discovery can repeat. Never replay chat.
      let listRetried=false;
      async function request(url,post=false) {
        const headers={};
        if(!direct)headers.Authorization='Bearer '+code;
        if(post)headers['Content-Type']='application/json';
        const read=()=>fetch(url,{method:post?'POST':'GET',headers,body:post?JSON.stringify(body):undefined,
          signal:ctl.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
        let r;
        const discovery=service.local&&action==='models'&&!post;
        try{r=await read()}catch(error){
          if(!discovery||ctl.signal.aborted)throw error;
        }
        if(discovery&&(!r||[502,503,504].includes(r.status))){
          r?.body?.cancel().catch(()=>{});
          await new Promise(resolve=>setTimeout(resolve,350));
          if(ctl.signal.aborted)throw Error('timeout');
          listRetried=true;
          try{r=await read()}catch{throw Error(ctl.signal.aborted?'timeout':'inventory')}
        }
        if(!r.ok) {
          if(direct&&[401,403].includes(r.status))throw Error('auth');
          if(direct&&r.status===429)throw Error('limit');
          if(discovery&&[502,503,504].includes(r.status))throw Error('inventory');
          const reason=!direct?(await r.json().catch(()=>({}))).error:'';
          throw Error(['pair','auth','missing','busy','limit','model','timeout','format','upstream'].includes(reason)?reason:'upstream');
        }
        if(Number(r.headers.get('Content-Length'))>2097152)throw Error('format');
        try{return await r.json()}catch{throw Error(ctl.signal.aborted?'timeout':'format')}
      }
      let result;
      if(!direct)result=await request(api.relay+'/'+provider+'/'+action,action==='chat');
      else {
        const models=api.localModels(service,await request(service.list));
        if(action==='models')result={models};
        else {
          if(!models.includes(body.model))throw Error('model');
          result={text:api.decode(service,await request(service.url,true))};
        }
      }
      if(action==='chat'&&(typeof result.text!=='string'||!result.text.trim()||result.text.length>65536))throw Error('format');
      if(action==='models'&&(!Array.isArray(result.models)||!result.models.every(api.validModel)))throw Error('format');
      if(action==='models')result={models:result.models,retried:listRetried};
      port.postMessage({result});
    }catch(e){
      const error=['inventory','auth','pair','missing','model','limit','busy','upstream','format','input','timeout'].includes(e.message)?
        e.message:ctl.signal.aborted?'timeout':'connect';
      port.postMessage({error});
    }finally{clearTimeout(timeout);port.close();}
  });
})();
