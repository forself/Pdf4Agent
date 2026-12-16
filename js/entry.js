// file: uses classic scripts from the extracted folder; HTTP(S) uses native modules.
(async () => {
  const startup = globalThis.Pdf4AgentStartup;
  if (location.protocol==='file:' && new URLSearchParams(location.search).get('sensitive')==='1' &&
      !globalThis.Pdf4AgentPrivacy?.sensitive) {
    startup.fail('js/entry-policy.js');
    return;
  }
  for (const path of startup.entry) {
    startup.start(path);
    try {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        if (location.protocol !== 'file:') script.type = 'module';
        script.src = new URL(path, document.baseURI).href;
        script.onload = resolve;
        script.onerror = () => reject(new Error('Unable to load ' + path));
        document.head.append(script);
      });
      startup.complete(path);
    } catch (error) { console.error(error); startup.fail(path); return; }
  }
  startup.done();
})();
