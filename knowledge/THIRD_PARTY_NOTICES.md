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

## 選用的本機模型 / Optional local generation

[模型離線包的中英文聲明與來源](models/model-notices/Qwen-original.md)涵蓋 Qwen2.5 0.5B Instruct（Apache-2.0）、wllama 4.1.0 與 llama.cpp（MIT）及其相依元件。模型與推論程式另行提供，主程式只內含驗證及載入程式與授權文件。

The [optional pack notices](models/model-notices/Qwen-original.md) identify the unchanged Qwen GGUF weights, bundled wllama binding, llama.cpp runtime and additional attributions. The app includes a local verifier and loader. The independent model ZIP carries the runtime and weights under their original terms.

## 模型管理中心 / Model manager

本專案引用 [Model4Agent](https://github.com/forself/Model4Agent) 的目錄、檢索與問答引擎、載入程式、控制面板和樣式。隨附 [MIT 授權](models/LICENSE)、[中英文聲明](models/THIRD_PARTY_NOTICES.md)、[各模型及推論引擎的原始授權與來源](models/model-notices/README.md)及[檔案雜湊與提交版本](models/SNAPSHOT.json)。選用的語言模型、向量模型和重排序模型由使用者另行下載，適用各自的條款。

The catalog, retrieval and answer engine, loader, control panel and stylesheet come from Model4Agent. This distribution includes the [MIT license](models/LICENSE), [bilingual notices](models/THIRD_PARTY_NOTICES.md), [original licensing and sources for the optional packs](models/model-notices/README.md) and [pinned source revision and file digests](models/SNAPSHOT.json). Optional LLM, embedding and reranking packs are separate downloads and retain their respective terms.

## 選用的服務連線 / Optional service connections

問答連線介面、隔離頁面和本機轉接程式來自 Model4Agent，隨附其 [MIT 授權](models/LICENSE)、[來源及聲明](models/THIRD_PARTY_NOTICES.md)與[使用說明](models/CONNECT.md)。本發行未附 Ollama、LM Studio、外部模型權重或商用服務的金鑰。第三方名稱僅用於識別相容介面。外部服務與自行下載的模型分別依提供者的條款使用。

Model4Agent provides the connection controls, isolated bridge and optional local relay. Its [MIT license](models/LICENSE), [attribution](models/THIRD_PARTY_NOTICES.md) and [setup guide](models/CONNECT.md) accompany this release. Ollama, LM Studio, external model weights and cloud API credentials are not bundled. Third-party names identify compatible interfaces. External services and separately acquired models retain their respective terms.
