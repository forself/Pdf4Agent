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

  // Legacy single-script consumers may still include knowledge.js by itself.
  // The packaged apps load this classic sibling explicitly, also under file://.
  const entry = root.document?.currentScript?.src;
  let loading;
  async function retrieval() {
    if (root.Model4AgentRetrieval) return root.Model4AgentRetrieval;
    if (!loading) {
      if (entry && (location.protocol === 'file:' ? new URL(entry).protocol === 'file:' : new URL(entry).origin === location.origin)) {
        loading = new Promise((resolve,reject) => {
          const script = document.createElement('script');
          script.src = new URL('models/retrieval.js',entry).href;
          script.onload = () => {script.remove(); resolve();};
          script.onerror = () => {script.remove(); reject(Error('Model4Agent retrieval unavailable'));};
          document.head.append(script);
        });
      } else if (!root.document && root.process?.versions?.node) {
        loading = import('./models/retrieval.js');
      }
    }
    try {
      await loading;
      if (!root.Model4AgentRetrieval) throw Error('Load models/retrieval.js before knowledge.js');
      return root.Model4AgentRetrieval;
    } catch (error) {
      loading = undefined;
      throw error;
    }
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


    // The database owns the snapshot lifetime. Model4Agent gets text only,
    // with no storage handles, backup, documents' bytes or correction dictionary.
    async function current() {
      const engine = await retrieval();
      const data = await snapshot(false);
      checkOpen();
      if (data.index) return data.index;
      const docs = data.docs.map(({id,title,pages}) => ({id,title,pages}));
      const index = engine.createIndex(docs,{checkOpen});
      cached = {revision:data.revision,index};
      return index;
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
      async search(query,options) { return (await current()).search(query,options); },
      async classify() { return (await current()).classify(); },
      async related(id,options) { return (await current()).related(id,options); },
      async retrieve(question,options) { return (await current()).retrieve(question,options); },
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

  root.Knowledge4Agent = Object.freeze({open, version: '1.5.1', limits});
})(globalThis);
