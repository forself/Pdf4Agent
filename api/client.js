/** Standalone client: copy this file to a CSP-restricted parent site if needed. */
export const PROTOCOL_VERSION = 1;
export class Pdf4AgentError extends Error {
  constructor(code, message, details) { super(message); this.name = code === 'ABORTED' ? 'AbortError' : code === 'TIMEOUT' ? 'TimeoutError' : 'Pdf4AgentError'; this.code = code; if (details) this.details = details; }
}
function aborted() { return new Pdf4AgentError('ABORTED', 'PDF operation cancelled.'); }
function randomId() { return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join(''); }
function copyTransfer(value, state, key = '', modelPath = -1) {
  // A model File can cross MessageChannel by reference and be verified in slices.
  // Only the expected model field is exempt from the ordinary document byte budget.
  if (modelPath === 3) {
    if (!(value instanceof Blob)) throw new Pdf4AgentError('VALIDATION_ERROR',state.modelKey + '.bytes must be a local File or Blob.');
    if (state.modelKey === 'translationPack' && value.size > 256 * 1048576) throw new Pdf4AgentError('RESOURCE_LIMIT','The translation pack exceeds 256 MiB.');
    if (value.size > 1024 * 1048576) throw new Pdf4AgentError('RESOURCE_LIMIT','The GLM-OCR pack exceeds 1 GiB.');
    return value;
  }
  // A video File also crosses by reference. The runtime checks its signature and
  // applies the ordinary limit to anything else.
  if (state.video && key === 'bytes' && value instanceof Blob) {
    if (value.size > 4096 * 1048576) throw new Pdf4AgentError('RESOURCE_LIMIT','The video exceeds 4 GiB.');
    return value;
  }
  if (value instanceof Blob) { state.bytes += value.size; if (state.bytes > state.maximum) throw new Pdf4AgentError('RESOURCE_LIMIT', 'Input transfer exceeds its byte limit.'); return value; }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) { const view = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength); state.bytes += view.length; if (state.bytes > state.maximum) throw new Pdf4AgentError('RESOURCE_LIMIT', 'Input transfer exceeds its byte limit.'); const copy = view.slice(); state.transfers.push(copy.buffer); return copy; }
  if (value === null || typeof value !== 'object') { if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') throw new Pdf4AgentError('VALIDATION_ERROR', 'Requests must contain only data, not functions or symbols.'); if (key === 'bytes' && typeof value === 'string') { state.bytes += Math.floor(value.length * 0.75); if (state.bytes > state.maximum) throw new Pdf4AgentError('RESOURCE_LIMIT', 'Input transfer exceeds its byte limit.'); } return value; }
  if (state.seen.has(value)) throw new Pdf4AgentError('VALIDATION_ERROR', 'Requests must not contain cyclic data.'); state.seen.add(value);
  let result;
  if (Array.isArray(value)) result = value.map(item => copyTransfer(item, state));
  else {
    result = {};
    for (const [name, item] of Object.entries(value)) {
      const next = ['options',state.modelKey,'bytes'][modelPath] === name ? modelPath + 1 : -1;
      Object.defineProperty(result, name, {value:copyTransfer(item, state, name, next), enumerable:true, writable:true, configurable:true});
    }
  }
  state.seen.delete(value); return result;
}
/** Each client owns one private iframe and one authenticated MessagePort. */
export class Pdf4AgentClient {
  constructor({ hostUrl = new URL('./host.html', import.meta.url).href, allowNetwork = false, initializationTimeoutMs = 20000, jobTimeoutMs = 300000, cancellationGraceMs = 10000, maxTransferBytes = 200 * 1048576 } = {}) {
    const url = new URL(hostUrl, location.href);
    if (!['http:', 'https:'].includes(url.protocol) || !['http:', 'https:'].includes(location.protocol)) throw new Pdf4AgentError('INVALID_ORIGIN', 'Pdf4Agent requires HTTP(S) origins, not file:// or opaque origins.');
    for (const [key, value, minimum] of [['initializationTimeoutMs', initializationTimeoutMs, 1], ['jobTimeoutMs', jobTimeoutMs, 0], ['cancellationGraceMs', cancellationGraceMs, 1], ['maxTransferBytes', maxTransferBytes, 1]]) if (!Number.isSafeInteger(value) || value < minimum || value > 2147483647) throw new Pdf4AgentError('VALIDATION_ERROR', key + ' must be a bounded integer.');
    this.hostUrl = url.href; this.hostOrigin = url.origin; this.allowNetwork = allowNetwork === true; this.initializationTimeoutMs = initializationTimeoutMs; this.jobTimeoutMs = jobTimeoutMs; this.cancellationGraceMs = cancellationGraceMs; this.maxTransferBytes = maxTransferBytes;
    this.pending = new Map(); this.disposed = false; this.port = null; this.frame = null; this.readyPromise = null; this.connection = null;
  }
  ready() {
    if (this.disposed) return Promise.reject(new Pdf4AgentError('DISPOSED', 'This client has been disposed.'));
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise((resolve, reject) => {
      const nonce = randomId(), url = new URL(this.hostUrl); url.hash = new URLSearchParams({ parentOrigin: location.origin, nonce }).toString();
      const frame = document.createElement('iframe'); frame.src = url.href; frame.width = '1280'; frame.height = '900'; frame.title = 'Pdf4Agent local document processor'; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('allow', 'cross-origin-isolated');
      // display:none suppresses layout; offscreen cross-origin frames suspend rAF.
      // Keep an invisible, noninteractive viewport intersection for PDF.js/HTML rendering.
      // CSSOM properties work even under parent style-src 'none'.
      Object.assign(frame.style,{position:'fixed',left:'0',top:'0',width:'1280px',height:'900px',border:'0',opacity:'0',pointerEvents:'none'}); this.frame = frame;
      let settled = false;
      const cleanup = () => { clearTimeout(timer); window.removeEventListener('message', receive); };
      const failure = error => { if (settled) return; settled = true; cleanup(); this.port?.close(); this.port = null; frame.remove(); this.frame = null; this.readyPromise = null; this.initializationFailure = null; reject(error); };
      this.initializationFailure = failure;
      const timer = setTimeout(() => failure(new Pdf4AgentError('HOST_LOAD_FAILED', 'The processing iframe did not initialize. Check frame-src, the host URL and deployment headers.')), this.initializationTimeoutMs);
      const receive = event => {
        if (event.source !== frame.contentWindow || event.origin !== this.hostOrigin || event.data?.type !== 'pdf4agent:host-ready' || event.data?.nonce !== nonce) return;
        if (event.data.protocolVersion !== PROTOCOL_VERSION) { failure(new Pdf4AgentError('PROTOCOL_ERROR', 'Incompatible Pdf4Agent protocol version.')); return; }
        const channel = new MessageChannel(); this.port = channel.port1;
        this.port.onmessage = event => {
          const message = event.data;
          if (!message || message.protocolVersion !== PROTOCOL_VERSION) return;
          if (message.type === 'connected' && message.nonce === nonce && !settled) { settled = true; cleanup(); this.initializationFailure = null; this.connection = message.capabilities; resolve(message.capabilities); }
          else this.receive(message);
        };
        this.port.onmessageerror = () => this.reset(new Pdf4AgentError('PROTOCOL_ERROR', 'A processing message could not be decoded.'));
        this.port.start(); window.removeEventListener('message', receive);
        frame.contentWindow.postMessage({ type: 'pdf4agent:init', protocolVersion: PROTOCOL_VERSION, nonce, allowNetwork: this.allowNetwork }, this.hostOrigin, [channel.port2]);
      };
      window.addEventListener('message', receive); frame.onerror = () => failure(new Pdf4AgentError('HOST_LOAD_FAILED', 'The processing iframe could not load.')); (document.body || document.documentElement).append(frame);
    });
    return this.readyPromise;
  }
  receive(message) {
    const pending = this.pending.get(message.id); if (!pending) return;
    if (message.type === 'progress') { if (!pending.abortReason) try { pending.onProgress?.(message.value); } catch (error) { pending.cancel(error); } return; }
    if (!['result', 'error'].includes(message.type)) return;
    this.pending.delete(message.id); pending.cleanup();
    if (pending.abortReason) { pending.reject(pending.abortReason); return; }
    if (message.type === 'result') pending.resolve(message.result);
    else { const value = message.error || {}, error = new Pdf4AgentError(value.code || 'ENGINE_ERROR', value.message || 'PDF operation failed.', value.details); if (value.name === 'AbortError') error.name = 'AbortError'; pending.reject(error); }
  }
  async call(method, params = {}, { signal, onProgress, timeoutMs = this.jobTimeoutMs } = {}) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647) throw new Pdf4AgentError('VALIDATION_ERROR', 'timeoutMs must be a bounded integer.');
    if (signal?.aborted) throw aborted(); await this.ready(); if (signal?.aborted) throw aborted();
    const state = { bytes:0, maximum:this.maxTransferBytes, seen:new WeakSet(), transfers:[],
      video:method === 'run' && ['scan','video-pages'].includes(params.tool) && params.files?.length === 1 };
    const glm = method === 'run' && ((params.tool === 'ocr' && params.options?.ocrMode === 'glm') ||
      (params.tool==='workflow' && Array.isArray(params.options?.plan?.steps) && params.options.plan.steps.some(step=>step?.type==='ocr' && step.ocrMode==='glm')));
    state.modelKey = glm ? 'glmPack' : method === 'run' && ['translate','translation-project','translation-edit'].includes(params.tool) && params.options?.translationPack ? 'translationPack' : null;
    const cloned = copyTransfer(params, state, '', state.modelKey ? 0 : -1), id = randomId();
    return new Promise((resolve, reject) => {
      let timer, grace;
      const cancel = reason => { const pending = this.pending.get(id); if (!pending || pending.abortReason) return; pending.abortReason = reason; this.port?.postMessage({ protocolVersion: PROTOCOL_VERSION, type: 'cancel', id }); grace = setTimeout(() => this.reset(reason), this.cancellationGraceMs); };
      const stop = () => cancel(aborted()), cleanup = () => { clearTimeout(timer); clearTimeout(grace); signal?.removeEventListener('abort', stop); };
      this.pending.set(id, { method, resolve, reject, cleanup, onProgress, cancel, abortReason: null });
      signal?.addEventListener('abort', stop, { once: true });
      if (timeoutMs > 0) timer = setTimeout(() => cancel(new Pdf4AgentError('TIMEOUT', 'PDF operation exceeded its deadline.')), timeoutMs);
      try { this.port.postMessage({ protocolVersion: PROTOCOL_VERSION, type: 'request', id, method, params: cloned }, state.transfers); } catch (error) { this.pending.delete(id); cleanup(); reject(new Pdf4AgentError('PROTOCOL_ERROR', 'The request could not be transferred.')); }
      if (signal?.aborted) stop();
    });
  }
  run(request, options) { return this.call('run', request, options); }
  inspectPdf(file, options = {}) { const { signal, timeoutMs, ...parameters } = options; return this.call('inspectPdf', { file, options: parameters }, { signal, timeoutMs }); }
  listTools() { return this.call('listTools'); }
  getCatalog() { return this.call('getCatalog'); }
  capabilities() { return this.call('capabilities'); }
  cancel() { for (const pending of this.pending.values()) if (['run', 'inspectPdf'].includes(pending.method)) pending.cancel(aborted()); }
  reset(error) { this.initializationFailure?.(error); for (const pending of this.pending.values()) { pending.cleanup(); pending.reject(pending.abortReason || error); } this.pending.clear(); this.port?.close(); this.port = null; this.frame?.remove(); this.frame = null; this.readyPromise = null; this.connection = null; }
  dispose() { if (this.disposed) return; this.disposed = true; this.port?.postMessage({ protocolVersion: PROTOCOL_VERSION, type: 'dispose' }); this.reset(new Pdf4AgentError('DISPOSED', 'The PDF client was disposed.')); }
}
export default Pdf4AgentClient;
