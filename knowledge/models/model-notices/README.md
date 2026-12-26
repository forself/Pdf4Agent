# Model4Agent · 離線包與授權 / Offline packs and licensing

## 繁體中文

本機 Qwen 加速器 qwen-accelerator.js 修改 Wllama 4.1.0（MIT）工作執行緒以啟用 GPU 分層、確認實際運算並支援 CPU 回退。模型包內的 Wllama 與 llama.cpp 二進位檔不變。語意加速器 semantic-accelerator.js 整合 Microsoft ONNX Runtime Web 1.31.1（MIT）、原版 asyncify WASM 及 Hugging Face Tokenizers 0.3.0（Apache-2.0），移除未使用的 BPE、優先佇列和 LRU。程式內的 model-notices 目錄保存原始通知與授權全文，含 wllama-MIT.txt、llama.cpp.txt、ort-MIT.txt、ort-ThirdPartyNotices.txt、tokenizers.txt、Apache-2.0.txt、unicode.txt 與 esbuild-MIT.txt。各選配模型權重均未修改。

在 Model4Agent 的模型管理中心或 Knowledge4Agent、Pdf4Agent 的文件問答中，選取下載的完整 ZIP。請勿解壓模型、替換內部檔案或將舊包重新壓縮。每個包有自己的 manifest.json，內含上游版本與雜湊。重新散布請保留原始授權、著作權及免責聲明。此目錄彙整所有選配模型的通知。各包只包含一個模型，適用的授權依其內容而定。

- Qwen 團隊的 Qwen2.5 0.5B 與 1.5B Instruct GGUF 均原樣使用 Q4_K_M 檔案。0.5B 沿用 Knowledge4Agent 1.1.0 已發行的 ZIP，詳見 Qwen-original.md。1.5B 的原始授權見 qwen15.txt。兩者均標示 Apache-2.0。推論引擎為 wllama 4.1.0 與 llama.cpp，保留其 MIT 授權及相關第三方通知。未修改 WASM。以 esbuild 將 JavaScript 與本機推論介面合併縮小，在獨立工作執行緒以傳統腳本啟動內部工作執行緒。
- Sentence Transformers 的 paraphrase-multilingual-MiniLM-L12-v2 和 Cross-Encoder 的 mmarco-mMiniLMv2-L12-H384-v1 各使用上游發布的量化 ONNX 與 tokenizer.json，檔案均未修改。兩個上游模型頁均標示 Apache-2.0，附 Apache-2.0.txt。以 ONNX Runtime Web 1.31.1（Microsoft，MIT）和 Hugging Face Tokenizers 0.3.0（Apache-2.0）執行。JavaScript 與推論介面合併縮小，WASM 原樣收錄。分詞器已移除未用的 BPE 模型、優先佇列及 LRU 快取。另附 Unicode 資料授權 unicode.txt。詳見 ort-MIT.txt、ort-ThirdPartyNotices.txt、tokenizers.txt。
- 原始程式採 MIT，第三方軟體與權重仍各依其授權。工具鏈、相依元件及原始碼出處見 sources.json、origins.json。標示之記憶體為建議預留量，實際用量依環境而異。模型可能誤判，使用結果前請核對原文。

## English

The local Qwen accelerator (qwen-accelerator.js) adapts Wllama 4.1.0 (MIT) to enable GPU layers, verify dispatch and retry on CPU. Original Wllama and llama.cpp binaries remain in the model packs. The semantic accelerator (semantic-accelerator.js) bundles Microsoft ONNX Runtime Web 1.31.1 (MIT), its unmodified asyncify WASM, and Hugging Face Tokenizers 0.3.0 (Apache-2.0) without the unused BPE model, priority queue and LRU. The application includes the full upstream notices and licenses in model-notices, including wllama-MIT.txt, llama.cpp.txt, ort-MIT.txt, ort-ThirdPartyNotices.txt, tokenizers.txt, Apache-2.0.txt, unicode.txt and esbuild-MIT.txt. The optional model weights are unchanged.

Select the intact ZIP locally in Model4Agent or in the Knowledge4Agent or Pdf4Agent Q&A panel. Do not unpack or repack it. Each pack has one model identified by its manifest. Keep copyright notices, licenses and disclaimers when redistributing. This directory covers all optional models, including some notices supplied for completeness.

- Qwen's Qwen2.5 0.5B and 1.5B Instruct GGUF Q4_K_M weights are unchanged. Both are marked Apache-2.0. The original Knowledge4Agent 1.1.0 pack remains compatible. See Qwen-original.md, Qwen-Apache-2.0.txt and qwen15.txt. The wllama 4.1.0 and llama.cpp runtime retains its MIT and third-party notices. The unmodified WASM and the esbuild-bundled, minified JavaScript binding run locally. A worker adapter uses classic nested workers for file URL compatibility.
- Sentence Transformers' paraphrase-multilingual-MiniLM-L12-v2 and Cross-Encoder's mmarco-mMiniLMv2-L12-H384-v1 ship their upstream quantized ONNX files and tokenizer.json unchanged. The model cards declare Apache-2.0. See Apache-2.0.txt. We bundle and minify JavaScript with our worker using ONNX Runtime Web 1.31.1 (Microsoft, MIT) and Hugging Face Tokenizers 0.3.0 (Apache-2.0). The WASM is unmodified. The tokenizer bundle omits the unused BPE model, priority queue and LRU cache. See unicode.txt for Unicode data terms. See ort-MIT.txt, ort-ThirdPartyNotices.txt and tokenizers.txt.
- Original project code is MIT. Third-party code and models retain their respective terms. See sources.json and origins.json for dependencies, hashes and original sources. Memory headroom is a planning estimate. Verify model output against the original documents.

### 原始碼 / Source availability

ONNX Runtime 1.31.1 所引用的 Eigen（MPL 2.0）可自以下來源取得。Source for Eigen as referenced by ONNX Runtime 1.31.1 is available under MPL 2.0.

- [Eigen 原始碼 / Source](https://github.com/eigen-mirror/eigen/tree/1d8b82b0740839c0de7f1242a3585e3390ff5f33)
- [上游修補檔 / Upstream patches](https://github.com/microsoft/onnxruntime/tree/v1.31.1/cmake/patches/eigen)
- [上游版本清單 / Source revisions](https://github.com/microsoft/onnxruntime/blob/v1.31.1/cmake/deps.txt)
