# 模型連線與確認 / Model connections and approval

## 使用方式

**離線功能不需要額外程式。** 解壓主程式，直接開啟 index.html。預設使用「瀏覽器離線」。需要模型時，載入已下載的模型 ZIP。即使沒有安裝伺服器，也可以使用原有的本機功能。

| 問答方式 | 如何處理 |
|---|---|
| 瀏覽器離線 | 使用分頁內的原文檢索與選配模型。無須連線。 |
| 本機伺服器 | 由這台電腦的 Ollama 或 LM Studio 回答。可用配對中繼或直接連線。 |
| 雲端 API | 知識庫先在本機選出相關原文，不使用額外語意模型。經確認後，由中繼程式送往指定供應商。 |
| 混合模式 | 本機檢索可加上已載入的向量和重排模型，雲端只接收你確認的請求。未載入檢索模型時使用內建檢索。 |

在 Knowledge4Agent 或 Pdf4Agent 開啟「文件問答」。選擇問答方式、服務及模型代號。可限制引文段落數量，建議先選一段。找不到原文時不會送出。在 Model4Agent 的試跑區，留空原文可只傳問題。混合試跑會在本機挑選至多兩段。

### 選用本機中繼

1. 在使用者的電腦安裝 Node.js 22 或更新版。只有選用中繼才需要 Node.js。無須 npm 套件。
2. 如使用商用模型，先在自己的終端機環境設定對應的環境變數，僅提供需要的金鑰。請勿將金鑰寫入網頁、ZIP、網址、原始碼、截圖或對話。金鑰適用範圍與費用由服務商及帳戶決定。
3. 從**解壓的資料夾**開啟終端機，依主程式選用以下一個指令。請保留同一資料夾內的 providers.js。
   - Model4Agent 用 `node relay.mjs`
   - Knowledge4Agent 用 `node models/relay.mjs`
   - Pdf4Agent 用 `node knowledge/models/relay.mjs`
4. 保持終端機開啟。將這次啟動產生的 32 位配對碼填入可信任頁面的「本次配對碼」。瀏覽器若詢問是否存取本機網路，請先核對網址和程式來源。配對碼能使用已配置的服務，請妥善保管。不要將配對碼傳給他人。
5. 填入模型代號或使用選單。每次都要核對「確認本次傳送」中的服務、模型、地址及完整 JSON 內容，按「確認並送出」才會傳送。取消後可以改寫問題或縮小查詢範圍。停止已送出的請求無法收回內容，也可能產生費用。
6. 使用完畢請關閉問答並在終端機按 Ctrl+C 停止中繼。重新啟動會產生新的配對碼。不會保留對話、問題或伺服器日誌。

### 服務及模型

| 服務 | 連線與設定 |
|---|---|
| [Ollama](https://docs.ollama.com/api/chat) | 127.0.0.1:11434。先安裝本機對話模型。清單來自 /api/tags。請使用完整模型代號。 |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/chat-completions) | 127.0.0.1:1234。啟動本機伺服器，先下載對話模型。若啟用驗證，在中繼端設定 LM_API_TOKEN。 |
| [OpenAI](https://platform.openai.com/docs/api-reference/chat/create) | OPENAI_API_KEY，使用 Chat Completions。 |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | ANTHROPIC_API_KEY，使用 Messages。 |
| [Google Gemini](https://ai.google.dev/gemini-api/docs/openai) | GEMINI_API_KEY，使用 OpenAI 相容介面。 |
| [DeepSeek](https://api-docs.deepseek.com/) | DEEPSEEK_API_KEY，使用 Chat Completions。 |

「讀取本機模型」只查詢該服務的清單。送至本機伺服器之前會再檢查代號是否存在，排除列為遠端或雲端的 Ollama 模型。請使用可信任的本機服務，確認伺服器本身沒有轉送或自動下載設定。清單可能也包含無法問答的向量模型。商用服務提供手動可改的模型範例，不會自動查詢帳戶。模型必須支援文字對話及對應參數。若模型不可用、達到限額或連線中斷，不會自動重試、換模型或改送其他供應商。

「直接連線」只適用於不需要金鑰且允許目前網頁來源的本機服務。直接開啟檔案時網頁來源可能是 null。遇到跨來源限制時可使用本機中繼，不必停用瀏覽器防護。請勿為了相容而對整個網路開放服務。行動裝置的 127.0.0.1 指向手機自己。

### 隱私範圍

- 敏感模式禁止載入連線設定、查詢伺服器清單和傳送問答。可從 index.html#private 開始工作。處理機密文件前先啟用敏感模式，並確認瀏覽器及擴充程式可信。已送出的內容無法撤回。
- 中繼只監聽 127.0.0.1:17431，限制來源為本機檔案的 null、localhost、127.0.0.1 及 https://forself.github.io 。所有實際呼叫還需要本次配對碼。中繼只接受固定的服務及路徑，不跟隨重新導向。請只在自己控制的電腦及可信任頁面使用，配對碼有效期間具有使用中繼的權限。
- 每次最多傳送一條使用者訊息與可選的系統指令。模型、輸出限制、引用段落、提示文字均在確認視窗內顯示，配對碼與 API 金鑰不出現在預覽內容中。原始檔、歷史訊息及向量不另行附加。原文片段本身仍可能含有個資。外部服務有各自的費用、資料處理與保留政策。

## English

The default browser-only mode needs no server, account or Node.js. For optional local inference, use the Ollama or LM Studio loopback endpoints above. Direct access requires a compatible origin policy and no authorization token. The paired relay is recommended for file URLs. Cloud mode combines local text selection and a cloud answer. Hybrid mode can add on-device embeddings and reranking before cloud generation.

For the optional relay, set only the required environment variables listed above, then use Node.js 22+ to run the indicated relay.mjs from the extracted archive. No npm packages are needed. Keep the relay open and enter the temporary pairing code on a trusted page. Never enter your provider key in a browser. Stop the relay with Ctrl+C. Protect the pairing code as a capability to use the configured accounts.

Review the complete request, model and destination before each send. Cancel to revise the input. The connector does not send conversation history, attachments or embeddings. Local model discovery is a separate manual action without any document content. Sensitive mode disables the connector. Cancellation after sending cannot retract a request. Providers may charge for usage or retain inputs. Verify the service settings and the original documents before relying on an answer.
