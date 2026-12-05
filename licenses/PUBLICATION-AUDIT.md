# 公開發行授權與隱私稽核

稽核日期：2026-11-29。範圍為前一版 PDF 工具箱的實際交付內容，以及由它建立的 Pdf4Agent 發行副本；沒有修改前一版或 Bricks4Agent 來源庫，也沒有提交或推送。自動核對結果見 [發布稽核報告](../tests/publication-license-audit.json) 及 [上游比對報告](../tests/upstream-license-audit.json)。

## 結論及範圍

Pdf4Agent 可依本次明確授權範圍公開發行：原創程式與擁有者有權授權的隨附 Bricks4Agent 原創部分採 MIT；第三方程式、字型與資料依各自原授權散布。這個結論適用於本副本及通過發布 gate 的 ZIP，不適用於整個舊開發資料夾、Bricks4Agent 上游全庫或另外加入的原生 Office 檔案。

前一版工具箱的 135 個授權／NOTICE／metadata 檔與 752 個 Bricks 快照檔離線核對通過，但沒有根目錄應用授權。Pdf4Agent 已補上 [MIT](../LICENSE) 及 [精確範圍](PROJECT-LICENSE-SCOPE.md)，保留所有外來通知。舊開發資料夾的私人輸出、瀏覽器狀態、node_modules、過時 Android 產物及未准重散布的 Office 原生檔案不應整包公開。

