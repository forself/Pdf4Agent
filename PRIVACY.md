# 隱私與執行環境 / Privacy and environment

## 繁體中文

### 網站離線快取與內容變動

瀏覽器可能收到防護程式、外掛或網路設備改寫的 HTML。看見額外指令碼時，先別在目前頁面選取私人文件。網站快取成功只代表相關資源可供之後載入，不證明目前開啟的頁面或整套執行環境可信。若有疑慮，請用經核對的 ZIP，斷網後從本機開啟並使用敏感文件模式。

安裝快取時，網站會核對首頁內容。遇到同一網址回傳完整的 HTML，重新取得仍不符合發行摘要時，服務工作者只會採用建置時保存的原始位元組。首頁副本隨服務工作者發行，API、Office 與授權頁面另有按需讀取的資料檔。副本必須同時符合工作者內的固定 SHA-256 和同版資源清單。已快取的 HTML 在每次回傳前也會核對。改寫過的內容不會成為新的信任基準。

這項核對依賴原發行程式本身可信。如果整個網站、服務工作者與基準一起被替換，摘要無法證明來源。應用程式不會辨認安裝了哪家防護軟體，不會將頁面差異、憑證、文件或網址傳送給我們。網站不會自動信任陌生指令碼或要求關閉安全軟體。

透視鏡在需要時於本機渲染當頁原稿。品質檢查只在瀏覽器內對照原文、譯文、辨識分數與版面座標。縮圖和提示只供預覽，OCR 核對狀態可隨專案儲存。畫面可能顯示未遮蓋的原稿，分享螢幕前請留意。

翻譯預覽的「框選 OCR」及「重新 OCR」會在瀏覽器內從原始 PDF 取出選定區域。辨識與翻譯在裝置上執行。返回編輯頁時保留復原紀錄，關閉翻譯視窗會捨棄尚未儲存的工作。手動覆蓋的原始影像或文字可能仍可從下載的 PDF 取出，請勿用於遮密。

在網站或解壓後的 `index.html` 開啟「隱私檢查」。面板分開列出使用方式、瀏覽器的連線提示、非預期指令碼與請求。頁面不會為了測試連線而向外部網站發送探測請求。離線快取就緒只表示有一份靜態資源副本。

「掃描轉 PDF」的「連拍」及「即時翻書掃描」只在按下後要求視訊權限，不要求麥克風。完成、取消、分頁隱藏或敏感模式鎖定時，程式停止相機串流。切換分頁會捨棄未加入的連拍照片，即時翻書則保留已取得的候選書頁供核對。取消、離開頁面或敏感模式鎖定時釋放待選畫面與影片網址。即時掃描不儲存整段錄影。匯入影片透過本機 Blob 網址在瀏覽器解碼，不會讀取音軌作辨識。手掌檢查由使用者啟動，權重隨離線包提供。網站版可能從同站載入靜態程式與權重。系統相機或相簿本身可能另外保存或同步照片，請先檢查裝置設定。自動找紙邊使用隨附權重，網頁不會傳送照片給模型供應者。

**Camera privacy.** Multi-shot and live book scanning request video without audio only on user action. Finishing, cancelling, hiding the tab or locking sensitive mode stops the camera. Hiding the tab discards pending Multi-shot photos and retains captured book views for review. Cancelling, leaving the page or locking the sensitive session releases pending views and video URLs. Live scanning does not save a recording. Imported videos are decoded from local blob URLs. Palm checks run locally on request. The website may load static model resources from the same site. Native camera and photo gallery software can keep or sync their own copies. Edge detection uses the bundled model locally.

掃描邊界、手動曲邊與 UVDoc 攤平結果保留於工作階段的記憶體，不會寫入個人詞庫或將照片附加到模型 ZIP。清空掃描頁面或離開工具會釋放模型參照與工作執行緒。敏感模式請在斷網前備妥選用模型包。載入本機 ZIP 會先比對 SHA-256，沒有網路備援。

