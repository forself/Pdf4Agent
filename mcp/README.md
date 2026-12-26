# Pdf4Agent 本機 MCP

文件由本機無介面的 Chromium 執行 `api/client.js` 處理。Node 只負責 stdio、工作目錄與瀏覽器控制，沒有將 PDF／OCR／Office 文件引擎改寫成 Node 服務。所有處理檔案均留在電腦內。

## 批次工作流程 / Batch workflows

呼叫 `pdf4agent.workflow`，在 `options.plan` 放入網頁匯出的流程物件。以下使用工作目錄下的電子表單，按 Department 欄位命名文件，並在 ZIP 內附三種資料表。

```json
{"inputs":[{"path":"form.pdf"}],"options":{"plan":{"version":1,"steps":[{"type":"extract","format":"all"},{"type":"rename","pattern":"{field:Department}-{index}"}]}}}
```

Pass a version 1 plan object and workspace-relative PDF paths. Model ZIP descriptors go in `options.handwritingPack` or `options.glmPack`, alongside the plan. Only successful files are included in the output ZIP. Check warnings for individual failures. Local interactive dictionary settings are never read by MCP. To reuse rules exported from the dictionary dialog, pass `"dictionaryFile":{"path":"rules.json"}` inside the workflow options together with a PP model pack. Only smart PP handwriting accepts this optional 1 MiB attachment. It is read-only. [Guide / 操作說明](../WORKFLOWS.md) · [Plan / 範例](../api/examples/workflow.json)

## 離線翻譯 / Offline translation

將一份 PDF 與版本相符的 `Pdf4Agent-translation.zip` 放入工作目錄，再以以下參數呼叫 `pdf4agent.translate`。文件上限 64 MiB、200 頁及 50 萬字元。模型另有 256 MiB 額度，磁碟請預留一份模型暫存空間。

```json
{
  "inputs": [{"path": "document.pdf"}],
  "options": {
    "source": "ja",
    "target": "zh-Hant",
    "translationPack": {"path": "Pdf4Agent-translation.zip"},
    "format": "json"
  }
}
```

`source` 與 `target` 從 `zh-Hant`、`en`、`ja` 選兩個不同語言。中日互譯透過英文中轉，建議讀取 JSON 的 `pages[].pivot` 核對人名與數字。預設會在無文字頁面做 OCR，輸出重新排版的雙語 PDF。可傳入 `ocr: false` 跳過辨識，或用 `bilingual: false` 讓重新排版的 PDF 或 TXT 僅輸出譯文。JSON 固定含原文。

Call `pdf4agent.translate` with one PDF (64 MiB, 200 pages and 500,000 characters maximum) and the matching model ZIP (separate 256 MiB limit). Both paths must be relative to the workspace. Allow temporary space for one copy of the ZIP. Choose two different languages from `zh-Hant`, `en` and `ja`. Chinese ↔ Japanese uses English as an intermediate step. With `format: "json"`, each page includes the source, translation, OCR flag and any intermediate English text in `pivot`. The default is a reflowed bilingual PDF with OCR for pages without text. Set `ocr: false` to skip OCR and `bilingual: false` for translation-only reflowed PDF or TXT output.

若需保留 PDF 圖片與表格，請將預設的 `layout` 從 `reflow` 改為 `preserve`。此模式會在原頁面替換文字，辨識失敗或無法容納譯文的區塊保留原狀。限 PDF 輸出，忽略 `bilingual`。請檢查回傳的 `structuredContent.warnings`，校閱各頁並確認是否仍包含敏感原文。

```json
{
  "inputs": [{"path": "document.pdf"}],
  "options": {
    "source": "en", "target": "zh-Hant",
    "layout": "preserve", "format": "pdf",
    "translationPack": {"path": "Pdf4Agent-translation.zip"}
  }
}
```

To retain the original page layout, images and tables where possible, change `layout` from its default `reflow` to `preserve`. This replaces text in place. Blocks that cannot be read or fitted keep their original content. This mode accepts PDF output only and ignores `bilingual`. Review `structuredContent.warnings` and inspect the pages before sharing. Original content may still be present.

Run `node tests/translation-agents.mjs` with the matching model ZIP in `dist/` to verify the cross-origin browser API and stdio MCP.

## 啟動

需要 Node.js 22.15 或更新版本，以及已安裝的 Microsoft Edge、Google Chrome 或 Chromium。解壓完整專案即可執行，無須 `npm install`，也不會下載瀏覽器。

先建立供本次文件處理使用的目錄，例如 `C:/PdfJobs`，將來源文件放入其中，再啟動：

