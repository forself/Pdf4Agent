# Model4Agent 授權與來源 / Licensing and provenance

## 繁體中文

[MIT](LICENSE) 適用於 Model4Agent 原創程式。介面以專案擁有者指定的 [Bricks4Agent 公開元件與主題](https://github.com/forself/Bricks4Agent/tree/0420b3d591e5db1d57f0452f74f56726f21326d0/packages/javascript/browser/ui_components) 打包。此說明僅涵蓋本專案使用的元件，並未變更其他上游程式的授權。附相關 [Pdf4Agent](model-notices/Pdf4Agent-MIT.txt) 與 [Knowledge4Agent](model-notices/Knowledge4Agent-MIT.txt) 原始授權。打包介面、覆核及推論程式沿用 Knowledge4Agent 的 MIT 程式，修改以支援多個獨立模型和瀏覽器分段驗證。使用 [esbuild](model-notices/esbuild-MIT.txt) 打包及縮小程式。

[模型及推論引擎中英文通知](model-notices/README.md)列出各模型原始授權、版本與修改。主程式沒有內附模型或推論引擎。每個選配包均保留對應的原始授權。重製或散布時請保留適用的法律文字、著作權、免責及變更聲明。原始授權條款以各授權原文為準。

## English

[MIT](LICENSE) covers original Model4Agent code. This integration uses the project owner's selected [Bricks4Agent components and theme](https://github.com/forself/Bricks4Agent/tree/0420b3d591e5db1d57f0452f74f56726f21326d0/packages/javascript/browser/ui_components) for this project. It does not relicense the rest of that repository. See the retained [Pdf4Agent](model-notices/Pdf4Agent-MIT.txt) and [Knowledge4Agent](model-notices/Knowledge4Agent-MIT.txt) notices. The UI build, archive verification and worker adapters adapt Knowledge4Agent's MIT code to support multiple independently verified models. [esbuild](model-notices/esbuild-MIT.txt) bundles and minifies JavaScript.

The [bilingual model and runtime notice](model-notices/README.md) details sources, changes and terms. Models and inference engines are optional separate downloads. Preserve applicable licenses, notices, change declarations and disclaimers when redistributing. Original license texts govern.

## 選用服務 / Optional services

Model4Agent 1.1 的連線介面、瀏覽器端連線頁面與選用本機中繼為本專案原創 MIT 程式。中繼使用 Node.js 內建模組。Node.js、Ollama、LM Studio、雲端 SDK、服務商金鑰及商用模型權重均未隨包散布。服務名稱僅用於相容性說明。使用者另行取得的軟體、模型、雲端服務、計費及資料處理依其各自條款。詳見[連線與服務文件](CONNECT.md)。

The connection UI, browser connector and optional loopback relay are original MIT code. The relay uses built-in Node.js modules. No Node.js runtime, Ollama, LM Studio, cloud SDK, provider credential or commercial model weight is distributed with this integration. Provider names identify compatibility. Separately obtained software, models and services remain subject to the respective terms, pricing and data policies. See [connection and service documentation](CONNECT.md).

## 共用文件引擎 / Shared document engines

文件檢索、分類、相似度、問答與舊版 Qwen 建置流程源自 Knowledge4Agent 1.3.0。OCR、手寫辨識、翻譯及掃描推論介面源自 Pdf4Agent 1.30.0。兩者皆為 MIT，原始聲明見上方連結。這些介面由 Model4Agent 維護。文件用的第三方執行庫、字型、訓練資料和權重由使用端或另附模型包提供，請保留各包的原始授權與通知。

Retrieval, classification, similarity, question answering and the legacy Qwen build originate in Knowledge4Agent 1.3.0. OCR, handwriting, translation and scanning adapters originate in Pdf4Agent 1.30.0. Both are MIT licensed with the original notices linked above. Model4Agent maintains these adapters. The host or separate packs supply third-party document runtimes, fonts, training data and weights. Retain each distribution’s licenses and notices.
