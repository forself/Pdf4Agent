// The web's correction review and personal dictionary, as files between calls.
import {validateDictionary,validateTerm,dictionaryKind,entryLimit} from '../../js/personal-state.js';
import {invalid,json,parseJSON} from './shared.js';

const kind='pdf4agent-ocr-review';
export function dictionary(file) {
  try {return validateDictionary(parseJSON(file,'The dictionary')).entries;}
  catch {throw invalid('Invalid personal dictionary JSON.');}
}
/** Two extra outputs of ocr: the clean scan and the recognized lines. */
export function reviewFiles(review) {
  const {baseBytes,pages,changes,total,skipped}=review;
  return [
    {name:'ocr-review-scan.pdf',mime:'application/pdf',bytes:new Uint8Array(baseBytes)},
    {...json('ocr-review.json',{kind,version:1,pages,skipped:[...skipped]}),report:summary(pages,changes,total,skipped)}
  ];
}
function summary(pages,changes,total,skipped) {
  return {corrections:total,pages:pages.map((page,i)=>({page:i+1,
    lines:page.lines.map((line,row)=>({line:row+1,text:text(line,changes[i],row,skipped),
      ...(line.originalText && line.originalText!==line.text?{recognized:line.originalText}:{}),
      corrections:changes[i].filter(c=>c.row===row).map(({id,original,corrected,column})=>({id,position:column+1,original,corrected,applied:!skipped.has(id)}))}))}))};
}
function text(line,changes,row,skipped) {
  const chars=Array.from(line.text);
  for (const c of changes) if (c.row===row && skipped.has(c.id)) chars[c.column]=c.original;
  return chars.join('');
}
function changesOf({lines},page) {
  return lines.flatMap(({text,originalText},row)=>{
    if (!originalText) return [];
    const corrected=Array.from(text);
    return Array.from(originalText).flatMap((original,column)=>corrected[column]===original?[]:
      [{id:[page,row,column].join(':'),row,column,original,corrected:corrected[column]}]);
  });
}
function restore(files) {
  const scan=files.find(f=>f.mime==='application/pdf'), notes=files.find(f=>f!==scan), data=notes && parseJSON(notes,'ocr-review.json');
  const number=Number.isFinite;
  if (!scan || data?.kind!==kind || data.version!==1 || !Array.isArray(data.pages) || !Array.isArray(data.skipped) ||
      !data.pages.every(p=>[p.scaleX,p.scaleY,p.height].every(number) && Array.isArray(p.matrix) && p.matrix.length===6 && p.matrix.every(number) &&
        Array.isArray(p.lines) && p.lines.every(l=>typeof l.text==='string' && (l.originalText===undefined || typeof l.originalText==='string' &&
          Array.from(l.originalText).length===Array.from(l.text).length) && Array.isArray(l.box) && l.box.length===4 && l.box.every(number)))) {
    throw invalid('Pass both ocr-review-scan.pdf and ocr-review.json from the same ocr result.');
  }
  const changes=data.pages.map(changesOf);
  return {baseBytes:scan.bytes,pages:data.pages,changes,total:changes.flat().length,skipped:new Set(data.skipped),allowLearning:true};
}

export async function ocrReview({files,options,signal,base,loadScript}) {
  await base({zip:true,font:true,core:true});
  await loadScript('js/pdf-handwriting.js','Pdf4AgentHandwriting');
  const {amend,revise}=Pdf4AgentHandwriting, terms=[];
  let review=restore(files);
  const {pageCount}=await PDFTools.inspectPDF(files.find(f=>f.mime==='application/pdf').bytes);
  if (pageCount!==review.pages.length) throw invalid('The review does not belong to this scan.');
  const known=new Set(review.changes.flat().map(c=>c.id));
  for (const id of [...options.revert,...options.apply]) if (!known.has(id)) throw invalid('Unknown correction '+id+'.');
  const skipped=new Set(review.skipped);
  options.revert.forEach(id=>skipped.add(id));options.apply.forEach(id=>skipped.delete(id));
  review={...review,skipped};
  for (const {page,line,text:wanted} of options.lines) {
    const row=review.pages[page-1]?.lines[line-1];
    if (!row) throw invalid('Page '+page+' has no line '+line+'.');
    const current=Array.from(text(row,review.changes[page-1],line-1,review.skipped)), next=Array.from(wanted), read=Array.from(row.originalText??row.text);
    if (current.length!==next.length) throw invalid('Line '+line+' on page '+page+' has '+current.length+' characters. The new text must have the same number, because every character keeps its place on the scan.');
    next.forEach((char,column)=>{
      if (char===current[column]) return;
      review=amend(review,page-1,line-1,column,char);
      if (read[column]!==char) terms.push({from:read[column],to:char,left:read[column-1]||'',right:read[column+1]||''});
    });
  }
  const {bytes,ocrTextPages}=await revise(review,review.skipped,signal);
  return {outputs:[{name:'ocr-reviewed.pdf',mime:'application/pdf',bytes},...reviewFiles(review).slice(1)],
    data:{text:ocrTextPages,dictionaryTerms:terms}};
}

export async function handwritingDictionary({files,options}) {
  const key=({from,to,left,right})=>JSON.stringify([from,to,left,right]);
  const terms=new Map((files[0]?dictionary(files[0]):[]).map(e=>[key(e),e]));
  const read=(list,path)=>list.map((entry,i)=>{
    try {return validateTerm({left:'',right:'',...entry,count:1});}
    catch {throw invalid('from and to need the same number of characters, 16 at most, without punctuation. left and right are one character each.','options.'+path+'['+i+']');}
  });
  for (const entry of read(options.remove,'remove')) if (!terms.delete(key(entry))) throw invalid('The dictionary has no rule '+entry.from+' → '+entry.to+' with that context.');
  for (const entry of read(options.add,'add')) {
    const old=terms.get(key(entry));
    terms.set(key(entry),old?{...old,count:Math.min(999999,old.count+1)}:entry);
  }
  const entries=[...terms.values()];
  if (entries.length>entryLimit) throw invalid('A dictionary holds at most '+entryLimit+' rules.');
  const changed=options.add.length || options.remove.length;
  return {...(changed?{outputs:[json('pdf4agent-dictionary.json',{kind:dictionaryKind,version:1,entries})]}:{}),data:{entries}};
}
