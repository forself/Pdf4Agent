// Classic scripts can be read from an unpacked directory in standard browsers.
// Hosted copies continue to use native modules and the original service worker.
(async () => {
  function load(path, type) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      if (type) script.type = type;
      script.src = new URL(path, document.baseURI).href;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Unable to load ' + path));
      document.head.append(script);
    });
  }
  try {
    if (location.protocol === 'file:') {
      await load('js/file-assets.js');
      await load('js/file-engine-assets.js');
      await load('portable/app.js');
    } else {
      await load('js/app.js', 'module');
    }
  } catch (error) {
    console.error(error);
    const status = document.getElementById('environment');
    if (status) status.textContent = '無法載入工具箱。請確認 ZIP 已完整解壓縮。';
  }
})();
