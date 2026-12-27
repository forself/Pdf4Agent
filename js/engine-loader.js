import {installResources} from './runtime-assets.js';
// The release builder, static-cache planner and runtime share this whitelist.
// Keep this module free of DOM operations at import time.
const scripts=Object.freeze({
  knowledge:'knowledge/knowledge.js',pdf:'vendor/pdf-lib.min.js',core:'js/pdf-tools.js',font:'vendor/fontkit.umd.min.js',
  zip:'vendor/jszip.min.js',security:'js/pdf-security.js',advanced:'js/pdf-advanced.js',
  html:'js/pdf-html.js',ocr:'js/pdf-ocr.js',office:'js/pdf-office.js',
  resources:'js/document-resources.js',scan:'js/scan-image.js',detector:'js/scan-detector.js',uvdoc:'js/uvdoc-pack.js',flatten:'js/scan-unwarp.js'
});
export const features=Object.freeze({
  officeExport:'js/pdf-office-export.js',translation:'js/translation-ui.js',pipeline:'js/studio.js',
  scanEditor:'js/scan-editor.js',imagesEditor:'js/image-cuts.js',blockEditor:'js/block-editor.js'
});
export const featureFile=id=>'js/features/'+id+'.js';
const paths=Object.freeze({...scripts,...Object.fromEntries(Object.keys(features).map(key=>[key,featureFile(key)]))});
export const engineFiles=Object.freeze(Object.values(paths));
const groups={
  core:[], security:['security'], advanced:['advanced','font'], html:['html'],
  ocr:['ocr','font','zip'],office:['office','font','zip'],officeExport:['officeExport','zip'],
  translate:['translation','advanced','font','ocr','zip'],pipeline:['pipeline','advanced','font','ocr','zip']
};
const extras={
  scan:['resources','scan','detector','uvdoc','flatten','scanEditor','zip'],images:['imagesEditor'],
  repair:['security'],edit:['blockEditor'],watermark:['font'],'page-numbers':['font']
};
export function dependencies({id,engine}){
  if(id==='zip'||id==='knowledge')return [id];
  if(!Object.hasOwn(groups,engine))throw new Error('Unknown document engine');
  return [...new Set(['pdf','core',...groups[engine],...(Object.hasOwn(extras,id)?extras[id]:[])])];
}

// Script tags work on opaque file origins as well as HTTPS. The feature
// bundles receive the original Bricks adapter through their own script node.
// They install no second registry, shared application state or global handlers.
export function createLoader(shared) {
  const assets=installResources(new URL('./',document.baseURI));
  const active=new Map();
  async function load(key,signal){
    const waiting=active.get(key)||new Set();
    active.set(key,waiting);
    const token={signal};
    waiting.add(token);
    const feature=Object.hasOwn(features,key);
    try{
      return await assets.script(paths[key],undefined,
        tag=>{if(feature)tag.pdf4AgentContext=shared;},
        tag=>{
          if(!feature)return true;
          if(!tag.pdf4AgentFeature)throw Error();
          return tag.pdf4AgentFeature;
        },
        ()=>[...waiting].some(item=>!item.signal?.aborted));
    }finally{waiting.delete(token);}
  }
  return async (tool,onProgress,signal)=>{
    const keys=dependencies(tool);
    let loaded=0;
    onProgress?.(0,keys.length);
    const result=await Promise.all(keys.map(async key=>{
      const value=await load(key,signal);
      signal?.throwIfAborted();
      onProgress?.(++loaded,keys.length);
      return [key,value];
    }));
    return Object.fromEntries(result);
  };
}