```powershell
node ./mcp/server.mjs --workspace C:/PdfJobs
```

請由 MCP 客戶端啟動此程式；直接在終端啟動會等待 stdin 的 JSON-RPC 訊息。stdout 只輸出一行一筆的 MCP 訊息，診斷訊息使用 stderr。

MCP 客戶端設定範例（請替換專案與工作目錄的絕對路徑）：

```json
{
  "mcpServers": {
    "Pdf4Agent": {
      "command": "node",
      "args": ["C:/Apps/Pdf4Agent/mcp/server.mjs", "--workspace", "C:/PdfJobs"]
    }
  }
}
```

可選參數：`--browser <瀏覽器執行檔>`、`--timeout <1000–600000毫秒>`、`--tier <1–5>`（也可用 `PDF4AGENT_TIER`）。`--tier` 只能調低 `api/deployment-profile.js` 設定的層級：第 1 層不列 `translate`、`workflow`，OCR 只剩印刷體，也不收模型包；第 2 層加回模型包與翻譯；第 3 層加回 workflow。`--timeout` 是沒有任何進度的最長時間，預設 240000 毫秒；持續回報進度的長影片或 OCR 不會因總時間過長而中止。亦可使用 `PDF4AGENT_WORKSPACE`／`PDF4AGENT_BROWSER` 環境變數。工作目錄必須明確指定且已存在。

## 工具與檔案

`tools/list` 直接依 `api/catalog.json` 產生每項文件工具的名稱、說明與選項 schema，另提供 `pdf4agent.inspect` 查詢頁數、大小、旋轉與表單欄位，以及 `pdf4agent.vision-check` 確認代理能否看圖。沒有任意 JavaScript 或命令執行工具。

```json
{
  "name": "pdf4agent.merge",
  "arguments": {
    "inputs": [{"path":"first.pdf","range":"1-3"},{"path":"second.pdf"}],
    "options": {"outputName":"combined","locale":"zh-TW"}
  }
}
```

```json
{
  "name": "pdf4agent.reorder",
  "arguments": {
    "inputs": [{"path":"source.pdf"}],
    "options": {"indices":[2,0,1]}
  }
}
```

`range` 使用從 1 起算的頁碼；`indices` 使用從 0 起算的索引。表單填寫前可呼叫 `pdf4agent.inspect`，再將實際欄位名稱放入 `options.formValues`。浮水印、圖片編輯與簽名附件分別使用 `options.watermarkImage`、`options.editImage`、`options.signatureImage`，值為 `{"path":"signature.png"}`。

`ocrMode: "handwriting"` 使用網頁預設的手寫模型 PP-OCRv6。請將 `Pdf4Agent-handwriting.zip` 原檔放進工作目錄。模型包計入每次呼叫的 200 MiB 總量。以下呼叫會寫出可搜尋的 PDF，可將回傳的輸出路徑傳給 `pdf4agent.extract-text` 再取得辨識文字。

For horizontal handwriting, `ocrMode: "handwriting"` uses PP-OCRv6, the default handwriting model in the web interface. Place its ZIP in the configured workspace. Omitting `ocrMode` selects printed OCR.

PP 預設啟用繁中智慧校正，優先參考後一字並轉換部分簡體字。若要取得原始辨識文字，請將 `options.smartCorrection` 設為布林值 `false`。印刷稿與 GLM 忽略此選項。

省略 `scale` 時，手寫 PP 採用 216 dpi（3 倍），印刷文字與 GLM 採用 108 dpi（1.5 倍）。可指定 `1`、`1.5`、`2` 或 `3`。PP 只在 3 倍時校正傾斜、去除表格線。

PP defaults to `smartCorrection: true`. It favors the following character and converts Simplified Chinese variants to Traditional Chinese. Set `options.smartCorrection` to `false` for raw recognition. Print and GLM ignore this option. MCP returns the final searchable PDF. Set `reviewCorrections: true` to also get the files for `pdf4agent.ocr-review`.

Omitting `scale` selects 216 dpi (3×) for PP and 108 dpi (1.5×) for print or GLM. Explicit values are `1`, `1.5`, `2` and `3`. PP applies deskew and table-line removal at 3×.

```json
{
  "name": "pdf4agent.ocr",
  "arguments": {
    "inputs": [{ "path": "handwritten-scan.pdf" }],
    "options": {
      "ocrMode": "handwriting",
      "handwritingPack": { "path": "Pdf4Agent-handwriting.zip" }
    }
  }
}
```

