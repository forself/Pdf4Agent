# Pdf4Agent

Pdf4Agent 在瀏覽器內處理 PDF，提供 41 項工具、繁體中文／English／日本語介面、靜態 JavaScript API 與本機 MCP。入口是 `index.html`，介面使用隨附的 Bricks4Agent 元件。

[開啟網頁](https://forself.github.io/Pdf4Agent/) · [下載完整 ZIP](https://forself.github.io/Pdf4Agent/downloads/Pdf4Agent.zip) · [SHA-256](https://forself.github.io/Pdf4Agent/downloads/Pdf4Agent.zip.sha256) · [代理整合](AGENTS.md)

## v1.32.2 本機運算裝置 / Local processing

「文件知識庫」採用 Knowledge4Agent 1.5.2 和 Model4Agent 1.7.2。經由 HTTP 或 HTTPS 開啟時，如果載入 PDF 閱讀、OCR、掃描、翻譯或本機問答的運算資源時連線中斷，會等 350 毫秒，用原網址與相同的完整性驗證重試一次。瀏覽器未通過驗證的程式不會執行。若 WebGPU 仍無法使用，支援 CPU 的模型會自動切回 CPU。取消操作會停止等待重試，直接開啟 `index.html` 則只讀取本機資源。

When a PDF, OCR, scan, translation or local Q&A runtime download is interrupted over HTTP(S), the loader waits 350 ms and retries once using the same URL and integrity checks. Unverified scripts cannot run. Models with a CPU path fall back to it if WebGPU remains unavailable. Cancelling stops pending retries. Opening `index.html` directly uses local resources only.

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，用瀏覽器開啟 `index.html`。無需安裝 Node.js。已有的手寫、翻譯和問答模型 ZIP 可繼續使用。所有運算元件隨附於工具箱，選到需要的工作才啟動。

| 操作位置 | 自動模式 | 手動選擇 |
|---|---|---|
| OCR → 橫排手寫文字 | PP-OCRv6 遇到已知少於 16 頁且渲染後合計低於 300 萬像素的文件，優先 CPU。其餘文件與 GLM-OCR 優先硬體 WebGPU | 可選 WebGPU 優先或只使用 CPU。印刷 OCR 使用 CPU |
| 文件翻譯 | 六個語向均優先 CPU，中日文之間沿用英文中介 | 可要求 WebGPU 與 CPU 混合運算。需要 WebAssembly JSPI，短句可能完全由 CPU 處理 |
| 文件知識庫 → 文件問答 | Qwen 可在支援 shader-f16 的硬體上使用 WebGPU。向量與段落重排預設 CPU | 選擇裝置後重新載入所需的原版模型 ZIP |

自動判斷的門檻依測試文件估計。大型模型初次啟動可能較慢且需要更多顯示記憶體。WebGPU 不可用或運算失敗時會以相同模型改用 CPU。驗證失敗的模型包仍會被拒絕，取消操作不會自動重試。瀏覽器決定可用顯示卡。此設定僅適用於本機模型，不會啟用外部服務。

Extract the toolkit and open `index.html` offline. Keep each optional model ZIP intact. Choose Automatic, Prefer WebGPU, or CPU only before starting handwriting OCR or translation, or before loading a local model in Document Q&A. Printed OCR uses the CPU. Automatic mode favors the CPU for small PP jobs, translation, embeddings and reranking. Larger PP jobs, GLM-OCR and compatible Qwen models can use hardware WebGPU. On a GPU failure the same local model retries on CPU. No cloud API is activated. A rejected pack or cancellation never triggers this retry.

[中英文引擎授權通知 / Engine notices](licenses/model4agent-engine-notices.md) · [API](api/README.md) · [MCP](mcp/README.md)

## v1.31.0-ui.1 啟動與版面穩定性 / Startup and layout stability

程式版本維持 1.31.0。工具箱合併 16 份應用樣式，沿用 Bricks4Agent 公開主題與元件，平行取得本機啟動資源。窄螢幕預留第二列隱私按鈕所需高度。知識庫首次開啟文件問答時才載入模型設定介面。網頁版更新後請關閉所有舊工具箱分頁再重新開啟。

The UI patch keeps the 1.31.0 engine version. The toolbox combines 16 application stylesheets, preserves public Bricks4Agent themes and reserves room for the privacy action on narrow screens. The embedded library loads the model controls on first opening Q&A. Run `npm run test:startup-layout` to test four screen sizes, including a delayed script response and disconnected file access. Edit the CSS source files and run `node scripts/build-styles.mjs` to refresh the generated stylesheet.

## 共用模型與離線處理 / Shared model engines

「文件知識庫」內含 [Knowledge4Agent 1.5.2](https://github.com/forself/Knowledge4Agent/releases/tag/v1.5.2) 與 [Model4Agent 1.7.2](https://github.com/forself/Model4Agent/releases/tag/v1.7.2)，介面使用 Bricks4Agent 公開元件。兩者均隨主程式提供。**只需解壓 Pdf4Agent.zip，模型 ZIP 請保留原檔。**

Pdf4Agent 的文字辨識、手寫校正、影像掃描與翻譯功能，以及知識庫的文件檢索與模型問答，共用由 Model4Agent 維護的程式。內建功能可直接使用。進階功能沿用原本的選配模型 ZIP，無須搬移資料、註冊帳號或啟動模型伺服器。可在[工具箱引擎清單](scripts/model4agent.json)及[知識庫模型清單](knowledge/models/SNAPSHOT.json)核對兩邊使用的版本與檔案。

Pdf4Agent includes [Knowledge4Agent 1.5.2](https://github.com/forself/Knowledge4Agent/releases/tag/v1.5.2) and [Model4Agent 1.7.2](https://github.com/forself/Model4Agent/releases/tag/v1.7.2). The interface uses Bricks4Agent components. OCR, handwriting correction, page scanning, translation and document retrieval work with local resources. Existing optional model packs remain compatible. Extract the app, leave model ZIPs intact, then open `index.html` in a browser. No model server is required for offline use.

「文件知識庫」→「文件問答」預設在瀏覽器處理，另可自行選擇服務及模型。啟用服務前請閱讀[連線指南](knowledge/models/CONNECT.md)和[資料處理說明](PRIVACY.md)。

| 模式 | 資料處理方式 |
|---|---|
| 瀏覽器離線 | 直接開啟 `index.html`，使用選配 ZIP 或只查原文。無須 Node.js、帳號或網路。 |
| 本機服務 | 連接這台電腦上的 Ollama 或 LM Studio。模型服務需先啟動。可使用本機轉接程式，或在來源權限允許時直連。 |
| 雲端 | 在瀏覽器用字詞檢索原文，確認問題和選取段落後，由雲端模型產生回答。 |
| 混合 | 在瀏覽器檢索，可配合語意向量與重排模型。檢查節錄內容與數量，確認後交由雲端模型作答。 |

雲端與混合模式可選 OpenAI、Anthropic、Gemini 或 DeepSeek。這些服務需要自行提供帳號與 API 金鑰，可能產生費用。金鑰只設定在您自行啟動的[本機轉接程式](knowledge/models/relay.mjs)。每次傳送文件內容前請在畫面確認目的地及實際傳送文字。不希望送出時請取消。敏感模式禁止這類連線，工具箱會停用知識庫入口。

The browser-only mode works from the extracted ZIP without Node.js. Optional local generation uses your Ollama or LM Studio service. Cloud and hybrid Q&A use a separately started loopback relay, with API keys on the relay. Hybrid mode can also use local embedding and reranking. Review the destination and exact text before approving a request. A provider may charge for usage. The toolbox blocks library access in sensitive mode. See the [connection guide](knowledge/models/CONNECT.md).

### 瀏覽器離線模式 / Browser-only mode

1. 開啟 `index.html`，進入「文件知識庫」加入 PDF、TXT 或 Markdown。掃描件可先在工具箱做 OCR，確認「將 OCR 存入知識庫」。掃描頁的反白位置以 OCR 文字稿為準。
2. 進入「文件問答」，在下方模型管理中心選擇所需的模型，查閱容量、裝置需求及授權後自行下載。已備妥 ZIP 時可斷網操作，直接選檔載入。原有 [Qwen2.5 0.5B 模型包](https://github.com/forself/Knowledge4Agent/releases/download/v1.1.0/Knowledge4Agent-Qwen.zip)可沿用。
3. 可針對全部文件、指定分類或單一文件提問。點選來源回到原始頁面，核對金額、日期及條款。模型可能漏掉段落或誤解原文。未載入模型仍可做字詞檢索、分類、相似文件比對及原文問答。

| 自選用途 | 功能 |
|---|---|
| 語言模型（LLM） | 根據引用段落生成回答。 |
| 語意向量（Embedding） | 比較問題與候選原文的語意，找到措辭不同的相關段落。 |
| 重新排序（Reranker） | 比較問題和候選段落，調整來源順序。 |

每種用途可分別載入一個模型。模型只在目前分頁使用，可手動卸載。網站快取與主程式 ZIP 不含這些選配模型或推論引擎。下載及推論需要時間、足夠記憶體與支援 WebAssembly SIMD 的瀏覽器，手機可能無法載入大型模型。檢索模型只比較有限的候選原文，請盡量縮小文件範圍。一般搜尋、分類與相似文件比對維持原本的字詞分析。敏感文件模式停用工具箱的知識庫入口。詳見[中英文授權及來源](knowledge/models/model-notices/README.md)。

Open **Library** and select document Q&A to choose an optional language model, embedding model or reranker. Extract the app and select each model ZIP intact, even when offline. The app and site cache exclude these weights and inference engines. Models can use substantial CPU and memory. Retrieval compares a limited set of passages. Check citations before relying on generated answers. The toolbox disables the library entry in sensitive mode.

## v1.27.0 文件知識庫 / Local document library

主畫面的「文件知識庫」會在新分頁開啟內附的 [Knowledge4Agent](knowledge/index.html)。兩個專案的原始碼與發行檔可分開取得，解壓 Pdf4Agent 即可使用兩者，無須另裝模型或服務。

1. 要保存內容，請先選「開啟本機知識庫」，再加入 PDF、TXT 或 Markdown。預設暫存區在關閉分頁後清空。可匯出含原檔、逐頁文字及校正詞庫的 `.p4adb` 備份。設定密碼可加密備份，還原會取代目前區域。
2. 文字 PDF 可直接搜尋。掃描檔請先執行「OCR 文字辨識」，檢查預覽後按「將 OCR 存入知識庫」並確認。點選搜尋結果可回到原頁。原圖沒有字元座標時，以頁面下方的辨識文字反白為準。
3. 在知識庫中確認 OCR 替換規則後，從手寫 OCR 個人詞庫按「從知識庫加入」核對相容項目。也可以逐筆送出已確認的規則。不自動套用衝突、不同長度或帶有前後文條件的詞條。
4. 全文檢索適合原句。向量搜尋使用稀疏 TF-IDF 與內建多語近義詞，混合搜尋會合併兩種排名。檢索本身不需要下載模型。
5. 自動分類依中、英、日文內容的詞彙分數選擇主要類別，缺乏線索的文件列為未分類。可在每份文件旁查看相似項目和共同詞。文字相同依正規化後的內容判斷，圖像與檔案仍可能不同。程式不會自動刪除文件。

**隱私**　瀏覽器保存的內容是明文。敏感文件模式停用知識庫與匯入、匯出。瀏覽器對本機檔案的儲存範圍可能不同，切換裝置或網址請用加密備份移轉。詳見[知識庫說明](https://github.com/forself/Knowledge4Agent#readme)及[版本與來源](knowledge/SNAPSHOT.json)。

Open **Library** to search PDF, text or Markdown locally. Choose persistent storage before adding files, or stay in a transient session. OCR results and compatible corrections are copied only on confirmation. Backup passwords protect exported files only. The desktop offline entry is still `index.html`. The integrated library uses the same pinned engine and Bricks controls as the [standalone release](https://github.com/forself/Knowledge4Agent/releases/tag/v1.3.0).

## v1.27.0 網站離線快取 / Verified offline cache

如果網頁防護改寫了網站入口，快取會核對同版的原始 HTML 副本，拒絕保存有額外程式的版本。這不會關閉目前頁面的隱私警示。請先關閉所有舊版分頁再開啟網站，按頁尾「備妥離線快取」並等候完成。若仍有警告，處理私人文件時請使用完整 ZIP 的本機敏感文件模式。詳見[隱私說明](PRIVACY.md)。

If web protection modifies a page, the offline cache can recover the original release from a verified copy. Privacy warnings remain active in the current tab. Close older tabs, reopen the site, select **Prepare offline cache** and wait for completion. Use the extracted ZIP and local sensitive mode for private documents.

## v1.26 首次載入與搜尋 / Startup and search

- **搜尋**　輸入時立即篩選。「查看結果」和 Enter 都能開啟唯一的結果。有多項時，焦點移到第一項，找不到時則選取搜尋文字，方便重新輸入。
- **開啟工具**　首頁先顯示目錄。選擇工具才讀取 PDF、OCR、掃描、翻譯或 Office 所需的程式。載入較久時會顯示進度。點選另一個工具或重新搜尋可取消原本的開啟動作。下載失敗可再點一次。
- **網站離線使用**　連線時可按頁尾的「備妥離線快取」，等待完成後再斷網。未按時，瀏覽器只保存首頁及已載入的資源。OCR 語言、Office 引擎須先連線使用一次，外掛模型包另行準備。清除瀏覽器資料也會移除快取。
- **本機離線使用**　完整解壓 ZIP，直接開啟 `index.html`。按需載入從同一資料夾讀取，不必另裝 Node.js 或預先連線。手機瀏覽器須允許讀取相鄰檔案。
- [19 項設計複查及載入測試](VALIDATION.md#v126) · [元件來源](BRICKS4AGENT.md)

Search filters the catalogue as you type. Press Enter or select **Results** to open a single match or focus the first of several. Processing engines load when selected. To take the hosted site offline, choose **Prepare offline cache** in the footer and wait for completion. Use each required OCR language and Office engine once online. Keep optional packs separately. The extracted ZIP works directly from `index.html` without a network connection or Node.js.

## 工具箱與工作區 / Toolbox and workspace

- **找工具**　搜尋工具名稱、格式或 API ID。在搜尋結果上方切換分類，右側可選卡片或清單。返回工具箱時保留篩選條件、捲動位置與焦點。
- **處理文件**　桌面並排顯示預覽和設定。手機加入檔案後，使用快速導覽切換檔案、預覽、設定和下載區。選取檔案後才會出現需要檔案的操作。
- **進階工具**　搜尋框下方可建立流程、擷取表單、管理詞庫或翻譯文件。敏感文件模式會隱藏詞庫和離線包下載。
- **斷網使用**　下載並完整解壓 [v1.32.2 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，直接開啟 `index.html`。翻譯、手寫等選用模型請另行預先下載。手機需使用可存取同一目錄資源的瀏覽器，系統檔案預覽器可能只開啟單一 HTML。

Switch between grid and list views, search by tool or format, then return to the same filtered list. The desktop editor places settings beside the preview. The mobile section links move keyboard focus as well as the viewport. Extract the entire ZIP before opening `index.html`. Keep optional language and handwriting packs locally for offline use.

### 共用元件與驗證 / Shared controls and verification

網頁版和解壓後直接開啟的 `index.html` 使用同一份 [Bricks4Agent 來源](https://github.com/forself/Bricks4Agent/commit/4bedb0b9cd8443a9666b8565d7e87f34af1d1be8)。選檔、選色、分割線、進度、對話框和展開區塊都透過元件庫建立。桌面和觸控裝置共用主題與鍵盤操作。下載 ZIP 後請完整解壓，保留 `lib/` 和 `portable/`。一般使用不必安裝 Node.js。

The hosted and offline editions use the same committed Bricks4Agent controls. Extract the whole ZIP and open `index.html`. The interface works offline without installing Node.js. Keep the optional model packs locally for tools that need them. Developers can run `npm run verify:ui` to check the library snapshot and application source.

## 文件處理與部署層級 / Document tools and deployment tiers

**遮蔽工具的 API 名稱已變更。** 如需保留原本整份轉成圖片的行為，請把舊流程的 `redact` 改為 `redact-raster`。新的 `redact` 會盡量保留框外的可搜尋文字。只碰到框邊的字可能留下，請檢查警告、逐頁核對並搜尋敏感字詞。JavaScript API 回傳的 `redaction.removedText` 包含移除的文字，請勿將報告與遮蔽後的文件一起分享或記錄到日誌。

**API migration.** Use `redact-raster` to keep the previous image-only behavior. The current `redact` preserves searchable text where possible. Review edge warnings and every page. Keep the API report private because it may contain removed text.

預設發行 **Tier 3**，網頁、離線 ZIP、JavaScript API 與 MCP 共用[部署設定](api/deployment-profile.js)。層級由部署者選定，使用者開啟 ZIP 後無須設定。獨立模型包需另行下載。

| 層級 | 可用範圍 |
| --- | --- |
| Tier 1 · core | 41 項工具，含印刷 OCR、一般掃描和輕量 Office 轉檔 |
| Tier 2 · packs | 再加入手寫 OCR、GLM-OCR、UVDoc 攤平與文件翻譯 |
| Tier 3 · pipeline | 再加入批次工作流程和表單欄位擷取，涵蓋目前所有純前端功能 |
| Tier 4、5 | 預留給尚未實作的伺服器功能 |

The default Tier 3 includes all 41 tools, optional model support, translation and workflows. Download the model packs separately. The site, extracted ZIP, API and MCP use the same deployment profile. Tiers 4 and 5 are reserved.

## v1.23 文字與圖片區塊置換 / Edit text and image blocks

選「編輯 PDF」→「編輯原有區塊」，加入一份 PDF。也可先選檔再切換。原本的「新增內容」模式仍可疊加文字、圖片和矩形。

1. **點選區塊**　在結果預覽點選文字或圖片。文字會帶入原文，圖片可換成 PNG 或 JPG。也可以把一段文字換成圖片，或將圖片改成文字。
2. **調整內容**　設定文字顏色與字級上限。文字會在框內換行或縮小。圖片可完整置入、填滿裁切或拉伸。拖曳選取框的控制點，或展開「位置與尺寸」輸入點數。座標從畫面左上角算起。
3. **套用及核對**　按「套用置換」，檢查預覽後繼續修改其他區塊或頁面。可隱藏框線、復原、重做，或從修改清單個別還原。最後按「確認並產生結果」下載。離開工具或清除檔案會清除修改紀錄。
4. **掃描頁或漏掉的區域**　用「框選區域」拖出原文範圍，自行輸入文字或指定圖片，必要時先調整底色。這一步不執行 OCR。原區域的所有像素都會被置換，包括範圍內的線條。

優先移除所選物件在該頁的繪製指令。手動框選或無法安全分離時，受影響頁面的原內容會轉為影像，原有文字不再可搜尋或選取。新增的文字仍可搜尋。原字型、粗細與圖層次序可能改變，請核對重疊處。這是編輯功能，涉及機密資料請使用「永久遮蔽」。本次區塊操作在網頁編輯器提供，既有 `edit` API 和 MCP 仍用於新增內容。

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，斷網開啟 `index.html` 即可使用。

Open **Edit PDF → Edit existing blocks**. Select a text or image outline, edit its contents, move or resize the box and choose **Apply change**. You can switch between text and images, remove an object, undo, redo or restore a single change. Hide outlines to check the actual PDF before downloading. Switching to **Add content** shows a separate overlay preview. Return to the block editor to export block changes.

For a scan, drag **Select area** across the content to replace and choose the fill color. Manual regions and unsupported objects flatten the original content of that page. Existing page text then loses searchability, while replacement text remains searchable. Check overlapping objects, fonts and page geometry. Use the dedicated redaction tool for confidential material.

## v1.22 自動偵測分割線 / Detect page gaps

1. 選「圖片轉 PDF」並加入 PNG 或 JPG。勾選「一張圖片分成多頁」，按「自動偵測分割線」。
2. 確認圖片上的頁碼與分割線。拖曳或輸入像素調整位置，點頁碼預覽，最後產生 PDF。「復原」可一次撤回剛加入的整組線。
3. 多張圖請逐張偵測。再次偵測會保留已調整的位置、手動畫的線及出頁順序。想重新開始，可以先按「清除分割線」。

適合長截圖、並排文件與間隔對齊的多頁圖片。分割線放在間隔中間，原圖像素會保留，頁邊可能包含部分間隔。找不到明顯間隔時請手動加線。每張最多分成 100 頁。解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip) 後可斷網開啟 `index.html`，不需模型包。

In **Images to PDF**, enable **Split images into pages** and choose **Detect page gaps** for the current image. Review the page numbers, drag a guide or enter its pixel position, then tap a number to preview. Undo removes the last set of added guides in one step. Detect again to fill missing gaps without moving existing guides. Clear lines first for a fresh start.

Detection runs locally, including offline. It works best with straight gaps that span the image. A split through the center of a gutter retains some of that gutter on each neighboring page. Check for missed or unwanted cuts before exporting.

## v1.21 一張圖片分成多頁 / Split one image into multiple PDF pages

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，用瀏覽器開啟 `index.html`。可直接斷網操作。

1. 選「圖片轉 PDF」，加入 PNG 或 JPG，勾選「一張圖片分成多頁」。未勾選時保留每張圖片一頁。
2. **長截圖**選「水平線」，在每個換頁處點一下。**書本跨頁**選「垂直線」，點在書脊或按「對半分」。一條水平線加一條垂直線會分成四頁。
3. 拖曳分割線、用方向鍵或輸入像素微調。可放大、刪除、復原、清除分割線。多張圖片可分別設定，調換檔案次序時會保留設定。
4. 選「出頁順序」，點圖片上的頁碼檢查該頁預覽，再匯出 PDF。想保留區塊完整內容，請選「完整置入」。每條線貫穿整張圖片，每張最多分成 100 頁。

Open **Images to PDF**, add a PNG or JPEG and enable **Split images into pages**. Tap a horizontal or vertical cut into place, then drag it or enter the exact pixel position. Use **Bisect** to split a spread in half. Choose rows or columns and a reading direction, then tap a page number to check the result. Each image can have its own grid of up to 100 pages. The default remains one page per image. See the [static API](api/README.md) and [MCP](mcp/README.md) for `imageCuts` examples.

## v1.20 專案密碼、自動儲存與復原 / Project passwords, autosave and recovery

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，開啟 `index.html` →「文件翻譯」。開啟或復原專案不需要 Node.js，也不用重新下載模型。

1. **加密與開啟**　按「設定密碼」，輸入兩次至少 8 個字元的密碼。按「套用密碼」後，再按「儲存 .p4a」下載加密檔。開啟時輸入密碼，後續儲存會沿用加密。舊版未加密的 .p4a 仍可使用。
2. **自動儲存**　一般模式下，勾選「自動儲存」才會在此瀏覽器保留副本。需要保密時請先設定密碼。等到顯示「已存於本機」再離開。取消勾選會刪除目前副本。
3. **意外關閉後**　使用相同瀏覽器、使用者設定檔及網站目錄或原解壓資料夾。選「文件翻譯」→「復原專案」，依時間選擇副本。加密副本必須重新輸入密碼。復原後繼續自動儲存。
4. **改密碼或解密另存**　按「已加密」可設定新密碼，或選「解除加密」並確認。後者會關閉自動儲存並移除目前的復原副本。請再按「儲存 .p4a」另存新版本。已下載的檔案維持原狀。

**忘記密碼無法復原。** 敏感文件模式禁止自動儲存與存取復原副本，請手動儲存。瀏覽器清理、儲存空間不足或寫入中斷可能導致副本消失或缺少最後修改。單獨下載的 PDF、TXT、JSON 和詞庫不受專案密碼保護。[隱私與限制](PRIVACY.md) · [驗證紀錄](VALIDATION.md)

Choose **Set password**, confirm it and use **Save .p4a**. Open an encrypted file with its password. **Encrypted** lets you change or remove protection for future saves. Previous downloads are unchanged. Lost passwords cannot be recovered. Separate exports are outside project protection.

Enable **Autosave** for a local recovery copy, encrypted if the project is protected. After a crash, reopen Document translation in the same browser profile and directory, choose **Recover** and select a timestamp. Unchecking Autosave or removing protection deletes the current recovery copy. Sensitive mode disables both autosave and recovery. Save a separate project file to keep a durable copy.

## v1.19 可攜式翻譯專案、術語庫與翻譯記憶 / Portable projects, glossary and translation memory

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，開啟 `index.html` →「文件翻譯」。不需登入或安裝 Node.js。若要執行機器翻譯或使用日文字型，請選取原有的 [v1.15 翻譯包](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip)，翻譯包保持 ZIP 原樣。

1. **帶走進度**　按「儲存 .p4a」下載專案。純文字草稿尚未翻譯也能存。PDF 預覽中請先套用或取消目前修改。到另一台裝置按「開啟專案」即可回到儲存的頁面。若已有工作，會先讓你選擇是否取代。
2. **記住已確認的句子**　在文件編輯頁按「記住這組譯文」，或在 PDF 預覽勾選「套用時記住這組譯文」。遇到同方向、完整原文相同的區塊，可從建議採用。也可在「術語與記憶」按「比對全文件記憶」，一次預覽多組已確認譯文。
3. **統一用詞**　例如原文含 mouse，舊譯詞是「鼠標」，希望統一為「滑鼠」。在「術語」依序輸入 mouse、滑鼠、鼠標，按「儲存詞條」。選目前區塊、本頁或整份文件，按「預覽替換」核對差異後再套用。長句中找不到舊譯詞或出現次數不符會略過。
4. **重複使用詞庫**　按「匯出詞庫」下載全語言方向的 JSON，在另一份文件按「匯入詞庫」合併。重複項目不會重複加入，有衝突時保留現有紀錄。可搜尋、更新、刪除或復原刪除。

**.p4a 可能包含完整原稿、已替換文字、復原紀錄和詞庫。** 請依需要設定專案密碼。 只需交付譯文時請下載 PDF。模型不會重複打包。[功能與限制](CAPABILITIES.md) · [隱私說明](PRIVACY.md) · [實測](VALIDATION.md)

Choose **Save .p4a** to download an editable project, then **Open project** in another browser. Confirm a text pair with **Remember pair** or use the checkbox in the PDF editor. Under **Terms & memory**, preview individual glossary replacements or use **Match all memories** for exact matches across the document. Apply only after reviewing the changes. Export your multilingual library to JSON for another document. Imports preserve existing entries on conflict.

Protect your project as needed. It may include the original PDF, previous wording, OCR, undo history and your library. Model files stay separate. Use the original v1.15 pack for new machine translations or Japanese fonts.

## v1.18 翻譯透視鏡與品質檢查 / Translation lens and quality review

解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)，用瀏覽器開啟 `index.html`。在「文件翻譯」選取[翻譯包](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip)，可直接沿用原本的 ZIP。勾選「保留 PDF 原版面」，翻譯後按「預覽 PDF」。

- **隨手核對**　滑鼠停留、鍵盤移到區塊或手指長按，可查看原稿局部、辨識文字與譯文。點一下即可編輯。
- **翻譯透視鏡**　切換「原稿」、「譯文」、「辨識文字」或「滑動對照」。拖動分隔線，或選取滑桿後用方向鍵調整原稿比例。左側顯示原稿，右側顯示譯文。
- **品質檢查**　按工具列上的「品質檢查」展開文件清單，點選任一提示即可跳至對應頁面及區塊。修改譯文或位置後「套用修改」，清單與計數會更新。復原也會重新檢查。
- **低信心 OCR**　先比對原稿。讀錯時請修正原文並重新翻譯或更新譯文，確認無誤後勾選「我已核對 OCR 原文」並套用。辨識文字層保留上次 OCR 的讀取結果，方便回查。

下載的是套用後的譯文 PDF，透視鏡、檢查清單與選取框都不會印入文件。檢查限於可編輯的區塊，採用規則提示，仍需人工校對。詳見[14 類檢查及限制](CAPABILITIES.md)和[測試紀錄](VALIDATION.md)。

In **Document translation**, enable **Keep PDF layout** and preview your translation. Hover over a block or hold it on a touchscreen to inspect the source. Compare the original, translation and text layer, or drag the divider. Open **Quality check** and select a finding to edit that block, even on another page. Applying or undoing an edit reruns the checks. Review low-confidence OCR against the original. Only the applied translation is downloaded. The lens and flags stay in the browser. The checks are heuristic and only cover editable blocks. The existing v1.15 translation pack still works.

## v1.17 直接在預覽中校對 / Edit translations in the PDF preview

下載[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip) 和[翻譯包](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip)。只解壓主程式。用瀏覽器開啟 `index.html`，在「文件翻譯」選取翻譯包、語言和 PDF，勾選「保留 PDF 原版面」，按「開始翻譯」及「預覽 PDF」。若已在重新排版的 PDF 預覽，選「在原版面編輯」。

1. **修改譯文**　點選頁面上的文字方框，直接改譯文。若原文有錯，可按「重新 OCR」或手動校對，再按「翻譯此區」。
2. **補上漏讀文字**　按「框選 OCR」，在沒有既有方框的地方拖曳圈住文字。即使先前關閉整頁 OCR，也會讀取原始 PDF 的這一區。檢查辨識文字後翻譯或直接輸入譯文。與既有區塊重疊時，請點選既有區塊重試。
3. **調整位置及大小**　可放大至 300%。拖曳實線框，或輸入左右、上下位移與字級，單位為 pt。正值向右、向下。手動框選的虛線框固定在原稿位置。
4. **確認結果**　按「套用修改」查看實際輸出，再下載 PDF。可取消草稿、移除手動區塊，或復原最近 20 次預覽操作。v1.19 起可將這些紀錄存進專案。

手動覆蓋範圍過大可能遮住表格線或圖片。請確認結果後再下載。原始掃描影像仍保存在 PDF 中，請勿用於遮密。

Open the extracted application’s `index.html`, select the existing translation ZIP without extracting it, and preview a translated PDF with **Keep PDF layout** enabled. Click a block to correct it or use **Select for OCR** to draw a missing region. Review the recognized source and choose **Translate block**. Drag the solid outline or enter offsets and font size in points. The dashed outline marks the area covered on the original scan. Apply to see the PDF you will download. Since v1.19, projects can retain up to 20 preview undo steps. The underlying image remains in the file. Do not use this for redaction.

## v1.16 保留 PDF 原版面 / Keep PDF layout

開啟「PDF 與文字翻譯」，選擇原文、譯文與[翻譯包](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip)。已有 v1.15 的翻譯包可直接沿用。

1. 勾選「保留 PDF 原版面」後讀入原始 PDF。也可以先翻譯，再切換版面。首次切換會重新分析原檔，必要時重新翻譯，兩種模式各自保留校對內容。
2. 逐頁切換區塊。可在翻譯前改正 OCR，翻譯後修改譯文，或指定「保留這個區塊的原文」。
3. 預覽 PDF 時查看保留的頁次與區塊。遇到過長的譯文，可選「查看保留區塊」，縮短後再預覽。下載的是預覽所用的 PDF。
4. 若需要雙語對照、TXT 或 JSON，取消勾選即可回到重新排版模式。

文字型 PDF 會在原位置替換能可靠定位的文字，保留圖片、框線、頁次和紙張大小。掃描頁只覆蓋背景單純且辨識信心足夠的文字，原圖仍在 PDF 內。圖片中的文字、無法定位的內容或放不下的譯文可能維持原樣。這項功能不能用來永久刪除機密資訊。詳見[適用範圍](CAPABILITIES.md)和[測試紀錄](VALIDATION.md)。

Select **Keep PDF layout** before opening a PDF or switch after translation. Review and edit each block, keep selected originals and check the retained regions in the PDF preview. Layouts keep separate edits. This mode replaces supported native text and leaves the original page geometry and artwork in place. Scanned pages retain the underlying image. Do not use this feature for redaction. The [v1.15 model ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip) is unchanged. Use `layout: "preserve"` with PDF output in the [API](api/README.md) and [MCP](mcp/README.md).

## v1.15 離線翻譯 / Offline translation

1. 解壓[主程式 ZIP](https://github.com/forself/Pdf4Agent/releases/download/v1.32.2/Pdf4Agent.zip)。另下載[翻譯包](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip)（147.3 MiB），翻譯包保持 ZIP 原樣。兩者備妥即可斷網。
2. 用近期 Chrome 或 Edge 開啟 `index.html`，選「PDF 與文字翻譯」，設定原文與譯文語言，再選取翻譯包。可貼上文字或讀入一份 PDF。已有 OCR 預覽時，直接選「翻譯辨識結果」。先校閱原文，尤其是掃描頁。
3. 按「開始翻譯」。繁中 ↔ 英文、日文 ↔ 英文直接翻譯。繁中 ↔ 日文先翻成英文，再翻到目標語言。兩段依序執行，時間較長，展開「英文中介文字」可逐頁核對。
4. 校對譯文後可複製、下載 TXT 或 JSON，或預覽並下載 PDF。PDF 與 TXT 可選擇是否附原文。預設的 PDF 會重新排版，並依語言嵌入 Noto Sans TC、JP 的字形。JSON 固定收錄原文、譯文與適用的中介文字。關閉視窗會結束本次作業。

Extract the main ZIP. Keep the [translation pack](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip) intact. Open `index.html` offline, choose **Translate PDF or text**, set the languages and select the model ZIP. Paste text, open a PDF or use **Translate OCR text**. English pairs use direct models. Traditional Chinese ↔ Japanese runs through English. Review the intermediate English and edit the result before exporting. The default PDF output reflows text, so it does not preserve the original images or layout. See [API](api/README.md), [MCP](mcp/README.md), [translation notices](licenses/translation/README.en.md) and [font notices](licenses/translation-font/README.en.md).

開發者可將原始翻譯包放入 `dist/` 執行 `npm run test:translation`。重建時 `node scripts/translation-pack.mjs --build` 依[來源與雜湊清單](licenses/translation/SOURCES.json)下載上游檔案。一般使用者無須安裝 Node.js。詳見[翻譯授權](licenses/translation/README.zh-TW.md)與[字型授權](licenses/translation-font/README.zh-TW.md)。

## v1.14 即時翻書掃描與匯入影片

解壓主程式，開啟 `index.html` →「掃描轉 PDF」。建議固定鏡頭，保持光線均勻，讓紙邊與桌面有明顯對比。每次翻頁後，手指移開正文，靜止約兩秒。

1. 選「即時翻書掃描」，同意使用相機，等到「已擷取，可以翻頁」再翻頁。相鄰兩頁極相似或內容稀疏時，可以「擷取目前畫面」補拍。按「結束並檢視」關閉相機。若裝置無法提供網頁相機，可先用系統相機錄影。
2. 也可按「匯入影片」，一次選一部可快轉的影片，或把影片拖進上傳區。支援格式依瀏覽器的解碼能力而定，建議 MP4（H.264）或 WebM（VP8）。分析時可取消。
3. 在「核對書頁」按下方縮圖切換書頁。每次停留最多保留五個原始畫面。按時間戳可改用原始畫面，「自動選取」可回到自動結果。影片另可在時間軸「補入此幀」或「替換這頁」。紙面或文字一直被擋住時請重拍。
4. 需要時按「AI 檢查手掌」，在裝置上檢查目前選用的畫面。驚嘆號標記可能出現手掌的頁面。換幀後可重新檢查。這個模型只提供提醒，不會刪除影像。單根手指、手套、陰影可能漏判，插圖也可能誤報。[模型來源與授權](licenses/palm/README.zh-TW.md)
5. 跨頁書可選「左右分頁」，調整書脊線、勾選「右頁在前」，再決定是否「套用到全部」。這條線按畫面寬度等比分割，請先把書擺正。按「加入掃描」後，可調整各頁紙邊、去陰影、旋轉、攤平、排序或重拍。按「合併為 PDF」輸出，再按「接著辨識文字」進入 OCR，核對文字後下載可搜尋 PDF。

若 OCR 預覽有漏行，可試「單一文字區塊」並改變解析度。文字較大的單欄文件也可測試 72 dpi。提高解析度未必有幫助。請先比對頁面和金額，再儲存可搜尋 PDF。

讀取影片時，三分鐘內每秒取樣約 8 次，較長影片約 4 次。單段上限 24 分鐘、200 個畫面或 180 MiB 的候選影像，先達到的限制優先。擷取畫面的長邊最多 2,560 像素，面積最多約 360 萬像素。長片請先分段。接近靜止的頁面才會嘗試對齊，只有多數候選畫面吻合才取用其他幀實際拍到的像素。色彩相近的印章和暖色插畫、晃動、相似頁或快速翻頁都可能造成誤判，請核對頁碼和原始畫面。相機操作限網頁。API 與 MCP 的 `scan` 和 `video-pages` 也接受影片檔。

**Book scanning.** Open **Scan to PDF** and choose **Scan a book live** or **Import video**. Keep the camera still and hold each view for about two seconds. Wait for the capture cue, or capture a view manually. Choose an original frame or use the timeline to replace or insert a page. **Check for palms** runs an optional bundled model locally on the selected views. A warning does not change the image. Check fingers, page numbers and margins even when no palm is detected. Only aligned observations can supply missing pixels. Retake continuously obscured pages. **Split spread** supports a movable gutter and right-page-first order. Choose **Add to scan** to crop, flatten and combine the pages. Select **Continue to OCR** to create a searchable PDF.

Use one seekable, browser-decodable clip at a time. Limits are 24 minutes, 200 views, 180 MiB of candidates, 2,560 pixels on the long side and approximately 3.6 MP per view. The camera is available on the web only. The API and MCP accept a video file in `scan` and `video-pages`. [Palm detector attribution](licenses/palm/README.en.md)

## v1.13 手動固定邊界與書頁攤平

在「掃描轉 PDF」選擇照片或連拍。每張照片以一頁為宜。攤平會保留相片內的圖文，不會補寫拍攝時已被遮住的部分。

- **手動攤平**。在「調整邊界」下選「手動攤平」，用四個圓點對齊紙角，拖曳四個方點到上、右、下、左邊緣的中間。選「校正效果」檢查文字和表格。方向鍵微調，Shift 加方向鍵可大幅移動。選「四角」可移除曲邊設定。手動模式直接使用主程式。
- **鎖定本頁**。保護這一頁的四角和曲邊，重拍時保留同一範圍。解鎖後才能重新偵測或修改。
- **固定整批邊界**。固定相機後調好一張，按此鍵套用至現有、重拍與新增的照片。座標按照片寬高比例換算，新增照片會略過紙邊偵測。請保持頁面位置、相機方向、焦距及長寬比一致。「還原整批邊界」會取回原有頁面固定前的範圍，新增及重拍照片則保留當前框線並解除鎖定。濾鏡和旋轉各頁獨立。設定只保留至清空、離開工具或關閉分頁。
- **AI 攤平**。另下載 [Pdf4Agent-uvdoc.zip（約 28 MiB）](https://github.com/forself/Pdf4Agent/releases/download/v1.13.0/Pdf4Agent-uvdoc.zip) 及[校驗碼](https://github.com/forself/Pdf4Agent/releases/download/v1.13.0/Pdf4Agent-uvdoc.zip.sha256)。只解壓主程式，斷網開啟 `index.html`，按「AI 攤平」→「選取模型包」選擇原始模型 ZIP。會驗證、載入模型並處理當前頁面。後續頁面按「攤平這一頁」，不需要重新選檔。敏感文件模式不顯示下載連結，請先備妥 ZIP。

UVDoc 在圈選範圍內估算頁面形狀，每頁有獨立的校正結果。可選 50%、75% 或 100%，「暫停攤平」及「顯示攤平」可切換檢視。暫停時匯出會保留手動設定並略過 AI。改動邊界後需重新計算。請特別核對書脊、頁碼、表格和頁緣。模型可能縮掉邊緣或使平整頁面變形，因此預設關閉。AI 計算還會增加記憶體及處理時間。

**Curved pages and fixed boundaries.** Under Scan to PDF, choose **Bend edges**. Position the round corners, then the square edge midpoints. Lock one page for retakes or lock the entire batch to reuse relative coordinates on current and future shots. Keep the camera position and image orientation fixed. Restoring a batch returns pre-existing photos to their earlier crops and unlocks new ones. Clear the photos or leave the tool to discard the template. To try UVDoc offline, select the intact optional ZIP under **AI flatten**. It runs per page inside the selected bounds. Check the margins and use Before AI or Remove AI correction when needed. Export follows the preview.

[模型授權與來源](licenses/uvdoc/README.zh-TW.md) · [Model attribution and terms](licenses/uvdoc/README.en.md) · [驗證方式](VALIDATION.md)

## v1.12 拍照掃描與多頁 PDF

開啟「掃描轉 PDF」，用「拍照加頁」叫出裝置的選檔器，或按「選擇照片」一次加入多張 JPG、PNG。瀏覽器支援相機時，也可以按「連拍」→「拍一頁」→「加入照片」。開啟連拍或即時翻書掃描時才會向瀏覽器要求相機權限，完成或取消後停止串流。切換到其他分頁會結束連拍並捨棄尚未加入的照片。

1. 加入時自動偵測紙張，進度列顯示模型載入與頁次。找不到紙邊時會保留整張照片。請確認四個圓點都對齊紙角，尤其是邊緣有印章、淺色文字及票據編號時。拖動圓點會顯示放大鏡，也可用方向鍵微調。選「保留全圖」可重設裁切。取消勾選自動偵測後，仍可手動拉正紙張。
2. 點選「校正效果」，可向右旋轉、去陰影、轉灰階或黑白。套用到全部只會共用濾鏡，各頁仍有自己的四角及旋轉角度。縮圖保留原照，選取後可以重拍、前後移動及刪除。檢查下方實際 PDF 預覽再按「合併為 PDF」及「儲存」。
3. 如需搜尋文字，先儲存掃描結果，再按「接著辨識文字」。程式會將合併後的 PDF 直接交給既有 OCR 工具。請先確認掃描內容，OCR 無法復原被裁掉的文字。

本機下載包已包含 DocAligner LCNet100 及瀏覽器推論引擎，無須另選模型包。介面到偵測時才啟動模型。網站可按頁尾「備妥離線快取」儲存掃描資源。所有影像處理均在本機執行。平面文件只需四角校正。彎曲書頁可使用手動或 AI 攤平。紙角缺失或書脊擋住文字時請重拍。掃描會將透明背景轉為白色，長邊限制為 3,200 像素。保留透明度或原尺寸可用「圖片轉 PDF」。

**Scan to PDF.** Add PNG and JPEG photos from the native picker or use Multi-shot on a supported device. Leaving the tab ends the camera session and discards unconfirmed captures. Inspect the detected paper corners, drag or fine-tune with the arrow keys, and review the result before exporting. A failed detection keeps the full photo. Rotation and filters are per page. **Apply filter to all** preserves individual crops and rotations. Check the PDF preview, combine and save, then optionally continue to OCR. Scanning uses local resources, a white background and a maximum long edge of 3,200 pixels. Perspective correction is for flat pages. The unmodified source photo stays on the device.

[掃描模型及推論引擎授權](licenses/scan/README.zh-TW.md) · [Model and runtime notices](licenses/scan/README.en.md)

## v1.11 工具首頁、隱私檢查與敏感文件模式

首頁搜尋框下方可依類別篩選工具。按 `Ctrl K`、`⌘ K` 或 `/` 聚焦搜尋，按 `Esc` 清除搜尋。結果只有一項時按 `Enter` 可直接進入。手機在加入文件後可跳至設定。批次表單擷取會先依畫面高度縮放預覽，可用「符合寬度」查看細節。

**Find a tool.** Choose a category below the search field. Press `Ctrl K`, `⌘ K` or `/` to search, `Esc` to clear and `Enter` to open a single result. On small screens jump from selected files to settings. In the field editor, use **Fit width** for a closer view.

首頁上方「隱私檢查」會顯示瀏覽器連線狀態、非預期指令碼與資源請求，並可依需求核對核心檔案的 SHA-256。紀錄只在本頁記憶體保留，不保存網址、檔名或請求內容。

處理敏感文件前，先下載並解壓 ZIP、中斷網路，直接開啟 `index.html`。按「隱私檢查」→「選擇資料夾並驗證」，確認檔案相符後選「啟用並重新載入」，再開啟文件。敏感模式僅限本機離線網頁。個人詞庫與外部連結會停用，重新連線時會鎖定畫面。瀏覽器無法保證系統層完全離線。

**Privacy check.** Inspect browser network status, unexpected scripts and requests, and verify core files. For sensitive documents, extract the ZIP, disconnect, open `index.html`, select **Privacy check** and verify the folder. Choose **Enable and reload** before selecting documents. This local mode disables dictionary access and external links, and locks the workspace on reconnection. Browser checks cannot guarantee system-wide isolation.

[操作指南與限制 / Privacy guide and limitations](PRIVACY.md)

## v1.10 批次處理、表單擷取與個人詞庫

首頁選「建立流程」，可用拖曳或箭頭排列文字辨識、分割、欄位擷取、命名及分類。一次處理多份來源，成功的結果打包成 ZIP，失敗的項目可另外重試。「表單擷取」可讀取電子欄位、框選固定區域或尋找標籤右側的文字，匯出 JSON、CSV 與 Excel。

**試跑兩頁範例**　解壓主程式後，開啟 `index.html` →「建立流程」→「匯入流程或資料包」，選擇 [api/examples/workflow.json](api/examples/workflow.json)。加入 [tests/fixtures/workflow.pdf](tests/fixtures/workflow.pdf) 後按「執行流程」。確認 ZIP 內有 `Invoices/A704-1.pdf`、`Other/R108-2.pdf` 和三種資料表。範例使用虛構資料，無須另下載模型。

個人詞庫預設關閉。在 PP 手寫智慧校正中，只有明確確認的規則才會被記住。資料以明文儲存在本機瀏覽器，請在更換裝置或清除資料前備份。一般流程 JSON 只含設定與欄位範本，另選「備份流程與詞庫」才會包含個人詞條。

**Batch workflows.** Open **New workflow**, import [the example plan](api/examples/workflow.json), add [the two-page PDF](tests/fixtures/workflow.pdf) and run it. Check the ZIP for two classified PDFs plus JSON, CSV and XLSX. Private, opt-in spelling rules stay local and separate from shared plans.

[批次操作說明 / Workflow guide](WORKFLOWS.md) · [欄位範本 / Field templates](FIELD-EXTRACTION.md)

## 離線使用

1. 下載完整 ZIP 並解壓，保留原有資料夾結構。
2. 雙擊根目錄的 **`index.html`**，在桌面瀏覽器內選擇工具、匯入文件、檢查預覽並下載結果。可以在第一次開啟前就斷網，電腦無須安裝 Node.js、npm 或啟動本機伺服器。
3. 印刷文字 OCR 的英文、繁體中文、日文模型與 Office 輕量引擎都在 ZIP 內。DOCX／XLSX／PPTX 轉 PDF 在直接開檔模式使用輕量排版。完整 LibreOffice 引擎需在 HTTP(S) 網站模式首次連網取得。詳見[功能與格式限制](CAPABILITIES.md)。

### 選擇手寫辨識模型

| 手寫辨識模型 | 適合情境 | 另行下載 |
| --- | --- | --- |
| PP-OCRv6（手寫預設） | 橫排繁中手寫表格、手機及一般電腦 | [PP 手寫模型包（25.7 MiB）](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip) |
| GLM-OCR 手寫辨識（Q4） | 想以視覺語言模型複查橫排手稿、具備 WebGPU 的高效能電腦 | [GLM-OCR 獨立包](https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip) |

**GLM-OCR 的下載及辨識時間可能大幅增加。** 獨立包約 740 MiB，WebGPU 無法使用時會改用較慢的 CPU，建議使用記憶體充足的電腦。在相同四份香港繁中手寫表格的 81 個參考字元中，GLM-OCR 在預設 108 dpi 有 44 個字元差異，PP-OCRv6 原設定有 18 個，v1.8.2 的 PP 預設設定有 16 個。個別筆跡會退步，可從一頁試辨並校對。[實測方法、錯字率與速度](VALIDATION.md)

先下載主程式與想用的模型包，僅解壓主程式。斷網開啟 `index.html`，在「OCR 文字辨識」選擇 PDF。將「原稿類型」切換為「橫排手寫文字」，手寫模型會預選 **PP-OCRv6**。若要用 GLM-OCR，可在同一個模型選單切換，再選取對應的 ZIP。畫面會顯示模型包讀取與校驗進度、引擎初始化及目前頁碼。完成後可逐頁校對預覽，下載的 PDF 可搜尋相同文字。

**GLM-OCR in English.** Download the toolkit and the optional GLM-OCR ZIP above. Extract only the toolkit and open `index.html` offline. Under OCR choose **Horizontal handwriting**, change the handwriting model from PP-OCRv6 to **GLM-OCR**, select its intact ZIP, and run recognition. Downloads and per-page OCR can take substantially longer. WebGPU is preferred. CPU fallback can take considerably longer. A fast computer with ample memory is recommended.

### 橫排手寫辨識

1. 另外下載[手寫離線包](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip)，保留 ZIP 原檔。使用印刷文字辨識時只需要主程式。
2. 在工具箱開啟「OCR 文字辨識」，選取掃描 PDF，將「原稿類型」改成「橫排手寫文字」，選取預設 PP 模型所需的手寫包。PP 預設以 216 dpi（3 倍）辨識，會先校正可偵測的傾斜，再去除細長表格線。想縮短辨識時間或保留原來的線條，可改選 108 dpi（1.5 倍）。印刷稿與 GLM-OCR 的預設為 108 dpi。
3. PP 預設開啟「智慧文字校正（繁中）」。它會優先參考後一字來選字，並把部分簡體字轉成繁體。若要保留原始辨識結果，請在辨識前取消勾選。校正資料隨主程式提供，舊的 PP 模型包可繼續使用。
4. 按「辨識並預覽文字」逐頁校對。點選「原字 → 建議字」可切換單字，例如將「設計」還原成原始辨識的「設社」。勾選表示已採用。「全部復原」與「全部採用」會套用到整份 PDF。修改後直接儲存即可，無須重新辨識。預覽可複製的文字與 PDF 搜尋文字層會同步更新，掃描影像保持原樣。

請特別核對姓名、地名及異體字。校正只在同一行內選字，無法補回漏字或重建錯誤的分行。若有校正建議，頁面會暫存一份加上文字層前的 PDF，大檔會多用一些記憶體。[校正實測](VALIDATION.md) · [校正資料授權說明](licenses/handwriting-correction/README.zh-TW.md)

載入時會顯示目前使用的資源。讀取手寫 ZIP 時顯示容量與百分比，解壓時顯示檔名與完成件數。核對 SHA-256、初始化模型時會顯示對應步驟，也可直接取消。在網站選擇備妥離線快取時，頁尾會顯示已儲存的資源件數。

兩個 ZIP 先下載好，即可在斷網的桌面瀏覽器直接開啟 `index.html`。模型包按需從本機選取，頁面會核對 SHA-256。支援度取決於瀏覽器的 WebAssembly SIMD 和 OffscreenCanvas。模型可能讀錯連筆、標點及繁簡字形，簽名、直排與複雜多欄目前未驗證。

**Smart correction for Traditional Chinese** is on by default for PP. It favors the following character and converts some Simplified characters to Traditional Chinese. Click a highlighted character’s original → suggestion pair to undo or reapply it. **Undo all** and **Apply all** affect every page. Check names and variants before saving. Edits update the selectable preview and searchable PDF without running OCR again. The toolkit includes the [correction data and notices](licenses/handwriting-correction/README.en.md). Your existing PP model ZIP still works.

**Offline handwriting OCR.** Download the [optional PP pack](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip) alongside the toolkit. Extract the toolkit, keep the model ZIP intact and open `index.html`. In OCR, choose **Horizontal handwriting** and select the ZIP. PP-OCRv6 defaults to 216 dpi with deskewing and thin-line removal. Select 108 dpi for faster recognition using the original scan lines. The searchable PDF retains the scan and places text over the corresponding handwriting. Check cursive and character variants in the preview.

**需要啟動本機網站時**，在已安裝 Node.js 的 Windows 電腦雙擊 **`start.cmd`**。macOS、Linux 與 Windows 也可執行 `node scripts/serve.mjs --open`，它會選擇可用的本機埠。手動固定埠請執行 `node scripts/serve.mjs`，預設網址為 <http://127.0.0.1:8095/>。靜態服務只監聽 loopback。

手機可用 HTTPS 網站，按頁尾「備妥離線快取」並等候完成再斷網重開。如需從網站快取使用 OCR，請先使用所選語言一次。

Windows 桌面直接開檔的 Chrome、Edge 測試項目、逐項輸出與行動版面檢查見[驗證紀錄](VALIDATION.md)。

## 網頁 API 與 MCP

外部網站或瀏覽器代理可匯入 `api/client.js`，透過 `capabilities()` 與 `getCatalog()` 查詢目前部署支援的工具與選項，再將記憶體中的檔案交給 API。GitHub Pages 僅供應程式檔案，轉換在呼叫端瀏覽器執行。當基底網址指向本機部署，同一份 API 可在離線環境使用。詳見[網頁 API](api/README.md)。

具備 MCP 的本機代理可透過 stdio 啟動隨附的 Node.js 轉接器，指定允許讀寫的工作目錄。轉接器會啟用本機 Chromium 系瀏覽器執行同一套引擎。啟動設定、工具探索與檔案轉換範例見 [MCP 文件](mcp/README.md)。

`api/catalog.json` 列出完整工具與模組需求，超出目前層級的 API 請求會收到 `TIER_UNAVAILABLE`。MCP 的 `--tier` 只能降低目前部署的層級。部署者可用 `node scripts/set-tier.mjs 2` 等指令調整設定。請依序執行 `node scripts/build-portable.mjs`、`node scripts/build-integrity.mjs`、`node scripts/build-offline.mjs`、`npm run build` 及 `npm run verify:package`，讓直接開檔版與網站使用相同設定。詳見[部署層級](api/README.md#product-tiers--產品層級)。

## 網站如何打包自己

首頁的打包按鈕讀取 `release-manifest.json`，逐檔核對長度與 SHA-256，依固定順序與 ZIP 時間戳重新建立壓縮檔。線上版可從同站的種子 ZIP 一次取得來源。直接雙擊開啟的本機版在打包時會請你選擇含 `index.html` 的解壓資料夾，僅讀取發行清單所列檔案。本機 HTTP 版則可直接讀取同站靜態檔案。清單限於發行檔案，使用者匯入的文件與輸出都留在工作階段。可用空間足夠時，瀏覽器會保存本版離線包，供之後斷網下載。

要發行修改過的版本，執行 `npm ci`、`npm test`、`npm run build`、`npm run verify:package`。最後一項會開啟瀏覽器測試圖片分析，需要已安裝的 Chrome 或 Edge。將產生的清單與 `downloads/` 一起部署至 HTTPS 靜態空間。`dist/Pdf4Agent.zip` 與網站提供的檔案位元相同。

## 授權

GLM-OCR 模型、量化權重、推論引擎與其相依套件的來源、授權及對應原始碼說明均隨模型包提供。[繁體中文通知](licenses/glm-pack/README.zh-TW.md) · [English notices](licenses/glm-pack/README.en.md)

手寫模型、ONNX Runtime 與 Eigen 各自的授權及來源列在手寫包內。隨附的對應原始碼可在離線時解壓讀取。[手寫包授權說明（繁體中文）](licenses/handwriting-pack/README.zh-TW.md) · [Handwriting pack notices (English)](licenses/handwriting-pack/README.en.md)

標準 PDF 字型資料與 core-js 的授權通知隨離線 ZIP 提供。兩份文件均附可在本機開啟的上游原文。[繁體中文](licenses/DEPENDENCY-NOTICES.zh-TW.md) · [English](licenses/DEPENDENCY-NOTICES.en.md)

Pdf4Agent 的原創程式採 [MIT](LICENSE)。PDF.js、QPDF、OCR、字型及其他隨附元件各自適用原授權與通知。再散布時請保留 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)、`licenses/`、`vendor/licenses/`、字型及各元件隨附的授權。Bricks4Agent 的快照來源、修改與排除素材記錄於 [BRICKS4AGENT.md](BRICKS4AGENT.md)。

## 41 項工具

| 工具 | 支援功能 |
| --- | --- |
| 合併 PDF | 可指定檔案順序與各檔頁碼，依序或交錯合併，雙面掃描可反轉背頁順序 |
| 分割 PDF | 每頁、每 N 頁、自訂多組範圍 |
| 圖片轉 PDF | PNG／JPG／JPEG 混合排序、逐圖自動偵測、手動分頁與頁序預覽；A4／A5／Letter／原圖尺寸；方向、邊界、完整置入／填滿裁切 |
| PDF 轉圖片 | PNG／JPG；指定頁碼；解析度與 JPEG 品質 |
| 擷取頁面 | 頁碼範圍或縮圖勾選；另存新 PDF |
| 頁面排序 | 縮圖前移／後移、一鍵倒序 |
| 刪除頁面 | 指定頁碼／縮圖勾選；至少保留一頁 |
| 旋轉頁面 | 指定頁面順時針增加 90／180／270 度 |
| 加入浮水印 | 繁體中文文字／PNG／JPG 圖片、透明度、位置；文字角度與字級 |
| 加入頁碼 | 自訂起始編號、格式、位置與字級，支援 `CASE-{page:5}` 等補零編號 |
| PDF 加密 | AES-256，設定開啟密碼與選填管理密碼，控制列印、編輯與複製權限，執行效果依閱讀器而異 |
| 解除加密 | 以提供的密碼解密，輸出可直接開啟的 PDF |
| 壓縮 PDF | 重新壓縮圖片並保留文字、表單與向量，選擇解析度及品質；另可整頁轉成 JPEG，這些內容會消失 |
| 裁切 PDF | 依頁碼調整顯示邊界，支援旋轉頁；CropBox 外的內容仍存在 |
| 編輯 PDF | 新增文字、PNG／JPG 或色塊。另可點選或框選原有區塊，逐一置換、移動、縮放、移除或還原 |
| 簽署 PDF | 放置簽名圖片；屬於視覺簽名，非憑證數位簽章 |
| 永久遮蔽 | 在指定頁面燒入黑色區域，全部頁面重新建立為 PNG；捨棄原文字、註解、附件及表單 |
| 修復 PDF | 使用 QPDF 重寫仍可讀取的結構，例如缺漏結尾標記；嚴重交叉參照損壞與遺失內容可能無法恢復 |
| 比較 PDF | 兩份文件並排及差異熱圖；結果含每頁差異像素統計，非語意比較 |
| PDF 轉文字 | 擷取既有文字層為 TXT，保留分頁 |
| PDF 轉 Markdown | 簡易文字與分頁標題，不重建複雜表格與版面 |
| 填寫 PDF 表單 | 讀取既有 AcroForm 的文字、勾選與單選選項；可平面化，唯讀與不支援欄位保留 |
| OCR 文字辨識 | 主包支援英文、繁中或日文印刷文字，可選 PP-OCRv6 或 GLM-OCR 獨立離線包辨識橫排手稿。可逐頁預覽、選取及複製辨識出的文字，並下載含可搜尋文字層的 PDF |
| HTML 轉 PDF | 本機安全 HTML 內容，使用固定列印樣式，轉為影像 PDF；不執行腳本或讀取外部資源 |
| 掃描轉 PDF | 即時翻書、影片選幀、遮擋核對、雙頁分割、連拍、相簿多選、紙邊偵測、固定邊界、曲邊攤平、UVDoc、去陰影、灰階及黑白濾鏡、多頁合併與轉交 OCR |
| Word 轉 PDF | DOCX；選擇輕量重排或 LibreOffice 完整引擎 |
| Excel 轉 PDF | XLSX 多工作表；選擇輕量儲存值表格或完整試算表引擎 |
| PowerPoint 轉 PDF | PPTX 投影片；選擇輕量基本物件或完整簡報引擎 |
| PDF 轉 Word | 重建段落、表格、圖片、顏色、分欄、標題與清單，指定來源頁面及順序 |
| PDF 轉 Excel | 重建表格的欄列、合併儲存格與框線，金額、百分比與日期存成數值，每個有文字的來源頁各建一張工作表 |
| PDF 轉 PowerPoint | 每個有文字的來源頁建立一張投影片，可分別移動與修改文字方塊 |
| 遮蔽並保留文字層 | 移除框內文字、圖像像素和圖形，保留可處理頁面的框外文字。無法逐字處理的頁面會轉成圖片 |
| 無損最佳化 PDF | 以 QPDF 重壓資料流及移除未用資源，可選快速網頁檢視 |
| 編輯文件資訊 | 修改標題、作者等欄位，指定移除欄位或清空 Info 和 XMP |
| 清除隱藏內容 | 可移除腳本、自動動作、附件、XFA、文件資訊、連結或註解。頁面文字仍須另行檢查 |
| 編輯書籤 | 以頁碼和標題建立多層書籤，或移除整份書籤 |
| PDF 附件 | 取出文件及頁面註解內的附件、加入一個檔案或移除附件。取出時只提供下載，不預覽附件。開啟前請先檢查來源 |
| N 合 1／小冊子 | 每面排 2、4、6、8、9 或 16 頁，也可依左裝訂或右裝訂重排成小冊子 |
| 調整頁面尺寸 | 改為 A3、A4、A5、Letter、Legal 或 Tabloid，選擇等比縮放或原尺寸置中 |
| 移除空白頁 | 三種靈敏度判定空白頁，列出刪除的原始頁碼供核對 |
| 轉成 PDF/A-2b | 嘗試修正字型、色彩設定與中繼資料，通過本機自檢才輸出。正式歸檔前仍須另做合規驗證 |

各功能的支援範圍與限制列在 [功能對照表](CAPABILITIES.md)。工具選項參考 [iLovePDF](https://www.ilovepdf.com/)。

一般單檔可指定輸出名稱，多檔可打包 ZIP。取出 PDF 附件時會保留可用的附件檔名，移除路徑並處理同名衝突。原始檔案不被覆寫。

頁碼從 1 開始，例如 `1-3,5,8`。分割自訂範圍使用分號，例如 `1-3;4-6;7`；未指定頁面不會輸出。重複、越界、倒置範圍會提示錯誤。擷取留白代表全部；刪除需要明確指定頁碼。

## 語言與所見即所得

頁首使用 Bricks4Agent Dropdown 切換繁體中文、English、日本語。工具名稱、表單及操作說明支援三語。瀏覽器原生選檔視窗沿用系統語言，部分引擎訊息、技術欄位及錯誤細節會保留原文。語言切換保留目前工具、檔案、表單值及已選取的浮水印圖片，不會翻譯使用者輸入的文件內容。

一般工具在檔案或設定變更後，會自動以實際 PDF 引擎建立新結果，再由 PDF.js 顯示。旋轉、排序、刪頁、擷取、紙張配置、浮水印與頁碼均會反映在「所見即所得」結果預覽。可切換結果檔與頁面；手機可按「查看即時結果」跳回預覽。

「來源頁面與操作」是原始文件的操作區，與上方實際結果預覽分開。確認輸出直接使用已預覽的同一份位元組資料；設定改變會取消舊工作並停用舊結果，不會重新生成另一份看似相同的文件。即時預覽以 300ms 防抖避免每個按鍵都重做工作；一般 PDF 處理的取消在步驟間生效。

密碼、修復、無損最佳化、清除隱藏內容、附件、移除空白頁和 PDF/A-2b 轉換須按確認才執行。解密後可預覽實際結果，加密後顯示保護狀態。文字／Markdown 顯示實際輸出文字。

## 小型離線 OCR

選取掃描 PDF，確認辨識語言後，按預覽區的「辨識並預覽文字」。畫面會顯示目前辨識的頁碼，完成後可逐頁選取、複製文字。從設定區按「查看即時結果」或「確認並產生結果」也能開啟同一份預覽。在下方結果區可下載含可搜尋文字層的 PDF。

採用 Tesseract.js 6.0.1、Tesseract.js-core 6.1.2 的 LSTM WASM，以及固定版本的 `tessdata_fast` 8-bit 模型；並非大型語言模型。全部模型與引擎隨 ZIP 提供，不依賴執行時 CDN。

| 資源 | 檔案大小（十進位 MB） |
| --- | ---: |
| 英文模型 gzip | 1.96 MB |
| 繁中模型 gzip | 1.66 MB |
| 日文模型 gzip | 1.52 MB |
| 單一核心 WASM | 2.87 MB |
| 核心載入器 | 約 0.125 MB |
| JS 入口及 Worker | 約 0.174 MB |

執行時只載入所選語言與瀏覽器適用的單一核心；ZIP 同時含 SIMD 與一般核心以支援不同裝置。解壓、頁面影像與辨識另需記憶體。清晰的印刷文字效果較佳；手寫、低解析度、斜拍、複雜版面與閱讀順序需自行校對。模型來源、原始／壓縮大小及 SHA-256 位於 `licenses/ocr.json`。

## Office 轉 PDF 的兩種模式

每種格式都有「輕量」及「完整」選項，按確認後才載入所選引擎。先檢視真正生成的 PDF，再儲存同一份結果。

| 模式 | 適用情況 | 載入與限制 |
| --- | --- | --- |
| 輕量 | 基本文字、表格、PNG／JPG、簡單投影片 | 直接讀取 OOXML，以既有 JSZip／pdf-lib 生成 PDF；沒有額外 UI 框架。會重新排版，複雜物件可能省略；Excel 使用儲存的公式結果，不重新計算；設為「符合一頁寬」的工作表照紙張、邊界、重複標題列、框線與頁首頁尾排版。隱藏的工作表、欄列、投影片與文字不會輸出，結果會列出略過的數量。 |
| 完整 | 希望保留更多 Office 排版、列印設定與圖表 | LibreOffice／ZetaJS 在本機瀏覽器執行。首次直接向 ZetaOffice 原供應商下載約 263 MB 資源，逐項驗證 SHA-256。快取成功且未清除時可離線重用；低記憶體裝置建議使用輕量模式。 |

完整模式沒有把文件上傳到 CDN；供應商只提供程式與靜態引擎。供應商目前提供 beta／付費服務，未承諾永久免費或可用性。原供應商的原生組建尚欠可驗證的完整 Qt 重新連結來源資料，因此 **ZIP 不重散布 soffice 原生執行檔**，改由選用該模式的瀏覽器直接向供應商取得。MIT 的 ZetaJS 包裝程式不能取代 LibreOffice、Qt 與其他依賴的授權；詳見授權清單。

完整模式需要 HTTPS／localhost 與跨來源隔離。隨附伺服器已設定 COOP／COEP；部署靜態空間可設定相同回應標頭。Service Worker 也會替受控回應加上隔離標頭；若初次開啟時尚未受控，先重新整理頁面，再選入文件。程式不會為此默默重新整理並丟棄已選文件。

完整模式在獨立 iframe 執行，需要的 eval／Qt 樣式例外限於該引擎頁，主工具箱 CSP 保持限制。文件巨集與外部連結更新停用；取消或結束會釋放該引擎實例。即使使用完整模式，缺少原文件字型或不同排版引擎仍可能與 Microsoft Office 有差異，請核對輸出預覽。

## PDF 轉可編輯 Office

在「Office 轉換」選擇 **PDF 轉 Word／Excel／PowerPoint**，加入 PDF。頁碼留白會處理全部，輸入 `3,1` 會依指定順序匯出。按下確認後，工具箱會在瀏覽器內建立 Office 檔並讀回內容，供你逐段、逐表或逐張檢查，再儲存同一份檔案。此方向所需的程式隨 ZIP 提供，可透過本機靜態服務離線執行。

- **DOCX** 適合要改寫文字的文件。換行的文字會接回同一段，編輯時自動接行。有框線、橫線或對齊明確的內容轉成 Word 表格，跨頁的段落與表格會接起來。圖片、向量圖形、文字顏色、底線和色塊保留。多欄成為 Word 分欄，標題、清單、頁首頁尾與頁碼使用 Word 的對應功能。這些結構由位置推算，沒有把握時保留為一般段落。複雜表格、文字疊圖與字型差異仍需校對。
- **XLSX** 適合報表與清單。有框線的表格保留合併儲存格、框線與底色，沒有框線的依文字位置分欄，並排的表格仍並排。金額、百分比與日期存成數值，可以直接加總或篩選。前面有 0 的編號、時間與民國日期維持文字。圖片與圖形不放進工作表，原始公式和圖表資料需另行建立。
- **PPTX** 適合沿用頁面上的文字位置。文字可逐框編輯。可分離的圖片和向量圖形合為背景，文字依背景對比選用黑色或白色。掃描頁與無法可靠分離文字的頁面採文字輸出。簡報使用統一投影片尺寸，混合紙張會等比縮放。

掃描文件可在「文字來源」選擇「無文字的頁面使用 OCR」，指定繁中、英文或日文。仍無法取得文字的頁面會列出頁碼並略過；若選取範圍全部沒有文字，介面會提示原因。OCR 輸出請校對人名與數字。瀏覽器預覽使用產出檔案的段落、儲存格與投影片物件，實際字型與分頁取決於開檔的 Office 軟體。

三個匯出器由工具箱實作，使用既有的 PDF.js 擷取文字及幾何位置、JSZip 封裝 Office Open XML，選用 OCR 時沿用 Tesseract.js。桌面 Office 和 Python 套件僅用於獨立測試。

此方向單份輸入上限為 64 MiB，一次最多選取 200 頁。超過上限時可先使用「分割 PDF」。文字密集或掃描解析度高的文件亦受裝置記憶體與處理上限影響。

## 密碼處理細節

- 加密採 QPDF 12.2.0 的 256-bit AES，使用標準 PDF 加密格式，並非只設定介面開關或檔名。
- 開啟密碼需要非空值並重複確認。管理密碼留白時會以 Web Crypto 產生隨機值；仍可用開啟密碼解除加密。
- 解密使用一次提供的原密碼，不含猜密碼或暴力破解。僅有權限限制、開啟密碼為空的 PDF，可留白原密碼解密。
- 密碼最多 127 個 UTF-8 位元組；中文通常每字 3 位元組。密碼不放入網址、設定或記錄；成功後清空密碼欄位。
- 每次運算使用獨立 Web Worker 與 WASM 虛擬檔案系統，完成、失敗或取消後終止 Worker。JavaScript 不保證對實體記憶體進行安全抹除。
- 其他編輯工具不直接修改加密 PDF；先解除加密，下載後重新選取結果即可使用。已加密檔案也請先解密再設定新密碼。

## B4A／Bricks4Agent 整合

固定使用 [Bricks4Agent `4bedb0b9cd8443a9666b8565d7e87f34af1d1be8`](https://github.com/forself/Bricks4Agent/commit/4bedb0b9cd8443a9666b8565d7e87f34af1d1be8)。先在元件庫完成變更、測試、提交，再由 `scripts/vendor-bricks.mjs` 匯入。快照保留 767 個實體檔，排除 112 個未使用的地圖及圖示素材。沒有本機程式碼補丁。版本、內容摘要和排除清單見 [b4a.lock.json](b4a.lock.json) 與 [整合文件](BRICKS4AGENT.md)。

- [介面整合](js/bricks-ui.js) 從官方 `ui_components/index.js` 載入公開元件，管理建立、掛載、語言切換及卸載。啟動進度另從 `common/Progress/index.js` 預先打包，以便其他資源還在載入時顯示進度。
- [工具定義](js/tool-config.js) 描述工具及欄位。HTML 中的 `b4a-slot` 是掛載位置，實際的按鈕、選檔和對話框由元件建立。檔案權限和原生選色視窗沿用瀏覽器行為。
- [主題](lib/ui_components/theme.css) 和 BasicButton 公開樣式提供外觀。應用 CSS 負責響應式排列及互動狀態。PDF 內容的顏色、字型、框選座標、縮放比例與文件預覽由文件引擎和編輯器處理。
- `npm run verify:ui` 核對鎖定版本、元件來源、掛載位置、樣式與反例。測試及打包也會自動執行。瀏覽器驗證會在各工具輸入及產出後核對畫面和真實元件實例，並比對預覽及下載結果。詳見 [測試方式](VALIDATION.md)。

## 專案結構與開發

```text
index.html                  首頁與共用工作區
api/                        瀏覽器 API、工具目錄與處理頁
mcp/                        本機 stdio 轉接器與用戶端設定
portable/                   直接從檔案啟動的瀏覽器程式與引擎資源
start.cmd                   Windows 選用的本機 HTTP 服務啟動器
release-manifest.json       自行打包所用的檔案大小與 SHA-256
downloads/                  靜態站台提供的 ZIP 與校驗檔（解壓版可自行重建）
css/app.css                 響應式介面
css/editor.css              結果預覽與多語系響應式版面
js/app.js                   選檔、預覽、工具設定、結果下載
js/pdf-tools.js             PDF 與圖片處理引擎
js/pdf-security.js          加解密工作派送與取消
js/security-worker.js       QPDF WASM Worker
js/bricks-ui.js             Bricks4Agent 元件與生命週期整合
js/tool-config.js           工具／欄位宣告
js/i18n/catalogs.js         三語元件與表單字典
js/app-copy.js              三語工作區字典
lib/                        Bricks4Agent 元件庫與來源快照
vendor/                     本機程式庫、PDF.js Worker／CMap／WASM、授權
fonts/                      Noto Sans TC 與 OFL 授權
scripts/                    靜態服務、依賴更新及交付打包
tests/                      自動測試與自行產生的範例檔案
BRICKS4AGENT.md              B4A 來源、整合與快照說明
```

開發環境重建：`npm ci` 後執行 `npm run vendor` 及 `npm run vendor:ocr`；元件快照依 `BRICKS4AGENT.md` 的固定來源重建。安裝／重建需要網路，日常使用不需要。依賴版本固定於 package-lock.json；重建授權資源後須經檢查並更新授權雜湊清單，打包會拒絕未核對的變更。

## 驗證

- `npm test` 會先執行介面稽核，再檢查 PDF 輸出與三語字典。
- `npm run test:documents` 讀回遮蔽與文件處理的輸出，另測 QPDF 工作程序。`npm run test:tiers` 核對預設部署、各層工具目錄、API 和 MCP 的限制。
- `npm run test:controls` 用瀏覽器直接開啟本機檔案，逐項測試 41 項工具。可用 `node tests/file-ui.mjs --root 解壓目錄` 測試解壓版，或用 `node tests/file-ui.mjs --url https://forself.github.io/Pdf4Agent/` 測試靜態網站。
- `npm run test:ui` 測試桌面及手機版面。另有 `npm run test:privacy`、`npm run test:api`、`npm run test:mcp` 及 `npm run test:distribution`。詳見[驗證紀錄](VALIDATION.md)。

執行 `node scripts/package.mjs` 可重建包含 Bricks4Agent 快照的 `dist/Pdf4Agent.zip`。

## 限制與處理方式

- 單檔 100 MB、清單合計 200 MB，圖片最多 4800 萬像素；手機實際承載量依記憶體而異。PDF 轉圖片使用逐頁渲染及像素上限，不保證超大文件成功。
- 取消一般處理在每頁／步驟之間生效；加解密可直接終止 Worker。PDF 解析或寫出期間可能要稍候。
- 實際結果預覽會套用編輯；來源縮圖保留原始頁面，避免混淆頁碼。預覽不是任意編輯原有段落的文字編輯器。
- 合併、擷取與重排採頁面複製，互動表單、書籤、標記結構等文件級資訊不保證保留。修改可能使數位簽章失效。
- 圖片浮水印與編輯色塊為可見標記。需移除敏感內容時使用「永久遮蔽」並逐頁檢查。要修改原文可先轉成可編輯的 Office 文件。
- 一般工具離開後會釋放目前工作。文件翻譯可選擇保留本機復原副本。
- 結果透過瀏覽器下載，請查看下載清單確認檔案已儲存。

## 開源來源與授權

本專案參考 [PDF 合併器](https://pdfcombine.yay.boo/) 的本機處理概念，重新實作介面與工作流程，未載入該站的外部腳本。

隨附 [pdf-lib](https://pdf-lib.js.org/) 1.17.1（MIT）、[@pdf-lib/fontkit](https://github.com/Hopding/fontkit) 1.1.1（MIT）、[PDF.js](https://mozilla.github.io/pdf.js/) 5.4.624（Apache-2.0）、[JSZip](https://stuk.github.io/jszip/) 3.10.1（MIT／GPL 雙重授權，採 MIT）、[@neslinesli93/qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) 0.3.1（ISC）及 [QPDF](https://qpdf.readthedocs.io/) 12.2.0（Apache-2.0），授權與通知位於 `vendor/licenses/`。Noto Sans TC 字型依 SIL OFL 發行，授權位於 `fonts/OFL.txt`。
