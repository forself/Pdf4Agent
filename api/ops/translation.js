// Translation projects for agents. Every call reads one file and writes a new
// one, so an earlier file is also the undo step of the web editor.
import {readPages,readLayout,translatePages,exportTranslation} from '../../js/translation.js';
import {saveProject,loadProject} from '../../js/translation-project.js';
import {createProtection,encryptProject,decryptProject,isEncryptedProject} from '../../js/translation-crypto.js';
import {mergeLibrary,decodeLibrary,encodeLibrary,planEntry,planMemories,applyPlan,validateLibrary} from '../../js/translation-memory.js';
import {checkTranslation} from '../../js/translation-quality.js';
import {recognizeRegion} from '../../js/translation-region.js';
import {invalid,round} from './shared.js';

const decode=bytes=>{
  try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);} catch {throw invalid('The text file must be UTF-8.');}
};
const translationErrors={
  pack:['VALIDATION_ERROR','Cannot verify Pdf4Agent-translation.zip. Use the model pack for this release.'],
  limit:['RESOURCE_LIMIT','The document exceeds 200 pages, 64 MiB or the text limit.'],
  project:['VALIDATION_ERROR','Not a valid Pdf4Agent translation project.'],
  library:['VALIDATION_ERROR','Not a valid translation library. A term may be 160 characters long, a memory 20,000 and a translation 3,000.'],
  password:['VALIDATION_ERROR','Use a password of 1 to 4096 characters.']
};
async function guarded(work) {
  try {return await work();}
  catch (error) {
    const known=translationErrors[error.message];
    throw known?Object.assign(Error(known[1]),{code:known[0]}):error;
  }
}
const libraryFile=files=>{
  const file=files[1];
  return file?decodeLibrary(decode(file.bytes)):[];
};

/** Displayed page geometry, as in the web editor. Offsets are points right and down. */
function geometry(page) {
  const [left,bottom,right,top]=page.view, unit=page.userUnit||1, rotation=page.rotation||0;
  const width=(rotation%180?top-bottom:right-left)*unit, height=(rotation%180?right-left:top-bottom)*unit;
  const [ox,oy]={0:[left,top],90:[left,bottom],180:[right,bottom],270:[right,top]}[rotation];
  const orient=(x,y)=>({0:[x,-y],90:[y,x],180:[-x,y],270:[-y,-x]})[rotation];
  const box=([x,y],[u,v])=>({x:Math.min(x,u),y:Math.min(y,v),width:Math.abs(x-u),height:Math.abs(y-v)});
  return {unit,
    move:(x,y)=>{const [dx,dy]=orient(x/unit,y/unit);return {dx,dy};},
    toPage:b=>{const p=(x,y)=>orient(x-ox,y-oy).map(n=>n*unit);
      const r=box(p(b.x,b.y),p(b.x+b.width,b.y+b.height));
      return {x:round(100*r.x/width),y:round(100*r.y/height),width:round(100*r.width/width),height:round(100*r.height/height)};},
    toPdf:r=>{const p=(x,y)=>{const [u,v]=orient(x/100*width/unit,y/100*height/unit);return [u+ox,v+oy];};
      return box(p(r.x,r.y),p(r.x+r.width,r.y+r.height));}};
}
const units=page=>page.blocks||[page];
function listing(state,only) {
  return state.pages.flatMap((page,i)=>units(page).map((b,j)=>({b,i,j})).filter(({i,j})=>!only || only.has(i+'/'+j)).map(({b,i,j})=>({
    page:i+1,...(page.blocks?{block:j+1,area:geometry(page).toPage(b)}:{}),source:b.source,translation:b.translation??'',
    ...(b.pivot?{english:b.pivot}:{}),...(b.keep?{keep:true}:{}),...(b.edited?{edited:true}:{}),...(b.manual?{manual:true}:{}),
    ...(Number.isFinite(b.confidence)?{ocrConfidence:Math.round(b.confidence)}:{})})));
}
async function archive(state,protection,signal) {
  const saved=await saveProject(state,{signal});
  return {name:saved.name,mime:'application/zip',bytes:protection?await encryptProject(saved.bytes,protection):saved.bytes};
}
const modelErrorNeed=()=>invalid('Pass translationPack to translate with the local model, or write each translation yourself with translation-edit.','options.translationPack');

