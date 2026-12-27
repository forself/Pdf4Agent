# 第三方軟體、字型與資料授權聲明

標準 PDF 字型度量、字元編碼表與 PDF.js 內含 core-js 的著作權、格式變更及再散布條件，請見[繁體中文](licenses/DEPENDENCY-NOTICES.zh-TW.md)。 [English notices for the standard PDF font data and core-js](licenses/DEPENDENCY-NOTICES.en.md)

本文件隨 Pdf4Agent 一同散布。Pdf4Agent 原創程式與本次隨附、專案擁有者有權授權的 Bricks4Agent 原創快照採根目錄 [MIT](LICENSE)，詳見 [授權範圍](licenses/PROJECT-LICENSE-SCOPE.md)。第三方程式、字型與資料維持以下各自的原授權；根目錄 MIT 不取代它們的條件，也不宣稱整個 Bricks4Agent 上游專案採 MIT。請連同 `vendor/licenses/`、字型與 PDF.js 內的原始授權檔一併保留。

## 離線翻譯與日文字型 / Offline translation and Japanese fonts

獨立翻譯包 `Pdf4Agent-translation.zip` 使用 Mozilla 的翻譯模型、Bergamot 推論引擎與載入程式。請保留[繁體中文通知與原始碼取得方式](licenses/translation/README.zh-TW.md)、[MPL-2.0 原文](licenses/translation/MPL-2.0.txt)、[第三方聲明](licenses/translation/THIRD-PARTY.txt)及 [Noto Sans JP 字型授權說明](licenses/translation-font/README.zh-TW.md)。兩個 ZIP 都隨附這些文件。

The standalone translation pack contains Mozilla's translation models, the Bergamot runtime and its loader. Both archives include the [English notices and source instructions](licenses/translation/README.en.md), [source archive](licenses/translation/INFERENCE-SOURCE.zip), [upstream inventory](licenses/translation/UPSTREAM.json), [asset hashes](licenses/translation/SOURCES.json) and [Noto Sans JP notices](licenses/translation-font/README.en.md) with the [SIL Open Font License](licenses/translation-font/OFL.txt). Keep these files with redistributions.

## 選用的 UVDoc 書頁攤平模型 / Optional UVDoc page correction model

獨立模型包 `Pdf4Agent-uvdoc.zip` 使用 PaddlePaddle 依 Apache-2.0 散布的原始 ONNX 權重。瀏覽器僅在記憶體中調整輸出。主程式與模型包均附[繁體中文通知](licenses/uvdoc/README.zh-TW.md)、[模型卡](licenses/uvdoc/Model-Card.md)及[來源清單](licenses/uvdoc/SOURCES.json)。

The separate UVDoc pack contains PaddlePaddle’s original Apache-2.0 model. The browser changes the graph output in memory. The pack and main ZIP include the [English notices](licenses/uvdoc/README.en.md), [Apache-2.0 license](licenses/uvdoc/PaddleOCR-LICENSE.txt) and [original research code’s MIT notice](licenses/uvdoc/UVDoc-MIT.txt).

## 翻頁影片手掌偵測 / Palm detection in video scans

主程式隨附 OpenCV Zoo 發布的 MediaPipe Handpose 手掌偵測模型（Apache-2.0）。FP32 權重以 Base64 無損編碼。請保留[繁體中文通知](licenses/palm/README.zh-TW.md)、[原始授權](licenses/palm/LICENSE.txt)及[上游說明](licenses/palm/Model-Card.txt)。

The main ZIP includes OpenCV Zoo’s Apache-2.0 MediaPipe palm detector. The FP32 model is encoded losslessly in Base64. Retain the [English notice](licenses/palm/README.en.md), [license](licenses/palm/LICENSE.txt) and [upstream README](licenses/palm/Model-Card.txt). See the [source manifest](licenses/palm/SOURCES.json).

## 掃描文件四角偵測 / Document corner detection

