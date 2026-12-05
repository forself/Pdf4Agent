# Pdf4Agent 選用的 GLM-OCR 離線包

斷網前，請下載 Pdf4Agent 主程式 ZIP 及獨立的 `Pdf4Agent-glm-ocr.zip`。解壓縮主程式，開啟 `index.html`，在 OCR 工具選擇 GLM-OCR，再選取完整的模型 ZIP。請使用支援 WebGPU 且可正常啟用 GPU 的桌面瀏覽器。辨識在自己的電腦上進行。

**下載及 OCR 辨識時間可能大幅增加，建議使用高效能電腦。** 模型包約 740 MiB。初次使用需要驗證整個 ZIP、載入模型並準備 GPU。頁面大小、GPU、驅動程式及可用記憶體均會影響速度。大型頁面需要更久，也可能因記憶體不足而失敗。同一個選單中也可選擇原有的小型手寫模型。

## 授權與原始碼

- 智譜 Z.ai 以 MIT 授權發佈 GLM-OCR。onnx-community 的 ONNX 轉換版也標示 MIT。本包收錄該固定版本未修改的 Q4 權重、分詞器、對話範本及設定。再次散布時請保留兩份上游模型卡以及 MIT 的許可與免責條款。兩份原始模型卡載有授權聲明，本包附上的 MIT 條款使用 SPDX 標準文字。智譜另行介紹完整的文件版面分析流程，本工具使用其中的 GLM 文字辨識模型。
- Hugging Face Transformers.js 4.3.2 與內含的 Tokenizers 0.2.0 採用 Apache-2.0。Jinja 0.5.10 與 esbuild 執行輔助程式採用 MIT。請保留 `licenses/` 中的原文及通知。本包所收錄的第三方模型及 JavaScript 檔案均保留發佈時的原始位元組。
- Microsoft ONNX Runtime Web 及內含的 ONNX Runtime Common 採用 MIT。瀏覽器執行環境包括 Microsoft WebGPU 執行提供者、Asyncify 載入程式及 WebAssembly。本包保留其完整授權與第三方通知，另附 Dawn 與 Emdawnwebgpu C++ 授權、WebGPU 標頭，以及 Protocol Buffers 與 Abseil 通知。該版執行環境的建置參數指定 Emscripten 4.0.23，包內保留 Emscripten、musl、libc++、libc++abi、libunwind 與 compiler-rt 的原始聲明。
- Eigen 主要採用 MPL-2.0，個別檔案另依檔內授權。再次散布執行環境時，須提供 MPL 涵蓋檔案的對應原始碼，並告知收件人取得方式。解開包內的 `sources/Eigen-source.zip` 即可取得提交版本 `1d8b82b0740839c0de7f1242a3585e3390ff5f33` 的完整原始碼、條款及著作權通知。另有兩份衍生自 Eigen 的標頭保存在 `sources/onnxruntime/include/onnxruntime/core/platform/`。執行環境的提交版本為 `8d85527a010e294a26b274749f74294b2a32cec5`，其依賴清單及 Eigen 建置設定亦收錄在原始碼目錄。date 與 nlohmann/json 的標頭保留原作者通知。再次散布時，第三方授權條款及免責聲明持續適用。遵守各元件條款即可商用。請保留著作權、署名及授權通知，修改 Apache 授權的檔案時註明變更，散布時提供 MPL 涵蓋的原始碼。Pdf4Agent 自有程式碼適用本專案的 MIT 授權。

`SOURCES.json` 記錄各上游檔案的來源網址、大小及 SHA-256。一般使用者只需瀏覽器。維護者可在專案根目錄使用 Node.js 與 Python 3 執行 `node scripts/glm-pack.mjs --build` 重建，或執行 `node scripts/glm-pack.mjs --verify` 離線稽核整包。
