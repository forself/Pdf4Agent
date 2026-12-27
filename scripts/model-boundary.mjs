import {createHash} from 'node:crypto';

// Check the CSP of each shipped entry on disk and inside the self-generated ZIP.
export async function verifyModelBoundaries(bytes) {
  const documentEngines=JSON.parse(await bytes('scripts/model4agent.json'));
  const libraryEngines=JSON.parse(await bytes('knowledge/models/SNAPSHOT.json'));
  if (documentEngines.source!=='https://github.com/forself/Model4Agent'||
      !/^[a-f0-9]{40}$/.test(documentEngines.commit)||
      ['commit','version','source'].some(key=>documentEngines[key]!==libraryEngines[key]))
    throw Error('Library and document engines must share a single Model4Agent release');
  const hash=value=>createHash('sha256').update(value).digest('hex');
  const search='retrieval.js';
  if (hash(await bytes('knowledge/models/'+search))!==libraryEngines.entries[search])
    throw Error('Unverified Model4Agent retrieval engine');
  for (const name of ['manager.js','panel.js','semantic-accelerator.js','qwen-accelerator.js']){
    if (hash(await bytes('knowledge/models/'+name))!==libraryEngines.entries[name])
      throw Error('Invalid local inference resource '+name);
  }
  for (const name of ['js/document-resources.js','js/ocr-runtime.js','js/ocr-accelerator.js','js/glm-worker.js','js/translation-worker.js','js/translation-engine.js','js/scan-detector.js','js/handwriting-worker.js']){
    if (!documentEngines.entries[name]) throw Error('Missing Model4Agent engine '+name);
  }
  for (const [name,expected] of Object.entries(documentEngines.entries)) {
    if (!/^(?:js\/[a-z0-9-]+\.js|scripts\/[a-z0-9-]+\.(?:mjs|py))$/.test(name)||
        hash(await bytes(name))!==expected) throw Error('Invalid document engine '+name);
  }
  const lock=JSON.parse(await bytes('b4a.lock.json'));
  const {bricks,files}=JSON.parse(await bytes('knowledge/vendor/sources.json'));
  if (bricks.repository!=='https://github.com/forself/Bricks4Agent'||bricks.commit!==lock.repositoryCommit)
    throw Error('Model UI must use the same Bricks4Agent release as the toolbox');
  for (const id of ['BasicButton','NativeDialog','TextInput','Dropdown','FileInput','Progress']) {
    if (!bricks.components.includes(id)) throw Error('Missing library component '+id);
  }
  for (const name of ['vendor/bricks.js','vendor/theme.css','vendor/buttons.css','vendor/palette.css','vendor/cards.css']){
    const digest=createHash('sha256').update(await bytes('knowledge/'+name)).digest('hex');
    if (files[name]!==digest) throw Error('Library bundle differs from the Bricks4Agent build: '+name);
  }
  const controller=(await bytes('knowledge/index.html')).toString();
  const retrieval=controller.indexOf('src="models/retrieval.js"');
  if (retrieval<0 || controller.indexOf('src="knowledge.js"')<=retrieval)
    throw Error('Load Model4Agent retrieval before opening the library');
  let prior=-1;
  for(const script of ['models/catalog.js','models/manager.js','models/panel.js','models/providers.js','models/connection.js','model.js','app.js']){
    const position=controller.indexOf('src="'+script+'"');
    if(position<=prior)throw Error('Missing or misplaced library script '+script);
    prior=position;
  }
  // Keep the application and the embedded library disconnected by default.
  // The connector's own CSP may address only the supported loopback services.
  function sources(html, directive) {
    const csp=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1];
    const row=csp?.split(';').map(line=>line.trim().split(/\s+/)).find(([name])=>name===directive);
    if (!row) throw Error('Missing '+directive+' policy');
    return row.slice(1);
  }
  const origin="'self'",blocked="'none'";
  const main=(await bytes('index.html')).toString();
  if (sources(main,'connect-src').join(' ')!=="'self' blob: data:" ||
      sources(controller,'connect-src').join(' ')!=='blob:' ||
      sources(controller,'frame-src').join(' ')!==origin)
    throw Error('Network policy changed in toolbox or library');
  const bridge=(await bytes('knowledge/models/bridge.html')).toString();
  const loopback=new Set(['http://127.0.0.1:17431','http://127.0.0.1:11434','http://127.0.0.1:1234']);
  const connections=sources(bridge,'connect-src');
  if (sources(bridge,'default-src').join(' ')!==blocked || sources(bridge,'script-src').join(' ')!==origin ||
      connections.length!==loopback.size || !connections.every(dst=>loopback.delete(dst)))
    throw Error('Unexpected network policy in local model connector');
  for (const page of [main,controller,bridge]){
    if (/<script[^>]*\bsrc=["'][^"']*(?:relay\.mjs|https?:|\/\/)/i.test(page))
      throw Error('A browser page would execute relay code or an external script');
  }
  if (!bridge.includes('src="providers.js"') || !bridge.includes('src="bridge.js"')) throw Error('Disconnected bridge loader');
}
