# 翻頁影片的手掌偵測

Pdf4Agent 隨附 [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/eb9f4f2d4b79b58e5513b5d25d5f0243a8357bf4/models/palm_detection_mediapipe) 發布的 MediaPipe Handpose 手掌偵測模型 **palm_detection_mediapipe_2023feb.onnx**（FP32）。上游將 TFLite 模型轉為 ONNX，以 [Apache-2.0](LICENSE.txt) 授權散布。本包以純文字保留[上游原始說明](Model-Card.txt)。示範程式、範例媒體、評估資料及量化版本均未隨附。

Pdf4Agent 將原始模型以 Base64 編碼存放於 `vendor/scan/palm.js`，解碼後的權重與原檔逐位元組相同。[來源清單](SOURCES.json) 記錄上游版本、網址、模型與包裝檔及上游通知的大小與 SHA-256。推論沿用[文件掃描功能隨附的 ONNX Runtime Web](../scan/README.zh-TW.md)。

再散布時請保留授權全文、適用的上游通知及出處。若修改檔案，請在修改過的檔案中明確標示變更。完整條件與免責聲明以授權原文為準。Pdf4Agent 的 MIT 授權適用於專案自行撰寫的程式碼，第三方資產沿用其原有授權。
