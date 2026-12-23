/*! Model4Agent | MIT | Local Tesseract, PP-OCR and GLM-OCR sessions. */
(function (global) {
  'use strict';
  const base = new URL('../', document.currentScript?.src || document.baseURI);
  const noop = () => {};
  // The assets retain the public names used by previously released packs.
  // Only pack files verified by the pinned digest reach the worker.
  const languages = new Set(['eng', 'chi_tra', 'jpn']);
  const pageLayouts = Object.freeze({ auto: '3', block: '6', line: '7' });
  function abortError(t) { return new DOMException(t('cancelled'), 'AbortError'); }
  function check(signal, t) { if (signal && signal.aborted) throw abortError(t); }
  async function abortable(promise, signal, t) {
    if (!signal) return promise;
    check(signal, t);
    let listener;
    try { return await Promise.race([promise, new Promise((_, reject) => { listener = () => reject(abortError(t)); signal.addEventListener('abort', listener, { once: true }); })]); }
    finally { if (listener) signal.removeEventListener('abort', listener); }
  }
  async function printWorker({Tesseract, language, signal, t, resourceProgress, onPage, asset, assets, ocrWorker}) {
    let workerLanguage = language;
    const modelName = {name:language + '.traineddata.gz'};
    if (assets) {
      resourceProgress(0.02, 'languageModel', 'languageModel', modelName);
      await abortable(assets.prepare(language), signal, t);
      workerLanguage = [{code:language, data:assets.bytes('vendor/tesseract/lang/' + language + '.traineddata.gz')}];
    }
    check(signal, t);
    resourceProgress(0.03, 'runtime', 'core');
    const stages = {
      'loading tesseract core': ['runtime', 'core', 0.03, 0.02],
      'initializing tesseract': ['runtime', 'printRuntime', 0.05, 0.02],
      'loading language traineddata': ['languageModel', 'languageModel', 0.07, 0.03],
      'initializing api': ['engineInit', 'engineInit', 0.10, 0.02]
    };
    const initializing = Tesseract.createWorker(workerLanguage, Tesseract.OEM.LSTM_ONLY, {
      workerPath: ocrWorker?.() || asset('vendor/tesseract/worker.min.js'), corePath: asset('vendor/tesseract/'), langPath: asset('vendor/tesseract/lang'),
      workerBlobURL: false, gzip: true, cacheMethod: 'none', legacyCore: false, legacyLang: false,
      logger: item => {
        const value = Math.max(0, Math.min(1, Number(item.progress) || 0));
        if (item.status === 'recognizing text') {
          onPage(value);
        } else if (stages[item.status]) {
          const [phase, key, start, span] = stages[item.status];
          const model = phase === 'languageModel';
          resourceProgress(start + span * value, phase, key, model ? modelName : undefined,
            model ? {loaded:Math.round(value * 100), total:100, unit:'percent'} : undefined);
        }
      },
      errorHandler: () => {}
    });
    // createWorker only exposes its public terminate method after startup.
    // An aborted initialization is terminated as soon as that handle exists.
    initializing.then(value => { if (signal?.aborted) value.terminate().catch(() => {}); }, () => {});
    return abortable(initializing, signal, t);
  }

  function readPackFile(file, signal, report) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const abort = () => reader.abort();
      reader.onprogress = event => report(event.loaded);
      reader.onloadend = () => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) reject(signal.reason);
        else if (reader.error) reject(reader.error);
        else resolve(reader.result);
      };
      signal?.addEventListener('abort', abort, {once:true});
      reader.readAsArrayBuffer(file);
    });
  }

  async function unpack(pack, t, signal, resourceProgress, zipLibrary) {
    const info = global.Pdf4AgentHandwritingPackInfo;
    const size = pack?.size ?? pack?.byteLength;
    if (!(size > 0 && size <= 64 * 1048576)) throw Error(t('packIncorrect'));
    const read = loaded => resourceProgress(0.025 + 0.02 * loaded / size, 'packRead', 'packRead',
      undefined, {loaded, total:size, unit:'bytes'});
    let bytes = pack;
    if (pack instanceof Blob) {
      read(0);
      bytes = await readPackFile(pack, signal, read);
    }
    read(bytes.byteLength);
    signal?.throwIfAborted();
    resourceProgress(0.045, 'packVerify', 'packVerify');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, item => item.toString(16).padStart(2, '0')).join('');
    if (hex !== info.sha256) throw Error(t('packIncorrect'));
    signal?.throwIfAborted();
    const paths = Object.entries(info.files), total = paths.length;
    const parts = {};
    const unpacked = (name, loaded) => resourceProgress(0.05 + 0.04 * loaded / total,
      'packUnpack', 'packUnpack', {name}, {loaded, total, unit:'items'});
    const zip = await zipLibrary.loadAsync(bytes);
    for (const [index, [key, path]] of paths.entries()) {
      signal?.throwIfAborted();
      const name = path.split('/').pop();
      unpacked(name, index);
      parts[key] = await zip.file(path).async('uint8array');
      if (index + 1 === total) unpacked(name, total);
    }
    const {ortJS, wasmLoader, wasmBinary, ...models} = parts;
    return {runtime:{ortJS, wasmLoader, wasmBinary}, models};
  }

  function request(worker, message, transfers, signal, t, onStage, errorKey = 'handFailure') {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        worker.removeEventListener('message', reply);
        worker.removeEventListener('error', failure);
        worker.removeEventListener('messageerror', failure);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const failure = () => finish(reject, Error(t(errorKey)));
      const reply = ({data}) => {
        if (data.type === 'progress' || data.type === 'stage') onStage?.(data.stage, data);
        else if (data.type === 'error') {
          const key = data.code === 'PACK_INVALID' ? 'glmIncorrect'
            : ['glmUnsupported','glmMemory','glmLimit','correctionUnavailable'].includes(data.code) ? data.code : errorKey;
          finish(reject, Error(t(key)));
        }
        else finish(resolve, data);
      };
      const abort = () => finish(reject, new DOMException(t('cancelled'), 'AbortError'));
      worker.addEventListener('message', reply);
      worker.addEventListener('error', failure);
      worker.addEventListener('messageerror', failure);
      signal?.addEventListener('abort', abort, {once:true});
      try { worker.postMessage(message, transfers); } catch (error) { finish(reject, error); }
    });
  }

  // Apply only explicitly supplied user rules. Match the immutable raw PP
  // spelling so that accepted terms do not cascade or jump between lines.
  function buildTermIndex(terms) {
    if (!terms?.length) return;
    const byInitial = new Map();
    for (const term of terms) {
      const spelling = Array.from(term.from);
      const key = spelling[0];
      if (!byInitial.has(key)) byInitial.set(key,[]);
      byInitial.get(key).push({...term,spelling});
    }
    return byInitial;
  }
  function personalizeLine(line, index) {
    const raw = line.originalText ?? line.text;
    const chars = Array.from(raw), output = Array.from(line.text);
    for (let i=0; i<chars.length; i++) {
      const rules = index.get(chars[i]);
      if (!rules) continue;
      let preferred, priority = 0, votes = 0, ambiguous = false;
      for (const {spelling,left,right,to,count} of rules) {
        if (left && left !== chars[i-1] || right && right !== chars[i+spelling.length] ||
            !spelling.every((c,j) => chars[i+j] === c)) continue;
        // Prefer longer and more contextual matches. Within that group
        // weigh alternatives by observed confirmations, keeping PP on ties.
        const score = spelling.length * 3 + Number(Boolean(left)) + Number(Boolean(right));
        if (score > priority || score === priority && count > votes) {
          preferred = to;
          priority = score;
          votes = count;
          ambiguous = false;
        } else if (score === priority && count === votes && preferred !== to) ambiguous = true;
      }
      if (preferred && !ambiguous) {
        const replacement = Array.from(preferred);
        replacement.forEach((c,j) => { output[i+j] = c; });
        i += replacement.length - 1;
      }
    }
    return {...line,originalText:raw,text:output.join('')};
  }

  function scriptLoader(asset) {
    const pending = new Map();
    return path => {
      if (!pending.has(path)) pending.set(path, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = asset(path);
        script.onload = resolve;
        script.onerror = () => {
          pending.delete(path);
          script.remove();
          reject(Error('OCR script unavailable'));
        };
        document.head.append(script);
      }));
      return pending.get(path);
    };
  }

  // A session owns its worker. close() interrupts a pending request and
  // releases temporary URLs even when initialization or cancellation fails.
  function lifetime(parent, t, dispose) {
    check(parent, t);
    const controller = new AbortController();
    const signal = controller.signal;
    function close() {
      if (signal.aborted) return;
      parent?.removeEventListener('abort', close);
      controller.abort(abortError(t));
      dispose();
    }
    parent?.addEventListener('abort', close, {once:true});
    return {signal, close};
  }

  function create({
    asset = path => new URL(path, base).href, loadScript = scriptLoader(asset),
    assets, ocrWorker, zip = global.JSZip, t = key => key
  } = {}) {
    async function print({
      language = 'eng', layout = 'auto', signal: parent, resourceProgress = noop,
      onPage = noop, boxes = false
    } = {}) {
      if (!languages.has(language)) throw Error(t('language'));
      if (!boxes && !Object.hasOwn(pageLayouts, layout)) throw Error(t('layout'));
      let worker;
      const {signal,close} = lifetime(parent, t, () => worker?.terminate().catch(noop));
      try {
        const script = 'vendor/tesseract/tesseract.esm.min.js';
        if (assets) await abortable(assets.prepare('ocr'), signal, t);
        check(signal, t);
        const {default:Tesseract} = await abortable(import(assets ? assets.url(script) : asset(script)), signal, t);
        check(signal, t);
        worker = await printWorker({Tesseract, language, signal, t, resourceProgress, onPage, asset, assets, ocrWorker});
        check(signal, t);
        // Automatic segmentation for CJK, sparse labels for unsegmented English cells.
        const mode = Object.hasOwn(pageLayouts,layout) ? pageLayouts[layout] : (language === 'eng' ? '11' : '3');
        await abortable(worker.setParameters({user_defined_dpi:boxes ? '216' : '150', tessedit_pageseg_mode:mode}), signal, t);
        check(signal, t);
        async function recognize(image, {pdfTitle} = {}) {
          check(signal, t);
          // Serialize before posting to the worker so cancellation during PNG
          // encoding cannot send a late request to a terminated worker.
          if (typeof image?.toBlob === 'function') {
            const png = await abortable(new Promise(resolve => image.toBlob(resolve)), signal, t);
            if (!png) throw Error(t('failed'));
            image = await abortable(png.arrayBuffer(), signal, t);
            check(signal, t);
          }
          const options = pdfTitle ? {pdfTitle,pdfTextOnly:false} : {};
          const output = boxes ? {blocks:true} : {pdf:!!pdfTitle,text:true};
          const result = await abortable(worker.recognize(image, options, output), signal, t);
          check(signal, t);
          return result.data;
        }
        return Object.freeze({recognize, close});
      } catch (error) {
        close();
        throw error;
      }
    }

    async function recognizeLines(image, {language,layout,signal,onProgress = noop} = {}) {
      if (!languages.has(language)) throw Error(t('language'));
      let session, done = false, fraction = 0;
      const report = value => {
        if (!done && !signal?.aborted) onProgress(fraction = Math.max(fraction, value));
      };
      try {
        session = await print({language, layout:layout ?? null, signal, boxes:true,
          resourceProgress:report, onPage:value => report(0.12 + 0.88 * value)});
        const data = await session.recognize(image);
        return data.blocks || [];
      } finally {
        done = true;
        session?.close();
      }
    }

    async function checkMode(mode) {
      if (!['handwriting','glm','print'].includes(mode)) throw Error(t('mode'));
      if (mode === 'glm' && !await global.navigator.gpu?.requestAdapter({powerPreference:'high-performance'}).catch(() => null))
        throw Error(t('glmUnsupported'));
    }

    async function handwriting({
      mode='handwriting',pack,smartCorrection=true,personalTerms,signal:parent,resourceProgress=noop
    } = {}) {
      const glm = mode === 'glm', errorKey = glm ? 'glmFailure' : 'handFailure';
      if (mode !== 'handwriting' && !glm) throw Error(t('mode'));
      if (!pack) throw Error(t(glm ? 'glmMissing' : 'packMissing'));
      check(parent, t);
      await checkMode(mode);
      smartCorrection = !glm && smartCorrection !== false && smartCorrection !== 'false';
      const index = smartCorrection && buildTermIndex(personalTerms);
      let worker,workerURL;
      const {signal,close} = lifetime(parent, t, () => {
        worker?.terminate();
        if (workerURL) URL.revokeObjectURL(workerURL);
      });
      try {
        const localFile = global.location.protocol === 'file:';
        const paths = glm ? ['js/glm-pack-info.js','js/glm-pack.js'] : ['js/handwriting-pack-info.js'];
        if (localFile) {
          paths.push(glm ? 'js/glm-worker.js' : 'js/handwriting-worker.js');
          if (!glm) paths.push('js/handwriting-preprocess.js');
        }
        await abortable(Promise.all(paths.map(loadScript)), signal, t);
        if (smartCorrection && localFile) {
          resourceProgress(0.022, 'correctionLoad', 'correctionLoad');
          try {
            await abortable(Promise.all(['js/handwriting-correction.js','js/handwriting-correction-data.js'].map(loadScript)), signal, t);
            if (typeof global.createHandwritingCorrection !== 'function' || !global.Pdf4AgentCorrectionData) {
              throw Error('Missing correction data');
            }
          } catch {
            check(signal, t);
            throw Error(t('correctionUnavailable'));
          }
        }
        const parts = glm ? {files:await global.Pdf4AgentGlmPack.read(pack, signal, t, resourceProgress)}
          : await unpack(pack, t, signal, resourceProgress, zip);
        signal?.throwIfAborted();
        resourceProgress(0.09, glm ? 'glmRuntime' : 'runtime', glm ? 'glmRuntime' : 'handRuntime');
        if (global.location.protocol === 'file:') {
          const sources = glm ? [global.Pdf4AgentGlmWorkerSource]
            : [global.ppPreprocess.toString(), '\n', global.Pdf4AgentHandwritingWorkerSource];
          if (smartCorrection) {
            sources.unshift(global.createHandwritingCorrection.toString(), '\n');
            parts.correctionData = global.Pdf4AgentCorrectionData;
          }
          workerURL = URL.createObjectURL(new Blob(sources, {type:'text/javascript'}));
        }
        worker = new Worker(workerURL || asset(glm ? 'js/glm-worker.js' : 'js/handwriting-worker.js'));
        const assets = glm ? Object.values(parts.files) : [...Object.values(parts.runtime), ...Object.values(parts.models)];
        const buffers = [...new Set(assets.map(data => data.buffer))];
        await request(worker, {type:'init', ...parts, smartCorrection, reportProgress:true}, buffers, signal, t, stage => {
          if (glm && stage === 'model') resourceProgress(0.10, 'glmModel', 'glmModel');
          if (stage === 'detector') resourceProgress(0.10, stage, stage);
          if (stage === 'recognizer') resourceProgress(0.11, stage, stage);
          if (stage === 'correction') resourceProgress(0.115, stage, stage);
        }, errorKey);
        check(signal, t);
        let busy = false;
        async function recognize({data:rgba,width,height}, {scale=3,onProgress} = {}) {
          check(signal, t);
          if (busy) throw Error(t(errorKey));
          busy = true;
          try {
            const {lines} = await request(worker, {type:'page',rgba,width,height,scale},
              [rgba.buffer], signal, t, glm ? onProgress : undefined, errorKey);
            check(signal, t);
            return index ? lines.map(line => personalizeLine(line,index)) : lines;
          } finally {
            busy = false;
          }
        }
        return Object.freeze({recognize,close});
      } catch (error) {
        close();
        throw error;
      }
    }
    return Object.freeze({print,recognizeLines,handwriting,checkMode});
  }
  global.Model4AgentOCR = Object.freeze({create,languages:Object.freeze([...languages])});
})(globalThis);
