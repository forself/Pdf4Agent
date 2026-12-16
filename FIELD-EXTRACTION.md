# 表單欄位擷取 / Form field extraction

## 使用方式

開啟 `index.html`，從「表單擷取」加入一份或多份 PDF。也可以在批次工作流程中加入擷取步驟。每份進入擷取步驟的 PDF 產生一列，此步驟不會改寫原文。若同一份文件含有多張相同格式的掃描表，先按頁分割，再用第 1 頁的框選範本逐份擷取。

- **電子表單**會讀取 AcroForm 文字、是否勾選、單選鈕與清單選項。多選值以換行分隔。簽章欄、按鈕、XFA 與其他不支援的控制項不會當成資料欄位。若需保留電子表單的原始值，請在 OCR 或分割前擷取。
- **固定格式**請選「框選範本」。拖曳框選答案，或按「新增欄位」輸入頁碼與百分比。點選色框或從清單切換欄位。名稱需唯一。選取「移除欄位」即可刪除。若是印刷掃描稿，請在「無文字時使用印刷 OCR」指定語言。系統只會辨識沒有文字層內容的選取範圍。要使用手寫模型，請在擷取前加上手寫 OCR 步驟。
- **位置可能變動的標籤**可在框內同時包含標籤及答案，填入關鍵字，或按「使用整頁」擴大搜尋範圍。例如關鍵字 `案件編號` 從「案件編號：A007」取得 `A007`。系統精確比對大小寫，取第一次出現的標籤右側至該行結尾，去掉開頭的空白和冒號。找不到時傳回空白並顯示警告。這種方式不會自動辨認跨行答案、重複標籤或多欄表格的界線。
- **試擷取**使用第一個原始檔。工作流程的前置步驟若會變更頁碼或文字層，請另核對實際執行結果。從 PDF 文字層擷取時，部分連字、比例字型、文字旋轉與複雜版面可能造成誤差。請核對姓名、金額及日期。
- **匯出範本**會下載不含來源 PDF 或答案的 JSON。請避免把個資寫進欄位名稱和關鍵字。下次可選「匯入範本」重用，單檔上限 256 KiB。範本可包含 1–100 個框選欄位。

### 資料型別與輸出

文字保留字串。數值支援正負號、小數、千位逗號與 `NT$` 或 `$` 前綴。最多轉換 15 位數字。日期接受四位數西元年及一至三位數民國年，有效日期統一為 `YYYY-MM-DD`。例如 `113/02/29` 轉成 `2024-02-29`。電話保留原字串，允許空格、括號、連字號、國碼加號及 `#` 分機。若型別驗證失敗，原文字會保留下來，並附警告供核對。

可選 JSON、含 UTF-8 BOM 的 CSV、可編輯的 Excel 活頁簿，或一併匯出。CSV 會在可能被當成公式的文字前加上單引號。Excel 將公式樣式的字串當成文字，並可能把普通數字字串存成數值。若需保留所有原始字串及資料型別，優先使用 JSON。

## Template example

Use the following object as `template` in a workflow step with `type` set to `"extract"` and `format` set to `"json"`, `"csv"`, `"xlsx"` or `"all"`. The web editor can import this template directly. An interactive form can use `{"version":1,"mode":"acroform"}` or omit the template.

```json
{
  "version": 1,
  "mode": "regions",
  "ocr": "eng",
  "fields": [
    {"name":"Case","type":"text","page":1,"x":0,"y":0,"width":1,"height":0.3,"after":"Case number"},
    {"name":"Total","type":"number","page":1,"x":0.65,"y":0.75,"width":0.3,"height":0.1}
  ]
}
```

Each PDF at the extraction step contributes one row. Split repeated scans before extraction, or read AcroForm fields before a step that might remove the interactive form. Preview uses the first original PDF. Check the final workflow output separately if earlier steps change the document.

- Pages start at 1. The editor shows percentages. JSON stores fractions from 0 to 1 relative to the top left of the displayed page after cropping and rotation. `width` and `height` must be positive and each region must fit inside the page.
- Specify 1–100 regions with unique names up to 128 characters. The optional `after` keyword is a case-sensitive literal up to 80 characters. It takes text following the first match to the end of the same line, trimming a leading colon and whitespace. A missing keyword returns a blank with a warning. Narrow the region to avoid unrelated columns.
- The default `ocr` value is `"off"`. For regions without native text, select `"eng"`, `"chi_tra"` or `"jpn"` for local printed OCR. For handwriting use the separate handwriting OCR step first. Native selection approximates individual glyph positions in combined runs. Check ligatures, rotated or vertical text, names and amounts.
- Field types are `"text"`, `"number"`, `"phone"` and `"date"`. Dates normalize to ISO format. Years of one to three digits are interpreted as Taiwan ROC years. Phone numbers stay strings. Unexpected formats preserve the original value and produce a warning. AcroForm checkbox values are booleans and multiple selections are newline-separated strings. XFA and signatures are unsupported.
- JSON retains typed values. CSV uses a UTF-8 BOM and prefixes potential formula text with an apostrophe. XLSX uses literal text for formula-like strings and may interpret ordinary numeric strings as numbers. Each cell is limited to 32,767 characters.

Run `node tests/field-extraction.mjs` with the development dependencies and Chrome installed. The [test report](tests/field-extraction-report.json) uses generated samples. No personal documents are included.
