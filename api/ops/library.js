// The knowledge base as a portable .p4adb file. Nothing is kept in the browser.
import {invalid} from './shared.js';

const engines=async({loadScript})=>{
  await loadScript('knowledge/models/retrieval.js','Model4AgentRetrieval');
  return loadScript('knowledge/knowledge.js','Knowledge4Agent');
};
const isBackup=file=>/\.p4adb$/i.test(file.name);
async function restore(db,file,password) {
  try {await db.restore(file.bytes,password||'');}
  catch {throw invalid(password?'The password is wrong or the library is damaged.':'Cannot open the library. If it is protected, pass its password.','options.password');}
}
async function catalog(db) {
  const types=new Map((await db.classify()).map(c=>[c.id,c]));
  return (await db.list()).map(({id,title,type,created,pages})=>({id,title,type,pages,added:new Date(created).toISOString(),
    category:types.get(id)?.category||'未分類',categoryTerms:types.get(id)?.terms||[]}));
}
async function guarded(work) {
  try {return await work();}
  catch (error) {
    if (error instanceof RangeError) throw Object.assign(Error('The library holds at most 2,000 documents, 50,000 pages, 8 million characters and 128 MiB of files.'),{code:'RESOURCE_LIMIT'});
    if (error instanceof TypeError) throw invalid(error.message);
    throw error;
  }
}

export function libraryUpdate(context) {
  const {files,options,signal,progress,base}=context;
  return guarded(async()=>{
    const knowledge=await engines(context), db=await knowledge.open({persistent:false}), added=[], warnings=[];
    try {
      const backups=files.filter(isBackup);
      if (backups.length>1) throw invalid('Pass one .p4adb library at a time.');
      if (backups.length) await restore(db,backups[0],options.password);
      const titles=new Map((await db.list()).map(d=>[d.id,d.title]));
      for (const id of options.remove) if (!await db.remove(id)) throw invalid('The library has no document '+id+'.','options.remove');
      const documents=files.filter(f=>!isBackup(f));
      for (const [i,file] of documents.entries()) {
        signal.throwIfAborted();progress(i/documents.length,'Adding '+file.name);
        const pdf=file.mime==='application/pdf';
        let pages;
        if (pdf) {
          await base({core:true});
          const doc=await PDFTools.renderDocument(file.bytes);
          pages=[];
          try {
            for (let n=1;n<=doc.numPages;n++) {
              signal.throwIfAborted();
              const page=await doc.getPage(n), {items}=await page.getTextContent();
              pages.push(items.filter(x=>typeof x.str==='string').map(x=>x.str+(x.hasEOL?'\n':'')).join(''));
              page.cleanup();
            }
          } finally {await doc.destroy();}
        } else {
          try {pages=new TextDecoder('utf-8',{fatal:true}).decode(file.bytes).split('\f');}
          catch {throw invalid(file.name+' must be UTF-8 text.');}
        }
        if (!pages.some(p=>p.trim())) {warnings.push(file.name+' has no text and was not added.'+(pdf?' Run ocr on it first.':''));continue;}
        if ([...titles.values()].includes(file.name)) warnings.push('The library already had a document named '+file.name+'. Both are kept.');
        const id=await db.add({title:file.name,type:file.mime,pages,bytes:file.bytes});
        titles.set(id,file.name);added.push(id);
      }
      for (const {from,to} of options.learn) await db.learn(from,to);
      for (const from of options.forget) await db.forget(from);
      progress(.95,'Saving the library');
      const bytes=await db.backup(options.newPassword??options.password??'');
      return {outputs:[{name:'Knowledge4Agent.p4adb',mime:'application/octet-stream',bytes}],warnings,
        data:{added,documents:await catalog(db),corrections:await db.corrections()}};
    } finally {db.close();}
  });
}

export function libraryQuery(context) {
  const {files,options}=context, {action,query='',category}=options;
  return guarded(async()=>{
    const knowledge=await engines(context), db=await knowledge.open({persistent:false});
    try {
      await restore(db,files[0],options.password);
      const need=name=>{if (!query.trim()) throw invalid('query is required for '+name+'.','options.query');};
      const documents=await catalog(db);
      const known=id=>{const doc=documents.find(d=>d.id===id);if (!doc) throw invalid('Pass the id of a document from action="list".','options.document');return doc;};
      const ids=category===undefined?undefined:documents.filter(d=>d.category===category).map(d=>d.id);
      const hit=({id,title,page,snippet,score,terms})=>({id,title,page,snippet,...(score===undefined?{}:{score:Math.round(score*1000)/1000}),...(terms?{terms}:{})});
      switch (action) {
        case 'list': return {data:{documents:ids?documents.filter(d=>ids.includes(d.id)):documents,corrections:await db.corrections()}};
        case 'search': need(action);return {data:{results:(await db.search(query,{mode:options.mode,limit:options.limit,ids})).map(hit)}};
        case 'passages': {
          need(action);
          if (options.document) known(options.document);
          const {sources}=await db.retrieve(query,{limit:4,id:options.document,ids});
          return {data:{question:query,passages:sources,note:'Answer only from these passages and cite the title and page.'}};
        }
        case 'similar': known(options.document);return {data:{results:await db.related(options.document,{limit:Math.min(options.limit,50)})}};
        case 'read': {
          const {title}=known(options.document), {pages}=await db.get(options.document);
          return {data:{id:options.document,title,pages:pages.map((text,i)=>({page:i+1,text}))}};
        }
        case 'export': {
          known(options.document);
          const {title,type,bytes}=await db.get(options.document);
          if (!bytes) throw invalid('The library holds only the text of this document. Use action="read".');
          return {outputs:[{name:title,mime:type,bytes}]};
        }
        case 'correct': need(action);return {data:{text:await db.correct(query)}};
      }
    } finally {db.close();}
  });
}
