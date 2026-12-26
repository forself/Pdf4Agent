# 批次工作流程與個人詞庫 / Batch workflows and personal dictionary

[繁體中文](#zh) · [English](#en) · [JSON 範例 / Sample plan](#example)

<a id="zh"></a>
## 繁體中文

解壓工具箱，直接開啟 `index.html`。以下工作可斷網執行，文件在裝置上處理。印刷 OCR 已隨附。手寫須先另行下載 [PP](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip) 或 [GLM](https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip) 模型，使用時選取未解壓的 ZIP。GLM 優先使用 WebGPU，回退 CPU 時耗時可能大幅增加。OCR 步驟可設定 ocrDevice 為 auto、gpu 或 cpu。

### 建立並重用流程

1. 在首頁選「建立流程」，選取或拖入 PDF。要試用下方範例，將 JSON 存成 UTF-8 的 `example.json`，按「匯入流程或資料包」開啟。
2. 點選步驟編輯，拖曳或按上下箭頭排序。文字辨識、分割、擷取欄位、重新命名、分類歸檔各可用一次。掃描件要按關鍵字分割，先做 OCR。含關鍵字的頁面是下一段的第一頁。若有文字但找不到關鍵字，會保留整份 PDF 並提示。
3. 檔名或資料夾可用 `{name}` 原檔名、`{index}` 檔案序號、`{part}` 分段序號、`{firstLine}` 首行。先擷取欄位才能用 `{field:ID}`。命名欄位缺漏或空白會導致該來源檔失敗。避免將敏感值放進檔名。分類建立 ZIP 內的一層資料夾。
4. 按「執行流程」。可取消、查看步驟預覽及警告、下載成功項目，再「只重試失敗項目」。重試結果另存 ZIP。修改設定後請重新執行。關閉視窗仍保留本次作業，重新整理會清除，請先下載結果並匯出流程。

批次網頁介面最多 100 份 PDF，單檔 64 MiB，合計 128 MiB（含 PP 模型包）。單份最多 1,000 頁，整批最多輸出 500 份 PDF，ZIP 上限 256 MiB。記憶體不足時請分批。

### 擷取表單

- 在首頁選「表單擷取」。互動式 PDF 選「電子表單（AcroForm）」，在分割或 OCR **之前**擷取，保留原始欄位值。
- 固定版面選「框選範本」，在範例頁拖曳框選，或輸入百分比位置。設定欄位名稱、頁碼與文字、數值、日期或電話型別。JSON 座標以可見頁面左上角為原點，使用 0 到 1 的比例。每份範本最多 100 欄。先分割再擷取時，頁碼從每段第 1 頁重新計算。
- 標籤位置可能移動時，框住可能出現的區域或按「使用整頁」。選填「關鍵字」即 `after`（最多 80 字元），只取區域內第一處完全相符標籤的同列右側文字，略過緊接的冒號及空白。
- 無文字的區域可指定印刷 OCR 語言。手寫請在擷取前加手寫 OCR。「試擷取」只用第一份原始 PDF，先前步驟的實際影響請看執行結果。文字位置可能有估算誤差，姓名、日期及金額請核對原件。格式不符會保留原文並提示。

### 個人詞庫與備份

首頁選「個人詞庫」，勾選「啟用個人詞庫」。在一般 OCR 工具中選 PP 手寫及「智慧文字校正（繁中）」，完成後按「教詞庫認字」，點選原字並確認正確字，再按「套用並記住」。這會更新目前的 PDF 文字層。復原預覽不會刪除已記住的規則，請至詞庫個別刪除、清空或停用。

詞庫預設關閉，僅明確確認才記錄。也可手動輸入等長的 1 至 16 字，選填前後各一字。後續 PP 智慧校正會比對同一行的原始辨識，優先套用較長詞條、較具體的前後文，再比較確認次數。平手保留一般辨識建議。這些規則也適用於網頁批次流程。詞庫以明文存於目前瀏覽器的 IndexedDB。無法儲存時僅暫存於分頁，請在關閉、搬移或清除資料前匯出備份。

| JSON 用途 | 匯出與還原 |
| --- | --- |
| 流程（4 MiB 內） | 「匯出流程」保存步驟與範本。「匯入流程或資料包」還原。請重新選取文件和模型。 |
| 範本（256 KiB 內） | 在「擷取欄位」內匯出或匯入，僅含欄位設定。 |
| 詞庫（1 MiB 內，最多 2,000 筆） | 詞庫視窗的「匯出 JSON」與「匯入 JSON」。 |
| 資料包（4 MiB 內） | 「備份流程與詞庫」同時保存兩者，用「匯入流程或資料包」還原。 |

匯入詞庫或資料包時，確認後會取代舊詞庫，啟用狀態維持不變。備份不含原稿和模型，但詞條、關鍵字或命名規則可能含敏感文字。只匯入可信來源。

<a id="example"></a>
## 範例 / Sample plan

[下載流程 / Example JSON](api/examples/workflow.json) · [兩頁虛構單據 / Test PDF](tests/fixtures/workflow.pdf) · [欄位說明 / Template details](FIELD-EXTRACTION.md)

若每頁上半部各有一行 `ID: A704`，第 1 頁另含 `Invoice`，該頁會存為 `Invoices/A704-1.pdf`。其他頁依內容分類。ZIP 根目錄另有 `data.json`、`data.csv`、`data.xlsx`。

Use searchable pages with a line such as `ID: A704` in the top half. If page 1 also contains `Invoice`, it becomes `Invoices/A704-1.pdf`. The ZIP also contains `data.json`, `data.csv` and `data.xlsx`.

```json
{
  "version": 1,
  "steps": [
    {"type": "split", "pages": 1},
    {
      "type": "extract",
      "format": "all",
      "template": {
        "version": 1,
        "mode": "regions",
        "ocr": "off",
        "fields": [
          {"name": "ID", "type": "text", "page": 1, "x": 0, "y": 0, "width": 1, "height": 0.5, "after": "ID:"}
        ]
      }
    },
    {"type": "rename", "pattern": "{field:ID}-{part}"},
    {"type": "folder", "keyword": "Invoice", "pattern": "Invoices", "otherwise": "Other"}
  ]
}
```

在 [JavaScript API](api/README.md) 使用 `workflow`，在 [MCP](mcp/README.md) 使用 `pdf4agent.workflow`。將上方流程物件放入 `options.plan`，另傳文件及所需模型。這些呼叫不會讀取瀏覽器的個人詞庫。若要讓代理沿用指定規則，請從「個人詞庫」匯出 JSON，於 PP 智慧校正流程的 `options.dictionaryFile` 提供這份詞庫檔（上限 1 MiB），MCP 使用工作目錄內的相對路徑。只套用到這次呼叫，不會回寫。

<a id="en"></a>
## English

Extract the toolkit and open `index.html` directly. These operations run offline on your device. Printed OCR is bundled. For handwriting, download the optional [PP](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip) or [GLM](https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip) pack first and select its intact ZIP. GLM prefers WebGPU and may take much longer on CPU. Each OCR step accepts ocrDevice set to auto, gpu or cpu.

### Run a batch

1. Select **New workflow** and add PDFs. To try the example, save the JSON above as UTF-8 `example.json` and choose **Import plan or profile**.
2. Select steps to edit. Drag or use arrows to reorder. OCR, split, extract, rename and folder steps can each appear once. For scanned pages, run OCR before keyword splitting. A matching page starts a new part. Searchable files without a match stay intact with a warning.
3. Names and folders can use `{name}`, `{index}`, `{part}` and `{firstLine}`. Extract before using a token such as `{field:ID}`. An empty or missing naming field fails that source file. Avoid sensitive values in filenames. Folder rules create one level inside the ZIP.
4. Choose **Run workflow**. You can cancel, inspect step previews and warnings, download successful files, then **Retry failed files**. Each retry has its own ZIP. Run again after changing settings. Closing the panel keeps the session until reload. Download results and export your plan first.

The browser batch editor accepts up to 100 PDFs, 64 MiB each, 128 MiB combined including the PP pack. Limits are 1,000 pages per source, 500 output PDFs and a 256 MiB ZIP. Use smaller batches on devices with less memory.

### Extract fields

- Open **Extract fields**. For interactive PDFs use **Interactive form (AcroForm)** before splitting or OCR to preserve field values.
- For fixed layouts choose **Draw regions**. Drag or enter percentages. Set each field’s name, page and type (text, number, date or phone). JSON uses fractions from 0 to 1 measured from the visible top left. A template supports up to 100 fields. After splitting, each part starts at page 1.
- For labels that move, select a broad region or **Use entire page**. The optional keyword `after` (up to 80 characters) takes the rest of the line after its first exact match in that region, skipping an adjacent colon and whitespace.
- Set printed OCR for regions without text. For handwriting add a preceding handwriting OCR step. **Test extraction** reads the first original PDF. Check the actual run after earlier steps change it. Text positions can be approximate. Verify names, dates and amounts. Invalid formats retain the original text with a warning.

### Teach and back up

Open **My dictionary** and enable it. In the regular OCR tool, use PP handwriting with smart correction. After recognition choose **Teach a correction**, select a raw letter, enter the intended one and choose **Apply and remember**. This updates the PDF text layer. Undoing a preview change leaves the rule saved. Delete it, clear the list or turn the dictionary off separately.

Learning is off by default and requires explicit confirmation. You can also enter matching-length words of 1–16 characters and one optional character on either side. Future PP smart correction, including browser workflows, matches the original OCR within a single line. Longer matches win, then more specific context, then more confirmations. Ties retain the standard suggestion. Rules are stored unencrypted in this browser’s IndexedDB. If storage is unavailable they last only in this tab. Export before closing, moving the toolkit or clearing browser data.

| JSON file | Export and restore |
| --- | --- |
| Plan (4 MiB) | **Export plan** saves steps and templates. Use **Import plan or profile** and select source PDFs and model packs again. |
| Template (256 KiB) | Use **Export template** and **Import template** inside the extraction step for field settings only. |
| Dictionary (1 MiB, up to 2,000 entries) | **Export JSON** and **Import JSON** inside the dictionary. |
| Profile (4 MiB) | **Back up plan and dictionary** saves both. Use **Import plan or profile** to restore. |

Importing a dictionary or profile replaces existing rules after confirmation and preserves the local enabled setting. Backups exclude scans and models. Rules, keywords and naming patterns can contain sensitive text. Keep backups private and import only trusted files.

For the [JavaScript API](api/README.md) use `workflow`. For [MCP](mcp/README.md) use `pdf4agent.workflow`. Put the sample plan object in `options.plan`, with documents and required model packs supplied separately. Neither interface reads your browser’s personal dictionary. To use exported rules for one PP workflow, attach the dictionary JSON (up to 1 MiB) as `options.dictionaryFile`. Use a workspace-relative path in MCP. The file stays read-only.
