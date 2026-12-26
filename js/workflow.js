/* Pure local batch processing. Plans describe data transformations, never
   executable code, model locations, input paths or arbitrary destinations. */
import {validateTemplate, extractRows, exportRows} from './field-extraction.js';

const MiB = 1024 * 1024;
export const workflowLimits = Object.freeze({
  files:100, fileBytes:64*MiB, totalBytes:128*MiB, results:500,
  outputBytes:256*MiB, pages:1000, glmBytes:1024*MiB
});
const messages = {
  plan:['請選取有效的第 1 版工作流程，步驟不可重複。','Use a valid version 1 workflow with no repeated steps.','各ステップを一度だけ使用するバージョン 1 のワークフローを指定してください。'],
  ocr:['請確認辨識模式、語言及解析度。','Check the OCR mode, language and resolution.','認識モード、言語、解像度を確認してください。'],
  split:['請設定分割頁數（1–1000）或關鍵字。','Enter a split interval (1–1000) or a keyword.','分割ページ数（1～1000）またはキーワードを指定してください。'],
  extract:['請選擇輸出格式並確認範本欄位。','Choose an export format and check the template fields.','出力形式とテンプレートの項目を確認してください。'],
  pattern:['請使用 1–120 個字元的名稱，不可包含路徑或不成對的大括號。','Use a name of 1–120 characters without paths or unmatched braces.','パスや対応しない波括弧を含まない 1～120 文字の名前を指定してください。'],
  keyword:['關鍵字不可超過 100 個字元。','Use up to 100 characters for a keyword.','キーワードは 100 文字以内で指定してください。'],
  order:['請先擷取欄位，再以欄位命名。','Extract fields before using them in a name.','項目を抽出してから名前に使用してください。'],
  field:['無法取得命名欄位','Missing naming field','名前に使用する項目が取得できません'],
  files:['請選取 1–100 份 PDF。','Choose 1–100 PDF files.','PDF を 1～100 件選択してください。'],
  invalid:['無法讀取這份 PDF。請檢查檔案或先解除密碼。','Cannot read this PDF. Check the file or unlock it first.','PDF を読み取れません。ファイルを確認するか、保護を解除してください。'],
  limit:['超過工作流程容量限制。請分批處理或減少分割數。','Workflow size limit exceeded. Use smaller batches or fewer parts.','容量の上限を超えました。処理件数または分割数を減らしてください。'],
  noMatch:['找不到分割關鍵字，已保留整份文件。','Split keyword not found. Kept the whole document.','キーワードが見つからないため文書全体を保持しました。'],
  empty:['未找到可擷取的表單欄位。','No extractable form fields found.','抽出できるフォーム項目がありません。'],
  noText:['找不到文字，請先加入 OCR 步驟或調整辨識設定。','No text found. Add OCR first or change the recognition settings.','テキストがありません。先に OCR を実行するか認識設定を変更してください。']
};
const translate = locale => key => messages[key][locale==='ja' ? 2 : locale==='en' ? 1 : 0];
function fail(message, code='VALIDATION_ERROR') {
  throw Object.assign(new Error(message), {code});
}
function check(value, message) { if (!value) fail(message); }
function capacity(condition, t) { if (!condition) fail(t('limit'),'RESOURCE_LIMIT'); }
const simple = value => value !== null && typeof value === 'object' &&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const keys = (value, allowed) => simple(value) && Object.keys(value).every(key => allowed.includes(key));
const string = (value, max) => typeof value === 'string' && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const builtins = new Set(['name','part','index','firstLine']);
const extensions = ['json','csv','xlsx'];
function pattern(value, seen, t) {
  check(string(value,120) && value.trim() && !/[/\\]/.test(value) && !/^\.+$/.test(value.trim()),t('pattern'));
  const rest = value.replace(/\{([^{}]*)\}/gu, (_,key) => {
    if (!builtins.has(key)) {
      check(key.replace(/^field:/,'').trim(), t('pattern'));
      check(seen.has('extract'),t('order'));
    }
    return '';
  });
  check(!/[{}]/.test(rest),t('pattern'));
  return value.trim();
}
export function validatePlan(plan, locale='zh-TW') {
  const t=translate(locale);
  check(keys(plan,['version','steps']) && plan.version===1 && Array.isArray(plan.steps) &&
    plan.steps.length>=1 && plan.steps.length<=5, t('plan'));
  const seen = new Set(), steps=[];
  for (const step of plan.steps) {
    check(simple(step) && !seen.has(step.type), t('plan'));
    const {type} = step;
    seen.add(type);
    if (type==='ocr') {
      const {ocrDevice,ocrMode='print',language='chi_tra',layout='auto',scale,smartCorrection=true}=step;
      check(keys(step,['type','ocrDevice','ocrMode','language','layout','scale','smartCorrection']) &&
        (ocrDevice===undefined || ['auto','gpu','cpu'].includes(ocrDevice)) &&
        ['print','handwriting','glm'].includes(ocrMode) && ['eng','chi_tra','jpn'].includes(language) &&
        ['auto','block','line'].includes(layout) && (scale===undefined || [1,1.5,2,3].includes(scale)) &&
        typeof smartCorrection==='boolean',t('ocr'));
      steps.push({type,...(ocrDevice?{ocrDevice}:{}),ocrMode,language,layout,smartCorrection,...(scale!==undefined?{scale}:{})});
    } else if (type==='split') {
      const {pages=1}=step;
      if (keys(step,['type','pages']) && Number.isInteger(pages) && pages>0 && pages<=workflowLimits.pages) {
        steps.push({type,pages});
      } else {
        check(keys(step,['type','keyword']) && string(step.keyword,100) && step.keyword.trim(), t('split'));
        steps.push({type,keyword:step.keyword.trim()});
      }
    } else if (type==='extract') {
      const {format='all'}=step;
      check(keys(step,['type','format','template']) && (format==='all'||extensions.includes(format)),t('extract'));
      const template=validateTemplate(step.template,locale);
      check(template.mode!=='regions' || template.fields?.length,t('extract'));
      steps.push({type,template,format});
    } else if (type==='rename') {
      check(keys(step,['type','pattern']),t('pattern'));
      const {pattern:value='{name}-{part}'}=step;
      steps.push({type,pattern:pattern(value,seen,t)});
    } else if (type==='folder') {
      const {keyword='',otherwise='Other',pattern:value='{name}'}=step;
      check(keys(step,['type','keyword','pattern','otherwise']),t('pattern'));
      check(string(keyword,100),t('keyword'));
      steps.push({type,pattern:pattern(value,seen,t),keyword:keyword.trim(),otherwise:pattern(otherwise,seen,t)});
    } else fail(t('plan'));
  }
  return {version:1,steps};
}

