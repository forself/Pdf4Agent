import './app-copy.js';
import {initDesk,toolGraphics,visibleTools,refreshDesk} from './desk.js';
import {initWorkroom} from './workroom.js';
import { initPrivacy } from './privacy-ui.js';
import { initKnowledge } from './knowledge-bridge.js';
import './advanced-copy.js';
import './office-copy.js';
import './office-export-copy.js';
import './offline.js';
import {createMeter} from './progress-meter.js';
import { localizedError } from './app-copy.js';
import { t, initializeUI, translateDOM, destroyWithin, featureCard, notify, setDisabled,
  renderToolOptions, readToolOptions, validateToolOptions, setFormDisabled, setControlValue,
  mountComponent, mountLanguageSelector, setButtonLabel, componentRoots, getComponentDiagnostics, getLanguage, mountProgress, setProgress } from './bricks-ui.js';
import { toolDefinitions, actionSymbols } from './tool-config.js';
import { defaultOcrScales } from './advanced-config.js';
import { openPersonalDictionary, showLesson } from './personal-dictionary.js';
import { readPersonalState } from './personal-state.js';
import { hasModule } from './tier.js';

import * as ui from './bricks-ui.js';
import * as personal from './personal-dictionary.js';
import * as tier from './tier.js';
import {createLoader} from './engine-loader.js';
import {copy as studioLabel} from './studio-copy.js';
import {button} from './studio-button.js';

const sensitive = globalThis.Pdf4AgentPrivacy?.sensitive === true;
initializeUI();
window.pdfToolboxComponentRoots=componentRoots;
const $ = id => document.getElementById(id);
mountProgress($('progressArea'));
const w = (key, params) => t(key.includes('.')?key:'work.' + key, params);
const loadResources=createLoader({'bricks-ui':ui,'personal-dictionary':personal,tier});
function prepare(id,onProgress,signal) {
  const tool=toolDefinitions.find(item=>item.id===id) || (['translate','pipeline','zip'].includes(id)?{id,engine:id}:null);
  if(!tool) throw new Error('Unknown tool');
  return loadResources(tool,onProgress,signal);
}
window.pdfToolboxPrepare=async id=>{await prepare(id);};
let sequence=0,hideTimer,opening;
function cancelOpening() {
  opening?.abort();opening=null;
  sequence++;
  clearTimeout(hideTimer);
  $('toolLoading').hidden=true;
  $('homeView').removeAttribute('aria-busy');
}
async function activate(id,run) {
  cancelOpening();
  opening=new AbortController();
  const token=sequence, panel=$('toolLoading');
  $('homeView').setAttribute('aria-busy','true');
  panel.dataset.state='loading';
  hideTimer=setTimeout(()=>{panel.hidden=false;},140);
  let modules;
  try {
    modules=await prepare(id,(loaded,total)=>{
      if(token===sequence) panel.textContent=w('toolLoading',{loaded,total});
    },opening.signal);
  } catch(error) {
    if(token!==sequence)return false;
    cancelOpening();
    panel.dataset.state='failed';
    panel.textContent=w('toolFailed');
    panel.hidden=false;
    hideTimer=setTimeout(cancelOpening,6500);
    console.warn('Tool resources unavailable',id,error.message);
    return false;
  }
  if(token!==sequence)return false;
  cancelOpening();
  run(modules);
  return true;
}

const resourceMeter = createMeter($('resourceProgressTrack'), 'resourceProgressLabel', 'resourceProgressBar');
let runningResource;
function showResource(item) {
  const panel = $('resourceProgress');
  if (!item?.resource) {
    if (!runningResource) return;
    runningResource = null;
    panel.classList.add('hidden'); delete panel.dataset.phase; delete panel.dataset.unit;
    resourceMeter.clear();
    $('resourceProgressValue').textContent = $('resourceProgressLabel').textContent = '';
    return;
  }
  runningResource = item;
  const {resource} = item, {phase, loaded, total, unit} = resource;
  const locale = getLanguage();
  const message = item.formatMessage?.(locale) || globalThis.PDFOCR?.resourceMessage?.(locale,resource) || item.message;
  const labelNode = $('resourceProgressLabel');
  if (labelNode.textContent !== message) labelNode.textContent = message;
  const hasCount = Number.isFinite(loaded) && loaded >= 0;
  const measured = hasCount && Number.isFinite(total) && total > 0;
  const percent = measured ? Math.min(100, Math.floor(100 * loaded / total)) : undefined;
  let detail = '';
  if (unit === 'bytes' && hasCount) {
    const size = measured ? total : loaded;
    const bytesPerUnit = size >= 1048576 ? 1048576 : size >= 1024 ? 1024 : 1;
    const format = value => (value / bytesPerUnit).toLocaleString(locale, {maximumFractionDigits:1});
    detail = (measured ? format(loaded) + ' / ' + format(total) : format(loaded)) + (bytesPerUnit === 1048576 ? ' MiB' : bytesPerUnit === 1024 ? ' KiB' : ' B');
  } else if (unit === 'items' && measured) detail = w('resourceCount', {loaded,total});
  if (measured) detail += (detail ? ' · ' : '') + percent + '%';
  if ($('resourceProgressValue').textContent !== detail) $('resourceProgressValue').textContent = detail;
  panel.dataset.phase = phase;
  if (unit) panel.dataset.unit = unit; else delete panel.dataset.unit;
  panel.classList.remove('hidden');
  resourceMeter.show(percent, detail);
}
let packaging = false;
let packageMessage;
function packageStatus(key, params) {
  packageMessage = [key, params];
  $('packageStatus').textContent = w(key, params);
}
window.addEventListener('app-language-changed', () => {
  if (packageMessage) packageStatus(...packageMessage);
  setDisabled($('packageBtn'), packaging);
});
$('packageBtn').onclick = async () => {
  if (packaging) return;
  packaging = true;
  setDisabled($('packageBtn'), true);
  packageStatus(location.protocol === 'file:' ? 'packageFolder' : 'packageStart');
  try {
    await prepare('zip');
    const { downloadOfflineBundle } = await import('./self-package.js');
    await downloadOfflineBundle(percent => packageStatus('packageProgress', {percent}));
    packageStatus('packageDone');
  } catch (error) {
    if (error.name === 'AbortError') packageStatus('packageCancelled');
    else {
      console.error('Unable to build the offline ZIP', error);
      packageStatus(location.protocol === 'file:' ? 'packageFolderError' : 'packageError');
    }
  } finally {
    packaging = false;
    setDisabled($('packageBtn'), false);
  }
};
const securityTools = new Set(['encrypt', 'decrypt']);
const state = {
  tool: null, category: 'all', query: '', files: [], order: [], selection: null,
  results: [], candidate: [], options: {}, busy: false, loading: false, preparing: false,
  revision: 0, previewRevision: -1, previewToken: 0, sourceToken: 0, previewLimit: 24,
  outputIndex: 0, pageIndex: 0, rendered: null, candidateController: null, operationController: null,
  formFields: [], status: { key: 'startHint', params: {}, error: false }, previewStatus: { key: 'previewEmpty', params: {} }
};
const refreshKnowledge = initKnowledge(() => state.tool === 'ocr' && !state.busy && !state.loading &&
  state.previewRevision === state.revision && state.candidate[0]?.ocrTextPages?.length ? state.candidate[0] : null);
