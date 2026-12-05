# 標準 PDF 字型資料與 core-js 授權通知

[English edition](DEPENDENCY-NOTICES.en.md) · [完整第三方清單](../THIRD_PARTY_NOTICES.md)

以下繁體中文譯文供閱讀，授權條件以各權利人的原文為準。離線 ZIP 內有本文件、英文版及下列本機連結指向的原文。

## 標準 PDF 字型度量與編碼表

`pdf-lib` 1.17.1 內含 `@pdf-lib/standard-fonts` 1.0.0。Andrew Dillon（2018）開發的套件衍生自 Christopher Brown（2015–2018）的 `afm` 專案。Windows-1252 對照表的字形名稱另取自 Devon Govett（2014）的 PDFKit。三者的程式採 MIT，作者及條件各見隨附原文。[Andrew Dillon 的 MIT 授權](../vendor/licenses/dependencies/pdf-lib__standard-fonts__LICENSE.md) · [載有 Christopher Brown 署名與年份的套件 README](../vendor/licenses/standard-fonts/standard-fonts-README.md) · [Christopher Brown 的 MIT 授權頁原始檔](../vendor/licenses/standard-fonts/afm-MIT.html.txt) · [PDFKit MIT 授權](../vendor/licenses/standard-fonts/PDFKit-LICENSE.txt)

**格式變更。** 上游將 Adobe 的 14 份 AFM 字型度量檔轉成 JSON，並將 Symbol、ZapfDingbats、Windows-1252 編碼資料轉成一份合併的 JSON。上游以 DEFLATE 壓縮，再以 Base64 編碼。Pdf4Agent 隨 `vendor/pdf-lib.min.js` 散布這些資料，並在該檔案開頭標示此轉換。可在本機清冊查閱固定來源版本與雜湊。[來源清冊](standard-fonts.json)

**Adobe。** 隨附說明及其涵蓋的 14 份 PostScript AFM 檔案，可免費供任何目的使用、複製及散布，也可修改。須保留所有著作權聲明。散布 AFM 檔案時須附上指定的說明檔。凡修改說明檔或 AFM 檔案，都須在所修改的檔案中醒目標示。Adobe 要求授權段落維持原文，亦無責任或義務支援使用這些檔案。[Adobe 指定隨附的 MustRead.html 原文](../vendor/licenses/standard-fonts/MustRead.html)

**Symbol 與 ZapfDingbats。** 1991–2011 年著作權屬 Unicode, Inc.，保留所有權利。Unicode 允許在支援 Unicode 標準的產品中自由利用這兩份對照表的資訊，也可為內部或對外散布，以任何形式複製檔案，條件是隨附該表的通知。Unicode 依現狀提供資料，無任何明示或默示的擔保，也未保證資料適用於特定目的。收受者須自行判斷是否適用。若 Unicode 以磁性媒體提供檔案，任何請求的唯一補救是於收到後 90 日內更換瑕疵媒體。[Symbol 原表及通知](../vendor/licenses/standard-fonts/symbol.txt) · [ZapfDingbats 原表及通知](../vendor/licenses/standard-fonts/zapfdingbats.txt)

**Windows-1252。** 隨附 Unicode 公開資料庫的來源表及 Unicode License V3。1991–2026 年著作權屬 Unicode, Inc.。下載、安裝、複製或使用資料檔或軟體，即表示接受其條款。不同意者應停止下載、安裝、複製、散布及使用。取得資料檔、軟體及相關文件者，可免費使用、複製、修改、合併、出版、散布及販售，並可允許收受者做同樣的事。著作權與許可聲明須隨所有副本提供，或收錄在相關文件中。[Windows-1252 原表](../vendor/licenses/standard-fonts/win1252.txt) · [Unicode License V3 原文](../vendor/licenses/standard-fonts/Unicode-LICENSE.txt)

資料與軟體依現狀提供，無任何明示或默示擔保，包括適售性、特定目的適用性及不侵害第三方權利。聲明所列權利人無須就任何請求、特殊、間接或衍生損害，或因喪失使用機會、資料或利潤而造成的損害負責，無論請求係基於契約、過失或其他侵權，只要該請求或損害起因於資料或軟體的使用、效能，或與之相關。除這份聲明所載的用途外，將權利人姓名或名稱用於廣告、推廣販售、使用或其他利用行為，須事先取得其書面許可。

## PDF.js 內含的 core-js

PDF.js 5.4.624 的瀏覽器程式及 PDF Worker 內含 `core-js` 3.47.0，可直接開檔的版本亦使用相同元件。著作權屬 **Denis Pushkarev（2014–2025）及 CoreJS Company（2025）**。採 MIT 授權，散布時請保留隨附的著作權及許可全文。[core-js 3.47.0 的 MIT 授權原文](../vendor/licenses/core-js-3.47.0-MIT.txt)

## MIT 許可與免責條款中譯

任何取得本軟體與相關文件（以下合稱「軟體」）副本的人，均獲免費授權，可不受限制地處置軟體，包括使用、複製、修改、合併、出版、散布、再授權或販售軟體副本，並可允許取得軟體的人從事相同行為，但須遵守以下條件。

軟體的所有副本或實質部分均須保留相應的著作權聲明及本許可聲明。

軟體依現狀提供，不附任何明示或默示擔保，包括適售性、特定目的適用性及不侵權的擔保。在任何情況下，作者或著作權人均無須就因軟體、使用軟體或其他處置軟體而產生或與之相關的任何請求、損害或其他責任負責，無論其依據為契約、侵權或其他事由。