GLM-OCR 可改用 `"ocrMode": "glm"` 與 `"glmPack": {"path": "Pdf4Agent-glm-ocr.zip"}`。請先將該版獨立 ZIP 存入工作目錄。MCP 以串流將已開啟的檔案複製到專用的瀏覽器暫存目錄，透過本機瀏覽器的選檔介面讀取，完成或取消後清除。模型有獨立的 1 GiB 上限，工作磁碟須預留一份 ZIP 的暫存空間。GLM-OCR 優先使用 WebGPU。OCR 及其工作流程步驟用 ocrDevice 選擇 auto、gpu、cpu。翻譯、建立與編輯翻譯專案（`translate`、`translation-project`、`translation-edit`）用 `backend` 選擇相同的三項模式。GPU 失敗時改用 CPU，下載和每頁辨識時間可能大幅增加。請核對原稿的連筆字及繁簡字。

For GLM-OCR, pass `ocrMode: "glm"` and `glmPack: {path: "Pdf4Agent-glm-ocr.zip"}`. Allow temporary disk space for one copy of the model pack. Its dedicated 1 GiB limit leaves the document limits unchanged. GLM prefers WebGPU and can retry on CPU. OCR accepts ocrDevice and translation operations (`translate`, `translation-project`, `translation-edit`) accept `backend` (`auto`, `gpu`, `cpu`). Use a fast computer with sufficient memory. Allow substantially more time for the download and recognition. Configure the MCP server `--timeout` in milliseconds to limit the time without progress. Active processing can run longer.

For horizontal handwriting, put the matching release’s model ZIP inside the workspace and pass its relative path as shown above. This mode runs offline. Review the text for cursive and similar characters. Printed OCR is the default and uses the bundled language models.

輸出包含人類可讀說明及 `structuredContent`，列出工作目錄內的相對路徑、MIME、位元組數、SHA-256 與引擎警告。每次呼叫建立獨立的 `pdf4agent-output-<隨機識別碼>` 目錄，已存在檔案不會被覆寫。這些相對路徑可接續作為下一項工具的輸入。檔案不經 MCP inline base64 傳回，亦不會自動開啟或分享。

一般來源每檔最多 100 MiB、合計 200 MiB；圖片與附件 20 MiB；文件庫 192 MiB；影片 4 GiB，不計入合計；輸出合計最多 256 MiB、1200 檔。個別工具可能有更小的類型／大小限制。回覆過長時只附摘要，完整內容寫入 `fullResult.path` 的 JSON 檔。處理要求依序執行；在前一項完成前仍可送出取消通知。

## 離線與隔離範圍

每個 MCP 程序使用專屬暫存瀏覽器設定檔，不會讀取使用者既有分頁、Cookie 或瀏覽器資料。靜態服務與 CDP 僅監聽 `127.0.0.1` 的隨機連接埠。工作目錄沒有被掛載成 HTTP 資源；瀏覽器只收到本次呼叫讀取的檔案位元組。

瀏覽器請求受 CDP 攔截與本機代理限制，外部網路不允許。OCR 模型與 WASM 使用專案隨附資源。DOCX／XLSX／PPTX 轉 PDF 請指定 `options.officeMode: "light"`；需要下載供應商 runtime 的 `full` 模式沒有在此離線 MCP 介面開放。

拒絕絕對路徑、URL、`..`、符號連結、目錄 junction、多重硬連結，以及工作目錄外路徑。使用獨占建立寫入輸出，失敗或取消時刪除本次尚未完成的輸出目錄。請使用自己控制的工作目錄；這是應用程式的檔案政策，不是隔離惡意本機程序的作業系統沙箱。擁有相同帳號檔案修改權限的程序仍可能製造檢查與使用之間的競態。

## MCP 相容性與取消

遵循正式 [2026-07-28 stdio 規格](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio)、[版本規範](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)及 [tools 規格](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)。新版客戶端每次要求提供 `params._meta`：

```json
{
  "io.modelcontextprotocol/protocolVersion":"2026-07-28",
  "io.modelcontextprotocol/clientInfo":{"name":"MyClient","version":"1.0"},
  "io.modelcontextprotocol/clientCapabilities":{}
}
```

支援 `server/discover`、`ping`、`tools/list`、`tools/call`。新版回覆附 `resultType: "complete"`，其中 `server/discover` 與 `tools/list` 依規格另附 `ttlMs: 0` 與 `cacheScope: "private"`，更新程式後客戶端會重新讀取工具清單。亦支援 [2025-11-25 initialize 流程](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)，供既有 MCP 客戶端使用。

