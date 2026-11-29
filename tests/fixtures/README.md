# 本機選檔驗證素材

- `sample-three-pages.pdf`：3 頁，標記 A1／A2／A3，各頁尺寸與旋轉角度不同。
- `sample-two-pages.pdf`：2 頁，標記 B1／B2。
- `sample.png`：640×400 PNG，包含透明區域。
- `sample.jpg`：640×400 JPG，包含色塊與方向文字。
- `broken.pdf`：故意損壞的 PDF，用於確認錯誤提示及既有工作保留。
- `owner-only.pdf`：AES-256 加密但開啟密碼為空字串的 3 頁 PDF，擁有者密碼為公開測試值 `fixture-owner-only`。

全部是自行產生的測試素材，沒有個人文件。PDF 可用 `node tests/create-fixtures.cjs` 重建；圖片為 Pillow 產生的固定色塊。

`node tests/create-security-fixture.cjs` 可重新建立 `owner-only.pdf`（密文因隨機值而異）。

進階功能素材皆為自行產生的固定內容：

- `advanced-source.pdf`／`advanced-changed.pdf`：含標題、機密文字、頁尾與色塊，後者增加紅色色塊供差異比對。
- `advanced-missing-eof.pdf`：缺少結尾 `%%EOF`，以實際 QPDF 重寫後恢復，並保留原始頁面內容。
- `advanced-bad-xref.pdf`：錯誤的 `startxref` 指標。實測目前 QPDF WASM 無法恢復，作為應明確拒絕而不能偽稱修復的負面素材。
- `advanced-form.pdf`：文字欄位 `FullName`、勾選欄位 `Accepted`、下拉欄位 `Department`，另含平面化後仍應保留的一般連結註解。
- `advanced-ocr.png`／`advanced-scan.pdf`：清晰英文圖片與沒有文字層的 PDF，供實際 OCR 辨識驗證。
- `advanced-signature.png`：透明背景的原創藍色筆劃，供可見簽名測試；不是憑證數位簽章。
- `advanced-local.html`：一般本機 HTML；`advanced-hostile.html`：另外含應被剝除的腳本、事件屬性、外部圖片，供安全轉換驗證。

依序執行 `python tests/create-advanced-images.py`、`node tests/create-advanced-fixtures.cjs` 可重建。圖片產生器需要 Pillow 與 Arial Bold 或 DejaVu Sans Bold 字型；一般執行網站不需要 Python。

`python tests/create-office-fixtures.py` 產生三份原創 Office 素材（需要 python-pptx；DOCX／XLSX 為標準 ZIP/XML）：

- `office-sample.docx`：2 頁 A4，含明確分頁、繁體中文、表格與本機 PNG。
- `office-sample.xlsx`：2 份工作表，含共用字串、內嵌字串、數字、公式快取值 126，以及橫向／直向列印設定。
- `office-sample.pptx`：2 張 16:9 投影片，含繁體中文、文字、定位藍色矩形與本機 PNG。

這些是真正的 OOXML 檔案，沒有巨集、外部資料連結或私人文件；用於比較輕量與完整兩種模式的實際輸出。
