/** Browser-only additions. Capabilities and limitations are part of the interface. */
import './ocr-settings.js';
export const defaultOcrScales = globalThis.Pdf4AgentOcrScales;
export const additionalTools = [
 ['compress','pages'],['crop','edit'],['edit','edit'],['sign','security'],['redact','security'],['redact-raster','security'],
 ['repair','pages'],['compare','edit'],['extract-text','pages'],['pdf-markdown','pages'],['forms','edit'],
 ['ocr','pages'],['html','images'],['scan','images'],['docx-pdf','convert'],['xlsx-pdf','convert'],['pptx-pdf','convert'],
].map(([id,category])=>({id,category,titleKey:`${id.endsWith('x-pdf')?'office':'advanced'}.tools.${id}.title`,descriptionKey:`${id.endsWith('x-pdf')?'office':'advanced'}.tools.${id}.description`,
 input:['docx-pdf','xlsx-pdf','pptx-pdf'].includes(id)?id.split('-')[0]:id==='html'?'html':id==='scan'?'images':id==='compare'?'pdf-pair':'pdf',
 multiple:['scan','compare'].includes(id),explicit:['ocr','repair','docx-pdf','xlsx-pdf','pptx-pdf'].includes(id),
 engine:id.endsWith('x-pdf')?'office':id==='ocr'?'ocr':id==='html'?'html':id==='scan'?'core':'advanced'}));
const f=(name,component,label,extra={})=>({name,component,labelKey:'advanced.'+label,...extra});
const n=(name,label,value,min,max)=>f(name,'NumberInput',label,{value,min,max,step:1});
const tx=(name,label,extra={})=>f(name,'TextInput',label,{value:'',...extra});
const ch=(name,label,items,value)=>f(name,'Dropdown',label,{value,items:items.map(([value,label])=>({value,labelKey:'advanced.'+label}))});
const h=key=>({component:'Text',textKey:'advanced.'+key});
const range=()=>({name:'range',component:'TextInput',labelKey:'fields.range',value:'',placeholderKey:'fields.rangePlaceholder',hintKey:'fields.rangeHint'});
const box=()=>[n('x','x',10,0,99),n('y','y',10,0,99),n('width','width',40,1,100),n('height','height',15,1,100),h('boxHelp')];
const image=(name,label)=>f(name,'File',label,{accept:'.png,.jpg,.jpeg,image/png,image/jpeg'});
const documentType=ch('ocrMode','ocrMode',[['print','ocrPrint'],['handwriting','ocrHand']],'print');
const fileEdition = globalThis.location?.protocol === 'file:';
const office = () => {
 const items = [{value:'light',labelKey:'office.officeLight'}];
 if (!fileEdition) items.push({value:'full',labelKey:'office.officeFull'});
 return [
  {name:'officeMode',component:'Dropdown',labelKey:'office.officeMode',value:fileEdition?'light':'',required:true,items},
  {component:'Text',textKey:'office.officeHelp'}
 ];
};
export const additionalSchemas={
 compress:[ch('scale','scale',[['1','dpi72'],['1.5','dpi108'],['2','dpi144']],'1.5'),ch('quality','quality',[['0.5','q50'],['0.75','q75'],['0.9','q90']],'0.75'),h('compressHelp')],
 crop:[range(),n('left','left',20,0,2000),n('right','right',20,0,2000),n('top','top',20,0,2000),n('bottom','bottom',20,0,2000),h('cropHelp')],
 edit:[range(),ch('kind','kind',[['text','text'],['image','image'],['rectangle','rectangle']],'text'),tx('text','text',{value:'PDF',maxLength:1000,visibleWhen:{kind:'text'},required:true}),n('fontSize','fontSize',20,4,200),tx('color','color',{value:'#184e77',maxLength:7}),{...image('editImage','image'),visibleWhen:{kind:'image'}},...box(),h('editHelp')],
 sign:[range(),image('signatureImage','signatureImage'),...box(),h('signHelp')],
 redact:[range(),...box(),ch('scale','scale',[['1','dpi72'],['1.5','dpi108'],['2','dpi144']],'2'),h('redactContentHelp')],
 'redact-raster':[range(),...box(),ch('scale','scale',[['1','dpi72'],['1.5','dpi108'],['2','dpi144']],'1.5'),h('redactHelp')],
 repair:[h('repairHelp')],
 compare:[h('compareHelp')],
 'extract-text':[range(),h('textHelp')],
 'pdf-markdown':[range(),h('markdownHelp')],
 forms:[ch('flatten','flatten',[['false','keepFields'],['true','flattenYes']],'false'),h('formsHelp')],
 ocr:[
  // The API uses one mode. The form first selects the document type, then the handwriting model.
  {...documentType,items:[...documentType.items,{value:'glm',labelKey:'advanced.ocrGlm'}],ui:{items:documentType.items}},
  {...ch('handwritingModel','handwritingModel',[['pp','ocrPp'],['glm','ocrGlm']],'pp'),uiOnly:true,visibleWhen:{ocrMode:'handwriting'}},
  f('smartCorrection','Checkbox','smartCorrection',{
    value:true,hintKey:'advanced.smartCorrectionHint',visibleWhen:{ocrMode:'handwriting'},
    ui:{visibleWhen:{ocrMode:'handwriting',handwritingModel:'pp'}}
  }),
  {...ch('language','ocrLanguage',[['eng','english'],['chi_tra','traditional'],['jpn','japanese']],'chi_tra'),visibleWhen:{ocrMode:'print'}},
  {...ch('layout','ocrLayout',[['auto','layoutAuto'],['block','layoutBlock'],['line','layoutLine']],'auto'),visibleWhen:{ocrMode:'print'}},
  f('glmPack','File','glmPack',{accept:'.zip,application/zip',visibleWhen:{ocrMode:'glm'},ui:{visibleWhen:{ocrMode:'handwriting',handwritingModel:'glm'}},warningKey:'advanced.glmWarning',hintKey:'advanced.glmHelp',download:{href:'https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip',labelKey:'advanced.downloadGlmPack'}}),
  f('handwritingPack','File','handwritingPack',{accept:'.zip,application/zip',hintKey:'advanced.handwritingHelp',visibleWhen:{ocrMode:'handwriting'},ui:{visibleWhen:{ocrMode:'handwriting',handwritingModel:'pp'}},download:{href:'https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip',labelKey:'advanced.downloadHandwritingPack'}}),
  f('scale','Dropdown','scale',{value:String(defaultOcrScales.print),items:['1','1.5','2','3'].map(value=>({value,labelKey:'fields.dpi'+(Number(value)*72)}))}),h('ocrHelp')],
 html:[h('htmlHelp')],
 scan:[],
 'docx-pdf':office(),
 'xlsx-pdf':office(),
 'pptx-pdf':office(),
};
