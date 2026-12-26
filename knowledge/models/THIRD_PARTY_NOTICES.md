# Model4Agent 授權與來源 / Licensing and provenance

## 繁體中文

本機 Qwen 加速器 qwen-accelerator.js 修改 Wllama 4.1.0（MIT）工作執行緒以啟用 GPU 分層、確認實際運算並支援 CPU 回退。模型包內的 Wllama 與 llama.cpp 二進位檔不變。語意加速器 semantic-accelerator.js 整合 Microsoft ONNX Runtime Web 1.31.1（MIT）、原版 asyncify WASM 及 Hugging Face Tokenizers 0.3.0（Apache-2.0），移除未使用的 BPE、優先佇列和 LRU。程式內的 model-notices 目錄保存原始通知與授權全文，含 wllama-MIT.txt、llama.cpp.txt、ort-MIT.txt、ort-ThirdPartyNotices.txt、tokenizers.txt、Apache-2.0.txt、unicode.txt 與 esbuild-MIT.txt。各選配模型權重均未修改。

Bricks4Agent 自有元件採 [MIT](licenses/Bricks4Agent-MIT.txt)。部分 Google Material Design 圖示已由 Bricks4Agent 改編為 Canvas 路徑，另附 [Apache 2.0](licenses/Apache-2.0.txt)。選配影像包的 MODNet、PP-MattingV2、PP-Matting、U²-NetP、[BiRefNet Lite 512](vision/licenses/BiRefNet-MIT.txt)、waifu2x CUnet 與 Swin-UNet Photo、ONNX Runtime Web 及相依授權詳見[中英文來源與聲明](vision/NOTICES.md)。各模型 ZIP 各自附有完整通知、授權及檔案清單。

