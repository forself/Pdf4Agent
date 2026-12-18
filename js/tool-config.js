/** Data-only tool and form definitions. Rendering belongs to Bricks4Agent components. */
import {additionalTools,additionalSchemas} from './advanced-config.js';
import {exportTools,exportSchemas} from './office-export-config.js';
export const actionSymbols = Object.freeze({up:'↑',down:'↓',remove:'×',moveEarlier:'←',moveLater:'→'});
export const toolDefinitions = [
  ['merge','pages',true],['split','pages'],['images','images',true],['pdf-images','images'],
  ['extract','pages'],['reorder','edit'],['delete','edit'],['rotate','edit'],
  ['watermark','edit'],['page-numbers','edit'],['encrypt','security'],['decrypt','security'],
].map(([id,category,popular=false])=>Object.freeze({id,category,popular,titleKey:`tools.${id}.title`,descriptionKey:`tools.${id}.description`,input:id==='images'?'images':'pdf',multiple:['images','merge'].includes(id),explicit:['encrypt','decrypt'].includes(id),engine:['encrypt','decrypt'].includes(id)?'security':'core'})).concat(additionalTools,exportTools);

const field=(name,component,labelKey,extra={})=>({name,component,labelKey:`fields.${labelKey}`,...extra});
const text=(name,label,extra={})=>field(name,'TextInput',label,extra);
const number=(name,label,value,min,max,extra={})=>field(name,'NumberInput',label,{value,min,max,step:1,...extra});
const choice=(name,label,items,value,extra={})=>field(name,'Dropdown',label,{items:items.map(([value,label])=>({value,labelKey:`fields.${label}`})),value,...extra});
const help=key=>({component:'Text',textKey:`fields.${key}`});
const range=()=>text('range','range',{value:'',placeholderKey:'fields.rangePlaceholder',hintKey:'fields.rangeHint'});
const position=()=>choice('position','position',[['center','center'],['top','top'],['bottom','bottom']],'center');
const pagePositions=[['bottom-center','bottomCenter'],['bottom-left','bottomLeft'],['bottom-right','bottomRight'],['top-center','topCenter'],['top-left','topLeft'],['top-right','topRight']];
export const toolSchemas = Object.freeze({
  ...additionalSchemas,
  ...exportSchemas,
  merge:[choice('order','mergeOrder',[['append','orderAppend'],['alternate','orderAlternate'],['alternate-reverse','orderAlternateReverse']],'append'),help('mergeHelp')],
  split:[choice('splitMode','splitMode',[['each','splitEach'],['every','splitEvery'],['ranges','splitRanges']],'each'),number('every','every',2,1,100000,{visibleWhen:{splitMode:'every'}}),text('ranges','ranges',{value:'',placeholder:'1-3;4-6;7',hintKey:'fields.rangesHint',visibleWhen:{splitMode:'ranges'},required:true}),help('zipHelp')],
  images:[choice('paper','paper',[['A4','a4'],['A5','a5'],['Letter','letter'],['original','original']],'A4'),choice('orientation','orientation',[['portrait','portrait'],['landscape','landscape']],'portrait'),number('margin','margin',20,0,100),choice('fit','fit',[['contain','contain'],['cover','cover']],'contain'),help('imagesHelp')],
  'pdf-images':[range(),choice('format','imageFormat',[['png','png'],['jpeg','jpg']],'png'),choice('scale','resolution',[['1','dpi72'],['1.5','dpi108'],['2','dpi144'],['3','dpi216']],'1.5'),choice('quality','quality',[['0.65','quality65'],['0.85','quality85'],['0.95','quality95']],'0.85',{visibleWhen:{format:'jpeg'}}),help('pdfImagesHelp')],
  extract:[range()],
  delete:[{...range(),labelKey:'fields.deleteRange'},help('deleteHelp')],
  rotate:[range(),choice('rotation','rotation',[['90','deg90'],['180','deg180'],['270','deg270']],'90')],
  reorder:[help('reorderHelp')],
  watermark:[range(),choice('watermarkType','watermarkType',[['text','text'],['image','image']],'text'),text('text','watermarkText',{defaultKey:'fields.defaultWatermark',maxLength:80,required:true,visibleWhen:{watermarkType:'text'}}),number('size','fontSize',40,4,200,{visibleWhen:{watermarkType:'text'}}),number('angle','angle',-35,-180,180,{visibleWhen:{watermarkType:'text'}}),field('watermarkImage','File','watermarkImage',{accept:'.png,.jpg,.jpeg,image/png,image/jpeg',visibleWhen:{watermarkType:'image'}}),choice('opacity','opacity',[['0.15','opacity15'],['0.25','opacity25'],['0.5','opacity50'],['1','opacity100']],'0.25'),position(),help('watermarkHelp')],
  'page-numbers':[range(),text('format','pageFormat',{value:'{page} / {total}',hintKey:'fields.pageFormatHint',maxLength:80,required:true}),number('start','start',1,0,999999),number('size','fontSize',11,4,200),choice('position','position',pagePositions,'bottom-center')],
  encrypt:[text('password','password',{type:'password',value:'',required:true,maxLength:100,autocomplete:'new-password',hintKey:'fields.passwordHint'}),text('confirmPassword','confirmPassword',{type:'password',value:'',required:true,maxLength:100,autocomplete:'new-password'}),text('ownerPassword','ownerPassword',{type:'password',value:'',maxLength:100,autocomplete:'new-password',hintKey:'fields.ownerPasswordHint'}),choice('allowPrint','allowPrint',[['full','printFull'],['low','printLow'],['none','printNone']],'full'),choice('allowModify','allowModify',[['all','modifyAll'],['annotate','modifyAnnotate'],['form','modifyForm'],['assembly','modifyAssembly'],['none','modifyNone']],'all'),field('allowCopy','Checkbox','allowCopy',{value:true,hintKey:'fields.permissionsHint'}),help('encryptHelp')],
  decrypt:[text('password','originalPassword',{type:'password',value:'',maxLength:100,autocomplete:'off',hintKey:'fields.originalPasswordHint'}),help('decryptHelp')],
  scan:[choice('paper','paper',[['A4','a4'],['A5','a5'],['Letter','letter'],['original','original']],'A4'),choice('orientation','orientation',[['portrait','portrait'],['landscape','landscape']],'portrait'),number('margin','margin',20,0,100),choice('fit','fit',[['contain','contain'],['cover','cover']],'contain'),{component:'Text',textKey:'scan.settings'}],
});
export const outputNameField=text('outputName','outputName',{value:'',placeholderKey:'fields.outputNamePlaceholder',maxLength:100});
