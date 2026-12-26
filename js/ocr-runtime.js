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

  function request(worker, message, transfers, signal, t, onStage, errorKey, gpu) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      let timer;
      const finish = (callback, value) => {
        clearTimeout(timer);
        worker.removeEventListener('message', reply);
        worker.removeEventListener('error', failure);
        worker.removeEventListener('messageerror', failure);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const failure = () => finish(reject, Object.assign(Error(t(errorKey)),{canRetry:true}));
      // Reset this watchdog on each completed band or initialization stage.
      // CPU inference can take considerably longer on low-power devices.
      const watch = () => {
        clearTimeout(timer);
        if (gpu) timer = setTimeout(failure,180000);
      };
      const reply = ({data}) => {
        if (!data) return failure();
        if (data.type === 'progress' || data.type === 'stage') {
          watch();
          try { onStage?.(data.stage, data); }
          catch (e) { finish(reject, e); }
        }
        else if (data.type === 'error') {
          const key = data.code === 'PACK_INVALID' ? 'glmIncorrect'
            : ['glmUnsupported','glmMemory','glmLimit','correctionUnavailable'].includes(data.code) ? data.code : errorKey;
          finish(reject, Object.assign(Error(t(key)),{canRetry:!['PACK_INVALID','glmLimit','correctionUnavailable'].includes(data.code)}));
        }
        else if (message.type === 'init' ? data.type === 'ready' :
          data.type === 'result' && Array.isArray(data.lines)) finish(resolve, data);
        else failure();
      };
      const abort = () => finish(reject, new DOMException(t('cancelled'), 'AbortError'));
      worker.addEventListener('message', reply);
      worker.addEventListener('error', failure);
      worker.addEventListener('messageerror', failure);
      signal?.addEventListener('abort', abort, {once:true});
      watch();
      try { worker.postMessage(message, transfers); } catch { failure(); }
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

  let ppEngine;
  function accelerator(asset) {
    return ppEngine ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const done = () => { clearTimeout(timer); script.onload = script.onerror = null; script.remove(); };
      const fail = () => { done(); reject(Error('Invalid local PP accelerator')); };
      const timer = setTimeout(fail, 45000);
      const path = new URL(asset('js/ocr-accelerator.js'), document.baseURI);
      if (path.protocol !== location.protocol || path.origin !== location.origin) return fail();
      script.src = path.href;
      if (location.protocol !== 'file:') script.integrity = /* SRI */ "sha256-14ogjjo6eGjhYTK//FkXlc8/60h8Q66k+1OntsCJ2sc=";
      script.onerror = fail;
      script.onload = async () => {
        const parts = script.m4aParts;
        delete script.m4aParts;
        try {
          const hashes = /* PARTS */ ["3826b4be5654b2c7c8b1f7f3b2dd6fb370ade1019e9be386b047d1f66b221568","ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec"];
          if (!Array.isArray(parts) || parts.length !== hashes.length) throw Error('Missing parts');
          const verified = await Promise.all(parts.map(async (s, i) => {
            const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s),c=>c.charCodeAt(0));
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            const data = await new Response(stream).arrayBuffer();
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
            if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('') !== hashes[i]) throw Error('Invalid part');
            return new Blob([data],{type:i?'application/wasm':'text/javascript'});
          }));
          done(); resolve(verified);
        } catch { fail(); }
      };
      document.head.append(script);
    }).catch(error => { ppEngine = undefined; throw error; });
  }
  async function hardware() {
    let timer;
    try {
      const adapter = await Promise.race([
        global.navigator.gpu?.requestAdapter({powerPreference:'high-performance'}),
        new Promise(resolve => { timer=setTimeout(()=>resolve(null),10000); })
      ]);
      return Boolean(adapter && !adapter.info?.isFallbackAdapter);
    } catch { return false; }
    finally { clearTimeout(timer); }
  }
  function gpuFailure(e, signal) {
    return e?.canRetry && e.name !== 'AbortError' && !signal.aborted;
  }


  function create({
    backend = 'auto', onBackend = noop,
    asset = path => new URL(path, base).href, loadScript = scriptLoader(asset),
    assets, ocrWorker, zip = global.JSZip, t = key => key
  } = {}) {
    if (!['auto','cpu','gpu','webgpu'].includes(backend)) throw Error(t('mode'));
    function notify(mode, device, reason) {
      try { onBackend(Object.freeze({mode,backend:device,reason})); }
      catch { /* An observer cannot abort or retain a worker. */ }
    }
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
        notify('print','cpu','wasm-only');
        return Object.freeze({recognize, close,backend:'cpu'});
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
    }

    async function handwriting(options={}) {
      const mode=options.mode || 'handwriting';
      const {signal,close}=lifetime(options.signal, t, () => current?.close());
      let current, gpu=false, busy=false;
      async function start(reason) {
        current?.close();
        current=undefined;
        check(signal,t);
        current=await startHandwriting({...options,signal,gpu});
        check(signal,t);
        notify(mode,gpu?'webgpu':'cpu',reason);
      }
      try {
        // Small PP jobs often finish on CPU before WebGPU can compile its first shaders.
        // Provisional breakpoints from 4 small lines and a 20-line composite.
        const small=backend==='auto' && mode==='handwriting' &&
          options.pageCount>0 && options.pageCount<16 && options.documentPixels>0 && options.documentPixels<3000000;
        gpu=!small && backend !== 'cpu' && await abortable(hardware(),signal,t);
        try { await start(gpu?'hardware':small?'short-job':backend==='cpu'?'requested':'unavailable'); }
        catch(e) {
          if (!gpu || !gpuFailure(e,signal)) throw e;
          gpu=false;
          await start('gpu-init');
        }
      } catch(e) { close(); throw e; }
      async function recognize(image, params) {
        check(signal,t);
        if (busy) throw Error(t(mode==='glm'?'glmFailure':'handFailure'));
        busy=true;
        try {
          if (!gpu) return await current.recognize(image,params);
          const {data,width,height}=image;
          if (!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||
              width*height>16000000||data?.byteLength!==width*height*4)
            throw Error(t(mode==='glm'?'glmLimit':'handFailure'));
          // Keep a private copy because posting the page transfers its backing store.
          const retry={data:data.slice(),width,height};
          try { return await current.recognize(image,params); }
          catch(e) {
            if (!gpuFailure(e,signal)) throw e;
            gpu=false;
            try { await start('gpu-run'); }
            catch(error) { close(); throw error; }
            return await current.recognize(retry,params);
          }
        } finally { busy=false; }
      }
      return Object.freeze({recognize,close,get backend(){return gpu?'webgpu':'cpu';}});
    }


    async function startHandwriting({gpu,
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
        let ppGPU;
        try {
          if (gpu && !glm) ppGPU=await abortable(accelerator(asset),signal,t);
          check(signal,t);
          worker = new Worker(workerURL || asset(glm ? 'js/glm-worker.js' : 'js/handwriting-worker.js'));
        } catch(e) { check(signal,t); throw Object.assign(Error(t(errorKey)),{canRetry:true}); }
        const assets = glm ? Object.values(parts.files) : [...Object.values(parts.runtime), ...Object.values(parts.models)];
        const buffers = [...new Set(assets.map(data => data.buffer))];
        await request(worker, {type:'init', ...parts, gpu, ppGPU, smartCorrection, reportProgress:true}, buffers, signal, t, stage => {
          if (glm && stage === 'model') resourceProgress(0.10, 'glmModel', 'glmModel');
          if (stage === 'detector') resourceProgress(0.10, stage, stage);
          if (stage === 'recognizer') resourceProgress(0.11, stage, stage);
          if (stage === 'correction') resourceProgress(0.115, stage, stage);
        }, errorKey, gpu);
        check(signal, t);
        let busy = false;
        async function recognize({data:rgba,width,height}, {scale=3,onProgress} = {}) {
          check(signal, t);
          if (busy) throw Error(t(errorKey));
          busy = true;
          try {
            const {lines} = await request(worker, {type:'page',rgba,width,height,scale},
              [rgba.buffer], signal, t, glm ? onProgress : undefined, errorKey, gpu);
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