**Page flattening.** Boundary templates and UVDoc results live in memory. Clearing the scan or leaving the tool releases the local model and its worker. Prepare the optional pack before disconnecting. The browser verifies its digest and has no network fallback.

### 翻譯

**專案與復原副本（v1.20.0）**　兩者都可能包含完整原始 PDF、草稿、OCR 原文與校對結果、英文中介譯文、兩種版面與位置、最近 20 筆預覽復原紀錄及所有語言方向的專案詞庫。「清除內容」或載入另一份 PDF 會保留詞庫，開啟另一份專案則會取代文件與詞庫。這些內容不會自動加入個人 OCR 詞庫。

**密碼保護**　未設定密碼時，下載的 `.p4a` 與復原副本均未加密。設定或變更密碼會更新目前的復原副本，請再按「儲存 .p4a」下載新版。若變更失敗，先前未加密的副本可能仍在。解除密碼會停止自動儲存並刪除目前的復原副本。先前下載的檔案不會改變，另行匯出的 PDF、文字與詞庫 JSON 也不受專案密碼保護。

程式透過 Web Crypto 在裝置上加解密。每次設定密碼時以 16 位元組隨機鹽值執行 PBKDF2-HMAC-SHA-256 共 600,000 次迭代。每次加密使用 AES-256-GCM、新的 12 位元組隨機初始向量與 128 位元驗證標籤。程式不儲存密碼，衍生金鑰只留在工作階段記憶體。**忘記密碼無法找回。**

**自動儲存與復原**　一般模式下，須為目前專案勾選「自動儲存」才會在瀏覽器 IndexedDB 留下復原副本。副本識別碼、更新時間與加密狀態未加密。意外關閉後，請以同一瀏覽器及使用者設定檔，從相同網站來源與目錄或原本的解壓資料夾開啟「文件翻譯」→「復原專案」。復原後會繼續自動儲存。關閉視窗不會刪除副本，可取消勾選或從清單刪除。瀏覽器清理儲存空間可能移除副本，意外中斷也可能遺失最近修改，重要工作請另存 `.p4a`。

**敏感文件模式**停用自動儲存，不會列出、讀取、寫入或刪除一般模式的復原副本。仍可手動開啟及儲存加密的 `.p4a`。

一般模式的翻譯包下載連結會開啟 GitHub。敏感模式請先備妥翻譯 ZIP，再斷網開啟主程式。選檔後只在裝置上校驗模型、取得 PDF 文字、辨識和翻譯。關閉翻譯視窗會取消作業並清空欄位。剪貼簿、已下載的檔案及原先的 OCR 工具內容仍由使用者管理。JSON 含原文和可用的英文中介文字，分享前請檢查。檔案匯出到可能同步的目錄時，請留意系統的同步設定。

「保留 PDF 原版面」會在記憶體保留原檔，方便切換版面與重做預覽。掃描頁的原始影像、未替換文字和其他 PDF 物件仍可能包含原文。此功能不適用於去識別化或遮蔽機密資料。

### 檢查程式

- 網站版按「驗證核心檔案」，以 SHA-256 比對同站或瀏覽器快取中的核心程式、樣式、主頁和快取服務程式。可能下載靜態檔案。為保留按需載入，這項檢查略過選用 OCR、Office 引擎與本機專用檔案。
- 本機版按「選擇資料夾並驗證」，選擇解壓後直接含有 `index.html` 的資料夾。瀏覽器可能用「上傳」說明資料夾授權，應用程式只在本機讀取清單中的檔案。請將私人文件另存。這項檢查包括本機程式包，核對的是所選副本。瀏覽器無法確認所選副本與使用中的資料夾是同一個。
- 缺檔、不符或無法讀取時，暫緩處理敏感資料。先檢查資料夾版本、快取及防護軟體。必要時從可信來源重新下載。在 Windows 可使用 `Get-FileHash .\Pdf4Agent.zip -Algorithm SHA256` 與獨立取得的發行校驗碼比對。
- 本頁使用隨版提供的雜湊表。這項檢查無法驗證雜湊表自身、執行中記憶體、未列入的額外檔案、第三方安裝程式或整個發行來源。外掛手寫模型由原本的載入程序另行驗證。

