/** Which calls depend on looking at a picture. Pure data and checks, shared by
 *  the catalog, the browser runtime and MCP. */
const pages=['edit','sign','redact','redact-raster'];
export const visionLevel=id=>[...pages,'scan','images','workflow'].includes(id)?'conditional':undefined;

export const alternatives={
  view:'read-blocks, extract-text, ocr, inspect or analyze-images',
  scan:'autoCrop=true, or corners copied from analyze-images',
  images:'imageCuts copied from analyze-images',
  'translation-edit':'edits on the listed items, or layout="reflow" for scanned pages',
  'edit-blocks':'block ids from read-blocks. For a scan, run ocr first, then read-blocks',
  edit:'ocr first, then positions from read-blocks'
};
/** Positions on pictures (numbers) and on PDF pages (page numbers, or null for the range option). */
export function positions(id,options={}) {
  const pictures=[], targets=[], numbers=values=>{if (Array.isArray(values) && values.length) pictures.push(values);};
  if (id==='scan') for (const source of [options,...(options.pages||[])]) {numbers(source?.corners);numbers(source?.edges);}
  if (id==='images') for (const cuts of options.imageCuts||[]) {numbers(cuts?.x);numbers(cuts?.y);}
  if (id==='translation-edit') for (const {area} of options.regions||[]) numbers([area.x,area.y,area.width,area.height]);
  if (id==='edit-blocks') for (const edit of options.edits||[]) if (edit.area) targets.push(edit.page);
  if (id==='workflow') for (const step of options.plan?.steps||[]) if (step.type==='extract' && step.template?.mode==='regions') targets.push(...(step.template.fields||[]).map(f=>f.page||1));
  if (pages.includes(id)) {
    if (options.rectangles) for (const {page} of options.rectangles) targets.push(page??null);
    else if (['x','y','width','height'].some(key=>options[key]!==undefined)) targets.push(null);
  }
  return {pictures,targets};
}
export function refusal(id,detail='') {
  return Object.assign(Error('This call needs an agent that can see images'+(detail?' ('+detail+')':'')+
    '. Do not repeat it. Without vision, use '+(alternatives[id]||alternatives.edit)+'.'),{code:'VISION_REQUIRED'});
}
/** Browser only. Positions on a page that has text can come from its text blocks. */
export async function requireText(id,raw,options,bytes) {
  const {targets}=positions(id,raw);
  if (!targets.length) return;
  const doc=await PDFTools.renderDocument(bytes);
  try {
    const list=new Set(targets.flatMap(page=>page===null?PDFTools.parseRange(options.range,doc.numPages).map(i=>i+1):[page]));
    for (const number of list) {
      if (number>doc.numPages) continue;
      const page=await doc.getPage(number), {items}=await page.getTextContent();
      page.cleanup();
      if (!items.some(item=>item.str?.trim())) throw refusal(id,'page '+number+' has no text layer');
    }
  } finally {await doc.destroy();}
}
