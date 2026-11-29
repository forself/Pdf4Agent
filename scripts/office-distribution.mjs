/** Native runtime redistribution awaits complete upstream relinking provenance.
 * This delivery loads those bytes directly from the original provider instead. */
const privateRuntime=new Set(['soffice.js','soffice.wasm','soffice.data','soffice.data.js.metadata']);
export function excludedOfficeRuntime(relative){const name=String(relative).replaceAll('\\','/');return name.startsWith('vendor/office-full/')&&privateRuntime.has(name.slice('vendor/office-full/'.length));}