[MIT](LICENSE) 適用於 Model4Agent 原創程式。介面以專案擁有者指定的 [Bricks4Agent 公開元件與主題](https://github.com/forself/Bricks4Agent/tree/4bedb0b9cd8443a9666b8565d7e87f34af1d1be8/packages/javascript/browser/ui_components) 打包。此說明僅涵蓋本專案使用的元件，並未變更其他上游程式的授權。附相關 [Pdf4Agent](model-notices/Pdf4Agent-MIT.txt) 與 [Knowledge4Agent](model-notices/Knowledge4Agent-MIT.txt) 原始授權。打包介面、覆核及推論程式沿用 Knowledge4Agent 的 MIT 程式，修改以支援多個獨立模型和瀏覽器分段驗證。使用 [esbuild](model-notices/esbuild-MIT.txt) 打包及縮小程式。

[模型及推論引擎中英文通知](model-notices/README.md)列出各模型原始授權、版本與修改。主程式不含模型權重。每個選配包均保留對應的原始授權。重製或散布時請保留適用的法律文字、著作權、免責及變更聲明。原始授權條款以各授權原文為準。

### 影像加速器

vision/accelerator.js 隨主程式提供，按需載入。它封裝 Microsoft [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1) 的 WebGPU 執行環境，含 esbuild 合併縮小的工作執行緒與 gzip 和 Base64 包裝的 WebAssembly。請保留 [MIT 全文](model-notices/ort-MIT.txt)、[完整第三方通知](model-notices/ort-ThirdPartyNotices.txt) 及 [model-notices 目錄內各相依項目原文](model-notices/README.md)。

BiRefNet Lite 512 的相容處理改寫部分切分與串接運算，缺少半精度功能時在記憶體中將權重展開為 FP32。改編自 BiRefNet，Copyright (c) 2024 ZhengPeng，[MIT 原文](vision/licenses/BiRefNet-MIT.txt)。不會改寫使用者的 ZIP。各模型發布時的[雙語通知](vision/NOTICES.md)和授權原文仍適用。

## English

The local Qwen accelerator (qwen-accelerator.js) adapts Wllama 4.1.0 (MIT) to enable GPU layers, verify dispatch and retry on CPU. Original Wllama and llama.cpp binaries remain in the model packs. The semantic accelerator (semantic-accelerator.js) bundles Microsoft ONNX Runtime Web 1.31.1 (MIT), its unmodified asyncify WASM, and Hugging Face Tokenizers 0.3.0 (Apache-2.0) without the unused BPE model, priority queue and LRU. The application includes the full upstream notices and licenses in model-notices, including wllama-MIT.txt, llama.cpp.txt, ort-MIT.txt, ort-ThirdPartyNotices.txt, tokenizers.txt, Apache-2.0.txt, unicode.txt and esbuild-MIT.txt. The optional model weights are unchanged.

### Image accelerator

The application ships vision/accelerator.js for on-demand loading. This file packages the WebGPU runtime from Microsoft's [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1), an esbuild-bundled and minified worker, and WebAssembly wrapped in gzip and Base64. Preserve the [MIT text](model-notices/ort-MIT.txt), the [complete third-party notices](model-notices/ort-ThirdPartyNotices.txt) and the [dependency texts](model-notices/README.md).

The BiRefNet Lite 512 compatibility layer adapts split and concatenation operations and expands weights to FP32 in memory when half precision is unavailable. Adapted from BiRefNet, Copyright (c) 2024 ZhengPeng, [MIT license](vision/licenses/BiRefNet-MIT.txt). The original ZIP remains unchanged. Each model retains the notices and license terms in its release archive.

Original Bricks4Agent components are distributed under [MIT](licenses/Bricks4Agent-MIT.txt). Bricks4Agent adapts selected Google Material Design icons to Canvas paths under [Apache 2.0](licenses/Apache-2.0.txt). See the [bilingual vision notices](vision/NOTICES.md) for MODNet, PP-MattingV2, PP-Matting, U²-NetP, [BiRefNet Lite 512](vision/licenses/BiRefNet-MIT.txt), waifu2x CUnet, Swin-UNet Photo, ONNX Runtime Web and dependencies. Each optional image ZIP contains its own notices, license texts and file manifest.

[MIT](LICENSE) covers original Model4Agent code. This integration uses the project owner's selected [Bricks4Agent components and theme](https://github.com/forself/Bricks4Agent/tree/4bedb0b9cd8443a9666b8565d7e87f34af1d1be8/packages/javascript/browser/ui_components) for this project. It does not relicense the rest of that repository. See the retained [Pdf4Agent](model-notices/Pdf4Agent-MIT.txt) and [Knowledge4Agent](model-notices/Knowledge4Agent-MIT.txt) notices. The UI build, archive verification and worker adapters adapt Knowledge4Agent's MIT code to support multiple independently verified models. [esbuild](model-notices/esbuild-MIT.txt) bundles and minifies JavaScript.

The [bilingual model and runtime notice](model-notices/README.md) details sources, changes and terms. Model weights are separate, optional downloads. Preserve applicable licenses, notices, change declarations and disclaimers when redistributing. Original license texts govern.

## 選用服務 / Optional services

Model4Agent 1.1 的連線介面、瀏覽器端連線頁面與選用本機中繼為本專案原創 MIT 程式。中繼使用 Node.js 內建模組。Node.js、Ollama、LM Studio、雲端 SDK、服務商金鑰及商用模型權重均未隨包散布。服務名稱僅用於相容性說明。使用者另行取得的軟體、模型、雲端服務、計費及資料處理依其各自條款。詳見[連線與服務文件](CONNECT.md)。

The connection UI, browser connector and optional loopback relay are original MIT code. The relay uses built-in Node.js modules. No Node.js runtime, Ollama, LM Studio, cloud SDK, provider credential or commercial model weight is distributed with this integration. Provider names identify compatibility. Separately obtained software, models and services remain subject to the respective terms, pricing and data policies. See [connection and service documentation](CONNECT.md).

## 共用文件引擎 / Shared document engines

文件檢索、分類、相似度、問答與舊版 Qwen 建置流程源自 Knowledge4Agent 1.3.0。OCR、手寫辨識、翻譯及掃描推論介面源自 Pdf4Agent 1.30.0。兩者皆為 MIT，原始聲明見上方連結。這些介面由 Model4Agent 維護。PP-OCRv6 的 GPU 執行庫隨 Model4Agent 和 Pdf4Agent 發布。其餘文件執行庫、字型、訓練資料和權重由使用端或模型包提供。請保留各包的原始授權與通知。文件引擎的 WebGPU 改動及 Mozilla MPL-2.0 原始碼說明見兩個應用程式隨附的文件引擎通知（Model4Agent 內為 engines/NOTICES.md）。

Retrieval, classification, similarity, question answering and the legacy Qwen build originate in Knowledge4Agent 1.3.0. OCR, handwriting, translation and scanning adapters originate in Pdf4Agent 1.30.0. Both are MIT licensed with the original notices linked above. Model4Agent maintains these adapters. Model4Agent and Pdf4Agent include the PP-OCRv6 GPU runtime. The host or optional packs supply other runtimes, fonts, training data and weights. See the document engine notices (engines/NOTICES.md in Model4Agent) for the WebGPU changes and the Mozilla MPL-2.0 source offer. Retain each distribution’s licenses and notices.
