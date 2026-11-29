import { createRuntime } from './runtime.js';
import { PROTOCOL_VERSION } from './catalog.js';
import { hostPolicy } from './host-policy.js';
const query = new URLSearchParams(location.hash.slice(1)), nonce = query.get('nonce');
let expectedOrigin, port, runtime, connected = false;
try { const value = new URL(query.get('parentOrigin')); if (['http:', 'https:'].includes(value.protocol) && value.origin === query.get('parentOrigin')) expectedOrigin = value.origin; } catch (_) { /* Invalid direct navigation cannot initialize a host. */ }
const jobs = new Map();
function send(message, transfer = []) { if (!port) return; try { port.postMessage({ protocolVersion: PROTOCOL_VERSION, ...message }, transfer); } catch (_) { /* The caller may have disposed its own iframe. */ } }
function errorValue(error) { return { name: error.name === 'AbortError' ? 'AbortError' : 'Pdf4AgentError', code: String(error.code || 'ENGINE_ERROR'), message: String(error.message || 'PDF operation failed.'), ...(error.details ? { details: error.details } : {}) }; }
function transfers(result) { const values = []; for (const output of result?.outputs || []) { const data = output.bytes instanceof Uint8Array ? output.bytes : new Uint8Array(output.bytes); const copy = data.slice(); output.bytes = copy; values.push(copy.buffer); } return values; }
async function request(message) {
  if (message?.protocolVersion !== PROTOCOL_VERSION) return;
  if (message.type === 'cancel') { jobs.get(message.id)?.abort(); return; }
  if (message.type === 'dispose') { dispose(); return; }
  if (message.type !== 'request' || typeof message.id !== 'string' || message.id.length > 100 || jobs.has(message.id)) return;
  const allowed = ['listTools', 'getCatalog', 'capabilities', 'run', 'inspectPdf'];
  if (!allowed.includes(message.method)) { send({ type: 'error', id: message.id, error: { code: 'PROTOCOL_ERROR', name: 'Pdf4AgentError', message: 'Unknown API method.' } }); return; }
  const controller = new AbortController(); jobs.set(message.id, controller);
  try {
    let result;
    if (message.method === 'run') result = await runtime.run(message.params, { signal: controller.signal, onProgress: value => send({ type: 'progress', id: message.id, value: { ...value, jobId: message.id } }) });
    else if (message.method === 'inspectPdf') result = await runtime.inspectPdf(message.params?.file, { ...(message.params?.options || {}), signal: controller.signal });
    else result = await runtime[message.method]();
    send({ type: 'result', id: message.id, result }, transfers(result));
  } catch (error) { send({ type: 'error', id: message.id, error: errorValue(error) }); }
  finally { jobs.delete(message.id); }
}
function dispose() { for (const controller of jobs.values()) controller.abort(); jobs.clear(); runtime?.dispose(); port?.close(); port = null; }
window.addEventListener('pagehide', dispose);
window.addEventListener('message', event => {
  if (connected || !expectedOrigin || !nonce || event.source !== parent || event.origin !== expectedOrigin || event.data?.type !== 'pdf4agent:init' || event.data?.nonce !== nonce || event.data?.protocolVersion !== PROTOCOL_VERSION || event.ports.length !== 1) return;
  if (hostPolicy.allowedParentOrigins.length && !hostPolicy.allowedParentOrigins.includes(expectedOrigin)) return;
  connected = true; port = event.ports[0]; runtime = createRuntime({ allowNetwork: event.data.allowNetwork === true && hostPolicy.allowProviderNetwork === true }); port.onmessage = event => request(event.data); port.start();
  send({ type: 'connected', nonce, capabilities: runtime.capabilities() });
});
if (expectedOrigin && nonce && parent !== window && (!hostPolicy.allowedParentOrigins.length || hostPolicy.allowedParentOrigins.includes(expectedOrigin))) parent.postMessage({ type: 'pdf4agent:host-ready', nonce, protocolVersion: PROTOCOL_VERSION }, expectedOrigin);
