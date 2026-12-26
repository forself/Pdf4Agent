// The multi-document operation is separate from the single-tool gallery.
// Keep validation declarative for MCP clients. validatePlan checks ordering and placeholders.
const object = (properties, required=[]) => ({type:'object',additionalProperties:false,properties,required});
const choice = (...values) => ({type:'string',enum:values});
const text = maxLength => ({type:'string',minLength:1,maxLength});
const coordinate = {type:'number',minimum:0,maximum:1};
const version = {type:'integer',const:1};
const field = object({
  name:text(128),after:{type:'string',maxLength:80,description:'Read the value to the right of the first literal label on the same line inside this region.'},type:choice('text','number','phone','date'),
  page:{type:'integer',minimum:1},x:coordinate,y:coordinate,width:coordinate,height:coordinate
}, ['name','x','y','width','height']);
const template = object({version,mode:choice('acroform','regions'),
  fields:{type:'array',maxItems:100,items:field},
  ocr:choice('off','chi_tra','eng','jpn')
},['version','mode']);
template.description='Read electronic AcroForm values or use regions with normalized top-left x,y,width,height and 1-based page. Set ocr for blank regions.';
const pattern = {...text(120),description:'One safe path component. Use {name}, {index}, {part}, {firstLine} or {field:Name} after extract.'};
const step=(type,fields,required=[])=>object({type:{const:type},...fields},['type',...required]);
const steps = [
  step('ocr',{ocrDevice:choice('auto','gpu','cpu'),ocrMode:choice('print','handwriting','glm'),language:choice('chi_tra','eng','jpn'),
    layout:choice('auto','block','line'),scale:{type:'number',enum:[1,1.5,2,3]},smartCorrection:{type:'boolean'}}),
  step('split',{pages:{type:'integer',minimum:1,maximum:1000}}),
  step('split',{keyword:text(100)},['keyword']),
  step('extract',{template:{anyOf:[template,{type:'null'}]},format:choice('json','csv','xlsx','all')}),
  step('rename',{pattern}),step('folder',{pattern,keyword:{type:'string',maxLength:100},otherwise:pattern})
];
export function workflowSchema(limits,fileDefinition,ocr) {
  const plan=object({version,steps:{type:'array',minItems:1,maxItems:5,items:{anyOf:steps}}},['version','steps']);
  plan.description='One step of each type at most. Put AcroForm extraction before splitting or OCR. Print OCR is bundled. Supply the matching model ZIP for handwriting or glm.';
  const {locale,handwritingPack,glmPack}=ocr.properties;
  const dictionaryFile={...handwritingPack,description:'Optional personal dictionary JSON (1 MiB) attached explicitly for this job only. Requires PP handwriting with smart correction.'};
  const optionsSchema=object({plan,locale,handwritingPack,glmPack,dictionaryFile},['plan']);
  const {maxFiles,maxFileBytes,maxTotalBytes}=limits;
  const files={type:'array',minItems:1,maxItems:maxFiles,items:{$ref:'#/$defs/file'}};
  return {id:'workflow',title:'Run a local PDF workflow',engine:'workflow',
    description:'Process a batch with an ordered JSON plan. OCR, split, extract fields, rename and classify. Returns one ZIP with PDFs and optional JSON, CSV or XLSX. Check warnings for failed inputs.',
    inputTypes:['application/pdf'],outputTypes:['application/zip'],fileConstraints:{minFiles:1,maxFiles,maxFileBytes,maxTotalBytes},
    optionsSchema,inputSchema:{...object({tool:{const:'workflow'},files,options:optionsSchema},['tool','files','options']),$defs:{file:fileDefinition}}};
}
