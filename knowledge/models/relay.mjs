/*! Model4Agent | MIT | Optional loopback companion, Node.js 22+; no npm dependencies. */
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import './providers.js';

const api=globalThis.Model4AgentProviders;
const parse=text=>JSON.parse(text);
function matches(code,header) {
  if(typeof header!=='string'||!/^Bearer [a-f0-9]{32}$/.test(header))return false;
  return timingSafeEqual(Buffer.from('Bearer '+code),Buffer.from(header));
}
function permitted(origin){
  return origin==='null'||origin==='https://forself.github.io'||
    /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/.test(origin);
}
async function read(stream,limit){
  let length=0;
  const buffers=[];
  for await(const b of stream){
    length+=b.length;
    if(length>limit)throw Error('format');
    buffers.push(b);
  }
  return parse(Buffer.concat(buffers).toString('utf8'));
}
async function forward(service,body,env,signal) {
  const key=service.key&&env[service.key];
  if(!service.local&&!key)throw Error('missing');
  const headers={};
  if(key) {
    if(service.id==='anthropic'){
      headers['x-api-key']=key;
      headers['anthropic-version']='2023-06-01';
    }else headers.Authorization='Bearer '+key;
  }
  async function call(url,payload) {
    const options={method:payload?'POST':'GET',headers:{...headers},redirect:'error',signal};
    if(payload) {
      options.headers['Content-Type']='application/json';
      options.body=JSON.stringify(payload);
    }
    const r=await fetch(url,options);
    if(!r.ok){
      await r.body?.cancel();
      throw Error([401,403].includes(r.status)?'auth':r.status===429?'limit':r.status===404?'model':'upstream');
    }
    return read(r.body,2097152);
  }
  if(service.local) {
    const models=api.localModels(service,await call(service.list));
    if(!body)return {models};
    if(!models.includes(body.model))throw Error('model');
  }
  return {text:api.decode(service,await call(service.url,body))};
}
export function relay({env=process.env}={}){
  const code=randomBytes(16).toString('hex');
  let active=false;
  const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    const reply=(status,data)=>{
      if(!res.destroyed)res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff'}).end(data?JSON.stringify(data):undefined);
    };
    const origin=req.headers.origin;
    if(req.headers.host!=='127.0.0.1:'+server.address().port||!permitted(origin))return reply(403);
    const path=/^\/([a-z]+)\/(models|chat)$/.exec(req.url);
    const service=api.services.find(s=>s.id===path?.[1]);
    if(!service||(!service.local&&path[2]!=='chat'))return reply(404);
    const method=path[2]==='chat'?'POST':'GET';
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    if(req.method==='OPTIONS'){
      if(req.headers['access-control-request-method']!==method)return reply(403);
      res.setHeader('Access-Control-Allow-Methods',method);
      res.setHeader('Access-Control-Allow-Headers','authorization,content-type');
      res.setHeader('Access-Control-Allow-Private-Network','true');
      return reply(204);
    }
    if(req.method!==method)return reply(405);
    if(!matches(code,req.headers.authorization))return reply(401,{error:'pair'});
    if(active)return reply(409,{error:'busy'});
    let body;
    if(method==='POST'){
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(415);
      if(Number(req.headers['content-length'])>65536)return reply(413);
      try{body=api.validate(service,await read(req,65536));}
      catch{return reply(400,{error:'input'});}
    }
    if(active)return reply(409,{error:'busy'});
    active=true;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),115000);
    res.on('close',()=>controller.abort());
    try{
      const result=await forward(service,body,env,controller.signal);
      reply(200,result);
    }catch(e){
      const error=controller.signal.aborted?'timeout':
        ['missing','model','auth','limit','format','upstream'].includes(e.message)?e.message:'upstream';
      reply(502,{error});
    }finally{clearTimeout(timer);active=false;}
  });
  server.on('clientError',(_,socket)=>socket.destroy());
  return {server,code};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {server,code}=relay();
  server.on('error',()=>{console.error('Cannot open 127.0.0.1:17431. Check for an existing relay.');process.exitCode=1;});
  server.listen(17431,'127.0.0.1',()=>{
    console.log('Model4Agent · 127.0.0.1:17431 · Ctrl+C to stop');
    console.log('Pairing code / 本次配對碼  '+code);
    console.log('Keep private. Only enter the code on a trusted device and page. Do not share your API key.');
  });
}