載入模型或執行引擎時，進度通知的 `params.message` 顯示階段名稱。`params._meta["io.github.forself/pdf4agent-resource"]` 提供 `phase`，可量測時另提供 `loaded`、`total`、`unit`。初始化期間可能沒有總量。

如要求的 `_meta.progressToken` 為字串或整數，會回傳遞增的 `notifications/progress`；進度為事件序號，沒有假定跨不同引擎一致的百分比。依[取消規範](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/cancellation)，送出 `notifications/cancelled` 與 `requestId` 後，該要求不再收到回覆，並中止瀏覽器工作。不回應取消的引擎會連同該暫存瀏覽器重啟，後續要求可繼續。

客戶端關閉 stdin，或送出 SIGINT、SIGTERM 時，伺服器會中止工作、關閉瀏覽器、刪除暫存設定檔後結束。若被強制終止則來不及清理，可能留下名稱以 `pdf4agent-browser-` 開頭的暫存目錄。

## 驗證

```powershell
node tests/mcp-smoke.mjs
node tests/agent-operations.mjs
node tests/handwriting-api-mcp.mjs --pack dist/Pdf4Agent-handwriting.zip
node tests/handwriting-api-mcp.mjs --mode glm --pack dist/Pdf4Agent-glm-ocr.zip
```

這項測試實際啟動 stdio 子程序及已安裝的瀏覽器，驗證協定、頁數與內容、影像、加解密、Office、掃描 OCR、取消、錯誤與工作目錄限制。結果寫入 `tests/mcp-verification-report.json`，實際產物保存在忽略封裝的 `output/mcp/latest/`，重跑會更換這個測試產物目錄。沒有引入 MCP SDK／Playwright／WebSocket npm runtime，也無新增第三方可重散布依賴。

第二個指令用瀏覽器 API 和 MCP 讀取同一個模型包，並以 PyMuPDF 獨立讀回輸出 PDF 的文字。此開發測試需要 Playwright 和 Python 的 PyMuPDF。可加上 `--pdf scan.pdf --expect "預期詞句"` 測試自己的掃描檔。

## 影片轉 PDF / Video to PDF

把翻頁影片放進工作目錄，直接交給 `pdf4agent.scan`：

```json
{"name":"pdf4agent.scan","arguments":{"inputs":[{"path":"book.mp4"}],"options":{"filter":"enhance"}}}
```

每個穩定的頁面會成為 PDF 的一頁，並自動偵測紙張邊界。`report.video` 列出每頁的時間與警告，例如模糊或手指遮擋。一次限一段影片，長度 24 分鐘、200 頁以內。

想先挑頁，改用 `pdf4agent.video-pages` 取得 JPEG。`frames: "all"` 附上每頁的候選畫面，`times: [3.2, 8]` 擷取指定秒數，`handCheck: true` 檢查手部，`bookSpread: {"spine": 50, "rtl": true}` 把跨頁切成左右兩頁。再把選好的 JPEG 依序交給 `scan`，並可用 `pages` 為每張照片設定不同的四角、旋轉與濾鏡。

能不能讀取影片取決於已安裝的瀏覽器。H.264、VP8、VP9 與 AV1 可在 Chrome 與 Edge 播放。HEVC（H.265，iPhone 的「高效率」格式）需要硬體支援，無法讀取時會回傳 `VIDEO_UNSUPPORTED`，請改存成 H.264 MP4。

Pass one video of someone turning pages to `scan`. Use `video-pages` first to choose frames, capture exact times or split open spreads.

## 需要看圖的操作 / Calls that need vision

伺服器不採信代理自稱看得到圖。`pdf4agent.view` 一律需要 `visionToken`。`scan`、`images`、`edit`、`sign`、`redact`、`redact-raster`、`workflow`、`edit-blocks` 與 `translation-edit` 只在下列情況需要：

- 依照片畫面給出的四角、分割線或選取範圍。
- PDF 頁面沒有文字層，卻給出頁面上的位置。

1. 不帶參數呼叫 `pdf4agent.vision-check`，會收到一張 MCP 圖片。代碼只在圖片裡，文字與中繼資料都沒有。
2. 帶 `challenge` 與 `answer` 再呼叫一次，答對取得 `visionToken`。
3. 之後需要看圖的呼叫都附上 `visionToken`，到伺服器結束前有效。

憑證跟著呼叫傳遞，因為 2026-07-28 協定沒有連線初始化，同一個伺服器也可能同時服務多個代理。沒有憑證時立即回傳 `VISION_REQUIRED` 與 `retryable: false`，並列出不需要看圖的替代工具。答錯或要了圖卻不回答，累計三次後改回 `VISION_UNAVAILABLE`，重新啟動伺服器前不再出題，已通過的代理不受影響。

