# 文件模型運算引擎授權通知 / Document engine notices

## 繁體中文

Model4Agent 與 Pdf4Agent 的整合程式採 MIT。各上游程式、模型與字型保留各自的授權條件。重新散布時請保留原始聲明、原始碼取得方式及授權全文。

### OCR

- PP-OCRv6 加速資源 `js/ocr-accelerator.js` 使用 Microsoft [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1)（MIT）。以 esbuild 打包、縮小 WebGPU JavaScript，並將未修改的 asyncify WebAssembly 執行檔及 JavaScript 分別以 gzip 與 Base64 封裝。保留 `model-notices` 內的 `ort-MIT.txt`、`ort-ThirdPartyNotices.txt`、`esbuild-MIT.txt` 和 `README.md`（含 Eigen 原始碼與上游修改連結）。Pdf4Agent 中的位置是 `knowledge/models/model-notices`。
- PP-OCRv6 的偵測、辨識模型與字典沿用 PaddlePaddle 的 Apache-2.0。GLM-OCR 及其 ONNX 轉換沿用 MIT。GLM 的 CPU 嵌入運算圖由 Model4Agent 建立，直接讀取驗證過的原始 Q4 權重。模型權重與選用包未經本次變更。請保留 `Pdf4Agent-handwriting.zip` 與 `Pdf4Agent-glm-ocr.zip` 的原始授權和第三方通知，包含 Transformers.js 等執行庫。印刷辨識仍使用 Pdf4Agent 提供的 Tesseract，授權見該專案的第三方聲明。

### 本機翻譯

- 原版 `Pdf4Agent-translation.zip` 中的 Mozilla Firefox Translations 模型及 Bergamot v0.6.0 推論程式沿用 [MPL-2.0](https://www.mozilla.org/MPL/2.0/)。選擇 WebGPU 時，程式會於記憶體中調整 Bergamot JavaScript 載入器，以 WebAssembly JSPI 等候非同步翻譯及分派整數矩陣乘法。完整 ZIP、個別資料、原始執行檔及調整後的載入器均核對 SHA-256。磁碟上的 ZIP、模型及 WASM 不變。
- 對 Mozilla 載入器的修改依 MPL-2.0 提供。全部修改列在隨程式提供、可直接閱讀的 `js/translation-worker.js` 之 `bridge` 函式（Model4Agent 中為 `engines/js/translation-worker.js`）。原始載入器、授權全文、版本和來源見翻譯包 `licenses/translation` 下的 `MPL-2.0.txt`、`README.zh-TW.md`、`UPSTREAM.json`、`THIRD-PARTY.txt` 和 `INFERENCE-SOURCE.zip`。Model4Agent 也在 `model-notices/ort-ThirdPartyNotices.txt` 收錄 MPL-2.0 全文。
- 隨翻譯包提供的 Noto Sans JP Regular 2.004 依 SIL OFL 1.1 授權，見 `licenses/translation-font/OFL.txt`。重新散布受 MPL 規範的檔案時，須保留其通知，提供對應原始碼及修改，並依 MPL-2.0 告知取得方式。

## English

Model4Agent and Pdf4Agent integration code is MIT-licensed. The original licenses govern each upstream library, model and font. Retain the license texts, attribution and source-access instructions with redistributed copies.

### OCR

- The PP-OCRv6 accelerator in `js/ocr-accelerator.js` uses Microsoft's [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1) (MIT). We bundle and minify WebGPU JavaScript with esbuild and wrap it and the unmodified asyncify WebAssembly binary in gzip and Base64. Keep `ort-MIT.txt`, `ort-ThirdPartyNotices.txt`, `esbuild-MIT.txt` and `README.md` in `model-notices`, including the Eigen source and upstream patch references. In Pdf4Agent this directory is `knowledge/models/model-notices`.
- PaddlePaddle licenses the PP-OCRv6 detector, recognizer and dictionary under Apache-2.0. GLM-OCR and its ONNX conversion are MIT-licensed. The CPU embedding graph created by Model4Agent reads verified external Q4 weights directly. This update leaves model weights and optional packs unchanged. Keep the licenses and third-party notices from `Pdf4Agent-handwriting.zip` and `Pdf4Agent-glm-ocr.zip`, including runtime notices for Transformers.js and other components. Printed text continues to use Tesseract, supplied with Pdf4Agent and covered by its third-party notices.

### Local translation

- The original Firefox Translations models and Bergamot v0.6.0 inference software in `Pdf4Agent-translation.zip` retain their [MPL-2.0](https://www.mozilla.org/MPL/2.0/) terms. Selecting WebGPU adapts the Bergamot JavaScript loader in memory for asynchronous translation and integer matrix dispatch through WebAssembly JSPI. The entire pack, individual data files, original executables and adapted loader are checked with SHA-256. The on-disk archive, model weights and WASM remain unchanged.
- The Mozilla loader modifications are available under MPL-2.0. The `bridge` function in the accompanying readable source `js/translation-worker.js` (`engines/js/translation-worker.js` in Model4Agent) contains the complete edits. For the original loader, license, versions, source and other notices, see `MPL-2.0.txt`, `README.en.md`, `UPSTREAM.json`, `THIRD-PARTY.txt` and `INFERENCE-SOURCE.zip` under `licenses/translation` in the translation pack. Model4Agent also includes the MPL-2.0 text in `model-notices/ort-ThirdPartyNotices.txt`.
- Noto Sans JP Regular 2.004 in that pack retains its SIL OFL 1.1 terms in `licenses/translation-font/OFL.txt`. When redistributing MPL-covered files, preserve the notices, provide the corresponding source including your modifications under MPL-2.0, and tell recipients how to obtain it.
