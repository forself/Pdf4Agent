import {verifyModelBoundaries} from './model-boundary.mjs';
import {offlinePages,archivePath} from './offline-pages.mjs';
import {engineFiles} from '../js/engine-loader.js';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import JSZip from 'jszip';
import {descriptor, readDescriptor} from '../js/release-archive.js';
import {excludedOfficeRuntime} from './office-distribution.mjs';
import {verifyArchivedNotices} from './dependency-notices.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const packaged=await readFile(path.join(root,'dist/Pdf4Agent.zip'));
const archive=await JSZip.loadAsync(packaged);
const bytes=async file=>{if(!archive.file(file))throw Error('ZIP missing '+file);return archive.file(file).async('nodebuffer');};
const json=async file=>JSON.parse((await bytes(file)).toString());
const hash=value=>createHash('sha256').update(value).digest('hex');
const library=await json('knowledge/SNAPSHOT.json');
if (Object.keys(archive.files).some(name=>/\.gguf$|(?:^|\/)(?:Model4Agent|Knowledge4Agent)[^/]*\.zip$|^knowledge\/.*\.(?:onnx|safetensors|wasm)$/i.test(name)))
  throw Error('The knowledge base must not include optional inference packs or model weights');
await verifyModelBoundaries(bytes);
await bytes('scripts/vendor-ai.mjs');
const engines=await json('scripts/model4agent.json');
const documentAssets=Object.keys(engines.entries).filter(f=>f.startsWith('js/'));
for (const [path,digest] of Object.entries(engines.hostAssets)) {
  if (hash(await bytes(path))!==digest) throw Error('Changed host asset for Model4Agent: '+path);
}
if(library.sharedPDF!==hash(await bytes('portable/pdfjs.js')))throw Error('Shared PDF runtime mismatch');
for (const [name,pin] of Object.entries(library.entries)) {
  if(hash(await bytes('knowledge/'+name))!==pin.sha256) throw Error('Knowledge4Agent archive mismatch: '+name);
}
const snapshot=await json('lib/SNAPSHOT.json');let componentFiles=0;
for(const [library,manifest]of Object.entries(snapshot.content.libraries))for(const entry of manifest.entries){const name='lib/'+library+'/'+entry.path,content=await bytes(name);if(hash(content)!==entry.sha256)throw Error('ZIP component mismatch: '+name);componentFiles++;}
const lock=await json('b4a.lock.json');
if (lock.repositoryCommit!==snapshot.bricks4agent.repositoryCommit || lock.contentDigest!==snapshot.content.combinedDigest ||
    lock.localPatches?.length!==0 || snapshot.localPatches?.length!==0 || componentFiles!==snapshot.fileCount)
  throw Error('ZIP contains an untracked Bricks4Agent revision or local patches.');
for (const f of ['scripts/audit-ui.mjs','tests/bricks-runtime.mjs','js/boot-meter.js','lib/ui_components/common/BasicButton/BasicButton.theme.css']) await bytes(f);
const offline=await json('offline-manifest.json'),digest=createHash('sha256');
const shell=new Set(offline.shell);
if(shell.size>35 || !shell.has('portable/app.js') || !shell.has('index.html'))
  throw Error('Unexpected startup cache contents');
const libraryAssets=['portable/pdfjs.js',...Object.keys(library.entries).map(name=>'knowledge/'+name)];
if(libraryAssets.some(f=>shell.has(f)))throw Error('Library loaded during startup');
for(const file of [...shell,...engineFiles,...libraryAssets,...documentAssets]){
  if(!offline.files.includes(file)||offline.hashes[file]!==hash(await bytes(file)))
    throw Error('Missing or unpinned runtime file '+file);
}
for(const file of [...engineFiles,...documentAssets])if(shell.has(file))throw Error('Eager tool engine '+file);
await bytes('tests/startup-performance.mjs');
await bytes('tests/loading-layout.mjs');
await bytes('scripts/build-styles.mjs');
if(!shell.has('css/toolbox.min.css') || [...shell].filter(p=>p.startsWith('css/')).length!==1)throw Error('Expected one startup stylesheet for application styling');
const expectedPages=await offlinePages(offline.files,bytes);
if ((await bytes('sw.js')).toString()!==expectedPages.worker ||
    (await bytes(archivePath)).toString()!==expectedPages.archive ||
    hash(await bytes(archivePath))!==offline.hashes[archivePath] ||
    Object.entries(expectedPages.pins).some(([file,pin])=>pin!==offline.hashes[file]))
  throw Error('The offline HTML copies must match the release HTML byte for byte');
