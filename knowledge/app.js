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
    category.setDisabled(true);
    strategy.setDisabled(true);
    const active = [...document.querySelectorAll('header button:enabled, main button:enabled, dialog[open] button:enabled')];
    active.forEach(el => { el.disabled = true; });
    announce('');
    try { await task(); }
    catch (error) { announce(errorMessage(error), true); }
    finally {
      $('activity').hidden = true;
      active.forEach(el => { el.disabled = false; });
      category.setDisabled(false);
      strategy.setDisabled(false);
      busy = false;
      report = 'status';
    }
  }
  const strategyList = [
    ['hybrid','混合搜尋',$('tip').textContent],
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
  const types = new Map();
  const category = mount('categorySlot','Dropdown',{
    size:'large', items:[], onChange:() => submit()
  },'category');
  category.selector.setAttribute('aria-label','依自動分類篩選文件');
  const filter = () => category.getValue() || '*';
  const filteredIds = () => filter() === '*' ? undefined :
    [...types].filter(([,type]) => type.category === filter()).map(([id]) => id);
  async function classify() {
    const selected = filter();
    const counts = new Map();
    const assignments = await db.classify();
    types.clear();
    for (const assignment of assignments) {
      types.set(assignment.id,assignment);
      counts.set(assignment.category, (counts.get(assignment.category) || 0) + 1);
    }
    const ordered = [...counts].sort(([,a],[,b]) => b - a);
    category.setItems([{value:'*',label:'全部分類（' + types.size + '）'},
      ...ordered.map(([value,count]) => ({value,label:value + '（' + count + '）'}))]);
    category.setValue(counts.has(selected) ? selected : '*');
    $('categorySlot').hidden = !types.size;
  }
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
    category.setValue('*');
    await list();
  }), 'text','arrow-back');
  const importFiles = button('tools','add','加入文件',() => files.element.click(), 'primary','add-row');
  const more = button('moreSlot','more','顯示更多',appendRows);
  const choose = button('emptyActions','pick','選擇文件',() => files.element.click(), 'primary','folder');
  const switchLibrary = button('emptyActions','return','查看所有文件',() => all.element.click());
  mount('folder','Icon',{name:'folder', size:parseFloat(getComputedStyle($('folder')).getPropertyValue('--folder-size'))});
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    $('main').focus();
  });
  $('zip').hidden = privateSession || embedded || location.protocol === 'file:';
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
  function rowAction(host, item, data, label, handler, warning = false) {
    const action = button(host,null,label,handler,'text');
    if (warning) action.element.classList.add('petition');
    action.element.dataset[data] = item.id;
    action.element.setAttribute('aria-label',label + ' · ' + item.title);
    rowComponents.push(action);
  }
  function appendRows() {
    const next = Math.min(shown + 30, view.length);
    for (; shown < next; shown++) {
      const item = view[shown];
      const row = document.createElement('div');
      row.className = 'row document';
      const title = hits ? item.title + ' · 第 ' + item.page + ' 頁' : item.title;
      const description = hits ? item.snippet : item.pages + ' 頁　' + new Date(item.created).toLocaleDateString('zh-TW');
      const detail = document.createElement('div');
      detail.className = 'metadata';
      const type = types.get(item.id);
      const label = document.createElement('strong');
      label.textContent = label.dataset.category = type?.category || '未分類';
      if (type?.terms.length) label.title = '分類依據　' + type.terms.join('、');
      const snippet = document.createElement('p');
      detail.append(label, snippet);
      const card = mount(row,'FeatureCard',{
        title, trailing:detail, styleMode:'stylesheet', elevated:false,
        onClick:() => openPage(item.id, item.page || 1, item.ranges || [])
      });
      rowComponents.push(card);
      card.element.dataset.result = item.id;
      const actions = document.createElement('div');
      actions.className = 'document-actions';
      row.append(actions);
      rowAction(actions,item,'ask','提問',() => openQA(item));
      if (types.size > 1) rowAction(actions,item,'similar','相似文件',() => openRelated(item));
      if (hits) {
        const ranges = item.terms.map(term => {
          const start = description.indexOf(term);
          return [start,start + term.length];
        }).filter(([a]) => a >= 0).sort(([a],[b]) => a - b);
        card.element.dataset.snippet = '';
        highlight(snippet,description,ranges);
      } else {
        snippet.textContent = description;
        rowAction(actions,item,'remove','移除',() => run(async () => {
          if (!await ask('移除文件？','將從這個知識庫移除「' + item.title + '」及其索引。','移除文件')) return;
          await db.remove(item.id);
          releaseModel();
          await list();
          announce('已移除文件。');
        }), true);
      }
      $('results').append(row);
    }
    more.element.hidden = shown >= view.length;
  }
  const emptyHelp = $('emptyNote').textContent;
  function display(items, searching) {
    rowComponents.splice(0).forEach(instance => instance.destroy());
    $('results').replaceChildren();
    hits = searching;
    view = items;
    shown = 0;
    const empty = !items.length;
    $('heading').textContent = hits ? '搜尋結果' : filter() === '*' ? '所有文件' : filter();
    $('count').setAttribute('aria-live','polite');
    $('count').textContent = hits ? (items.length === 50 ? '前 50 筆' : items.length + ' 筆') :
      items.length + ' 份 · ' + items.reduce((sum,row) => sum + row.pages,0) + ' 頁';
    $('empty').hidden = !empty;
    $('emptyTitle').textContent = hits ? '找不到相符的段落' : '把文件拖到這裡';
    $('emptyNote').textContent = hits ? (filter() !== '*' ? '試試其他關鍵字，或改選全部分類。' : '試試其他關鍵字，或改用混合搜尋。') :
      emptyHelp;
    all.element.hidden = !hits || empty;
    importFiles.element.hidden = empty && !hits;
    choose.element.hidden = hits;
    switchLibrary.element.hidden = !hits;
    appendRows();
  }
  async function list() {
    await classify();
    const ids = filteredIds();
    const items = await db.list();
    if (!ids) return display(items,false);
    const selected = new Set(ids);
    display(items.filter(item => selected.has(item.id)),false);
  }
  function submit() {
    run(async () => {
      const search = query.input.value.trim();
      if (!search) return list();
      announce('正在搜尋文件…');
      await classify();
      const results = await db.search(search,{mode:strategy.getValue(),limit:50,ids:filteredIds()});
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
      category.setValue('*');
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
        if (qa.element.open) qa.close();
        if (related.element.open) related.close();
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


  // A single source format for similarity matches and RAG evidence. The only
  // destinations are documents and offsets supplied by the local index.
  const matchCards = [], sourceCards = [];
  const destroyCards = cards => cards.splice(0).forEach(card => card.destroy());
  function sourceCard(host, data, line, note) {
    const excerpt = document.createElement('p');
    excerpt.dir = 'auto';
    excerpt.textContent = data.snippet;
    const card = mount(host,'FeatureCard',{
      title:line + '　' + data.title + ' · 第 ' + data.page + ' 頁',
      description:note, trailing:excerpt, styleMode:'stylesheet', elevated:false,
      onClick:() => openPage(data.id, data.page, data.ranges || [])
    });
    card.element.dataset.snippet = '';
    return card;
  }
  let matchEpoch = 0;
  const related = dialog('related',() => {
    matchEpoch++;
    destroyCards(matchCards);
    $('relatedSource').textContent = $('relatedStatus').textContent = '';
  });
  async function openRelated(item) {
    if (busy || related.element.open) return;
    const epoch = ++matchEpoch;
    $('relatedSource').textContent = '比對「' + item.title + '」與其他文件';
    announce('正在比對文字…',false,'relatedStatus');
    related.showModal();
    related.element.scrollTop = 0;
    try {
      const matches = await db.related(item.id,{limit:10});
      if (epoch !== matchEpoch || !related.element.open) return;
      announce(matches.length ? '依文字相似度排序，最多顯示 10 份。文字相同的檔案仍可能有不同圖片或排版。' :
        '沒有找到足夠相似的文件。',false,'relatedStatus');
      for (const match of matches) {
        const identical = match.kind === 'identical';
        const line = identical ? '文字相同 · 100%' : '相似度 ' + Math.min(99.9,Math.round(match.score * 1000) / 10) + '%';
        const note = match.terms.length ? '共同詞彙　' + match.terms.slice(0,6).join('、') : '';
        const card = sourceCard('matches',match,line,note);
        Object.assign(card.element.dataset,{related:match.id,kind:match.kind,score:String(match.score)});
        matchCards.push(card);
      }
    } catch {
      if (epoch === matchEpoch) announce('無法比對，請檢查文件是否仍在知識庫。',true,'relatedStatus');
    }
  }

  // The pack stays in RAM. Never load or download a model on first visit.
  const models = globalThis.Model4Agent;
  const retrieval = globalThis.Model4AgentRetrieval;
  let link, enteringPrivate = false;
  // Latch privacy at startup. Changing or removing the hash cannot unlock an
  // already private tab. Stop any pending preview before entering private mode.
  const localOnly = () => privateSession || enteringPrivate || location.hash === '#private';
  const external = () => !localOnly() && !!link?.remote;
  let controller, panel, clearing = false;
  let qaScope, qaEpoch = 0, qaBusy = false;
  const qa = dialog('qa',() => {
    if (qaBusy || panel?.busy || privateSession) releaseModel();
    else link?.reset();
    passageCount.setValue('1');
    qaEpoch++;
    qaBusy = false;
    qaScope = undefined;
    question.clear();
    clearAnswer();
    $('qaScope').textContent = $('qaStatus').textContent = '';
  });
  const question = mount('questionSlot','TextArea',{
    rows:2, maxLength:128, sizing:'fixed', sizingToggle:false,
    placeholder:'例如「提前解約要付多少違約金？」'
  });
  question.textarea.id = 'question';
  question.textarea.addEventListener('keydown',event => {
    if (event.key === 'Enter' && !event.isComposing && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      answerQuestion();
    }
  });
  question.textarea.addEventListener('input',() => {
    if (qaBusy) return;
    clearAnswer();
    qaIdle();
  });
  button('askSlot','ask','文件問答',() => openQA(),'secondary');
  button('qaActions','askSubmit','查詢文件',answerQuestion,'primary');
  button('qaActions','qaCancel','停止',() => {
    if (!qaBusy) return;
    if (external()) {
      qaEpoch++;
      controller?.abort();
      link.cancel();
      clearAnswer();
      setQA('cancelled','已停止等候。若資料已送出，無法撤回。');
    } else {
      releaseModel();
      setQA('cancelled','已停止。需要模型回答時，請重新載入 ZIP。');
    }
  });
  const qaProgress = mount('qaProgress','Progress',{controlOnly:true,max:100,value:0});
  qaProgress.element.setAttribute('aria-label','文件問答進度');
  // Start with the smallest disclosure, and reset it whenever Q&A closes.
  const passageCount = mount('passageSlot','Dropdown',{
    value:'1', size:'large', items:[1,2,3,4].map(n=>({value:String(n),label:n+' 段'})),
    onChange(value) {
      if (!value) passageCount.setValue('1');
      if (clearing || !qa.element.open || qaBusy) return;
      clearAnswer();
      qaIdle();
    }
  },'qaPassages');
  passageCount.selector.setAttribute('aria-labelledby','sharingTitle');
  // Keep the public Model4Agent API available at startup. Only Q&A needs the
  // controls. Ordered classic scripts also work when launched directly from a ZIP.
  let controls;
  function modelControls() {
    if (!controls) {
      const resources = Array.from($('modelControls').content.children, source => new Promise(resolve => {
        const el = document.createElement(source.localName);
        if (source.hasAttribute('src')) {
          el.async = false;
          el.src = source.getAttribute('src');
        } else {
          el.rel = 'stylesheet';
          el.href = source.getAttribute('href');
        }
        el.onload = () => resolve(true);
        el.onerror = () => resolve(false);
        document.head.append(el);
      }));
      controls = Promise.all(resources).then(mountModelControls);
    }
    return controls;
  }
  function mountModelControls(loaded) {
    // Stay local and offer source passages if a partial ZIP lacks any controls.
    const complete = loaded.every(Boolean);
    const modelUI = complete && globalThis.Model4AgentPanel;
    const connector = complete && globalThis.Model4AgentConnection;
    if (connector) {
      link = connector.mount($('qaConnection'), {privateSession,onChange() {
        if (clearing || !qa.element.open || qaBusy) return;
        clearAnswer();
        qaIdle();
      }});
    } else $('qaConnection').hidden = true;
    if (models && modelUI) {
      panel = modelUI.mount($('modelPanel'), {privateSession, compact:true, onChange({state,message}) {
        if (clearing || !qa.element.open || state === 'backend') return;
        clearAnswer();
        if (state === 'loading') return setQA('loading','正在載入模型，請查看下方進度。');
        if (state === 'abort') return setQA('cancelled','已停止載入。');
        if (state === 'error') return setQA('error',message || '請選取完整的模型 ZIP。');
        qaIdle();
      }});
    } else {
      $('modelPanel').textContent = '找不到模型管理工具。仍可查閱原文。請解壓縮完整程式後重開。';
    }
  }
  function releaseModel() {
    qaEpoch++;
    clearing = true;
    try {
      controller?.abort();
      controller = undefined;
      link?.cancel();
      link?.reset();
      link?.setDisabled(false);
      panel?.cancel();
      models?.unload();
      panel?.setDisabled(false);
    } finally {
      clearing = false;
      qaBusy = false;
      clearAnswer();
    }
  }
  function clearAnswer() {
    destroyCards(sourceCards);
    $('evidence').hidden = $('response').hidden = true;
    $('answer').textContent = $('answerWarning').textContent = '';
    $('answerTitle').textContent = '本機模型回答';
    $('answerWarning').removeAttribute('data-error');
  }
  function setQA(state,message) {
    qaBusy = ['loading','retrieving','generating'].includes(state);
    $('qaStatus').dataset.state = state;
    announce(message,state === 'error','qaStatus');
    // The shared panel handles loading progress and cancellation itself.
    const processing = qaBusy && state !== 'loading';
    $('qaProgress').hidden = !processing;
    $('qaCancel').hidden = !processing;
    $('askSubmit').disabled = qaBusy;
    question.setReadonly(qaBusy);
    if (processing) qaProgress.element.removeAttribute('value');
    if (state !== 'loading') panel?.setDisabled(processing);
    link?.setDisabled(qaBusy);
    passageCount.setDisabled(qaBusy);
  }
  function qaIdle() {
    const cloud = external() && link.mode === 'cloud';
    $('modelPanel').hidden = cloud;
    $('sharing').hidden = !external();
    if (external()) {
      const method = cloud ? '本機字詞檢索' : '本機檢索';
      return setQA('ready',method + '後，會先顯示要交給「' + link.label + '」的內容。確認後才送出。');
    }
    const retrieval = [];
    if (models?.active('embedding')) retrieval.push('語意向量');
    if (models?.active('reranker')) retrieval.push('重新排序');
    const llm = models?.active('llm');
    if (llm || retrieval.length) {
      const scope = retrieval.length ? ' · ' + retrieval.join('、') + '（最多 11 段候選原文）' : '';
      setQA('ready',(llm ? '由 ' + llm.name + ' 回答' : '僅顯示原文依據') + scope);
    } else setQA('empty','可直接查閱原文。若要整理成回答，請在下方載入語言模型。');
  }
  async function openQA(item) {
    if (!db || busy || qa.element.open || enteringPrivate) return;
    const epoch = ++qaEpoch;
    const wait = setTimeout(() => {
      if (epoch === qaEpoch) announce('正在準備文件問答…');
    }, 200);
    try { await modelControls(); }
    catch { return announce('無法開啟問答控制項，請確認程式檔案完整。',true); }
    finally { clearTimeout(wait); }
    if (epoch !== qaEpoch || busy || qa.element.open || enteringPrivate) return;
    if ($('status').textContent === '正在準備文件問答…') announce('');
    qaScope = item ? {id:item.id} : {ids:filteredIds()};
    const name = item ? '「' + item.title + '」' : filter() === '*' ? '全部文件' : filter();
    $('qaScope').textContent = '提問範圍　' + name;
    clearAnswer();
    question.setValue(query.input.value.trim());
    qaIdle();
    qa.showModal();
    qa.element.scrollTop = 0;
    question.focus();
  }
  function updateQA(epoch) {
    return ({phase,percent}) => {
      if (epoch !== qaEpoch || !qaBusy) return;
      const amount = Math.max(0,Math.min(100,Math.round(percent) || 0));
      if (amount) qaProgress.setValue(amount);
      $('qaStatus').textContent = phase + (amount ? '　' + amount + '%' : '…');
    };
  }
  function cite(sources) {
    for (const [index,source] of sources.entries()) {
      const card = sourceCard('citations',source,'[' + (index + 1) + ']','');
      card.element.dataset.citation = String(index + 1);
      sourceCards.push(card);
    }
    $('evidence').hidden = !sources.length;
  }

  async function answerQuestion() {
    if (!qa.element.open || qaBusy || enteringPrivate) return;
    clearAnswer();
    const value = question.getValue().trim();
    if (!value) {
      setQA('error','請先輸入問題。');
      return question.focus();
    }
    const epoch = ++qaEpoch;
    const useLink = external();
    const limit = useLink ? Number(passageCount.getValue() || 1) : 4;
    setQA('retrieving','正在查找相關段落…');
    $('qaCancel').focus();
    let evidence;
    try {
      controller = new AbortController();
      const {sources,answer,warning} = await retrieval.answer(value,{
        retrieve:db.retrieve, scope:{...qaScope,limit}, models,
        connection:useLink ? link : undefined,
        allowExternal:() => external() && epoch === qaEpoch && qa.element.open,
        signal:controller.signal, onProgress:updateQA(epoch),
        onSources:items=>{evidence = {sources:items};},
        onGenerate:({remote,count})=>{
          if (epoch !== qaEpoch || !qa.element.open) throw new DOMException('','AbortError');
          setQA('generating',remote ? '請先核對本次要送出的內容。' :
            '本機模型正在閱讀 ' + count + ' 段原文…');
        },
        onToken:partial=>{
          if (epoch !== qaEpoch || !qaBusy) return;
          $('qaStatus').textContent = !useLink && !partial ? '已改由 CPU 重新產生回答…' :
            '正在產生回答，已寫入 ' + partial.length + ' 個字…';
        }
      });
      if (epoch !== qaEpoch || !qa.element.open) return;
      if (!sources.length) return setQA('unsupported',types.size ?
        '文件中找不到足夠的依據。請換個說法或加入相關文件。' : '目前沒有文件。請先關閉問答並加入文件。');
      if (!answer) {
        cite(sources);
        return setQA('evidence','找到 ' + sources.length + ' 段原文。需要整理成回答時，請載入語言模型後再提問。');
      }
      if (useLink) $('answerTitle').textContent = link.label + ' 回答';
      else {
        const device = models.backend('llm')?.backend;
        if (device === 'cpu' || device === 'webgpu') $('answerTitle').textContent =
          '本機模型回答 · ' + (device === 'cpu' ? 'CPU' : 'WebGPU');
      }
      $('answer').textContent = answer;
      if (warning) {
        $('answerTitle').textContent = '模型回覆待查證';
        $('answerWarning').dataset.error = 'true';
      }
      $('answerWarning').textContent = warning || '模型可能誤讀文件。請點選下方原文核對內容與引註。';
      $('response').hidden = false;
      cite(sources);
      setQA('answered','本次檢索找到 ' + sources.length + ' 段原文。');
    } catch (error) {
      if (epoch !== qaEpoch) return;
      if (useLink && evidence?.sources.length) {
        cite(evidence.sources);
        if (error?.name === 'AbortError') return setQA('cancelled','已取消。仍可核對下方原文。');
        return setQA('error',error?.safeMessage || '無法取得回答。請確認服務設定，或改用瀏覽器離線模式。');
      }
      releaseModel();
      if (error.name === 'AbortError') return setQA('cancelled','已停止。');
      if (evidence?.sources.length) {
        cite(evidence.sources);
        setQA('error','模型無法完成回答。請查看下方原文，或重新載入離線模型。');
      } else setQA('error','檢索失敗。模型已卸載，請先重試原文檢索，並檢查文件與裝置記憶體。');
    }
  }
  addEventListener('hashchange',() => {
    if (!privateSession && location.hash === '#private' && !enteringPrivate) {
      enteringPrivate = true;
      releaseModel();
      location.reload();
    }
  });
  addEventListener('pagehide',() => {
    if (qa.element.open) qa.close();
    releaseModel();
  });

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
    category.setValue('*');
    releaseModel();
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
    category.setValue('*');
    releaseModel();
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