let blocks,scanner,imageCuts,writer;
function initEditors({blockEditor,scanEditor,imagesEditor,officeExport}){
  if(officeExport) writer=officeExport;
  if(blockEditor) blocks??=blockEditor.initBlockEditor({state,changed:scheduleCandidate,clearResults,refresh});
  if(scanEditor) scanner??=scanEditor.initScanner({state,add:addFiles,move:moveFile,remove:removeFile,changed:scheduleCandidate,invalidate:invalidatePreview,refresh,
    showPage:index=>{ if(state.previewRevision===state.revision && state.candidate.length){ state.pageIndex=index; renderCandidatePage(); } }
  });
  if(imagesEditor) imageCuts??=imagesEditor.initImageCuts({state,changed:scheduleCandidate,showPage:(index,jump)=>{
    if(state.previewRevision===state.revision&&state.candidate.length){state.pageIndex=index;renderCandidatePage();}
    if(jump){
      $('previewPanel').scrollIntoView({block:'start',behavior:'instant'});
      $('previewTitle').focus({preventScroll:true});
    }
  }});
}
let candidateTimer, draggedId, searchControl;
const bytesLabel = n => n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
const isSecurity = () => securityTools.has(state.tool);
const currentTool = () => toolDefinitions.find(tool => tool.id === state.tool);
const ocrModeFor = ({ocrMode,handwritingModel}) => ocrMode === 'handwriting' && handwritingModel === 'glm' ? 'glm' : ocrMode;
let explicitOcrScale = false;
const isExplicit=()=>Boolean(currentTool()?.explicit);
const explicitHint=()=>state.tool==='ocr'?'ocrStartHint':'advanced.explicitHint';
const isImages=()=>currentTool()?.input==='images';
const officeFormat=()=>['docx','xlsx','pptx'].includes(currentTool()?.input)?currentTool().input:null;
const editableFields=()=>state.formFields.filter(field=>!field.readOnly&&['text','checkbox','dropdown','option-list','radio'].includes(field.type)&&(!Array.isArray(field.value)||field.value.length<=1));
function sameOptions(left,right){const keys=Object.keys(left);return keys.length===Object.keys(right).length&&keys.every(key=>left[key]===right[key]);}
function label(el, key, params) {
  const values=params?.messageKey ? {...params, message:t(params.messageKey,params.messageParams)} : params;
  el.textContent = w(key, values);
}
function status(key, params = {}, error = false) { state.status = { key, params, error }; label($('status'), key, params); $('status').classList.toggle('error', error); }
function previewStatus(key, params = {}) { state.previewStatus = { key, params }; label($('previewStatus'), key, params); }
function action(host, key, onClick, options = {}) {
  const control = mountComponent('BasicButton', host, { type: 'custom', variant: 'plain', showIcon: false,
    customLabel: options.symbol || actionSymbols[key] || w(key, options.params), disabled: Boolean(options.disabled), onClick });
  control.element.classList.add(...(options.className || 'secondary').split(/\s+/).filter(Boolean));
  if(options.symbol || actionSymbols[key])control.element.setAttribute('aria-label',w(key,options.params));
  for (const [name, value] of Object.entries(options.attributes || {})) control.element.setAttribute(name, value);
  return control;
}
function refresh() {
  scanner?.sync();imageCuts?.refresh();refreshKnowledge();
  setDisabled($('runBtn'), state.busy || state.loading || !state.files.length || (!isExplicit() && state.previewRevision !== state.revision));
  setDisabled($('clearBtn'), state.busy || state.loading || !state.files.length);
  $('cancelBtn').classList.toggle('hidden', !state.busy && !state.preparing);
  $('progressArea').classList.toggle('hidden', !!runningResource || (!state.busy && !state.preparing));
  $('fileInput').disabled = state.busy || state.loading;
  setFormDisabled($('toolOptions'), state.busy);
  setDisabled($('reverseBtn'), state.busy || state.loading);
  const ocr = state.tool === 'ocr';
  setDisabled($('showPreviewBtn'), !state.files.length || (ocr && (state.busy || state.loading)));
  $('translateOcr').classList.toggle('hidden', !hasModule('packs') || !ocr || state.busy || state.loading || state.previewRevision !== state.revision || !state.candidate[0]?.ocrTextPages?.length);
  $('ocrStartBtn').classList.toggle('hidden', !ocr || !state.files.length || state.busy || state.previewRevision === state.revision);
  $('resultPreview').classList.toggle('hidden', ocr && state.busy && state.previewRevision !== state.revision);
  $('ocrReview').setAttribute('aria-busy', String(ocr && !!state.operationController));
  if (ocr && $('personalOpen')) {
    setDisabled($('personalOpen'),state.busy || state.loading);
    $('personalRerun').classList.toggle('hidden',state.busy || state.loading ||
      !state.options.smartCorrection || state.previewRevision !== state.revision);
  }
  blocks?.refresh();
  for (const button of document.querySelectorAll('#ocrReview button, [data-save]')) {
    setDisabled(button, state.busy || state.loading || button.hasAttribute('data-no-change'));
  }
}
function clearResults() { state.results = []; destroyWithin($('resultList')); $('resultList').replaceChildren(); $('resultPanel').classList.add('hidden'); }
function invalidatePreview() {
  blocks?.invalidate();
  showResource(null); setProgress(0);
  clearTimeout(candidateTimer); state.candidateController?.abort(); state.candidateController = null;
  state.revision++; state.previewRevision = -1; state.candidate = []; state.rendered = null; state.previewToken++;
  state.preparing = false; state.outputIndex = 0; state.pageIndex = 0;
  $('resultPreviewImg').removeAttribute('src'); $('resultPreviewImg').classList.add('hidden');
  $('resultPreviewText').textContent='';$('resultPreviewText').classList.add('hidden');
  clearOcrReview();
  $('resultPreviewOffice').replaceChildren(); $('resultPreviewOffice').classList.add('hidden'); $('resultPreviewOffice').removeAttribute('tabindex');
  $('resultWarnings').textContent='';
  const emptyKey = state.tool === 'ocr' ? 'ocrStartHint' : isSecurity() ? 'securityPreview' : 'previewEmpty';
  $('previewEmpty').classList.remove('hidden'); $('previewEmpty').dataset.i18n = 'work.' + emptyKey; label($('previewEmpty'), emptyKey);
  $('previewPageLabel').textContent = ''; destroyWithin($('previewOutputControl')); $('previewOutputControl').replaceChildren();
  setDisabled($('previewPrevBtn'), true); setDisabled($('previewNextBtn'), true); clearResults(); refresh();
}
function resetFiles() {
  blocks?.reset();imageCuts?.reset();invalidatePreview(); state.sourceToken++; state.files.forEach(file => file.url && URL.revokeObjectURL(file.url));
  state.files = []; state.order = []; state.selection = null;
  if (state.tool==='scan') scanner?.reset(); state.previewLimit = 24; state.formFields=[];
  $('fileInput').value = ''; destroyWithin($('fileList')); $('fileList').replaceChildren();
  destroyWithin($('pageGrid')); $('pageGrid').replaceChildren();
  $('sourcePanel').classList.add('hidden'); $('previewPanel').classList.add('hidden');
  label($('fileSummary'), 'noFiles'); refresh();
}
function renderTools() {
  destroyWithin($('toolGrid')); $('toolGrid').replaceChildren();
  const query = state.query.trim().toLocaleLowerCase();
  const filtered = visibleTools.filter(tool => (state.category === 'all' || tool.category === state.category) &&
    [t(tool.titleKey), t(tool.descriptionKey), tool.id, tool.id === 'images' ? 'PNG JPG JPEG' : ''].join(' ').toLocaleLowerCase().includes(query));
  filtered.forEach(tool => featureCard($('toolGrid'), tool, openTool, toolGraphics(tool)));
  const translationHit = hasModule('packs') && !!query && !filtered.length && ['翻譯','翻訳','translate','translation',w('translateOpen').toLowerCase()].some(k=>k.includes(query));
  $('translateOpen').classList.toggle('search-match', translationHit);
  const knowledgeHit = !sensitive && !!query && !filtered.length && !translationHit &&
    [w('knowledge.open').toLowerCase(),'knowledge4agent','文件知識庫','全文檢索','全文搜尋','混合搜尋','向量搜尋',
      '文書ライブラリ','文書検索','ナレッジ','library','full text','vector search','hybrid search'].some(k=>k.includes(query));
  $('knowledgeOpen').classList.toggle('search-match', knowledgeHit);
  refreshDesk(state.category,query,filtered.length + Number(translationHit || knowledgeHit));
  $('emptySearch').classList.toggle('hidden', filtered.length > 0 || translationHit || knowledgeHit);
}
function updateHeadings() {
  if (state.tool) {
    const tool = currentTool(); $('workTitle').textContent = t(tool.titleKey); $('workDescription').textContent = t(tool.descriptionKey);
    $('breadcrumb').textContent = w('desk') + ' / ' + t(tool.titleKey);
  } else {
    label($('toolsTitle'), state.category);
    $('breadcrumb').textContent = w('desk') + ' / ' + w(state.category);
  }
  setButtonLabel($('uploadTitle'),officeFormat()?'office.selectOffice':currentTool()?.input==='html'?'advanced.selectHtml':isImages()?'work.selectImages':'work.selectPdf',{format:officeFormat()?.toUpperCase()});
  label($('fileHint'),officeFormat()?'office.officeHint':currentTool()?.input==='html'?'advanced.htmlHint':isImages()?'imageHint':'pdfHint',{format:officeFormat()?.toUpperCase()});
  label($('previewHelp'), state.tool === 'reorder' ? 'reorderHelp' : ['extract', 'delete'].includes(state.tool) ? 'selectHelp' : 'sourceHelp');
  const previewHeading = state.tool === 'ocr' ? 'ocrPreviewTitle' : currentTool()?.engine === 'officeExport' ? 'reverse.previewTitle' : 'previewTitle';
  label($('previewTitle'), previewHeading);
}
let catalogueScroll=0;
function showHome(category = 'all', restore = false) {
  if (state.busy || state.loading) { notify(w('busy')); return; }
  cancelOpening();
  const previous=state.tool;
  resetFiles(); state.tool = null; state.category = category;
  $('homeView').classList.remove('hidden'); $('workspace').classList.add('hidden');
  if(category==='all' && !state.query) $('deskNav').scrollLeft=0;
  updateHeadings(); renderTools();
  if (restore && previous) {
    const target=Array.from($('toolGrid').children).find(node=>node.dataset.tool===previous);
    window.scrollTo(0,catalogueScroll);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest'});
  } else if(previous || category==='all') window.scrollTo(0,0);
}
function renderSettings(values = {}) {
  const extraFields=state.tool==='forms'?editableFields().map((field,index)=>({
    name:'form-'+index,component:field.type==='text'?'TextInput':'Dropdown',label:field.name,value:field.type==='checkbox'?String(field.value):field.value||'',
    ...(field.type==='text'?{maxLength:10000}:{items:field.type==='checkbox'?[{value:'true',labelKey:'advanced.formTrue'},{value:'false',labelKey:'advanced.formFalse'}]:(field.options||[]).map(value=>({value,label:value}))})
  })):[];
  if(state.tool==='forms'&&state.formFields.length>editableFields().length)extraFields.push({component:'Text',text:t('advanced.formUnsupported',{names:state.formFields.filter(field=>!editableFields().includes(field)).map(field=>field.name).join(', ')})});
  renderToolOptions($('toolOptions'), state.tool, { values,extraFields, onChange: (_values,event) => {
    const next=readToolOptions($('toolOptions'));
    if (state.tool === 'ocr') {
      if (event?.target?.name === 'scale') explicitOcrScale = true;
      if (!explicitOcrScale && ocrModeFor(next) !== ocrModeFor(state.options)) {
        next.scale = String(defaultOcrScales[ocrModeFor(next)]);
        setControlValue('scale', next.scale, $('toolOptions'));
      }
    }
    if(sameOptions(next,state.options))return;
    state.options = next;
    if(event?.target?.name==='range'){state.selection=null;renderSourcePages();} scheduleCandidate();
  } });
  state.options = readToolOptions($('toolOptions'));
  if (state.tool === 'ocr') {
    const host = $('toolOptions').querySelector('[data-field="smartCorrection"]');
    if (sensitive) {
      host.append(node('p','help',t('personal.sensitive')));
      return;
    }
    action(host,'personal.title',openPersonalDictionary,{attributes:{id:'personalOpen',type:'button'}});
    action(host,'personal.rerun',()=>{
      if (state.busy || state.loading) return;
      invalidatePreview(); run();
    },{attributes:{id:'personalRerun',type:'button'},className:'secondary hidden'});
  }
}
function openTool(id) {
  if (state.busy || state.loading) { notify(w('busy')); return; }
  return activate(id,modules=>{
    initEditors(modules);
    catalogueScroll=window.scrollY;
    resetFiles(); state.tool = id; state.options = {};
    explicitOcrScale = false;
    $('homeView').classList.add('hidden'); $('workspace').classList.remove('hidden');
    renderSettings(); updateHeadings();blocks?.open();
    $('fileInput').accept = officeFormat()?'.'+officeFormat():currentTool().input==='html'?'.html,.htm,text/html':isImages()?'.png,.jpg,.jpeg,image/png,image/jpeg':'.pdf,application/pdf';
    if (id==='scan') $('fileInput').accept+=',video/*,.mp4,.webm,.mov';
    $('fileInput').multiple = Boolean(currentTool().multiple);
    scanner?.open(id==='scan');imageCuts?.render();
    setButtonLabel($('runBtn'),id==='scan'?'scan.output':'work.generate');
    $('reverseBtn').classList.toggle('hidden', id !== 'reorder');
    status(isExplicit() ? explicitHint() : 'startHint'); window.scrollTo(0, 0);
    $('workTitle').tabIndex=-1; $('workTitle').focus({preventScroll:true});
  });
}
async function addFiles(incoming,replaceId=null) {
  if (state.busy || state.loading || !state.tool) return;
  if (state.tool==='scan' && Array.from(incoming).some(f=>/^video\//i.test(f.type) || /\.(mp4|m4v|mov|webm|ogv)$/i.test(f.name))) {
    if (incoming.length!==1) { notify(t('book.only')); return; }
    return scanner?.importVideo(incoming[0]);
  }
  const images = isImages(), html=currentTool().input==='html', format=officeFormat(), multiple = currentTool().multiple;
  const valid = Array.from(incoming).filter(file => format?file.name.toLowerCase().endsWith('.'+format):html?/\.html?$/i.test(file.name)||file.type==='text/html':images ? /\.(png|jpe?g)$/i.test(file.name) || /^image\/(png|jpeg)$/.test(file.type) : /\.pdf$/i.test(file.name) || file.type === 'application/pdf');
  if (!valid.length) { notify(w(format?'office.selectOffice':images?'selectImages':'selectPdf',{format:format?.toUpperCase()})); return; }
  if (!multiple && valid.length > 1) { notify(w('onePdf')); return; }
  state.loading = true; refresh(); let changed = false;
  try {
    const staged = [];
    for (const file of valid) {
      const existing = (multiple ? state.files : []).concat(staged);
      if (state.tool!=='compare'&&state.tool!=='scan'&&existing.some(item => item.name === file.name && item.bytes.length === file.size && item.modified === file.lastModified)) continue;
      if (!file.size) throw new Error(w('emptyFile', { name: file.name }));
      if (file.size > 100 * 1048576 || existing.reduce((sum, item) => sum + (item.id===replaceId?0:item.bytes.length), 0) + file.size > 200 * 1048576) throw new Error(w('sizeLimit'));
      status('reading', { name: file.name });
      const bytes = new Uint8Array(await file.arrayBuffer()); let info;
      if (['decrypt','repair'].includes(state.tool)) { if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error(w('invalidPdf')); }
      else if (!images&&!html&&!format) info = await PDFTools.inspectPDF(bytes);
      const type = format?'application/vnd.openxmlformats-officedocument.'+({docx:'wordprocessingml.document',xlsx:'spreadsheetml.sheet',pptx:'presentationml.presentation'})[format]:html?'text/html':images ? (/\.png$/i.test(file.name) || file.type === 'image/png' ? 'image/png' : 'image/jpeg') : 'application/pdf';
      staged.push({ id: crypto.randomUUID(), name: file.name, bytes, type, modified: file.lastModified, pageCount: info?.pageCount, range: '', url: null });
    }
    if (!staged.length) return;
    if (!multiple) resetFiles();
    if (images) for (const f of staged) f.url = URL.createObjectURL(new Blob([f.bytes], {type:f.type}));
    if (state.tool==='scan') {
      invalidatePreview();
      await scanner?.prepare(staged,replaceId);
    }
    const index=state.files.findIndex(file=>file.id===replaceId);
    if (index<0) state.files.push(...staged);
    else {
      URL.revokeObjectURL(state.files[index].url);
      state.files.splice(index,1,...staged);
    }
    if(state.tool==='forms'){
      state.formFields=await PDFAdvanced.inspectForms(state.files[0].bytes);renderSettings();
      if(!editableFields().length)notify(t('advanced.noForms'));
    }
    state.selection = null; state.order = state.files[0]?.pageCount ? Array.from({ length: state.files[0].pageCount }, (_, index) => index) : [];
    changed = true; renderFiles(); renderSourcePages(); status(isExplicit()?explicitHint():'ready');
  } catch (error) { changed=false; status('previewError', { message: localizedError(error) }, true); }
  finally { state.loading = false; $('fileInput').value = ''; refresh(); if (changed) scheduleCandidate(); }
}
function removeFile(index) {
  if (state.busy || state.loading) return;
  if(blocks?.active()||state.tool==='edit')blocks?.reset();
  const removed = state.files.splice(index, 1)[0];
  if (removed.url) URL.revokeObjectURL(removed.url);
  state.selection = null;
  state.order = state.files[0]?.pageCount ? Array.from({ length: state.files[0].pageCount }, (_, i) => i) : [];
  renderFiles(); renderSourcePages(); scheduleCandidate();
}
function renderFiles() {
  if(state.tool==='scan') scanner?.rebuild();
  imageCuts?.render();
  const root = $('fileList'); destroyWithin(root); root.replaceChildren();
  state.files.forEach((file, index) => {
    const row = node('div', 'file-row'); row.dataset.id = file.id; row.draggable = state.files.length > 1;
    row.append(node('span', 'file-symbol',officeFormat()?.toUpperCase()|| (isImages()?'IMG':currentTool().input==='html'?'HTML':'PDF')));
    const meta = node('div', 'file-meta'), name = node('div', 'file-name', file.name); name.dataset.userContent = ''; meta.append(name);
    meta.append(node('div', 'file-detail', bytesLabel(file.bytes.length) + (file.pageCount ? ' · ' + w('pagesCount', { count: file.pageCount }) : '')));
    if (state.tool === 'merge') {
      const holder = node('div', 'file-range-control');
      const control = mountComponent('TextInput', holder, { value: file.range, placeholder: w('rangePlaceholder'), enableSecurity: false,
        onChange: value => { if(file.range===value)return; file.range = value; scheduleCandidate(); } });
      control.input.setAttribute('aria-label', w('mergeRange', { name: file.name })); control.input.dataset.range = file.id; meta.append(holder);
    }
    row.append(meta); const buttons = node('div', 'row-buttons');
    if (state.files.length > 1) {
      action(buttons, 'up', () => moveFile(index, -1), { disabled: index === 0 || state.busy, className: 'icon-button', params: { name: file.name }, attributes: { 'data-move': '-1', 'data-index': index, 'aria-label': w('up', { name: file.name }) } });
      action(buttons, 'down', () => moveFile(index, 1), { disabled: index === state.files.length - 1 || state.busy, className: 'icon-button', params: { name: file.name }, attributes: { 'data-move': '1', 'data-index': index, 'aria-label': w('down', { name: file.name }) } });
    }
    action(buttons, 'remove', () => removeFile(index),
      { disabled: state.busy, className: 'icon-button remove', params: { name: file.name }, attributes: { 'data-remove': index, 'aria-label': w('remove', { name: file.name }) } });
    row.append(buttons); root.append(row);
  });
  label($('fileSummary'), state.files.length===1?'singleFile':state.files.length ? 'fileSummary' : 'noFiles', { count: state.files.length, size: bytesLabel(state.files.reduce((sum, file) => sum + file.bytes.length, 0)) }); refresh();
}
function moveFile(from, offset) {
  if (state.busy || state.loading) return; const to = from + offset; if (to < 0 || to >= state.files.length) return;
  const [file] = state.files.splice(from, 1); state.files.splice(to, 0, file); renderFiles(); renderSourcePages(); scheduleCandidate();
}
function selectedSourcePages() {
  if (state.selection !== null) return state.selection.slice();
  const value = String(state.options.range || '');
  if (!value.trim() && state.tool === 'delete') return [];
  return PDFTools.parseRange(value, state.files[0].pageCount);
}
async function renderSourcePages() {
  const token = ++state.sourceToken, root = $('pageGrid'); destroyWithin(root); root.replaceChildren();
  const file = state.files[0], visible = Boolean(file) && !blocks?.active() && !officeFormat()&&!['merge', 'encrypt', 'decrypt','repair','html','compare','scan'].includes(state.tool);
  $('sourcePanel').classList.toggle('hidden', !visible); if (!visible) return;
  const images = isImages(); let selected = [];
  try { if (!images) selected = selectedSourcePages(); } catch { /* invalid input remains visible in preview */ }
  const list = images ? state.files.map((_, i) => i) : state.tool === 'reorder' ? state.order : Array.from({ length: file.pageCount }, (_, i) => i);
  $('morePagesBtn').classList.toggle('hidden', list.length <= state.previewLimit);
  for (const [position, page] of list.slice(0, state.previewLimit).entries()) {
    const card = node('div', 'page-card'); card.dataset.page = page;
    const image = new Image(); image.alt = w('sourcePage', { page: page + 1 }); image.loading = 'lazy'; card.append(image);
    if (images) image.src = state.files[page].url;
    const pageLabel = node('div', 'page-label'); pageLabel.append(node('span', '', w('sourcePage', { page: page + 1 })));
    if (['extract', 'delete'].includes(state.tool)) {
      const host = node('span', 'page-select');
      const checkbox = mountComponent('Checkbox', host, { checked: selected.includes(page), onChange: checked => {
        const set = new Set(selectedSourcePages()); if (checked) set.add(page); else set.delete(page);
        state.selection = Array.from(set).sort((a, b) => a - b);
        setControlValue('range', state.selection.map(i => i + 1).join(','), $('toolOptions'));
        state.options = readToolOptions($('toolOptions')); scheduleCandidate();
      } });
      const input = checkbox.element.querySelector('input'); input.dataset.page = page; input.setAttribute('aria-label', w('selectPage', { page: page + 1 }));
      pageLabel.append(host);
    }
    card.append(pageLabel);
    if (state.tool === 'reorder') {
      const actions = node('div', 'page-actions');
      for (const direction of [-1, 1]) action(actions, direction < 0 ? 'moveEarlier' : 'moveLater', () => {
        if (state.busy) return; const target = position + direction;
        [state.order[position], state.order[target]] = [state.order[target], state.order[position]]; renderSourcePages(); scheduleCandidate();
      }, { disabled: state.busy || position + direction < 0 || position + direction >= list.length, className: 'icon-button', params: { page: page + 1 }, attributes: { 'data-page-move': direction, 'data-position': position } });
      card.append(actions);
    }
    root.append(card);
  }
  if (images) return;
  for (const card of root.children) {
    if (token !== state.sourceToken) return;
    try { const result = await PDFTools.thumbnail(file.bytes, Number(card.dataset.page), .24); if (token !== state.sourceToken) return; card.querySelector('img').src = result.url; }
    catch { if (token === state.sourceToken) card.querySelector('img').alt = w('previewUnsupported'); }
  }
}
async function collectOptions() {
  const values = readToolOptions($('toolOptions')); state.options = values;
  if(blocks?.active())return {outputName:values.outputName};
  if (!validateToolOptions($('toolOptions'))) throw new Error(w('genericError'));
  const options = { ...values,locale:getLanguage() };
  const cuts=imageCuts?.options();
  if(cuts)options.imageCuts=cuts;
  if (state.tool === 'ocr') {
    options.ocrMode = ocrModeFor(values);
    delete options.handwritingModel;
    if (options.ocrMode !== 'glm') delete options.glmPack;
    if (options.ocrMode !== 'handwriting') {
      delete options.handwritingPack;
      delete options.smartCorrection;
    } else if (options.smartCorrection !== false) {
      options.reviewCorrections = true;
      if (!sensitive) {
        try {
          const {enabled,entries} = await readPersonalState();
          if (enabled) {
            options.personalTerms = entries;
            options.allowLearning = true;
          }
        } catch { notify(t('personal.error')); }
      }
    }
  }
  if (['extract', 'delete'].includes(state.tool)) {
    const selected = selectedSourcePages(); if (!selected.length) throw new Error(w('rangeError')); options.indices = selected;
  }
  if (state.tool === 'reorder') options.indices = state.order.slice();
  if (state.tool === 'encrypt' && options.password !== options.confirmPassword) throw new Error(w('passwordMismatch'));
  if (state.tool === 'watermark' && options.watermarkType === 'image') {
    const image = values.watermarkImage || values.imageFile;
    if (!(image instanceof File)) throw new Error(w('selectImages'));
    if (image.size > 20 * 1048576) throw new Error(w('watermarkSizeError'));
    options.imageBytes = new Uint8Array(await image.arrayBuffer()); options.imageType = image.type || (/\.png$/i.test(image.name) ? 'image/png' : 'image/jpeg');
  }
  if(state.tool==='edit'&&options.kind==='image'||state.tool==='sign'){
    const image=state.tool==='sign'?values.signatureImage:values.editImage;
    if(!(image instanceof File))throw new Error(w('selectImages'));
    if(image.size>20*1048576)throw new Error(w('watermarkSizeError'));
    const key=state.tool==='sign'?'signature':'image';options[key+'Bytes']=new Uint8Array(await image.arrayBuffer());
    options[key+'Type']=image.type||(/\.png$/i.test(image.name)?'image/png':'image/jpeg');
  }
  if(state.tool==='attachments'){
    const file=values.attachmentFile; delete options.attachmentFile;
    if(options.attachmentMode==='add'&&file instanceof File){
      if(file.size>20*1048576)throw new Error(w('attachmentSizeError'));
      options.attachmentBytes=new Uint8Array(await file.arrayBuffer());options.attachmentName=file.name;options.attachmentMime=file.type||'application/octet-stream';
    }
  }
  if(state.tool==='forms'){
    options.formValues=Object.fromEntries(editableFields().map((field,index)=>[field.name,field.type==='checkbox'?values['form-'+index]==='true':values['form-'+index]]));
    options.flatten=values.flatten==='true';
  }
  return options;
}
function scheduleCandidate() {
  invalidatePreview();
  $('previewPanel').classList.toggle('hidden', !state.files.length);
  if (!state.files.length) { $('sourcePanel').classList.add('hidden'); return; }
  if (isExplicit()) {
    if (state.tool === 'ocr') { status('ocrStartHint'); previewStatus('ocrPreviewHint'); }
    else previewStatus(explicitHint());
    refresh(); return;
  }
  previewStatus('previewDirty'); state.preparing = true; refresh(); const revision = state.revision;
  candidateTimer = setTimeout(() => buildCandidate(revision), 300);
}
async function buildCandidate(revision, explicit = false) {
  if (revision !== state.revision || !state.files.length) return false;
  const controller = new AbortController(); state.candidateController = controller; state.preparing = true; refresh(); previewStatus('previewBuilding');
  try {
    const options = await collectOptions();
    if (revision !== state.revision || controller.signal.aborted) return false;
    const engineName = currentTool().engine;
    let engine;
    if (blocks?.active())engine=blocks;
    else if (engineName === 'officeExport') {
      showResource({resource:{phase:'office-export-library'},formatMessage:()=>w('exportLoading')});
      engine=writer;
      if (revision !== state.revision || controller.signal.aborted) return false;
    } else {
      engine = ({security:window.PDFSecurity,core:window.PDFTools,advanced:window.PDFAdvanced,html:window.PDFHTML,ocr:window.PDFOCR,office:window.PDFOffice})[engineName];
    }
    const results = await engine.process({ tool: state.tool==='scan'?'images':state.tool, files: state.files, options, signal: controller.signal,
      onProgress: item => {
        if (revision !== state.revision || controller.signal.aborted) return;
        showResource(item.resource ? item : null);
        $('progressArea').classList.toggle('hidden', !!item.resource);
        setProgress(item.total ? 100 * item.current / item.total : 0);
        if (item.resource) return;
        if (engineName === 'ocr' && item.message) previewStatus('ocrProgress', {message: item.message});
        else if (['office','officeExport'].includes(engineName) && item.message) previewStatus('office.officeProgress', {message: item.message});
      } });
    if (controller.signal.aborted || revision !== state.revision) return false;
    if(!options.outputName){const stem=state.files[0].name.replace(/\.[^.]+$/,'');results.forEach((result,index)=>{const extension=result.name.split('.').pop();result.name=stem+'_'+state.tool+(results.length>1?'_'+String(index+1).padStart(3,'0'):'')+'.'+extension;});}
    state.candidate = results; state.previewRevision = revision; state.outputIndex = 0; state.pageIndex = blocks?.active()?blocks?.page():state.tool==='scan'?scanner?.pageIndex():(imageCuts?.page()??0);
    renderOutputSelector(); const rendered = await renderCandidatePage();
    if (revision !== state.revision) return false;
    if (rendered === false && ['ocr', 'officeExport'].includes(engineName)) throw new Error(engineName === 'ocr' ? w('previewUnsupported') : w('reverse.previewFailed'));
    if (!explicit) status('ready'); return true;
  } catch (error) {
    if (revision !== state.revision || controller.signal.aborted) return false;
    state.candidate = []; state.previewRevision = -1; state.rendered = null;
    const errorParams = currentTool().engine==='officeExport' && error.code?.startsWith('PDF_OFFICE_')
      ? {messageKey:`reverse.errors.${error.code.slice(11)}`,messageParams:error.params}
      : {message:error.code==='OFFICE_ENGINE_UNAVAILABLE'?w('office.officeUnavailable'):error.code==='OFFICE_ISOLATION_REQUIRED'?w('office.officeIsolation'):state.tool==='repair'?w('advanced.repairError'):['advanced','ocr','office','officeExport'].includes(currentTool().engine)?error.message:localizedError(error)};
    previewStatus('previewError', errorParams); status('previewError', errorParams, true); return false;
  } finally { if (revision === state.revision) { showResource(null); state.preparing = false; state.candidateController = null; refresh(); } }
}
function renderOutputSelector() {
  destroyWithin($('previewOutputControl')); $('previewOutputControl').replaceChildren();
  if (state.candidate.length < 2) return;
  const control = mountComponent('Dropdown', $('previewOutputControl'), { items: state.candidate.map((result, value) => ({ value: String(value), label: result.name })),
    value: String(state.outputIndex), onChange: value => { state.outputIndex = Number(value); state.pageIndex = 0; renderCandidatePage(); } });
  control.element.id = 'previewOutputSelect'; control.element.setAttribute('aria-label', w('previewDocument'));
}
function showPageNumber(pageIndex, pageCount) {
  label($('previewPageLabel'), 'previewPage', { page: pageIndex + 1, total: pageCount });
  setDisabled($('previewPrevBtn'), pageIndex === 0);
  setDisabled($('previewNextBtn'), pageIndex === pageCount - 1);
}
function clearOcrReview() {
  const root = $('ocrReview');
  destroyWithin(root); root.replaceChildren(); root.classList.add('hidden');
}
function renderOcrReview(review, pageIndex, textView) {
  clearOcrReview();
  if (!review) return;
  const root = $('ocrReview'), changes = review.changes[pageIndex];
  if (review.allowLearning) showLesson(root,review,pageIndex,textView.textContent,lesson=>{
    updateOcrReview('personalTeach',{...lesson,pageIndex});
  });
  if (!review.total) {
    root.classList.toggle('hidden',!root.childElementCount);
    return;
  }
  const count = review.total - review.skipped.size;
  const header = node('div', 'ocr-review-header');
  const title = node('strong', '', w('ocrReviewTitle', {count, total:review.total}));
  title.id = 'ocrReviewTitle'; header.append(title);
  for (const [key, disabled] of [['ocrRevertAll', !count], ['ocrApplyAll', !review.skipped.size]]) {
    const button = action(header, key, () => updateOcrReview(key), {attributes:{id:key}, disabled});
    if (disabled) button.element.dataset.noChange = '';
  }
  root.append(header, node('p', 'help', w(changes.length ? 'ocrReviewHint' : 'ocrReviewEmpty')));
  root.classList.remove('hidden');
  if (!changes.length) return;

  // Keep controls outside the selectable text. The marked preview must copy
  // verbatim, with the same line breaks and Unicode characters as the PDF.
  const text = textView.textContent.split('\n');
  const fragment = document.createDocumentFragment();
  let next = 0;
  text.forEach((line, row) => {
    if (row) fragment.append('\n');
    if (changes[next]?.row !== row) { fragment.append(line); return; }
    const group = node('div', 'ocr-review-line');
    group.append(node('span', '', w('ocrReviewLine', {line:row + 1})));
    root.append(group);
    const chars = Array.from(line);
    let start = 0;
    while (changes[next]?.row === row) {
      const {id, column, original, corrected} = changes[next++];
      const applied = !review.skipped.has(id);
      const key = applied ? 'ocrRevert' : 'ocrApply';
      const params = {line:row + 1, position:column + 1, original, corrected};
      const mark = node('mark', applied ? 'ocr-applied' : 'ocr-reverted', chars[column]);
      mark.title = original + ' → ' + corrected;
      fragment.append(chars.slice(start, column).join(''), mark);
      start = column + 1;
      action(group, key, () => updateOcrReview(id), {
        params, symbol:(applied ? '✓ ' : '') + mark.title,
        attributes:{'data-ocr-change':id, 'aria-pressed':String(applied), title:w(key, params)}
      });
    }
    fragment.append(chars.slice(start).join(''));
  });
  textView.replaceChildren(fragment);
}
async function updateOcrReview(id, lesson) {
  const {revision, outputIndex} = state;
  const result = state.candidate[outputIndex];
  let review = result?.ocrReview;
  if (!review || state.busy || state.loading || revision !== state.previewRevision) return;
  if (lesson) review = window.Pdf4AgentHandwriting.amend(review,lesson.pageIndex,lesson.row,lesson.column,lesson.replacement);
  const skipped = new Set(review.skipped);
  if (id === 'ocrRevertAll') review.changes.forEach(list => list.forEach(change => skipped.add(change.id)));
  else if (id === 'ocrApplyAll') skipped.clear();
  else if (!lesson && !skipped.delete(id)) skipped.add(id);

  // Publish the new preview and download together only after a successful save.
  const controller = new AbortController();
  state.operationController = controller; state.busy = state.preparing = true;
  setProgress(0); refresh(); status('ocrReviewUpdating'); previewStatus('ocrReviewUpdating');
  try {
    const revised = await window.Pdf4AgentHandwriting.revise(review, skipped, controller.signal);
    controller.signal.throwIfAborted();
    if (revision !== state.revision || result !== state.candidate[outputIndex]) return;
    state.candidate[outputIndex] = {...result, ...revised};
    state.results = state.candidate.slice(); state.previewRevision = ++state.revision;
    renderResults(); await renderCandidatePage();
    status('prepared', {count:state.results.length});
  } catch (error) {
    if (revision !== state.revision) return;
    const cancelled = error.name === 'AbortError';
    const key = cancelled ? 'cancelled' : 'ocrReviewFailed';
    status(key, {}, !cancelled); previewStatus(key);
  } finally {
    state.operationController = null; state.busy = state.preparing = false;
    refresh();
    $('ocrReview').querySelector('[data-ocr-change="' + id + '"]')?.focus({preventScroll:true});
  }
}
async function renderCandidatePage() {
  const token = ++state.previewToken, revision = state.previewRevision, result = state.candidate[state.outputIndex];
  if (!result || revision !== state.revision) return;
  const warningEngine=state.options.officeMode==='full'?window.PDFOfficeFull:window.PDFOfficeLite;
  const officeExport = currentTool().engine === 'officeExport';
  if (officeExport) state.rendered = null;
  const warnings = officeExport ? (result.warningKeys || []).filter(key => key!=='reverse.warnings.layout'||state.tool==='pdf-pptx').map(key => t(key, {pages: (result.skippedPages || []).join(', ')}))
    : result.warningKeys && warningEngine?.translateWarnings ? warningEngine.translateWarnings(result.warningKeys,getLanguage()) : result.warnings || [];
  $('resultWarnings').textContent=warnings.join('\n');
  const officeHost=$('resultPreviewOffice'); officeHost.classList.add('hidden');
  if (officeExport) { officeHost.replaceChildren(); delete officeHost.dataset.pageIndex; }
  const img = $('resultPreviewImg'); img.classList.add('hidden');$('resultPreviewText').classList.add('hidden'); $('previewEmpty').classList.remove('hidden'); previewStatus('previewBuilding');
  try {
    if (state.tool === 'encrypt') {
      label($('previewEmpty'), 'protectedPreview'); previewStatus('protectedPreview'); $('previewPageLabel').textContent = '';
      setDisabled($('previewPrevBtn'), true); setDisabled($('previewNextBtn'), true); state.rendered = null; return;
    }
    // An extracted file's declared MIME type is supplied by the document.
    // Keep it out of the image, PDF and text renderers, even on page changes.
    if (state.tool==='attachments' && state.options.attachmentMode==='extract') {
      label($('previewEmpty'),'advanced.noPreview');
      previewStatus('previewReady');
      $('previewPageLabel').textContent='';
      setDisabled($('previewPrevBtn'),true);
      setDisabled($('previewNextBtn'),true);
      state.rendered=null;
      return;
    }
    const pdf = result.mime === 'application/pdf';
    if (state.tool === 'ocr') {
      const pageCount = result.ocrTextPages.length;
      const pageIndex = Math.min(state.pageIndex, pageCount - 1);
      const text = result.ocrTextPages[pageIndex];
      const hasText = text.trim().length > 0;
      const textView = $('resultPreviewText');
      textView.textContent = text;
      renderOcrReview(result.ocrReview, pageIndex, textView);
      textView.classList.toggle('hidden', !hasText);
      $('previewEmpty').classList.toggle('hidden', hasText);
      if (!hasText) label($('previewEmpty'), 'ocrPreviewEmptyPage');
      state.pageIndex = pageIndex;
      state.rendered = { resultIndex: state.outputIndex, pageIndex, pageCount, text };
      showPageNumber(pageIndex, pageCount);
      previewStatus(state.operationController?.signal.aborted ? 'cancelled' : result.ocrProcessor ? 'ocrDeviceResult' : 'ocrPreviewHint', {device:result.ocrProcessor});
      return true;
    }
    if (officeExport) {
      const {readOfficePreview} = await import('./office-export-preview.js');
      const format=state.tool.slice(4);
      const preview=await readOfficePreview(result, format);
      const pageIndex=Math.min(state.pageIndex, preview.count - 1);
      const {element,name}=await preview.render(pageIndex);
      if (token !== state.previewToken || revision !== state.revision) return;
      if (!element.hasChildNodes()) element.textContent=w('reverse.emptyPage');
      officeHost.replaceChildren(element); officeHost.dataset.pageIndex=String(pageIndex);
      officeHost.classList.remove('hidden'); $('previewEmpty').classList.add('hidden');
      state.pageIndex=pageIndex;
      state.rendered={resultIndex:state.outputIndex,pageIndex,pageCount:preview.count,format,text:element.textContent};
      label($('previewPageLabel'),'reverse.'+format+'Page',{page:pageIndex+1,total:preview.count,name});
      setDisabled($('previewPrevBtn'),pageIndex===0); setDisabled($('previewNextBtn'),pageIndex===preview.count-1);
      if (format==='xlsx') updateSheetNavigation(); else previewStatus('reverse.preview');
      return true;
    }
    if(result.mime.startsWith('text/')){
      const text=new TextDecoder().decode(result.bytes);$('resultPreviewText').textContent=text;$('resultPreviewText').classList.remove('hidden');$('previewEmpty').classList.add('hidden');
      state.rendered={resultIndex:state.outputIndex,pageIndex:0,text};$('previewPageLabel').textContent='';setDisabled($('previewPrevBtn'),true);setDisabled($('previewNextBtn'),true);previewStatus('previewReady');return;
    }
    if(!pdf&&!result.mime.startsWith('image/')){
      label($('previewEmpty'),'advanced.noPreview');previewStatus('previewReady');$('previewPageLabel').textContent='';
      setDisabled($('previewPrevBtn'),true);setDisabled($('previewNextBtn'),true);state.rendered=null;return;
    }
    const info = pdf ? await PDFTools.inspectPDF(result.bytes) : { pageCount: 1 };
    const pageIndex = Math.min(state.pageIndex, info.pageCount - 1);
    const scale = blocks?.active()?1.5:1;
    let url;
    if (pdf) url = (await PDFTools.thumbnail(result.bytes, pageIndex, scale)).url;
    else url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(new Blob([result.bytes], { type: result.mime })); });
    if (token !== state.previewToken || revision !== state.revision) return;
    img.src = url; img.alt = w('previewPage', { page: pageIndex + 1, total: info.pageCount }); await img.decode();
    if (token !== state.previewToken || revision !== state.revision) return;
    state.pageIndex = pageIndex; state.rendered = { resultIndex: state.outputIndex, pageIndex, scale, url };
    img.classList.remove('hidden'); $('previewEmpty').classList.add('hidden');
    showPageNumber(pageIndex, info.pageCount); previewStatus('previewReady');
    if(blocks?.active())await blocks?.preview(pageIndex);
  } catch (error) { if (token === state.previewToken && revision === state.revision) { state.rendered = null; previewStatus('previewError', { message: officeExport ? w('reverse.previewFailed') : localizedError(error) }); return false; } }
}
function updateSheetNavigation() {
  const host = $('resultPreviewOffice');
  if (state.tool !== 'pdf-xlsx' || !host.clientWidth || !host.firstElementChild) return;
  const scrollable = host.scrollWidth > host.clientWidth + 1;
  host.tabIndex = scrollable ? 0 : -1;
  previewStatus(scrollable ? 'reverse.sheetScroll' : 'reverse.preview');
}
if ('ResizeObserver' in window) new ResizeObserver(updateSheetNavigation).observe($('resultPreviewOffice'));
async function run() {
  if(blocks?.active()&&blocks?.dirty())return blocks?.discard();
  if (state.busy || state.loading || !state.files.length) return;
  state.busy = true; refresh();
  try {
    if (state.tool === 'ocr' || (['office','officeExport'].includes(currentTool().engine) && state.previewRevision !== state.revision)) {
      $('previewTitle').focus({preventScroll:true});
      $('previewPanel').scrollIntoView({block:'start'});
    }
    if (isExplicit()&&state.previewRevision!==state.revision) {
      invalidatePreview();
      if (!await buildCandidate(state.revision, true)) return;
    }
    if (state.previewRevision !== state.revision || !state.candidate.length) return;
    state.results = state.candidate.slice(); renderResults(); status('prepared', { count: state.results.length });
    if (isSecurity()) { for (const name of ['password', 'ownerPassword', 'confirmPassword']) setControlValue(name, '', $('toolOptions')); }
    if (state.tool !== 'ocr') $('resultPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } finally { state.busy = false; refresh(); }
}
function renderResults() {
  const root = $('resultList'); destroyWithin(root); root.replaceChildren(); $('resultPanel').classList.toggle('hidden', !state.results.length); $('zipBtn').classList.toggle('hidden', state.results.length < 2);
  state.results.forEach((result, index) => {
    const row = node('div', 'file-row'); row.append(node('span', 'file-symbol', result.name.split('.').pop().toUpperCase()));
    const meta = node('div', 'file-meta'); const name = node('div', 'file-name', result.name); name.dataset.userContent = ''; meta.append(name, node('div', 'file-detail', bytesLabel(result.bytes.length))); row.append(meta);
    action(row, 'save', () => saveResult(result), { attributes: { 'data-save': index } });
    if (state.tool==='scan') action(row,'scan.send',async()=>{
      if (state.busy || state.loading) return;
      const pdf = new File([result.bytes], result.name, {type:'application/pdf'});
      if(await openTool('ocr'))await addFiles([pdf]);
    }, {attributes:{id:'scanToOcr'}});
    root.append(row);
  });
}
function safeFilename(name) { return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 140) || 'result'; }
function saveResult(result) {
  if (state.busy || state.loading) return;
  const url = URL.createObjectURL(new Blob([result.bytes], { type: result.mime })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = safeFilename(result.name);
  document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); notify(w('downloading'));
}
async function saveZip() {
  if (state.busy || state.results.length < 2) return;
  state.busy = true; state.operationController = new AbortController(); setProgress(0); refresh(); status('zipping');
  try {
    await prepare('zip');
    const zip = new JSZip(), names = new Set();
    state.results.forEach((result, index) => { let name = safeFilename(result.name); if (names.has(name)) name = (index + 1) + '_' + name; names.add(name); zip.file(name, result.bytes); });
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }, progress => { if (state.operationController.signal.aborted) throw new DOMException('', 'AbortError'); setProgress(progress.percent); });
    state.busy = false;
    saveResult({ name: safeFilename((state.options.outputName || 'Paperdesk') + '.zip'), bytes, mime: 'application/zip' }); status('zipReady');
  } catch (error) { status(error.name === 'AbortError' ? 'cancelled' : 'genericError', {}, true); }
  finally { state.busy = false; state.operationController = null; refresh(); }
}
function mountSearch() {
  destroyWithin($('searchControl')); $('searchControl').replaceChildren();
  searchControl = mountComponent('TextInput', $('searchControl'), { type: 'search', value: state.query, placeholder: w('search'), enableSecurity: false, onChange: value => { cancelOpening();state.query = value; renderTools(); } });
  searchControl.input.id = 'toolSearch'; searchControl.input.setAttribute('aria-keyshortcuts','/ Control+k Meta+k'); searchControl.input.setAttribute('aria-label', w('find'));
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  setButtonLabel($('themeBtn'), theme === 'dark' ? 'work.light' : 'work.dark');
  $('themeBtn').setAttribute('aria-pressed', String(theme === 'dark'));
}
function languageChanged() {
  translateDOM(document.body); mountSearch(); updateHeadings(); renderTools();
  if (state.tool==='scan') setButtonLabel($('runBtn'),'scan.output');
  imageCuts?.render(true);blocks?.language();
  if (state.tool) { const values = readToolOptions($('toolOptions')); renderSettings(values); renderFiles(); renderSourcePages(); renderResults(); renderOutputSelector(); if (state.candidate.length) renderCandidatePage(); }
  status(state.status.key, state.status.params, state.status.error); previewStatus(state.previewStatus.key, state.previewStatus.params);
  if (runningResource) showResource(runningResource);
  applyTheme(document.documentElement.dataset.theme || 'light'); refresh();
}
$('resetFilter').onclick=()=>{
  state.query=''; mountSearch(); showHome(); $('toolSearch').focus({preventScroll:true});
};
$('homeBtn').onclick = () => {if (!state.busy&&!state.loading) {state.query='';mountSearch();}showHome();}; $('backBtn').onclick = () => showHome(state.category,true); document.querySelector('.brand').onclick = event => { event.preventDefault(); showHome(); };
$('categoryNav').onclick = event => { const button = event.target.closest('[data-category]'); if (button) showHome(button.dataset.category); };
$('fileInput').onchange = event => addFiles(event.target.files); $('clearBtn').onclick = () => { if (state.busy || state.loading) return; resetFiles(); imageCuts?.render(); status('noFiles'); };
$('dropzone').onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('fileInput').click(); } };
for (const type of ['dragenter', 'dragover']) $('dropzone').addEventListener(type, event => { event.preventDefault(); $('dropzone').classList.add('dragover'); });
for (const type of ['dragleave', 'drop']) $('dropzone').addEventListener(type, event => { event.preventDefault(); $('dropzone').classList.remove('dragover'); if (type === 'drop') addFiles(event.dataTransfer.files); });
$('fileList').ondragstart = event => { if (state.busy || state.loading) { event.preventDefault(); return; } draggedId = event.target.closest('[data-id]')?.dataset.id; };
$('fileList').ondragover = event => event.preventDefault(); $('fileList').ondrop = event => { event.preventDefault(); const target = event.target.closest('[data-id]')?.dataset.id; const from = state.files.findIndex(file => file.id === draggedId), to = state.files.findIndex(file => file.id === target); if (from >= 0 && to >= 0) moveFile(from, to - from); draggedId = null; };
$('reverseBtn').onclick = () => { if (state.busy) return; state.order.reverse(); renderSourcePages(); scheduleCandidate(); };
$('morePagesBtn').onclick = () => { state.previewLimit += 24; renderSourcePages(); };
$('settingsForm').onsubmit = event => event.preventDefault(); $('runBtn').onclick = run;
$('ocrStartBtn').onclick = run;
$('showPreviewBtn').onclick = () => {
  if(blocks?.active()&&blocks?.dirty())return blocks?.discard();
  if (state.tool === 'ocr') return run();
  if (state.tool==='scan' && !state.preparing && state.previewRevision!==state.revision) scheduleCandidate();
  $('previewPanel').scrollIntoView({behavior:'smooth',block:'start'});
};
$('cancelBtn').onclick = $('resourceCancelBtn').onclick = () => {
  if (state.tool === 'ocr' && state.operationController) { state.operationController.abort(); return; }
  clearTimeout(candidateTimer); state.candidateController?.abort(); state.operationController?.abort(); invalidatePreview(); status('cancelled'); previewStatus('cancelled');
};
$('previewPrevBtn').onclick = () => { if (state.pageIndex > 0) { state.pageIndex--; renderCandidatePage(); } };
$('previewNextBtn').onclick = () => { state.pageIndex++; renderCandidatePage(); };
$('helpBtn').onclick = () => $('helpDialog').showModal(); $('closeHelpBtn').onclick = () => $('helpDialog').close(); $('zipBtn').onclick = saveZip;
let theme = 'light'; try { theme = localStorage.getItem('pdfToolbox.theme') === 'dark' ? 'dark' : 'light'; } catch { /* optional setting */ }
applyTheme(theme); $('themeBtn').onclick = () => { const value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(value); try { localStorage.setItem('pdfToolbox.theme', value); } catch { /* optional setting */ } };
mountLanguageSelector($('languageControl')); window.addEventListener('app-language-changed', languageChanged);
mountSearch(); updateHeadings(); renderTools(); refresh();
function initStudio(){
  const launch=$('studioLaunch');
  let show;
  const open=mode=>activate('pipeline',modules=>{
    show??=modules.pipeline.initStudio();
    show(mode);
  });
  function menu(){
    destroyWithin(launch);
    launch.replaceChildren();
    const links=document.createElement('div');
    links.className='flow-actions';
    launch.append(links);
    button(links,'new',studioLabel('create'),()=>open('batch'),{primary:true});
    button(links,'forms',studioLabel('forms'),()=>open('forms'));
    if(!sensitive)button(links,'terms',studioLabel('terms'),()=>{cancelOpening();openPersonalDictionary();});
  }
  menu();
  window.addEventListener('app-language-changed',menu);
}
if (hasModule('pipeline')) initStudio(); else $('studioLaunch').classList.add('hidden');
$('translateOpen').classList.toggle('hidden', !hasModule('packs'));
let translator;
function openTranslation(...args){
  return activate('translate',modules=>{
    translator??=modules.translation.createTranslator();
    translator(...args);
  });
}
$('translateOpen').onclick = () => openTranslation();
$('translateOcr').onclick = () => {
  const result = state.candidate[0];
  if (state.tool === 'ocr' && result?.ocrTextPages && !state.busy && !state.loading && state.previewRevision === state.revision) {
    const lang = state.options.ocrMode === 'handwriting' ? 'chi_tra' : state.options.language;
    openTranslation(result.ocrTextPages, ({eng:'en', jpn:'ja', chi_tra:'zh-Hant'})[lang] || 'zh-Hant');
  }
};
initPrivacy();
initWorkroom(currentTool);
initDesk();
window.addEventListener('beforeunload', event => { if (state.busy || state.loading || state.results.length) { event.preventDefault(); event.returnValue = ''; } });
window.pdfToolboxDiagnostics = async () => {
  const revision=state.revision,previewRevision=state.previewRevision,candidate=state.candidate;
  const renderToken=state.previewToken,rendered=state.rendered?{...state.rendered}:null,tool=state.tool;
  const previewResults=sensitive?[]:await Promise.all(candidate.map(async result=>({name:result.name,mime:result.mime,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',result.bytes))).map(value=>value.toString(16).padStart(2,'0')).join('')})));
  const viewReady=currentTool()?.engine!=='officeExport'||Boolean(rendered&&renderToken===state.previewToken&&rendered.pageIndex===state.pageIndex);
  return {tool,revision,previewRevision,previewReady:viewReady&&revision===state.revision&&candidate===state.candidate&&previewRevision===revision&&candidate.length>0&&!state.preparing,
    previewResults,rendered:sensitive?null:rendered,componentDiagnostics:getComponentDiagnostics().map(({type,connected,instance})=>({type,connected,constructorName:instance.constructor.name})),language:getLanguage()};
};
