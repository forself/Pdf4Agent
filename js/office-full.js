/* Optional full LibreOffice WASM conversion; the runtime is loaded only on use. */
(function(global){
  'use strict';
  const scriptURL=document.currentScript.src;
  const frameURL=new URL('../vendor/office-full/frame.html',scriptURL);
  const copy={
    'zh-TW':{unsupported:'完整引擎需要可用的 WebAssembly、Worker 與 SharedArrayBuffer。',isolation:'完整引擎需要跨來源隔離。請使用隨附伺服器，或設定 COOP: same-origin、COEP: require-corp 後重新載入。',invalid:'請選取一份有效的 DOCX、XLSX 或 PPTX。',cancelled:'已取消完整引擎轉換。',loading:'正在載入完整 Office 引擎（首次從官方下載約 263 MB，之後讀取快取）…',converting:'正在以 LibreOffice 轉換文件…',done:'完整引擎轉換完成。',timeout:'完整引擎等待逾時，請確認裝置記憶體及本機資源，或改用輕量模式。',failed:'完整引擎無法轉換此文件，請檢查檔案、密碼及可用記憶體。',network:'無法下載官方完整引擎。首次使用需要網路；快取完成後才能離線使用。',integrity:'官方引擎內容與固定版本不符，已停止載入。請更新經核對的引擎版本資料。'},
    en:{unsupported:'The full engine needs WebAssembly, Worker and SharedArrayBuffer.',isolation:'The full engine needs cross-origin isolation. Use the supplied server, or set COOP: same-origin and COEP: require-corp, then reload.',invalid:'Choose a valid DOCX, XLSX or PPTX file.',cancelled:'Full-engine conversion cancelled.',loading:'Loading the full Office engine (first use downloads about 263 MB from the provider; later uses cache)…',converting:'Converting with LibreOffice…',done:'Full-engine conversion complete.',timeout:'The full engine timed out. Check device memory and local assets, or use lightweight mode.',failed:'The full engine could not convert this document. Check the file, password and available memory.',network:'Cannot download the official full engine. First use needs internet; offline use requires a complete cache.',integrity:'The official runtime does not match the pinned version. Loading stopped; update the reviewed runtime manifest.'},
    ja:{unsupported:'完全エンジンには WebAssembly、Worker、SharedArrayBuffer が必要です。',isolation:'完全エンジンにはクロスオリジン分離が必要です。付属サーバーを使うか、COOP: same-origin と COEP: require-corp を設定して再読込してください。',invalid:'有効な DOCX、XLSX、PPTX を1件選択してください。',cancelled:'完全エンジンの変換をキャンセルしました。',loading:'完全 Office エンジンを読込中（初回は公式配信元から約 263 MB、以降はキャッシュ）…',converting:'LibreOffice で文書を変換中…',done:'完全エンジンの変換完了。',timeout:'完全エンジンがタイムアウトしました。メモリとローカル資源を確認するか、軽量モードを使用してください。',failed:'完全エンジンで変換できません。ファイル、パスワード、空きメモリを確認してください。',network:'公式エンジンを取得できません。初回はインターネットが必要です。完全なキャッシュ後にオフラインで使用できます。',integrity:'公式エンジンが固定バージョンと一致しないため停止しました。確認済みのバージョン情報を更新してください。'}
  };
  const cacheWarning={'zh-TW':'完整引擎尚未完整快取（可能是儲存空間不足），此次仍已完成轉換；下次使用可能需要網路。',en:'The full engine was not completely cached (storage may be full). This conversion succeeded; the next use may need internet.',ja:'完全エンジンのキャッシュが未完了です（保存容量不足の可能性）。今回の変換は完了しましたが、次回は通信が必要な場合があります。'};
  const stages={
    'zh-TW':{font:'正在讀取本機中日文字型…',manifest:'正在讀取 Office 引擎資源清單…',download:'正在從官方下載 {file}',cache:'正在從快取讀取 {file}',verify:'正在核對 {file} 的 SHA-256',store:'正在儲存 {file} 至快取',startup:'正在啟動 LibreOffice 引擎…'},
    en:{font:'Loading the local CJK font…',manifest:'Reading the Office runtime manifest…',download:'Downloading {file} from the provider',cache:'Reading {file} from cache',verify:'Checking SHA-256 for {file}',store:'Saving {file} to cache',startup:'Starting LibreOffice…'},
    ja:{font:'ローカルの CJK フォントを読み込み中…',manifest:'Office エンジンのリソース一覧を読み込み中…',download:'公式配信元から {file} をダウンロード中',cache:'キャッシュから {file} を読み込み中',verify:'{file} の SHA-256 を検証中',store:'{file} をキャッシュに保存中',startup:'LibreOffice エンジンを起動中…'}
  };
  function localeFor(options){const locale=String(options.locale||'zh-TW');return copy[locale]?locale:locale.startsWith('en')?'en':locale.startsWith('ja')?'ja':'zh-TW';}
  function translator(options){return copy[localeFor(options)];}
  function translateWarnings(keys,locale='zh-TW'){return Array.from(keys||[],key=>key==='office-full-cache-incomplete'?cacheWarning[localeFor({locale})]:String(key));}
  function fail(code,message){const error=new Error(message);error.code=code;return error;}
  function inputBytes(value){if(value instanceof Uint8Array)return value;if(value instanceof ArrayBuffer)return new Uint8Array(value);if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength);return null;}
  function nameFor(file,options){return String(options.outputName||String(file.name||'document').replace(/\.(?:docx|xlsx|pptx)$/i,'')).replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^\.+/,'').slice(0,120)+'.pdf';}
  async function process({format,file,options={},onProgress,signal}={}){
    const t=translator(options),data=inputBytes(file?.bytes);
    if(signal?.aborted)throw new DOMException(t.cancelled,'AbortError');
    if(!['docx','xlsx','pptx'].includes(format)||!data?.length)throw fail('OFFICE_INVALID_INPUT',t.invalid);
    if(!global.crossOriginIsolated)throw fail('OFFICE_ISOLATION_REQUIRED',t.isolation);
    if(!global.WebAssembly||!global.Worker||!global.SharedArrayBuffer||!global.Atomics)throw fail('OFFICE_UNSUPPORTED',t.unsupported);
    const id=crypto.randomUUID(),iframe=document.createElement('iframe');
    iframe.hidden=true;iframe.title='Local Office conversion engine';iframe.src=frameURL.href;
    const timeout=Number.isFinite(Number(options.timeoutMs))?Math.min(600000,Math.max(10000,Number(options.timeoutMs))):240000;
    const textProgress=(current,key,resource)=>onProgress?.({current,total:4,message:t[key],formatMessage:locale=>translator({locale})[key],resource});
    textProgress(0,'loading',{phase:'office-frame'});
    return new Promise((resolve,reject)=>{
      let settled=false,timer;
      const finish=(error,outputs)=>{
        if(settled)return;settled=true;clearTimeout(timer);global.removeEventListener('message',receive);signal?.removeEventListener('abort',cancel);
        try{iframe.contentWindow?.postMessage({type:'office-dispose',id},location.origin);}catch(_){}
        iframe.remove();if(error)reject(error);else resolve(outputs);
      };
      const cancel=()=>finish(new DOMException(t.cancelled,'AbortError'));
      const receive=event=>{
        if(event.origin!==location.origin||event.source!==iframe.contentWindow||event.data?.id!==id)return;
        const message=event.data;
        if(message.type==='office-progress'){
          const {phase,loaded,total}=message;
          if(phase==='converting'){textProgress(3,'converting');return;}
          const label=stages[localeFor(options)][phase];
          if(typeof label!=='string')return;
          const resource={phase:'office-'+phase};
          if(Number.isFinite(loaded)&&total>0)Object.assign(resource,{loaded,total,unit:'bytes'});
          const file=message.name?message.name+' ('+message.index+'/'+message.count+')':'';
          let current=0.2;
          if(phase==='font')current=total?0.2*loaded/total:0;
          else if(phase==='startup')current=2.85;
          else if(Number.isFinite(message.fraction))current+=2.6*message.fraction;
          const formatMessage=locale=>stages[localeFor({locale})][phase].replace('{file}',file);
          onProgress?.({current,total:4,message:label.replace('{file}',file),formatMessage,resource});return;
        }
        if(message.type==='office-result'){
          const output=inputBytes(message.bytes);if(!output||output.length<100||new TextDecoder().decode(output.subarray(0,5))!=='%PDF-'){finish(fail('OFFICE_CONVERSION_FAILED',t.failed));return;}
          const warningKeys=message.runtimeCached?[]:['office-full-cache-incomplete'],warnings=translateWarnings(warningKeys,localeFor(options));
          onProgress?.({current:4,total:4,message:t.done,runtimeCached:message.runtimeCached,warnings,warningKeys});finish(null,[{name:nameFor(file,options)||'document.pdf',bytes:output,mime:'application/pdf',runtimeCached:message.runtimeCached,offlineReady:message.runtimeCached,warnings,warningKeys}]);
        }else if(message.type==='office-error')finish(fail(message.code||'OFFICE_CONVERSION_FAILED',message.code==='OFFICE_RUNTIME_DOWNLOAD'?t.network:message.code==='OFFICE_RUNTIME_INTEGRITY'?t.integrity:t.failed));
      };
      global.addEventListener('message',receive);signal?.addEventListener('abort',cancel,{once:true});
      iframe.onload=()=>{if(settled)return;const transfer=data.slice();iframe.contentWindow.postMessage({type:'office-start',id,format,bytes:transfer.buffer},location.origin,[transfer.buffer]);};
      iframe.onerror=()=>finish(fail('OFFICE_RUNTIME_LOAD_FAILED',t.failed));
      timer=setTimeout(()=>finish(fail('OFFICE_TIMEOUT',t.timeout)),timeout);
      document.body.append(iframe);if(signal?.aborted)cancel();
    });
  }
  global.PDFOfficeFull=Object.freeze({process,translateWarnings});
})(window);
