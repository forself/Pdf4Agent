# PP 手寫智慧校正資料授權通知

[English](README.en.md) · [第三方通知總覽](../../THIRD_PARTY_NOTICES.md) · [固定來源、授權與 SHA-256](sources.json)

主程式 ZIP 內的 `js/handwriting-correction-data.js` 含下列兩個字典的衍生資料。Pdf4Agent 以本機字對統計為 PP-OCRv6 的候選字重新評分。使用者可斷網執行，使用既有的 PP 模型包即可。

## jieba 詞頻資料

Copyright (c) 2013 Sun Junyi。採用 jieba 專案的 MIT 授權。此授權允許商用、修改、散布與銷售，複本或實質部分須保留著作權與許可通知。固定版本的 `extra_dict` 目錄內沒有另列詞典授權。隨附原文載有完整許可、無擔保與責任限制條款。[jieba 授權原文](jieba-LICENSE.txt) · [上游 dict.txt.big](https://github.com/fxsjy/jieba/blob/67fa2e36e72f69d9134b8a1037b83fbb070b9775/extra_dict/dict.txt.big)

**Pdf4Agent 的修改**　選取具正詞頻的漢字詞條，轉為繁體後合併同形詞，取最大詞頻。以 343,727 個詞條統計詞內相鄰字對，按詞頻加權，保留總計至少 3 次的 275,892 個字對。

## OpenCC 字形對照

Open Chinese Convert（OpenCC）的 `STCharacters.txt` 標示 Apache-2.0。作者為 Carbo Kuo 及隨附名單所列貢獻者。此授權允許商用及修改，散布時須提供授權副本，保留適用的署名與權利聲明，並在修改檔案中標示變更。原文亦載明專利、商標、無擔保與責任限制條款。[OpenCC 原始授權](OpenCC-LICENSE.txt) · [作者與貢獻者](OpenCC-AUTHORS.txt) · [上游 STCharacters.txt](https://github.com/BYVoid/OpenCC/blob/d2d21fda6606efb7b39bcc0225a8d2e567836651/data/dictionary/STCharacters.txt)

**Pdf4Agent 的修改**　每個來源字只取第一個建議字形，省略原字與首選相同的項目，保留 3,881 組轉換。歧義字和人名可能需要人工校對。

## 發行與重建

兩組資料合併為 JSON，經 gzip 壓縮及 Base64 編碼供瀏覽器載入。再散布時，請保留本目錄的原文、兩個語言版本的通知及資料檔中的修改標示。

開發者可在專案根目錄執行 `node scripts/build-handwriting-correction.mjs --fetch` 下載並核對兩份來源。之後執行 `node scripts/build-handwriting-correction.mjs` 即可用 `output/handwriting-correction-sources/` 的快取離線重建。發行檔採 Node.js 24.16.0 與 zlib 1.3.1-e00f703，程式會核對來源、JSON、gzip 與封裝檔雜湊。