主程式的掃描工具隨附 DOCSAID 的 DocAligner LCNet100 模型（Apache-2.0）及 Microsoft ONNX Runtime Web 1.22.0（MIT）。權重和執行檔僅經無損壓縮與編碼。再散布時請保留[繁體中文通知](licenses/scan/README.zh-TW.md)、[原始授權](licenses/scan/DocAligner-LICENSE.txt)、[來源清單](licenses/scan/SOURCES.json)所列的通知與對應原始碼。掃描用的 [Eigen 原始碼及 MPL-2.0 原文](licenses/scan/sources/Eigen-source.zip)和 Microsoft 衍生檔案隨主程式提供，無須下載手寫包。

The main toolkit includes DOCSAID’s DocAligner LCNet100 weights (Apache-2.0) and Microsoft ONNX Runtime Web 1.22.0 (MIT), compressed and encoded without changing the originals. Retain the [English notices](licenses/scan/README.en.md), the upstream licenses and the corresponding source listed in the [inventory](licenses/scan/SOURCES.json). The main ZIP includes the [Eigen source and MPL-2.0 text](licenses/scan/sources/Eigen-source.zip) and Microsoft’s Eigen-derived headers under `licenses/scan/sources/onnxruntime/`.

## PP 手寫智慧校正 / PP handwriting correction

主程式包含由 jieba 詞頻資料（MIT）與 OpenCC 字形對照（Apache-2.0）製作的字對統計及首選字形。修改方式、散布條件及原文見[繁體中文通知](licenses/handwriting-correction/README.zh-TW.md)及[固定來源清單](licenses/handwriting-correction/sources.json)。

The toolkit includes modified jieba word frequencies (MIT) and OpenCC character mappings (Apache-2.0). The notices describe the transformations and redistribution terms and link to the original licenses. [English notices](licenses/handwriting-correction/README.en.md)

## 選用的手寫辨識模型包 / Optional handwriting recognition pack

手寫包隨附 PaddlePaddle 的 PP-OCRv6 偵測與辨識模型、字典、Microsoft ONNX Runtime Web，以及 WebAssembly 標準函式庫的版權與授權。完整來源版本、SHA-256 與字典格式變更說明見[繁體中文通知](licenses/handwriting-pack/README.zh-TW.md)和[來源清單](licenses/handwriting-pack.json)。

The optional pack includes the PP-OCRv6 models, dictionary and ONNX Runtime Web. Both the pack and the main offline ZIP include the third-party notices. [English notices](licenses/handwriting-pack/README.en.md)

手寫模型包內的 `sources/Eigen-source.zip` 提供該版本 ONNX Runtime 所使用的 Eigen 原始碼與 MPL 2.0 原文。Microsoft 修改的兩個 MPL 檔在 `sources/onnxruntime/`，請隨引擎轉交。 The optional pack supplies the corresponding Eigen source and its MPL 2.0 license in `sources/Eigen-source.zip`, plus Microsoft's two Eigen-derived files in `sources/onnxruntime/`. [Upstream Eigen source](https://gitlab.com/libeigen/eigen/-/tree/1d8b82b0740839c0de7f1242a3585e3390ff5f33)

## 直接開檔版的建置

`portable/` 的瀏覽器程式由 esbuild 0.28.2 於建置時產生。其 MIT 著作權與許可全文隨包保留。[esbuild 授權](vendor/licenses/esbuild-MIT.txt)

直接開檔版將原程式、Worker、字型、WASM 與語言模型封裝為瀏覽器可從磁碟讀取的資源。其中 PDF.js 的 PDF Worker 另由 esbuild 將隨附的 pdf.worker.mjs 轉成 classic worker，供本機檔案頁啟動。Apache-2.0、Mozilla 著作權、修改說明與原始模組一併保留。下列原授權及通知也適用於這些重包裝的副本。

## 直接使用的文件處理程式庫

