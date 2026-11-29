# 已核對的來源與建置參考

引擎檔案的大小、SHA-256、上游 URL 及取得時的 HTTP 版本資訊見 `vendor/office-full/RUNTIME.json`。

| 部分 | 來源與核對結果 |
| --- | --- |
| ZetaJS 1.2.0 | [npm 固定版本](https://registry.npmjs.org/zetajs/-/zetajs-1.2.0.tgz)，已核對 npm SHA-512；[來源提交](https://github.com/allotropia/zetajs/tree/57360bcb0e7726ffa0e66567c8041261b959f8dd)。 |
| LibreOffice 核心 | 從原生檔案系統 `/instdir/program/versionrc` 讀到 `buildid=efaf0670b4d055f838a2849becb10f08aa06a257`；[精確提交](https://github.com/LibreOffice/core/tree/efaf0670b4d055f838a2849becb10f08aa06a257)、[原始碼壓縮檔](https://github.com/LibreOffice/core/archive/efaf0670b4d055f838a2849becb10f08aa06a257.tar.gz)。 |
| 官方 WASM 建置指引 | [相同核心提交的指引](https://github.com/LibreOffice/core/blob/efaf0670b4d055f838a2849becb10f08aa06a257/static/README.wasm.md)，原文隨附為 `LibreOffice-build-WASM.md`；`download.lst` 記錄外部來源與校驗資料。 |
| Qt | [官方 ZetaJS 所指向的 qt5 分支](https://github.com/allotropia/qt5/tree/5.15.2%2Bwasm)、[qtbase 分支](https://github.com/allotropia/qtbase/tree/5.15.2%2Bwasm)。這些是可變分支；沒有宣稱其目前提交就是二進位使用的版本。保留授權文字採二進位時間之前的公開 qt5 提交 `ef8f25c8517735715c3ac123787a99ea4bc4c8c4`，其 qtbase 子模組為 `bfa6bd454173ec133b70a195d6adf930d3053a3a`，此資訊僅是授權文字的來源版本。 |
| Emscripten | [官方 ZetaJS 指向的 fixed-3.1.65 分支](https://github.com/allotropia/emscripten/tree/fixed-3.1.65) 取得時對應 [949ee1d40467b80e90a9fdc67155d443426fef2d](https://github.com/allotropia/emscripten/tree/949ee1d40467b80e90a9fdc67155d443426fef2d)；二進位未提供可核對的精確工具鏈修訂記錄。 |

官方建置指引說明：先準備 Emscripten，再從 Qt 分支初始化 `qtbase`，使用 wasm-emscripten 平台設定建置及安裝；LibreOffice 使用 `--with-distro=LibreOfficeWASM32`、Qt 安裝路徑及相應模組設定後建置。完整命令、依賴與限制保留於原始指引，部分範例工具鏈版本較舊；本專案沒有將此指引宣稱為可位元組重現公開二進位的完整配方。

若要自行提供原生引擎而非讓瀏覽器直接向供應商取得，應先取得可核對的實際 Qt／工具鏈版本、完整對應來源與適合重建／重新連結的材料，並依相應授權交付；不能只複製本版的來源連結與通知就視為已完成原生再散布要求。本版不提供該原生再散布套件。
