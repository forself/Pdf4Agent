import {translateUnits,verifyPack,pivoted,japaneseFont} from './translation-engine.js';
export {pack,languages,verifyPack,pivoted} from './translation-engine.js';
import {readLayout,preservePdf} from './translation-layout.js';
export {readLayout};
import {readPages,makeTranslationPdf} from './translation-document.js';
export {readPages};

export async function translatePages(pages,options){
  if(options.layout!=='preserve')return translateUnits(pages,options);
  if(pages.length>200)throw Error('limit');
  const blocks=pages.flatMap(p=>p.blocks);
  const pending=blocks.filter(b=>!b.keep&&!b.edited&&b.source.trim());
  const values=pending.length?await translateUnits(pending,options,true):[];
  let index=0;
  return pages.map(p=>({...p,blocks:p.blocks.map(b=>{
    if(b.keep||b.edited||!b.source.trim())return b;
    const {translation,pivot}=values[index++];
    return {...b,translation:translation??'',pivot:pivot??undefined};
  })}));
}

export function asText(pages,bilingual){
  return pages.map(p=>bilingual?[p.source,p.translation].join('\n\n'):p.translation).join('\n\f\n');
}
export async function exportTranslation(pages,{format,source,target,translationPack,signal,bilingual=true,onProgress,layout,original,interactive=false}){
  signal?.throwIfAborted();
  const name='translation-'+source+'-'+target+'.'+format;
  if(format==='pdf'){
    const loadJapaneseFont=()=>japaneseFont(translationPack,signal);
    if(layout==='preserve'){
      const preview=interactive&&(target!=='ja'||!!translationPack);
      const result=await preservePdf(pages,{original,target,signal,loadJapaneseFont,onProgress,interactive:preview});
      return {name,mime:'application/pdf',...result};
    }
    const bytes=await makeTranslationPdf(pages,{source,target,bilingual,signal,loadJapaneseFont,onProgress});
    return {name,mime:'application/pdf',bytes};
  }
  if(layout==='preserve'||!['json','txt'].includes(format))throw Error('format');
  const json=format==='json';
  const value=json?JSON.stringify({source,target,pages},null,2):asText(pages,bilingual);
  return {name,mime:json?'application/json':'text/plain',bytes:new TextEncoder().encode(value)};
}

export async function process({files,options,signal,onProgress}){
  const progress=(ratio,phase)=>onProgress?.({phase,current:Math.round(1000*ratio),total:1000});
  const {source,target,ocr,translationPack}=options;
  await verifyPack(translationPack,{signal,onProgress:f=>progress(.08*f,'verify')});
  const read={source,ocr,signal,onProgress:(f,k)=>progress(.08+.27*f,k)};
  const layout=options.layout==='preserve'?await readLayout(files[0],read):null;
  const input=layout?.pages||await readPages(files[0],read);
  const pages=await translatePages(input,{...options,signal,onProgress:(f,k)=>progress(.35+.5*f,k)});
  const result=await exportTranslation(pages,{...options,original:layout?.bytes,signal,onProgress:f=>progress(.85+.15*f,'export')});
  result.ocrPages=pages.filter(p=>p.ocr).map(p=>p.page);
  result.skippedPages=pages.filter(p=>layout?!p.blocks.length:!p.source.trim()).map(p=>p.page);
  result.warnings=[];
  if(result.report){
    const {changed,kept,pages:details}=result.report;
    const list=details.filter(p=>p.kept).map(p=>p.page);
    result.warnings.push('Preserved layout: '+changed+' replacements, '+kept+' retained regions.'+
      (list.length?' Review page(s): '+list.join(', '):''));
    if(result.ocrPages.length)result.warnings.push('Scan text is covered on the original image. This is not redaction.');
    delete result.report;
  }
  if(result.skippedPages.length)result.warnings.push('No readable text on page(s): '+result.skippedPages.join(', '));
  if(pivoted(source,target))result.warnings.push('Translated through English. Verify the intermediate English and final text.');
  progress(1,'done');
  return [result];
}
