# 驗證紀錄

## 圖片分析修正（2027-01-01）

- `analyze-images` 找紙張前先載入 `js/document-resources.js`。1.32.2 起少了這一步，同一個工作階段沒有先執行過 `scan` 時，會回報 `Cannot read properties of undefined (reading 'scan')`。
- `tests/agent-operations.mjs` 的 `sight` 在 Windows 的 Chrome 159 與 Edge 159 各 6 項通過。同一支測試的 `video`、`files`、`packs`，以及 MCP、`tests/keep-quality.mjs`、隱私與 41 項工具的桌面和手機介面，也在兩個瀏覽器通過。
- `npm run verify:package` 加入 `sight`，沒通過就不能發行。執行時需要已安裝的 Chrome 或 Edge，可用 `PDF4AGENT_BROWSER` 指定瀏覽器執行檔。

## Windows 複測與 Excel 列印欄寬（2026-12-31）

- 在 Windows 以 Chrome 159 與 Edge 159 複測下一節的三項修正和 Excel 列印設定。`test:excel`、`test:word`、`test:documents`、`test:office`、`test:privacy`、`test:controls`（桌面與手機各 41 項工具）、`tests/keep-quality.mjs`、進階引擎與進階介面測試通過。
- 以 Microsoft Excel 與 Word 開啟五份只有橫線的密集表格（行距 12 與 15 點，最多 45 列 5 欄），每一格的列、欄與內容都正確。c70898b 有兩份整張併成一格或沒有表格。
- Excel 轉 PDF 的列印欄寬改依活頁簿的預設字型換算，單位在 Excel 16 以 11 種字型、5 種字級量得。原本一律以 Calibri 11 計算，預設字型為新細明體 12 時，短編號會折成兩行。一份 240 列的活頁簿由 14 頁變成 8 頁，編號全部完整，設為一頁寬的三張工作表頁數與 Excel 相同。未量測的字型以 Calibri 的單位估算。
- 沒有指定對齊的數字與日期改為靠右，列印版面與一般表格都適用。文字與已指定對齊的儲存格不變。
- `npm run test:office` 的 19 項檢查通過，新增的欄寬檢查在 db6a47f 失敗。
- 手寫校正比較以本版重測，錯誤字數仍為 16 與 4。[Chrome 紀錄](tests/handwriting-personal-regression-report.json)中位數為 5.355 與 5.476 秒，[Edge 紀錄](tests/handwriting-correction-ui-report.json)為 5.109 與 5.525 秒。Edge 紀錄原為 1.9.0 版，下方 1.9.0 一節的秒數是當時的結果。
- 下列檢查未通過，在 c70898b 也以相同方式失敗：
  - `tests/agent-operations.mjs` 的 `sight`：`analyze-images` 出錯，已在上一節修正。
  - 以 Edge 執行 `tests/api-browser.mjs` 與 `tests/api-cross-origin.mjs`：測試攔到 Edge 內建擴充功能的請求。41 項工具都有輸出，沒有其他對外請求，Chrome 通過。
  - `tests/ocr-engine-ui.js`：OCR 進度值中途會倒退。略過這一項後，其餘檢查通過。

## 橫線表格、壓縮與 OCR 原圖（2026-12-30）

- 只有橫線的表格，線貼近文字時不再當成底線或填空格。一份試算表樣本轉 Excel 由 6／156 格變成 156／156，轉 Word 由 0／156 變成 150／156，表頭仍在表格外。線與基線相距 1.5 到 5 點共 14 份樣本，Excel 與 Word 的列欄都正確。
- 壓縮預設只重新壓縮圖片。六張相片加中文報告的樣本由 2,543 KB 變成 307 KB，每頁文字完全相同。CMYK、灰階、透明、索引色、共用與表單物件內的圖片都以另一套 PDF 引擎核對過畫面，黑白掃描維持原樣。
- 印刷 OCR 保留掃描頁的原圖。200 dpi 中文掃描由 3,211 KB 變成 1,581 KB（原檔 1,569 KB），圖片位元組與原檔相同，辨識結果不變。四個旋轉角度加裁切框的文字位置一致。
- 82 份既有樣本轉 Excel、Word、PowerPoint，內容和修改前逐位元組相同。以上在 Linux 與 Chromium 158 執行。
- `npm run test:excel` 16 項、`npm run test:word` 28 項與 `node tests/keep-quality.mjs` 通過。

## PDF 轉 Excel 重建（2026-12-26）

- 改用 PDF 轉 Word 的表格分析，每頁仍是一張工作表。保留合併儲存格、框線、底色、縮排與對齊，並排的表格維持並排，段落接回同一格。沒有框線的表格改以多列共同的左右邊界分欄，只隔一點點的兩欄也能分開。
- 金額、百分比、西元年月日與括號負數存成數值，並寫入對應的顯示格式。只有依格式顯示後與原稿逐字相同才存成數值，其餘維持文字，例如前面有 0 的編號、時間、民國日期、電話與 `=` 開頭的文字。
- 三份試算表樣本由 LibreOffice 輸出成 PDF 再轉回，和原始儲存格比對：改前 435／694 格正確，改後 694／694。
- 另外產生三份較大的表格（24 欄 240 列有框線與無框線各一份、8 欄 1,500 列一份），20,315 個儲存格的列、欄與內容全部相同。損益表、發票、寬表、稀疏清單與合併標題五份報表共 213 格也全部落在正確的列。
- 錯誤的字元對照表現在也會修正。一份 30 頁的實際文件原本有 38 處空白變成連續的左括號，改後沒有，文字與 PDF 轉 Word 的結果一致。
- 表格上方的標題保留框線。沒有框線但對齊表格中央或右緣的標題與單位說明，合併到表格的寬度並保留對齊。
- 同一個標題下並排的表格，列數不同或起始列不同時各自保留儲存格，空白處不合併也不多畫框線。23 種排法由試算表輸出成 PDF 再轉回，內容、合併範圍與框線都和原檔一致。PDF 轉 Word 使用同一套分析，也一併修正。
- 標題緊貼表格或表頭有兩層時，逐欄找出表頭再判斷資料的對齊。置中的表頭維持置中，PDF 轉 Word 的金額靠右而不加縮排，不再折行。
- 括號負數與正數的右緣略有落差時，仍判為靠右。沒有框線的表格也會辨認靠右或置中的表頭。PDF 轉 Word 不再把這類表格的表頭與第一筆資料，或欄位很窄時的數列資料，併在同一列。
- `npm run test:excel` 的 15 項檢查通過，包含 20,000 個隨機數值的往返比對。
- 網站上的 PDF 工具共用一個固定的 PDF.js worker。原本關閉一份文件時會連 worker 一起關，緊接著開啟的下一份會被誤報為無效的 PDF。`node tests/pdf-worker.mjs` 檢查關閉途中開檔、同時開兩份、取消與損壞檔案之後再開檔。
- 15 份樣本的 PDF 轉 Word 與 PDF 轉 PowerPoint 結果，除文件屬性外逐位元組不變。
- 在 Windows 以 Microsoft Excel 與 Word 開啟六份合成報表的轉換結果，都不需修復。儲存格文字、數值、對齊、框線、合計與日期篩選和原檔一致，Word 的表頭自成一列，金額不折行。靠左又沒有框線的標題，在 PDF 看不出原本的合併範圍，因此不合併。
- 欄位由位置推算。相鄰兩欄幾乎相連又沒有其他列可對照時，仍可能併成一格。

## v1.32.2 本機資源與問答 / Local resources and document Q&A

執行 `npm run test:assets`，讓不同的 PDF.js 與印刷辨識資源各中斷一次，再用實際文件與英文字樣檢驗復原結果。另測試來源限制、損壞的內容與取消等待。測試只使用合成資料。

從主畫面進入內嵌知識庫，在下節的測試指令加入 `--all-models --runs 1`。除 MiniLM 外，也匯入 mMARCO 與 Qwen 0.5B、1.5B。檢查重排來源、金額、引用與實際完成的 GPU 工作。另以 `--cpu` 停用 GPU、`--recover` 模擬第二次向量計算時裝置失效，分開執行。

Run `npm run test:assets` for interrupted PDF.js and Tesseract downloads, real OCR, origin checks, tampering and cancellation. For embedded document Q&A, add `--all-models --runs 1` to the command below. This tests MiniLM, mMARCO and both Qwen models with synthetic data. Check citations, amounts and completed GPU jobs. Use `--cpu` or `--recover` in separate runs for fallback checks.

## v1.32.1 內嵌知識庫 / Embedded document Q&A

透過 Pdf4Agent 首頁開啟文件知識庫，匯入兩份合成測試文件。手動選擇 WebGPU，再從本機載入 MiniLM。以中文詢問法國首都，核對第一個英文來源是否為 France 和 Paris。每輪開新瀏覽器，確認回傳 384 維向量且裝置仍為 WebGPU。只看選單狀態不足以判定有使用 GPU。

Run `npm run test:knowledge:gpu -- --root <extracted-directory> --pack <Model4Agent-MiniLM.zip>` with a hardware WebGPU device. The default starts three fresh profiles at each of 1440, 820 and 390 pixels. Add `--url <site/>` for a static website, and optionally `--edge` for Microsoft Edge. Tablet and phone tests emulate touch and viewport size.

| 額外參數 | 驗證內容 |
|---|---|
| `--cpu` | 停用 GPU 仍手動要求 GPU，確認改用 CPU 並保留正確引用 |
| `--recover` | 在第一筆 GPU 查詢成功後，對下一筆查詢模擬裝置故障，確認 CPU 接手且來源相同 |
| `--resource interrupted` | 僅供本機 HTTP。攔截第一次加速程式請求，第二次載入須使用相同的完整性值並完成 GPU 運算 |
| `--resource tampered` | 僅供本機 HTTP。兩次都送入改寫內容，瀏覽器須拒絕執行並改用 CPU |

實測本機 HTTP 的首次連線重設後，第二次請求取得 9,647,888 位元組的加速程式，與正式檔案相同，MiniLM 回傳 384 維向量。兩次都回傳被改寫的程式時，瀏覽器的完整性檢查擋下兩次回應，沒有執行該程式，改由 CPU 查到相同段落。單看舊版的啟動失敗代碼無法斷定當時的傳輸狀況。

## v1.32.0 本機運算裝置 / Local processing

- 在檔案與本機 HTTP 頁面匯入舊版翻譯 ZIP，六個語向逐項核對。Chrome 和 Edge 停用 GPU 再手動要求 WebGPU，實際回報 `gpu-unavailable` 及 CPU，繼續產生譯文與 PDF。重跑指令為 `PDF4AGENT_NO_WEBGPU=1 node tests/translation-ui.mjs chrome` 或改用 `msedge`。
- PP-OCRv6 和 GLM-OCR 使用既有模型包，檢查手寫辨識、PDF 文字、原稿像素、損毀包拒絕和取消。沒有可用 GPU 時也必須拒絕損毀的 ZIP。完整數據見 [手寫對照](tests/glm-ocr-report.json) 與 [校正測試](tests/handwriting-personal-regression-report.json)。
- 保留表單、影片、裁切及分階段代理操作更新。檢查 [41 個靜態工具](tests/api-verification-report.json)、跨來源呼叫、MCP 與新增的翻譯專案參數。可用 `node tests/api-catalog.mjs` 核對 OCR、翻譯、翻譯專案和編輯選項，`node tests/translation-agents.mjs` 檢查 API 及 MCP 匯出。
- Chrome and Edge verified the CPU fallback with hardware acceleration disabled. The document and translation models are supplied as separate unchanged ZIPs. The tests used desktop browsers with simulated phone touch and viewports. Timing and accelerator availability depend on the device.

## v1.31.0 PDF 表單中文選項與 MCP 結束處理（2026-12-25）

- 有中文選項的下拉欄位沒有選取，或清空已選的值時，表單工具原本不會結束，按鈕也一直停用。原因是中文字型已經嵌入，卻沒有用到任何字，寫出字型時在 Promise 之外出錯。現在字型至少保留一個字。`npm run test:documents` 的 `document-tools` 14 項全部通過，其中一項檢查這個情況。
- 瀏覽器複測使用兩份只有一頁的 PDF，下拉欄位選項是「臺北、高雄、臺中」，一份未選，一份已選「臺北」。各試不選、清空、選一個值，以及這三種情況加上平面化，共六種。在 Chrome 與 Edge、桌面 1440 × 960 與手機 390 × 844 觸控模擬、斷網直接開檔與本機 HTTP 下操作，48 次都能完成，按鈕恢復可按，並能再執行一次。
- 下載檔以 pdf-lib 與 MuPDF 分別讀回。保留欄位時，選取的值與選項正確。平面化後沒有欄位，頁面上只有選取的值，不選與清空時沒有殘留文字。
- 同一份測試在修正前的 c4eafba 上，不選與清空的四種情況都停在按鈕停用的狀態。文字欄填入中文時不會重現，因為字型已經有字，所以測試只填英文。
- MCP 的 `server/discover` 與 `tools/list` 依規格附上 `ttlMs` 與 `cacheScope`。收到結束訊號或 stdin 關閉時，伺服器會關閉瀏覽器並刪除暫存設定檔。`npm run test:mcp` 在 Windows 上 19 項通過。Windows 無法把 SIGINT、SIGTERM 送給 Node 子程序，這裡只驗證關閉 stdin，兩種訊號的檢查只在 Linux 執行。
- 41 項工具的直接開檔測試在 Chrome 與 Edge 的桌面及手機版重跑，隱私、離線快取、API 與 MCP 報告也一併更新。手機為觸控模擬，沒有使用實體手機。Office 完整模式、手寫與翻譯模型包這次沒有重測。

## v1.31.0-ui.1 啟動與版面位移

[測試程式](tests/loading-layout.mjs)以合併工具卡可見、搜尋欄可用、載入指示結束的第一幀計時。比較修正前後同一電腦的獨立瀏覽器環境。每種尺寸的本機 HTTP 及斷網 file 各取三次中位數。另在 HTTP 測試中將主程式回應延遲 350 毫秒、其餘請求各延遲 65 毫秒，逐一檢查首次載入時的位移來源。表中箭頭由原版指向修正版，耗時單位為毫秒。

| 版面 | HTTP | 斷網 file | 延遲回應 | 延遲時的位移分數 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 1440 × 900 | 378 → 280 | 317 → 226 | 1289 → 717 | 0 → 0 |
| Edge 1024 × 768 | 384 → 282 | 296 → 244 | 1300 → 716 | 0 → 0 |
| Chrome 768 × 1024 | 399 → 311 | 366 → 252 | 1339 → 719 | 0.03071 → 0 |
| Edge 390 × 844 | 516 → 291 | 397 → 241 | 1533 → 718 | 0.03661 → 0 |

原版在窄螢幕掛載隱私按鈕後，主區塊頂端會從 77 px 移到 111 px。以 Bricks4Agent 的相同觸控尺寸預留第二列後，修正版 28 次觀察都沒有位移。頁面請求由 HTTP 的 29 次和 file 的 30 次降到 14 次和 15 次。載入測試隔離背景快取，另以 [實際合併測試](tests/startup-performance.mjs)檢查啟用快取時的用量和輸出。時間受電腦負載影響，平板與手機使用視窗和觸控模擬。

執行 `npm run test:startup-layout` 測試本機版，也能用 `node tests/loading-layout.mjs --root <解壓目錄>` 驗收解壓內容。使用 `npm run test:startup` 檢查文件引擎只在開啟工具時載入。

