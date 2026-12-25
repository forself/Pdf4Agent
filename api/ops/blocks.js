// The web block editor in two calls: read the blocks, then send the changes.
import {openBlockSource,writeBlocks} from '../../js/block-writer.js';
import {invalid,parsePages,round} from './shared.js';

const box=({x,y,width,height})=>({x:round(x),y:round(y),width:round(width),height:round(height)});
const engine=base=>base({font:true,core:true});

export async function readBlocks({files,options,signal,base,progress}) {
  await engine(base);
  const source=await openBlockSource(files[0],signal);
  try {
    const numbers=parsePages(options.pages,source.pageCount), pages=[], warnings=[];
    for (const number of numbers) {
      const {width,height,blocks}=await source.read(number);
      if (!blocks.some(b=>b.kind==='text')) warnings.push('Page '+number+' has no text. For a scan, run ocr first to get text positions.');
      pages.push({page:number,width:round(width),height:round(height),blocks:blocks.map(b=>({id:b.id,kind:b.kind,...box(b),
        ...(b.kind==='text'?{text:b.text,fontSize:round(b.fontSize||0),color:b.color}:{}),...(b.angle?{angle:b.angle}:{}),native:!!b.native}))});
      progress(pages.length/numbers.length);
    }
    return {data:{unit:'points from the top left of the displayed page',pageCount:source.pageCount,pages},warnings};
  } finally {await source.close();}
}

export async function editBlocks({files,options,signal,base,progress}) {
  await engine(base);
  if (files[0].mime!=='application/pdf') throw invalid('The first input must be the PDF. Images follow it.');
  const source=await openBlockSource(files[0],signal), pages=new Map(), edits=[];
  try {
    for (const [i,edit] of options.edits.entries()) {
      const at='options.edits['+i+']';
      if (edit.page>source.pageCount) throw invalid('Page '+edit.page+' does not exist.',at+'.page');
      if (!pages.has(edit.page)) pages.set(edit.page,await source.read(edit.page));
      if (!edit.id===!edit.area) throw invalid('Give either a block id or an area.',at);
      const block=edit.id && pages.get(edit.page).blocks.find(b=>b.id===edit.id);
      if (edit.id && !block) throw invalid('Block '+edit.id+' is not on page '+edit.page+'. Call read-blocks again after every change.',at+'.id');
      const {action}=edit, from=block||edit.area, image=edit.image && files[edit.image-1];
      if (action==='image' && (!image || !image.mime.startsWith('image/'))) throw invalid('image must be the 1-based number of a PNG or JPEG input.',at+'.image');
      if (action==='move' && !block) throw invalid('Only a block with an id can be moved.',at);
      if (action==='text' && !edit.text) throw invalid('text is required.',at+'.text');
      const kind=action==='move'?block.kind:action;
      edits.push({page:edit.page,id:edit.id||'m'+i,kind,manual:!block,source:box(from),box:edit.box||{x:from.x,y:from.y,width:from.width,height:from.height},
        background:edit.background,text:edit.text??block?.text,color:edit.color,fontSize:edit.fontSize,fit:edit.fit,
        ...(image && action==='image'?{imageBytes:image.bytes}:{})});
    }
  } finally {await source.close();}
  const {bytes,flattened}=await writeBlocks({file:files[0],edits,signal,onProgress:({current,total})=>progress(current/total)});
  const warnings=flattened.length?['Page(s) '+flattened.join(', ')+' became an image, because the changed area was not separate text or a separate picture. Text on them is no longer selectable; run ocr to restore it.']:[];
  return {outputs:[{name:files[0].name.replace(/\.pdf$/i,'')+'_edited.pdf',mime:'application/pdf',bytes,report:{flattenedPages:flattened}}],warnings};
}