const {manifest:testedCache}=await json('tests/offline-verification-report.json');
if(testedCache.version!==offline.version || testedCache.workerVersion!==offline.version ||
    testedCache.resources!==offline.files.length || testedCache.bytes!==offline.bytes)
  throw Error('Offline browser checks do not match the packaged release');
await bytes('tests/cache-integrity.mjs');
await bytes('tests/model-boundary.mjs');
await bytes('tests/knowledge-webgpu.mjs');
const legalFileCount=await verifyArchivedNotices(bytes,offline.files);
const descriptorBytes=await bytes(descriptor), release=await readDescriptor(descriptorBytes);
if(!descriptorBytes.equals(await readFile(path.join(root,descriptor))))throw Error('Release descriptor differs from workspace');
if(Object.keys(archive.files).length!==release.files.length+1)throw Error('Unexpected ZIP members');
for(const entry of release.files){const data=await bytes(entry.path);if(entry.bytes!==data.length||entry.sha256!==hash(data)||!data.equals(await readFile(path.join(root,entry.path))))throw Error('Release content mismatch: '+entry.path);}
if(!packaged.equals(await readFile(path.join(root,'downloads/Pdf4Agent.zip'))))throw Error('Static download differs');
if(!(await readFile(path.join(root,'downloads/Pdf4Agent.zip.sha256'),'utf8')).startsWith(hash(packaged)+'  Pdf4Agent.zip'))throw Error('Static download checksum differs');
for(const file of offline.files){digest.update(file);digest.update(await bytes(file));}
if(digest.digest('hex').slice(0,20)!==offline.version)throw Error('Offline resource bytes do not match the ZIP manifest.');
const privacy=await json('tests/privacy-report.json');
const privacyChecks=['website','cancel','websiteIntegrity','cachedOfflineIntegrity','modifiedWebAsset',
  'webScriptAndRequest','localOnlineGate','phoneLocales','modifiedLocalAsset','folderIntegrity','enterAndBlockLinks',
  'reconnectLock','requestLockAndExit','scriptLock'];
if (privacy.version!==release.version || !privacy.pass ||
    hash(await bytes('js/privacy-hashes.js'))!==privacy.baselineSHA256 ||
    !['chrome','msedge'].every(channel=>privacy.cases.some(row=>row.channel===channel && row.pass &&
      row.localFiles>=row.hostedFiles && row.hostedFiles>100 && !row.errors.length && !row.external.length &&
      privacyChecks.every(name=>row.checks.includes(name))))) throw Error('Missing privacy checks for this build');
for(const file of ['PRIVACY.md','js/privacy-ui.js','js/privacy-copy.js','js/privacy-integrity.js',
  'js/privacy-monitor.js','css/privacy.css','tests/desk.mjs','css/desk.css','css/dialogs.css','css/workroom.css','js/desk.js','js/tool-icons.js','js/workroom.js','tests/privacy-processing.mjs','tests/integrity.mjs','tests/privacy-monitor.mjs']) await bytes(file);
