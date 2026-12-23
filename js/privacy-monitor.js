// Observe this document only. The CSP remains the enforcement boundary.
// An extension, earlier script, or system proxy may bypass or change page code.
(() => {
  'use strict';
  const pins = globalThis.Pdf4AgentPins;
  const root = new URL('./', location.href);
  const local = location.protocol === 'file:';
  const paths = new Set(pins?.paths);
  const lazy = new Set(pins?.engines);
  const boot = new Set(pins?.boot);
  const imports = new Set(pins?.imports);
  const seen = new WeakSet(), loaded = new Set();
  const events = [];
  let scripts = 0, connections = 0;
  let supported = !!(paths.size && boot.size && pins?.hashes);
  function snapshot() {
    return {scripts, connections, supported, events:events.map(event => ({...event}))};
  }
  Object.defineProperty(globalThis, 'Pdf4AgentMonitor', {value:Object.freeze({snapshot})});

  // A single request can produce several observations (DOM, CSP, timing).
  // Count warning signals, not transfers. Don't retain even partial URLs.
  function warn(type, kind) {
    const time = Date.now();
    if (events.some(e => e.type === type && e.kind === kind && time >= e.time && time - e.time < 100)) return;
    if (type === 'script') scripts++;
    else connections++;
    events.push({type,kind,time});
    if (events.length > 48) events.shift();
    window.dispatchEvent(new Event('pdf4agent-privacy'));
  }

  // Compare the complete URL with a packaged resource, including the install
  // directory (critical on shared hosts and opaque file: origins). Bricks
  // versioned imports are exact matches from the shipped source files.
  function allowed(raw, usage) {
    try {
      const url = new URL(raw, document.baseURI);
      if (url.protocol === 'blob:' || url.protocol === 'data:') return usage === 'asset';
      if (!url.href.startsWith(root.href) || url.href.includes('#')) return false;
      const encoded = url.pathname.slice(root.pathname.length);
      const path = decodeURIComponent(encoded);
      if (!paths.has(path)) return false;
      if (encoded !== path && encoded !== path.split('/').map(encodeURIComponent).join('/')) return false;
      if (url.href.includes('?')) {
        if (!local && usage === 'module' && imports.has(path + url.search)) return true;
        if (usage === 'asset' && !local && /^\?release=[a-f0-9]{64}$/.test(url.search)) return true;
        return path === 'sw.js' && !local && /^\?v=[a-f0-9]{20}$/.test(url.search);
      }
      if (usage === 'asset') return true;
      if (boot.has(path)) return true;
      if (!Object.hasOwn(pins.hashes, path) || !/\.m?js$/.test(path)) return false;
      if (usage === 'module') return true;
      // Only runtime entry points and lazy engines need standalone script tags.
      return lazy.has(path) || path==='portable/app.js' || (local && path.startsWith('portable/')) ||
        path === 'vendor/scan/docaligner.js' || path === 'vendor/scan/palm.js' ||
        path === 'lib/ui_components/vendor/html2canvas/html2canvas.min.js' ||
        /^js\/(app|file-assets|file-engine-assets|office-(lite|full)|ocr-(settings|runtime)|pdf-ocr|pdf-handwriting|handwriting-(pack-info|preprocess|worker|correction(-data)?)|glm-(pack(-info)?|worker))\.js$/.test(path);
    } catch { return false; }
  }

  function inspect(script) {
    if (seen.has(script)) return;
    seen.add(script);
    const src = script.getAttribute('src') || script.getAttribute('href');
    if (!src) return warn('script','inline');
    if (!allowed(src, 'tag')) return warn('script', /^blob:/i.test(src) ? 'blob' : 'source');
    const path = new URL(src, document.baseURI).pathname.slice(root.pathname.length);
    if (boot.has(path)) {
      if (loaded.has(path)) warn('script','duplicate');
      loaded.add(path);
    }
  }
  function scan(node) {
    if (node.localName === 'script') inspect(node);
    if (node.firstElementChild) node.querySelectorAll('script').forEach(inspect);
  }
  try {
    // Check both sides of each mutation, including a node removed synchronously
    // by its own code. A timing entry can also survive removal before startup.
    new MutationObserver(records => {
      for (const record of records) {
        const target = record.type === 'characterData' ? record.target.parentElement : record.target;
        if (target?.localName === 'script') warn('script','changed');
        if (record.type === 'childList') {
          record.addedNodes.forEach(scan);
          record.removedNodes.forEach(scan);
        }
      }
    }).observe(document, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['src','href','type']});
    scan(document);
  } catch { supported = false; }

  document.addEventListener('securitypolicyviolation', event => {
    const rule = event.effectiveDirective;
    if (/^(script-src|worker-src|object-src)/.test(rule)) warn('script','policy');
    else if (/^(connect-src|frame-src|img-src|font-src|media-src|base-uri|form-action|manifest-src|default-src)$/.test(rule) ||
      (rule === 'style-src-elem' && event.blockedURI !== 'inline')) warn('connection','policy');
  }, true);

  function timed(entry) {
    const script = entry.initiatorType === 'script';
    // Local PDF.js and Tesseract use blob module imports from embedded assets.
    // A blob script *tag* is always flagged independently by the DOM observer.
    if (script && local && entry.name.startsWith('blob:')) return;
    if (!allowed(entry.name, script ? 'module' : 'asset')) {
      if (script) warn('script','source');
      else warn('connection','resource');
    }
  }
  try {
    new PerformanceObserver(list => list.getEntries().forEach(timed)).observe({entryTypes:['resource']});
    performance.getEntriesByType('resource').forEach(timed);
  } catch { supported = false; }

  // Timing entries don't show methods or requests rejected before transfer.
  // Observe common page APIs without reading payloads or altering results.
  function request(kind, raw, method = 'GET') {
    if (typeof method !== 'string' || !/^GET$/i.test(method) || !allowed(raw, 'asset')) warn('connection',kind);
  }
  function observe(host, key, check, constructor = false) {
    if (!host || typeof host[key] !== 'function') return;
    const watch = args => { try { check(...args); } catch { warn('connection','resource'); } };
    const handler = constructor ? {
      construct(target,args,newTarget) {
        watch(args);
        return Reflect.construct(target,args,newTarget);
      }
    } : {
      apply(target,receiver,args) {
        watch(args);
        return Reflect.apply(target,receiver,args);
      }
    };
    try { host[key] = new Proxy(host[key],handler); }
    catch { supported = false; }
  }
  observe(window,'fetch',(input,init) => {
    if (input instanceof Request) request('fetch',input.url,init?.method ?? input.method);
    else request('fetch',input,init?.method);
  });
  observe(globalThis.XMLHttpRequest?.prototype,'open',(method,url) => request('xhr',url,method));
  observe(globalThis.Navigator?.prototype,'sendBeacon',() => warn('connection','beacon'));
  observe(window,'WebSocket',() => warn('connection','socket'),true);
  observe(window,'EventSource',() => warn('connection','stream'),true);
  for (const key of ['Worker','SharedWorker']) {
    observe(window,key,url => {
      // File-mode OCR, encryption, and PDF.js construct dedicated blob workers.
      if (key === 'Worker' && local && new URL(url, document.baseURI).protocol === 'blob:') return;
      if (!allowed(url,'module')) warn('script','worker');
    },true);
  }
})();