## v1.27.0 網站離線快取與完整性檢查

- 使用 Chrome 與 Edge 的乾淨瀏覽環境，分別在桌面與 390 像素觸控模擬下測試。先讓本機測試網站額外插入無執行能力的測試節點。初始畫面仍須警告，快取的 HTML 與離線重新整理的頁面都必須與發行檔逐位元組一致。斷網分割三頁 PDF，獨立讀回下載檔並比對預覽。
- 驗證被改過的首頁副本、資源清單、樣式、其他頁面備份與既有快取均會遭拒。實際測試 404、重新導向、失敗後重試，並核對內容安全政策、權限、來源與類型保護標頭。測試不會變更現有瀏覽器設定，所有快取都在獨立測試環境建立。
- 執行 `npm run test:cache-integrity`。要用解壓後的檔案啟動測試網站，可執行 `node tests/cache-integrity.mjs --root <解壓目錄>`。執行 `npm run verify:package` 核對 ZIP 中的 HTML、備份、固定摘要、快取清單和實測版本。版本不符就停止發行。
- 自動化案例另見 [HTML 完整性檢查](tests/cache-integrity.mjs)、[隱私測試](tests/privacy-report.json)、[離線網站測試](tests/offline-verification-report.json) 及 [載入進度與快取](tests/resource-progress-report.json)。完整快取從 1,179 項調整為 1,180 項，增加一份按需載入的備份資料檔。首次快取仍為 28 項啟動資源和一份清單。

<a id="v126"></a>
## v1.26 首頁載入和工具驗證

### 首次開啟有多快

以同一台電腦、Chrome 和全新瀏覽器環境，每組各跑三次，列出從開始導覽到首頁工具可操作的中位數。比較基準為變更前的 `882e9ce`。HTTP 使用本機靜態伺服器。`file:` 從解壓資料夾直接開啟，停用網路。手機採 390 × 844 觸控模擬。測量不代表實體手機、公開網路或個別工具處理文件的耗時。

| 開啟方式 | 原版 | v1.26 | 頁面請求數 | 頁面讀取位元組數 |
| --- | ---: | ---: | ---: | ---: |
| 網站，電腦 1440 px | 990 ms | 391 ms | 435 → 29 | 6,080,544 → 822,926 |
| 網站，手機 390 px | 923 ms | 385 ms | 435 → 29 | 6,080,544 → 822,926 |
| 斷網，電腦 1440 px | 507 ms | 362 ms | 43 → 30 | 5,619,675 → 751,223 |
| 斷網，手機 390 px | 511 ms | 359 ms | 43 → 30 | 5,619,675 → 751,223 |

按檔案原始大小統計，未計傳輸壓縮。網站首頁讀取的 JS 由 413 支減為 7 支，直接開檔由 22 支減為 9 支。若將背景快取和頁面載入的資源合併去重，網站首訪由 45,308,076 降至 831,703 位元組。新版四組的累積版面位移中位數均為 0。每輪都搜尋、合併兩份 PDF，檢查預覽及實際下載的五頁 PDF。

初始快取清單只有 28 個啟動檔案，另有資源清單。實測使用分割後有 32 項基本資源，使用者按下「備妥離線快取」後為 1,179 項，仍須另選 OCR 語言、Office 引擎或匯入選配模型包。瀏覽器有可能清除快取。完全斷網使用建議下載 ZIP。

- [首次載入回歸](tests/startup-performance.mjs) 可用 `npm run test:startup -- --runs 3` 重測。以 `--url https://forself.github.io/Pdf4Agent/` 可單測公開網站。以 `--root` 選取解壓資料夾，測舊版另加 `--baseline`。
- [載入進度及失敗重試](tests/resource-progress-report.json) 測試 404、重試、重複點擊、搜尋取消、切換引擎、快取尚未接手就先操作、斷網重開和進度。另見[離線 OCR 和 Office](tests/offline-verification-report.json)。
- 桌機與手機分別從本機 HTTP、斷網 `file:` 啟動，操作全部 41 項工具，核對 Bricks4Agent 執行實例、預覽雜湊和下載結果。直接開啟報告分為 [Chrome 電腦](tests/file-ui-report.json)、[Chrome 手機](tests/file-mobile-ui-report.json)、[Edge 電腦](tests/file-edge-ui-report.json) 及 [Edge 手機](tests/file-mobile-edge-ui-report.json)。各工具採代表性輸入，未窮舉所有檔案與設定。
- [元件及相關測試](BRICKS4AGENT.md) 使用 Bricks4Agent `0420b3d`，沒有本機補丁。另測工作流程、個人詞庫、欄位擷取、圖片分割、區塊編輯、拍照及影片掃描、手寫 OCR、翻譯專案、隱私檢查、API、MCP 與授權。整合時發現並修正修復工具單獨開啟時缺依賴、編輯器重用同一套元件及離線翻譯與手掌偵測的背景執行錯誤。

GATE: OPEN 10 (rounds used up)

### Taste 自動檢查與設計取捨

本版使用軟體類別，主要動作是選擇工具。原本 19 筆是上次檢查的逐筆紀錄，同一規則可能在不同元素上出現數次。這次的十筆保留項目包含新發現的末列問題，不能把兩版的總數直接相減當成修正數。

- **操作與視覺**　藍色對應可操作的項目，深淺底色沿用 Bricks4Agent 主題。標題、欄位、說明使用系統字型與既有字級。標題兩側的文件圖示在本機繪製，分類及工具圖示協助掃讀。搜尋、常用入口和第一列工具在同一個視窗可見。文字採動詞開頭，提示說明下一步及檔案處理方式。
- **檢查範圍**　第一輪 18 筆，調整鍵盤焦點、最後一列、標題層級及留白後，第二輪有 15 筆。前兩輪未套用豁免。五種寬度的一致性初檢累計 80 次未符、10 次提醒，快速複檢 1440 和 390 px 累計 16 次未符、10 次提醒，兩者涵蓋範圍不同。最終保留 10 筆，另有 7 項非阻擋提醒。320 px、首屏、工具目錄和頁尾另有操作與幾何量測。
- **文案與效率**　copy-lint 未回報錯誤或提醒。檢查工具能讀取的靜態文字有限，另以實際瀏覽器切換三種語言。效能檢查沒有失敗，桌機與手機各有一次初始 JavaScript 解析量提醒，約 559 KiB，含程式完整性資料。保留進入頁面時的隱私監測。速度以本節實際首次開啟數據為準。
- **其他提示**　工具名稱保持簡短。工具說明按同一個目錄列出，非單篇長文。導覽各層的字級反映用途。下載按鈕左側有圖示，所以單量文字並不置中。鍵盤焦點外框立即出現，元件本身的內框有淡入效果。實按 Tab 和 Enter 已驗證繁中跳轉連結。未增加分享預覽圖片或外部依賴。沒有新增表單、照片或需要假設的商家資訊。

#### 五筆人工核實的例外

- `off-grid`　檢查比對分類按鈕內的圖示和下方第三張卡片的左側，兩者是獨立欄位。分類群組的起點才是對齊基準，桌面與第二欄卡片最大實測差 0.016 px。
- `hidden-content`　工具操作需在瀏覽器內執行 JavaScript。停用時會提供三語說明，Chrome 在 320、1440 px 的實測均完整可讀，停用按鈕不會誤導使用者。
- `container-edges`　工具首頁第一層放搜尋區、目錄兩個區塊。規則要求名為 hero-text 的介紹區，並未量出實際邊距誤差。三語與兩個主題的左右邊距分別核對。
- `container-edges`　工具頁尾同時提供版本資訊、說明與授權連結、可操作的離線快取區。規則要求兩個宣傳頁區塊，實測三個區塊在窄螢幕能換行且無重疊。
- `edge-left`　以 1440 px 實測，頁尾說明連結與第三欄工具卡的左界同為 728.484375 px，版本資訊與第一欄同為 64 px。檢查器沒有把工具網格列為可用的對齊線。

#### 仍未符合的檢查

| 規則 | 保留原因 |
| --- | --- |
| `row-gap` | 41 項無法均分。桌機保持欄寬一致，末列留白。窄螢幕最後一項跨兩欄，保留完整文字和觸控空間。 |
| `no-visual` | 不將圖像擴張到整份工具目錄面積的四分之一，避免擠掉搜尋與操作入口。 |
| `card-layout` | 同類工具使用同一版型便於尋找及比較，可切換清單。 |
| `moment-none` | 操作回饋和進度已反映狀態，不加入獨立的展示動畫。 |
| `hero-screen` | 首頁包含可篩選的完整目錄。清單長度隨查詢改變，不固定在第一屏結束。 |
| `section-height` 頁尾 | 版本、說明及快取進度採用內容所需高度。 |
| `section-height` 頁首 | 導覽列保留正常高度，首屏不覆蓋語言和隱私操作。 |
| `one-section` | 捲至底部可同時看到末列工具和離線狀態。 |
| `one-heading` | 主標題辨識整個工具箱，次標題說明當前篩選類別，兩者都有導覽用途。 |
| `hero-fold` | 頁面允許連續捲動，無需先捲過全螢幕介紹。 |

### 先前 19 項逐筆審查

本次按 v1.25 最後一輪 Taste 報告 `125-gate3.log` 的順序複查 19 項。優先考量能否迅速找到工具、鍵盤與單手操作、三種語言的可讀性，以及離線使用。下表說明每項決定，本版自動檢查結果見上表及以下設計說明。

| 編號 | 原檢查與原因 | 處理方式與判斷 |
| --- | --- | --- |
| 1 | `no-visual` 把 41 項工具都算進首頁區塊，圖像只佔約 5%，低於建議的 25%。 | 保留本機繪製的文件插圖及功能圖示。窄螢幕優先保留搜尋與可點選的工具，不增加裝飾圖片或下載量。 |
| 2 | `card-layout` 偵測到 40 張卡片使用相同版型。 | 同一份工具目錄應可按相同位置快速比對名稱和用途。沿用 Bricks4Agent 的 FeatureCard、分類圖示與清單切換，窄螢幕末列僅餘一項時才改成橫排。 |
| 3 | `cta` 搜尋區沒有明確的主要操作。 | 在搜尋欄旁增加「查看結果」BasicButton，保留輸入即篩選和鍵盤操作。按鈕標示其控制的結果區，系統朗讀工具數量變化。 |
| 4 | `off-grid` 桌面「全部工具」比卡片第二欄向左偏 6 px。 | 工具列按下方卡片相同的欄寬和欄距計算起點。分類可使用至右側檢視按鈕前的空間，解決中型筆電最後一項落單的情況。 |
| 5 | `moment-none` 缺少獨立的展示動畫。 | 按鈕回饋、焦點與載入進度直接反映操作。滑鼠懸停卡片時只上移 2 px，保留系統減少動態效果設定。省略需要額外資源的展示段落。 |
| 6 | `hero-screen` 工具列表被計入首屏，高度達 2587 px。 | 把標題、搜尋與常用操作放在頁首區塊，另設有名稱的工具目錄。維持自然高度，讓使用者開啟後即可看到首列工具。 |
| 7 | `section-height` 原頁尾高 103 px，未滿一個 900 px 畫面。 | 頁尾獨立於主要工作區，依說明、授權、離線快取操作及進度自動決定高度，避免為短內容保留整屏空白。 |
| 8 | `section-height` 首頁在導覽列下方約 76 px 開始。 | 保留正常排列的導覽列，避免語言選單、隱私狀態及下載操作覆蓋標題。手機上讓隱私狀態獨立成列。 |
| 9 | `one-section` 最後一列工具和頁尾同時可見。 | 讓頁尾與 main 平行，工具目錄結尾留出間距並加分隔線。可以同時看到搜尋結果及離線狀態，無需強制整屏捲動。 |
| 10 | `one-section` 麵包屑文字容器直接置於 main。 | 將保留給輔助技術的目前位置文字放回導覽區。主要內容只包含工具首頁與工作區。 |
| 11 | `one-heading` 首屏同時包含主標題和「所有工具」二級標題。 | 主標題留在搜尋區，工具目錄以二級標題命名。分類和檢視選項有清楚的上下文，保留標題導覽功能。 |
| 12 | `container-edges` 桌面導覽列左右只留 60 px。 | 導覽列、主內容和頁尾共用同一個寬度與邊距規則。1440 px 畫面的左右邊距均為 64 px。 |
| 13 | `container-edges` 主內容亦只留 60 px。 | 搜尋、目錄、工作區共用上述規則。在 390 px 手機左右約為 17.55 px，320 px 畫面則保留 16 px。 |
| 14 | `container-edges` 頁尾的 60 px 邊距未符合建議。 | 版本、使用說明、授權和快取狀態沿用同一容器。窄畫面可換列，保留底部安全區。 |
| 15 | `container-edges` 跳到主要內容的連結位於頁首結構外。 | 移入導覽列，保留第一個 Tab 焦點和原有的主內容目標，取得焦點時在共用邊距內顯示。 |
| 16 | `container-edges` 第 41 張卡片的標題和說明比容器左側多縮入 87 px。 | 桌機末列維持正常卡片寬度，窄螢幕末列只剩一張卡片時將圖示移到右側，文字和上方卡片使用相同的內距。其他搜尋結果依正常欄寬排列。 |
| 17 | `off-grid` 手機隱私狀態原本從 x 36 px 起排，比左側基準多 22 px。 | 在手機將狀態點移到文字後方，保留狀態文字及警示色，首字與工具目錄對齊。 |
| 18 | `off-grid` 手機「使用說明」圖示多縮入 12 px，環境文字也偏右。 | 移除按鈕多餘的左右內距，環境狀態點也放在文字後方。保留至少 44 px 的觸控高度。 |
| 19 | `hero-fold` 首頁起點與導覽列間有落差，且首屏沒有單獨顯示標題區。 | 新的主內容緊接導覽列，留白由搜尋區內距控制。工具總數、分類與首列工具仍可在同一畫面操作，無需先捲過一整屏介紹。 |

## v1.26 實測

初次試排發現 1351 與 1366 px 的分類列換行。改用共用的欄距後，桌面版的「全部工具」與第二欄卡片左緣差距不到 0.02 px。320 px 下的語言選單也已加寬，可完整顯示「繁體中文」。搜尋提示在空間不足時以省略號收尾，輸入內容仍可完整編輯。

以 Chrome 測試新版建置的實際首頁。網站版使用本機 HTTP 及 Service Worker，離線版則切斷瀏覽器連線後直接開啟 index.html。各測試 18 種視窗寬度、繁中／英文／日文和明暗兩種主題。手機使用瀏覽器觸控模擬。

| 測試項目 | 本機 HTTP | 斷網直接開啟 |
| --- | --- | --- |
| 版面、對齊、按鈕大小、分類列數、搜尋欄與按鈕重疊檢查 | 108 / 108 通過 | 108 / 108 通過 |
| 檢視切換、Office 篩選、Ctrl K、搜尋焦點、無結果時選取查詢文字 | 42 / 42 通過 | 42 / 42 通過 |
| 快取操作 | 可見，隨語言切換 | 隱藏 |
| 載入提示與快取狀態的樣式切換 | 無版面跳動，狀態色可區分 | 無版面跳動，狀態色可區分 |