for(const file of ['css/block-editor.css','js/block-editor.js','js/block-copy.js','js/block-native.js','js/block-writer.js','tests/block-editor-ui.mjs','tests/block-region.mjs']) await bytes(file);
for (const file of ['css/image-cuts.css','js/image-cuts.js','tests/image-cuts.mjs','tests/image-cuts-agents.mjs','tests/image-cuts-ui.mjs','js/image-gaps.js','tests/image-cuts-auto.mjs','tests/image-cuts-auto-ui.mjs']) await bytes(file);
for (const file of ['css/translation.css','css/translation-desk.css','js/translation-desk.js','js/translation-protection.js','js/translation-crypto.js','js/translation-recovery.js','js/translation-autosave.js','tests/translation-download.mjs','tests/translation-protection-ui.mjs','tests/translation-crypto.mjs','tests/translation-recovery.mjs','js/translation-project.js','js/translation-memory.js','tests/translation-project.mjs','tests/translation-project-ui.mjs','tests/translation-memory.mjs','css/translation-lens.css','css/translation-review.css','js/translation-lens.js','js/translation-quality.js','js/translation-review.js','tests/translation-quality.mjs','tests/translation-review.mjs','js/translation.js','js/translation-document.js','js/translation-editor.js','js/translation-region.js','tests/translation-editor.mjs','tests/translation-region.mjs','tests/translation-placement.mjs','js/translation-layout.js','js/translation-native.js','js/translation-scan.js','tests/translation-native.mjs','tests/translation-scan.mjs','tests/translation-layout.mjs','js/translation-worker.js','js/translation-ui.js','js/translation-copy.js','js/translation-pins.js','scripts/translation-pack.mjs','tests/translation-agents.mjs','tests/translation-document.mjs','tests/translation-ui.mjs']) await bytes(file);
for (const file of ['js/scan-palm.js','js/scan-palm-worker.js','tests/palm.mjs','vendor/scan/palm.js','scripts/vendor-palm.mjs','js/scan-book.js','js/scan-book-copy.js','js/scan-video-live.js','js/scan-video-engine.js','tests/scan-video-fixture.mjs','tests/scan-video.mjs','tests/video-engine.mjs']) await bytes(file);
for (const file of ['js/scan-unwarp.js','js/uvdoc-pack.js','js/scan-boundary.js','scripts/uvdoc-pack.mjs','tests/scan-unwarp.mjs','tests/scan-boundary.mjs','js/scan-image.js','js/scan-editor.js','js/scan-camera.js','js/scan-copy.js','js/scan-detector.js','css/scan.css','vendor/scan/docaligner.js','scripts/vendor-scan.mjs','tests/scan-image.mjs','tests/scan-ui.mjs','tests/scan-detector.mjs','tests/scan-agents.mjs','tests/scan-fixture.mjs']) await bytes(file);
const reports=['verification','advanced-verification','ocr-verification','offline-verification','office-verification','office-independent','advanced-engine-verification','advanced-native-verification','forms-verification','forms-independent','reverse-office-verification','reverse-office-independent','reverse-office-desktop','pdf-office-export-engine','office-export-writers-verification'];
for(const name of reports){
 const file='tests/'+name+'-report.json';
 const report=await json(file);if(report.pass!==true)throw Error('ZIP includes failed or missing verification: '+file);
}
const ocrPreview=await json('tests/ocr-text-preview-report.json');
if(ocrPreview.version!==release.version || !ocrPreview.pass ||
   !['file:', 'http:'].every(protocol => ocrPreview.cases.some(c =>
     c.protocol===protocol && c.pass && c.blankPage && c.backNavigation && c.cleared &&
     c.previewActionShowsTextInViewport && c.inPanelActionShowsTextInViewport && c.changedSettingsAndRanInViewport))) {
  throw Error('Missing OCR text preview verification for this release');
}
const resource=await json('tests/resource-progress-report.json');
if(resource.coldCache?.shellItems!==shell.size || !resource.coldCache?.usedToolOffline ||
   !resource.coldCache?.explicit || !resource.earlyLaunch?.offlineReplay ||
   ![390,1280].every(width=>resource.lazyLoading?.some(item=>item.viewport.width===width &&
     item.pass && item.cancelled && item.retry && item.switched))) {
  throw Error('Missing on-demand desktop/phone cache and recovery tests');
}
if(resource.version!==release.version || !resource.pass || !resource.coldCache?.pass ||
   !['zh-TW','en','ja'].every(locale=>resource.cases.some(c=>c.locale===locale && c.pass &&
     c.cancelledDuringRead && c.rejectedBeforeUnpack && c.startupResourceCount>0)) ||
   !resource.cases.some(c=>c.protocol==='file:' && c.offline) ||
   !resource.cases.some(c=>c.protocol==='http:' && c.switchedLanguageWhileLoading)) {
  throw Error('Missing resource-loading UI verification for this release');
}
const handwriting=await json('tests/handwriting-verification-report.json');
const packPin=(await bytes('js/handwriting-pack-info.js')).toString().match(/"sha256"\s*:\s*"([0-9a-f]{64})"/);
if(handwriting.version!==release.version || handwriting.pass!==true || !packPin || handwriting.packSHA256!==packPin[1] ||
   !['file:', 'http:'].every(protocol=>handwriting.cases.some(c=>c.protocol===protocol && c.pass &&
     (protocol!=='file:' || c.offline) && c.missingPack && c.invalidPack && c.cancelledAndRetried && c.outsideRequests.length===0 && c.pageErrors.length===0 &&
     ['synthetic','real-zh','real-en'].every(id=>c.scans.some(s=>s.scan===id && s.preview?.length && s.downloadSHA256))))) {
  throw Error('Missing handwriting pack, offline UI or searchable-text verification for this release');
}
if(release.files.some(entry=>/\.(?:onnx(?:_data)?|safetensors)$|(?:^|\/)Pdf4Agent-(?:handwriting|glm-ocr|uvdoc|translation)\.zip$/i.test(entry.path))) {
  throw Error('Optional OCR, translation and UVDoc weights must be distributed separately');
}
const glm=await json('tests/glm-ocr-report.json');
const glmPin=(await bytes('js/glm-pack-info.js')).toString().match(/"sha256"\s*:\s*"([0-9a-f]{64})"/);
if (!glm.pass || glm.version!==release.version || !glmPin || glm.packs.glm.sha256!==glmPin[1] ||
    glm.packs.handwriting.sha256!==packPin[1] ||
    !['file:','http:'].every(protocol=>glm.cases.some(c=>c.protocol===protocol && c.pass &&
      (protocol!=='file:' || c.offline) && c.guards?.pass && c.guards.sameSizeCorruptPackRejected &&
      c.guards.invalidPackWithoutAdapter && c.guards.cancelledAtPercent>0 &&
      [390,1280].every(width=>c.guards.warnings.some(item=>item.width===width)) &&
      ['handwriting','glm'].every(mode=>c.runs.filter(r=>r.mode===mode && r.pass && r.referenceCharacters>0 &&
        r.edits<r.referenceCharacters && r.totalSeconds>0 && r.preview?.trim() &&
        r.pdf?.pdfjsText && r.pdf.text && r.pdf.samePagePixels &&
        !r.outsideRequests.length && !r.pageErrors.length).length >= (protocol==='file:' ? 2 : 1))))) {
  throw Error('Missing offline GLM-OCR comparison or model integrity verification for this release');
}
const glmAgent=await json('tests/glm-api-mcp-report.json');
if (!glmAgent.pass || glmAgent.pack?.sha256!==glmPin[1] || !glmAgent.apiAndMcpExtractionMatch ||
    !glmAgent.api?.crossOrigin || glmAgent.api.externalRequests!==0 || !glmAgent.ordinaryLimitsChecked) {
  throw Error('Missing GLM-OCR browser API or local MCP verification for this pack');
}
const ablation=await json('tests/handwriting-ablation-report.json');
const ablationUI=await json('tests/handwriting-ablation-ui-report.json');
const selectedHash=hash(await bytes('js/glm-worker.js'));
const selected=Object.entries(ablation.workerSHA256).find(([key,sha])=>key.startsWith('glm:') && sha===selectedHash);
const baseline=ablation.results.find(c=>c.split==='holdout' && c.mode==='glm' && c.variant==='release' && c.scale===1.5 && c.crop==='auto');
const winner=ablation.results.find(c=>c.split==='holdout' && c.mode==='glm' && 'glm:'+c.variant===selected?.[0] && c.scale===1.5 && c.crop==='auto');
if(!baseline || !winner || baseline.characters!==winner.characters || winner.writers.length<4 ||
   winner.edits>=baseline.edits || ablation.networkRequests.length || !ablationUI.pass ||
   ablationUI.workerSHA256!==selectedHash || ablationUI.pages.length!==winner.pages ||
   ablationUI.webRequests.length || !ablationUI.pages.every(p=>p.bothReadersMatch && p.unchangedPixels && p.previewMatchesWorker)){
  throw Error('The packaged handwriting recognizer needs matching held-out accuracy and offline PDF evidence');
}
const ppStudy=await json('tests/pp-preprocessing-report.json');
const ppUI=await json('tests/handwriting-personal-regression-report.json');
const correction=await json('tests/handwriting-correction-report.json');
const ppAgent=await json('tests/handwriting-api-mcp-report.json');
if (!ppAgent.pass || !ppAgent.smartCorrectionRoundTrip || !ppAgent.apiAndMcpExtractionMatch || !ppAgent.api.crossOrigin ||
    ppAgent.api.externalRequests!==0 || ppAgent.pack.sha256!==packPin[1]) {
  throw Error('Missing browser API and MCP round-trip for the default handwriting model');
}
if (!ppStudy.pass || ppStudy.network.length || ppStudy.modelSHA256!==packPin[1] ||
    ppStudy.candidateSHA256!==hash(await bytes('js/handwriting-preprocess.js')) ||
    ppUI.modelPackSHA256!==packPin[1] ||
    !ppUI.pass || ppUI.versions.after.version!==release.version) {
  throw Error('Missing PP preprocessing or offline UI evidence for the packaged release');
}
if (!correction.pass || correction.version!==release.version || correction.modelPackSHA256!==packPin[1] ||
    correction.network.length || !correction.guards.disabledSkipsDictionary || !correction.guards.invalidDataRejected ||
    !correction.guards.cancelledAndRetried || ppUI.versions.before.version!==release.version ||
    !['individualRevert','individualReapply','revertAll','applyAll','localeRoundTrip','selectableText',
      'unchangedPixels','bothReadersMatch'].every(key=>ppUI.review?.[key]===true) || ppUI.review.mobileWidth>400) {
  throw Error('Missing offline verification of PP correction, cancellation, text review or PDF round-trip');
}
for(const version of [ppUI.versions.before,ppUI.versions.after]){
  if(!version.runtimeSHA256['js/ocr-runtime.js']) throw Error('Handwriting regression missed Model4Agent OCR');
}
for (const runtime of [correction.runtimeSHA256,ppUI.versions.before.runtimeSHA256,ppUI.versions.after.runtimeSHA256]) {
  for (const asset of ['handwriting-preprocess','handwriting-worker','handwriting-correction','handwriting-correction-data']) {
    if (!runtime['js/'+asset+'.js']) throw Error('Untested PP resource: '+asset);
  }
  for (const [name, testedDigest] of Object.entries(runtime)) {
    if (hash(await bytes(name))!==testedDigest) throw Error('PP offline test used a different asset: '+name);
  }
}
for (const split of ['dev','holdout','external']) {
  const group=correction.samples.filter(s=>s.split===split);
  const stats=correction.summary[split];
  if (!group.length || stats.rawEdits!==group.reduce((sum,s)=>sum+s.rawEdits,0) ||
      stats.variantsOnlyEdits!==group.reduce((sum,s)=>sum+s.variantsOnlyEdits,0) ||
      stats.correctedEdits!==group.reduce((sum,s)=>sum+s.correctedEdits,0) ||
      stats.characters!==group.reduce((sum,s)=>sum+Array.from(s.reference.normalize('NFC').replace(/\s/gu,'')).length,0)) {
    throw Error('Incomplete PP character error evidence for '+split);
  }
  for (const scale of [1,1.5,2,3]) for (const treatment of ['none','grid','deskew','both']) {
    const result=ppStudy.summary.find(row=>row.split===split && row.scale===scale && row.treatment===treatment);
    if (!result || !Number.isInteger(result.edits) || result.chars<=0 || !(result.seconds>0)) {
      throw Error('Incomplete PP grid removal, deskew or resolution measurements');
    }
  }
}
for (const arm of ['before','after']) {
  const runs=ppUI.runs.filter(r=>r.arm===arm);
  if (runs.length<3 || runs.some(r=>!(r.seconds>0) || r.webRequests.length || r.pageErrors.length) ||
      !ppUI.pages[arm].length || ppUI.pages[arm].some(p=>!p.unchangedPixels || !p.bothReadersMatch)) {
    throw Error('Incomplete paired timing or PDF readback for the PP handwriting model');
  }
}
const selectedPP=ppStudy.frozenSelection;
const measuredDefault=ppStudy.summary.find(row=>row.split==='holdout' &&
  row.treatment===selectedPP.treatment && row.scale===selectedPP.scale);
