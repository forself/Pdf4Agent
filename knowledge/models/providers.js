/*! Model4Agent | MIT | Shared allowlist for UI, connector and optional loopback relay. */
(() => {
  'use strict';
  const relay='http://127.0.0.1:17431';
  const services=[
    {id:'ollama',name:'Ollama',local:true,url:'http://127.0.0.1:11434/api/chat',list:'http://127.0.0.1:11434/api/tags'},
    {id:'lmstudio',name:'LM Studio',local:true,url:'http://127.0.0.1:1234/v1/chat/completions',list:'http://127.0.0.1:1234/v1/models',key:'LM_API_TOKEN'},
    {id:'openai',name:'OpenAI',url:'https://api.openai.com/v1/chat/completions',key:'OPENAI_API_KEY',examples:['gpt-4.1-mini','gpt-4.1']},
    {id:'anthropic',name:'Anthropic Claude',url:'https://api.anthropic.com/v1/messages',key:'ANTHROPIC_API_KEY',examples:['claude-haiku-4-5-20251001','claude-haiku-5-5']},
    {id:'gemini',name:'Google Gemini',url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',key:'GEMINI_API_KEY',examples:['gemini-4-neon','gemini-4-carbon']},
    {id:'deepseek',name:'DeepSeek',url:'https://api.deepseek.com/chat/completions',key:'DEEPSEEK_API_KEY',examples:['deepseek-flash','deepseek-v4-pro']}
  ];
  for(const s of services){Object.freeze(s.examples||[]);Object.freeze(s);}
  Object.freeze(services);
  function find(id){
    const service=services.find(s=>s.id===id);
    if(!service)throw Error('provider');
    return service;
  }
  const validModel=m=>typeof m==='string' && /^[a-zA-Z0-9_][a-zA-Z0-9._:@+/-]{0,159}$/.test(m);
  function localModels(service,data) {
    const list=service.id==='ollama'?data.models:data.data;
    if (!service.local||!Array.isArray(list))throw Error('format');
    return [...new Set(list.slice(0,1000).filter(m=>m&&!m.remote_host&&!m.remote_model&&!m.remote)
      .map(m=>service.id==='ollama'?m.name:m.id)
      .filter(m=>validModel(m)&&!/(?:^|[:._/-])cloud(?:$|[:._/-])/i.test(m)))];
  }
  function encode(service,model,system,prompt,tokens) {
    if(!validModel(model)||typeof system!=='string'||typeof prompt!=='string'||!prompt.trim()||
      prompt.length+system.length>8192||!Number.isInteger(tokens)||tokens<1||tokens>2048)throw Error('input');
    const user={role:'user',content:prompt};
    const messages=system?[{role:'system',content:system},user]:[user];
    switch(service.id) {
      case 'anthropic': return {model,max_tokens:tokens,...system?{system}:{},messages:[user]};
      case 'ollama': return {model,messages,stream:false,options:{num_predict:tokens}};
      case 'openai': return {model,messages,max_completion_tokens:tokens};
      default: return {model,messages,max_tokens:tokens};
    }
  }
  // Only one user turn and optional system instructions. No tools, URLs, files or history.
  function validate(service,body) {
    const messages=body.messages;
    if (!Array.isArray(messages)||!messages.length||messages.length>2)throw Error('input');
    const system=service.id==='anthropic'?body.system:messages.length===2?messages[0].content:'';
    const tokens=body.max_tokens??body.max_completion_tokens??body.options?.num_predict;
    const expected=encode(service,body.model,system??'',messages.at(-1).content,tokens);
    if(JSON.stringify(body)!==JSON.stringify(expected))throw Error('input');
    return expected;
  }
  function decode(service,data) {
    let text;
    switch(service.id) {
      case 'anthropic': text=data.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n'); break;
      case 'ollama': text=data.message?.content; break;
      default: text=data.choices?.[0]?.message?.content;
    }
    if(typeof text!=='string'||!text.trim()||text.length>65536)throw Error('format');
    return text.trim();
  }
  globalThis.Model4AgentProviders=Object.freeze({relay,services,find,validModel,localModels,encode,validate,decode});
})();
