import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export class MCPClient {
  constructor(workspace,args=[],env={}){
    this.serial=0;this.pending=new Map();this.messages=[];this.notifications=[];this.stderr='';this.invalid=[];
    this.child=spawn(process.execPath,[path.join(root,'mcp/server.mjs'),'--workspace',workspace,...args],{cwd:root,env:{...process.env,...env},stdio:['pipe','pipe','pipe'],windowsHide:true});
    this.child.stderr.on('data',chunk=>{this.stderr+=chunk.toString();});
    let buffer='';this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let packet;try{packet=JSON.parse(line);}catch{this.invalid.push(line);continue;}this.messages.push(packet);if(packet.id!==undefined&&this.pending.has(packet.id)){const p=this.pending.get(packet.id);this.pending.delete(packet.id);clearTimeout(p.timer);p.resolve(packet);}else if(packet.method){this.notifications.push(packet);this.onNotification?.(packet);}}});
    this.child.once('exit',code=>{this.exitCode=code;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error(`MCP exited ${code}: ${this.stderr}`));}this.pending.clear();});
  }
  meta(){return {'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientInfo':{name:'Pdf4Agent-verification',version:'1.0.0'},'io.modelcontextprotocol/clientCapabilities':{}};}
  send(packet){this.child.stdin.write(`${JSON.stringify(packet)}\n`);}
  notify(method,params){this.send({jsonrpc:'2.0',method,params});}
  request(method,params={},modern=true,timeout=180000){
    const id=++this.serial;
    const promise=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`MCP request timed out: ${method}`));},timeout);this.pending.set(id,{resolve,reject,timer});});
    this.send({jsonrpc:'2.0',id,method,params:modern?{...params,_meta:{...this.meta(),...params._meta}}:params});
    return {id,promise};
  }
  async call(name,arguments_,params={}){const p=await this.request('tools/call',{name:`pdf4agent.${name}`,arguments:arguments_,...params}).promise;if(p.error)throw new Error(JSON.stringify(p.error));return p.result;}
  async close(){
    if(this.exitCode!==undefined)return;
    this.child.stdin.end();await Promise.race([new Promise(resolve=>this.child.once('exit',resolve)),delay(12000)]);
    if(this.exitCode===undefined){this.child.kill();await delay(500);}
  }
}