| 程式庫 | 版本 | 散布採用的授權 | 授權及聲明 |
| --- | --- | --- | --- |
| pdf-lib | 1.17.1 | MIT | [原文](vendor/licenses/pdf-lib.txt) |
| @pdf-lib/fontkit | 1.1.1 | MIT；內含其他授權的解碼與相容程式 | [MIT](vendor/licenses/fontkit.txt)、[原 bundle 內的著作權／授權註解](vendor/licenses/fontkit-bundled-original-notices.txt)、[相依套件紀錄](licenses/fontkit-dependencies.json) |
| PDF.js / pdfjs-dist | 5.4.624 | Apache-2.0 | [原文](vendor/licenses/pdfjs.txt)；附屬字型、CMap 與 WASM 見下表 |
| JSZip | 3.10.1 | **選擇 MIT 選項** | [保留原雙授權全文](vendor/licenses/jszip.txt)；原套件另提供 GPLv3 選項，本交付選用 MIT |
| @neslinesli93/qpdf-wasm | 0.3.1 | ISC | [原文](vendor/licenses/qpdf-wasm.txt) |
| QPDF | 12.2.0 | Apache-2.0 | [LICENSE](vendor/licenses/qpdf.txt)、[NOTICE](vendor/licenses/qpdf-notice.md) |
| Tesseract.js | 6.0.1 | Apache-2.0 | [LICENSE](vendor/licenses/ocr/tesseract-js-APACHE-2.0.txt)、原 bundle 通知與相依套件見 OCR 清單 |
| Tesseract.js-core | 6.1.2 | Apache-2.0 與隨附原生程式庫各別授權 | [LICENSE](vendor/licenses/ocr/tesseract-core-APACHE-2.0.txt)、[完整清單](licenses/ocr.json) |
| tessdata_fast 語言模型 | 4.1.0 固定 Git 物件 | Apache-2.0 | [LICENSE](vendor/licenses/ocr/tessdata-fast-APACHE-2.0.txt)；英文、繁中、日文模型只作 gzip，未重新訓練 |
| ZetaJS 包裝程式 | 1.2.0 | MIT | [LICENSE](vendor/office-full/ZETAJS-LICENSE.txt)、[來源與交付政策](licenses/office-full.json) |

程式庫原檔未被去除授權標頭。QPDF 使用的是上游提供的 WASM 組建；組建依據、連結的 zlib／JPEG 與 Emscripten 標準函式庫聲明位於 [WASM 清單](licenses/wasm-dependencies.json) 及 `vendor/licenses/wasm/`。上游 JPEG 組建修補檔也隨附以交代來源變更。

**This software is based in part on the work of the Independent JPEG Group.**

這是隨附 libjpeg／libjpeg-turbo 所需的產品文件致謝。其 IJG、BSD、zlib 授權全文與其他 WASM 工具鏈通知均完整保留；Emscripten 本身採 MIT 選項，libc++／compiler-rt 另依含 LLVM exception 的授權保留。

OCR 的 Leptonica、Tesseract、GIF/JPEG/PNG/TIFF/WebP、openlibm、zlib、Emscripten 與 musl 原文通知在 `vendor/licenses/ocr/`。其來源版本與已發布核心的原生 submodule 依據見 `licenses/ocr.json`；這是保守通知清單，不宣稱獨立重建或驗證過上游 WASM 的完整編譯來源。核心載入器與 WASM 取自同版發布包，保留內容，只將外置 WASM 版本的載入器存為上游動態載入約定的檔名，沒有修改程式內容。OCR 的 JavaScript bundle 依賴著作權與原始 bundle `.LICENSE.txt` 亦完整隨附。

## 字型、色彩資料與 PDF.js 解碼器

