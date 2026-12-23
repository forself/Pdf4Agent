// The release builder, static-cache planner and runtime share this whitelist.
// Keep this module free of DOM operations at import time.
const scripts=Object.freeze({
  knowledge:'knowledge/knowledge.js',pdf:'vendor/pdf-lib.min.js',core:'js/pdf-tools.js',font:'vendor/fontkit.umd.min.js',
  zip:'vendor/jszip.min.js',security:'js/pdf-security.js',advanced:'js/pdf-advanced.js',
  html:'js/pdf-html.js',ocr:'js/pdf-ocr.js',office:'js/pdf-office.js',
  scan:'js/scan-image.js',detector:'js/scan-detector.js',uvdoc:'js/uvdoc-pack.js',flatten:'js/scan-unwarp.js'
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
  scan:['scan','detector','uvdoc','flatten','scanEditor','zip'],images:['imagesEditor'],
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
  const pending=new Map();
  function load(key){
    if(pending.has(key))return pending.get(key);
    const path=paths[key];
    const request=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.async=false;
      if(Object.hasOwn(features,key))script.pdf4AgentContext=shared;
      const cleanup=()=>{ delete script.pdf4AgentContext;delete script.pdf4AgentFeature;script.onload=null;script.onerror=null; };
      script.onerror=()=>{cleanup();script.remove();reject(new Error(path));};
      script.onload=()=>{
        const entry=script.pdf4AgentFeature;
        if(Object.hasOwn(features,key)&&!entry)return script.onerror();
        cleanup();resolve(entry);
      };
      script.src=new URL(path,document.baseURI).href;
      document.head.append(script);
    }).catch(error=>{pending.delete(key);throw error;});
    pending.set(key,request);
    return request;
  }
  return async (tool,onProgress)=>{
    const keys=dependencies(tool);
    let loaded=0;
    onProgress?.(0,keys.length);
    const result=await Promise.all(keys.map(async key=>{
      const value=await load(key);
      onProgress?.(++loaded,keys.length);
      return [key,value];
    }));
    return Object.fromEntries(result);
  };
}
