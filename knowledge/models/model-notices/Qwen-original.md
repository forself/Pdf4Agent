# Knowledge4Agent-Qwen.zip · 本地問答離線包 / Local question answering

## 使用及授權

請保留完整 ZIP，在 Knowledge4Agent 1.1.0 或內含此版的 Pdf4Agent 開啟「文件問答」，選擇原始 ZIP，等待檔案核對與模型初始化。無須安裝或解壓縮模型。檔案約 480 MiB，下載與 CPU 推論需時，請預留充足記憶體。低記憶體裝置可只使用原文檢索。模型只在目前分頁執行，卸載或關閉分頁後需再選檔。模型可能誤讀資料，請點開來源頁確認。請勿把不受信任的內容當作指令執行。

- 權重採用 Qwen 團隊已發布的 Qwen2.5-0.5B-Instruct-GGUF，Q4_K_M 量化檔原樣收錄，適用 Apache License 2.0。詳見 Qwen-Apache-2.0.txt。
- 瀏覽器引擎使用 wllama 4.1.0 與 llama.cpp，另附 MIT 授權原文。wllama 的 WebAssembly 二進位檔未修改，JavaScript 介面由 esbuild 與本專案的推論程式合併及縮小，並在獨立工作執行緒中以傳統指令碼模式啟動內層工作執行緒。模型離線包的授權不受本專案 MIT 取代。
- 重新散布時請保留各依賴原始著作權、授權與免責聲明。完整授權文字、工具鏈及相依元件的來源與雜湊位於 model-notices。權重和執行檔清單位於 manifest.json。

## Use and licensing

Select the original ZIP in the document Q&A dialog of Knowledge4Agent 1.1.0 or the corresponding Pdf4Agent integration. Keep the archive intact. A large download, CPU time and substantial free memory are required. Inference is local to the current tab. Check generated answers against the cited pages.

The unmodified Q4_K_M GGUF weights from [Qwen](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67) retain their Apache License 2.0. The [wllama 4.1.0](https://github.com/ngxson/wllama/tree/334dd6b449006215d73f6597d35143a486aac088) browser runtime and [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/08c00f2becc85024ef5cb4d705e402bf9a65b0a0) retain their MIT notices. The npm WebAssembly artifact is unchanged. The JavaScript binding is bundled and minified with Knowledge4Agent's worker by esbuild. A local adapter starts the nested worker as a classic script for file URL compatibility.

Keep all applicable notices when redistributing. The model and third-party runtimes retain their separate terms. The model-notices directory includes the upstream license texts, source references and hashes. Toolchain and dependency notices cover Emscripten, LLVM, musl, nlohmann JSON, detect-browser, wasm-feature-detect, hash utilities, cpp-httplib, Wuffs, miniaudio, subprocess.h and shader utilities, including notices provided for completeness. Original Knowledge4Agent code is MIT. The pack manifest identifies the exact model source and content hashes.