export function translationProject(context) {
  const {files,options,signal,progress}=context, {source:from,target:to,layout,ocr,translationPack,password}=options;
  return guarded(async()=>{
    if (from===to) throw invalid('Choose different source and target languages.','options.target');
    await context.engines();
    const [file]=files, plain=file.mime==='text/plain', preserve=layout==='preserve';
    if (plain && preserve) throw invalid('layout="preserve" needs a PDF.','options.layout');
    const share=translationPack?.35:.95, read={source:from,ocr,signal,onProgress:(f=0)=>progress(f*share,'Reading the document')};
    let pages, original;
    if (plain) {
      const parts=decode(file.bytes).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\f');
      pages=parts.map((source,i)=>({page:i+1,source:source.trim(),ocr:false}));
      if (pages.length>200) throw Error('limit');
    } else if (preserve) ({pages,bytes:original}=await readLayout(file,read));
    else pages=await readPages(file,read);
    if (!pages.some(p=>units(p).some(b=>b.source.trim()))) throw invalid('No readable text. Check the file, or enable ocr for scanned pages.');
    const library=libraryFile(files);
    if (translationPack) pages=await translatePages(pages,{source:from,target:to,layout,translationPack,backend:options.backend,signal,onProgress:f=>progress(share+f*(.95-share),'Translating')});
    const reused=planMemories(pages,library,{from,to});
    if (reused.changes.length) pages=applyPlan(pages,reused);
    const state={from,to,ocrEnabled:ocr,bilingual:options.bilingual,library,file:plain?null:new File([file.bytes],file.name,{type:'application/pdf'}),
      preserve,translated:!!translationPack,index:0,block:0,pages,original,history:[],other:null};
    const protection=password && await createProtection(password);
    const kept=preserve?pages.filter(p=>p.skipped).map(p=>p.page):[];
    return {outputs:[await archive(state,protection,signal)],
      data:{from,to,layout,translated:state.translated,memoriesReused:reused.changes.length,items:listing(state)},
      warnings:[...(pages.some(p=>p.ocr)?['Text came from OCR on page(s) '+pages.filter(p=>p.ocr).map(p=>p.page).join(', ')+'.']:[]),
        ...(kept.length?['Some content on page(s) '+kept.join(', ')+' cannot be replaced and stays as it is.']:[]),
        ...(translationPack && from!=='en' && to!=='en'?['Translated through English. Check the english field and the final text.']:[])]};
  });
}

