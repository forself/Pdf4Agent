#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Workspace,PolicyError,limits} from './paths.mjs';
import {BrowserEngine} from './browser.mjs';
import {validate} from './schema.mjs';
import {resolveProfile,catalogFor,assertRequest} from '../api/tiers.js';
import {deploymentProfile} from '../api/deployment-profile.js';

const modern='2026-07-28',legacy='2025-11-25';
const serverInfo={name:'Pdf4Agent',version:'1.0.0'};
const capabilities={tools:{listChanged:false}};
const metaPrefix='io.modelcontextprotocol/';
// Required on these 2026-07-28 results. Zero keeps a client from reusing the
// list of an older copy after this program or its tier changes.
const cacheable=new Set(['server/discover','tools/list']),cacheHints={ttlMs:0,cacheScope:'private'};
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
if(args.includes('--help')){
  process.stderr.write('Pdf4Agent stdio MCP (Node 22+ with native WebSocket).\nUsage: node mcp/server.mjs --workspace <existing-directory> [--browser <executable>] [--timeout <milliseconds>] [--tier <1-5>]\n--tier can only lower the deployment tier in api/deployment-profile.js.\nWorkspace is required; no network, no file overwrite, no npm installation.\n');process.exit(0);
}
function arg(name,fallback){const i=args.indexOf(name);if(i<0)return fallback;if(i+1>=args.length||args[i+1].startsWith('--'))throw new Error(`Missing ${name} value.`);return args[i+1];}
function output(packet){if(!closing)process.stdout.write(`${JSON.stringify(packet)}\n`);}
function rpcError(id,code,message,data){output({jsonrpc:'2.0',...(id!==null&&id!==undefined?{id}:legacyStarted?{id:null}:{}),error:{code,message,...(data!==undefined?{data}:{})}});}
let closing=false,engine,workspace,catalog,tools,profile,legacyStarted=false,legacyReady=false;
const pending=new Map();let queue=Promise.resolve();
const abortError=()=>Object.assign(new Error('Request cancelled.'),{name:'AbortError'});
function toolResult(value,isError=false){return {content:[{type:'text',text:isError?`${value.error.code}: ${value.error.message}`:`${value.outputs?`Created ${value.outputs.length} file(s) inside the configured workspace.`:'PDF inspection completed.'}\n${JSON.stringify(value,null,2)}`}],structuredContent:value,isError};}
const pathSchema={type:'string',minLength:1,maxLength:2048,description:'Relative local file path inside the --workspace directory. Absolute paths, URLs, parent traversal, links, and hardlinks are rejected.'};
const fileSchema={type:'object',additionalProperties:false,required:['path'],properties:{path:pathSchema,range:{type:'string',maxLength:4096,description:'Optional per-input merge page range, 1-based, e.g. 1-3,5.'}}};
function adaptTool(tool){
  const options=structuredClone(tool.optionsSchema);
  for(const key of ['watermarkImage','editImage','signatureImage'])if(options.properties?.[key])options.properties[key]={...fileSchema,description:'Local PNG/JPEG attachment inside the workspace (maximum 20 MiB).'};
  if(options.properties?.attachmentFile)options.properties.attachmentFile={...fileSchema,properties:{path:fileSchema.properties.path},description:'Local file inside the workspace to embed as a PDF attachment (any type, maximum 20 MiB). Stored as-is, never opened.'};
  if(options.properties.dictionaryFile)options.properties.dictionaryFile={type:'object',required:['path'],additionalProperties:false,properties:{path:pathSchema},description:'Optional personal PP dictionary JSON in the workspace, 1 MiB maximum. For smart handwriting correction only.'};
  if(options.properties.glmPack)options.properties.glmPack={type:'object',required:['path'],additionalProperties:false,properties:{path:pathSchema},description:'Local GLM-OCR model ZIP in the workspace. Dedicated 1 GiB limit. Requires WebGPU; allow extra time for recognition.'};
  if(options.properties.translationPack)options.properties.translationPack={type:'object',required:['path'],additionalProperties:false,properties:{path:pathSchema},description:'Local Pdf4Agent-translation.zip in the workspace. Dedicated 256 MiB limit.'};
  if(options.properties.uvdocPack)options.properties.uvdocPack={type:'object',required:['path'],additionalProperties:false,properties:{path:pathSchema},description:'Verified Pdf4Agent-uvdoc.zip inside the workspace. Enables curved-page flattening on every input.'};
  if(options.properties.handwritingPack)options.properties.handwritingPack={type:'object',required:['path'],additionalProperties:false,properties:{path:pathSchema},description:'Matching offline Pdf4Agent handwriting model ZIP inside the workspace (maximum 64 MiB).'};
  if(options.properties?.officeMode){options.properties.officeMode={...options.properties.officeMode,enum:['light'],description:'Offline light OOXML mode only. Full mode requires provider downloads and is intentionally unavailable through this offline MCP server.'};}
  return {name:`pdf4agent.${tool.id}`,title:tool.title,description:`${tool.description}\nInputs and newly created outputs stay within the configured workspace. Processing runs in a headless local browser with external requests blocked.${tool.id.startsWith('pdf-')&&['pdf-docx','pdf-xlsx','pdf-pptx'].includes(tool.id)?' Editable layout is inferred; scan pages need ocrMode="auto".':''}`,inputSchema:{type:'object',additionalProperties:false,required:['inputs',...(options.required?.length?['options']:[])],properties:{inputs:{type:'array',minItems:tool.fileConstraints.minFiles,maxItems:tool.fileConstraints.maxFiles,items:fileSchema},options}},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};
}
const inspectTool={name:'pdf4agent.inspect',title:'Inspect PDF pages and form fields',description:'Read PDF page count, page sizes/rotations, and supported AcroForm field names/types/options before arranging pages or filling a form. The file must be inside the configured workspace.',inputSchema:{type:'object',additionalProperties:false,required:['input'],properties:{input:pathSchema}},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
async function executeCall(params,signal,progress){
  const definition=tools.find(t=>t.name===params.name);
  if(!definition)throw Object.assign(new Error('Unknown tool name.'),{rpcCode:-32602});
  try{validate(params.arguments||{},definition.inputSchema);}catch(error){throw Object.assign(error,{rpcCode:-32602});}
  const input=params.arguments||{};
  const entry=[...catalog.tools,...catalog.operations].find(t=>`pdf4agent.${t.id}`===params.name);
  if(entry){try{assertRequest(profile,entry,input.options||{});}catch(error){throw new PolicyError(error.code,error.message);}}
  let directory,model;
  try{
    signal.throwIfAborted();
    const inspection=params.name===inspectTool.name;
    const files=[];let total=0;
    for(const file of inspection?[{path:input.input}]:input.inputs){const loaded=await workspace.read(file.path);if(file.range!==undefined)loaded.range=file.range;total+=loaded.bytes.length;files.push(loaded);}
    const options={...(input.options||{})};
    for(const key of ['watermarkImage','editImage','signatureImage'])if(options[key]){options[key]=await workspace.read(options[key].path);if(options[key].bytes.length>20*1024*1024)throw new PolicyError('LIMIT','An image attachment exceeds 20 MiB.');total+=options[key].bytes.length;}
    if(options.attachmentFile){options.attachmentFile=await workspace.read(options.attachmentFile.path);if(options.attachmentFile.bytes.length>20*1024*1024)throw new PolicyError('LIMIT','The attachment exceeds 20 MiB.');total+=options.attachmentFile.bytes.length;}
    if(options.dictionaryFile){
      options.dictionaryFile=await workspace.read(options.dictionaryFile.path);
      if(options.dictionaryFile.bytes.length>1048576)throw new PolicyError('LIMIT','The dictionary exceeds 1 MiB.');
      total+=options.dictionaryFile.bytes.length;
    }
    if(options.uvdocPack){options.uvdocPack=await workspace.read(options.uvdocPack.path);total+=options.uvdocPack.bytes.length;}
    if(options.handwritingPack){options.handwritingPack=await workspace.read(options.handwritingPack.path);total+=options.handwritingPack.bytes.length;}
    if(total>limits.total)throw new PolicyError('LIMIT','Total input exceeds 128 MiB.');
    if(options.glmPack) {
      if(!(params.name==='pdf4agent.ocr' && options.ocrMode==='glm') &&
         !(params.name==='pdf4agent.workflow' && options.plan.steps.some(s=>s.type==='ocr' && s.ocrMode==='glm')))throw new PolicyError('VALIDATION_ERROR','glmPack requires GLM-OCR mode.');
      model=await workspace.openInput(options.glmPack.path,limits.glmPack,'The GLM-OCR pack exceeds 1 GiB.');
      options.glmPack=model;
    }else if(options.translationPack){
      model=await workspace.openInput(options.translationPack.path,catalog.limits.maxTranslationPackBytes,'The translation pack exceeds 256 MiB.');
      options.translationPack=model;
    }
    const result=await engine.execute({tool:params.name.slice('pdf4agent.'.length),files,options,inspect:inspection},signal,progress);
    signal.throwIfAborted();
    if(inspection)return toolResult({ok:true,...result});
    if(!Array.isArray(result.outputs)||!result.outputs.length)throw new PolicyError('NO_OUTPUT','The frontend engine did not produce an output.');
    directory=await workspace.createOutput();const outputs=[];
    for(let i=0;i<result.outputs.length;i++){signal.throwIfAborted();const item=result.outputs[i];const metadata=Object.fromEntries(Object.entries(item).filter(([key])=>!['bytes','name','size'].includes(key)));outputs.push({...metadata,...await workspace.write(directory,item.name,item.bytes,i),mime:item.mime});}
    signal.throwIfAborted();
    return toolResult({ok:true,outputs,warnings:result.warnings||[],...(result.skippedPages?{skippedPages:result.skippedPages}:{}),...(result.ocrPages?{ocrPages:result.ocrPages}:{})});
  }catch(error){
    if(directory)await workspace.removeOutput(directory);
    if(signal.aborted||error.name==='AbortError')throw abortError();
    if(error.rpcCode)throw error;
    // Paths/passwords/file contents are never logged. Error strings originate in the engine,
    // except filesystem errors, which are replaced by a workspace-scoped description.
    const filesystem=['ENOENT','EACCES','EPERM','ENOTDIR','EISDIR','ELOOP'].includes(error.code);
    return toolResult({ok:false,error:{code:filesystem?'FILE':String(error.code||'ENGINE'),message:filesystem?'Cannot read that regular file inside the configured workspace.':String(error.message||'Document processing failed.').slice(0,1500)}},true);
  }finally{await model?.fd.close();}
}
function versionFor(request){
  const m=request.params?._meta;
  if(m!==undefined&&(!m||typeof m!=='object'||Array.isArray(m)))throw Object.assign(new Error('_meta must be an object.'),{rpcCode:-32602});
  const version=m?.[`${metaPrefix}protocolVersion`];
  if(version!==undefined){
    if(version!==modern)throw Object.assign(new Error('Unsupported protocol version'),{rpcCode:-32022,data:{supported:[modern,legacy],requested:version}});
    if(!m[`${metaPrefix}clientCapabilities`]||typeof m[`${metaPrefix}clientCapabilities`]!=='object'||Array.isArray(m[`${metaPrefix}clientCapabilities`]))throw Object.assign(new Error('Required clientCapabilities metadata is missing or invalid.'),{rpcCode:-32602});
    const info=m[`${metaPrefix}clientInfo`];
    if(info!==undefined&&(!info||typeof info.name!=='string'||typeof info.version!=='string'))throw Object.assign(new Error('clientInfo must contain string name and version.'),{rpcCode:-32602});
    return modern;
  }
  if(m&&(Object.hasOwn(m,`${metaPrefix}clientCapabilities`)||Object.hasOwn(m,`${metaPrefix}clientInfo`)))throw Object.assign(new Error('Required protocolVersion metadata is missing.'),{rpcCode:-32602});
  if(legacyStarted&&legacyReady)return legacy;
  throw Object.assign(new Error('Supply modern protocolVersion/clientCapabilities metadata, or complete legacy initialize.'),{rpcCode:-32602});
}
async function handle(request){
  if(!request||typeof request!=='object'||Array.isArray(request)||request.jsonrpc!=='2.0'||typeof request.method!=='string'||request.params!==undefined&&(!request.params||typeof request.params!=='object'||Array.isArray(request.params))){rpcError(request?.id??null,-32600,'Invalid JSON-RPC request.');return;}
  if(request.id===undefined){
    if(request.method==='notifications/initialized'&&legacyStarted)legacyReady=true;
    if(request.method==='notifications/cancelled'){
      const running=pending.get(request.params?.requestId);if(running){running.cancelled=true;running.controller.abort(abortError());}
    }
    return;
  }
  if(!(typeof request.id==='string'||Number.isSafeInteger(request.id))){rpcError(null,-32600,'Request id must be a string or integer.');return;}
  if(pending.has(request.id)){rpcError(request.id,-32600,'Duplicate active request id.');return;}
  const record={controller:new AbortController(),cancelled:false};pending.set(request.id,record);
  let version;
  try{
    let result;
    if(request.method==='initialize'&&request.params?._meta?.[`${metaPrefix}protocolVersion`]===undefined){
      if(typeof request.params?.protocolVersion!=='string'||!request.params.capabilities||typeof request.params.capabilities!=='object'||Array.isArray(request.params.capabilities)||typeof request.params.clientInfo?.name!=='string'||!request.params.clientInfo.name||typeof request.params.clientInfo?.version!=='string'||!request.params.clientInfo.version)throw Object.assign(new Error('initialize requires protocolVersion, capabilities and clientInfo.'),{rpcCode:-32602});
      legacyStarted=true;legacyReady=false;version=legacy;
      result={protocolVersion:legacy,capabilities,serverInfo,instructions:'Use relative paths inside the configured workspace. Output paths are new files and are never overwritten. Offline browser engines only; Office input requires options.officeMode="light".'};
    }else{
      version=versionFor(request);
      if(request.method==='server/discover')result={supportedVersions:[modern,legacy],capabilities,instructions:'Local offline PDF/Office processing. Files are confined to the configured workspace; call pdf4agent.inspect before rearranging pages or filling forms.'};
      else if(request.method==='ping')result={};
      else if(request.method==='tools/list'){if(request.params?.cursor!==undefined)throw Object.assign(new Error('This fixed catalog has no pagination cursor.'),{rpcCode:-32602});result={tools};}
      else if(request.method==='tools/call'){
        if(typeof request.params?.name!=='string')throw Object.assign(new Error('tools/call requires a tool name.'),{rpcCode:-32602});
        if(pending.size>17)throw new PolicyError('BUSY','The processing queue is full. Retry after another request completes.');
        let step=0;const token=request.params?._meta?.progressToken;
        const progress=event=>{if(record.cancelled||record.controller.signal.aborted||!(typeof token==='string'||Number.isSafeInteger(token)))return;output({jsonrpc:'2.0',method:'notifications/progress',params:{progressToken:token,progress:++step,...(event?.resource?{_meta:{'io.github.forself/pdf4agent-resource':event.resource}}:{}),...(typeof event?.message==='string'?{message:event.message.slice(0,300)}:{})}});};
        const task=queue.then(()=>{record.controller.signal.throwIfAborted();return executeCall(request.params,record.controller.signal,progress);});queue=task.catch(()=>{});result=await task;
      }else throw Object.assign(new Error('Method not found.'),{rpcCode:-32601});
    }
    if(!record.cancelled)output({jsonrpc:'2.0',id:request.id,result:version===modern?{...result,...(cacheable.has(request.method)?cacheHints:{}),resultType:'complete',_meta:{[`${metaPrefix}serverInfo`]:serverInfo}}:result});
  }catch(error){if(!record.cancelled&&error.name!=='AbortError'){if(error instanceof PolicyError)output({jsonrpc:'2.0',id:request.id,result:{...toolResult({ok:false,error:{code:error.code,message:error.message}},true),...(version===modern?{resultType:'complete',_meta:{[`${metaPrefix}serverInfo`]:serverInfo}}:{})}});else rpcError(request.id,error.rpcCode||-32603,error.rpcCode?error.message:'Internal server error.',error.data);}}
  finally{pending.delete(request.id);}
}
async function shutdown(){
  if(closing)return;closing=true;process.exitCode=0;
  // After a signal the client may still hold stdin open, and an open stdin keeps Node running.
  process.stdin.destroy();setTimeout(()=>process.exit(),10000).unref();
  for(const r of pending.values()){r.cancelled=true;r.controller.abort(abortError());}
  await engine?.dispose();await queue;
  setTimeout(()=>process.exit(),250).unref();
}
try{
  const [nodeMajor,nodeMinor]=process.versions.node.split('.').map(Number);
  if(nodeMajor<22||nodeMajor===22&&nodeMinor<15||typeof WebSocket!=='function')throw new Error('Node.js 22.15 or newer with built-in WebSocket is required.');
  const unknown=args.filter((a,i)=>a.startsWith('--')&&!['--workspace','--browser','--timeout','--tier'].includes(a));if(unknown.length)throw new Error(`Unknown option: ${unknown[0]}`);
  const directory=arg('--workspace',process.env.PDF4AGENT_WORKSPACE);if(!directory)throw new Error('An explicit --workspace directory (or PDF4AGENT_WORKSPACE) is required.');
  const timeout=Number(arg('--timeout','240000'));if(!Number.isInteger(timeout)||timeout<1000||timeout>600000)throw new Error('--timeout must be an integer from 1000 to 600000 milliseconds.');
  const deployed=resolveProfile(deploymentProfile),requested=arg('--tier',process.env.PDF4AGENT_TIER);
  profile=requested===undefined?deployed:resolveProfile({tier:/^\d+$/.test(requested)?Number(requested):NaN});
  if(profile.tier>deployed.tier)throw new Error(`--tier ${profile.tier} exceeds this deployment's tier ${deployed.tier}.`);
  workspace=await new Workspace(directory).init();
  catalog=catalogFor(JSON.parse(await fs.readFile(path.join(root,'api/catalog.json'),'utf8')),profile);tools=[...catalog.tools.map(adaptTool),...catalog.operations.map(adaptTool),inspectTool].sort((a,b)=>a.name.localeCompare(b.name,'en'));
  engine=new BrowserEngine({browser:arg('--browser',process.env.PDF4AGENT_BROWSER),timeout});
  // Buffer bytes, not JS string slices: UTF-8 characters may span stdin chunks.
  let buffer=Buffer.alloc(0),discard=false;
  process.stdin.on('data',chunk=>{
    buffer=Buffer.concat([buffer,chunk]);let index;
    while((index=buffer.indexOf(10))!==-1){const line=buffer.subarray(0,index);buffer=buffer.subarray(index+1);if(discard){discard=false;continue;}if(!line.toString('utf8').trim())continue;if(line.length>1024*1024){rpcError(null,-32600,'A JSON-RPC line exceeds 1 MiB. Use paths instead of inline file bytes.');continue;}let request;try{request=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(line));}catch{rpcError(null,-32700,'Invalid UTF-8 JSON.');continue;}void handle(request);}
    if(buffer.length>1024*1024){buffer=Buffer.alloc(0);discard=true;rpcError(null,-32600,'A JSON-RPC line exceeds 1 MiB.');}
  });
  process.stdin.on('end',()=>void shutdown());process.on('SIGINT',()=>void shutdown());process.on('SIGTERM',()=>void shutdown());
}catch(error){process.stderr.write(`Pdf4Agent MCP: ${error.code==='ENOENT'?'Workspace or local API catalog does not exist.':error.message}\n`);process.exitCode=1;}
