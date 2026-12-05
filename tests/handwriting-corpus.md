# 繁中手寫的控制實驗 / Traditional Chinese handwriting study

## 測資與出處

八份文件來自香港觀塘區議會的 2020 年議員公開利益登記冊。每份文件對應不同的填報人，筆跡、筆壓、字距及原始掃描解析度各異。文件來源可核對填報人的身分，實際執筆者沒有另外驗證。原稿以香港繁體中文為主，包含職稱、行業及公開團體名稱。[官方登記冊](https://www.districtcouncils.gov.hk/kt/tc_chi/records/reg_interests.php?dc=6)

本次新增 17 個連續裁切區域，共 31 行、170 個參考字元。七個區域含兩至五個相鄰手寫行，十個區域含單行。保留原表格的格線、背景、傾斜和行距，每個裁區四周另加 8 點白邊。頁面保留來源 PDF 的實際點數尺寸。原始掃描約 200 或 400 dpi，建立測資時統一以 288 dpi 取樣。較低解析度的原稿經放大仍受原有細節限制。這些裁區不代表整頁表格、自由書寫的日記或臺灣各地的筆跡。

| 分組 | 公開填報人 | 裁區 | 行 | 參考字元 |
| --- | --- | ---: | ---: | ---: |
| 開發 | 陳耀雄、符碧珍、張培剛、顏汶羽 | 7 | 14 | 89 |
| 保留 | 許有為、柯創盛、譚肇卓、龐智笙 | 10 | 17 | 81 |

所選原稿欄位含可人工辨讀的橫排繁中手寫。填報人分組於執行模型前確定。同一填報人的裁區均在同一組。許有為及龐智笙的欄位含難以確證的前綴，僅採用可確認的職務或公司名稱片段。參考文字與裁切邊界由對照原圖取得。部分組織名稱及職位可另由同期的區議會文件交叉核對。[核對組織名稱與職位](https://www.districtcouncils.gov.hk/kt/doc/2016_2019/tc/committee_meetings_minutes/CRSC/CRSC_16m_minutes_TC.pdf) · [逐頁來源、SHA-256、人工轉錄與行框](handwriting-corpus.json)

發行檔收錄裁區座標、檔案雜湊、短篇事實性欄位轉錄與重建程式。原始公文、衍生 PDF 及圖像留在本機的 `output/` 測試目錄。專案 MIT 授權涵蓋自寫的重建程式；下載來源文件時適用原權利人的條款。一般使用者使用 OCR 無須安裝測試工具或下載測試公文。

## Reproduction

This writer-disjoint evaluation uses eight different public filers from the 2020 Kwun Tong District Council register. Each scan is attributed to its filer; who physically held the pen was not independently established. The selected regions contain factual occupations, business sectors or organizational roles. Each crop is one continuous rectangle on one original page. Native spacing and ruling remain visible. Seven crops contain multiple adjacent lines. The original scans have approximately 200 or 400 dpi. The fixture builder renders the cropped regions at 288 dpi, and retains their physical size in PDF points. This is a Hong Kong form-fragment study, with no basis for a population estimate for other handwriting genres.

The split was fixed by filer before inference. Four development filers contribute 14 lines (89 characters); four held-out filers contribute 17 lines (81 characters). Annotation records are in the accompanying JSON. Each row gives the manually read text and its rectangle in top-left source-page points. The image crops for ambiguous fields cover the independently legible part. Each upstream PDF has a pinned SHA-256. The project distributes its own code, factual annotations and source references. Source documents and extracted scans stay in the local benchmark directory and retain their original rights.

From the project root, use Python with PyMuPDF (tested with 1.27.2.3). The first command downloads the referenced documents only when requested. The second rebuilds the same files from verified local copies after disconnection.

```sh
python tests/handwriting-corpus.py --fetch
python tests/handwriting-corpus.py
```

The resulting manifest is `output/handwriting-corpus/corpus.json`. It includes the page dimensions and the row boxes in coordinates on each generated PDF. The previous two-filer, four-line regression uses its own samples and remains separate from these eight new filers.

## 額外的深色黑板測例 / External dark chalkboard

另外以一張香港茶餐廳餐牌測試無格線、深色底配淺色手寫字。相片由 Andy Li 提供，來源標示 CC0 1.0。粉紅色粉筆的三行為「奉送咖啡或茶」「凍飲加$2」「汽水加$3」。餐牌書寫者身分未能核實，此測例獨立列出，不計入上述八份填報人的結果。[來源照片及 CC0 聲明](https://commons.wikimedia.org/wiki/File:噹噹茶餐廳2021年7月初的午餐餐牌-tweaked.jpg) · [影像雜湊、裁區與逐行標註](handwriting-chalkboard.json)

Andy Li’s photograph of a Hong Kong lunch menu carries a CC0 1.0 dedication. This separate diagnostic uses one continuous crop of its three pink handwritten beverage lines. The test PDF embeds the original cropped RGB pixels with a lossless encoding, at four photo pixels per PDF point. Chalkboard author unknown. The external sample was transcribed before inference and is excluded from choosing a configuration and calculating the eight-filer results. The project ships its source reference and annotations. The source photo and cropped PDF stay on the tester's machine. [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) · [Wikimedia Commons source and attribution](https://commons.wikimedia.org/wiki/File:噹噹茶餐廳2021年7月初的午餐餐牌-tweaked.jpg)

```sh
python tests/handwriting-corpus.py --chalkboard --fetch
python tests/handwriting-corpus.py --chalkboard
```

The separate reconstruction uses Python, Pillow and PyMuPDF. Its generated manifest is `output/handwriting-corpus-external/corpus.json`.