| 隨附內容 | 授權／條件來源 |
| --- | --- |
| Noto Sans TC Regular 靜態 OTF，未更動字型內容 | [SIL Open Font License 1.1](fonts/OFL.txt)；字型維持 OFL，不另行單售或改作其他授權；[固定來源及 SHA](fonts/SOURCE.json) |
| Liberation Sans 標準字型 | [原 OFL 及 Reserved Font Names 聲明](vendor/pdfjs/standard_fonts/LICENSE_LIBERATION) |
| Foxit／PDFium 標準字型 | [原 BSD-style 授權](vendor/pdfjs/standard_fonts/LICENSE_FOXIT) |
| Adobe CMap 資料 | [原 Adobe 再散布授權與聲明](vendor/pdfjs/cmaps/LICENSE) |
| ICC 色彩描述檔 | [CC0 1.0 原文](vendor/pdfjs/iccs/LICENSE) |
| OpenJPEG | [BSD-2-Clause 原文](vendor/pdfjs/wasm/LICENSE_OPENJPEG)，[PDF.js wrapper 聲明](vendor/pdfjs/wasm/LICENSE_PDFJS_OPENJPEG) |
| JBIG2 解碼器／PDFium | [BSD-3-Clause 原文](vendor/pdfjs/wasm/LICENSE_JBIG2)，[PDF.js wrapper 聲明](vendor/pdfjs/wasm/LICENSE_PDFJS_JBIG2) |
| qcms 色彩轉換 | [MIT-style 原文](vendor/pdfjs/wasm/LICENSE_QCMS)，[PDF.js wrapper 聲明](vendor/pdfjs/wasm/LICENSE_PDFJS_QCMS) |

## Bricks4Agent 快照中的第三方內容

Bricks4Agent 為使用者自己的專案；這裡只列出其快照中另外隨附的第三方部分。即使 PDF 工具沒有執行下列程式，因為程式碼仍隨快照散布，也保留對應通知。

| 項目 | 版本 | 授權 |
| --- | --- | --- |
| Leaflet 與原套件內的圖示 | 1.9.4 | [BSD-2-Clause](vendor/licenses/bricks-leaflet-1.9.4-LICENSE.txt) |
| html2canvas | 1.4.1 | MIT，完整路徑與聲明見下列清單 |
| css-line-break、text-segmentation、utrie、base64-arraybuffer | 依上游 html2canvas 組建鎖定版本 | MIT |
| tslib 輔助程式 | 上游組建版本 | 0BSD |
| 衍生 Unicode 資料表 | 依原始通知 | Unicode-DFS-2016 |

完整版本、著作權、來源網址、散布檔案與授權全文位置記錄於 [Bricks4Agent 第三方清單](licenses/bricks-third-party.json)。原 bundle 的著作權通知也保留於 `vendor/licenses/bricks-*`。

快照另有 112 個與 PDF 工具無關的地圖與圖示素材，**沒有隨此交付散布**。排除路徑、原始 SHA-256 與理由記錄於 [排除政策](scripts/bricks/distribution-exclusions.json) 及 `lib/SNAPSHOT.json`；來源專案中的素材未刪除，也未替它們假設任何授權。

## 完整 Office 模式的供應商引擎

ZIP 只包含 MIT 的 ZetaJS bridge 及應用的 frame／Worker 整合來源，**不包含** `soffice.js`、`soffice.wasm`、`soffice.data` 或其檔案系統中繼資料。使用者明確執行完整模式後，瀏覽器才直接向 ZetaOffice 原供應商取得這四個未修改的檔案，逐項核對長度及 SHA-256，再於瀏覽器快取。文件不會上傳。

原生引擎的 LibreOffice 核心是 MPL-2.0，Qt 與其他原生相依程式各有 LGPL／GPL／BSD／字型等條件，不能以 ZetaJS 的 MIT 取代。已找到確切 LibreOffice build commit，但上游公開資料不足以確認該二進位的完整 Qt 建置版本與重新連結來源；本交付因此不重散布這組原生二進位，也不製作未獲授權的多年原始碼提供承諾。

