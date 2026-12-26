/*! Knowledge4Agent | MIT | 1.1 generation API backed by Model4Agent. */
(() => {
  'use strict';
  const models = globalThis.Model4Agent;
  if (!models) return;
  const current = () => models.active('llm') || models.catalog.find(entry => entry.kind === 'llm');
  globalThis.KnowledgeModel = Object.freeze({
    get name() { return current().name; },
    get size() { return (current().bytes / 1048576).toFixed(1) + ' MiB'; },
    get url() { return current().url; },
    get sha256() { return current().sha256; },
    get ready() { return !!models.active('llm'); },
    get backend() { return models.backend('llm'); },
    load(file,options) { return models.load(file,{...options,kind:'llm'}); },
    generate(payload,options) { return models.generate(payload,options); },
    unload() { models.unload('llm'); }
  });
})();
