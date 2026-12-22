/* Report actual script completions using a separately bundled Bricks4Agent startup meter. */
import {Progress} from '../lib/ui_components/common/Progress/index.js';
(() => {
  let meter;
  const local = location.protocol === 'file:';
  const entry = local ? ['js/file-assets.js','js/file-engine-assets.js','portable/app.js'] : ['js/app.js'];
  const copy = {
    'zh-TW':['正在載入工具箱','無法載入資源','請確認檔案完整，再重新開啟頁面。'],
    en:['Loading the toolbox','Could not load resource','Check the application files and reopen the page.'],
    ja:['ツールを読み込み中','リソースを読み込めません','ファイルを確認してページを開き直してください。']
  };
  let language = 'zh-TW';
  try { const saved = localStorage.getItem('pdfToolbox.language'); if (Object.hasOwn(copy,saved)) language=saved; } catch {}
  const finished = new Set();
  let active = '', failed = '', ready = false;
  function render() {
    const panel = document.getElementById('startupStatus');
    if (!panel || ready) return;
    const scripts = [...document.querySelectorAll('script[data-boot-resource]')];
    const paths = [...scripts.map(script => script.getAttribute('src')), ...entry];
    const next = active || paths.find(path => !finished.has(path)) || '';
    const label = document.getElementById('startupLabel');
    if (!meter) {
      meter = new Progress({controlOnly:true, max:paths.length});
      meter.element.id='startupProgress';
      meter.element.setAttribute('aria-labelledby','startupLabel');
      meter.mount(document.getElementById('startupMeter'));
    }
    const [loading,error,hint] = copy[language];
    label.textContent = failed ? error + ' · ' + failed + ' — ' + hint :
      loading + ' · ' + finished.size + ' / ' + paths.length + (next ? ' · ' + next.split('/').pop() : '');
    meter.setValue(finished.size); meter.element.hidden = !!failed;
  }
  function complete(path) { finished.add(path); active=''; render(); }
  function fail(path) { failed = path; render(); }
  document.addEventListener('readystatechange', render);
  document.addEventListener('load', event => { if(event.target.matches?.('script[data-boot-resource]')) complete(event.target.getAttribute('src')); },true);
  document.addEventListener('error', event => { if(event.target.matches?.('script[data-boot-resource], script[src="js/entry.js"]')) fail(event.target.getAttribute('src')); },true);
  globalThis.Pdf4AgentStartup = {
    entry, start(path) { active=path; render(); }, complete, fail,
    done() { if (!failed) { ready=true; meter?.destroy(); document.getElementById('startupStatus').hidden=true; } }
  };
})();