[Office 清單](licenses/office-full.json) 區分實際散布的 MIT 原始碼與由供應商直接提供的原生內容，保留原始來源、137 個供應商 VFS 字型路徑及已取得的聲明。`vendor/licenses/office-full/` 包含 MPL、LGPL、GPL、Qt、Emscripten、上游完整第三方通知及來源／重建指引，供查核；這不代表已獨立驗證過上游二進位的可重現建置或滿足自行重散布所需的全部條件。

ZetaOffice 官方目前說明 CDN／支援服務處於 beta 並提供付費服務，沒有永久免費或可用性保證。直接供應商下載的資源不納入本工具的 ZIP 與基本靜態預快取。若要自行託管原生引擎，需另外完成該次組建的散布、對應原始碼與重新連結條件核對。

## 壓縮、polyfill 與 bundle 內的相依程式

[runtime-packages.json](licenses/runtime-packages.json) 保存直接套件與已安裝相依套件的版本、授權、來源及通知位置。pako、standard-fonts、UPNG、tslib、lie、immediate、readable-stream、Node 相容輔助程式等通知位於 `vendor/licenses/dependencies/`。

[fontkit-dependencies.json](licenses/fontkit-dependencies.json) 另保留 fork 上游建置鎖檔可辨識之 Brotli、restructure、Unicode trie、Buffer 等相依程式通知。這是對 bundle 的保守補充通知集合；沒有聲稱每一個列出的建置版本都會在本工具執行。Google Brotli 的 Apache-2.0 著作權標頭與 Node 相容程式的通知，另由原始未壓縮 bundle 保留在 `fontkit-bundled-original-notices.txt`。

部分舊 npm 發布包只有 README 的 MIT 聲明；該原始 README 與套件作者資訊照原樣保留，通用 MIT 許可／免責文字另附於 `vendor/licenses/MIT-permission-reference.txt`。沒有替原作者虛構著作權年份或把別的套件作者當成其著作權人。

Node.js、npm、Playwright 是開發或測試環境工具；這份 ZIP 不散布其執行檔或 `node_modules`。若另行將它們打包交付，需另外保留該次實際散布內容的授權與第三方通知。

## 變更與核對

fontkit 的 CFF 子集編碼有兩個經原生 PDF 引擎確認的缺陷：header 的 `offSize` 超出有效範圍，以及返回先前 FontDict 時選錯子常式集合。交付保留原 MIT 標頭與全文，回移官方上游固定提交中的兩項通用修正，另修正一處 FDSelect 範圍查找，讓每段範圍的第一個字形使用正確的子常式集合，沒有依字元硬編碼。修改前後 SHA、五段精確差異、來源提交與 CFF 規格記錄於 `licenses/fontkit-patch.json`；`scripts/patch-fontkit.mjs` 可離線核對及重建。其他第三方處理原檔保持原樣。

應用的設定、WASM 載入與 Worker 程式為整合碼。Bricks4Agent 的元件修正已包含於上游提交，來源與排除清單見 BRICKS4AGENT.md。

The Bricks4Agent snapshot contains committed upstream controls with no local code patches. See BRICKS4AGENT.md for the pinned source and excluded assets.

離線執行 `npm run verify:licenses` 可核對必需的授權／NOTICE、通知檔雜湊、已知供應商檔案及 112 項素材排除。授權全文是適用條件的原始依據，本清單用於查找與散布核對，不取代原文。

## GLM-OCR 獨立離線包 / Optional GLM-OCR pack

GLM-OCR 模型與 ONNX 轉換版採 MIT。選用包保留模型卡、執行環境通知、Eigen 的 MPL-2.0 對應原始碼及其取得方式。散布時請保留原文與適用通知。[繁體中文授權說明](licenses/glm-pack/README.zh-TW.md)

