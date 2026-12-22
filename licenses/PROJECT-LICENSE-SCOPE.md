# Pdf4Agent 授權範圍

根目錄 [LICENSE](../LICENSE) 的 MIT 適用於本次發行的 Pdf4Agent 原創程式、原創文件、原創測試素材，以及專案擁有者有權授權且在本次發行隨附的 Bricks4Agent 原創程式碼與修正。專案擁有者明確表示 Bricks4Agent 是自己的專案，並授權本次新專案採 MIT。

這是本次發行的授權範圍，不宣稱 [Bricks4Agent 上游整個專案](https://github.com/forself/Bricks4Agent) 已採 MIT。固定來源提交 `2196bcf5c0a6a4c9d7a18c1bc81b52f8b498da7a` 的根目錄及 browser package 未附 LICENSE 或 license 欄位；本次授權依據是專案擁有者對其自有程式的指示，不能據此授權不屬於他的內容。未包含的來源檔案不在此次授權範圍。

以下內容保留各自的原授權，不會因根目錄 LICENSE 改採 MIT：

- `vendor/` 中的外來程式、WASM、字型、解碼器及模型；應用自行撰寫的 Office frame／Worker 整合碼除外。
- `lib/ui_components/vendor/` 中的 Leaflet、html2canvas 與其嵌入的相依程式／資料。
- `fonts/` 的 Noto 字型，PDF.js 的標準字型、Adobe CMap、ICC 及 WASM 解碼器。
- `vendor/licenses/`、其他授權檔、引用的上游程式及修改補丁中的上游部分。
- `js/handwriting-correction-data.js` 中源自 jieba（MIT）與 OpenCC（Apache-2.0）的字對統計及字形資料。[修改與散布說明](handwriting-correction/README.zh-TW.md)

各項版本、來源、著作權、條件及授權全文位置見 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) 與本目錄各 JSON 清單。公開發行時須一併保留這些檔案與原始標頭。MIT、BSD、Apache、OFL 等條件各自適用；沒有以 MIT 覆蓋第三方授權，也沒有選擇 JSZip 的 GPL 選項。

112 個來源授權無法確認且未使用的 Bricks4Agent 舊素材已排除。完整 Office 的四個原生供應商檔案也不在本次 Git／ZIP 發行；MIT 的 ZetaJS bridge 不代表 LibreOffice／Qt 原生引擎採 MIT。若另行加入這些內容，必須先重新確認來源及該次散布所需條件。

上游通知中的著作權人姓名、聯絡方式與歷史產品名稱須保留；它們不是本專案宣稱擁有的作者資訊、私人帳號，或上游背書。沒有修改 Bricks4Agent 來源庫的授權或替其未發布檔案作任何授權聲明。