### 處理敏感文件

1. 下載離線 ZIP 並解壓。預先準備選用的手寫模型 ZIP。先儲存現有工作。中斷電腦的網路連線，直接開啟解壓資料夾內的 `index.html`。選「隱私檢查」，建議先核對資料夾。
2. 按「啟用並重新載入」。確認畫面顯示「敏感文件模式」及「已離線」，再選取私人文件。瀏覽器回報連線中、監測無法使用或偵測到異常時，無法由面板啟用。模式只適用於本機檔案入口，網站快取、API 和 MCP 各有自己的執行環境。切換會建立全新頁面，驗證結果也會重設。
3. 原有本機傳輸限制會保留，另限制頁框和背景工作程式，停用外部導覽、個人詞庫的讀寫與學習、含詞庫的資料包、模型下載連結與首頁自我打包。支援本機模型、內建校正、批次流程與主動下載結果。頁面要求瀏覽器停用拼字檢查和自動填寫，瀏覽器仍可能自行決定。語言與主題偏好仍可保留。
4. 恢復連線會遮蔽工作區並鎖定操作。重新斷網即可繼續。本機已開始的運算可能在背景完成。偵測到非預期活動或完整性不符時，鎖定會持續至結束模式。關閉模式會重新載入頁面並捨棄未儲存工作。這不會安全抹除記憶體、瀏覽紀錄、暫存、下載或雲端同步副本。敏感結果請存放在受控資料夾。

### 警示的意義

觀察範圍包括頁面中的指令碼標籤與異動、資源時間紀錄、瀏覽器內容安全原則事件及常見請求介面。依據發行檔案路徑與已知的版本參數判定。相同來源的不明路徑也會提示。記錄包括攔截的嘗試，同一請求可能產生多個訊號。監測器只在目前頁面記憶體保留最近 48 筆的時間、事件類別與技術代號。重新載入即清除。

例如 `source` 代表非預期指令碼來源、`inline` 代表內嵌指令碼、`policy` 表示觸發瀏覽器限制、`fetch` 表示觀察到非預期的請求呼叫。警示可能來自保護軟體或瀏覽器擴充功能，不能據以認定有文件外傳。

頁面無法觀察全部擴充功能、系統層流量、較早執行的程式、其他分頁、隔離框架和背景程序內部活動。本機為 PDF.js 與 OCR 保留 Blob 工作程式和模組匯入。連線狀態依照瀏覽器提示，無法證明實體網路確實關閉。涉及高敏感度資料時，請在可信裝置上實際斷網，避免雲端同步路徑。

## English

### Browser cache and changed HTML

Security products, extensions or network equipment can change HTML. If the page reports additional scripts, avoid opening private files in that tab. A successfully installed cache does not attest to the running page. For sensitive files, verify the ZIP, disconnect and use sensitive mode locally.

When a complete HTML response at the expected address still differs after a fresh request, the worker can use the exact original bytes supplied at build time. The entry copy is included in the worker. Secondary API, Office and license pages have a separate on-demand archive. Both the worker's SHA-256 pins and the current manifest must agree. Cached HTML is checked again before use. A page with extra code never becomes the reference.

These checks assume a trustworthy original release. They cannot authenticate a site where the worker and pins have also been replaced. The app does not identify installed security products or report page differences, certificates, documents or URLs to us. No security product needs to be disabled.

The lens renders the current original page locally on demand. Quality checks compare source text, translations, OCR scores and positions in the browser. Thumbnails and warnings are for preview only. OCR confirmations can be saved with the project. Consider what the lens reveals before sharing your screen.

Region OCR reads the selected area of the original PDF in the browser. OCR and translation run locally. Undo history survives leaving the preview. Closing the dialog discards unsaved work. Original images or text beneath a manual overlay may remain recoverable in the downloaded PDF. Do not use these tools for redaction.