The optional GLM-OCR pack includes the original model cards, runtime notices and corresponding MPL-2.0 source. The English guide identifies each component's terms and locates the source inside the offline ZIP. [English license notices](licenses/glm-pack/README.en.md)

### Knowledge4Agent 1.4.0

內含 [Knowledge4Agent](https://github.com/forself/Knowledge4Agent) 的 [MIT 授權](knowledge/LICENSE)、[中英文第三方聲明](knowledge/THIRD_PARTY_NOTICES.md)及附帶授權原文。整合頁面共用 Pdf4Agent 的 PDF.js。

The embedded Knowledge4Agent application retains its MIT copyright notice and third-party license texts. The integrated page uses the shared PDF.js file. See the [snapshot](knowledge/SNAPSHOT.json) for exact hashes.

### 本機運算與元件授權 / Local inference and components

本版保留 [Bricks4Agent 原創程式碼的 MIT 授權](licenses/Bricks4Agent-MIT.txt)。Google Material Design Icons 在元件中轉為路徑資料，採 [Apache-2.0](knowledge/licenses/Apache-2.0.txt)。詳見[知識庫授權](knowledge/THIRD_PARTY_NOTICES.md)。[文件引擎通知](licenses/model4agent-engine-notices.md)涵蓋 ONNX Runtime Web、GLM-OCR 的 CPU 適配及翻譯載入器修改。原翻譯包中的 MPL-2.0 授權與原始碼均應一併保留。

Retain the [Bricks4Agent MIT license](licenses/Bricks4Agent-MIT.txt) and [Apache-2.0 license](knowledge/licenses/Apache-2.0.txt) for the adapted Google Material Design Icons paths. See the [document engine notices](licenses/model4agent-engine-notices.md) for ONNX Runtime Web, the GLM-OCR CPU adapter and the modified translation loader. The original translation pack includes the MPL-2.0 license and corresponding source.

### Model4Agent 1.7.2

工具箱採用 Model4Agent 維護的[文件處理程式](scripts/model4agent.json)。散布時請保留 Model4Agent 的授權文件，以及各辨識、掃描、翻譯與問答功能所附第三方通知。各模型及第三方程式依各自的授權條件使用。

The toolbox includes [document engines maintained by Model4Agent](scripts/model4agent.json). Retain the Model4Agent license and all notices accompanying OCR, scanning, translation and document Q&A. Model weights and third-party libraries retain their respective licenses.

「文件問答」內含 [Model4Agent](https://github.com/forself/Model4Agent) 的檢索引擎、模型清單、管理介面及驗證程式。請保留 [MIT 授權](knowledge/models/LICENSE)、[第三方聲明](knowledge/models/THIRD_PARTY_NOTICES.md)、[模型與執行環境的中英文通知](knowledge/models/model-notices/README.md)及各項授權原文。原有 [Qwen 0.5B 離線包通知](knowledge/models/model-notices/Qwen-original.md)仍適用於該版本。

Document Q&A includes the [Model4Agent retrieval engine, catalogue, panel and verifier](knowledge/models/SNAPSHOT.json). Keep the [MIT license](knowledge/models/LICENSE), [third-party notices](knowledge/models/THIRD_PARTY_NOTICES.md), [bilingual guide and license texts](knowledge/models/model-notices/README.md). Model weights and inference engines for these optional packs ship separately and retain their own terms. See also the [original Qwen 0.5B pack notices](knowledge/models/model-notices/Qwen-original.md).

Model4Agent 另附[連線介面與本機轉接程式說明](knowledge/models/CONNECT.md)。Ollama 和 LM Studio 需另行安裝。線上模型服務由使用者自行選擇並依各服務條款使用。此 ZIP 不含各服務的模型或金鑰。

Model4Agent includes an [optional local relay and connector guide](knowledge/models/CONNECT.md). Install Ollama or LM Studio separately when needed. Users select external services under the respective providers’ terms. Those services’ weights and credentials are outside this distribution.