if (!measuredDefault || ppUI.treatment!==selectedPP.treatment ||
    ppUI.runs.some(r=>Number(r.scale)!==selectedPP.scale) ||
    ppUI.summary.before.errors!==measuredDefault.edits || ppUI.summary.before.characters!==measuredDefault.chars ||
    correction.summary.holdout.rawEdits!==measuredDefault.edits || correction.summary.holdout.characters!==measuredDefault.chars ||
    ppUI.summary.after.errors!==correction.summary.holdout.correctedEdits || ppUI.summary.after.characters!==measuredDefault.chars ||
    ppUI.summary.after.errors>=ppUI.summary.before.errors) {
  throw Error('Packaged PP default differs from the selected and measured handwriting configuration');
}
const reverseUI=await json('tests/reverse-office-verification-report.json');
const ui=await json('tests/release-ui-report.json');
if(ui.version!==release.version||!ui.pass||Object.values(ui.suites).some(s=>[...s.cases,...s.checks].some(c=>c.pass!==true)))throw Error('Failed release UI verification');
const api=await json('tests/api-verification-report.json'),catalog=await json('api/catalog.json');
const studio=await json('tests/studio-report.json');
const batch=await json('tests/workflow-report.json');
const agents=await json('tests/workflow-agents-report.json');
const fields=await json('tests/field-extraction-report.json');
const dictionary=await json('tests/personal-dictionary-report.json');
if (![studio,batch,agents,fields,dictionary].every(r=>r.pass && r.version===release.version)) {
  throw Error('Missing current workflow, extraction or personal dictionary test evidence');
}
if (!catalog.operations?.some(op=>op.id==='workflow' && op.optionsSchema.required.includes('plan')) ||
    !studio.offline || studio.protocol!=='file:' || !['chrome','msedge'].every(channel=>studio.cases.some(c=>
      c.channel===channel && c.pass && c.checks.length>=8 && !c.errors.length && !c.network.length)) ||
    !studio.cases.some(c=>c.width<=390) || batch.external.length || batch.errors.length || !batch.handwriting ||
    agents.externalRequests || !agents.handwriting || !agents.explicitDictionary || !agents.regionAfterLabelAndRename || !agents.api.crossOrigin ||
    !agents.api.cancelledThenRetried || !agents.mcp.escapedPathRejected || agents.batch.partialFailure!==1 ||
    !['json','csv','xlsx'].every(format=>agents.batch.formats.includes(format))) {
  throw Error('Incomplete offline batch execution, retry, model ZIP or agent evidence');
}
if (fields.pageErrors.length || fields.outsideRequests.length ||
    !['acroForm','literalLabel','missingLabelBlank','regionOcr','rotatedCropBox','formulaInjectionGuards',
      'mouseAndTouch','keyboard','fileRoundTrip'].every(k=>fields.checks[k]===true)) {
  throw Error('Incomplete structured extraction coverage');
}
for(const [name,sha] of Object.entries(fields.assets)) {
  if (hash(await bytes(name))!==sha) throw Error('Untested extraction asset: '+name);
}
if (dictionary.pageErrors.length || dictionary.webRequests.length || !dictionary.offline ||
    !['explicitOnly','disabledIgnored','reloadPersisted','counts','reviewUndoRedo','pdfMatchesPreview',
      'deleted','clearAll','confirmBeforeReplace','invalidImportRejected','portableRoundTrip','memoryFallback']
      .every(k=>dictionary[k]===true)) {
  throw Error('Personal rules need explicit consent, storage fallback, review, removal and PDF verification');
}
for(const file of ['WORKFLOWS.md','FIELD-EXTRACTION.md','api/examples/workflow.json','tests/fixtures/workflow.pdf']) await bytes(file);
const tested = release.files.map(e=>e.path).filter(f=>f==='index.html'||/^(?:portable|js|css|vendor|fonts|lib|knowledge)\//.test(f)).sort();
const testedHash = createHash('sha256');
for (const f of tested) testedHash.update(f).update(Buffer.from([0])).update(await bytes(f));
const runtimeHash=testedHash.digest('hex');
for (const reportFile of ['tests/file-ui-report.json','tests/file-edge-ui-report.json','tests/file-mobile-ui-report.json','tests/file-mobile-edge-ui-report.json']) {
  const direct=await json(reportFile);
  const phone=reportFile.includes('-mobile-');
  if (direct.browser?.channel!==(reportFile.includes('-edge-')?'msedge':'chrome') || direct.device?.mobile!==phone)
    throw Error('Wrong device or browser report: '+reportFile);
  if (phone && (!direct.device.hasTouch || direct.device.width!==390 || direct.device.height!==844 ||
      direct.cases.some(c=>!(c.taps>=4)) || !direct.checks.some(c=>c.id==='phone-touch-layout-and-merge' &&
        c.pass && ['uploadPanel','previewPanel','workOptions','resultPanel'].every(id=>c.sections?.includes(id)))))
    throw Error('Incomplete phone touch coverage: '+reportFile);
  if (!direct.pass || direct.version!==release.version || direct.entryProtocol!=='file:' || !direct.networkOffline ||
      direct.cases.length!==catalog.tools.length || catalog.tools.some(t=>!direct.cases.some(c=>c.tool===t.id && c.pass && c.outputs?.length)) ||
      direct.networkRequests.length || direct.pageErrors.length) throw Error('Incomplete offline file UI verification: '+reportFile);
  for (const tool of direct.cases) for(const phase of ['input','result']){
    const stage=tool.bricks?.[phase];
    if(!(stage?.controls>0 && stage.instances>0 && stage.types?.FileInput>0 && stage.types?.BasicButton>0))
      throw Error('Missing live Bricks4Agent component checks: '+tool.tool+' '+phase);
  }
  for(const device of (phone?['phone']:['phone','desktop']))for(const panel of ['privacy','workflow','extraction','dictionary','translation']){
    if(!direct.checks.some(c=>c.id===device+'-'+panel+'-bricks' && c.pass && c.bricks?.types.NativeDialog>0))
      throw Error('Missing dialog audit: '+device+' '+panel);
  }
  if(!direct.checks.some(c=>c.id==='attachment-download-only'&&c.pass))throw Error('Missing attachment isolation test.');
  if(!direct.checks.some(c=>c.id===(phone?'phone':'desktop')+'-dark-html'&&c.pass&&c.outputs?.length))throw Error('Missing dark theme HTML conversion test.');
  if(!direct.checks.some(c=>c.id==='unmounted-control-rejected'&&c.pass))throw Error('Missing counterfeit control test.');
  if (tested.length!==direct.testedAssets.count || runtimeHash!==direct.testedAssets.sha256) throw Error('ZIP portable assets differ from those tested: '+reportFile);
}
await bytes('start.cmd');
// A classic script is also a container for third-party bytes. Verify its
// payloads against the separately inventoried originals, not just its outer hash.
const embedded = new Set();
let classicWorker = false;
for (const entry of release.files.filter(e=>e.path.startsWith('portable/') && e.path!=='portable/app.js')) {
  const source=(await bytes(entry.path)).toString();
  const registration=source.match(/^Pdf4AgentAssets\.register\(([^\n]+)\);$/m);
  if (!registration) throw Error('Invalid portable asset group: '+entry.path);
  const [group, assets]=JSON.parse('['+registration[1]+']');
  if (entry.path!=='portable/'+group+'.js') throw Error('Incorrect portable group: '+entry.path);
  for (const [name, encoded] of Object.entries(assets)) {
    const data=Buffer.from(encoded,'base64');
    if (embedded.has(name)) throw Error('Duplicate portable asset: '+name);
    embedded.add(name);
    if (name==='portable/pdf.worker.classic.js') {
      const worker=data.toString();
      classicWorker=worker.includes('Mozilla') && worker.includes('Pdf4Agent modification:');
    } else if (excludedOfficeRuntime(name) || !data.equals(await bytes(name))) {
      throw Error('Portable copy differs from audited source: '+name);
    }
  }
}
if (!classicWorker) throw Error('Missing classic PDF.js worker attribution or modification notice');
if(!api.pass||new Set(api.tools.map(t=>t.id)).size!==catalog.tools.length||catalog.tools.some(t=>!api.tools.some(r=>r.id===t.id&&r.pass)))throw Error('Static API output coverage differs from the catalog');
const crossOrigin=await json('tests/api-cross-origin-report.json');
if(!crossOrigin.pass || !crossOrigin.checks.length || crossOrigin.checks.some(c=>c.pass!==true))throw Error('Failed cross-origin API integration report');
const mcp=await json('tests/mcp-verification-report.json');
if(!mcp.passed||mcp.failed!==0||mcp.cases.some(c=>c.status!=='PASS'))throw Error('Failed MCP integration report');
for(const file of ['LICENSE','AGENTS.md','api/README.md','mcp/README.md','mcp/server.mjs','api/client.js','api/catalog.json','licenses/PUBLICATION-AUDIT.md'])await bytes(file);
const desktop=await json('tests/reverse-office-desktop-report.json');
for(const format of ['docx','xlsx','pptx']){
 const checked=reverseUI.cases.find(item=>item.format===format&&item.scenario==='all');
 const opened=desktop.cases.find(item=>item.format===format);
 if(!checked?.pass||!opened?.pass||checked.details.sha256!==opened.inputSha256)throw Error('Desktop test does not match the browser download: '+format);
}
for(const name of Object.keys(archive.files))if(/(^|\/)(node_modules|\.git|obsolete-android)(\/|$)/.test(name)||excludedOfficeRuntime(name))throw Error('Unexpected development/private content in ZIP: '+name);
for(const file of ['index.html','sw.js','README.md','VALIDATION.md','CAPABILITIES.md','THIRD_PARTY_NOTICES.md','b4a.lock.json'])await bytes(file);
console.log('PASS ZIP round-trip: '+release.files.length+' release files, '+componentFiles+' Bricks4Agent files, '+legalFileCount+' legal files, '+offline.files.length+' offline resources, '+api.tools.length+' API outputs and '+mcp.passed+' MCP checks.');