Open **Privacy check** in the website or extracted `index.html`. The panel distinguishes the app source, browser network hint, unexpected scripts and unexpected requests. It sends no connectivity probes. An installed offline cache indicates available assets only.

### Translation

**Projects and recovery copies (v1.20.0)** can contain the complete original PDF, drafts, raw and corrected OCR, intermediate English, both layouts, positioning, up to 20 preview undo steps and the project library for all languages. Clearing the document or loading another PDF retains the library. Opening another project replaces both. The app does not automatically add this content to the personal OCR dictionary.

**Password protection.** Without a password, both the downloaded `.p4a` and its recovery copy are unencrypted. Setting or changing the password updates the current recovery copy. Use **Save .p4a** to download a new file. If the change fails, an earlier unencrypted copy may remain. Removing protection disables autosave and deletes the current recovery copy. Previous downloads stay unchanged. Separate PDF, text and library JSON exports are outside this protection.

The app uses Web Crypto locally. Setting a password generates a random 16-byte salt for PBKDF2-HMAC-SHA-256 with 600,000 iterations. Each AES-256-GCM encryption uses a fresh random 12-byte IV and a 128-bit authentication tag. The app does not store the password. The derived key stays in session memory. **Lost passwords cannot be recovered.**

**Autosave and recovery.** In normal mode, opt in with **Autosave** for the current project to keep a recovery copy in the browser's IndexedDB. The copy ID, update time and encryption status remain unencrypted. After an unexpected closure, reopen the app with the same browser profile and website origin and directory, or the original extracted folder. Open the translation tool and select **Recover projects**. Restoring resumes autosave. Copies survive closing the dialog. Uncheck **Autosave** or delete a copy from the list to remove it. Browser cleanup can remove copies and an interruption may lose recent edits. Download a separate `.p4a` for important work.

**Sensitive document mode** disables autosave and never lists, reads, writes or deletes recovery copies. You can still open and save encrypted `.p4a` files manually.

The standard download link opens GitHub. Prepare the translation ZIP before entering sensitive mode. File verification, text extraction, OCR and translation run locally. Closing the dialog cancels the job and clears its fields. It does not clear an existing OCR preview, clipboard, exported files or operating system sync folders. JSON always includes the original text and any intermediate English. Check its contents before sharing.

Keep PDF layout retains the source in memory while the dialog is open. Source images, unchanged text and other PDF objects may still disclose original information. Use a separate redaction process for confidential material.

### Verify the app

On the website, **Verify core files** compares the same-site or cached core scripts, styles, entry HTML and service worker with bundled SHA-256 hashes. It may retrieve static assets. Optional OCR and Office engines and portable-only bundles are excluded on the web to preserve lazy loading.

For local files, **Verify folder** asks for the extracted directory containing `index.html`. A browser may call this an upload. The checker reads only listed assets locally, including the portable bundles. Keep personal files separate. Results cover the selected copy. The browser cannot establish that it matches the running directory. Resolve missing or mismatched files before using sensitive documents. Check your version, cache and security software or download a fresh copy. For an independent check compare `Get-FileHash .\Pdf4Agent.zip -Algorithm SHA256` with a trusted release checksum.

The bundled baseline cannot authenticate itself, running memory, unlisted files or the distributor. Optional handwriting ZIPs are checked separately by their loaders.

### Sensitive document mode

1. Download and extract the offline ZIP. Prepare optional model ZIPs first. Save current work, disconnect from the network and open the extracted `index.html`. Verify the folder if possible.
2. In **Privacy check**, choose **Enable and reload**. Confirm **Sensitive document mode** and **Offline** before selecting files. The panel requires an offline browser hint, available monitoring and no active alerts. This mode is specific to the file entry. A cached website, the API and MCP run separately. Switching creates a fresh page and resets verification results.
3. Local connection restrictions remain in effect with tighter frame and worker policies. External links, personal dictionary reads, writes and teaching, dictionary profile imports, model download links and repackaging are disabled. Local models, built-in correction, workflows and explicit downloads remain available. The app asks the browser to disable spell checking and autofill. The browser controls these features. Theme and language preferences remain enabled.
4. Reconnecting masks the workspace and locks interaction until the browser reports offline again. Existing local computations may finish. Unexpected activity or a failed integrity check keeps the workspace locked until exit. Exiting reloads the page and discards unsaved work. This cannot securely erase memory, history, temporary files, downloads or synced copies. Use a controlled, unsynced directory for sensitive output.

