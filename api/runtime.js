/** Same-origin browser runtime. Use client.js/host.html from another origin. */
import { API_VERSION, PROTOCOL_VERSION, LIMITS, getCatalog as fullCatalog, getTool, normalizeOptions } from './catalog.js';
import { resolveProfile, catalogFor, available, assertRequest } from './tiers.js';
import { deploymentProfile } from './deployment-profile.js';
const loading = new Map();
const asset = path => new URL('../' + path, import.meta.url).href;
export class Pdf4AgentError extends Error {
  constructor(code, message, details) { super(message); this.name = code === 'ABORTED' ? 'AbortError' : 'Pdf4AgentError'; this.code = code; if (details) this.details = details; }
}
function abort(signal) { if (signal?.aborted) throw new Pdf4AgentError('ABORTED', 'PDF operation cancelled.'); }
function ensure(value, code, message, details) { if (!value) throw new Pdf4AgentError(code, message, details); }
function loadScript(path, key) {
  if (globalThis[key]) return Promise.resolve(globalThis[key]);
  if (!loading.has(path)) loading.set(path, new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = asset(path); script.onload = () => globalThis[key] ? resolve(globalThis[key]) : reject(new Pdf4AgentError('ENGINE_UNAVAILABLE', 'Engine did not initialize: ' + key)); script.onerror = () => { script.remove(); reject(new Pdf4AgentError('ENGINE_UNAVAILABLE', 'Local engine resource could not load: ' + path)); }; document.head.append(script); }).catch(error => { loading.delete(path); throw error; }));
  return loading.get(path);
}
async function base({ zip = false, font = false, core = false } = {}) {
  await loadScript('vendor/pdf-lib.min.js', 'PDFLib');
  if (font) await loadScript('vendor/fontkit.umd.min.js', 'fontkit');
  if (zip) await loadScript('vendor/jszip.min.js', 'JSZip');
  if (core) await loadScript('js/pdf-tools.js', 'PDFTools');
}
async function engineFor(tool, options) {
  if (tool.id==='scan' && (options.autoCrop || options.corners || options.uvdocPack || options.rotation || options.filter !== 'original')) {
    await loadScript('js/scan-image.js','PdfScanImage');
    if (options.autoCrop) await loadScript('js/scan-detector.js','PdfScanDetector');
    const points=options.corners && [0,2,4,6].map(i=>options.corners.slice(i,i+2));
    const edges=options.edges && [0,2,4,6].map(i=>options.edges.slice(i,i+2));
    ensure(!points || PdfScanImage.valid(points,edges),'VALIDATION_ERROR','Invalid document boundary.');
    options.scan = {filter:options.filter,rotation:options.rotation,points,edges,autoCrop:options.autoCrop,
      model:options.uvdocPack, strength:options.unwarpStrength ?? 1};
  }
  if (tool.engine === 'core') { await base({ font: true, core: true }); return globalThis.PDFTools; }
  if (tool.engine === 'security') { await base(); return loadScript('js/pdf-security.js', 'PDFSecurity'); }
  if (tool.engine === 'advanced') { await base({ font: true }); if (tool.id === 'repair') await loadScript('js/pdf-security.js', 'PDFSecurity'); return loadScript('js/pdf-advanced.js', 'PDFAdvanced'); }
  if (tool.engine === 'workflow' || tool.engine === 'translate') {
    await base({zip:true,font:true,core:true});
    await Promise.all([loadScript('js/pdf-advanced.js','PDFAdvanced'),loadScript('js/pdf-ocr.js','PDFOCR')]);
    return tool.engine === 'translate' ? import('../js/translation.js') : import('../js/workflow.js');
  }
  if (tool.engine === 'ocr') {
    await base(['handwriting','glm'].includes(options.ocrMode) ? { zip: true, font: true, core: true } : {});
    return loadScript('js/pdf-ocr.js', 'PDFOCR');
  }
  if (tool.engine === 'html') { await base(); return loadScript('js/pdf-html.js', 'PDFHTML'); }
  if (tool.engine === 'office') { await base({ font: true, zip: true }); return loadScript('js/pdf-office.js', 'PDFOffice'); }
  if (tool.engine === 'officeExport') { await base({ font: true, zip: true, core: true }); return import('../js/pdf-office-export.js'); }
  throw new Pdf4AgentError('UNKNOWN_TOOL', 'Unsupported engine.');
}
export async function readBytes(value, maximum = LIMITS.maxFileBytes) {
  if (value instanceof Blob) { ensure(value.size <= maximum, 'RESOURCE_LIMIT', 'Binary input exceeds its byte limit.'); return new Uint8Array(await value.arrayBuffer()); }
  if (typeof value === 'string') {
    ensure(value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value), 'VALIDATION_ERROR', 'bytes must use standard base64, not a URL or data URL.');
    ensure(Math.floor(value.length * 3 / 4) <= maximum + 2, 'RESOURCE_LIMIT', 'Binary input exceeds its byte limit.');
    const decoded = atob(value); ensure(decoded.length <= maximum, 'RESOURCE_LIMIT', 'Binary input exceeds its byte limit.'); return Uint8Array.from(decoded, character => character.charCodeAt(0));
  }
  let result;
  if (value instanceof ArrayBuffer) result = new Uint8Array(value);
  else if (ArrayBuffer.isView(value)) result = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  ensure(result, 'VALIDATION_ERROR', 'bytes must be Uint8Array, ArrayBuffer, Blob, or standard base64.');
  ensure(result.length <= maximum, 'RESOURCE_LIMIT', 'Binary input exceeds its byte limit.'); return result;
}
function inferMime(name, data) {
  if (data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71) return 'image/png';
  if (data[0] === 255 && data[1] === 216) return 'image/jpeg';
  if (new TextDecoder().decode(data.subarray(0, 8)).startsWith('%PDF-')) return 'application/pdf';
  const extension = name.split('.').pop().toLowerCase();
  return ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', html: 'text/html', htm: 'text/html', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })[extension];
}
async function inputFile(value, maximum, total) {
  const item = value instanceof Blob ? { name: value.name || 'document', bytes: value, mime: value.type } : value;
  ensure(item && typeof item === 'object' && !Array.isArray(item), 'VALIDATION_ERROR', 'Each file must have name and bytes.');
  ensure(Object.keys(item).every(key => ['name', 'bytes', 'mime', 'type', 'range'].includes(key)), 'VALIDATION_ERROR', 'Unknown file property.');
  ensure(typeof item.name === 'string' && item.name.length > 0 && item.name.length <= 255 && !/[\x00-\x1f]/.test(item.name), 'VALIDATION_ERROR', 'File name must contain 1–255 characters without control characters.');
  if (item.range !== undefined) ensure(typeof item.range === 'string' && item.range.length <= 4096, 'VALIDATION_ERROR', 'File range must be bounded text.');
  const data = await readBytes(item.bytes, maximum); ensure(data.length > 0, 'VALIDATION_ERROR', 'Empty files cannot be processed.'); total.bytes += data.length; ensure(total.bytes <= LIMITS.maxTotalBytes, 'RESOURCE_LIMIT', 'Combined input bytes exceed the request limit.');
  const mime = inferMime(item.name, data) || item.mime || item.type || 'application/octet-stream';
  return { name: item.name, bytes: data, type: mime, mime, ...(item.range !== undefined ? { range: item.range } : {}) };
}
function translationError(error) {
  switch (error.message) {
    case 'pack': return new Pdf4AgentError('VALIDATION_ERROR', 'Cannot verify Pdf4Agent-translation.zip. Use the model pack for this release.');
    case 'empty': return new Pdf4AgentError('VALIDATION_ERROR', 'No readable text. Check the PDF and enable OCR for scanned pages.');
    case 'limit': return new Pdf4AgentError('RESOURCE_LIMIT', 'Translation exceeds a page, text or rendering limit. Split the PDF into smaller parts.');
    case 'pages': return new Pdf4AgentError('ENGINE_ERROR', 'Extracted text could not be matched to the source pages.');
    case 'engine': return new Pdf4AgentError('ENGINE_ERROR', 'The local translation worker failed. Check WebAssembly support and available memory.');
    default: return error;
  }
}
function serializeEngineError(error) {
  if (error instanceof Pdf4AgentError || error.code === 'VALIDATION_ERROR' || error.code === 'UNKNOWN_TOOL') return error;
  if (error.name === 'AbortError') return new Pdf4AgentError('ABORTED', 'PDF operation cancelled.');
  return new Pdf4AgentError('ENGINE_ERROR', String(error.message || 'PDF engine failed.'), { ...(typeof error.code === 'string' ? { engineCode: error.code } : {}), ...(error.params ? { params: error.params } : {}) });
}
function publicProgress(tool, item) {
  const current = Number(item?.current) || 0, total = Number(item?.total) || 0;
  const value = {tool, current, total, ratio:total ? Math.max(0,Math.min(1,current/total)) : 0};
  if (item?.message) value.message = String(item.message);
  if (item?.phase) value.phase = String(item.phase);
  if (item?.resource) {
    const {phase,unit,loaded,total} = item.resource;
    value.resource = {phase};
    if (unit) value.resource.unit = unit;
    if (Number.isFinite(loaded)) value.resource.loaded = loaded;
    if (Number.isFinite(total)) value.resource.total = total;
  }
  return value;
}
function publicResult(results, tool) {
  ensure(Array.isArray(results) && results.length > 0, 'ENGINE_ERROR', 'The engine returned no output files.'); let total = 0;
  const outputs = results.map(result => {
    ensure(result.bytes instanceof Uint8Array || result.bytes instanceof ArrayBuffer || ArrayBuffer.isView(result.bytes), 'ENGINE_ERROR', 'The engine did not return binary output.');
    const data = result.bytes instanceof ArrayBuffer ? new Uint8Array(result.bytes) : new Uint8Array(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength); total += data.length;
    ensure(total <= LIMITS.maxOutputBytes, 'RESOURCE_LIMIT', 'Combined output bytes exceed the result limit.');
    const output = { name: String(result.name || 'document').replace(/[\x00-\x1f]/g, '_'), mime: String(result.mime || 'application/octet-stream'), bytes: data };
    for (const key of ['warnings', 'warningKeys', 'skippedPages', 'ocrPages', 'sourcePages', 'editablePages', 'offlineReady', 'runtimeCached', 'redaction', 'report']) if (result[key] !== undefined) output[key] = result[key];
    return output;
  });
  return { tool: tool.id, outputs, warnings: Array.from(new Set(outputs.flatMap(output => output.warnings || []))), warningKeys: Array.from(new Set(outputs.flatMap(output => output.warningKeys || []))) };
}
/** One active job per runtime. No uploads, analytics, or automatic downloads. */
export function createRuntime({ allowNetwork = false, profile = deploymentProfile } = {}) {
  let active = null, disposed = false;
  const tier = resolveProfile(profile);
  const visibleCatalog = () => catalogFor(copyCatalog(), tier);
  const capabilities = () => ({ apiVersion: API_VERSION, protocolVersion: PROTOCOL_VERSION, worker: typeof Worker === 'function', webAssembly: typeof WebAssembly === 'object', webGpuApi: typeof globalThis.navigator?.gpu?.requestAdapter === 'function', crossOriginIsolated: globalThis.crossOriginIsolated === true, sharedArrayBuffer: typeof SharedArrayBuffer === 'function', maxConcurrentJobs: 1, allowNetwork: allowNetwork === true, fullOfficeEnabled: allowNetwork === true && globalThis.crossOriginIsolated === true, toolCount: visibleCatalog().tools.length, tier: tier.tier, modules: [...tier.modules] });
  async function exclusive(operation, signal) {
    ensure(!disposed, 'DISPOSED', 'This PDF runtime has been disposed.'); ensure(!active, 'BUSY', 'This runtime already has an active job; await it before starting another.'); abort(signal);
    const controller = new AbortController(), cancel = () => controller.abort(); signal?.addEventListener('abort', cancel, { once: true }); active = controller;
    try { return await operation(controller.signal); } catch (error) { if (controller.signal.aborted) throw new Pdf4AgentError('ABORTED', 'PDF operation cancelled.'); throw serializeEngineError(error); }
    finally { signal?.removeEventListener('abort', cancel); active = null; }
  }
  async function run(request, { signal, onProgress } = {}) {
    return exclusive(async localSignal => {
      ensure(request && typeof request === 'object' && !Array.isArray(request), 'VALIDATION_ERROR', 'A run request must be an object.'); ensure(Object.keys(request).every(key => ['tool', 'files', 'options'].includes(key)), 'VALIDATION_ERROR', 'Unknown run request property.');
      const tool = getTool(request.tool); ensure(tool, 'UNKNOWN_TOOL', 'Unknown PDF tool: ' + String(request.tool));
      ensure(available(tier, tool), 'TIER_UNAVAILABLE', 'This deployment is tier ' + tier.tier + '; ' + tool.id + ' needs the ' + tool.requires.join(', ') + ' module.', { tier: tier.tier, missing: tool.requires.filter(name => !tier.modules.includes(name)) });
      ensure(Array.isArray(request.files) && request.files.length >= tool.fileConstraints.minFiles && request.files.length <= tool.fileConstraints.maxFiles, 'VALIDATION_ERROR', 'Wrong file count for ' + tool.id);
      const options = normalizeOptions(tool.id, request.options || {}), total = { bytes: 0 }, files = [];
      try { assertRequest(tier, tool, options); } catch (error) { throw new Pdf4AgentError(error.code, error.message, error.details); }
      if (options.imageCuts) ensure(options.imageCuts.length === request.files.length, 'VALIDATION_ERROR', 'Supply one imageCuts entry per input image, using null to keep the image whole.', { path: 'options.imageCuts' });
      if (options.officeMode === 'full') { ensure(allowNetwork === true, 'NETWORK_DISABLED', 'Full Office mode requires an explicit allowNetwork:true runtime/client policy. Use light mode for an offline-only call.'); ensure(globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function', 'ISOLATION_REQUIRED', 'Full Office needs a cross-origin-isolated top-level page and iframe permissions.'); }
      for (const value of request.files) { abort(localSignal); const file = await inputFile(value, tool.fileConstraints.maxFileBytes, total); ensure(tool.inputTypes.includes(file.mime), 'VALIDATION_ERROR', 'Unsupported input type for ' + tool.id, { accepted: tool.inputTypes }); files.push(file); }
      for (const [field, prefix] of [['watermarkImage', 'image'], ['editImage', 'image'], ['signatureImage', 'signature']]) if (options[field] !== undefined) { const file = await inputFile(options[field], LIMITS.maxAttachmentBytes, total); ensure(['image/png', 'image/jpeg'].includes(file.mime), 'VALIDATION_ERROR', 'Attachment must be PNG or JPEG.'); options[prefix + 'Bytes'] = file.bytes; options[prefix + 'Type'] = file.mime; delete options[field]; }
      // Any file type can be embedded as a PDF attachment; it is stored, never opened.
      if (tool.id === 'attachments' && options.attachmentFile !== undefined) { const file = await inputFile(options.attachmentFile, LIMITS.maxAttachmentBytes, total); options.attachmentBytes = file.bytes; options.attachmentName = file.name; options.attachmentMime = file.mime; delete options.attachmentFile; }
      if (tool.id==='scan' && options.uvdocPack) {
        const pack = await inputFile(options.uvdocPack,LIMITS.maxFileBytes,total);
        await base({zip:true});
        await loadScript('js/uvdoc-pack.js','PdfUVPack');
        await loadScript('js/scan-unwarp.js','PdfScanUnwarp');
        try {
          options.uvdocPack=await PdfUVPack.load(new Blob([pack.bytes]),{signal:localSignal,
            onProgress:p=>onProgress?.(publicProgress('scan',{current:Math.round(p*100),total:100,phase:'uvdoc',message:'Checking UVDoc'}))});
        } catch(error) {
          abort(localSignal);
          throw new Pdf4AgentError('VALIDATION_ERROR','Cannot verify Pdf4Agent-uvdoc.zip.');
        }
      }
      if (tool.id === 'translate') {
        const pack = options.translationPack.bytes;
        ensure(pack instanceof Blob && pack.size > 0, 'VALIDATION_ERROR', 'Use a local ZIP File or Blob for translationPack.bytes.');
        ensure(pack.size <= LIMITS.maxTranslationPackBytes, 'RESOURCE_LIMIT', 'The translation pack exceeds 256 MiB.');
        options.translationPack = pack;
      }
      if (options.glmPack !== undefined) {
        ensure((tool.id === 'ocr' && options.ocrMode === 'glm') ||
          (tool.id==='workflow' && options.plan.steps.some(s=>s.type==='ocr' && s.ocrMode==='glm')), 'VALIDATION_ERROR', 'glmPack requires GLM-OCR mode.');
        const pack = options.glmPack.bytes;
        ensure(pack instanceof Blob && pack.size > 0, 'VALIDATION_ERROR', 'Use a local ZIP File or Blob for glmPack.bytes.');
        ensure(pack.size <= LIMITS.maxGlmPackBytes, 'RESOURCE_LIMIT', 'The GLM-OCR model ZIP exceeds 1 GiB.');
        options.glmPack = pack;
      }
      if (options.handwritingPack !== undefined) {
        const pack = await inputFile(options.handwritingPack, LIMITS.maxFileBytes, total);
        options.handwritingPack = pack.bytes;
      }
      abort(localSignal); const engine = await engineFor(tool, options); abort(localSignal);
      if (tool.id === 'workflow') {
        const {locale,handwritingPack,glmPack}=options;
        let plan;
        try { plan=engine.validatePlan(options.plan,locale); }
        catch (error) { throw new Pdf4AgentError('VALIDATION_ERROR',error.message); }
        const mode=plan.steps.find(step=>step.type==='ocr')?.ocrMode;
        ensure((mode==='handwriting')===Boolean(handwritingPack) && (mode==='glm')===Boolean(glmPack),
          'VALIDATION_ERROR','Pass only the model ZIP required by the workflow OCR step.');
        // Never open browser storage for agent requests. Only a caller-supplied JSON file is permitted.
        let personalTerms;
        if (options.dictionaryFile) {
          ensure(mode==='handwriting' && plan.steps.find(step=>step.type==='ocr').smartCorrection,
            'VALIDATION_ERROR','dictionaryFile requires PP handwriting with smart correction.');
          const {fileLimit,validateDictionary}=await import('../js/personal-state.js');
          const dictionary=await inputFile(options.dictionaryFile,fileLimit,total);
          try {
            personalTerms=validateDictionary(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(dictionary.bytes))).entries;
          } catch { throw new Pdf4AgentError('VALIDATION_ERROR','Invalid personal dictionary JSON.'); }
        }
        const batch=await engine.runWorkflow({files,plan,locale,handwritingPack,glmPack,personalTerms,signal:localSignal,
          onProgress:item=>{if(!localSignal.aborted)onProgress?.(publicProgress('workflow',
            {current:Math.round(item.progress*1000),total:1000,message:item.message,phase:item.type}));}});
        abort(localSignal);
        ensure(batch.outputs.length,'ENGINE_ERROR',batch.errors[0]?.message || 'No valid inputs.',{errors:batch.errors});
        const result=publicResult(batch.outputs,tool);
        result.errors=batch.errors;
        result.entries=batch.entries;
        result.warnings=[...new Set([...result.warnings,...(batch.warnings||[]),...batch.errors.map(e=>e.name+': '+e.message)])];
        return result;
      }
      const job = { tool: tool.id === 'scan' ? 'images' : tool.id, files, options, signal: localSignal,
        onProgress: item => { if (!localSignal.aborted) onProgress?.(publicProgress(tool.id, item)); } };
      const results = tool.id === 'translate'
        ? await engine.process(job).catch(error => { throw translationError(error); })
        : await engine.process(job);
      abort(localSignal); return publicResult(results, tool);
    }, signal);
  }
  async function inspectPdf(file, { signal, includeForms = false, locale = 'en' } = {}) {
    return exclusive(async localSignal => {
      const normalized = await inputFile(file, LIMITS.maxFileBytes, { bytes: 0 }); ensure(normalized.mime === 'application/pdf', 'VALIDATION_ERROR', 'inspectPdf expects a PDF.'); await base({ core: true, font: includeForms }); abort(localSignal);
      const info = await globalThis.PDFTools.inspectPDF(normalized.bytes); abort(localSignal);
      const result = { ...info, name: normalized.name };
      if (includeForms) { const engine = await loadScript('js/pdf-advanced.js', 'PDFAdvanced'); result.forms = await engine.inspectForms(normalized.bytes, { locale }); }
      abort(localSignal); return result;
    }, signal);
  }
  return Object.freeze({ run, inspectPdf, getCatalog: visibleCatalog, listTools: () => visibleCatalog().tools, capabilities, cancel: () => active?.abort(), dispose: () => { disposed = true; active?.abort(); } });
}
function copyCatalog() { return JSON.parse(JSON.stringify(fullCatalog())); }
export const runtime = createRuntime();
export const run = runtime.run;
export const inspectPdf = runtime.inspectPdf;
export const listTools = runtime.listTools;
export const getCatalog = runtime.getCatalog;
