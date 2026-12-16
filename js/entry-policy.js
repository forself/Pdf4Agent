// Apply transport and sensitive-session restrictions before any application code.
(() => {
  const local = location.protocol === 'file:';
  const sensitive = local && new URLSearchParams(location.search).get('sensitive') === '1';
  Object.defineProperty(globalThis,'Pdf4AgentPrivacy',{value:Object.freeze({local,sensitive})});
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = local
    ? "connect-src blob: data:"
    : "script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; font-src 'self' data:";
  if (sensitive) {
    policy.content += "; frame-src 'none'; worker-src blob:; base-uri 'none'; form-action 'none'";
    const root = document.documentElement;
    root.dataset.sensitive = 'true';
    root.dataset.privacyGate = 'pending';
    root.spellcheck = false;
    root.translate = false;
    // Prevent navigation away from the offline workspace. Local exports are
    // explicit downloads of in-memory blobs; links to the home anchor stay local.
    const restrict = event => {
      const target = event.target.closest?.('a[href],area[href]');
      if (!target || ['#','#main'].includes(target.getAttribute('href')) ||
        (target.hasAttribute('download') && target.protocol === 'blob:')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of ['click','auxclick']) document.addEventListener(type,restrict,true);
    const blockInputs = event => {
      if (root.dataset.privacyGate === 'open' && navigator.onLine === false) return;
      if (event.type !== 'drop' && event.target.type !== 'file') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target.type === 'file') event.target.value='';
    };
    for (const type of ['click','change','input','drop']) document.addEventListener(type,blockInputs,true);
    const prepare = node => {
      if (node.matches?.('input,textarea,form')) node.setAttribute('autocomplete','off');
      node.querySelectorAll?.('input,textarea,form').forEach(el=>el.setAttribute('autocomplete','off'));
    };
    new MutationObserver(changes => {
      for (const change of changes) for (const node of change.addedNodes) prepare(node);
    }).observe(root,{childList:true,subtree:true});
  }
  document.head.append(policy);
})();