### Interpreting alerts

The page observes script elements and changes, resource timing, content security policy events and common browser request APIs. The rules check shipped paths and known version parameters, including same-origin requests. Blocked attempts can appear and one attempt can generate multiple signals. Only the last 48 event times, types and technical codes are held in tab memory. Reloading clears them. Examples include `source` for unexpected script locations, `inline` for embedded scripts, `policy` for a policy violation and `fetch` for a request API call. Alerts can result from security software or extensions. They do not establish that data was sent.

Coverage excludes activity outside this page's visibility, including some extensions, OS traffic, earlier code, other tabs, isolated frames and worker internals. Local PDF.js and OCR need blob workers and module imports. Browser connectivity hints cannot establish actual disconnection. Physically disconnect a trusted device for sensitive work and avoid synced folders.

### 本機知識庫 / Local library

使用者確認後，知識庫以 IndexedDB 保存原檔、名稱、逐頁文字及規則。搜尋索引在記憶體中建立。同一瀏覽器來源內的其他網頁可能存取資料，檔案網址的儲存隔離取決於瀏覽器。清除網站資料、切換瀏覽器或儲存配額不足可能導致資料無法取回。備份含原始檔，密碼只加密匯出檔。主程式的敏感模式不載入引擎、開啟知識庫或交換詞條。已開啟的一般分頁不會自動切換。

The library stores original files, names, page text and approved corrections in plaintext IndexedDB after consent. Search indexes are built in memory. Same-origin pages may share storage. File URL handling varies. Back up before clearing browser data. An optional password encrypts only the exported backup. Sensitive sessions block library access but cannot change another tab's mode.

### 文件問答與連線 / Document Q&A and connections

分類、相似度與原文檢索在瀏覽器處理。預設離線模式下，使用者點擊下載才會前往 GitHub，模型不會隨首頁載入或自動加入網站快取。手動選檔後，知識庫逐塊核對模型包，再由本機工作執行緒執行。問答紀錄與模型不會加入知識庫備份。請按卸載或關閉分頁來釋放模型。

若選擇本機 Ollama 或 LM Studio，需信任電腦上執行的服務及其設定。「本機」只描述瀏覽器連到本機位址，無法保證該服務是否記錄、轉送或同步內容。選擇雲端或混合模式時，使用者確認的問題、提示及節錄內容會經本機轉接程式送往所選供應商，可能包含個人資料、機密或足以識別文件的內容。請細讀確認畫面，留意費用與資料保留規則。若不同意請取消。先前已送出的內容無法由工具箱撤回。

[連線指南](knowledge/models/CONNECT.md)說明啟動方式及金鑰設定。請勿在瀏覽器、文件、快取或 ZIP 中放置 API 金鑰。敏感文件模式封鎖知識庫入口與交換操作。知識庫自身的敏感模式禁止連線。模式範圍限於當前分頁，請關閉其他一般分頁。

Classification and retrieval run in the browser. The default offline mode fetches no model automatically. Selecting the download link opens GitHub. The app verifies a manually supplied ZIP before running its worker. Release loaded models using the unload action or close the tab.

An optional local endpoint is another process on your computer. Review its logging and forwarding settings. In cloud and hybrid modes, the selected provider receives the confirmed prompt, question and excerpts via the local relay. These may contain sensitive details. Inspect the destination, exact request and service terms before approving. Cancelling prevents a pending transfer. It cannot recall a request already sent. Keep API keys in the relay environment, away from documents and distributed files. See the [connection guide](knowledge/models/CONNECT.md). Sensitive mode blocks the library entry in the toolbox, and the library’s own sensitive session blocks service calls. Other tabs keep their own state.