export function translationEdit(context) {
  const {files,options,signal,progress}=context, {translationPack}=options;
  return guarded(async()=>{
    await context.engines();
    let bytes=files[0].bytes, protection;
    if (await isEncryptedProject({bytes})) {
      if (!options.password) throw invalid('This project is protected. Pass its password.','options.password');
      try {({bytes,protection}=await decryptProject({bytes},options.password));}
      catch {throw invalid('The password is wrong or the project is damaged.','options.password');}
    }
    const state=await loadProject({bytes},{signal,onProgress:f=>progress(f*.25,'Opening the project')});
    const {from,to}=state, touched=new Set(), skipped=[];
    let {library}=state, changed=false;
    if (files[1]) {library=mergeLibrary(library,libraryFile(files),{overwrite:true}).library;changed=true;}
    const own=i=>{state.pages[i]={...state.pages[i],...(state.pages[i].blocks?{blocks:state.pages[i].blocks.slice()}:{})};return state.pages[i];};
    const put=(i,j,value)=>{const page=own(i);if (page.blocks) page.blocks[j]=value;else state.pages[i]=value;touched.add(i+'/'+j);changed=true;};
    const locate=({page,block=1},at)=>{
      const row=state.pages[page-1], item=row && units(row)[block-1];
      if (!item) throw invalid('Page '+page+' has no item '+block+'.',at);
      return [page-1,block-1,item];
    };
    state.pages=state.pages.slice();

    // Regions the extraction missed, such as text inside a picture.
    for (const [n,{page,area,text,translation}] of options.regions.entries()) {
      const at='options.regions['+n+']', row=state.pages[page-1];
      if (!state.preserve || !row) throw invalid(row?'Regions need a project with layout="preserve".':'Page '+page+' does not exist.',at);
      if (area.x+area.width>100.001 || area.y+area.height>100.001) throw invalid('The region extends past the page.',at+'.area');
      const place=geometry(row).toPdf(area), overlaps=b=>b.x<place.x+place.width && place.x<b.x+b.width && b.y<place.y+place.height && place.y<b.y+b.height;
      if (row.blocks.some(overlaps)) throw invalid('The region overlaps an existing item. Edit that item instead.',at+'.area');
      const read=await recognizeRegion(state.original,page-1,{x:area.x/100,y:area.y/100,width:Math.min(area.width/100,1-area.x/100),height:Math.min(area.height/100,1-area.y/100)},{source:from,signal});
      const source=text??read.text;
      if (!source.trim()) throw invalid('No text could be read in this region. Pass text yourself.',at+'.text');
      own(page-1).blocks.push({...place,manual:true,source,originalText:'',ocrText:read.text,translation:translation??'',confidence:text===undefined?read.confidence:100,
        ocrReviewed:text!==undefined,background:read.background,complex:read.complex,edited:translation!==undefined});
      touched.add((page-1)+'/'+(row.blocks.length));changed=true;
    }
    for (const [n,edit] of options.edits.entries()) {
      const at='options.edits['+n+']', [i,j,item]=locate(edit,at), next={...item};
      if (edit.source!==undefined && edit.source!==item.source) {
        next.originalText??=item.source;next.source=edit.source;delete next.pivot;
        if (Number.isFinite(next.confidence)) next.ocrReviewed=true;
        if (edit.translation===undefined && !next.keep) {next.translation='';next.edited=false;}
      }
      if (edit.translation!==undefined) {next.translation=edit.translation;next.edited=true;}
      if (edit.keep!==undefined) {if (!state.preserve) throw invalid('keep needs layout="preserve".',at+'.keep');next.keep=edit.keep;next.originalText??=item.source;}
      if (edit.placement) {
        if (!state.preserve) throw invalid('placement needs layout="preserve".',at+'.placement');
        const {right=0,down=0,size}=edit.placement, page=geometry(state.pages[i]);
        next.placement={...page.move(right,down),...(size?{size:size/page.unit}:{})};
      }
      if (next.translation?.length>(state.preserve?3000:1500000)) throw invalid('The translation is too long.',at+'.translation');
      put(i,j,next);
      if (edit.remember) library=mergeLibrary(library,[{kind:'memory',from,to,source:next.source,target:next.translation}],{overwrite:true}).library;
    }
    if (options.remove.length) {
      const list=options.remove.map((r,n)=>{const [i,j,item]=locate(r,'options.remove['+n+']');if (!item.manual) throw invalid('Only added regions can be removed. Set keep=true to leave other text as it is.');return [i,j];});
      for (const [i,j] of list.sort((a,b)=>b[1]-a[1])) own(i).blocks.splice(j,1);
      touched.clear();changed=true;
    }
    if (options.translate) {
      if (!translationPack) throw modelErrorNeed();
      const before=state.pages;
      // Keep what is already translated. Send only the empty items to the model.
      const work=before.map(p=>p.blocks?{...p,blocks:p.blocks.map(b=>b.translation?.trim()?{...b,keep:true}:b)}:p);
      if (state.preserve) {
        const done=await translatePages(work,{source:from,target:to,layout:'preserve',translationPack,backend:options.backend,signal,onProgress:f=>progress(.25+.45*f,'Translating')});
        state.pages=before.map((p,i)=>({...p,blocks:p.blocks.map((b,j)=>{
          if (b.translation?.trim() || b.keep) return b;
          touched.add(i+'/'+j);return done[i].blocks[j];})}));
      } else {
        const missing=before.map((p,i)=>[p,i]).filter(([p])=>!p.translation?.trim() && p.source.trim());
        if (missing.length) {
          const done=await translatePages(missing.map(([p])=>p),{source:from,target:to,layout:'reflow',translationPack,backend:options.backend,signal,onProgress:f=>progress(.25+.45*f,'Translating')});
          missing.forEach(([,i],n)=>{state.pages[i]=done[n];touched.add(i+'/0');});
        }
      }
      changed=true;
    }
    const {includeEdited,bilingual=state.bilingual}=options, plan={from,to,includeEdited,bilingual};
    const apply=(result,label)=>{
      state.pages=applyPlan(state.pages,result);
      result.changes.forEach(c=>touched.add(c.page+'/'+c.index));
      const left=Object.entries(result.skipped).filter(([,n])=>n);
      if (left.length) skipped.push(label+': '+left.map(([k,n])=>n+' '+k).join(', '));
      if (result.changes.length) changed=true;
    };
    for (const entry of options.terms) {
      const term={kind:'term',from,to,source:entry.source,target:entry.target,...(entry.previous?{previous:entry.previous}:{})};
      library=mergeLibrary(library,[term],{overwrite:true}).library;changed=true;
      apply(planEntry(state.pages,term,{...plan,scope:'document'}),'Term "'+entry.source+'"');
    }
    if (options.reuseMemories) apply(planMemories(state.pages,library,plan),'Memories');
    state.library=validateLibrary(library);
    if (bilingual!==state.bilingual) {state.bilingual=bilingual;changed=true;}
    const rows=state.pages.flatMap(units);
    state.translated=rows.every(b=>b.keep || !b.source.trim() || b.translation?.trim());
    state.index=state.block=0;state.history=[];
    if (state.other) state.other={...state.other,history:[]};
    if (options.newPassword!==undefined) {protection=options.newPassword?await createProtection(options.newPassword):null;changed=true;}

    const outputs=[], warnings=[...skipped];
    let report;
    const missing=rows.filter(b=>!b.keep && b.source.trim() && !b.translation?.trim()).length;
    if (options.export==='pdf' || options.check && state.preserve) {
      if (to==='ja' && !translationPack) throw invalid('A Japanese PDF needs the font in translationPack.','options.translationPack');
      const result=await exportTranslation(state.pages,{format:'pdf',source:from,target:to,translationPack,signal,bilingual,
        layout:state.preserve?'preserve':'reflow',original:state.original,onProgress:f=>progress(.7+.25*f,'Writing the PDF')});
      report=result.report;
      if (options.export==='pdf') outputs.push({name:result.name,mime:result.mime,bytes:result.bytes});
      for (const p of report?.pages||[]) {
        const unfit=p.indices.filter(j=>{const b=state.pages[p.page-1].blocks[j-1];return !b.keep && b.translation?.trim() && b.translation!==b.source;});
        if (unfit.length) warnings.push('Page '+p.page+': item(s) '+unfit.join(', ')+' did not fit and keep the original text. Shorten them or set placement.size.');
      }
    } else if (options.export==='txt' || options.export==='json') {
      const {name,mime,bytes}=await exportTranslation(state.preserve?state.pages.map(p=>({page:p.page,ocr:p.ocr,source:p.blocks.map(b=>b.source).join('\n'),
        translation:p.blocks.map(b=>b.keep?b.source:b.translation??'').join('\n')})):state.pages.map(p=>({...p,translation:p.translation??''})),{format:options.export,source:from,target:to,signal,bilingual});
      outputs.push({name,mime,bytes});
    } else if (options.export==='library') outputs.push({name:'translation-library.json',mime:'application/json',bytes:new TextEncoder().encode(encodeLibrary(state.library))});
    if (missing) warnings.push(missing+' item(s) have no translation.');
    const issues=options.check?checkTranslation(state.pages.map(p=>p.blocks?p:{...p,blocks:[p]}),report,{source:from,target:to})
      .map(({page,index,code,from,to})=>({page:page+1,...(state.preserve?{block:index+1}:{}),code,source:from,translation:to})):undefined;
    if (changed) outputs.unshift(await archive(state,protection,signal));
    return {outputs,warnings,data:{from,to,layout:state.preserve?'preserve':'reflow',translated:state.translated,libraryEntries:state.library.length,
      ...(issues?{issues}:{}),items:listing(state,changed && !options.list?touched:undefined)}};
  });
}
