import {registerMessages} from './bricks-ui.js';
const copy={
 'zh-TW':{officeMode:'轉換模式',officeLight:'輕量模式 · 基本文字、表格與圖片',officeFull:'完整模式 · LibreOffice 排版引擎',officeHelp:'兩種模式在按確認後才載入。輕量模式適用簡單文件，複雜圖表、圖案或版面可能省略；完整模式首次需載入較大的 Office 引擎，仍可能與 Microsoft Office 的字型與排版不同。完成後請檢查實際 PDF 預覽。',selectOffice:'選取 {format} 文件',officeHint:'一份 {format} 檔案 · 選擇模式後再開始轉換',officeFailed:'Office 轉換失敗，請檢查文件或改用另一種模式。',officeUnavailable:'無法載入所選的本機轉換引擎。請確認離線資源完整。',officeIsolation:'完整模式首次啟用需要重新整理頁面，再重新選擇文件。本機使用請重新啟動隨附的伺服器。',tools:{'docx-pdf':{title:'Word 轉 PDF',description:'DOCX 文件轉 PDF，並列提供輕量及完整排版模式。'},'xlsx-pdf':{title:'Excel 轉 PDF',description:'XLSX 工作表轉 PDF，依需求選擇輕量或完整模式。'},'pptx-pdf':{title:'PowerPoint 轉 PDF',description:'PPTX 投影片轉 PDF，選擇模式後才載入轉換引擎。'}}},
 en:{officeMode:'Conversion mode',officeLight:'Light mode · basic text, tables and images',officeFull:'Full mode · LibreOffice layout engine',officeHelp:'Each engine loads only after you confirm. Light mode suits simple files; complex charts, drawings or layout may be omitted. Full mode requires a larger initial download and can still differ from Microsoft Office fonts and layout. Inspect the actual PDF preview.',selectOffice:'Choose a {format} document',officeHint:'One {format} file · select a mode before converting',officeFailed:'Office conversion failed. Check the file or try the other mode.',officeUnavailable:'The selected local engine could not be loaded. Check the offline resources.',officeIsolation:'Full mode needs a page refresh before its first use; select the document again afterwards. For local use, restart the included server.',tools:{'docx-pdf':{title:'Word to PDF',description:'Convert DOCX using light or full layout mode.'},'xlsx-pdf':{title:'Excel to PDF',description:'Convert XLSX sheets using light or full mode.'},'pptx-pdf':{title:'PowerPoint to PDF',description:'Convert PPTX slides; load the selected engine only when needed.'}}},
 ja:{officeMode:'変換モード',officeLight:'軽量モード · 基本の文字、表、画像',officeFull:'完全モード · LibreOffice レイアウト',officeHelp:'確定後に選択したエンジンだけを読み込みます。軽量モードでは複雑な図表やレイアウトが省略される場合があります。完全モードは初回の読込が大きく、Microsoft Office のフォントや配置と異なることがあります。実際の PDF を確認してください。',selectOffice:'{format} 文書を選択',officeHint:'{format} 1 件 · モードを選択して変換',officeFailed:'Office 変換に失敗しました。ファイルを確認するか別のモードを試してください。',officeUnavailable:'選択したローカルエンジンを読み込めません。オフライン資源を確認してください。',officeIsolation:'完全モードの初回利用には再読込が必要です。その後に文書を再選択してください。ローカル利用では付属サーバーを再起動してください。',tools:{'docx-pdf':{title:'Word を PDF に',description:'DOCX を軽量または完全レイアウトで変換します。'},'xlsx-pdf':{title:'Excel を PDF に',description:'XLSX のシートを軽量または完全モードで変換します。'},'pptx-pdf':{title:'PowerPoint を PDF に',description:'PPTX を変換し、選んだエンジンだけを必要時に読み込みます。'}}}
};
const delivery={
 'zh-TW':'完整模式首次需連網，直接從 ZetaOffice 原供應商載入約 263 MB 的引擎資源；文件不會上傳。資源快取成功且未被清除時可離線再用，低記憶體裝置建議選輕量模式。供應商 CDN 服務可能調整。',
 en:'Full mode initially downloads about 263 MB of runtime resources directly from the original ZetaOffice provider. Your document is not uploaded. Offline reuse requires successful caching that has not been cleared. Prefer light mode on devices with limited memory. Provider CDN availability can change.',
 ja:'完全モードは初回に接続し、ZetaOffice の提供元から約 263 MB のエンジン資源を取得します。文書は送信しません。キャッシュが成功し削除されていない場合はオフラインで再利用できます。メモリの少ない端末では軽量モードを推奨します。提供元 CDN のサービスは変更される可能性があります。'
};
const portable = {
 'zh-TW':{description:'以離線輕量引擎轉成 PDF。',help:'直接開啟檔案時，使用內附的輕量引擎。複雜圖表或排版可能省略，請檢查 PDF 預覽。完整 LibreOffice 模式可透過 start.cmd 或線上版開啟，首次使用需要網路。'},
 en:{description:'Convert to PDF with the offline light engine.',help:'The file edition uses the included light engine. Check the PDF preview for complex charts and layout. For the full LibreOffice engine, open the hosted site or use start.cmd. Its first run requires internet.'},
 ja:{description:'オフラインの軽量エンジンで PDF に変換します。',help:'直接開いた場合は同梱の軽量エンジンを使用します。複雑な図表や配置はプレビューで確認してください。完全な LibreOffice エンジンはオンライン版または start.cmd から使用でき、初回はインターネット接続が必要です。'}
};
for (const [lang,messages] of Object.entries(copy)) {
 const local = globalThis.location?.protocol === 'file:';
 const tools = Object.fromEntries(Object.entries(messages.tools).map(([id,tool])=>
  [id,local ? {...tool,description:portable[lang].description} : tool]));
 registerMessages(lang,'office',{...messages,tools,officeProgress:'{message}',
  officeHelp:local ? portable[lang].help : messages.officeHelp+'\n\n'+delivery[lang]});
}