// Keep substituted text within a single path component on Windows and Unix.
// ZIPs also work on case-insensitive filesystems and support CJK file names.
const encoder = new TextEncoder();
function segment(value, maxBytes=156) {
  const clean = String(value).normalize('NFKC')
    .replace(/[\x00-\x1f\x7f-\x9f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/gu,'_')
    .replace(/^[. ]+/u,'').replace(/\s+/gu,' ').trim();
  let result='', total=0;
  for (const char of clean) {
    total += encoder.encode(char).length;
    if (total>maxBytes) break;
    result+=char;
  }
  result=result.replace(/[. ]+$/u,'') || '_';
  if (/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(?:\s*\.|$)/iu.test(result)) result='_'+result;
  return result;
}
function uniquePaths(parts, taken) {
  const pending = new Set();
  return parts.map(part=>{
    let folder=part.folder ? segment(part.folder,100) : '';
    if (/\.(?:pdf|csv|xlsx|json)$/i.test(folder)) folder+='_';
    const prefix=(folder?folder+'/':'')+segment(part.stem);
    let path=prefix+'.pdf', n=1;
    while (taken.has(path.toLowerCase()) || pending.has(path.toLowerCase())) path=prefix+' ('+(++n)+').pdf';
    pending.add(path.toLowerCase());
    return path;
  });
}

function size(value) {
  return value instanceof Blob ? value.size :
    value instanceof Uint8Array || value instanceof ArrayBuffer ? value.byteLength : 0;
}
async function loadDocument(bytes,t) {
  let doc, count;
  try {
    doc=await globalThis.PDFLib.PDFDocument.load(bytes,{updateMetadata:false,ignoreEncryption:false});
    count=doc.getPageCount();
  } catch { fail(t('invalid'),'INVALID_PDF'); }
  if (!count) fail(t('invalid'),'INVALID_PDF');
  capacity(count<=workflowLimits.pages,t);
  return doc;
}
const pause = () => new Promise(resolve=>setTimeout(resolve,0));
const fold = s => s.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();

async function readText(part,{signal,locale,t},progress) {
  if (!part.text) {
    const [result] = await globalThis.PDFAdvanced.process({
      tool:'extract-text',files:[{name:'part.pdf',bytes:part.bytes}],signal,options:{locale},
      onProgress:({current,total,message})=>progress(current/total,message)
    });
    signal?.throwIfAborted();
    capacity(result.bytes.length<=16*MiB,t);
    // Strip only the terminal newline emitted by PDFAdvanced. All page
    // separators have to survive, even if the last pages have no text.
    part.text=new TextDecoder().decode(result.bytes).replace(/\n$/,'').split('\n\f\n');
    if (part.text.length!==part.count) fail(t('invalid'),'INVALID_PDF');
  }
  return part.text;
}
function firstLine(lines) {
  for (const page of lines) {
    const line=page.trim().split(/\r?\n/,1)[0].trim();
    if (line) return line.slice(0,256);
  }
  return '';
}

async function splitParts(part,step,env,progress) {
  const {signal,t,available,resultBytes,warn}=env;
  const starts=[0];
  if (step.keyword) {
    const keyword=fold(step.keyword);
    const pages=await readText(part,env,(value,msg)=>progress(value*0.4,msg));
    if (!pages.some(text=>text.trim())) fail(t('noText'));
    let found=false;
    for (const [i,text] of pages.entries()) {
      if (fold(text).includes(keyword)) {
        if (i>0) starts.push(i);
        found=true;
      }
    }
    if (!found) warn(t('noMatch'));
  } else {
    for (let i=step.pages;i<part.count;i+=step.pages) starts.push(i);
  }
  capacity(starts.length<=available,t);
  if (starts.length===1) return [part];
  const original=await loadDocument(part.bytes,t);
  const parts=[];
  let total=resultBytes;
  for (const [i,start] of starts.entries()) {
    signal?.throwIfAborted();
    const count=(starts[i+1]??part.count)-start;
    const copy=await globalThis.PDFLib.PDFDocument.create();
    const indices=Array.from({length:count},(_,j)=>j+start);
    // Copy each group in one pass to preserve shared images and fonts.
    for (const page of await copy.copyPages(original,indices)) copy.addPage(page);
    const bytes=await copy.save({updateFieldAppearances:false});
    capacity((total+=bytes.length)<=workflowLimits.outputBytes,t);
    parts.push({...part,number:i+1,count,bytes,stem:segment(part.stem,140)+'-'+(i+1),
      text:part.text?.slice(start,start+count)});
    const fraction=(i+1)/starts.length;
    progress(step.keyword ? 0.4+fraction*0.6 : fraction);
    await pause();
  }
  return parts;
}

async function substitute(part,step,env,progress) {
  const {base,index,t}=env;
  let spec=step.pattern;
  if (step.keyword) {
    const pages=await readText(part,env,progress);
    const keyword=fold(step.keyword);
    if (!pages.some(s=>s.trim())) fail(t('noText'));
    if (!pages.some(s=>fold(s).includes(keyword))) spec=step.otherwise;
  }
  const line=spec.includes('{firstLine}') ? firstLine(await readText(part,env,progress)) : '';
  if (spec.includes('{firstLine}') && !line) fail(t('noText'));
  const vars={name:base,part:part.number,index:index+1,firstLine:line};
  const value=spec.replace(/\{([^{}]+)\}/gu,(_,key)=>{
    if (Object.hasOwn(vars,key)) return vars[key];
    const column=key.replace(/^field:/,'');
    const row=part.rows?.[0];
    if (!row || !Object.hasOwn(row,column) || row[column]==null || !String(row[column]).trim()) {
      fail(t('field')+' · '+column);
    }
    return String(row[column]).slice(0,256);
  });
  if (step.type==='folder') part.folder=segment(value,100);
  else part.stem=segment(value.replace(/\.pdf$/i,''));
}

async function recognize(part,step,env,progress) {
  const {locale,signal,handwritingPack,glmPack,personalTerms}=env;
  const {type,...options}=step;
  options.locale=locale;
  if (step.ocrMode==='handwriting') {
    options.handwritingPack=handwritingPack;
    if (step.smartCorrection && personalTerms?.length) options.personalTerms=personalTerms;
  } else if (step.ocrMode==='glm') options.glmPack=glmPack;
  const [result]=await globalThis.PDFOCR.process({tool:type,signal,options,
    files:[{name:'part.pdf',bytes:part.bytes}],
    onProgress:({current,total,message,resource})=>progress(current/total,message,resource)});
  part.bytes=result.bytes;
  part.text=result.ocrTextPages;
}

async function execute(parts,step,env,progress) {
  if (step.type==='split') return splitParts(parts[0],step,env,progress);
  let bytes=env.resultBytes;
  for (const [index,part] of parts.entries()) {
    env.signal?.throwIfAborted();
    const update=(value,detail,resource)=>progress((index+value)/parts.length,detail,resource);
    if (step.type==='ocr') {
      await recognize(part,step,env,update);
    } else if (step.type==='extract') {
      part.rows=await extractRows(part.bytes,step.template,{
        signal:env.signal,language:env.locale,onWarning:env.warn,onProgress:update
      });
      if (!part.rows.length) fail(env.t('empty'));
      env.record(part.rows);
      part.textPreview=JSON.stringify(part.rows[0],null,2).slice(0,2048);
    } else await substitute(part,step,env,update);
    capacity((bytes+=part.bytes.byteLength)<=workflowLimits.outputBytes,env.t);
    update(1);
  }
  return parts;
}

function archive(zip,signal,notify) {
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const stream=zip.generateInternalStream({type:'uint8array',compression:'STORE',streamFiles:true});
    const chunks=[];
    let size=0;
    function stop(reason) {
      stream.pause();
      signal?.removeEventListener('abort',cancel);
      reject(reason);
    }
    function cancel() { stop(signal.reason); }
    signal?.addEventListener('abort',cancel,{once:true});
    stream.on('data',(chunk,meta)=>{
      if (signal?.aborted) return;
      try {
        chunks.push(chunk); size+=chunk.length;
        notify(meta.percent/100);
      } catch (error) { stop(error); }
    });
    stream.on('error',stop);
    stream.on('end',()=>{
      signal?.removeEventListener('abort',cancel);
      try {
        signal?.throwIfAborted();
        const bytes=new Uint8Array(size);
        let offset=0;
        for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.length; }
        resolve(bytes);
      } catch (error) {reject(error);}
    });
    stream.resume();
  });
}

