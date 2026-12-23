# Knowledge4Agent 授權與第三方通知 / Licenses and third-party notices

## 繁體中文

[根目錄 MIT 授權](LICENSE)涵蓋 Knowledge4Agent 原創程式、文件與測試。重新散布時請一併保留下表所列的原始授權、著作權及免責聲明。每個元件依各自的條款提供。

介面從 [Bricks4Agent 公開入口](https://github.com/forself/Bricks4Agent/tree/0420b3d591e5db1d57f0452f74f56726f21326d0/packages/javascript/browser/ui_components)匯入元件，使用相同提交的主題、色票、按鈕與卡片樣式。這份發行只使用專案擁有者授權用於本專案的 Bricks4Agent 原創內容。對應的 Pdf4Agent 快照授權一併保留。未對 Bricks4Agent 上游其他檔案作授權聲明。這份元件組合沒有包含 Bricks4Agent 的 Leaflet 或 html2canvas。

PDF 資源取自 Pdf4Agent 的本機版。原始 PDF.js 瀏覽器與 Worker 模組、字型、CMap、ICC 及解碼器收進同一個可離線讀取的資源檔。另附的傳統 Worker 由 Pdf4Agent 使用 esbuild 從同一份 PDF.js 模組轉換而成，以供離線直接開檔。保留原始模組與其授權標頭。整合至 Pdf4Agent 時可直接沿用該專案的同一份資源檔。

## English

The [project MIT license](LICENSE) covers the original Knowledge4Agent code, documentation and tests. Keep the original license texts, copyright notices and disclaimers below with redistributions. Each third-party component retains its own terms.

The browser UI imports the public [Bricks4Agent entry point](https://github.com/forself/Bricks4Agent/tree/0420b3d591e5db1d57f0452f74f56726f21326d0/packages/javascript/browser/ui_components) and uses the theme, palette, button and card styles from the same revision. The owner-authorized original components in this distribution are also part of the Pdf4Agent snapshot. Its MIT notice is included. This statement makes no license claim about the rest of the upstream repository. Leaflet and html2canvas are excluded from the selected components.

The PDF resources come from the Pdf4Agent portable distribution. It packages the original PDF.js browser and worker modules, fonts, CMaps, ICC data and decoders as locally readable assets. Pdf4Agent also used esbuild to transform the worker into a classic worker for the direct-file edition. Both the original modules and their license headers are preserved. The embedded edition reuses the same resource within Pdf4Agent.

## 隨附原文 / Original texts

| 名稱 / Component | 授權與通知 / Terms and notices |
| --- | --- |
| Bricks4Agent snapshot and Pdf4Agent packaging, © 2026 Pdf4Agent contributors | [MIT](licenses/Pdf4Agent-MIT.txt) · [來源與雜湊 / Source and hashes](vendor/sources.json) |
| PDF.js 5.4.624, © 2024 Mozilla Foundation | [Apache-2.0](licenses/pdfjs.txt) |
| core-js 3.47.0 in PDF.js, © 2014–2025 Denis Pushkarev, 2025 CoreJS Company | [MIT](licenses/core-js-3.47.0-MIT.txt) |
| esbuild 0.28.2 helper code, © 2020 Evan Wallace | [MIT](licenses/esbuild-MIT.txt) |
| Adobe CMaps | [Adobe original terms](licenses/cmaps-LICENSE.txt) |
| ICC 色彩描述檔 / ICC profiles | [CC0 1.0](licenses/iccs-LICENSE.txt) |
| Liberation Sans | [SIL OFL and reserved font names](licenses/standard_fonts-LICENSE_LIBERATION.txt) |
| Foxit / PDFium fonts | [BSD-style license](licenses/standard_fonts-LICENSE_FOXIT.txt) |
| JPEG 2000 | [OpenJPEG](licenses/wasm-LICENSE_OPENJPEG.txt) · [PDF.js adapter](licenses/wasm-LICENSE_PDFJS_OPENJPEG.txt) |
| JBIG2 | [PDFium](licenses/wasm-LICENSE_JBIG2.txt) · [PDF.js adapter](licenses/wasm-LICENSE_PDFJS_JBIG2.txt) |
| qcms | [qcms](licenses/wasm-LICENSE_QCMS.txt) · [PDF.js adapter](licenses/wasm-LICENSE_PDFJS_QCMS.txt) |