Bricks4Agent 固定來源提交為 `e028057a24644c93034c8befe062e23b6c6bfd81`，來源 [forself/Bricks4Agent](https://github.com/forself/Bricks4Agent)。該來源的根目錄及 browser package 沒有 LICENSE／license 宣告；本次 MIT 依據是擁有者對其自有程式的明確授權，沒有將此事描述成上游全庫既有的 MIT。這份稽核不能獨立證明每一筆上游貢獻的權利鏈；已辨識的外來部分一律排除於原創 MIT 之外。

## 逐類核對與保留條件

| 發行內容 | 本次處理及限制 |
| --- | --- |
| pdf-lib、fontkit、JSZip 與 JavaScript 相依程式 | 保留原 MIT／BSD／ISC／Zlib 等授權和著作權。JSZip 明確選 MIT；其原雙授權全文仍保留，沒有要求本專案選 GPL。舊套件僅附 README 授權者保留原 README 與通用許可參考，不虛構原作者年份。 |
| PDF.js、QPDF、Tesseract／OCR | 保留 Apache-2.0、原 NOTICE 與原生相依通知；Apache 的著作權、通知、修改標示及商標限制仍適用。WASM 採用固定 npm 發布內容，沒有將 upstream 的發布包視為本專案自行重建的證明。 |
| JPEG／libjpeg-turbo | 保留 IJG／BSD／Zlib 原文，並在產品文件加入必要的 Independent JPEG Group 致謝。WebP 的專利授權亦保留。 |
| Noto、PDF.js 標準字型／CMap／ICC／解碼器 | 原 OFL、Adobe、BSD、CC0、MIT 等分別保留。Noto 為固定來源未修改的靜態 OTF；字型仍採 OFL，不單售或改成 MIT，修改字型另須遵守 Reserved Font Name 等條件。 |
| OCR 語言模型 | 固定 tessdata_fast commit 的英文、繁中、日文模型及 Apache-2.0 原文；只 gzip 原檔，已比對解壓後的實際 bytes，沒有聲稱重新訓練。 |
| Bricks4Agent 外來內容 | Leaflet 1.9.4（含原套件五張 PNG）及 html2canvas 1.4.1，連同嵌入相依程式、tslib、Unicode 資料的原始通知完整保留。即使 PDF 工具沒有呼叫，仍依實際隨附內容保留授權。 |
| Bricks 未明來源素材 | 112 張未使用的舊地圖／示意圖與下載圖示，依逐檔路徑、原始 SHA-256 的排除政策不隨附；沒有為不明素材推定授權，也不刪除來源庫素材。 |
| 完整 Office bridge | ZetaJS 1.2.0 的固定 npm bytes 與 MIT 全文保留；frame／Worker 整合碼本次自行撰寫。此 MIT 不適用於原生 LibreOffice／Qt。 |
| 完整 Office 原生引擎 | `soffice.js`、`soffice.wasm`、`soffice.data`、`soffice.data.js.metadata` **禁止隨本次 Git／ZIP／基本預快取散布**。確切 LibreOffice build commit 已知，但 Qt 靜態組建、重新連結與完整對應來源未釐清；通知本身不足以證明重散布條件已滿足。只在使用者選擇完整模式後由瀏覽器直接向原供應商下載並核 SHA，沒有替發布者製作多年來源提供承諾。 |
| 測試素材與工具 | 隨附 fixture 為自行產生的合成文件、色塊及文字，不含私人文件。Node、npm、Playwright、Python、Microsoft Office 等執行環境不隨 Git／ZIP 發行；若另行打包這些工具，必須另行稽核。 |

OpenLibm 的原始通知同時列出 MIT／BSD／ISC 與其測試檔的 LGPL；完整原通知保留，沒有把整個來源誤列為 MIT。上游 QPDF／OCR 的 build／submodule pin 是來源證據，不是獨立可重現建置證明；本專案不聲稱已驗證所有原生連結物件。

fontkit 的兩項 CFF 修正保留原 MIT 標頭、來源提交與精確差異。Bricks 的三項公開 API 修正保留 base／result hash 和 reviewed patch，沒有夾帶來源庫其他未提交變更。上游通知中的歷史產品名、作者姓名與聯絡方式不能因重新命名產品而刪除。

## Primary upstream 比對

v1.6.3 隨附標準字型資料的原作者、Adobe、Unicode、PDFKit 通知，以及 PDF.js 內含的 core-js 3.47.0 授權。稽核會確認 pdf-lib 的檔頭載有上游資料格式變更的說明，並將後續內容逐位元組與 npm 發布包比對。兩份語言文件均連到 ZIP 內的原文。[繁體中文](DEPENDENCY-NOTICES.zh-TW.md) · [English](DEPENDENCY-NOTICES.en.md)

`npm run verify:package` 直接讀取 ZIP 內的授權文件，核對各檔案的長度、SHA-256 與離線資源清單，再測試缺檔、語言檔對調及通知被改寫時能否拒絕發行。

[audit-upstream-licenses.mjs](../scripts/audit-upstream-licenses.mjs) 實際重新取得上游固定版本的授權及發行資產；npm tarball 先比對 registry 發布的 SHA-512，再比對授權或實際檔案。一般字型／圖片／JS／WASM 是逐 bytes，比對 CSS／授權僅容許 CRLF/LF 及首尾空白；抽出的通知必須原文存在於上游檔案。fontkit 同時核對原檔和已記錄的修正結果，gzip 模型核對解壓原檔。

本次 346／346 項授權與實際供應商資產通過；報告逐項記錄來源 URL、套件 integrity、本地與上游 SHA-256、比對方式。所有隨附 vendor runtime、Noto 及 Bricks vendor 資產均有對應，新增未列來源的資產會使 gate 失敗。esbuild 0.28.2 的 MIT 全文也已比對，直接開檔版的可攜資源及產生器隨發行檔提供。可重跑：

```text
node scripts/audit-upstream-licenses.mjs --online
node scripts/audit-upstream-licenses.mjs
node scripts/verify-licenses.mjs
node scripts/audit-publication.mjs --check
```

第一個命令需要網路；後三個可離線執行。`audit-publication.mjs --check` 只檢查，不改寫任何報告或時間戳；不帶參數才更新發布稽核報告。完整解壓且沒有 `.git` 的資料夾改用本目錄的安全遍歷及隨附忽略規則，不需要安裝 Git，也不會誤用祖先資料夾的 Git 倉庫。修改通知、資產、來源定義或授權範圍後須重新檢視，再執行 `node scripts/verify-licenses.mjs --refresh` 更新完整通知 hash 清單，不能只為消除失敗而盲目更新。

主要原始依據包括 [MIT](https://opensource.org/license/mit)、[Apache-2.0 第 4／6 節](https://www.apache.org/licenses/LICENSE-2.0)、[OFL 1.1](https://openfontlicense.org/open-font-license-official-text/)、[Leaflet 1.9.4 原授權](https://raw.githubusercontent.com/Leaflet/Leaflet/v1.9.4/LICENSE)、[html2canvas 1.4.1 原授權](https://raw.githubusercontent.com/niklasvh/html2canvas/v1.4.1/LICENSE) 與 [JSZip 3.10.1 雙授權](https://raw.githubusercontent.com/Stuk/jszip/v3.10.1/LICENSE.markdown)。個別版本及全文來源另見各 JSON 清單。

## 隱私與發布檔案

發布 gate 讀取 Git 實際候選檔案（含已追蹤及未忽略檔案），拒絕私人輸出／node_modules／瀏覽器狀態、私人金鑰、常見 token 格式、使用者家目錄絕對路徑、上述原生 Office 檔名與被排除內容的 hash。發現時只輸出檔案、行號及類別，不輸出可能的秘密本身。標準上游 copyright 聯絡方式保留；公開 fixture 密碼是標示清楚的測試值。

一般 PDF、OCR 與輕量 Office 功能在本機處理。完整模式只 GET 四個固定供應商 runtime URL，請求不帶文件內容、檔名、credentials 或 referrer；供應商仍會接收必要的網路資訊（例如 IP／瀏覽器請求標頭）。沒有把「文件不上傳」誤寫成「完全不會連網」。[ZetaOffice 官方](https://zetaoffice.net/) 的 CDN／付費支援與 beta 可用性條件可能改變；沒有永久免費、永久可用或供應商授權保證。

沒有隨附地圖圖磚或地理資料。快照中未使用的 OSM／NLSC／Carto／地理編碼元件仍含外部服務 URL；若使用者在其他應用啟用，必須另遵守供應商資料、歸屬標示、用量與隱私條件，不能依 Pdf4Agent 的 MIT 推定已取得服務使用權。

定義好的字串掃描不能證明不存在所有形式的個資、秘密、未標示外來程式、專利或第三方權利。這份文件列明本次實際證據、已採措施與未驗證範圍，不提供無條件的法律保證，也不表示上游作者背書。
