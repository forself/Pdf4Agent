import fs from 'node:fs/promises';
import path from 'node:path';
import {createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import os from 'node:os';
import {spawn,execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {CDP} from './cdp.mjs';
import {serveAssets} from './static.mjs';
import {inside,PolicyError,limits} from './paths.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const CHUNK=192*1024;
const attachmentKeys=['watermarkImage','editImage','signatureImage','attachmentFile','handwritingPack','uvdocPack','dictionaryFile'];
export async function findBrowser(explicit){
  const candidates=explicit?[explicit]:[
    process.env.PDF4AGENT_BROWSER,
    process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)']&&path.join(process.env['PROGRAMFILES(X86)'],'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for(const candidate of candidates.filter(Boolean)){const absolute=path.resolve(candidate);if((await fs.stat(absolute).catch(()=>null))?.isFile())return absolute;}
  throw new PolicyError('BROWSER','Install Edge/Chrome/Chromium, or set PDF4AGENT_BROWSER to its executable. No browser is downloaded automatically.');
}
export class BrowserEngine {
  constructor({browser,timeout=240000}={}){this.browser=browser;this.timeout=timeout;this.blocked=[];this.sessions=new Map();this.startPromise=null;this.closing=null;this.disposed=false;}
  active(){if(this.disposed)throw new Error('The browser engine is closed.');}
  async ready(){
    this.active();
    if(!this.startPromise)this.startPromise=this.start().catch(async error=>{await this.close();throw error;});
    return this.startPromise;
  }
  async start(){
    const executable=await findBrowser(this.browser);
    this.assets=await serveAssets(root);
    this.profile=await fs.mkdtemp(path.join(os.tmpdir(),'pdf4agent-browser-'));
    this.active();
    // An explicit local proxy prevents external connections even in worker targets;
    // Fetch interception additionally rejects other loopback ports and reports blocks.
    const args=['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--disable-default-apps','--disable-client-side-phishing-detection','--disable-domain-reliability','--disable-quic','--metrics-recording-only','--password-store=basic','--use-mock-keychain','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${this.profile}`,`--proxy-server=${this.assets.origin}`,'--proxy-bypass-list=127.0.0.1','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','about:blank'];
    this.process=spawn(executable,args,{stdio:['ignore','ignore','pipe'],windowsHide:true});
    this.process.stderr.on('data',()=>{});this.process.on('error',()=>{});
    let portInfo;
    const started=Date.now();
    // Some Edge launchers exit cleanly before their child writes DevToolsActivePort.
    while(Date.now()-started<20000){this.active();if(this.process.exitCode!==null && this.process.exitCode!==0)throw new Error('The headless browser exited during startup.');try{portInfo=(await fs.readFile(path.join(this.profile,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);if(portInfo.length>=2)break;}catch{}await delay(60);}
    if(!portInfo || portInfo.length<2)throw new Error('Timed out starting the local browser.');
    this.cdp=await new CDP(`ws://127.0.0.1:${portInfo[0]}${portInfo[1]}`).connect();
    this.cdp.on(packet=>this.event(packet));
    await this.cdp.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true});
    const {targetId}=await this.cdp.send('Target.createTarget',{url:'about:blank'});
    this.targetId=targetId;
    const deadline=Date.now()+10000;
    while(!this.sessions.get(targetId)&&Date.now()<deadline){this.active();await delay(30);}
    const attachment=this.sessions.get(targetId);
    if(!attachment)throw new Error('Cannot attach to the engine browser tab.');
    await attachment.ready;this.session=attachment.id;
    await this.cdp.send('Page.enable',{},this.session);
    await this.cdp.send('Page.navigate',{url:`${this.assets.origin}/api/runner.html`},this.session);
    const pageDeadline=Date.now()+40000;
    while(Date.now()<pageDeadline){
      this.active();
      const present=await this.evaluate('typeof window.pdf4agent?.run === "function"').catch(()=>false);
      if(present){await this.evaluate('window.pdf4agent.ready().then(()=>true)',45000);return this;}
      await delay(100);
    }
    throw new Error('The local /api/runner.html frontend API did not become ready.');
  }
  async event(packet){
    if(packet.method==='Target.attachedToTarget'){
      const {sessionId,targetInfo}=packet.params;
      const entry={id:sessionId,ready:null};this.sessions.set(targetInfo.targetId,entry);
      entry.ready=(async()=>{
        // Worker Fetch support differs across Chromium releases. The local proxy
        // remains mandatory even where this domain is unavailable.
        await this.cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]},sessionId).catch(()=>{});
        await this.cdp.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true},sessionId).catch(()=>{});
        await this.cdp.send('Runtime.runIfWaitingForDebugger',{},sessionId);
      })();
      await entry.ready;
    }else if(packet.method==='Fetch.requestPaused'){
      const {requestId,request}=packet.params;let allowed=false;
      try{const url=new URL(request.url);allowed=url.origin===this.assets.origin||['data:','blob:','about:'].includes(url.protocol);}catch{}
      if(allowed)await this.cdp.send('Fetch.continueRequest',{requestId},packet.sessionId).catch(()=>{});
      else{this.blocked.push(request.url);await this.cdp.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'},packet.sessionId).catch(()=>{});}
    }
  }
  async evaluate(expression,timeout=30000){
    const result=await this.cdp.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},this.session,timeout);
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description?.split('\n')[0]||result.exceptionDetails.text||'Frontend execution failed.');
    return result.result.value;
  }
  async upload(descriptor,target,signal){
    const bytes=descriptor.bytes;
    await this.evaluate(`(()=>{const d={name:${JSON.stringify(descriptor.name)},mime:${JSON.stringify(descriptor.mime||'')},bytes:new Uint8Array(${bytes.length})${descriptor.range!==undefined?`,range:${JSON.stringify(descriptor.range)}`:''}};${target}=d;})()`);
    for(let offset=0;offset<bytes.length;offset+=CHUNK){
      signal?.throwIfAborted();
      const encoded=Buffer.from(bytes.subarray(offset,offset+CHUNK)).toString('base64');
      await this.evaluate(`(()=>{const s=atob(${JSON.stringify(encoded)}),a=${target}.bytes;for(let i=0;i<s.length;i++)a[${offset}+i]=s.charCodeAt(i);})()`);
    }
  }
  async attachFile(pack,filename,signal,target){
    if(!pack.size)throw new PolicyError('VALIDATION_ERROR','The input file is empty.');
    // Stage exactly the bounded, already-opened descriptor into our private profile.
    // CDP gives the frontend a sliceable File without exposing a workspace URL.
    await pipeline(pack.fd.createReadStream({start:0,end:pack.size-1,autoClose:false}),
      createWriteStream(filename,{flags:'wx',mode:0o600}),{signal});
    const inputId='mcp-file';
    await this.evaluate(`(()=>{const e=document.createElement('input');e.type='file';e.hidden=true;e.id=${JSON.stringify(inputId)};document.body.append(e);})()`);
    try{
      const {root}=await this.cdp.send('DOM.getDocument',{},this.session);
      const {nodeId}=await this.cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#'+inputId},this.session);
      await this.cdp.send('DOM.setFileInputFiles',{nodeId,files:[filename]},this.session);
      await this.evaluate(`${target}={name:${JSON.stringify(pack.name)},bytes:document.getElementById(${JSON.stringify(inputId)}).files[0]};void 0`);
    }finally{await this.evaluate(`document.getElementById(${JSON.stringify(inputId)})?.remove()`).catch(()=>{});}
  }
  async execute({tool,files,options={},inspect=false,vision},signal,onProgress=()=>{}){
    await this.ready();signal?.throwIfAborted();
    if(options.officeMode==='full'||options.allowNetwork===true)throw new PolicyError('OFFLINE_ONLY','This MCP server permits offline local engines only. Choose officeMode="light".');
    const wireOptions={...options};
    for(const key of attachmentKeys)if(wireOptions[key]?.bytes)delete wireOptions[key];
    const modelKey=tool?.startsWith('transla')?'translationPack':'glmPack';
    const modelPack=wireOptions[modelKey];delete wireOptions[modelKey];
    await this.evaluate(`window.__mcpJob={files:[],options:${JSON.stringify(wireOptions)},controller:new AbortController(),done:false,events:[]}`);
    let invoked=false;const staged=[];
    const stage=(file,target)=>{const filename=path.join(this.profile,`pdf4agent-input-${staged.length}`);staged.push(filename);return this.attachFile(file,filename,signal,target);};
    try{
      if(modelPack)await stage(modelPack,`window.__mcpJob.options[${JSON.stringify(modelKey)}]`);
      for(let i=0;i<files.length;i++){signal?.throwIfAborted();const target=`window.__mcpJob.files[${i}]`;if(files[i].fd)await stage(files[i],target);else await this.upload(files[i],target,signal);}
      for(const key of attachmentKeys)if(options[key]?.bytes)await this.upload(options[key],`window.__mcpJob.options[${JSON.stringify(key)}]`,signal);
      signal?.throwIfAborted();
      const invocation=inspect?'window.pdf4agent.inspectPdf(j.files[0],{includeForms:true,signal:j.controller.signal,timeoutMs:0})':`window.pdf4agent.run({tool:${JSON.stringify(tool)},files:j.files,options:j.options${vision===false?',vision:false':''}},{signal:j.controller.signal,timeoutMs:0,onProgress:event=>{if(j.events.length<100)j.events.push(typeof event==='string'?{message:event}:event);}})`;
      await this.evaluate(`void (async()=>{const j=window.__mcpJob;try{j.result=await ${invocation};j.done=true;}catch(e){j.error={name:e.name,message:e.message,code:e.code};j.done=true;}})()`);
      invoked=true;
      let moved=Date.now();
      while(true){
        // Long videos and OCR jobs keep reporting. Only a silent job has stalled.
        signal?.throwIfAborted();if(Date.now()-moved>this.timeout)throw new PolicyError('TIMEOUT','Document processing made no progress within the configured timeout.');
        const status=await this.evaluate(`(()=>{const j=window.__mcpJob;return {done:j.done,error:j.error,events:j.events.splice(0),outputs:j.done&&!j.error?(j.result.outputs||[]).map(o=>({...Object.fromEntries(Object.entries(o).filter(([k])=>k!=='bytes')),size:o.bytes.byteLength})):undefined,metadata:j.done&&!j.error?Object.fromEntries(Object.entries(j.result).filter(([k])=>k!=='outputs')):undefined};})()`);
        if(status.events?.length)moved=Date.now();
        for(const event of status.events||[])onProgress(event);
        if(status.error)throw new PolicyError(status.error.code||status.error.name||'ENGINE',status.error.message||'Frontend document processing failed.');
        if(status.done){
          if(inspect)return status.metadata;
          if(status.outputs.length>limits.outputs||status.outputs.reduce((n,o)=>n+o.size,0)>limits.outputBytes)throw new PolicyError('LIMIT','Output exceeds the configured count or byte limit.');
          const outputs=[];
          for(let index=0;index<status.outputs.length;index++){
            const meta=status.outputs[index],bytes=Buffer.alloc(meta.size);
            for(let offset=0;offset<meta.size;offset+=CHUNK){
              signal?.throwIfAborted();
              const encoded=await this.evaluate(`(()=>{const a=new Uint8Array(window.__mcpJob.result.outputs[${index}].bytes),chunk=a.subarray(${offset},${Math.min(meta.size,offset+CHUNK)});let s='';for(let i=0;i<chunk.length;i++)s+=String.fromCharCode(chunk[i]);return btoa(s);})()`);
              Buffer.from(encoded,'base64').copy(bytes,offset);
            }
            outputs.push({...meta,bytes});
          }
          return {...status.metadata,outputs};
        }
        await delay(80,undefined,{signal});
      }
    }catch(error){
      if(!invoked)throw error;
      await this.evaluate('window.__mcpJob?.controller.abort()').catch(()=>{});
      // A non-cooperative synchronous parser cannot retain the shared runner.
      const settled=await Promise.race([this.evaluate('window.__mcpJob.done||Promise.race([new Promise(r=>{const t=setInterval(()=>{if(window.__mcpJob.done){clearInterval(t);r(true);}},30);}),new Promise(r=>setTimeout(()=>r(false),1200))])').catch(()=>false),delay(1800).then(()=>false)]);
      if(!settled)await this.close();
      throw error;
    }finally{
      await this.evaluate('window.__mcpJob=null').catch(()=>{});
      for(const filename of staged)await fs.rm(filename,{force:true,maxRetries:3,retryDelay:80});
    }
  }
  /** Close for good, also while the browser is still starting. */
  async dispose(){this.disposed=true;const starting=this.startPromise;await this.close();await starting?.catch(()=>{});}
  close(){return this.closing??=this.release().finally(()=>{this.closing=null;});}
  async release(){
    const graceful=Boolean(this.cdp);
    await this.cdp?.send('Browser.close',{},undefined,2000).catch(()=>{});this.cdp?.close();
    const child=this.process;
    if(child&&child.exitCode===null){await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(graceful?1500:0)]);if(child.exitCode===null&&child.pid){if(process.platform==='win32')await new Promise(resolve=>execFile('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>resolve()));else child.kill('SIGKILL');}}
    await this.assets?.close().catch(()=>{});
    if(this.profile&&path.dirname(this.profile)===path.resolve(os.tmpdir())&&path.basename(this.profile).startsWith('pdf4agent-browser-'))await fs.rm(this.profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
    this.cdp=null;this.session=null;this.sessions.clear();this.startPromise=null;this.process=null;this.profile=null;
  }
}
