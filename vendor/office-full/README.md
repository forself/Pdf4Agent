# 完整 Office 引擎

`js/office-full.js` 只在使用者明確執行完整模式時建立本機 iframe。`frame.js` 從官方 ZetaOffice CDN 直接取得四份固定公開資源，逐份驗證位元組數與 SHA-256，再以 Blob URL 啟動 LibreOffice。文件資料只傳入本機 iframe／Worker 的記憶體檔案系統，不傳送至供應商。

本目錄**沒有** `soffice.js`、`soffice.wasm`、`soffice.data` 或 `soffice.data.js.metadata`。ZIP 與網站的預先離線快取也不得包含它們。`RUNTIME.json` 是版本與來源記錄，不是將整個原生引擎改採 MIT 授權的聲明。隨附的 `zeta.js`、`zetaHelper.js` 依原始 MIT 授權提供，通知位於 `ZETAJS-LICENSE.txt`。

輸出為一般 PDF，明確停用未驗證的 PDF/UA／特殊可及性標記；不宣稱符合 PDF/UA。原始文件的文字、表格、圖片、列印設定與頁面／投影片配置由原生 LibreOffice 匯入及匯出，仍需檢查字型替代與複雜版面。

第一次執行需要網路及約 263 MB 引擎儲存空間，另需足夠的執行記憶體。完整模式需要 COOP `same-origin`、COEP `require-corp`、SharedArrayBuffer 及 WebAssembly。應用程式的主要頁面維持原有 CSP；Embind 需要的 `unsafe-eval` 僅存在此不可見引擎頁面的 CSP。

瀏覽器原生引擎快取名為 `pdf-toolbox-office-full-v1`；每個鍵包含資源雜湊，讀取快取時仍核對內容。快取完成後可重用；系統清除資料、儲存空間不足或未快取應用程式本身，都可能影響離線重新開啟。`runtimeCached`／`offlineReady` 表示這四份引擎資源已快取，應用程式靜態資源另由工具箱的 Service Worker 管理。快取不完整時，成功結果附有 `warningKeys` 與可重新翻譯的 `warnings`。

官方公開示範與 ZetaJS helper 使用此 CDN；官方網站亦說明 CDN／自架選項、開放測試狀態及付費方案。本專案未承諾供應商永久免費或持續供應。若上游檔案變更，雜湊核對會停止載入，需經重新核對後更新版本記錄。

開發檢查：`node scripts/vendor-office-full.mjs --verify`。重建 MIT bridge：`node scripts/vendor-office-full.mjs`。只有開發審核需要原生檔案時，才使用 `--download-runtime`；檔案會寫到不交付的 `output/office-full-private/`。`--refresh` 需配合來源與授權清單重新審核，不能自動視為准許原生再散布。

來源與授權詳見 `licenses/office-full.json`、`vendor/licenses/office-full/README.md` 及 `SOURCES.md`。
