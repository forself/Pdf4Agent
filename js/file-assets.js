// Each group script is generated from byte-identical distribution files. Load
// groups on demand, then decode individual assets only when an engine asks.
(() => {
  const root = new URL('./', document.baseURI);
  const groups = new Map();
  const entries = new Map();
  const urls = new Map();
  const types = {
    js:'text/javascript', mjs:'text/javascript', wasm:'application/wasm',
    otf:'font/otf', ttf:'font/ttf', gz:'application/gzip', json:'application/json'
  };
  function key(path) {
    const url = new URL(path, root);
    if (url.protocol !== 'file:' || !url.href.startsWith(root.href)) throw Error('Unknown local asset');
    return decodeURIComponent(url.pathname.slice(root.pathname.length));
  }
  function register(group, files) {
    if (!groups.has(group)) throw Error('Unexpected local asset group ' + group);
    for (const [name, content] of Object.entries(files)) entries.set(name, content);
  }
  function load(group) {
    if (!/^[a-z_]+$/.test(group)) return Promise.reject(new Error('Invalid local asset group'));
    if (groups.has(group)) return groups.get(group);
    const task = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('portable/' + group + '.js', root).href;
      script.onload = () => { script.remove(); resolve(); };
      script.onerror = () => { script.remove(); groups.delete(group); reject(new Error('Missing local resources: ' + group)); };
      document.head.append(script);
    });
    groups.set(group, task);
    return task;
  }
  function bytes(path) {
    const name = key(path);
    const encoded = entries.get(name);
    if (encoded === undefined) throw Error('Local resource has not been prepared: ' + name);
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(encoded);
    const binary = atob(encoded);
    const result = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
    return result;
  }
  function url(path) {
    const name = key(path);
    if (!urls.has(name)) {
      const type = types[name.split('.').pop()] || 'application/octet-stream';
      urls.set(name, URL.createObjectURL(new Blob([bytes(name)], {type})));
    }
    return urls.get(name);
  }
  globalThis.Pdf4AgentAssets = Object.freeze({
    prepare: (...groups) => Promise.all(groups.map(load)), register, bytes, url,
    text: path => new TextDecoder().decode(bytes(path))
  });
})();
