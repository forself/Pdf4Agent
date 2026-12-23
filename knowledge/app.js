/* Knowledge4Agent • main UI. All interactive controls are mounted from Bricks4Agent. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const ui = globalThis.KnowledgeBricks;
  const embedded = document.documentElement.hasAttribute('data-pdf4agent');
  const privateSession = location.hash === '#private';
  const wantsLibrary = location.hash === '#library' && !privateSession;
  const knowledge = globalThis.Knowledge4Agent;
  if (!knowledge || !ui) {
    $('scope').textContent = '無法啟動。請解壓縮完整 ZIP 後再開啟 index.html。';
    return;
  }
  let db, busy = false, view = [], hits = false, shown = 0;
  let report = 'status';
  const rowComponents = [], ruleComponents = [];
  const mount = (host, type, options, id) => {
    const parent = typeof host === 'string' ? $(host) : host;
    const instance = new ui[type](options);
    instance.mount(parent);
    instance.element.dataset.bricksMounted = type;
    if (id) instance.element.id = id;
    return instance;
  };
  function button(host, id, label, onClick, variant = 'plain', icon) {
    return mount(host, 'BasicButton', {
      type: 'custom', styleMode: 'stylesheet', variant, customLabel: label, showIcon: !!icon, icon, onClick
    }, id);
  }
  function text(host, id, label, options) {
    const field = mount(host, 'TextInput', {
      size: 'large', autocomplete: 'off', enableSecurity: false, ...options
    });
    field.input.id = id;
    field.input.setAttribute('aria-label', label);
    return field;
  }
  function picker(host, id, accept, multiple, handler) {
    const file = mount(host, 'FileInput', {accept, multiple, onChange(files) {
      const selected = Array.from(files);
      file.clear();
      if (selected.length) handler(selected);
    }}, id);
    file.element.hidden = true;
    return file;
  }
  function dialog(id, onClose) {
    const view = mount(document.body, 'NativeDialog', {
      labelledBy: id + 'Title', content: $(id + 'Panel').content.cloneNode(true), onClose
    }, id);
    if ($(id + 'Exit')) button(id + 'Exit',id + 'Close','關閉', () => view.close(), 'text','close');
    return view;
  }
  const decision = dialog('decision');
  function ask(title, note, yes) {
    $('decisionTitle').textContent = title;
    $('decisionNote').textContent = note;
    const cancel = button('decide', 'cancel', '取消', () => decision.close('no'));
    const agree = button('decide', 'confirm', yes, () => decision.close('yes'), 'primary');
    decision.element.returnValue = '';
    return new Promise(resolve => {
      decision.element.addEventListener('close', () => {
        cancel.destroy();
        agree.destroy();
        resolve(decision.element.returnValue === 'yes');
      }, {once:true});
      decision.showModal();
    });
  }
  function announce(message, error = false, destination = report) {
    const target = $(destination);
    target.dataset.error = String(error);
    target.textContent = message;
  }
  function errorMessage(error) {
    if (error instanceof RangeError) return '資料量超過上限。知識庫最多存放 2,000 份文件與 128 MiB 原始檔。';
    if (error.name === 'QuotaExceededError') return '本機空間不足，請先備份，再移除不需要的文件。';
    if (error.name === 'PasswordException') return 'PDF 有密碼保護，請先解密。';
    return '處理失敗。請確認格式或重新開啟知識庫，並檢查其他分頁的變更。';
  }
  async function run(task, destination = 'status') {
    if (busy || !db) return;
    busy = true;
    report = destination;
    const active = [...document.querySelectorAll('header button:enabled, main button:enabled, dialog[open] button:enabled')];
    active.forEach(el => { el.disabled = true; });
    announce('');
    try { await task(); }
    catch (error) { announce(errorMessage(error), true); }
    finally {
      $('activity').hidden = true;
      active.forEach(el => { el.disabled = false; });
      busy = false;
      report = 'status';
    }
  }
  const strategyList = [
    ['hybrid','混合搜尋','合併全文與向量排名，點選結果即可回到原文。'],
    ['text','全文檢索','輸入原文關鍵字。多個詞以空格分開，會尋找同時包含這些詞的段落。'],
    ['vector','向量搜尋','用字詞權重和內建近義詞尋找相似段落，無須下載模型。']
  ];
  const query = text('querySlot', 'query', '搜尋文件內容', {
    type:'search', maxLength:128, placeholder:'搜尋文件內容，例如「提前解約」'
  });
  query.input.setAttribute('aria-describedby','tip');
  const strategy = mount('method','Dropdown',{
    size:'large', value:'hybrid',
    items:strategyList.map(([value,label]) => ({value,label})),
    onChange(value) {
      $('tip').textContent = strategyList.find(row => row[0] === value)[2];
      if (hits) submit();
    }
  }, 'strategy');
  strategy.selector.setAttribute('aria-label','搜尋方式');
  $('tip').textContent = strategyList[0][2];
  button('go','search','搜尋',submit,'primary','search');
  query.input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) submit();
  });
  query.input.addEventListener('search', () => {
    if (!query.input.value && hits) submit();
  });
  const progress = mount('activity','Progress',{controlOnly:true,max:100,value:0});
  progress.element.setAttribute('aria-label','文件匯入進度');
  const files = picker('tools','files','.pdf,.txt,.md,.markdown',true,add);
  const all = button('tools','all','所有文件',() => run(async () => {
    query.clear();
    await list();
  }), 'text','arrow-back');
  const importFiles = button('tools','add','加入文件',() => files.element.click(), 'primary','add-row');
  const more = button('moreSlot','more','顯示更多',appendRows);
  const choose = button('emptyActions','pick','選擇文件',() => files.element.click(), 'primary','folder');
  const switchLibrary = button('emptyActions','return','查看所有文件',() => all.element.click());
  mount('folder','Icon',{name:'folder', size:42});
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    $('main').focus();
  });
  $('zip').hidden = embedded || location.protocol === 'file:';
  if (embedded) $('licenses').href = '../THIRD_PARTY_NOTICES.md';

  function highlight(element, source, ranges) {
    element.replaceChildren();
    let end = 0;
    for (const [a,b] of ranges) {
      if (a < end || b <= a || b > source.length) continue;
      const mark = document.createElement('mark');
      mark.textContent = source.slice(a,b);
      element.append(source.slice(end,a),mark);
      end = b;
    }
    element.append(source.slice(end));
  }
  function appendRows() {
    const next = Math.min(shown + 30, view.length);
    for (; shown < next; shown++) {
      const item = view[shown];
      const row = document.createElement('div');
      row.className = 'row';
      const title = hits ? item.title + ' · 第 ' + item.page + ' 頁' : item.title;
      const description = hits ? item.snippet : item.pages + ' 頁　' + new Date(item.created).toLocaleDateString('zh-TW');
      const snippet = hits ? document.createElement('p') : null;
      const card = mount(row,'FeatureCard',{
        title, description:hits ? '' : description, trailing:snippet, styleMode:'stylesheet', elevated:false,
        onClick:() => openPage(item.id, item.page || 1, item.ranges || [])
      });
      rowComponents.push(card);
      card.element.dataset.result = item.id;
      if (hits) {
        const ranges = item.terms.map(term => {
          const start = description.indexOf(term);
          return [start,start + term.length];
        }).filter(([a]) => a >= 0).sort(([a],[b]) => a - b);
        card.element.dataset.snippet = '';
        highlight(snippet,description,ranges);
      } else {
        const remove = button(row,null,'移除',() => run(async () => {
          if (!await ask('移除文件？','將從這個知識庫移除「' + item.title + '」及其索引。','移除文件')) return;
          await db.remove(item.id);
          await list();
          announce('已移除文件。');
        }), 'text');
        remove.element.classList.add('petition');
        remove.element.dataset.remove = item.id;
        remove.element.setAttribute('aria-label','移除 ' + item.title);
        rowComponents.push(remove);
      }
      $('results').append(row);
    }
    more.element.hidden = shown >= view.length;
  }
  function display(items, searching) {
    rowComponents.splice(0).forEach(instance => instance.destroy());
    $('results').replaceChildren();
    hits = searching;
    view = items;
    shown = 0;
    const empty = !items.length;
    $('heading').textContent = hits ? '搜尋結果' : '所有文件';
    $('count').setAttribute('aria-live','polite');
    $('count').textContent = hits ? (items.length === 50 ? '前 50 筆' : items.length + ' 筆') :
      items.length + ' 份 · ' + items.reduce((sum,row) => sum + row.pages,0) + ' 頁';
    $('empty').hidden = !empty;
    $('emptyTitle').textContent = hits ? '找不到相符的段落' : '把文件拖到這裡';
    $('emptyNote').textContent = hits ? '試試其他關鍵字，或改用混合搜尋。' :
      '可一次加入多份 PDF、TXT 或 Markdown 文件。\n掃描檔請先用 Pdf4Agent 做 OCR 文字辨識。';
    all.element.hidden = !hits || empty;
    importFiles.element.hidden = empty && !hits;
    choose.element.hidden = hits;
    switchLibrary.element.hidden = !hits;
    appendRows();
  }
  async function list() { display(await db.list(),false); }
  function submit() {
    run(async () => {
      const search = query.input.value.trim();
      if (!search) return list();
      announce('正在搜尋文件…');
      const results = await db.search(search,{mode:strategy.getValue(),limit:50});
      display(results,true);
      announce('');
    });
  }
  document.addEventListener('dragover',event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (!document.querySelector('dialog[open]')) document.body.dataset.drag = 'true';
  });
  document.addEventListener('dragleave',event => {
    if (!event.relatedTarget) delete document.body.dataset.drag;
  });
  document.addEventListener('drop',event => {
    event.preventDefault();
    delete document.body.dataset.drag;
    if (!document.querySelector('dialog[open]')) add(Array.from(event.dataTransfer.files));
  });

  // Load the same fixed, digest-pinned asset on file:// and HTTPS. The PDF
  // receives its own short-lived worker; no URL or filename comes from the PDF.
  let engine;
  function loadPDF() {
    if (engine) return engine;
    engine = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = embedded ? '../portable/pdfjs.js' : 'vendor/pdfjs.js';
      if (location.protocol !== 'file:') script.integrity = 'sha256-nWvBkNKkWPrUh6faRrabhit2OudQE0x8BaLP8d5uOGM=';
      const release = () => { script.remove(); delete globalThis.Pdf4AgentAssets; };
      let entries;
      globalThis.Pdf4AgentAssets = Object.freeze({
        register(group, assets) {
          if (document.currentScript === script && group === 'pdfjs') entries = assets;
        }
      });
      script.onerror = () => { release(); reject(Error('PDF assets')); };
      script.onload = () => {
        release();
        if (!entries) return reject(Error('Missing PDF assets'));
        const bytes = key => {
          const encoded = entries[key];
          if (!encoded) throw Error('Unknown asset');
          return Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) :
            Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
        };
        const url = key => URL.createObjectURL(new Blob([bytes(key)],{type:'text/javascript'}));
        const main = url('vendor/pdfjs/pdf.mjs');
        import(main).then(library => {
          library.GlobalWorkerOptions.workerSrc = url('vendor/pdfjs/pdf.worker.mjs');
          resolve({library,classic:url('portable/pdf.worker.classic.js'),bytes});
        }).catch(reject).finally(() => URL.revokeObjectURL(main));
      };
      document.head.append(script);
    }).catch(error => { engine = null; throw error; });
    return engine;
  }
  async function withPDF(source, work) {
    const {library,classic,bytes} = await loadPDF();
    const port = new Worker(classic);
    const worker = new library.PDFWorker({port});
    let job;
    try {
      job = library.getDocument({
        data:source.slice(), worker, useWorkerFetch:false, useSystemFonts:false, isEvalSupported:false,
        CMapReaderFactory:class {
          async fetch({name}) { return {cMapData:bytes('vendor/pdfjs/cmaps/' + name + '.bcmap'),isCompressed:true}; }
        },
        StandardFontDataFactory:class {
          async fetch({filename}) { return bytes('vendor/pdfjs/standard_fonts/' + filename); }
        },
        WasmFactory:class {
          async fetch({filename}) { return bytes('vendor/pdfjs/wasm/' + filename); }
        }
      });
      return await work(await job.promise,library);
    } finally {
      try { await job?.destroy(); }
      finally { worker.destroy(); port.terminate(); }
    }
  }
  async function pageText(page) {
    const {items} = await page.getTextContent();
    let text = '';
    const runs = [];
    for (const item of items) {
      if (typeof item.str !== 'string') continue;
      const start = text.length;
      text += item.str;
      if (item.str) runs.push({start,end:text.length,item});
      if (item.hasEOL) text += '\n';
    }
    return {text,runs};
  }
  function add(batch) {
    if (!batch.length) return;
    run(async () => {
      const errors = [];
      let imported = 0;
      $('activity').hidden = false;
      for (const [index,file] of batch.entries()) {
        const title = file.name;
        const update = (step = '',fraction = 0) => {
          announce('匯入 ' + (index + 1) + ' / ' + batch.length + '　' + title + '　' + step);
          progress.setValue(100 * (index + fraction) / batch.length);
        };
        update();
        try {
          const pdf = /\.pdf$/i.test(title), markdown = /\.(md|markdown)$/i.test(title);
          if (!pdf && !markdown && !/\.txt$/i.test(title)) {
            errors.push(title + '　僅支援 PDF、TXT 與 Markdown。');
            continue;
          }
          if (file.size > knowledge.limits.originals) throw RangeError();
          const bytes = new Uint8Array(await file.arrayBuffer());
          const type = pdf ? 'application/pdf' : markdown ? 'text/markdown' : 'text/plain';
          if (pdf && !engine) update('載入本機 PDF 工具…');
          const pages = pdf ? await withPDF(bytes,async doc => {
            const pages = [];
            if (doc.numPages > knowledge.limits.pages) throw RangeError();
            let chars = 0;
            for (let p = 1; p <= doc.numPages; p++) {
              update('第 ' + p + ' / ' + doc.numPages + ' 頁', (p - 1) / doc.numPages);
              const page = await doc.getPage(p);
              const {text} = await pageText(page);
              chars += text.length;
              if (chars > knowledge.limits.text) throw RangeError();
              pages.push(text);
              page.cleanup();
            }
            return pages;
          }) : new TextDecoder('utf-8',{fatal:true}).decode(bytes).split('\f');
          if (!pages.some(s => s.trim())) {
            errors.push(title + (pdf ? '　找不到文字，請先用 Pdf4Agent 做 OCR。' : '　沒有文字。'));
            continue;
          }
          await db.add({title,type,pages,bytes});
          imported++;
          update('完成',1);
        } catch (error) {
          const reason = error.name === 'TypeError' && !/\.pdf$/i.test(title) ? '請確認文字檔為 UTF-8 編碼。' : errorMessage(error);
          errors.push(title + '　' + reason);
        }
      }
      query.clear();
      await list();
      announce(['已加入 ' + imported + ' 份文件。',...errors].join('\n'), errors.length > 0);
    });
  }

  // Highlight native PDF text runs on the raster, with the exact original
  // substring separately exposed as selectable, accessible text.
  async function renderPaper(item, number, ranges, epoch) {
    await withPDF(item.bytes, async (pdf, library) => {
      if (epoch !== readingEpoch) return;
      const page = await pdf.getPage(number);
      const dims = page.getViewport({scale:1});
      const scale = Math.min(2, 2200 / Math.max(dims.width,dims.height));
      const viewport = page.getViewport({scale});
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      await page.render({canvasContext:ctx,viewport}).promise;
      if (epoch !== readingEpoch) return;
      if (ranges.length) {
        const {runs,text} = await pageText(page);
        ctx.save();
        ctx.globalAlpha = .45;
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--cl-amber-300');
        if (text === item.pages[number-1]) for (const {start,end,item:run} of runs) {
          const [a,b,c,d,x,y] = library.Util.transform(viewport.transform,run.transform);
          for (const [first,last] of ranges) {
            if (first >= end || last <= start) continue;
            const h = Math.hypot(c,d);
            const unit = viewport.scale * run.width / (end - start);
            ctx.save();
            ctx.translate(x,y);
            ctx.rotate(Math.atan2(b,a));
            const l = Math.max(first,start), r = Math.min(last,end);
            ctx.fillRect((l-start)*unit,-h*.87,(r-l)*unit,h*1.12);
            ctx.restore();
          }
        }
        ctx.restore();
      }
      if (epoch !== readingEpoch) return;
      const paper = $('paper');
      paper.width = canvas.width;
      paper.height = canvas.height;
      paper.getContext('2d').drawImage(canvas,0,0);
      paper.hidden = false;
    });
  }
  let readingEpoch = 0, current;
  const reader = dialog('reader', () => {
    readingEpoch++;
    current = undefined;
    $('paper').hidden = true;
    $('paper').width = 0;
    $('readerTitle').textContent = $('excerpt').textContent = '';
  });
  const prev = button('pages','prev','上一頁',() => move(-1),'plain','chevron-left');
  $('pages').prepend(prev.element);
  const next = button('pages','next','下一頁',() => move(1),'plain','arrow-forward');
  function openPage(id, page, ranges) {
    run(async () => {
      const item = await db.get(id);
      if (!item) {
        await list();
        return announce('這份文件已從其他分頁移除。');
      }
      current = {item,page,focus:page,ranges};
      $('readerTitle').textContent = item.title;
      reader.showModal();
      move(0);
    });
  }
  async function move(direction) {
    if (!current) return;
    const epoch = ++readingEpoch;
    const page = current.page = Math.min(current.item.pages.length, Math.max(1,current.page + direction));
    const {item,focus} = current;
    const ranges = page === focus ? current.ranges : [];
    prev.element.disabled = page <= 1;
    next.element.disabled = page >= item.pages.length;
    $('number').textContent = '第 ' + page + ' / ' + item.pages.length + ' 頁';
    $('paper').hidden = true;
    $('reviewSlot').hidden = !item.pages[page-1].trim();
    const excerpt = $('excerpt');
    highlight(excerpt,item.pages[page-1] || '這一頁沒有可擷取的文字。',ranges);
    reader.element.scrollTop = 0;
    const mark = excerpt.querySelector('mark');
    excerpt.scrollTop = mark ? mark.offsetTop - excerpt.offsetTop - 32 : 0;
    $('reading').textContent = '';
    if (item.bytes && item.type === 'application/pdf') {
      $('reading').textContent = '正在繪製原始頁面…';
      try {
        await renderPaper(item,page,ranges,epoch);
        if (epoch !== readingEpoch) return;
        $('reading').textContent = '';
        excerpt.scrollTop = mark ? mark.offsetTop - excerpt.offsetTop - 32 : 0;
      } catch {
        if (epoch === readingEpoch) $('reading').textContent = '暫時無法顯示原始頁面，以下是已收錄的文字。';
      }
    }
  }


  const fromText = '辨識錯字', toText = '正確文字';
  const words = dialog('words', clearWords);
  button('reviewSlot','proof','用 OCR 詞庫試校正這一頁',() => run(async () => {
    const original = current?.item.pages[current.page - 1];
    if (!original) return;
    await renderWords();
    sample.setValue(original);
    $('corrected').textContent = await db.correct(original);
    words.showModal();
  }), 'text');
  const from = text('source','from',fromText,{maxLength:128});
  const to = text('target','to',toText,{maxLength:128});
  const sample = mount('sampleSlot','TextArea',{sizing:'fixed',sizingToggle:false,rows:3});
  sample.textarea.id = 'sample';
  function clearWords() {
    from.clear(); to.clear(); sample.clear();
    ruleComponents.splice(0).forEach(instance => instance.destroy());
    $('rules').replaceChildren();
    $('corrected').textContent = $('wordsStatus').textContent = '';
  }
  async function renderWords() {
    const terms = await db.corrections();
    ruleComponents.splice(0).forEach(instance => instance.destroy());
    $('rules').replaceChildren();
    $('rulesNote').textContent = '已確認 ' + terms.length + ' 個詞條。' +
      (db.persistent ? '詞條會保留在此瀏覽器。' : '關閉分頁後詞條會消失。') +
      '套用前請核對結果，原始文件不會被改寫。';
    for (const rule of terms) {
      const row = document.createElement('div');
      row.className = 'row term';
      const pair = document.createElement('span');
      pair.textContent = rule.from + ' → ' + rule.to;
      row.append(pair);
      const forget = button(row,null,'移除',() => run(async () => {
        await db.forget(rule.from);
        $('corrected').textContent = '';
        await renderWords();
        announce('已移除詞條。');
      }, 'wordsStatus'),'text');
      forget.element.setAttribute('aria-label','移除詞條 ' + rule.from);
      forget.element.dataset.forget = rule.from;
      ruleComponents.push(forget);
      $('rules').append(row);
    }
  }
  button('nav','dictionary','OCR 詞庫',() => run(async () => {
    await renderWords();
    words.showModal();
    from.input.focus();
  }));
  button('learnSlot','learn','確認並記住',() => run(async () => {
    const wrong = from.input.value.trim(), right = to.input.value.trim();
    if (!wrong || !right || wrong === right) return announce('請填入兩個不同的詞。',true);
    await db.learn(wrong,right);
    from.clear();
    to.clear();
    $('corrected').textContent = '';
    await renderWords();
    announce('已記住「' + wrong + '」應改為「' + right + '」。');
  }, 'wordsStatus'),'primary','check');
  button('applySlot','apply','試用詞庫',() => run(async () => {
    if (!sample.textarea.value.trim()) return announce('請先貼上文字。',true);
    $('corrected').textContent = await db.correct(sample.textarea.value);
  },'wordsStatus'));
  sample.textarea.addEventListener('input',() => { $('corrected').textContent = ''; });

  const transfer = dialog('transfer', () => {
    password.clear();
    $('transferStatus').textContent = '';
  });
  const password = text('keySlot','password','備份密碼',{type:'password',autocomplete:'new-password',maxLength:4096});
  button('nav','backups','備份與還原',() => transfer.showModal());
  button('transferActions','export','匯出備份',() => run(async () => {
    const pass = password.input.value;
    announce('正在整理文件與詞庫…');
    const bytes = await db.backup(pass);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    link.download = 'Knowledge4Agent-' + new Date().toISOString().slice(0,10) + '.p4adb';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    announce(pass ? '已建立加密備份。' : '已建立未加密備份，請妥善保管。');
  },'transferStatus'),'primary','download');
  const restore = picker('transferActions','restore','.p4adb',false,([file]) => run(async () => {
    if (file.size > knowledge.limits.backup) throw RangeError();
    const pass = password.input.value;
    if (!await ask('還原知識庫？', '「' + file.name + '」會取代' +
      (db.persistent ? '本機知識庫' : '暫存區') + '的所有文件與詞條。若要保留原有內容，請先匯出備份。','還原並取代')) return;
    announce('正在檢查備份…');
    try { await db.restore(new Uint8Array(await file.arrayBuffer()),pass); }
    catch (error) {
      if (error.name === 'QuotaExceededError') throw error;
      return announce('還原失敗，原有資料未被取代。請檢查密碼、備份內容或其他分頁是否變更資料。',true);
    }
    clearWords();
    query.clear();
    await list();
    transfer.close();
    announce('已還原知識庫。',false,'status');
  },'transferStatus'));
  button('transferActions','import','選擇備份還原',() => restore.element.click(),'plain','upload');

  let mode;
  async function open(persistent) {
    const next = await knowledge.open({persistent:!!persistent && !privateSession});
    if (db && persistent && !next.persistent) {
      next.close();
      announce('瀏覽器不允許本機儲存，現有暫存資料已保留。',true);
      return;
    }
    db?.close();
    db = next;
    query.clear();
    clearWords();
    if (mode) mode.destroy();
    const message = db.persistent ? '切換到暫存區' : '開啟本機知識庫';
    if (privateSession) {
      mode = button('modeSlot','mode','僅暫存於分頁',null,'plain','lock');
      mode.element.disabled = true;
    } else mode = button('modeSlot','mode',message, () => run(async () => {
      const persistent = !db.persistent;
      const ok = persistent ?
        await ask('開啟本機知識庫？',
          '新加入的文件和詞條將以未加密形式留在此瀏覽器。暫存區會清空，若要移入資料，請先匯出備份，再於本機知識庫還原。','開啟本機知識庫') :
        await ask('切換到暫存區？','原有本機資料會保留。之後加入的內容只放在這個分頁，關閉後即消失。','切換到暫存區');
      if (ok) await open(persistent);
    }), 'secondary', db.persistent ? 'lock' : 'folder');
    $('scope').textContent = privateSession ? '敏感文件模式。此分頁不會讀寫本機知識庫，關閉後清空。' :
      db.persistent ? '本機知識庫 · 目前自動儲存於此瀏覽器。清除網站資料前請先備份。' :
      persistent ? '無法使用本機儲存，目前僅暫存。關閉分頁前請先備份。' :
      '暫存區 · 關閉分頁後清空。要長期保留文件，請先開啟本機知識庫。';
    $('scope').toggleAttribute('data-warning',persistent && !db.persistent);
    if (!privateSession) {
      try { history.replaceState(null,'',location.pathname + location.search + (db.persistent ? '#library' : '')); }
      catch { /* Some browsers restrict replacement of file URLs. */ }
    }
    await list();
    document.body.dataset.storage = db.persistent ? 'library' : 'memory';
    document.body.dataset.ready = 'true';
  }

  open(wantsLibrary).catch(error => announce(errorMessage(error),true));
})();
