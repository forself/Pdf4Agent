# 離線翻譯授權與原始碼

[English](README.en.md)

**Pdf4Agent-translation.zip** 收錄 Firefox Translations 的四個翻譯方向，分別為繁中譯英、英譯繁中、日譯英及英譯日。套件保留原始模型權重、詞彙表、詞彙候選清單、Bergamot v0.6.0 JavaScript 載入程式及 WebAssembly 引擎，均未修改。

Mozilla 依 [Mozilla 公眾授權條款 2.0](MPL-2.0.txt)（MPL-2.0）提供模型與其推論程式碼。[模型授權聲明](MODEL-STATEMENT.txt)收錄 [Mozilla 原始 README](https://github.com/mozilla/translations/blob/69c16b73f5e907466799d79e14b8df2241479c41/README.md) 全文。[來源紀錄](UPSTREAM.json)列出[官方模型登錄表](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json)所對應的檔案。逐一解壓縮後，15 個檔案的位元組數與 SHA-256 均與 Firefox Remote Settings 發送的檔案相符。[SOURCES.json](SOURCES.json) 列出套件資源與雜湊值。

## 如何取得原始碼

[INFERENCE-SOURCE.zip](INFERENCE-SOURCE.zip) 內含 Mozilla 的推論原始碼、建置腳本、授權及 Firefox 載入程式的來源紀錄。兩個目錄分別對應上游的不同版本。

- `wasm/` 對應 [Firefox Remote Settings 記錄的引擎版本](https://github.com/mozilla/translations/tree/1de4a085d3a7afb625c51a60aabb5ad298e4059f/inference)。
- `loader/` 對應 [Firefox 引入載入程式時記錄的版本](https://github.com/mozilla/translations/tree/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference)。翻譯包也收錄[建置後的載入程式](https://github.com/mozilla-firefox/firefox/blob/48d55cf7ec80093903e2ef7f58b61a84a22ef716/toolkit/components/translations/bergamot-translator/bergamot-translator.js)。

如需包含 Marian、測試與外部子模組的完整程式碼，可複製 [mozilla/translations](https://github.com/mozilla/translations) 儲存庫，切換至 `UPSTREAM.json` 的 `sourceTrees` 所列對應版本，再執行 `git submodule update --init --recursive -- inference`。上游建置腳本位於 `inference/scripts/build-wasm.py`。翻譯包內的模型檔即為上游原檔，`UPSTREAM.json` 也列出各檔的原始下載網址。

## 使用與再散布

遵守各項授權條件即可商用。散布受 MPL 規範的檔案時，須保留相關聲明，依 MPL-2.0 提供對應原始碼，包含您對受規範檔案的修改。須告知收件人如何及時取得這些原始碼，收費不得超過散布成本，並保留收件人對原始碼的權利。詳見[授權原文](https://www.mozilla.org/en-US/MPL/2.0/)第 3.1 至 3.4 節。

請保留 Marian、intgemm、ONNX.js、SentencePiece、Emscripten 及其相關元件的[第三方授權通知](THIRD-PARTY.txt)。[日文字型](../translation-font/README.zh-TW.md)另依 SIL OFL 1.1 授權。Pdf4Agent 自有程式碼採 MIT 授權，各元件以其授權原文為準。
