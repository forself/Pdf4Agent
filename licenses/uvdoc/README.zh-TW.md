# UVDoc 書頁攤平選用包

[English](README.en.md) · [來源版本與 SHA-256](SOURCES.json)

斷網前下載 `Pdf4Agent-uvdoc.zip`，在掃描工具內選取完整 ZIP。模型會估算如何攤平彎曲的書頁。請比對原稿與預覽，尤其留意書脊、表格和紙張邊緣。手機可先關閉其他大型文件。ONNX Runtime Web、其授權通知與對應原始碼已隨主程式提供，這份選用包不包含執行引擎。

## 模型與再散布

- PaddlePaddle 依 [Apache-2.0](PaddleOCR-LICENSE.txt) 發布 [UVDoc_onnx](https://huggingface.co/PaddlePaddle/UVDoc_onnx/tree/3bcf535371727d11e783101f79a504c68848aae3)。模型包保留原始 `inference.onnx`、[模型卡](Model-Card.md)與[設定檔](inference.yml.txt)。設定檔另加 `.txt` 副檔名。未附訓練圖片。
- **Pdf4Agent 的修改**。瀏覽器在記憶體中的暫時運算圖增加變形網格輸出，供較高解析度的原稿重新取樣。散布的模型檔與學習權重保持原樣。
- [UVDoc 原始研究程式](https://github.com/tanguymagne/UVDoc/tree/4c9b82b537057aff2526e6dd118a847cdd072e82) 的著作權為 Copyright (c) 2023 Tanguy MAGNE。保留其 [MIT 授權與免責原文](UVDoc-MIT.txt)以供署名。Pdf4Agent 自撰說明採模型包內的專案 MIT 授權。
- 再散布時請保留適用的授權、著作權、署名和相關通知，並標示修改過的檔案。Apache-2.0 亦有專利、商標及免責條款，詳見上方授權原文。

維護者在已安裝專案依賴的目錄可用 `node scripts/uvdoc-pack.mjs --verify` 離線驗證模型包。重建時執行 `node scripts/uvdoc-pack.mjs --build`，可預先將指定模型存成 `output/uvdoc.onnx`，或允許建置程式從 PaddlePaddle 下載。
