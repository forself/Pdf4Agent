# Pdf4Agent 手寫辨識模型包

將 `Pdf4Agent-handwriting.zip` 完整保留。開啟 Pdf4Agent 的 `index.html`，進入 OCR，選擇手寫辨識，再匯入這個 ZIP。第一次使用前請先取得 ZIP，之後可斷網辨識。瀏覽器會在裝置上偵測文字行並辨識內容。連筆、旋轉、直排、模糊或字距過密都可能影響結果，請對照原稿校正人名、金額與日期。

## 授權與來源

- PaddlePaddle 的 PP-OCRv6 small_rec、tiny_det 模型及 PP-OCRv6 字典採 Apache License 2.0。模型權重按位元原樣收錄。Pdf4Agent 將原始每行一字串的 UTF-8 字典轉成 JSON 陣列，保留原有 18,708 個項目的文字和順序。完整條款與兩張上游模型卡均在 `licenses/`。
- Microsoft ONNX Runtime Web 1.22.0 採 MIT 授權。三個執行檔取自官方 npm 發行版。隨附 Microsoft 的完整 `ONNXRuntime-LICENSE.txt` 和 `ONNXRuntime-ThirdPartyNotices.txt`。Emscripten 與系統函式庫的原始授權聲明亦在 `licenses/`，包括 musl、libc++、libc++abi、libunwind 和 compiler-rt。
- ONNX Runtime 內的 Eigen 程式碼主要採 Mozilla Public License 2.0。再散布這個 WASM 時，須讓收件人可取得對應的 Eigen 原始碼並告知取得方式。本包在 `sources/Eigen-source.zip` 隨附全部 1,891 個原始檔，包含 `COPYING.MPL2` 與各檔案的上游授權。可直接解壓取得。WASM 所標示的 ORT 提交為 `f217402897`，其兩種建置設定都指定 Eigen 提交 `1d8b82b0740839c0de7f1242a3585e3390ff5f33`。完整 Git 檔案內容已逐檔核對，原建置設定存於 `sources/`。請將該來源及通知與引擎一起轉交。 [Eigen 上游原始碼](https://gitlab.com/libeigen/eigen/-/tree/1d8b82b0740839c0de7f1242a3585e3390ff5f33)
- Microsoft 修改的 Eigen 衍生檔 `Barrier.h` 和 `EigenNonBlockingThreadPool.h` 也含 MPL 2.0 條款。對應該 WASM 的完整檔案保留在 `sources/onnxruntime/include/onnxruntime/core/platform/`。另附 `sources/date/date.h`（v3.0.1）、`sources/nlohmann/json.hpp`（v3.11.3）與 `licenses/nlohmann-json-MIT.txt`，保留兩個標頭實際採用的逐檔著作權及 MIT 聲明。
- Pdf4Agent 自行編寫的說明與打包程式採 MIT 授權。專案授權全文收錄於 `licenses/Pdf4Agent-MIT.txt`。

上述 Apache 2.0 與 MIT 授權允許商業使用與散布。再散布時請保留各元件適用的完整授權和版權聲明、第三方通知以及已修改檔案的變更說明。Apache 2.0 另載有專利及商標條款。隨附上游授權與通知保留原文。

`SOURCES.json` 列出每個上游檔案的版本、來源網址、位元組數與 SHA-256，以及字典轉換後的 SHA-256。維護者可在 Pdf4Agent 原始碼目錄執行 `node scripts/handwriting-pack.mjs --build` 重建模型包，或以 `--verify` 離線核對發行 ZIP、檔案及授權。這些指令僅供建置與稽核。