- 版面測試寬度為 320、360、375、390、430、612、768、781、820、910、1024、1091、1125、1251、1280、1351、1366、1440 px。未發現水平溢位或主要操作重疊，測量的可見操作目標均至少 44 × 44 px。
- 操作測試使用 320、390、781、1091、1351、1366、1440 px。載入及快取提示額外用模擬狀態檢查外觀與位置，實際下載及離線快取由獨立測試驗證。
- 專案的 tests/desk.mjs 亦已通過 Chrome 斷網測試。確認 41 個工具及其圖示與 API 清單一致，搜尋與快取按鈕使用 Bricks4Agent BasicButton，單一工具的觸控與 Enter 結果一致，可從搜尋開啟翻譯。全程未發出 HTTP 或 HTTPS 請求。

## v1.25 工具箱與工作區

- 本版鎖定 [Bricks4Agent 0420b3d](https://github.com/forself/Bricks4Agent/commit/0420b3d591e5db1d57f0452f74f56726f21326d0)，767 個來源檔，0 個本機補丁。新增的 FeatureCard 插槽與主題檔由上游提供。`npm run verify:ui` 同時檢查元件來源、控制項、公開樣式與 Canvas 色票。元件庫另執行 Vitest、CSP、樣式及瀏覽器檢查。
- `node tests/desk.mjs` 測試三種語系、六種寬度（320、390、768、820、1024、1440）、明暗主題、觸控尺寸、卡片及清單、分類、快捷鍵及返回焦點。
- Chrome 與 Edge 都執行 `node tests/file-ui.mjs --record` 和 `node tests/file-ui.mjs --mobile --record`。Edge 使用 `PDF4AGENT_BROWSER_CHANNEL=msedge`。每組核對 41 項工具輸出與實際掛載的元件。手機以 390 × 844 觸控瀏覽器模擬，包含選檔、預覽、執行、下載及合併後的分區導覽，未涵蓋實體手機或行動系統檔案管理器。
- 重跑 ZIP 測試時改用 `--root <解壓目錄> --report <輸出路徑>`。網站測試使用 `--url https://forself.github.io/Pdf4Agent/ --report <輸出路徑>`，分別執行一般與 `--mobile` 模式。僅允許載入清單內的靜態資源。網頁本身以外的啟動注入會另外記錄，不算受信任的元件。
- 封裝檢查讀取 tests/file-{mobile-,}{edge-,}ui-report.json 四份報告，核對發行版本、瀏覽器、操作模式、觸控紀錄與實際 ZIP 執行檔雜湊。以下保留過往版本驗證資料。

## 輕量 Office 轉 PDF 修正（2026-12-22）

- 隱藏內容不再輸出：Excel 隱藏與深度隱藏的工作表、隱藏的欄列、列印範圍外的儲存格、設為不顯示的儲存格，PowerPoint 隱藏的投影片與物件，Word 隱藏文字（含樣式設定、表格與文字方塊內）。結果逐項列出略過的數量。全部內容都隱藏時停止轉換並說明原因。
- PowerPoint 版面配置沒有寫位置時改由母片取得，「標題及內容」投影片不再空白。字級、對齊、項目符號與編號一併沿用，表格會畫出。圖表與 SmartArt 仍不轉換，現在會指出所在頁碼。省略底圖後對比不足的文字改用深色或白色。
- 全形冒號「：」、左單引號與注音「ㄅ」原本會變成空白，影響所有以內附字型寫中文的工具。原因是 fontkit 查找字形所屬字典時，每段範圍的第一個字形會落到前一段。修正後掃描 5,691 個常用字與標點，沒有遺失的字形。
- Word 文字方塊的文字與圖片原本會出現兩次，方塊內的隱藏文字也重複計數，因為 Word 會把同一個文字方塊存成新舊兩份。現在只輸出一份。相容模式的文件只存舊格式的一份，方塊內的圖片原本也會出現兩次，一併改正。方塊的外框與位置不保留，內容排在方塊所在的段落。
- 文件裡只有隱藏或略過的內容用到中文字型時，轉換原本可能不會結束，按取消也無法繼續使用。常見的例子是英文文件裡有一段隱藏的中文，或目錄的標題是中文。現在會正常完成。
- `npm run test:office` 的 13 項檢查通過，同一組檢查在 ea286c6 有 11 項失敗，在 6afaf26 有 3 項失敗。`tests/office-lite-engine.js` 另外在瀏覽器裡檢查文字方塊與字型這兩項。
- 6afaf26 的修正以原有的 10 份輕量樣本比對，前後逐像素相同。23 份 LibreOffice 內附範本轉成 PPTX 後都能轉換，頁數相符，與 LibreOffice 24.2 的輸出比對，內文沒有遺漏，差異只有圖表內的文字、全部大寫的顯示效果與日期預留字樣。
- 之後的修正以 2,077 份樣本比對，包含 Office 內附的範本與文件組件，以及刻意製作的檔案。Chrome 與 Edge 的文字、圖片數與提示都相同。2,045 份轉成 PDF；28 份以錯誤訊息結束，原因是超過處理上限、紙張設定不正確，或沒有可輸出的內容；4 份因內嵌的 PNG 損毀而讓頁面停止回應。另有 15 份也會讓頁面停住的檔案沒有列入：14 份是 PNG 損毀，1 份試算表的欄號是不合理的負數，停頓約 30 秒後以錯誤訊息結束。這 47 份在修正前的結果相同。
- 瀏覽器複測使用 Office 16 存檔的 21 份檔案（Word 14、Excel 5、PowerPoint 2），與 Office 自己輸出的 PDF 比對。文字方塊的文字與圖片各出現一次，隱藏內容沒有輸出，除了下列限制沒有遺漏文字。表情符號不在內附字型中，以方框代替並提示。同一批檔案再以解壓後的免安裝版在 Chrome 與 Edge 離線轉檔，沒有錯誤，也沒有連線。
- 主要的既有限制，這一版沒有處理：
  - Word 不輸出頁首、頁尾與註腳，也不輸出包住整個段落、表格列或儲存格的內容控制項，例如封面與目錄（文字方塊內的段落除外）。段落中的文字欄位會輸出；核取方塊看不出是否勾選，舊式下拉欄位不會輸出所選項目。
  - Word 的舊格式文字藝術師、方程式編輯器等內嵌物件、群組裡的圖片、以「插入符號」加入的符號字型字元（如 Wingdings）和不分行連字號不會輸出，大多沒有個別提示。
  - Word 文字方塊裡的段落會接成一行，深色底上的白字會看不見。追蹤修訂中移動的文字會出現在新舊兩處，已刪除的圖片仍會輸出。
  - Excel 不輸出工作表上的圖片，不沿用佈景主題的字色，日文假名標註會接在文字後面。
  - PowerPoint 的半透明圖形會畫成不透明。
  - DOCX 與 PPTX 內嵌的 PNG 如果不完整，頁面可能停止回應。
- 這一輪只測輕量模式，沒有重跑需要下載約 263 MB 的 LibreOffice 完整模式。

## PDF 轉 Word 重寫（2026-12-22）

`js/office-word-graphics.js`、`js/office-word-layout.js`、`js/office-word-writer.js` 取代原本逐行輸出的 DOCX 寫法。Excel 與 PowerPoint 的輸出程式沒有改動，62 份對照輸出與改寫前相同。

| 樣本 | 改寫前 | 改寫後 |
| --- | --- | --- |
| 中文報告，3 頁 | 70 個段落，Word 內 5 頁 | 24 個段落、5 個標題、6 個清單項目，3 頁 |
| 英文長文，3 頁 | 111 個段落 | 24 個段落、6 個標題，3 頁 |
| 有框線、橫線與跨頁表格，2 頁 | 0 個表格，3 頁 | 3 個表格，跨頁表格接成一個，2 頁 |
| 圖片與彩色文字，1 頁 | 0 張圖片 | 2 張圖片，文字顏色與色塊保留，1 頁 |
| 雙欄文章，2 頁 | 97 個段落，左右欄交錯，3 頁 | 25 個段落，使用 Word 分欄，2 頁 |

- 第一輪以 Chrome 和 Microsoft Word 16 核對，瀏覽器測試通過，Word 開啟 21 份輸出無修復提示，但找到四個錯誤：等長的短欄會流到左欄、跨頁表格因框線加高而多一頁、中文之間輸入的空格消失、相隔較遠的兩個短行被接成一段。四項都已修正並加入回歸檢查，第二輪在 Word 複測均已排除。
- `npm run test:word` 的 23 項端對端檢查與 10 項寫入檢查通過。樣本另以 python-docx 讀回，並以 LibreOffice 24.2 開啟計算頁數。
- 另有 27 份由其他文件產生或刻意設計的 PDF，包括旋轉頁、OCR 文字層、直排、密集數字表與 200 頁文件，轉換後逐字比對，除自動編號與目錄點線外沒有遺漏文字。
- 瀏覽器複測：`tests/pdf-office-export-engine.js` 14/14，`tests/reverse-office-ui.js` 21/21（含三種格式的斷網轉換），`tests/reverse-office-independent.py` 以 python-docx、openpyxl、python-pptx 讀回並改寫 12/12。`tests/file-ui.mjs` 在 Chrome HTTP、Chrome 斷網開檔、Edge 斷網開檔各 41/41。API 與 MCP 測試通過。隱私測試以 Chrome 和 Edge 重錄，PP 手寫回歸重錄後仍為 81 字中原始錯 16、校正後錯 4。欄位擷取測試重錄通過，流程與流程代理測試通過。
- `tests/reverse-office-ui.js` 原本只收集預覽裡的 `p`，漏掉改以標題元素顯示的標題，現在比對整份預覽文件。
- Microsoft Word 16 複測：從網頁介面轉換 35 份 PDF（含第一輪的樣本，部分內容重複），連同測試產生的 6 份，共 41 份都能開啟，無修復錯誤。短欄雙欄文件先左後右，跨兩欄的段落在左欄底部斷開並接到右欄頂端，跨頁表格維持 2 頁。
- 以一份由 Word 產生的 30 頁中文文件試轉後再修一輪：字型的字元表把空白與括號對調、把少數字記成下一個字，現依字型的 Big5 排序還原；雙層粗框表格不再重複輸出；原稿換頁處保留換頁；填寫底線、加框文字、加寬字距、直排儲存格、斜線表頭與流程圖都能轉出；兩張三線表之間的段落不再被併入表格。該文件由 31 頁變為 30 頁，逐字比對除自動編號、項目符號與頁碼外沒有遺漏。Word 複測另找到兩個錯誤並已修正：直排儲存格的字在 Word 裡會躺倒，現改用直立字的直排設定；行距較寬的短句會被接成一段，現維持各自一行。逐字側轉的橫排字也會保留側轉。修正後以 Microsoft Word 16 複測，又找到並修正數個只在 Word 出現的差異：內文未套用原稿的中文字型、頁首留白在換頁後消失、與儲存格同寬的標籤被折行、排滿文字的列整列移到下一頁、頁碼字級跑掉，以及符號字型的項目符號顯示成空框。再次複測時文件可直接開啟，頁數為 30 對 30，直排儲存格、斜線表頭與流程圖都與原稿相符。仍有的差異：雙層粗框顯示為單層，勾選方框略小，流程圖內連結的底線未保留。另以網頁介面轉換 60 份測試樣本並在 Word 16 開啟，全部可開啟，雙欄順序與跨頁表格沒有退步；壓力樣本 3 頁變 7 頁、介面測試樣本 4 頁變 3 頁，與先前相同。
- 之後改為每頁都從來源換頁的地方開始：一般段落用「段落前分頁」，跨頁的段落在段落中間放分頁符號，跨頁表格仍是同一張表。同時修正逐字側轉文字遺失字距，以及無框線表格內折成兩行的一句話變成兩段。以 LibreOffice 24.2 核對，30 頁文件與 200 頁樣本的頁數和每頁內容都與來源相同，其他多頁樣本頁數也相同，只有下列兩種例外。以 Microsoft Word 16 複測：以網頁介面轉換 60 份測試樣本與該 30 頁文件，全部可開啟且沒有修復提示；除下列兩種例外，每頁開頭與頁數都與來源相同，沒有多出空白或幾乎空白的頁。另以合成 PDF 核對：兩頁與三頁的跨頁表格仍是一張表，從指定的列換頁，表頭正常重複；左右對齊的中英文段落在中間換頁時，前一頁最後一行維持自然字距；雙欄文章先左後右。側躺字的字距與來源相近。已知限制：整份雙欄文字完全不分段、兩欄每行又等高時，會被當成左右對照的文字而逐行分段，這項改動之前也是如此。
- 頁數與來源不同的有兩種樣本：`reverse-office-source.pdf` 有 4 頁，未開 OCR 時略過掃描頁，輸出 3 頁；隨機堆疊文字的壓力樣本由 3 頁變成 7 頁；改為每頁強制換頁後，在 Word 裡是 8 頁。
- 已知的外觀差異：表格內靠右的數字在 Word 裡緊貼右框線；圖片說明與下方圖表的間距會縮小；網頁預覽以單欄顯示雙欄文件，較寬的表格需左右捲動。
- 免安裝版、離線清單與 ZIP 已用這份程式重建。`tests/reverse-office-verification-report.json` 與 `tests/reverse-office-desktop-report.json` 仍是改寫前的紀錄。

## 1.24.0 共用元件與 41 項工具（2026-12-22）

本次以預設第 3 級部署測試。版本與工具 ID 取自 `api/catalog.json`。之前版本的數量與測試結果保留在各歷史紀錄。

| 執行方式 | 工具通過 | 額外檢查 | 操作時非預期網路請求 | 網頁錯誤 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 159，HTTP 靜態網站 | 41/41 | 17/17 | 0 | 0 |
| [Chrome 159，直接開啟檔案且斷網](tests/file-ui-report.json) | 41/41 | 17/17 | 0 | 0 |
| [Edge 159，直接開啟檔案且斷網](tests/file-edge-ui-report.json) | 41/41 | 17/17 | 0 | 0 |

每個工具都以測試文件操作，輸入和產出時各核對一次 DOM 與已登錄建構子的實例。測試會刻意插入假元件確認稽核能辨識，且不把整個對話框當成所有內部控制項的擁有者。預覽所用位元組與實際下載檔以 SHA-256 比對，再由獨立工具讀回。加密文件以密碼驗證內容。附件另外驗證能原樣取出且不自動預覽。深色及淺色各執行 HTML 轉 PDF。

- 三語、七種寬度（320、390、768、820、1024、1125、1440）與 41 項工具共 861 次初始版面檢查。另以 Chrome 和 Edge 跑 `node tests/desk.mjs`，涵蓋深淺主題、鍵盤、觸控與分類。手機與平板以瀏覽器模擬，攝影機測試使用測試影片。
- 實測範圍包含圖片分割、區塊選色與置換、相機及影片掃描、PP 及 GLM 手寫辨識、翻譯及專案復原、敏感文件模式、批次、表單、詞庫、跨來源 API 及本機 MCP。每個工具都有輸出案例，測試未窮舉所有參數和檔案。PDF/A 只檢查內建轉換及文件標記。
- `npm run verify:ui` 比對 766 個上游檔案、14 種註冊元件、16 份樣式及 10 個反例。CSS 保留文件工作區的佈局與計算幾何。宣告式掛載由 Bricks4Agent 產生控制項。第三方引擎、工作檔案內的文字與顏色不屬於應用主題。
- `npm run test:documents` 的遮蔽、文件及背景處理檢查分別通過 14、13、4 項。`npm run test:tiers` 的 8 組檢查通過。`npm run test:api` 驗證 41 個 ID，另測跨來源呼叫。`npm run test:privacy` 驗證檔案指紋、變更偵測、離線限制與復原資料隔離。
- 上游 [Bricks4Agent](https://github.com/forself/Bricks4Agent/commit/2196bcf5c0a6a4c9d7a18c1bc81b52f8b498da7a) 的 Vitest 67 份共 1,190 項通過，9 個瀏覽器示範通過。380 個檔案的元件風格稽核及 450 個檔案的 CSP／SVG 稽核均為零違規。

### 重現方式

依 [tests/file-inspect.py](tests/file-inspect.py) 安裝獨立讀取工具所需的開發依賴。在儲存庫安裝開發依賴後，重建瀏覽器檔案並執行以下指令。Edge 以環境變數 `PDF4AGENT_BROWSER_CHANNEL=msedge` 選擇。測試環境沒有使用放寬瀏覽器安全限制的旗標。

```sh
npm run verify:ui
node scripts/build-portable.mjs
node scripts/build-integrity.mjs
node scripts/build-offline.mjs
node tests/file-ui.mjs --report tests/file-ui-report.json
node tests/file-ui.mjs --url https://forself.github.io/Pdf4Agent/ --report output/hosted.json
node tests/file-ui.mjs --root path/to/extracted
```

### English

The default tier exposes 41 tools. All 41 passed in the HTTP setup and in each offline browser, with 17 additional checks per run. Each test checks live component ownership, compares preview data with the saved output and reads that output back independently. The desktop browsers simulated tablet and phone views. These results cover the tested scenarios and fixtures.

## 1.23.0 文字與圖片區塊置換（2026-12-22）

Chrome 及 Microsoft Edge 使用本機 HTTP（1440 px）、斷網開啟 `index.html`（390 px 觸控、320 px 敏感模式）。另檢查英文手機、日文平板的深色介面。觸控裝置使用瀏覽器模擬。

| 情境 | 驗證內容 |
| --- | --- |
| 文字與圖片獨立置換 | 同一份圖片在兩頁繪製三次，只換第一處。對照原圖、輸出像素及 PDF.js 的文字層。繁中與英文可擷取，舊標題消失，副標題、旁邊的圖片和第二頁一致。 |
| 實際預覽 | 從下載檔重繪第一頁，與結果預覽逐一比對。另核對一般模式的預覽與檔案 SHA-256。 |
| 編輯操作 | 取消、拒絕空白文字、移除圖片、復原、重做、翻頁、清空及敏感模式。檢查畫面溢出與文件處理期間的網路請求。 |
| 框選掃描頁 | 滑鼠與觸控拖出範圍，確認影像化警告、套用文字、變更位置及復原。回讀新文字和未修改的第二頁。 |
| 其他檢查 | 使用獨立 PDF 讀取器檢查四種旋轉方向與裁切原點、共用物件移動及未修改頁。另測超出範圍、無效圖片、缺字及取消。 |

重跑 `npm run test:blocks`。指定 Edge 可用 `node tests/block-editor-ui.mjs msedge` 與 `node tests/block-region.mjs . msedge`。適用一般水平及直角旋轉的文字與圖片，複雜遮罩、透明與重疊內容仍需人工核對。這些測試不涵蓋機密遮蔽。

## 1.22.0 自動偵測分割線（2026-12-16）

以 Chrome 和 Microsoft Edge 驗證。桌面使用本機 HTTP（1440 px），斷網直接開啟 `index.html` 使用 390 px 觸控及 320 px 敏感模式。另檢查深色英文手機與日文平板。手機、平板使用瀏覽器模擬。

| 驗證項目 | 結果 |
| --- | --- |
| 16 組合成圖片 | 含深淺灰、白色、透明、彩色頁、JPEG、跨頁、四格及留白堆疊。14 頁長圖的 13 條線均在間隔內。一般段落、空白頁、表格、密集粗橫線未加線。 |
| 17 組 PDF 頁面影像 | 另將 workflow、reverse-office-source、advanced-form、sample-two-pages 測試檔轉為圖像。9 張單頁均未分割，8 張組合圖的分割位置與已知間隔中心相差最多 2 像素。屬特定樣本結果，無法推算任意文件的準確率。 |
| 操作與成品 | 980 × 1300 圖片的分割線落在 x=490、y=650。一次復原整組線。調整 x 到 495 後重新偵測，保留 x 的位置、補回刪除的 y。檢查由右至左的四頁預覽、嵌入影像尺寸和像素。 |
| 邊界與隱私 | 無明顯間隔時保留手動線。預計 101 頁時整組不加入。檢查工具內無文件外傳、頁面錯誤或橫向溢出。 |

`npm run test:image-cuts` 可重跑合成圖片、編輯器、手動分頁及匯出測試。另可執行 `node tests/image-cuts-auto.mjs msedge` 和 `node tests/image-cuts-auto-ui.mjs msedge`，末尾可加解壓資料夾路徑。

## 1.21.0 圖片轉 PDF 手動分頁（2026-12-16）

Chrome 與 Microsoft Edge 使用本機 HTTP 桌面介面（1440 px），並停用網路開啟 `file:///…/index.html`（390 px 觸控，含敏感模式）。另以 Chrome 檢查 320 px 英文及 820 px 日文深色介面、長檔名與選檔前勾選。手機及平板使用瀏覽器模擬。

| 測試 | 實測結果 |
| --- | --- |
| 圖片轉 PDF | 預設整張一頁。水平及垂直各一線分為四頁。長圖由下往上交錯加三條線後仍依位置分為四頁。 |
| 手動編輯 | 滑鼠及觸控加線、拖曳、對半分、縮放、鍵盤、逐像素微調、輸入後直接切到另一條線、取消勾選及復原。點第 4 頁能跳到對應預覽。 |
| 多檔及閱讀順序 | 混合 PNG／JPEG，分別分成四頁及兩頁。檢查四種頁序、檔案重排與移除。每頁預覽及下載檔以像素核對，另核對一般模式下載與預覽的 SHA-256。 |
| 圖片邊界 | 奇數像素、透明 PNG、JPEG EXIF 方向、邊界、完整置入、填滿裁切與取消。驗證分割區塊對應的像素與內嵌圖片尺寸，拒絕 23 組無效設定。 |
| 靜態 API 及 MCP | 預設、各檔獨立分割、單軸及四種順序。兩種介面各拒絕 13 組無效設定，包括換算後落在同一像素的分割線。 |

重跑可用 `npm run test:image-cuts`。指定瀏覽器和資料夾可用 `node tests/image-cuts-ui.mjs msedge <解壓目錄>` 及 `node tests/image-cuts.mjs msedge <解壓目錄>`。分割線橫跨整張圖片，每張圖最多 100 頁。

## 1.20.0 專案加密與意外關閉復原（2026-12-16）

使用 Chrome 及 Microsoft Edge，測試 1440 × 1000 的本機 HTTP 及斷網開啟 `file:///…/index.html` 的 390 × 844 觸控介面。測試檔含繁體中文、多行文字及既有 v1 格式。另用 Chrome 以英文手機 320 px、日文平板 820 px 檢查深色介面、鍵盤與輸入焦點。手機及平板均為瀏覽器模擬。

| 測試 | 實測結果 |
| --- | --- |
| 加密及相容性 | 舊版 .p4a 正常開啟。新檔以 Node.js 獨立衍生金鑰、解密、驗證 GCM 標籤、檢查 ZIP CRC 並比對內容。重設密碼更新鹽值，重複儲存的初始向量不同 |
| 解密與錯誤處理 | 中文密碼、兩次輸入不符、短密碼、舊密碼、錯誤密碼、竄改、取消取代、變更密碼、解除後明文另存。拒絕錯誤輸入時保留原有工作。加密核心每個環境各測 20 種拒絕案例 |
| 實際中斷 | 自動儲存完成後使用 Chrome DevTools Protocol 的 Page.crash 終止分頁渲染程序。在同一設定檔開新分頁，依時間選擇一般或加密副本，分別比對內容。另在斷網狀態下結束整個瀏覽器，再以同一測試設定檔重啟，兩款瀏覽器都能取回內容。加密副本需要重新輸入密碼，繼續編輯及下載仍有加密 |
| 失敗與衝突 | 模擬寫入時空間不足，保留前一版且介面不會誤報加密完成。另一分頁加密後，舊分頁再修改明文不能覆蓋新版。檢查中止交易、路徑隔離、關閉自動儲存、刪除及重新開啟 |
| 敏感文件 | 先留一份已加密副本，再以斷網敏感模式開啟、解密、編輯、另存、關閉。監測復原資料庫的開啟、刪除及交易，均為零。回一般模式比對原副本位元組相同 |
| 三頁 PDF | 原生文字、圖片及掃描頁，使用實際翻譯模型與 OCR。完成框選、移動、字級和詞庫編輯，加密後在全新瀏覽器環境解密，逐頁比對可搜尋文字、位置和渲染影像。另驗證按關閉時儲存最後一次修改 |
| 本機與授權 | 無文件或密碼上傳。加密與儲存分別使用 Web Crypto 和 IndexedDB。沿用 Bricks4Agent 按鈕、文字輸入框及核取方塊，未新增第三方相依套件 |

執行 `npm run test:protection`、`npm run test:project`、`npm run test:privacy`。使用 `node tests/translation-protection-ui.mjs msedge` 可改測 Edge。兩個專案介面測試的第二個參數接受解壓後的目錄或 HTTPS 網址。測試只使用合成內容及測試密碼。分頁終止測試驗證最近一次成功寫入的資料，未模擬實體磁碟損壞或作業系統斷電。

**English**  Chrome and Edge passed plain and protected crash recovery, credential changes, authentication failure, quota rollback, stale-tab conflicts and deliberate removal. The sensitive session made zero recovery database calls. An independent reader authenticated and decrypted browser outputs. Tests also checked OCR, layout, library and rendered PDF parity. Phone and tablet sizes used emulation. Recovery covers completed writes only.

## 1.19.0 可攜式專案、術語庫及翻譯記憶（2026-12-16）

在 Chrome 及 Edge 分別以 1440 × 1000 HTTP 桌面與 390 × 844 觸控模擬測試，後者斷網開啟本機 `index.html?sensitive=1`。手機採瀏覽器模擬，未使用實機。三頁合成文件的前兩頁有重複文字與圖片，第三頁是掃描影像。使用既有 v1.15 翻譯包及實際 OCR 引擎。

| 測項 | 核對方式與結果 |
| --- | --- |
| 純文字草稿 | 未翻譯即下載，重新開啟後保留繁中、換行及特殊字元。損壞檔被拒絕，原稿不變。有效檔案可取消或確認取代 |
| 多筆翻譯記憶 | 兩筆記憶比對兩頁，四個可替換區塊，預設略過人工校對及保留原文各一處。套用後逐頁回讀，復原恢復原稿 |
| 單筆術語 | 目前區塊、本頁、整份文件、全文件含人工校對各得 1、2、3、4 處，指定保留原文始終不變 |
| 原版面與 OCR | 修改譯文至 22 pt、右移 18 pt、下移 24 pt。第三頁框選並辨識英文，校對後以 16 pt 寫入。比對專案內原始 PDF 和輸入檔的 SHA-256 |
| 換工作階段 | 關閉視窗及瀏覽器環境，建立乾淨的瀏覽器工作階段，不提供模型。還原第三頁、OCR 原文與譯文，下載三頁並比對文字、座標、字級、渲染圖像。兩步復原均恢復對應頁面 |
| 詞庫移轉 | 匯出 JSON、在新環境匯入、搜尋、更新、刪除、復原及合併衝突。錯誤 JSON 不改動詞庫。完整原文相符時，免載入翻譯模型即可採用已確認譯文 |
| 異常輸入 | 兩種瀏覽器的 HTTP 與斷網模式各執行 22 項錯誤格式、限制及取消檢查。另測兩種版面、裁切頁、實際掃描、手動區塊及歷史紀錄 |
| 語言與規模 | 六種翻譯方向、拉丁詞界、中日文、大小寫、歧義、長字串及 5,000 筆記憶比對 25,000 個合成區塊。驗證實際 Bricks4Agent 元件，未送出文件請求 |

準備 `dist/Pdf4Agent-translation.zip` 後可執行 `npm run test:project`，另以 `node tests/translation-project.mjs msedge`、`node tests/translation-project-ui.mjs msedge` 重跑 Edge。介面測試可在瀏覽器名稱後指定解壓資料夾或以斜線結尾的 HTTPS 網址。

## 1.18.0 翻譯透視鏡與品質檢查（2026-12-16）

以 Chrome、Edge 實測 1440 × 1000 網頁版及 390 × 844 手機觸控模擬。後者斷網開啟 `index.html?sensitive=1`。另在 Chrome 測試 820 像素日文及 320 像素英文深色介面。手機均為模擬，未使用實機。

使用三頁合成 PDF 與實際 v1.15 翻譯包。先完成英文到繁中的翻譯，再透過一般校對欄位輸入刻意設計的錯誤，確保各項規則都有機會觸發。以下是功能測試，無法由此推算實際文件的誤報率或翻譯準確度。

- **透視鏡**　比對原稿圖像與原始 PDF 渲染結果、文字層與擷取文字。滑動對照從 50% 拖曳到約 55%，再以方向鍵增加 5 個百分點。測試滑鼠懸停及觸控長按，確認顯示原文裁圖和譯文，放開手指後沒有誤開編輯器。
- **跳轉與復檢**　每個提示以 Bricks4Agent 按鈕實際點選，核對頁次、區塊、編輯欄及優先呈現的警告。逐項修正、套用、確認提示消失。復原後原來的錯誤及提示均恢復。移動文字的兩項測試各自還原後，剩餘 12 項提示經校對降至 0。
- **PDF 輸出**　確認當前頁重新渲染與下載的 PDF 相符，抽取三頁文字比對校對結果。另檢查水平方向溢位、非預期請求、Bricks4Agent 滑桿、關閉後清除檢查面板與編輯欄位。

| 檢查 | 實測內容 |
| --- | --- |
| 數值 | 原文 100，誤改成 200 |
| 金額 | USD 70 變成 USD 80 |
| 百分比 | 30% 變成 35% |
| 型號 | AB-123 變成 AB-132 |
| 日期 | 2026-03-01 變成 2026-02-03 |
| 單位 | 15 mm 變成 15 cm |
| 否定詞 | 原文 Do not 在譯文中被省略 |
| 譯法不一致 | 跨頁的 Daily forecast 分別譯成「每日預報」及「每日預測」 |
| 疑似漏譯 | Open the door 保留英文 |
| 重複翻譯 | 「請關閉大門。」連續兩次 |
| OCR 信心偏低 | 掃描影像中刻意混用 1、I、l，實際辨識分數為 84。校正後標記已核對，原辨識文字仍可回查 |
| 放不下 | 短欄名 Weather 填入長譯文，確認原稿保留，縮短後可替換 |
| 文字重疊 | 首頁文字下移 50 pt 與下一段重疊，還原後提示消失 |
| 圖片遮擋 | 首頁文字下移 222 pt 進入圖片，還原後提示消失 |

**重跑測試**　放妥 `dist/Pdf4Agent-translation.zip`，執行 `npm run test:review` 與 `node tests/translation-review.mjs msedge`。瀏覽器名稱後可加解壓資料夾或以斜線結尾的 HTTPS 網址。規則測試另涵蓋等價格式、重排、保留原文、長字串與 200 頁共 25,000 個區塊。OCR 測試使用 Windows Arial，字型環境不同時，樣本分數可能改變。

## 1.17.0 預覽內編輯譯文與框選 OCR（2026-12-16）

使用 Chrome 與 Edge 測試合成 PDF、實際 OCR 引擎和 v1.15 翻譯包。分別以 1440 × 1000 的 HTTP 桌面視窗和 390 × 844 的觸控模擬執行，後者斷網開啟本機 `index.html?sensitive=1`。未使用實體手機。

- **點選與拖曳**　核對 Bricks4Agent 的 BasicButton、TextArea、NumberInput。將畫面放大至 150%，拖曳後從下載檔讀回水平位移 30 pt、垂直向下 24 pt。復原後文字座標回到起始值。把「今天天氣很好。」改成「今天晴朗，適合散步。」，指定 22 pt、右移 18 pt、下移 32 pt，讀回 PDF 座標為 (78, 278)。原句已從文字層移除。
- **漏讀與補譯**　停用整頁 OCR，第二頁僅有影像。框選圖書館告示的一行，初次及重新 OCR 讀出「The library is open today.」，沒有讀到框外的閱覽室或時間。單區翻譯得到「圖書館今天開放。」，手改為「今日圖書館開館。」、16 pt 後套用。第一頁文字和位置不變。移除區塊後回到原始掃描影像，再復原得到修改後的頁面。
- **預覽核對**　兩次校對都比對編輯框與套用後文字邊界。用同一個 PDF.js 引擎重新渲染下載檔，核對顯示頁面的圖像資料。原文更改但仍沿用舊譯文，或水平位移 800 pt 超出頁面時，編輯面板仍開啟，原預覽不變。檢查無橫向溢位、未傳送文件、關閉後移除編輯欄位。
- **範圍與座標**　測試繁中、英文、日文、多行、留白、深色底與不均勻背景，包含旋轉 0°、90°、180°、270°、非零裁切原點、非預設 PDF 單位、取消及超出頁面時保留原稿。樣本用於功能驗證，未評估一般文件的辨識準確率。
- **重跑方式**　備妥 `dist/Pdf4Agent-translation.zip` 後執行 `npm run test:editor`。把 `msedge` 作為第一個參數分別傳給 `tests/translation-region.mjs`、`tests/translation-placement.mjs` 和 `tests/translation-editor.mjs` 可測 Edge。可傳入第二個參數指定解壓目錄。

## 1.16.0 保留 PDF 原版面（2026-12-16）

實測使用 Chrome、Edge、真實的 v1.15 翻譯 ZIP、人工建立的文件與既有測試檔。手機採觸控模擬，未用實體手機。預設的重新排版輸出仍可使用。

- [介面與成品](tests/translation-layout.mjs)在兩種瀏覽器各測試 1440 × 1000 HTTP 與 390 × 844 斷網敏感模式。三頁樣本依序為含圖片、數字、表格和側邊文字的原生頁、帶圖表的純影像頁、空白頁。實測讀檔前啟用及翻譯後切換、手動保留 City、過長譯文保留原文、再縮短後成功替換、來回切換編輯、預覽與下載檔重新渲染相符。兩個瀏覽器各在斷網環境跑完繁中、日文、英文六向的單頁原生 PDF，回讀譯文，原句已從文字層移除。中日雙向亦檢查英文中介內容。
- 另以 PyMuPDF 比較原始與輸出。三頁的頁面大小一致，兩張圖片資料一致，第一頁的五個向量繪圖物件數量不變，插圖、表框、原文欄位、數字、側邊文字、掃描圖表與空白頁等十個抽查區域的像素一致。人工校訂標題及氣溫欄位後，預覽共替換十個區塊，另保留五處。統計限於偵測到的區塊及整頁保留，不能用來推算翻譯品質。
- [原生內容測試](tests/translation-native.mjs)包含文字定位、TJ 字距、共用內容串流、色彩、CJK 子集、ActualText、不可見文字、錯誤對應及中止。只改動可對應到原始文字繪製指令且可安全容納譯文的區塊。
- [掃描頁測試](tests/translation-scan.mjs)用三倍解析度渲染有 CropBox 位移的樣本。實測覆蓋一個文字區域後，區域外變動像素為零。另測繁中、日文各七行電腦排版文字，辨識出繁中七行、日文五行，兩個漏讀的日文短標籤維持原圖。掃描頁採覆蓋方式，原始影像仍存在。
- [代理測試](tests/translation-agents.mjs)檢查跨站 API 和本機 MCP 的 540 × 360 輸出、譯文儲存格範圍、圖片、兩條向量路徑、90 度側邊原文及保留頁次提示。非 PDF 輸出搭配 `layout:"preserve"` 會被拒絕。
- Chrome 和 Edge 各完成原有 31 項工具的斷網回歸。快速切換桌面與手機寬度的 18 次重複測試中，掃描畫布溢出由 15 次減至 0 次。

將翻譯 ZIP 放在 `dist/`，執行 `npm run test:layout` 與 `npm run test:translation`。Edge 可執行 `node tests/translation-layout.mjs msedge`。

## 1.15.0 離線翻譯及 Unicode 向量字型（2026-12-16）

Chrome、Edge 各驗證 1440 × 1000 的本機 HTTP 與 390 × 844 的斷網 `file://` 觸控模擬。離線 UI 用敏感文件模式。四環境共 24 次實際模型翻譯通過。未使用實體手機，這些樣本驗證功能、字型與讀回一致性，不能推估一般文件的準確率。

| 方向 | 原文 | 實測譯文 |
| --- | --- | --- |
| 繁中 → 英 | 今天的天氣很好。 | The weather is good today. |
| 英 → 繁中 | The weather is nice today. | 今天天氣很好。 |
| 日 → 英 | 今日は天気がいいです。 | The weather is fine today. |
| 英 → 日 | The weather is nice today. | 今日は天気がいいですね。 |
| 繁中 → 英 → 日 | 今天的天氣很好。 | 今日は天気が良いです。 |
| 日 → 英 → 繁中 | 今日は天気がいいです。 | 今天天氣很好。 |

- [介面測試](tests/translation-ui.mjs)驗證兩個中介方向的英文與 JSON 一致、錯誤模型包拒絕、取消與重試、分頁、手動校正、跨頁保留、TXT、PDF 文字回讀及下載檔再次渲染與預覽相同。另以「我正在圖書館看書。」實測，英文中介為「I was reading in the library.」，日文亦改為過去式。請校對時態、專名和數字。
- [PDF 測試](tests/translation-document.mjs)以已知對譯驗證六向排版、長文跨頁、掃描與文字混合文件、無字頁、取消及隱藏原文。四環境均逐一比對實際繪字指令、ToUnicode 和 CFF 向量輪廓。日文 19 字形、繁中 11 字形符合各自的原始 OTF。「骨直曜」三字各有兩套不同輪廓，「凪峠雫」亦能在中英文件按需補字。兩套都缺少的符號會顯示碼位，例如 `[U+1F680]`。
- [OCR 預覽](tests/ocr-text-preview.mjs)用三頁純影像 PDF，將英文原文與空白中間頁帶入翻譯，關閉後原 OCR 預覽仍在。掃描品質會影響翻譯，日文掃描樣本曾出現辨識錯字。
- [代理測試](tests/translation-agents.mjs)跨來源 API 和本機 MCP 的中介 JSON 相同，雙語 PDF 可回讀，另驗證單語文字、載入進度、工作區限制、超額與竄改模型。Chrome 和 Edge 原有 31 項工具的斷網 UI 均通過。
- [模型包](scripts/translation-pack.mjs)共 154,434,082 bytes，SHA-256 為 `34f58773ee4fc89c886fd32dd6e1eaeb87c6123ce2738a2c1680dc0be3dbcb82`。校驗 18 項資源及 13 份授權、來源檔案。主程式與模型分開散布，兩者均附繁中與英文授權說明。

將獨立模型 ZIP 放到 `dist/`，執行 `npm run test:translation`。另用 `node tests/translation-document.mjs msedge`、`node tests/translation-ui.mjs msedge`、`node tests/ocr-text-preview.mjs` 驗證 Edge 與 OCR 交接。測試需要開發依賴，使用網頁版無須安裝。

## 1.14.0 即時翻書掃描與匯入影片（2026-12-16）

- [選幀與還原測試](tests/video-engine.mjs) 涵蓋亮度變化、去重、穩定度、小幅平移、固定遮擋、對齊失敗保留原圖及取消。另在 Chrome 以 H.264 MP4 與 VP8 WebM 的移動／固定遮擋樣本測試。四組均辨識三個頁面，每頁保留五個候選幀。時間軸可改選或插入單幀。
- [完整網頁流程](tests/scan-video.mjs) 在 Chrome 與 Edge 測 HTTP 桌面及 390 像素寬的離線敏感模式。以瀏覽器畫布模擬相機串流，測拒絕權限、取消後才授權、手動擷取、相同頁面保持靜止、翻頁、切換分頁及重新連網鎖定。兩個跨頁分割後匯出四頁，核對右頁優先及書脊偏移。未開啟麥克風。
- [合成繁中影片](tests/scan-video-fixture.mjs) 為固定鏡位、1280 × 960、12 fps、8.5 秒，含 102 幀。實測 WebM 取得三頁。第三頁在紙內抽樣區的橘色遮擋由 15,382 像素降至 0。另一組固定遮擋仍有 15,021 像素，顯示警告。數值為特定測試圖內的色彩計數，非真人去手成功率。檢查 DocAligner 紙邊、匯出與預覽、OCR 文字回讀，三頁文件編號及「十萬元」一致。忽略空白，這次 WebM 樣本的 153 個字元中「察」被辨識為「罕」。此數值不代表實拍文件或一般 OCR 準確率。
- 同一批 153 個字元另以 H.264 MP4 解壓後離線匯入 Chrome。回讀可搜尋 PDF、忽略空白並逐頁加總編輯距離。自動版面 108 dpi 為 29，單一文字區塊 72／108／144／216 dpi 分別為 2／9／8／23。單一文字區塊 108 dpi 漏掉第一頁的編號一行。72 dpi 讀出三組編號與金額，仍有兩處錯字。測試圖字體較大，不能從這一部影片推論最適解析度。
- [手掌模型驗證](tests/palm.mjs) 在兩種瀏覽器以 HTTP 與離線敏感模式實測。用本機產生的七種角度剪影，在介面的 0.55 門檻下，手掌 5 個達標，單指 1 個達標。僅文字的分數約 0.028。這個模型只在按下「AI 檢查手掌」時推論，對每張選取畫面給出提示，沒有修改影像。另測模型完整性、拒絕遭修改的權重、載入進度、取消、重試與釋放。手掌及單指均為簡化形狀，未使用真人手部與實體手機。
- 版面檢查含繁中、英日文深色介面、320／390／768／1024 和 1440 像素寬度。離線 Chrome 和 Edge 各通過 31 項工具。完整性基準涵蓋 503 個本機與 482 個網站核心檔。218 份授權、通知與來源檔通過雜湊驗證。額外的手掌模型和掃描元件皆驗證解碼後的上游位元組。
- 可在專案根目錄用 `npm run test:book` 重跑 Chrome，或執行 `node tests/video-engine.mjs msedge`、`node tests/palm.mjs msedge`、`node tests/scan-video.mjs msedge` 測 Edge。只需執行離線工具時可直接開啟 `index.html`。

**Book scanning tests.** Chrome and Edge exercised HTTP and offline sensitive sessions with a synthetic camera feed and generated video. A three-page WebM produced three searchable pages. Moving orange obstructions could be recovered from aligned frames. A permanent obstruction remained visible and was flagged. Of seven illustrative orientations, five palms and one isolated finger reached the UI threshold. Neither these shapes nor the OCR sample measure real-world accuracy. Check every page. Physical cameras and phones have not been verified.

## 1.13.0 固定邊界與彎曲書頁攤平（2026-12-16）

- [掃描編輯器](tests/scan-boundary.mjs) 在 Chrome、Edge 以 390 像素寬的離線敏感模式與 1440 像素寬的 HTTP 網站測試。範圍包括八點手動曲邊、本頁鎖定、重拍、整批固定、新照片、換序及還原。另測模型包拒絕、取消、重新載入、50% 強度、暫停、恢復、移除及輸出回讀。HTTP 版另核對預覽和下載的 SHA-256。測試使用桌面瀏覽器觸控模擬及合成圖，未做實體手機或實拍書籍驗證。
- [API 與 MCP](tests/scan-agents.mjs) 在 1000 × 1450 的合成頁上加入 84 像素正弦彎曲，以 PDF.js 回讀 PDF 中標線的垂直標準差。兩種介面的原始值均為 13.91 像素。以已知邊界手動指定四角及中點後為 1.67 像素，UVDoc 100% 強度為 4.68 像素，0% 校正與原圖像素一致。兩種方式的輸入資訊不同，結果不代表實拍準確率或 OCR 錯字率。每個介面另拒絕 12 組錯誤輸入。
- [UVDoc 模型實測](tests/scan-unwarp.mjs) 使用本機選取的原始 ZIP、ONNX Runtime Web 及實際 31 × 45 網格。兩個方向的合成彎曲頁上，網格內部各列還原座標的平均垂直標準差從 18.91 和 14.40 像素降為 4.06 和 6.34 像素。原有平面頁則從 0 升至 2.16 像素，建議按頁選用。這個量測取樣位置與 PDF 標線測試不同。測試也涵蓋執行中取消、重試、釋放工作執行緒及同大小的模型遭修改。
- [手動曲邊](tests/scan-image.mjs) 驗證四角、曲邊、限制超界及交錯、旋轉、濾鏡、預覽和反向網格。影像取樣只用一次全尺寸插值，預覽和匯出共用已選的邊界與推論網格。
- 網站及解壓版完整性檢查分別涵蓋 475 與 496 個核心檔案。主包的授權清單驗證 213 項。UVDoc 另附模型授權、來源、修改說明、繁中及英文通知。主 ZIP 不含 UVDoc 權重。既有 Bricks4Agent 介面依 Taste Skill 檢視，整站產生器狀態為 `GATE: OFF (no build active)`。

**Test scope.** Chrome and Edge ran manual curve and lock tests in the local offline sensitive session and on HTTP. Measurements use synthetic geometry. A rendered rule had vertical standard deviation of 13.91 pixels before correction, 1.67 with known manual boundaries and 4.68 with UVDoc. The neural test also showed slight distortion on an initially flat page. Check margins and text on each page. These tests do not assess OCR accuracy on real books or physical phones.

```sh
npm run test:scan
npm run test:unwarp
node tests/scan-boundary.mjs msedge
node tests/scan-unwarp.mjs msedge
node scripts/uvdoc-pack.mjs --verify
```

執行選用模型測試前，將原始 `Pdf4Agent-uvdoc.zip` 放入 `dist/`。一般掃描、手動攤平及主程式建置無須此模型。

## 1.12.0 文件掃描（2026-12-16）

- 在 Chrome 與 Edge 實測本機 `index.html`（瀏覽器離線）及 HTTP 入口。掃描編輯器以繁中、英文及日文檢查 320、390、768、1024、1440 像素視窗。涵蓋觸控按鈕、滑鼠拖曳、放大鏡、方向鍵、還原全圖、重新偵測、旋轉、重拍、排序、刪頁、逐頁濾鏡、整批濾鏡與送交 OCR。核對合併後的頁數和預覽、下載兩份位元組的 SHA-256。
- 連拍使用 Chromium 模擬攝影機，驗證連拍、撤回、加入及串流停止。使用桌面版瀏覽器的手機尺寸與觸控模擬。未涵蓋實體手機相機、廠商選檔器、iOS 與所有 EXIF 組合。
- [四角偵測](tests/scan-detector.mjs) 用真實 DocAligner 模型處理四種已知紙邊的合成照片，包含窄票據與低對比背景。在 HTTP 及離線敏感模式下檢查四個角，另以三張單色影像驗證未裁切。最大座標差距約為對應圖片寬或高的 0.33%。這四個案例無法代表一般實拍的準確率。另測取消、重試、卸載、模型資源遺失與隱私監測。
- [印刷紙張](tests/scan-print-fixture.mjs) 重現模型把文字區當成整張紙、切掉行尾的情形，涵蓋四種字型、旋轉、半頁文字、右側數字、色塊標題與淺色桌面，共 15 張。能找到紙邊時檢查四個角都在寬高的 2% 內，而且沒有文字落在裁切範圍外。找不到可靠紙邊時必須保留整張照片並警告。網頁、MCP 圖片與 MCP 影片都檢查，並用 OCR 確認行尾數字還在。這些仍是合成圖。
- [影像演算法](tests/scan-image.mjs) 驗證透視映射、旋轉、透明度、陰影淡化、灰階、黑白、亮暗及模糊警示、異常輸入與取消。[瀏覽器 API 與 MCP](tests/scan-agents.mjs) 使用合成的出貨單與空白頁，從實際 PDF 回讀尺寸與標記像素。手動框選後轉 90 度的結果為 933 × 840 像素。自動偵測這份有邊框的出貨單為 799 × 914，已知紙邊為 840 × 933。自動結果可能裁去部分邊緣，請檢視並微調。未偵測到紙張時保留整頁並回報警告。
- [掃描介面](tests/scan-ui.mjs) 沿用 Bricks4Agent 元件。Taste Skill 用於檢視層級、對齊、對比與觸控區域。既有應用沒有啟動行銷頁產生器，檢查器為 `GATE: OFF (no build active)`，動態介面採用瀏覽器測試。
- [隱私檢查](tests/privacy-report.json) 比對網站 472 個及本機 493 個核心檔案，兩個瀏覽器另測原有 31 個離線工具與 HTTP 介面 46 個案例、28 項檢查。授權稽核納入 DocAligner 及推論引擎來源、中英文通知、雜湊與漏件測試。

**Scope.** Chrome and Edge used synthetic flat pages, touch emulation and a generated camera stream. The tests include real model inference, editable corners, local and HTTP processing, API and MCP output readback, and unchanged download bytes. No physical camera or iOS device was tested. On a bordered synthetic delivery note the inferred crop was smaller than the reference page. Always review margins before export.

```sh
npm run test:scan
node tests/scan-image.mjs msedge
node tests/scan-detector.mjs msedge
node tests/scan-ui.mjs msedge
node scripts/vendor-scan.mjs --verify
```

## 1.11.0 隱私保護與執行環境（2026-12-16）

- [新版操作介面](tests/desk.mjs) 檢查 1440、1024、820、768、390、320 像素視窗，繁中、英文與日文，淺色及深色。測試含工具搜尋、鍵盤操作、清除篩選、分類、觸控大小及頁面寬度。手動檢視首頁、編輯與批次流程畫面，調整深色圖示對比及手機按鈕。Taste Skill 作為既有工具介面的設計參考，未使用其行銷網站產生器。靜態文案檢查不涵蓋動態翻譯。設計工具回報 `GATE: OFF (no build active)`，此專案使用本身的實機瀏覽器測試。
- [隱私面板測試](tests/privacy-report.json) 在 Chrome 和 Edge 各通過 14 項檢查。涵蓋網站、快取斷網重開、本機檔案、選擇資料夾、取消、同長度竄改、額外指令碼、不明請求、鎖定、重新連線、返回及三語觸控版面。網站比對 465 個核心檔案，解壓版比對 486 個。驗證結果綁定這次建置的雜湊表。
- [監測器](tests/privacy-monitor.mjs) 檢查啟動前移除的標籤、動態嵌入與修改、重複載入、Blob 標籤、版本參數、請求方式、內容安全原則及紀錄遮蔽。[完整性測試](tests/integrity.mjs) 另包含雜湊錯誤、過大回應、缺檔、重複路徑、混合目錄、缺少 SHA-256 及中止。
- [敏感模式實際處理](tests/privacy-processing.mjs) 先建立並啟用個人詞條，再斷網驗證該模式不讀寫詞庫。測試匯入資料包被拒、保留一般流程、拆分歸檔、印刷及 PP 手寫 OCR、下載 ZIP 與 PDF 文字回讀。返回一般模式後原詞庫仍在。兩款瀏覽器均無網頁錯誤或對外請求。
- [Chrome](tests/file-ui-report.json) 與 [Edge](tests/file-edge-ui-report.json) 直接開啟 `file:`，逐項處理 31 個工具並比對預覽與下載檔。[HTTP 介面](tests/release-ui-report.json) 共 46 個案例與 28 項檢查。測試工具在頁面以外讀回輸出，避免將測試本身的額外請求混入正常操作。批次 OCR 在圖片編碼期間取消的測試已加入 [Studio](tests/studio.mjs)。
- 測試使用桌面瀏覽器與觸控視窗模擬。斷網透過瀏覽器離線設定及請求記錄驗證。這些結果不代表手機實機測試、完整端點監控或第三方安全稽核。限制請見 [隱私說明](PRIVACY.md)。

**Release checks.** On Chrome and Edge the privacy panel passed 14 checks each, including a cached offline reload, modified assets, redacted alerts, reconnection locking and touch layouts. Both browsers processed real local fixtures without personal dictionary access in sensitive mode. The 31 file-based tools and 46 web cases were exercised separately in standard mode. Mobile layouts used desktop browser emulation.

```sh
node tests/desk.mjs
npm run test:privacy
node tests/privacy.mjs --root "<extracted directory>"
node tests/privacy-processing.mjs --handwriting
node tests/privacy-processing.mjs --handwriting --channel msedge
```

## 1.10.0 批次處理、欄位擷取與個人詞庫（2026-12-16）

以 Chrome 桌面寬度 1360 及 Edge 行動版寬度 390，在瀏覽器斷網且封鎖 Service Worker 的新環境中直接開啟 `index.html`。兩邊分別執行八組整合檢查，包含流程排序與三語切換、錯誤匯入保留原設定、預覽與部分失敗重試、OCR 取消、電子表單三種匯出、框選範本、資料包確認及個人詞庫影響檔名。行動測試是瀏覽器模擬，未涵蓋實體裝置。[離線介面紀錄](tests/studio-report.json)

| 功能 | 驗證內容 |
| --- | --- |
| [工作流程](tests/workflow-report.json) | OCR 後按關鍵字分段、固定頁數分割、擷取、動態命名與分類。檢查重名、路徑隔離、失敗回復、進度、取消與原始位元組完整性。 |
| [靜態 API 與 MCP](tests/workflow-agents-report.json) | 跨來源及本機呼叫皆處理電子表單、標籤取值、PP、部分損壞批次。分別以 JSZip 和 Python zipfile 讀回 ZIP，檢查四份 PDF 與三種資料輸出。 |
| [表單欄位](tests/field-extraction-report.json) | 電子欄位、旋轉裁切頁、框選區域 OCR、標籤遺漏、日期、公式注入防護、鍵盤與觸控操作。 |
| [個人詞庫](tests/personal-dictionary-report.json) | 預設關閉。手動教學後驗證確認次數、搜尋文字與預覽、復原、重載、停用、刪除、清空、備份還原及儲存失效時的記憶體備援。 |

範例以兩頁虛構文件驗證。第 1 頁及第 2 頁的 ID 位於不同高度，框選頁面上半部找出 `ID:` 右方的字串。檢查兩個分類資料夾、檔名及 JSON 值。實際範本請以自己的表單試跑，換行、重複標籤、重疊欄位及文字位置估算都可能影響結果。[操作指南及範例](WORKFLOWS.md)

關閉個人詞庫時，重跑原有 PP 離線手寫比較。81 字比較組的原始與智慧校正錯誤仍為 16 和 4，四組交錯實測中位數為 5.287 與 5.705 秒。這個結果只檢查既有辨識行為。個人規則需由使用者決定，沒有據此推估新文件的準確度。[PP 回歸紀錄](tests/handwriting-personal-regression-report.json)

以下指令適用於已建置工具箱及依[手寫測資說明](tests/handwriting-corpus.md)準備好裁區與模型的開發環境。介面使用者無須安裝開發工具。

```sh
node tests/workflow.mjs --handwriting
node tests/workflow-agents.mjs --handwriting
node tests/field-extraction.mjs
node tests/personal-dictionary.mjs
node tests/studio.mjs --handwriting
```

## 1.9.0 繁中手寫智慧校正（2026-12-16）

PP-OCRv6 手寫模式預設啟用智慧文字校正。以下各組沿用先前已測過的[手寫裁區與轉錄](tests/handwriting-corpus.md)。用斷網 Chrome 直接開啟 `index.html`，在相同的 216 dpi、傾斜校正及去格線設定下分別執行關閉和開啟校正的辨識。關閉時，18 個裁區逐字符合 v1.8.2 的紀錄。另把原始文字只做相同的繁體字形轉換，以分辨字形和候選字重評的影響。這個對照只用於測試。

| 樣本 | 參考字數 | 原始辨識 | 僅轉字形 | 轉字形及後文優先選字 |
| --- | ---: | ---: | ---: | ---: |
| 開發組，4 份表格 | 89 | 26（29.21%） | 24（26.97%） | 16（17.98%） |
| 比較組，另 4 份表格 | 81 | 16（19.75%） | 9（11.11%） | 4（4.94%） |
| 深色黑板，3 行粉筆字 | 16 | 3（18.75%） | 3（18.75%） | 3（18.75%） |

每格為編輯距離總和及字元錯誤率（CER）。逐區做 NFC 正規化、忽略空白，繁簡差異與標點都計分。比較組中「設社」改成「設計」，「議員」仍被辨識為「請員」。開發組也有參考文字的「秘」被改成「祕」的情形。這些是已知、小量的測資，無法推估其他筆跡或整頁文件的準確度。[逐區原文、對照與結果](tests/handwriting-correction-report.json)

校正採字元二元馬可夫模型。先合併部分繁簡字形，對低信心位置最多檢查 16 個非空白候選，依影像信心和相鄰字詞頻率用 Viterbi 選出整行文字。語境分數中，後一字推測前一字占 75%，前一字推測後一字占 25%。只在同一行替換漢字，無法修正漏字和分行。資料來源、轉換方式及重建指令見[繁中說明](licenses/handwriting-correction/README.zh-TW.md)與[英文說明](licenses/handwriting-correction/README.en.md)。

將比較組 10 個裁區合成十頁 PDF，斷網以 Edge 每次開新瀏覽器，交錯各跑四次。從按下辨識到同時出現預覽文字與可儲存結果，中位數由 **4.728 秒增至 5.071 秒**，增加 **0.343 秒（7.3%）**。計入讀取、驗證模型、初始化及產生 PDF，排除選檔、儲存至磁碟與回讀，未清除作業系統檔案快取。測試機使用 AMD Ryzen Threadripper PRO 3995WX，這些秒數只適用於這台機器和這份測試檔。

- 在桌面及 390 像素寬的手機模擬介面逐字及整份復原、重新採用，切換繁中、英文及日文，核對可選取的預覽。PDF.js 與 PyMuPDF 逐頁讀回搜尋文字，原影像串與渲染像素均保持一致。[八次計時及回讀紀錄](tests/handwriting-correction-ui-report.json)
- 同一張掃描經跨來源瀏覽器 API 及本機 MCP 執行，預設得到「設計」，以 `smartCorrection: false` 執行得到「設社」。[API 與 MCP 紀錄](tests/handwriting-api-mcp-report.json)
- 網站完成首次快取後，模擬手機在斷網狀態重載，使用觸控操作辨識、復原與重新採用。操作前後的快取項目相同。[網站快取測試](tests/handwriting-correction-cache.mjs)
- 校正資料不完整時拒絕使用，取消後可重試。關閉校正時辨識引擎不載入字典。印刷和 GLM-OCR 不走 PP 的校正流程。[GLM 相容性測試](tests/glm-ocr-report.json)的兩種模型都沿用 108 dpi，PP 關閉智慧校正以保留歷史對照條件。

重跑前依[測資說明](tests/handwriting-corpus.md)建立兩組本機資料並將手寫模型包放進 `dist/`。以下指令使用已建置的網頁版，結果保留於 `output/`。

```sh
node tests/handwriting-correction.mjs
node tests/handwriting-correction-cache.mjs
node tests/handwriting-pp-ui.mjs --before . --after . --experiment tests/pp-preprocessing-report.json --treatment both --correction output/playwright/handwriting-correction/handwriting-correction-report.json --out output/correction-ui.json
```

## 1.8.2 PP-OCRv6 手寫辨識（2026-12-05）

沿用 1.8.1 的香港表格原圖、裁區、轉錄與分組。開發組為 4 份表格、89 字，比較組為另 4 份表格、81 字。比較組在上一版已有公開結果，本次沒有新增獨立測資。另測深色底粉筆字 16 字，單獨計分。字元錯誤率（CER）為替換、插入與遺漏字元的總數除以參考字數；採 NFC 正規化並略過空白，繁簡差異與標點均計分。[測資與來源](tests/handwriting-corpus.md)

在斷網 Chrome 從 `file://` 載入同一個 PP 模型。將 1、1.5、2、3 倍的整頁渲染解析度分別與原樣、去表格線、傾斜校正、先校正再去線交叉。對每個裁區反序複測，兩次文字須一致。去線辨識連續的細橫線與直線；傾斜校正比較 −6° 至 +6° 的投影，信心達門檻才旋轉。以人工繪出的格線及已知 4° 傾斜影像另行確認演算法確有作用。16 個候選設定先依開發組的總編輯距離排序，同分優先較少處理步驟，再選較低解析度。[逐裁區輸出、角度、去除像素與耗時](tests/pp-preprocessing-report.json)

### 準確度與速度

下表是四人比較組的字元編輯距離，每格的分母均為 81。實際辨識順序與強弱筆跡均計入總分。

| 整頁解析度 | 原樣 | 僅去表格線 | 僅傾斜校正 | 校正後去線 |
| --- | ---: | ---: | ---: | ---: |
| 1 倍（72 dpi） | 25 | 23 | 27 | 25 |
| 1.5 倍（108 dpi） | 18 | 17 | 17 | 16 |
| 2 倍（144 dpi） | 16 | 16 | 15 | 16 |
| 3 倍（216 dpi） | 17 | 18 | 16 | 16 |

開發組選出的 3 倍、校正後去線在該組從 32/89 降到 26/89（35.96% → 29.21%）。同設定在比較組從 18/81 降到 16/81（22.22% → 19.75%）。按填報人合計，兩份表格進步、兩份退步。按十個裁區分別計算，則有三個進步、兩個退步、五個持平。3 倍時有六個裁區偵測到傾斜並旋轉，在校正後十個裁區都移除了部分線像素。黑板粉筆字兩版均為 3/16。2 倍原樣在比較組也得到 16/81，開發組為 27/89。2 倍僅校正雖在比較組得到 15/81，開發組為 28/89。正式設定採用事先訂定的開發組選擇規則。

在已載入 PP 的 Chrome，十個裁區的渲染、前處理與推論累計由 2.263 秒增至 3.592 秒。單看 1.5 倍，原樣、僅去線、僅校正、兩者合用依序是 2.263、2.355、2.256、2.356 秒。這組計時不含模型啟動與建立 PDF。[完整測量矩陣](tests/pp-preprocessing-report.json)

同機另以斷網 Edge 開啟 `index.html`，將比較組十個裁區合成十頁 PDF。新舊版交錯各啟動四次，從按下辨識到首個預覽文字和可下載 PDF 都出現，舊版中位數為 **3.593 秒**，新版為 **5.146 秒**，增加 **1.553 秒（43.2%）**。計入本機模型包讀取、驗證、初始化及輸出 PDF，作業系統檔案快取未清除。實際操作結果與實驗矩陣逐頁相符。「項目主任」的「項」從簡體改為正確繁體；另有原本正確的「設計」被辨為「設社」。原圖位元組與渲染像素均相同，PDF.js 及 PyMuPDF 均讀回預覽文字，搜尋層涵蓋 17 個參考行。[前後版本、逐次計時與對照文字](tests/handwriting-pp-ui-report.json)

另以完整表單驗證文字框位置。原尺寸表單的 1.5 倍及 3 倍各測一次，含頁面渲染的時間分別為 6.753 秒、7.685 秒。將整頁額外旋轉 4° 後，程式估出 4°；24 個偵測框回推至掃描頁，對照反向旋轉矩陣的座標取整誤差均在一個像素以內。[完整頁幾何驗證](tests/pp-full-page-report.json)

### 重現 PP 測試

依測資說明重建表格及黑板 PDF，將原有 PP 模型包放入 `dist/`。於含 v1.8.1 歷史的開發用 Git checkout 執行第一行。第二行在相同電腦以 Edge 直接開啟前後兩個版本的 `index.html`，交錯執行四對測試。這些開發工具只用於重現測試。

```sh
node tests/pp-preprocessing.mjs output/pp-study.json
node tests/handwriting-pp-ui.mjs --before PATH-TO-v1.8.1 --after PATH-TO-v1.8.2 --experiment output/pp-study.json --treatment both --out output/pp-ui.json
```

## 1.8.1 繁中手寫的切行、解析度與模型比較（2026-12-05）

新增八位不同填報人的香港手寫表格片段，保留原稿行距與格線，共 17 個裁區、31 行、170 個參考字元。先依填報人分組，四份用來開發（89 字），另四份在選定版本後才測（81 字）。採用字元編輯距離：忽略空白，計入繁簡差異、標點、增字、漏字與替換。上一版的 34 字不併入。每次比較使用相同來源像素、瀏覽器、模型權重及解碼設定。模型只收到圖片。[測資來源與重建步驟](tests/handwriting-corpus.md)

先重測 v1.8.0 的 34 字：在 1.5 倍下，自動切行與人工行框都是 7 個差異；整頁一起轉錄是 4 個，但只產生一個全文框。以鄰近行為一組的實驗版本在這一頁降至 1 個差異，在新開發組卻沒有勝過舊版。正式 v1.8.1 在原來這一頁仍是 7/34。同機分別測量的 Chrome 斷網冷載入測試，舊版從按下辨識到預覽平均 8.61 秒，本版為 11.87 秒；這是各版本兩次的平均值。[原四行的控制實驗](tests/handwriting-legacy-ablation-report.json) · [v1.8.1 正式介面及耗時](https://github.com/forself/Pdf4Agent/blob/v1.8.1/tests/glm-ocr-report.json)

在預設的 1.5 倍解析度，開發組的舊版 GLM 為 54/89。只把影像襯白補齊格點為 57/89，相鄰文字行合讀為 54/89；將墨跡等比例縮放至約三個合併視覺格高並置中補白，降至 38/89。長行仍受寬度上限保護。此次更新採用最後一種方式。曾另試在有平行格線的表格中重新切行，這組的字元差異增至 53/89，未採用。

| 保留組（預設 1.5 倍） | PP-OCRv6 | 舊 GLM | 新 GLM |
| --- | ---: | ---: | ---: |
| 字元差異 / 81 字 | 18 | 48 | 44 |
| 字元錯誤率 | 22.22% | 59.26% | 54.32% |

新的 GLM 在兩位填報人的總分改善，另兩位持平。按個別裁區計，十個裁區中三個改善、一個退步、六個持平；退步的四行機構名稱由 16 個差異增至 18 個。十個裁區在更新前後的自動行框座標相同，模型 ZIP 的 SHA-256 也相同，因此這次預設模式的改善來自送入辨識器的行影像。測試沒有分別替換量化方法或訓練資料。[各筆跡、行框及完整辨識輸出](tests/handwriting-ablation-report.json)

下表是同一組 81 字的編輯距離。自動模式在各倍率重新偵測文字行；人工框固定原稿的相同範圍，只隨倍率調整像素座標，不將答案送入模型。倍率表示 PDF 渲染比例，原稿本身的掃描細節不會增加。

| 模型／行框 | 1 倍 | 1.5 倍 | 3 倍 |
| --- | ---: | ---: | ---: |
| PP-OCRv6／自動 | 25 | 18 | 17 |
| PP-OCRv6／人工 | 23 | 18 | 16 |
| 舊 GLM／自動 | 58 | 48 | 63 |
| 舊 GLM／人工 | 53 | 51 | 43 |
| 新 GLM／自動 | 42 | 44 | 49 |
| 新 GLM／人工 | 53 | 43 | 41 |

舊 GLM 在 3 倍改用人工框可少 20 個差異，在 1.5 倍卻多 3 個。1.5 倍時自動框總數和標註行數都等於 17，但依幾何重疊判定，有兩個框各跨到多個標註行。新版 GLM 和 PP 在完全相同的 1.5 倍人工框下仍相差 25 個編輯，差異涵蓋各自的影像處理、權重和解碼。GLM 的包較大，包含視覺編碼器、產生文字的解碼器與執行環境；包大小無法預測一種特定筆跡的逐字正確率。[GLM-OCR 模型說明](https://huggingface.co/zai-org/GLM-OCR)

另以未參與選擇的三行深色粉筆菜單檢查不同底稿。在 1.5 倍自動切行下，16 個參考字元中，PP、舊 GLM、新 GLM 分別有 3、3、4 個差異。PP 找到三個框，兩版 GLM 都把三行放入同一個位置框。即使預覽文字有換行，部分文字在 PDF 中的位置仍可能無法對準各行。這個外部測例單獨列示。[外部照片與原始授權](tests/handwriting-corpus.md)

保留組十個裁區也合併為一份十頁 PDF，從斷網的 `index.html` 點選辨識、逐頁預覽並匯出。每一頁與受控試驗的輸出一致，PDF.js 和 PyMuPDF 均能讀回預覽文字。原始頁面與匯出頁面的像素逐一相同。[實際介面回讀紀錄](tests/handwriting-ablation-ui-report.json)

### 重跑辨識對照

先依測資說明產生本機裁區，下載原有兩個獨立模型包至 `dist/`，並解壓 v1.8.0 主程式以取得原始 worker。以下命令在斷網 Chrome 中讀取本機 PDF；將 `PATH-TO-v1.8.0` 換成該目錄。設定 `--split dev` 可重跑開發組。JSON 中的推論秒數包含機器負載差異，這組對照以字元錯誤率為主要指標。

```sh
node tests/handwriting-ablation.mjs --split holdout --models pp,glm --glm-worker PATH-TO-v1.8.0/js/glm-worker.js --variant release --out output/baseline-holdout.json
node tests/handwriting-ablation.mjs --split holdout --models glm --variant grid-final --out output/current-holdout.json
node tests/handwriting-ablation-ui.mjs --variant grid-final
```

## 1.8.0 GLM-OCR 離線手寫比較（2026-12-05）

同一頁純掃描 PDF 含兩位香港書寫者的四行橫排繁體中文，共 34 個參考字元。在 Windows 的 Chrome 158.0.8127.38 關閉網路，直接開啟 `index.html`。兩種模型使用相同的 1.5 倍解析度，各在新的瀏覽器工作階段執行兩次，第二輪對調順序。

| 模型 | 獨立包 | 每輪編輯距離 / 字數 | 字元錯誤率 | 兩次耗時 | 平均 |
| --- | ---: | ---: | ---: | ---: | ---: |
| PP-OCRv6 | 25.7 MiB | 4 / 34 | 11.76% | 1.88、1.89 秒 | 1.88 秒 |
| GLM-OCR Q4 | 739.9 MiB | 7 / 34 | 20.59% | 8.61、8.62 秒 | 8.61 秒 |

計時從按下辨識到預覽出現，含讀取及驗證已下載的 ZIP、模型初始化、辨識和建立 PDF。測試機使用 AMD Ryzen Threadripper PRO 3995WX 64-Cores，系統回報 256 GiB RAM，瀏覽器選用 AMD GCN-4 WebGPU 顯示卡。這四行手稿中，GLM-OCR 將「旅遊業」讀為「旅游景」，將「智慧」讀為「智惠」。比對忽略空白，計入繁簡差異、插入的標點及漏字。

另以 PDF.js 與 PyMuPDF 讀回兩種模式的搜尋文字，並確認原掃描頁面逐像素相同。檢查缺少或竄改模型包、缺少 WebGPU、取消操作，以及 390 與 1280 像素畫面先顯示下載和執行成本提醒。[v1.8.0 逐行原稿、實際輸出、顯示卡資訊與計時紀錄](https://github.com/forself/Pdf4Agent/blob/v1.8.0/tests/glm-ocr-report.json)

## 1.7.1 資源載入進度（2026-12-05）

以 Chrome 的 HTTP 英文桌面、斷網直接開檔的繁中 390 像素手機模擬與日文桌面，觀察畫面上的進度與無障礙屬性。逐一比對實際模型包位元組數、解壓件數、未知總量時的狀態、取消再試與錯包處理。另在全新瀏覽器快取中核對首次安裝的項目數，完成後斷網重新開啟。[載入進度測試報告](tests/resource-progress-report.json)

## 1.7.0 手寫 OCR（2026-12-05）

用同一份純影像 PDF、同一解析度，分別從工具箱執行印刷與手寫兩種模式。繁中樣本來自兩位香港書寫者，英文樣本含兩行不同筆跡。計分使用字元編輯距離，忽略空白與英文字母大小寫，保留繁簡字形和標點差異。

| 樣本 | 參考字元 | 印刷模式錯誤數 | 手寫模式錯誤數 |
| --- | ---: | ---: | ---: |
| 繁中 4 行 | 34 | 31 | 4 |
| 英文 2 行 | 32 | 6 | 3 |

「中國智慧能源有限公司」逐字相符，「旅遊業」辨識為「旅游業」。此小樣本用於檢查具體改善，無法推估其他人的筆跡。報告收錄原始出處、裁切範圍、參考文字與兩種模式的實際輸出。[手寫測試報告](tests/handwriting-verification-report.json)

開發者在已取得模型包的專案目錄執行 `node tests/handwriting-preview.mjs --public`，即可從報告所列的公開圖檔重建測資。之後可用 `--fixtures output/public-handwriting-fixtures` 重跑。原始掃描留在本機測試目錄。

- Chrome 在本機 HTTP 與斷網 `file://` 直接開檔，各驗證缺包、錯包、取消後重試及頁面預覽。獨立讀回輸出，確認預覽對應可搜尋文字和墨跡位置。五頁含空白與旋轉裁切範例，渲染前後像素差為零。[操作與 PDF 回讀測試](tests/handwriting-preview.mjs)
- 在 Chrome 桌面 1280 × 900 和手機模擬 390 × 844 操作手寫模式。三語切換後保留模型 ZIP 並顯示檔名，兩種版面的下載連結、取消和重試皆可用。結果文字進入可視範圍，頁面沒有橫向溢出。
- 另用六頁純掃描驗證 0、90、180、270 度、不同頁面原點／裁切及 UserUnit。檢查十二行文字位置、原始影像串與頁面像素。另以第七頁的錯誤隱形文字驗證重新辨識後可移除舊文字層。[頁面幾何回歸測試](tests/handwriting-geometry.py)
- 瀏覽器 JavaScript API 與本機 stdio MCP 各自匯入同一份模型 ZIP，辨識後再擷取文字，與獨立 PDF 閱讀器的結果比對。[代理整合測試](tests/handwriting-api-mcp.mjs)
- 模型、字典與執行引擎獨立發行。查核固定版本、上游 SHA-256、兩種語言的說明、原始授權與通知，並測試竄改或遺漏時會被拒絕。[手寫包稽核與負向測試](tests/handwriting-pack.mjs)

## 實際操作與輸出

### Pdf4Agent 1.6.2 OCR 預覽操作

以 390 × 844 視窗驗證預覽區的「辨識並預覽文字」、設定區的「查看即時結果」與「確認並產生結果」。測試檢查辨識文字是否出現在當下的可視範圍，並比對下載 PDF 的三頁文字層。[OCR 操作實測紀錄](tests/ocr-text-preview-report.json)

### Pdf4Agent 1.6.1 OCR 文字預覽

在手機寬度的 Chrome 中，以 HTTP 開啟工具及斷網直接開啟 `index.html`，分別辨識一份三頁純影像 PDF。第一、三頁顯示兩行不同的文字，第二頁顯示「此頁未辨識出文字。」。測試也確認往返換頁與清除後的預覽狀態，並逐頁讀回下載 PDF 的文字層，與畫面比對。[OCR 文字預覽實測紀錄](tests/ocr-text-preview-report.json)

### Pdf4Agent 1.6.0 直接開檔

在 Windows 解壓後，以桌面瀏覽器直接開啟根目錄的 `index.html`。測試使用全新瀏覽器工作階段、斷網模式及禁止 HTTP(S) 請求，檢查未使用放寬檔案權限的瀏覽器旗標。每個工具都透過介面選檔、操作、取得實際下載，並使用獨立的 PDF、影像或 Office 讀取器檢查內容。逐項的輸出名稱、大小、SHA-256 與讀回結果見 [Chrome 報告](tests/file-ui-report.json)與 [Edge 報告](tests/file-edge-ui-report.json)。

- 封裝驗證會將 ZIP 中的入口、程式、元件、字型及引擎資源與兩份瀏覽器報告的整體 SHA-256 比對。
- 另測純圖片的繁中及日文 OCR、傳統中文字型 CMap 取字，以及 JPEG2000 PDF 的色塊解碼。OCR 結果仍需依原稿校對。
- Windows 的 `start.cmd` 在有 Node.js 時啟動可瀏覽的本機 HTTP 網站。直接開啟 `index.html` 的測試全程使用 `file://`。
- 可用 `node tests/file-ui.mjs --root "<完整解壓的資料夾>"` 重跑。開發測試使用 Playwright、Python 與獨立文件讀取器，執行離線網頁本身只需瀏覽器。

### Pdf4Agent 1.5.0

- 以 `node tests/ui-suites.mjs` 重新操作全部 31 項工具。基本 12 項、進階 13 項、Office 轉 PDF 三項的輕量與完整模式，以及 PDF 轉 Office 三項均有下載結果。測試涵蓋 320、390、1440 像素視窗及三語切換。[本版 UI 結果](tests/release-ui-report.json)
- 已修正第一次開啟網頁、Service Worker 接管前所選 Office 引擎可能漏存的問題。重新載入離線頁面後，輕量及已準備的完整模式均可輸出 PDF。
- `node tests/distribution.mjs` 比對瀏覽器自行打包、斷網重開再下載，以及解壓到新目錄後從零重建的 ZIP。三者的 SHA-256 必須等於命令列產物。解壓測試拒絕所有對外請求。
- `node tests/public-site.mjs <部署網址>` 從不同來源匯入公開 API，查詢 31 個工具與樣本頁數，並從實際 DOCX 檔案的 Word XML 讀回來源文字。
- 本機 MCP 的 18 個 stdio 測試涵蓋工具探索、合併、加解密、OCR、Office、檔案邊界與取消後再次使用。[MCP 實測紀錄](tests/mcp-verification-report.json)
- 靜態 API 每個工具的輸出大小、檔名與驗證結果見 [API 實測紀錄](tests/api-verification-report.json)。
- 授權來源、固定版本與未散布項目記錄於[公開發行稽核](licenses/PUBLICATION-AUDIT.md)。

### PDF 轉可編輯 Office（v1.4）

| 工具 | Windows 桌面實測 | 內容核對 |
| --- | --- | --- |
| PDF 轉 DOCX | 用 Word 16.0 開啟三個區段、16 個段落的輸出，在第一個段落加入文字。存檔並重新開啟後仍可讀到修改。 | 核對繁中、日文、特殊符號、選取頁序與預覽段落。 |
| PDF 轉 XLSX | 用 Excel 16.0 開啟三張工作表，修改既有儲存格，再存檔重開。 | 核對列欄、數字型別與兩位小數。前導零編號、長整數識別碼、開頭等號的字串保留為文字。 |
| PDF 轉 PPTX | 用 PowerPoint 16.0 開啟三張投影片，直接改寫第一張投影片的文字方塊，再存檔重開。 | 獨立核對位置、旋轉及圖片。背景測試中，藍底原有的白色字元未殘留於背景，字元由可編輯文字方塊呈現。 |

- 瀏覽器端逐格式操作全部頁面、非連續倒序選頁、掃描頁關閉 OCR、掃描頁啟用英文 OCR，以及無效頁碼。共 15 個情境。另檢查三語切換與三個格式的斷網轉換。比對實際下載檔的 SHA-256、讀回的 OOXML 內容及桌面／手機寬度顯示的內容。報告在 `tests/reverse-office-verification-report.json`。
- 桌面 Office 的測試只改寫下載檔副本。三個輸入雜湊與各格式的瀏覽器下載紀錄相符。報告在 `tests/reverse-office-desktop-report.json`。
- 再以 python-docx、openpyxl、python-pptx 獨立開啟、修改、存檔並重開 12 個實際下載檔。每種格式均包含一般文字、倒序選頁、掃描 OCR 與離線產生的檔案，12/12 通過。報告在 `tests/reverse-office-independent-report.json`。
- 擷取與輸出引擎 14 項檢查通過，包含背景分離、局部掃描的隱形文字層、選用 OCR、90 度旋轉和 PDF UserUnit、取消、受控錯誤。OOXML 寫入器另通過 10 項檢查，包含靠右數字對齊、略縮排的表頭、2 萬列推算、字串跳脫與格式上限。報告在 `tests/pdf-office-export-engine-report.json` 和 `tests/office-export-writers-verification-report.json`。
- 手機寬度測試涵蓋 390 與 320 px。工作表可在預覽區左右滑動，翻頁期間會清除上一頁的內容與就緒狀態。發行版的離線清單含 966 個資源，版本 `227087eaa5b9107ccfca`。桌面、手機寬度與格式預覽截圖見 `tests/evidence/`。

### 既有功能

- 原有 12 工具：12/12 操作通過，另有 13 項元件、語言、版面及錯誤輸入檢查通過。機器報告：`tests/verification-report.json`。
- 新增 13 工具：逐項選檔、設定、實際下載並重新讀取輸出；報告：`tests/advanced-verification-report.json`。涵蓋裁切、影像壓縮、修復、三種編輯內容、視覺簽名、永久遮蔽、比較、TXT、Markdown、表單、OCR、HTML、照片掃描。
- 進階引擎：17/17 通過。報告：`tests/advanced-engine-verification-report.json`。包含四種旋轉裁切、原內容保留、中文字元逐字可見像素、混合中文／英文／數字搜尋、表單外觀、真正移除文字層的遮蔽、比較像素統計、錯誤與取消。另以 MuPDF 檢查實際生成的 PDF，報告為 `tests/advanced-native-verification-report.json`。
- 核心 PDF 輸出：`npm test` 的 17/17 實際文件測試通過，另檢查三語字典、插值及所有 HTML／工具欄位引用。
- 一般工具先渲染真正的候選輸出，確認後下載同一份 bytes。UI 測試比對預覽與下載 SHA-256，再獨立渲染下載檔比較像素；文字輸出比對 UTF-8 內容。
- 加密驗證真實 AES-256、正確／錯誤密碼、解密後原頁面與文字、取消，沒有以檔名或 UI 狀態冒充加密。
- 影像壓縮測試：2,881,836 bytes 的影像文件在 72 dpi／品質 50% 下輸出 54,323 bytes。這是特定樣本，不保證每份文件都縮小。
- 比較測試：相同文件為 0/480000 差異像素，修改範例為 2500/480000；另獨立檢查輸出熱圖。
- 修復的正向案例是缺少 EOF 標記且仍可讀取的文件。嚴重交叉參照損壞正確回報失敗，不宣稱任意損壞均可恢復。

## OCR 與斷網

- `tests/ocr-verification-report.json`：9/9 通過。三種本機模型、無文字層輸入、可搜尋輸出、不同頁面尺寸、來源視覺像素、預先取消及運算中取消。
- 真正 CJK 字元測試完整記錄原文、辨識文字與錯誤率。最終正常字重單一合成樣本的繁中自動／單行 CER 為 20%／20%，日文為 18.2%／0%。這不是通用準確率；錯字完整保留，介面提供自動／區塊／單行模式，結果需要校對。
- `tests/offline-verification-report.json`：10/10 通過。冷啟動快取基本資源，使用 OCR 前不載入模型，選英文時只載入英文模型及適用核心；Office 引擎也在使用者選擇並確認後才載入。另實際斷網轉換輕量 XLSX、下載兩工作表 PDF，並驗證語言切換保留結果 SHA。
- 使用瀏覽器 `context.setOffline(true)`，重新載入入口，再從 UI 選入掃描 PDF、辨識、預覽、下載。獨立讀回 PDF，確認 SHA-256 與預覽一致、900×500 pt、1 頁，且有 `OFFLINE OCR TEST DOCUMENT 2026 HELLO WORLD` 可搜尋文字。
- CacheStorage 只含清單中的靜態資源，沒有輸入或結果文件。離線報告記錄實際資源版本；ZIP 核對要求報告版本與隨附 manifest 一致。

## 真正的 Bricks4Agent 元件

- 動態匯入正式 `lib/ui_components/index.js`，檢查每個掛載實例確實為對應建構子的 `instanceof`，包含動態表單欄位。
- 使用 BasicButton、FeatureCard、Notification、TextInput、NumberInput、Dropdown、Checkbox、Progress、Locale，使用公開 API 與銷毀流程。工具與欄位為資料宣告，沒有仿製元件 HTML 或第三方 UI 框架。
- 基底提交 `2196bcf5c0a6a4c9d7a18c1bc81b52f8b498da7a`；766 個實體元件庫檔案、零本機補丁、112 個明確排除素材。`npm run verify:bricks` 逐檔雜湊通過。
- 同步修正使用者來源庫的 FeatureCard 主題狀態、Dropdown 首次定位、NumberInput 無效草稿與確認互動，保留來源其他既有變更。
- 來源庫：67 個 Vitest 檔案、1190 測試通過；Node UI 70、自訂元件 14、生成器 86 檢查通過。CSP 稽核 450 檔零問題，樣式稽核 380 檔零問題；hard-zero 回歸與 metadata 核對通過。
- OneDrive Dirent 誤判由消費端相容層處理：lstat 確認一般檔案，再用逐位元組副本交給未修改的官方 inventory helper；真正符號連結仍拒絕。ZIP 也使用 lstat，避免遺漏雲端檔案。

## 版面、語言與修正

- 原有工具檢查 1440／390／320 px 及明暗模式；新增工具逐項檢查 1440／390／320 px，沒有水平溢位，手機按鈕可達。
- 三語切換保留檔案順序、使用者文字、圖片 File 參照、表單值與候選結果。無效數字草稿保留原樣並阻止匯出，改正後恢復預覽。
- 修正變數中文字型子集化漏字、CJK 表單外觀與裁切、欄位字型互相影響、Dropdown 定位、數字草稿被覆寫、過期預覽、手機版面與本機服務路徑。
- 平面化另外修正 pdf-lib 刪除欄位後殘留 widget 參照的問題，只清理已平面化的 widget 與不再使用的 AcroForm；原有連結、文字註解保留。另有跨頁、多個 widget、計算順序與原生 MuPDF 回歸。
- 改用固定來源靜態 OTF 字型並修正 fontkit 兩項上游 CFF 缺陷，讓字形、數字搜尋與原生 PDF 引擎均正確；Office 輕量範例縮至約 29–35 KB。精確修正與 SHA 記錄於 `licenses/fontkit-patch.json`，無字元特判。截圖在轉場完成或停用動畫後拍攝，證據位於 `tests/evidence/`。
- HTML 以獨立的惰性文件解析，重建安全節點後才進入主文件；腳本、事件屬性與外部資源不轉入。html2canvas 的固定偽元素樣式以原文 SHA-256 精確放行，沒有開啟 `unsafe-inline`，第三方原檔未修改。
- 正常 HTML 轉換沒有 CSP 違規；刻意含惡意事件屬性的輸入產生一筆預期的 CSP 阻擋，獨立記錄於 `expectedPolicyBlocks`，同時確認沒有執行腳本或外部請求。其他違規仍視為失敗。
- 手機版面使用 Chromium 視窗模擬，沒有宣稱已測過所有實體手機、iOS 或 PDF 閱讀器。

## 授權與交付

- `npm run verify:licenses`：230 個授權／NOTICE／來源中繼資料檔案完整性與 SHA-256 通過，另核對 OCR、靜態字型、fontkit 修正、Office bridge 與 Bricks 供應商檔案。JSZip 選 MIT；Apache／BSD／ISC／OFL／Unicode 原文與必要 IJG 致謝隨附。沒有替整個使用者專案假設授權。
- 無法確認散布權利的 112 個未使用舊圖檔不納入 ZIP，來源專案不刪除，排除政策與原始雜湊明確記錄。
- `node scripts/package.mjs` 核對元件及授權，重建離線 manifest。`node scripts/verify-package.mjs` 解讀 ZIP，比對 766 個 Bricks 檔案、授權、所有離線資源、作用中的離線版本與測試報告。
- 完整 41 項工具與限制列於 `CAPABILITIES.md`。

## Office 兩種模式

- `tests/office-verification-report.json`：DOCX／XLSX／PPTX × 輕量／完整，6/6 真實 UI 轉換、下載、預覽 SHA 與像素核對通過；1440／390／320 px、三語、兩模式選項、手機選單操作與真正 Bricks 元件檢查通過。
- 原始 OOXML 檔含兩頁／兩工作表／兩張投影片、圖片、表格、合併格、儲存公式值 126、繁體中文與日本語。完整模式保留 A4 橫直向及 16:9 幾何。公式數值、英文、數字及七個中文字形均驗證。
- 獨立 MuPDF 重新開啟六個實際下載檔、驗證 SHA、每頁渲染並確認字形有不同可見筆畫；六檔均無字型回退或 PDF 警告。報告：`tests/office-independent-report.json`。
- 輕量三格式之前沒有請求完整引擎。完整模式首次只有四個官方 CDN GET，沒有 POST、Cookie、文件上傳或其他外部請求；每項先核對 SHA 才執行。兩模式暖機後都在真正斷網及重新載入下完成 UI 轉換、預覽與下載。
- 完整引擎另以三格式皆斷網轉換、損毀快取拒絕執行、容量不足仍完成並警告、跨語言警告不重新轉檔等檢查通過。停用巨集與連結更新使用正確 UNO short 型別。
- Office 原生檔案未納入 ZIP；供應商授權來源、Qt 重新連結資料未能確認的限制、直接下載及快取政策見 `licenses/office-full.json`。

### Model4Agent 引擎與模型包

執行 `npm run verify:ai` 及 `npm run verify:knowledge`，比對兩處使用的 Model4Agent 版本、原始碼雜湊、授權文件及知識庫載入順序。執行 `npm run verify:package` 核對最終 ZIP。這些檢查都能在安裝過開發依賴的獨立專案副本上完成。

Run `npm run verify:ai` and `npm run verify:knowledge` on the packaged source. Compare both Model4Agent snapshots with their pinned commit. Test a fresh offline browser profile before adding the optional model archives. Check print OCR, handwriting with and without correction, scan and translation output, cross-origin API and MCP, then the library’s retrieval, local answers, consent and sensitive mode. Repeat the browser workflows using the extracted ZIP and the loopback server.

### Knowledge4Agent

Run `npm run verify:knowledge` and `npm run test:knowledge`. Repeat `node tests/knowledge.mjs` with `--edge`, `--mobile`, an extracted `--root` or a static `--url`. Check a three-page image-only PDF with a blank second page, cancellation before storage, explicit save, matching text, page three highlight, correction transfer and the sensitive file entry. The ZIP verifier checks each embedded file and the shared PDF runtime. The upstream repository tests persistence, atomic replacement, encrypted backups, search rankings and private mode independently.

For release 1.31.0, verify the embedded Knowledge4Agent release with its upstream test suite. From the Pdf4Agent root with the upstream checkout alongside it, run `node ../Knowledge4Agent/tests/analysis-ui.mjs --root knowledge --pack ../Knowledge4Agent/dist/Knowledge4Agent-Qwen.zip`. Repeat with --mobile, --edge or --url pointing to the published knowledge/index.html. Verify partial corruption fails using the upstream model-pack test. This optional artifact is deliberately separate from both app archives.

Run `node ../Knowledge4Agent/tests/model-ui.mjs --root knowledge` from the same checkout with the original model packs in the sibling projects' dist directories. The model panel is part of the library. Check both embeddings and reranking, Q&A citation navigation, independent unloading, offline operation and sensitive mode. Run `npm run verify:licenses` and `npm run verify:package` to verify the nested Model4Agent snapshot, license inventory, archived notices, runtime file hashes and separation of optional model packs from this release.

For the optional connector, use `node ../Knowledge4Agent/tests/providers-ui.mjs --root knowledge --packs ../Model4Agent/dist` and repeat via `--url`, `--mobile` and `--edge`. Use disposable local test data and isolated provider fixtures. Verify that cancellation and sensitive mode prevent transfers. Run `node tests/cache-integrity.mjs` to verify the service worker rejects modified connector HTML and can recover the original page without executing it. In the archive, check the separate loopback-only policy on the connector page, unchanged toolbox network policy, local HTML recovery bytes and absence of external script tags.
