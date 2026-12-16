# 離線文件四角偵測

[DOCSAID DocAligner](https://docsaid.org/zh-hant/models/docaligner) 估算平面文件的四個角。照片中另一本筆記簿、陰影、未拍到的邊角及相近背景色都可能造成誤判。匯出前請檢查四角，必要時手動調整。

## 授權與再散布

- DOCSAID 依 [Apache-2.0](DocAligner-LICENSE.txt) 提供 Community LCNet100 熱圖模型。Pdf4Agent 保留原始權重，以 gzip 及 Base64 包裝，供瀏覽器直接讀取。熱圖解碼另以 JavaScript 實作。未附訓練資料或第三方範例圖片，也不呼叫雲端模型。詳見[上游授權說明](https://docsaid.org/zh-hant/licensing)。
- Microsoft ONNX Runtime Web 1.22.0 採 [MIT 授權](../handwriting-pack/ONNXRuntime-LICENSE.txt)。[第三方通知](../handwriting-pack/ONNXRuntime-ThirdPartyNotices.txt) 及 Emscripten、musl、libc++、libc++abi、compiler-rt、libunwind 和 nlohmann JSON 的原始通知放在 [handwriting-pack 共用資料夾](../handwriting-pack/)。這些文件隨主程式附上，無須另下載手寫模型。
- WASM 推論引擎的部分程式適用 Mozilla Public License 2.0（MPL-2.0）。本目錄的 [Eigen-source.zip](sources/Eigen-source.zip) 解壓後即有對應的 Eigen 原始碼、COPYING.MPL2 與各檔的授權。另附 [Barrier.h](sources/onnxruntime/include/onnxruntime/core/platform/Barrier.h)、[EigenNonBlockingThreadPool.h](sources/onnxruntime/include/onnxruntime/core/platform/EigenNonBlockingThreadPool.h)、[date.h](sources/date/date.h) 與 [json.hpp](sources/nlohmann/json.hpp)。ORT 使用的依賴版本記錄收在上述共用資料夾。再散布時請一併提供對應原始碼、授權全文、著作權與相關通知，並依條款標示修改。
- Pdf4Agent 自有程式採 [MIT 授權](../../LICENSE)。上游網址、版本及 SHA-256 列於 [SOURCES.json](SOURCES.json)。

## 建置與核對

維護者可在專案根目錄執行 `node scripts/vendor-scan.mjs --verify` 離線核對檔案與通知。重新建置時，請依[手寫包說明](../handwriting-pack/README.zh-TW.md) 備妥 `dist/Pdf4Agent-handwriting.zip`。安裝 npm 依賴後執行 `node scripts/vendor-scan.mjs --build`，便會下載指定版本的 DOCSAID 檔案並重建本機資源。
