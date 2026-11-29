// The document's base policy applies before any script. Add transport-specific
// restrictions before loading application code or accepting a user document.
(() => {
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = location.protocol === 'file:'
    ? "connect-src blob: data:"
    : "script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; font-src 'self' data:";
  document.head.append(policy);
})();