/** Results are committed per input, never per partial operation. User-supplied
 * files are never mutated. Optional sourceIndices keep {index} stable on retry.
 * onPreview receives a byte view of the first part, for read-only rendering. */
export async function runWorkflow({files,plan,locale='zh-TW',signal,onProgress,onPreview,
  sourceIndices,handwritingPack,glmPack,personalTerms}={}) {
  const t=translate(locale);
  signal?.throwIfAborted();
  const {steps}=validatePlan(plan,locale);
  check(Array.isArray(files) && files.length>0 && files.length<=workflowLimits.files,t('files'));
  if (sourceIndices!==undefined) {
    check(Array.isArray(sourceIndices) && files.length===sourceIndices.length &&
      sourceIndices.every(i=>Number.isInteger(i)&&i>=0&&i<workflowLimits.files) &&
      new Set(sourceIndices).size===files.length,t('files'));
  }
  const data=files.map(file=>file instanceof Blob ? file : file?.bytes);
  const ppBytes=size(handwritingPack);
  capacity(ppBytes<=workflowLimits.fileBytes && size(glmPack)<=workflowLimits.glmBytes &&
    data.reduce((sum,v)=>sum+size(v),ppBytes)<=workflowLimits.totalBytes,t);
  const total=files.length*steps.length+1;
  const entries=[],errors=[],rows=[],warnings=[],outputs=[];
  const zip=new globalThis.JSZip(), taken=new Set();
  let resultBytes=0, last=0, fieldChars=0;
  const columns=new Set();
  function progress(index,name,step,type) {
    let previous=-1;
    return (fraction,message='',resource)=>{
      if (signal?.aborted) return;
      const current=index*steps.length+step+Math.max(0,Math.min(Number(fraction)||0,1));
      // Keep progress monotonic when engine phases report overlapping ranges.
      const value=Math.max(last,Math.min(current/total,1));
      if (type==='zip' && Math.floor(100*fraction)===previous) return;
      previous=Math.floor(100*fraction); last=value;
      onProgress?.({index,name,step,type,progress:value,message,...(resource?{resource}:{})});
    };
  }
  for (const [index,file] of files.entries()) {
    signal?.throwIfAborted();
    const name=typeof file?.name==='string'&&file.name ? file.name.slice(0,255) : 'document.pdf';
    const base=segment(name.replace(/\.pdf$/i,''));
    let step=0;
    try {
      const input=data[index];
      const inputSize=size(input);
      if (!inputSize) fail(t('invalid'),'INVALID_PDF');
      capacity(inputSize<=workflowLimits.fileBytes && taken.size<workflowLimits.results,t);
      const bytes=input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) :
        input instanceof ArrayBuffer ? new Uint8Array(input) : input;
      const count=(await loadDocument(bytes,t)).getPageCount();
      let parts=[{stem:base,number:1,count,bytes}];
      const staged=[], stagedWarnings=[], stagedKeys=new Set();
      let stagedChars=0;
      const env={base,index:sourceIndices?.[index]??index,t,locale,signal,handwritingPack,glmPack,personalTerms,
        available:workflowLimits.results-taken.size,resultBytes,
        warn:message=>stagedWarnings.push(name+' · '+message),
        record:records=>{
          for (const row of records) {
            for (const [key,value] of Object.entries(row)) {
              if (!columns.has(key)) stagedKeys.add(key);
              stagedChars+=key.length+String(value??'').length;
            }
            capacity(columns.size+stagedKeys.size<=1000 && fieldChars+stagedChars<=16000000,t);
            staged.push(row);
          }
        }};
      let paths;
      for (const [i,action] of steps.entries()) {
        step=i;
        signal?.throwIfAborted();
        const update=progress(index,name,step,action.type);
        update(0);
        parts=await execute(parts,action,env,update);
        signal?.throwIfAborted();
        paths=uniquePaths(parts,taken);
        const sample=parts[0];
        const text=(action.type==='extract' ? sample.textPreview : sample.text?.[0] || '').slice(0,2048);
        if (onPreview) await onPreview({index,name,step,type:action.type,paths,text,rows:staged.slice(),bytes:sample.bytes});
        signal?.throwIfAborted();
        update(1);
      }
      for (const [i,part] of parts.entries()) {
        zip.file(paths[i],part.bytes,{createFolders:false});
        resultBytes+=part.bytes.length;
        taken.add(paths[i].toLowerCase()); entries.push(paths[i]);
      }
      rows.push(...staged); warnings.push(...stagedWarnings);
      for (const key of stagedKeys) columns.add(key);
      fieldChars+=stagedChars;
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.name==='AbortError') throw error;
      const message=String(error?.message||t('invalid'));
      errors.push({index,name,step,message});
      progress(index,name,step,steps[step].type)(1,message);
    }
    await pause();
  }
  signal?.throwIfAborted();
  const pack=progress(files.length-1,'Pdf4Agent.zip',steps.length,'zip');
  pack(0);
  if (rows.length) {
    const {format}=steps.find(step=>step.type==='extract');
    for (const ext of format==='all' ? extensions : [format]) {
      signal?.throwIfAborted();
      const bytes=await exportRows(rows,ext,locale);
      capacity((resultBytes+=bytes.length)<=workflowLimits.outputBytes,t);
      const path='data.'+ext;
      zip.file(path,bytes,{createFolders:false}); entries.push(path);
    }
  }
  if (entries.length) {
    const bytes=await archive(zip,signal,pack);
    capacity(bytes.length<=workflowLimits.outputBytes,t);
    outputs.push({name:'Pdf4Agent.zip',mime:'application/zip',bytes});
  }
  pack(1);
  signal?.throwIfAborted();
  return {outputs,errors,entries,rows,warnings};
}