下列位置不需要憑證：`read-blocks` 的區塊與有文字的頁面、從 `analyze-images` 原樣複製的四角與分割線、使用者親自給的數字（加上 `"coordinatesFrom": "user"`）。`coordinatesFrom` 由代理自行聲明，伺服器無法驗證。

The server tests vision instead of trusting a claim. The code appears only in the picture. Without a token, a call that depends on looking fails at once with `VISION_REQUIRED`, `retryable: false` and the text-based alternative. Three failed or unanswered pictures end the test until the server restarts.

## 網頁互動功能的對應工具 / Staged tools

| 網頁功能 | MCP 工具 |
| --- | --- |
| 書本與影片掃描 | `scan`、`video-pages` |
| 偵測紙張邊界、圖片自動分割線 | `analyze-images`，再交給 `scan` 或 `images` |
| 預覽頁面 | `view`（需要看圖） |
| 編輯文字與圖片區塊 | `read-blocks`，再交給 `edit-blocks` |
| 手寫校正檢視 | `ocr` 加 `reviewCorrections: true`，再交給 `ocr-review` |
| 個人詞庫 | `handwriting-dictionary`，用於 `ocr` 或 `workflow` 的 `dictionaryFile` |
| 翻譯專案、詞彙、翻譯記憶、逐區修改、區域辨識、品質檢查 | `translation-project`，再交給 `translation-edit` |
| 文件知識庫 | `library-update`、`library-query` |

- 每次呼叫都寫出新檔，舊檔就是復原點。`.p4a` 與 `.p4adb` 可在網頁開啟，密碼保護也相容。
- `translation-project` 不帶模型包時只列出原文，代理可用 `translation-edit` 自行填入譯文，再以 `check: true` 檢查數字、日期、專名與漏譯。
- `library-query` 的 `passages` 回傳可引用的段落，由呼叫的代理作答。本機問答模型與雲端連線沒有對應工具。
- 即時相機拍攝沒有對應工具，請傳入照片或影片。介面語言、外觀、自動儲存、離線快取與隱私監看只屬於網頁。
- Office 完整模式需要下載執行環境，與離線原則衝突，仍未開放。

## 圖片分頁 / Split images into pages

```json
{"name":"pdf4agent.images","arguments":{"inputs":[{"path":"spread.jpg"},{"path":"cover.png"}],"options":{"paper":"original","margin":0,"imageCuts":[{"x":[0.5],"order":"rtl"},null]},"coordinatesFrom":"user"}}
```

這個例子先輸出跨頁照片的右半和左半，再輸出完整封面。`imageCuts` 與輸入逐一對應，`null` 保留整圖。直線用 `x` 從左量，橫線用 `y` 從上量。各軸用遞增的 0 到 1 之間的比例，單張最多 100 頁。分割與閱讀順序詳見[網頁 API](../api/README.md)。

Supply one entry per image. This call yields three pages, the right half of the spread, the left half, then the whole cover. Use `y` to split horizontally or combine both axes for a grid. Omit `imageCuts` for one page per image.

## 掃描轉 PDF / Photo scanning

```json
{"name":"pdf4agent.scan","arguments":{"inputs":[{"path":"front.jpg"},{"path":"back.jpg"}],"options":{"autoCrop":true,"filter":"enhance","paper":"A4","outputName":"scan"}}}
```

本機依序校正並合併兩張照片。請查閱回傳的警告並檢查裁切結果。若需手動設定四角，請參閱[網頁 API](../api/README.md)。看圖決定的四角需要 `visionToken`；使用者直接給的數字請加上 `"coordinatesFrom":"user"`。

Use workspace-relative images in page order. Both the local detector and the manual crop work without camera access. Check the output before discarding the originals.

For a fixed camera, pass the same normalized corners and edge midpoints for all images. This example enables UVDoc at 75% inside those boundaries. Omit both `uvdocPack` and `unwarpStrength` for manual correction only.

```json
{"name":"pdf4agent.scan","arguments":{"inputs":[{"path":"page01.jpg"},{"path":"page02.jpg"}],"options":{"corners":[0,0,1,0,1,0.94,0,0.94],"edges":[0.5,0.05,1,0.47,0.5,0.99,0,0.47],"uvdocPack":{"path":"Pdf4Agent-uvdoc.zip"},"unwarpStrength":0.75},"coordinatesFrom":"user"}}
```

此例將同一組邊界套用到兩張照片，各自執行 75% 強度的 AI 攤平。模型包應位於指定的工作資料夾。只需手動校正時可移除模型包與強度選項。
