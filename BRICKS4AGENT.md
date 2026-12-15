# B4A／Bricks4Agent 整合

使用 [Bricks4Agent](https://github.com/forself/Bricks4Agent) 的已提交元件庫，以根目錄 `index.html` 為入口。B4A 在此指專案擁有者自己的 Bricks4Agent 專案，不是 Android 開發工具。本次隨附且擁有者有權授權的原創程式採 MIT；第三方內容保留原授權，詳見 [授權範圍](licenses/PROJECT-LICENSE-SCOPE.md) 與 [第三方通知](THIRD_PARTY_NOTICES.md)。不宣稱整個上游專案已採 MIT。

## 整合方式

- `index.html` 載入 `lib/ui_components/theme.css`，以 ES module 載入 `js/app.js`。
- `js/bricks-ui.js` 從各元件的公開入口匯入 BasicButton、FeatureCard、Notification、TextInput、NumberInput、Dropdown、Checkbox、Progress、Locale，避免開啟工具箱時載入未使用的編輯器、地圖和圖表。完整的 Bricks4Agent 快照仍保留在 ZIP 中。
- 工具卡片、操作按鈕、通知、設定欄位、勾選與進度實際呼叫元件 API；重繪時銷毀舊實例。工具／欄位由 `js/tool-config.js` 宣告，不複製元件 HTML，不使用私有元件 CSS 選擇器或 `_private` API。
- 原生 File input、Canvas 與 FormData 負責檔案流程，沒有外部 UI 框架。
- 應用樣式引用 `--cl-*` token，明暗模式使用 `data-theme`，應用圖示不使用 SVG。
- CSP 不開放 JavaScript eval、inline script 或任意 inline style；`wasm-unsafe-eval` 僅供文件處理 WebAssembly 編譯。HTML 轉 PDF 使用的未修改 html2canvas 會建立一段固定的偽元素樣式，只以該段原文的 SHA-256 精確放行，沒有啟用 `unsafe-inline`。
- 選用的完整 Office 引擎另在隱藏 iframe 執行；其頁面以獨立 CSP 開放該原生組建需要的 eval／Qt 樣式，供應商程式在核對 SHA 後才執行。這不是 Bricks UI 的樣式或元件替代，主頁 CSP 不放寬。輕量／完整兩種模式均使用相同 Bricks4Agent Dropdown 選擇，確認後才載入。

## 可攜快照

- 固定提交 `e028057a24644c93034c8befe062e23b6c6bfd81`。
- `b4a.lock.json` 固定來源 tree；`lib/SNAPSHOT.json` 包含逐檔大小與 SHA-256。
- `lib/` 含 ui_components、page-generator 與 custom_components，共 752 個實體檔案；沒有 junction 或 symlink。112 個未使用且無法確認散布權利的圖檔明確排除，來源與 SHA-256 見 `distribution-exclusions.json`，不刪除來源庫內容。
- 基底匯出已提交 Git 物件，排除來源其他未提交變更；再套用經核對的 FeatureCard、Dropdown、NumberInput 三項公開 API 修正。`localPatches` 明確記錄在 lock／snapshot，包含修正前後 SHA-256。
- 這是保留根目錄 `index.html` 的消費端 adapter，不宣稱執行過官方 create-project／publish。官方 snapshot-integrity 工具保留於 `scripts/bricks/`。

離線核對：`npm run verify:bricks`。

這三項公開 API 修正在前一版工具箱開發時已測試，快照只帶入明確記錄的修正；建立 Pdf4Agent 發行副本及本次授權稽核均不修改來源庫。NumberInput 的 `preserveInvalidDraft` 為選用公開選項，預設關閉；此應用啟用以保留無效編輯內容並阻止錯誤匯出。元件公開 API 的修正及測試記錄見 `VALIDATION.md`。

OneDrive 在某些環境的 Dirent 會把一般雲端檔案誤報為符號連結。消費端核對程式使用 lstat 驗證真實檔案，再以逐位元組暫存副本交給未修改的官方 inventory 工具核對；真正的 symlink 仍拒絕。此相容處理不修改元件來源或官方驗證 helper。

重建快照：先取得你有權使用的 Bricks4Agent Git 來源，再執行 `node scripts/vendor-bricks.mjs --source <本機來源路徑> --ref e028057a24644c93034c8befe062e23b6c6bfd81`。一般使用者不需重建；隨附快照可直接離線核對。

交付資料夾可獨立搬移，執行時不需要 Bricks4Agent 來源庫。PDF 解析、轉換、字型嵌入、ZIP 與加解密由本機 pdf-lib、PDF.js、fontkit、JSZip、QPDF WASM 處理；這些是應用層文件引擎，沒有加入 Bricks4Agent 核心，也不是替代 UI 框架。

舊工具箱的 Android 誤解產物、私人開發輸出、瀏覽器狀態、`node_modules` 與完整 Office 原生供應商檔案不包含於此 Git／ZIP 發行。未使用的地圖元件雖保留來源碼，但其外部地圖、圖磚、地理編碼服務並未隨附或獲本專案重新授權；若另行使用須遵循原供應商的服務及資料條件。
