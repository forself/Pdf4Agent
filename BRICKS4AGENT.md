# Pdf4Agent 與 Bricks4Agent

本版鎖定 [forself/Bricks4Agent @ 0420b3d591e5db1d57f0452f74f56726f21326d0](https://github.com/forself/Bricks4Agent/commit/0420b3d591e5db1d57f0452f74f56726f21326d0)。入口維持根目錄 `index.html`，直接使用元件 API。這個專案自行維護編輯器和工具設定，沒有透過 SPA 產生器輸出整個頁面。

## v1.26 啟動與元件生命週期

兩種入口都執行 `portable/app.js`。由 `js/bricks-ui.js` 匯入上游公開入口，建置時移除未使用的匯出。首頁的「查看結果」和「備妥離線快取」沿用 BasicButton，啟動與資源進度使用 Progress，未另建控制項。色彩與尺寸沿用上游主題變數。

`js/engine-loader.js` 列出允許載入的工具群組。`scripts/build-portable.mjs` 產生六個功能檔，透過載入當下的 script 取得同一份元件登錄資料，完成即清除參照。首次啟用時建立編輯器或對話框，後續沿用同一個實例。建置若發現功能檔另外包含 Bricks4Agent、首頁夾帶功能入口或超出大小上限就停止。

執行 `npm run verify:ui` 比對原始碼和上游鎖定版本。使用 `node tests/desk.mjs`、`npm run test:ui` 及 `node tests/file-ui.mjs` 檢查實際視窗。這些檢查從正在顯示的頁面取得控制項，核對元件與登錄建構函式的 instanceof 結果、根節點及其連線狀態。

## 介面責任

| 使用位置 | Bricks4Agent 公開介面 |
| --- | --- |
| 工具卡片、指令、提示 | FeatureCard、BasicButton、Notification |
| 表單、語言和數字草稿 | TextInput、TextArea、NumberInput、Checkbox、Dropdown、Locale |
| 檔案、拍照與離線目錄 | FileInput 的 accept、multiple、capture、directory |
| 文字及底色、影片時間、分割線 | ColorPicker、Slider 的 controlOnly 或 handleOnly 模式 |
| 對話框、可收合區塊、進度 | NativeDialog、Disclosure、Progress |

[主要整合](js/bricks-ui.js) 透過公開匯出註冊實例。重繪時先釋放子元件，關閉可重用的對話框時保留外殼。下拉選單的鍵盤操作及表單值由 Dropdown 處理。數字欄位啟用 preserveInvalidDraft，避免輸入無效時以舊值匯出。啟動進度以獨立的 Progress 公開入口編譯到 `js/boot-meter.js`，載入後銷毀。應用程式匯入官方語系資料，補充繁中、英文及日文翻譯。

主題沿用 `theme.css`、`palette.css`、`BasicButton.theme.css` 和 `FeatureCard.theme.css`。工具卡透過公開的 leading 和 trailing 插槽接收 Canvas 圖示，採用 styleMode 的 stylesheet 模式。元件主題控制字級、顏色及圓角。應用 CSS 保留布局、觸控尺寸、文件工作區和列印排版。Canvas 用於文件、圖示與幾何操作。元件庫建立瀏覽器原生控制項，檔案與資料夾權限仍由瀏覽器管理。Office 與 PDF 引擎在本機運作，授權範圍見 [說明](licenses/PROJECT-LICENSE-SCOPE.md)。

## 更新與稽核

1. 缺少的共用行為先在 Bricks4Agent 新增，執行該專案的測試、元件目錄及樣式檢查後提交。
2. 執行 `node scripts/vendor-bricks.mjs --source ../Bricks4Agent --ref 0420b3d591e5db1d57f0452f74f56726f21326d0` 可重建本版。更新時改用通過測試的新提交，檢閱差異並同步更新說明與授權清單。
3. `npm run verify:ui` 會比對 `lib/SNAPSHOT.json`、`b4a.lock.json`、上游清單工具及實體檔案。只允許有雜湊記錄的素材排除，拒絕本機補丁、未知元件、手寫控制項、私有樣式選擇器、未定義變數和固定外觀。此專案使用根目錄專用稽核，沒有套用以 src/frontend/definitions 為前提的產生器檢查。
4. 請依 [驗證記錄](VALIDATION.md) 執行實際瀏覽器測試。靜態掃描無法涵蓋任意動態程式碼，測試另核對 DOM 所屬實例、對話框中的子控制項與偽造標記。發布 ZIP 驗證會拒絕測試與交付檔案內容不一致的版本。

共匯入 ui_components、page-generator、custom_components 的 767 個檔案，112 個未使用的地圖及圖示素材依雜湊排除。匯入只讀取 Git 已提交物件，使用上游 snapshot-integrity 清單實作，拒絕連結檔和額外檔案。一般使用者無需上游目錄或建置工具。

## English

The application consumes the public component API with a root HTML entry. Both editions use the same locked Git commit and no local library patches. Only the listed unused assets are omitted. Browser controls, keyboard navigation and native dialogs belong to Bricks4Agent. Layout, document rendering and editing geometry belong to Pdf4Agent. The release checks combine source inspection, snapshot hashes, live instance checks and downloaded file comparisons.
