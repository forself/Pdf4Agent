/*! Knowledge4Agent | MIT | Browser library, classic script for offline file:// use. */
(function (root) {
  'use strict';

  const MiB = 1024 * 1024;
  // IndexedDB and the portable format use the same limits. Text units are UTF-16.
  const limits = Object.freeze({
    documents: 2000, pages: 50000, text: 8 * MiB, originals: 128 * MiB,
    rules: 2000, term: 128, query: 128, backup: 192 * MiB
  });
  const encoder = new TextEncoder();
  const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  const uuid = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const fresh = () => ({revision: '', documents: [], rules: []});
  const check = (valid, reason = 'Invalid Knowledge4Agent data') => {
    if (!valid) throw new TypeError(reason);
  };
  const within = (value, cap) => {
    if (value > cap) throw new RangeError('Knowledge4Agent size limit');
  };
  const validString = (s, max) => typeof s === 'string' && s.length <= max && s.trim() &&
    !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(s);
  const fields = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k));

  function validateRule(from, to) {
    check(validString(from, limits.term) && validString(to, limits.term) && from !== to,
      'Invalid correction');
    return {from, to};
  }

  function validateDocument({id, title, type, created, pages, size}) {
    check(typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) &&
      validString(title, 512) && validString(type, 128) &&
      Number.isSafeInteger(created) && created >= 0 && created <= 8640000000000000 &&
      Number.isSafeInteger(size) && size >= 0 && Array.isArray(pages) && pages.length > 0);
    within(size, limits.originals);
    within(pages.length, limits.pages);
    let chars = 0;
    for (const page of pages) {
      check(typeof page === 'string');
      chars += page.length;
      within(chars, limits.text);
    }
    return {id, title, type, created, size, pages: pages.length, chars};
  }

  function validateCapacity(state) {
    within(state.documents.length, limits.documents);
    within(state.rules.length, limits.rules);
    for (const [key, cap] of [['chars', limits.text], ['size', limits.originals], ['pages', limits.pages]]) {
      within(state.documents.reduce((sum, doc) => sum + doc[key], 0), cap);
    }
  }

  // Longest source first. Never interpret terms as regexes or replacements as templates.
  // A replacement cannot trigger another rule in this pass.
  function correctText(text, rules) {
    check(typeof text === 'string');
    within(text.length, limits.text);
    if (!rules.length) return text;
    const tree = new Map();
    for (const {from, to} of rules) {
      let node = tree;
      for (const char of from) {
        if (!node.has(char)) node.set(char, new Map());
        node = node.get(char);
      }
      node.set(null, to);
    }
    let out = '', start = 0, i = 0;
    while (i < text.length) {
      let node = tree, j = i, next;
      while (j < text.length) {
        const char = String.fromCodePoint(text.codePointAt(j));
        node = node.get(char);
        if (!node) break;
        j += char.length;
        if (node.has(null)) next = {to: node.get(null), end: j};
      }
      if (next) {
        out += text.slice(start, i) + next.to;
        within(out.length, limits.text);
        i = start = next.end;
      } else i += String.fromCodePoint(text.codePointAt(i)).length;
    }
    within(out.length + text.length - start, limits.text);
    return out + text.slice(start);
  }

  // Plain backup: magic + version + mode + SHA-256(body) + body.
  // Protected backup: magic + version + mode + 16-byte salt + 12-byte IV + AES-GCM(body).
  // The entire protected header is authenticated. No file-controlled work factors.
  const magic = encoder.encode('K4ADB\x01');
  const protection = header => ({
    name: 'AES-GCM', iv: header.subarray(23, 35), additionalData: header, tagLength: 128
  });

  async function derive(password, header) {
    check(typeof password === 'string' && password.length > 0 && password.length <= 4096 &&
      !/[\ud800-\udfff]/u.test(password), 'Invalid password');
    const raw = encoder.encode(password);
    try {
      const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
      return await crypto.subtle.deriveKey({
        name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: header.subarray(7, 23)
      }, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    } finally {
      raw.fill(0);
    }
  }

  async function encode(snapshot, password) {
    check(typeof password === 'string');
    const {rules, docs} = snapshot;
    const meta = encoder.encode(JSON.stringify({
      rules, documents: docs.map(({id, title, type, created, size, pages}) =>
        ({id, title, type, created, size, pages}))
    }));
    // Originals follow the length-prefixed JSON manifest in order, without base64 expansion.
    const size = 4 + meta.length + docs.reduce((n, d) => n + d.size, 0);
    within(size + 51, limits.backup);
    const offset = password ? 0 : 39;
    const buffer = new Uint8Array(offset + size);
    const body = buffer.subarray(offset);
    new DataView(body.buffer, offset).setUint32(0, meta.length, true);
    body.set(meta, 4);
    let at = 4 + meta.length;
    for (const doc of docs) {
      if (doc.size) {
        check(doc.bytes?.length === doc.size);
        body.set(doc.bytes, at);
        at += doc.size;
      }
    }
    if (!password) {
      buffer.set(magic);
      buffer.set(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), 7);
      return buffer;
    }
    const header = crypto.getRandomValues(new Uint8Array(35));
    header.set(magic);
    header[6] = 1;
    const encrypted = await crypto.subtle.encrypt(protection(header), await derive(password, header), body);
    body.fill(0);
    const output = new Uint8Array(header.length + encrypted.byteLength);
    output.set(header);
    output.set(new Uint8Array(encrypted), header.length);
    return output;
  }

  async function decode(input, password) {
    check(input instanceof Uint8Array && input.length > 43 && typeof password === 'string');
    within(input.length, limits.backup);
    const bytes = new Uint8Array(input);
    check(magic.every((b, i) => bytes[i] === b) && bytes[6] === (password ? 1 : 0),
      'Invalid backup or password');
    let body;
    if (password) {
      const header = bytes.subarray(0, 35);
      const key = await derive(password, header);
      body = new Uint8Array(await crypto.subtle.decrypt(protection(header), key, bytes.subarray(35)));
    } else {
      body = bytes.subarray(39);
      const checksum = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
      check(checksum.every((b, i) => bytes[i + 7] === b), 'Damaged backup');
    }
    const length = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0, true);
    within(length, 60 * MiB);
    let at = length + 4;
    check(at <= body.length);
    const meta = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(body.subarray(4, at)));
    check(fields(meta, ['documents', 'rules']) && Array.isArray(meta.rules) && Array.isArray(meta.documents));
    within(meta.rules.length, limits.rules);
    within(meta.documents.length, limits.documents);
    const rules = meta.rules.map(rule => {
      check(fields(rule, ['from', 'to']));
      return validateRule(rule.from, rule.to);
    });
    const docs = meta.documents.map(doc => {
      check(fields(doc, ['id', 'title', 'type', 'created', 'size', 'pages']));
      const info = validateDocument(doc);
      check(at + info.size <= body.length);
      const raw = body.subarray(at, at + info.size);
      at += info.size;
      return {info, pages: doc.pages, raw};
    });
    check(at === body.length && new Set(rules.map(r => r.from)).size === rules.length &&
      new Set(docs.map(d => d.info.id)).size === docs.length);
    validateCapacity({rules, documents: docs.map(d => d.info)});
    return {rules, docs};
  }

  // Interpretable vector features, independent of a remote service or a model download.
  // Aliases contribute shared vector dimensions. Literal search never expands them.
  const concepts = [
    '契約 合約 合同 契約書 契约 合约 agreement agreements contract contracts',
    '簽約 簽訂 締約 締結 訂立 签约 签订 sign signing signed',
    '解除合約 提前終止 提前解除 終止契約 解約 解除契約 終止合約 終止 取消 退租 解消 解除租約 解除租賃 提前中止 終止租約 解约 终止 terminate terminated terminates terminating termination cancel cancels canceled cancelled cancelling canceling cancellation',
    '違約金 賠償 補償金 補償 賠付 損害賠償 賠償金 罰款 罰金 违约金 赔偿 补偿 penalty penalties compensate compensation damages',
    '提前 提早 預先 事前 early advance',
    '租賃 租約 出租 承租 賃貸 租赁 租约 rent rental lease tenant landlord',
    '租金 房租 家賃 rent',
    '押金 保證金 擔保金 敷金 deposit',
    '付款 支付 繳費 給付 支払 缴费 payment payments pay paid',
    '發票 收據 單據 領収書 发票 收据 invoice invoices receipt receipts',
    '費用 成本 經費 開銷 费用 cost costs fee fees expense expenses',
    '價格 價錢 單價 售價 価格 price pricing',
    '折扣 優惠 減價 割引 discount',
    '退款 退費 返金 refund',
    '交貨 送貨 配送 交付 納品 出貨 delivery shipping shipment',
    '到期 期限 截止 屆滿 有效期 満了 deadline expiry expiration expires',
    '薪水 工資 薪資 報酬 給料 salary wage wages',
    '休假 假期 特休 休暇 vacation holiday leave',
    '辭職 離職 退職 resignation resign',
    '公司 企業 商號 會社 会社 company corporation business',
    '客戶 顧客 客人 client customer customers',
    '住址 地址 所在地 住所 address',
    '電話 手機 聯絡方式 電話番号 电话 手机 phone telephone mobile',
    '電子郵件 電郵 信箱 メール 电子邮件 email mail',
    '保密 機密 秘密 守秘 机密 confidentiality confidential nda',
    '隱私 私隱 個資 個人資料 個人情報 隐私 privacy',
    '安全 資安 防護 保護 security protection',
    '帳戶 帳號 戶名 口座 账户 账号 account',
    '醫院 診所 病院 hospital clinic',
    '醫師 醫生 大夫 医師 doctor physician',
    '車輛 汽車 轎車 自動車 car vehicle automobile',
    '電腦 計算機 筆電 パソコン computer laptop',
    '文件 文檔 檔案 文書 文档 document documents file files',
    '照片 圖片 影像 相片 写真 image images photo picture',
    '翻譯 翻訳 translation translate',
    '文字辨識 光學辨識 文字認識 ocr recognition'
  ].map(row => [...new Set(row.split(' '))]);
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]/u;
  const words = /[\p{L}\p{M}\p{N}]+/gu;
  const common = new Set('a an the in is of for and or on to with are by from as 及 與 和 的 了 に の を が は'.split(' '));
  const aliases = new Map();
  concepts.forEach((row, index) => row.forEach(alias => {
    if (!aliases.has(alias)) aliases.set(alias, []);
    aliases.get(alias).push('@' + index);
  }));
  const asianAliases = [...aliases.keys()].filter(term => cjk.test(term));

  // Keep the source offsets of normalized characters for highlights, including
  // ligatures, composed characters, surrogate pairs, whitespace and full-width text.
  function fold(raw, positions, documentText = true) {
    let result = '';
    for (const match of raw.matchAll(/\s+|.\p{M}*/gu)) {
      const space = /^\s/.test(match[0]);
      // PDF and OCR extraction can insert a line break or space in the middle
      // of a CJK word. Query spaces still represent distinct required terms.
      if (space && documentText && cjk.test(raw[match.index - 1]) &&
          cjk.test(raw[match.index + match[0].length])) continue;
      const part = space ? ' ' : match[0].normalize('NFKC').toLowerCase();
      if (positions) {
        const bounds = [match.index, match.index + match[0].length];
        for (let i = 0; i < part.length; ++i) positions.push(bounds);
      }
      result += part;
    }
    return result;
  }

  function features(text) {
    const counts = new Map();
    const inc = key => counts.set(key, (counts.get(key) || 0) + 1);
    const addWord = word => {
      if (!word || common.has(word)) return;
      inc('w' + word);
      aliases.get(word)?.forEach(inc);
    };
    for (const [run] of text.matchAll(words)) {
      let latin = '', previous = '';
      for (const char of run) {
        if (cjk.test(char)) {
          addWord(latin);
          latin = '';
          if (previous) inc('b' + previous + char);
          if (!common.has(char)) inc('u' + char);
          previous = char;
        } else {
          previous = '';
          latin += char;
        }
      }
      addWord(latin);
    }
    for (const term of asianAliases) {
      if (text.includes(term)) aliases.get(term).forEach(inc);
    }
    return counts;
  }

  const strength = {w: 1.25, u: 0.25, b: 1, '@': 3};
  const tf = count => 1 + Math.log(count);
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));

  async function passages(docs, checkOpen) {
    const rows = [];
    let due = performance.now() + 32;
    for (const {id, title, pages} of docs) {
      for (let p = 0; p < pages.length; ++p) {
        const source = pages[p];
        // Overlap by the longest query, preserving page boundaries and offsets.
        for (let start = 0; start < source.length; start += 512 - limits.query) {
          const raw = source.slice(start, start + 512);
          const text = fold(raw);
          if (text.trim()) rows.push({id, title, page: p + 1, start, raw, text});
          if (performance.now() > due) {
            await tick();
            checkOpen();
            due = performance.now() + 32;
          }
          if (start + 512 >= source.length) break;
        }
      }
    }
    return rows;
  }

  // Each posting packs a row number and a 10-bit term frequency. Page text is
  // stored once in IndexedDB. This derived index lives only in the open session.
  async function buildVectors(rows, checkOpen) {
    const postings = new Map(), norm = new Float64Array(rows.length);
    let due = performance.now() + 32;
    for (let i = 0; i < rows.length; ++i) {
      for (const [term, count] of features(rows[i].text)) {
        if (!postings.has(term)) postings.set(term, []);
        postings.get(term).push(i * 1024 + Math.min(1023, count));
      }
      if (performance.now() > due) {
        await tick();
        checkOpen();
        due = performance.now() + 32;
      }
    }
    const weight = (term, df) => strength[term[0]] * (1 + Math.log((1 + rows.length) / (1 + df)));
    for (const [term, list] of postings) {
      const idf = weight(term, list.length);
      for (const value of list) norm[value >>> 10] += (tf(value & 1023) * idf) ** 2;
    }
    return function similarities(queryFeatures) {
      const dots = new Float64Array(rows.length);
      let sum = 0;
      for (const [term, count] of queryFeatures) {
        const list = postings.get(term);
        if (!list) continue;
        const idf = weight(term, list.length);
        const value = tf(count) * idf;
        sum += value * value;
        for (const item of list) dots[item >>> 10] += value * tf(item & 1023) * idf;
      }
      for (let i = 0; i < dots.length; i++) {
        if (dots[i]) dots[i] /= Math.sqrt(sum * norm[i]);
      }
      return dots;
    };
  }

  // A bounded inverted bigram index also supports substring queries inside
  // a word. Hash collisions are harmless: candidates must pass exact verification.
  const bucket = (text, i) => ((text.charCodeAt(i) * 257) ^ text.charCodeAt(i + 1)) & 65535;
  async function buildTextIndex(rows, checkOpen) {
    const postings = [];
    let due = performance.now() + 32;
    for (let row = 0; row < rows.length; row++) {
      const text = rows[row].text;
      for (let i = 0; i < text.length - 1; i++) {
        const key = bucket(text, i);
        const list = postings[key] ??= [];
        if (list.at(-1) !== row) list.push(row);
      }
      if (performance.now() > due) {
        await tick();
        checkOpen();
        due = performance.now() + 32;
      }
    }
    return parts => {
      let shortest;
      for (const term of parts) {
        for (let i = 0; i < term.length - 1; i++) {
          const list = postings[bucket(term, i)];
          if (!list) return [];
          if (!shortest || list.length < shortest.length) shortest = list;
        }
      }
      return shortest;
    };
  }

  function rank(rows, score, candidates = rows.keys()) {
    // Keep only the strongest passage per page before merging the two rankings.
    const best = new Map();
    for (const i of candidates) {
      const row = rows[i], value = score(row, i);
      if (!value) continue;
      const key = row.id + ':' + row.page;
      if (!best.has(key) || best.get(key).score < value) best.set(key, {key, row, score: value});
    }
    return [...best.values()].sort((a, b) => b.score - a.score);
  }

  function highlight({row, score}, literals, semantic) {
    const {id, title, page, raw, start} = row;
    const positions = [], text = fold(raw, positions);
    const ranges = [], terms = [];
    const mark = term => {
      const at = text.indexOf(term);
      if (at < 0) return;
      const left = positions[at][0], right = positions[at + term.length - 1][1];
      if (ranges.some(([a, b]) => left >= a && left < b || right > a && right <= b)) return;
      ranges.push([left, right]);
      terms.push(raw.slice(left, right));
    };
    literals.forEach(mark);
    if (!ranges.length) {
      for (const term of semantic) {
        mark(term);
        if (ranges.length === 5) break;
      }
    }
    const focus = ranges[0]?.[0] || 0;
    let left = Math.max(0, focus - 36), right = Math.min(raw.length, Math.max(left + 172, ranges[0]?.[1] || 0));
    if (/[\udc00-\udfff]/.test(raw[left])) left++;
    if (/[\ud800-\udbff]/.test(raw[right - 1])) right--;
    const snippet = (left || start ? '…' : '') + raw.slice(left, right) + (right < raw.length ? '…' : '');
    return {id, title, page, snippet, terms, score,
      ranges: ranges.map(([a, b]) => [start + a, start + b]).sort((a, b) => a[0] - b[0])};
  }

  async function retrieve(index, query, mode, limit, checkOpen) {
    const {rows} = index;
    const parts = [...new Set(query.split(' '))];
    const tokens = features(query);
    // Avoid a hit based only on a shared character, e.g. 簽約 when seeking 解約.
    if ([...tokens.keys()].some(key => key.startsWith('b'))) {
      for (const key of tokens.keys()) if (key.startsWith('u')) tokens.delete(key);
    }
    const literals = [...new Set([query, ...parts])];
    const semantic = new Set();
    if (mode !== 'text') {
      for (const key of tokens.keys()) {
        if (key.startsWith('@')) concepts[Number(key.slice(1))].forEach(word => semantic.add(word));
      }
      for (const key of tokens.keys()) if (!key.startsWith('@')) semantic.add(key.slice(1));
    }
    const alternatives = [...semantic].sort((a, b) => b.length - a.length);
    const lists = [];
    if (mode !== 'vector') {
      index.textLookup ??= buildTextIndex(rows, checkOpen);
      const lookup = await index.textLookup;
      checkOpen();
      lists.push(rank(rows, ({text}) => {
        if (!parts.every(part => text.includes(part))) return 0;
        const exact = text.includes(query);
        return (exact ? 2 : 1) + Math.min(20, text.split(exact ? query : parts[0], 21).length - 1) / 20;
      }, lookup(parts)));
    }
    if (mode !== 'text') {
      index.cosine ??= buildVectors(rows, checkOpen);
      const cosine = await index.cosine;
      checkOpen();
      const scores = cosine(tokens);
      lists.push(rank(rows, (_, i) => scores[i]));
    }
    let result = lists[0];
    if (mode === 'hybrid') {
      const merged = new Map();
      for (const list of lists) list.forEach(({key, row}, i) => {
        if (!merged.has(key)) merged.set(key, {row, score: 0});
        merged.get(key).score += 1 / (60 + i + 1);
      });
      result = [...merged.values()].sort((a, b) => b.score - a.score);
    }
    return result.slice(0, limit).map(hit => highlight(hit, literals, alternatives));
  }

  // A single read/write transaction covers metadata, page text and originals.
  // Reads that only need the catalog or rules never load the original files.
  function connect(name, allowed) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      let cancelled = false;
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        cancelled = true;
        reject(new Error('Storage busy'));
      };
      request.onupgradeneeded = () => {
        if (cancelled || !allowed()) return request.transaction.abort();
        for (const key of ['meta', 'texts', 'files']) request.result.createObjectStore(key);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (cancelled || !allowed() || !['meta', 'texts', 'files'].every(key => db.objectStoreNames.contains(key))) {
          db.close();
          reject(new Error('Storage unavailable'));
        } else resolve(db);
      };
    });
  }

  async function open({name = 'knowledge4agent-v1', persistent = false, sensitive = false, guard} = {}) {
    check(validString(name, 128) && typeof persistent === 'boolean' &&
      typeof sensitive === 'boolean' && (guard == null || typeof guard === 'function'));
    const allowed = () => !sensitive && !root.Pdf4AgentPrivacy?.sensitive && (!guard || guard() === true);
    let connection = null;
    if (persistent && allowed()) {
      try { connection = await connect(name, allowed); }
      catch { /* Blocked storage: callers can see db.persistent === false. */ }
    }
    let memory = {state: fresh(), texts: new Map(), files: new Map()};
    let closed = false, cached = null;
    const inflight = new Set();
    const checkOpen = () => {
      if (closed) throw new Error('Closed database');
      if (connection && !allowed()) throw new Error('Private session');
    };
    function close() {
      closed = true;
      cached = memory = null;
      for (const tx of inflight) {
        try { tx.abort(); } catch { /* Already completed. */ }
      }
      connection?.close();
    }
    if (connection) connection.onclose = connection.onversionchange = close;

    // The callback queues reads and writes synchronously so IDB cannot auto-commit
    // while the caller is awaiting cryptography, user input or document extraction.
    async function run(change, action) {
      checkOpen();
      if (!connection) {
        const view = change ? {
          state: structuredClone(memory.state), texts: new Map(memory.texts), files: new Map(memory.files)
        } : memory;
        const finish = action(view.state, {
          read: (store, id) => ({result: view[store].get(id)}),
          put: (store, id, value) => view[store].set(id, value),
          remove: (store, id) => view[store].delete(id),
          clear: () => { view.texts.clear(); view.files.clear(); }
        });
        if (change) {
          validateCapacity(view.state);
          view.state.revision = uuid();
          memory = view;
          cached = null;
        }
        return finish?.();
      }
      return new Promise((resolve, reject) => {
        const tx = connection.transaction(['meta', 'texts', 'files'], change ? 'readwrite' : 'readonly');
        inflight.add(tx);
        const meta = tx.objectStore('meta'), request = meta.get('catalog');
        let finish, failure;
        tx.onabort = () => {
          inflight.delete(tx);
          reject(failure || tx.error || new Error('Transaction aborted'));
        };
        tx.oncomplete = () => {
          inflight.delete(tx);
          try {
            checkOpen();
            if (change) cached = null;
            resolve(finish?.());
          } catch (error) { reject(error); }
        };
        request.onsuccess = () => {
          try {
            checkOpen();
            const state = request.result ?? fresh();
            finish = action(state, {
              read: (store, id) => tx.objectStore(store).get(id),
              put: (store, id, value) => tx.objectStore(store).put(value, id),
              remove: (store, id) => tx.objectStore(store).delete(id),
              clear: () => { tx.objectStore('texts').clear(); tx.objectStore('files').clear(); }
            });
            if (change) {
              validateCapacity(state);
              state.revision = uuid();
              meta.put(state, 'catalog');
            }
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
      });
    }

    function snapshot(withFiles) {
      return run(false, (state, db) => {
        const {revision, documents, rules} = state;
        if (!withFiles && cached?.revision === revision) {
          const index = cached.index;
          return () => ({index});
        }
        const requests = documents.map(({id, size}) => ({
          pages: db.read('texts', id), file: withFiles && size ? db.read('files', id) : null
        }));
        return () => ({
          rules, revision,
          docs: documents.map((doc, i) => ({
            ...doc, pages: requests[i].pages.result, bytes: requests[i].file?.result
          }))
        });
      });
    }

    return Object.freeze({
      persistent: Boolean(connection),
      close,
      list() {
        return run(false, state => () => state.documents.map(({id, title, type, created, pages}) =>
          ({id, title, type, created, pages})));
      },
      async add({title, type, pages, bytes}) {
        check(bytes == null || bytes instanceof Uint8Array);
        const id = uuid();
        const info = validateDocument({
          id, title, type: type || 'text/plain', pages, size: bytes?.length ?? 0, created: Date.now()
        });
        // Copy before yielding, including when the input is a Node Buffer or a view.
        const source = pages.slice(), raw = info.size ? new Uint8Array(bytes) : null;
        return run(true, (state, db) => {
          state.documents.unshift(info);
          db.put('texts', id, source);
          if (raw) db.put('files', id, raw);
          return () => id;
        });
      },
      get(id) {
        return run(false, (state, db) => {
          const doc = state.documents.find(item => item.id === id);
          if (!doc) return () => null;
          const {title, type, created} = doc;
          const pages = db.read('texts', id);
          const file = doc.size ? db.read('files', id) : null;
          return () => {
            const result = {id, title, type, created, pages: pages.result.slice()};
            if (file) result.bytes = connection ? file.result : file.result.slice();
            return result;
          };
        });
      },
      remove(id) {
        return run(true, (state, db) => {
          const i = state.documents.findIndex(item => item.id === id);
          if (i < 0) return () => false;
          state.documents.splice(i, 1);
          db.remove('texts', id);
          db.remove('files', id);
          return () => true;
        });
      },
      clear() {
        return run(true, (state, db) => {
          state.documents = [];
          state.rules = [];
          db.clear();
        });
      },
      async search(query, {mode = 'hybrid', limit = 50} = {}) {
        checkOpen();
        check(typeof query === 'string' && ['text', 'hybrid', 'vector'].includes(mode));
        check(Number.isInteger(limit) && limit >= 1 && limit <= 1000);
        within(query.length, limits.query);
        const normalized = fold(query, null, false).trim();
        if (!normalized) return [];
        const {revision, docs, index} = await snapshot(false);
        checkOpen();
        if (index) return retrieve(index, normalized, mode, limit, checkOpen);
        const freshIndex = {rows: await passages(docs, checkOpen)};
        checkOpen();
        cached = {revision, index: freshIndex};
        return retrieve(freshIndex, normalized, mode, limit, checkOpen);
      },
      async learn(from, to) {
        const rule = validateRule(from, to);
        return run(true, state => {
          state.rules = [rule, ...state.rules.filter(item => item.from !== from)];
        });
      },
      corrections() {
        return run(false, state => () => structuredClone(state.rules));
      },
      forget(from) {
        return run(true, state => {
          state.rules = state.rules.filter(rule => rule.from !== from);
        });
      },
      async correct(text) {
        const rules = await run(false, state => () => state.rules);
        checkOpen();
        return correctText(text, rules);
      },
      async backup(password = '') {
        const data = await snapshot(true);
        checkOpen();
        const result = await encode(data, password);
        checkOpen();
        return result;
      },
      async restore(input, password = '') {
        // Reject a stale replace if another operation committed while decoding.
        const previous = await run(false, state => () => state.revision);
        const {docs, rules} = await decode(input, password);
        return run(true, (state, db) => {
          if (previous !== state.revision) throw new Error('Library changed during restore');
          db.clear();
          state.rules = rules;
          state.documents = docs.map(doc => doc.info);
          for (const {info, pages, raw} of docs) {
            db.put('texts', info.id, pages);
            // Store each file separately, never the backing buffer for the whole backup.
            if (info.size) db.put('files', info.id, raw.slice());
          }
        });
      }
    });
  }

  root.Knowledge4Agent = Object.freeze({open, version: '1.0.0', limits});
})(globalThis);
