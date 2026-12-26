import {registerMessages} from './bricks-ui.js';

const messages = {
  'zh-TW': {
    docxTitle: 'PDF 轉 Word', docxDescription: '把 PDF 重建成可修改的 DOCX，保留段落、表格、圖片與顏色。',
    xlsxTitle: 'PDF 轉 Excel', xlsxDescription: '把表格與文字轉成 XLSX 儲存格，每頁一張工作表。金額、百分比和日期可以直接計算。',
    pptxTitle: 'PDF 轉 PowerPoint', pptxDescription: '每頁建立一張 PPTX 投影片，可分別移動和修改文字方塊。',
    source: '文字來源', textLayer: '使用 PDF 文字層', recognize: '無文字的頁面使用 OCR',
    docxHelp: '換行的文字會接成同一段，表格、分欄、標題與清單由位置推算，請核對沒有框線的表格。掃描文件可選用 OCR 並指定語言。',
    xlsxHelp: '有框線的表格依框線分欄，沒有框線的依文字位置推算。前面有 0 的編號、時間和民國日期維持文字。圖片與圖形不會放進工作表，公式只剩計算結果。',
    pptxHelp: '文字可在 PowerPoint 中編輯。各頁會配合簡報尺寸，圖表資料、投影片母片及動畫需另行建立。',
    previewTitle: 'Office 輸出內容預覽', preview: '內容取自即將下載的檔案。字型與分頁可能因 Office 軟體而異。', sheetScroll: '左右滑動或捲動表格可查看其餘欄位。內容取自即將下載的 XLSX。',
    docxPage: '文件第 {page}／{total} 部分', xlsxPage: '工作表 {page}／{total} · {name}', pptxPage: '投影片 {page}／{total}',
    emptyPage: '這一頁沒有可編輯文字。', unavailable: '無法開啟本機 Office 匯出元件，請檢查工具箱檔案。',
    failed: '無法匯出這份文件。', previewFailed: '無法讀回產生的 Office 檔案。'
  },
  en: {
    docxTitle: 'PDF to Word', docxDescription: 'Rebuild a PDF as an editable DOCX with paragraphs, tables, pictures and colours.',
    xlsxTitle: 'PDF to Excel', xlsxDescription: 'Turn tables and text into XLSX cells, one worksheet per page. Amounts, percentages and dates are ready for calculation.',
    pptxTitle: 'PDF to PowerPoint', pptxDescription: 'Create one PPTX slide per page with movable, editable text boxes.',
    source: 'Text source', textLayer: 'Use the PDF text layer', recognize: 'Run OCR on pages without text',
    docxHelp: 'Wrapped lines are joined into paragraphs. Tables, columns, headings and lists are inferred from positions, so check tables without borders. Scans support optional OCR in the selected language.',
    xlsxHelp: 'Ruled tables keep their grid. Other tables are inferred from text positions. Codes with leading zeros and times stay text. Pictures and drawings are left out, and formulas appear as their results.',
    pptxHelp: 'Text can be edited in PowerPoint. Each page fits the presentation size. Chart data, slide masters and animations need to be recreated.',
    previewTitle: 'Office file preview', preview: 'This view reads the file you will download. Fonts and pagination can vary between Office applications.', sheetScroll: 'Scroll the table horizontally to see more columns. The cells come from the XLSX you will download.',
    docxPage: 'Part {page} of {total}', xlsxPage: 'Sheet {page} of {total} · {name}', pptxPage: 'Slide {page} of {total}',
    emptyPage: 'This page contains no editable text.', unavailable: 'The local Office export module could not be loaded. Check the toolbox files.',
    failed: 'This document could not be exported.', previewFailed: 'The generated Office file could not be opened for preview.'
  },
  ja: {
    docxTitle: 'PDF を Word に', docxDescription: 'PDF を段落、表、画像、色を保った編集可能な DOCX に作り直します。',
    xlsxTitle: 'PDF を Excel に', xlsxDescription: '表と文字を XLSX のセルに変換し、ページごとにシートを作成します。金額、割合、日付はそのまま計算に使えます。',
    pptxTitle: 'PDF を PowerPoint に', pptxDescription: 'ページごとにスライドを作成し、テキストボックスを移動・編集できます。',
    source: 'テキストの取得方法', textLayer: 'PDF のテキスト層を使用', recognize: '文字のないページに OCR を使用',
    docxHelp: '折り返した行は一つの段落にまとめます。表、段組み、見出し、リストは位置から推定するため、罫線のない表をご確認ください。スキャンには言語を指定して OCR を使えます。',
    xlsxHelp: '罫線のある表は罫線どおりに、ほかの表は文字位置から推定します。先頭が 0 の番号と時刻は文字のままです。画像と図形は含めず、数式は計算結果だけになります。',
    pptxHelp: 'PowerPoint で文字を編集できます。各ページをスライドのサイズに合わせます。グラフの元データ、スライドマスター、アニメーションは再作成が必要です。',
    previewTitle: 'Office ファイルのプレビュー', preview: '保存するファイルの内容を表示しています。フォントや改ページは Office アプリによって異なります。', sheetScroll: '表を左右にスクロールすると残りの列を確認できます。保存する XLSX のセルを表示しています。',
    docxPage: '文書 {page}／{total}', xlsxPage: 'シート {page}／{total} · {name}', pptxPage: 'スライド {page}／{total}',
    emptyPage: 'このページには編集できる文字がありません。', unavailable: 'ローカルの Office 出力機能を読み込めません。ツールのファイルを確認してください。',
    failed: 'この文書を変換できませんでした。', previewFailed: '生成した Office ファイルをプレビューできませんでした。'
  }
};
const warnings = {
  graphicsBackground: ['投影片圖形已合成背景圖片，文字可以逐框編輯。','Slide graphics are combined into a background image. Text boxes can be edited individually.','図形を背景画像にまとめました。テキストボックスは個別に編集できます。'],
  graphicsOmitted: ['圖片與圖形沒有放進工作表。','Pictures and drawings are not included in the worksheets.','画像と図形はシートに含まれていません。'],
  figureSkipped: ['部分圖形太複雜或格式無法讀取，已省略；文字仍保留。','Some graphics were too complex or could not be read and are omitted. Their text is kept.','複雑すぎる、または読み取れない図形を省略しました。文字は残しています。'],
  unreadable: ['有些字在 PDF 裡沒有正確的文字對應，已標成 �，請對照原稿補上。','Some characters have no readable text in the PDF and are marked with �. Please fill them in from the original.','PDF に正しい文字情報がない文字を � で示しました。原本を見て補ってください。'],
  graphicsTextOnly: ['部分頁面的文字與圖形無法可靠分離，這些投影片只匯出文字。','Some pages could not be separated into text and graphics. Those slides contain text only.','文字と図形を分離できないページは、文字のみのスライドにしました。'],
  scanTextOnly: ['掃描頁以可編輯文字呈現，原始掃描影像已省略。','Scanned pages contain editable text. The original scan image is omitted.','スキャンページは編集可能な文字で表示します。元のスキャン画像は省略しました。'],
  imagePages: ['部分頁面只有圖片。','Some pages contain only pictures.','一部のページには画像だけが含まれます。'],
  layout: ['文字順序與位置由 PDF 推算，請核對轉換結果。','Text order and positions are inferred from the PDF. Check the result.','文字の順序と位置は PDF から推定しています。結果をご確認ください。'],
  skippedPages: ['以下頁面沒有可擷取的文字，已略過：{pages}。','Pages without extractable text were skipped: {pages}.','文字を取得できずスキップしたページ：{pages}。'],
  ocrReview: ['部分文字來自 OCR，請核對辨識結果與數字。','Some text comes from OCR. Check the recognized words and numbers.','一部の文字は OCR の結果です。文字と数値をご確認ください。'],
  rotatedText: ['旋轉或直排文字的排列可能改變。','The orientation or order of rotated and vertical text can change.','回転文字や縦書きの向きと順序は変わる場合があります。'],
  docxReflow: ['每頁從來源換頁的地方開始。加字或換字型後，Word 可能會多出頁面。','Each page starts where the source page starts. Added text or another font can make Word add pages.','各ページは元の改ページ位置から始まります。文字の追加やフォントの変更でページが増えることがあります。'],
  xlsxGridInferred: ['請核對依文字位置推算的列與欄。公式只剩計算結果，無法從 PDF 還原。','Check the inferred rows and columns. Formulas appear as their results and cannot be recovered from the PDF.','文字位置から推定した行と列をご確認ください。数式は計算結果だけで、PDF から復元できません。'],
  pptxPageSizeScaled: ['不同大小的來源頁已等比例置中到相同投影片尺寸。','Pages with different sizes were scaled to fit one slide size.','異なるサイズの元ページを同じスライドサイズに合わせて中央に配置しました。']
};
const errors = {
  CANCELLED: ['已取消匯出。','Export cancelled.','出力をキャンセルしました。'],
  FORMAT: ['請選取 Word、Excel 或 PowerPoint 格式。','Choose Word, Excel or PowerPoint.','Word、Excel、PowerPoint から選択してください。'],
  IMAGE_DATA: ['無法讀取輸出圖片。','The output image could not be read.','出力画像を読み込めません。'],
  IMAGE_FORMAT: ['圖片格式無法嵌入 Office 檔案。','The picture format could not be embedded in the Office file.','画像形式を Office ファイルに埋め込めません。'],
  NO_PAGES: ['請選取至少一頁。','Select at least one page.','少なくとも 1 ページを選択してください。'],
  PAGE_SIZE: ['來源頁面尺寸超過此格式的範圍。','The page dimensions exceed what this format supports.','元ページの寸法がこの形式の対応範囲を超えています。'],
  PAGE_TOO_COMPLEX: ['頁面文字或欄位過多，請先分割文件。','The page has too many text items or columns. Try splitting the document.','文字や列が多すぎます。文書を分割してお試しください。'],
  SHEET_LIMIT: ['推算出的工作表超過列、欄或儲存格限制。','The inferred sheet exceeds the row, column or cell limit.','推定されたシートが行、列またはセル数の上限を超えました。'],
  ZIP_UNAVAILABLE: ['無法載入本機 ZIP 元件，請檢查工具箱檔案。','The local ZIP library is unavailable. Check the toolbox files.','ローカルの ZIP ライブラリを読み込めません。ファイルを確認してください。'],
  INVALID_INPUT: ['請選取一份有效的 PDF。','Select a valid PDF.','有効な PDF を選択してください。'],
  PASSWORD: ['請先用「解除 PDF 密碼」開啟受保護的文件。','Unlock the protected PDF before exporting it.','先に PDF のパスワードを解除してください。'],
  RANGE: ['頁碼超出範圍或格式有誤，請輸入例如 1-3,5。','Enter a valid page range such as 1-3,5.','有効なページ範囲を入力してください（例 1-3,5）。'],
  LIMIT: ['文件或選取範圍超過處理上限。請先分割 PDF，或減少一次匯出的頁數。','The document or selection exceeds the processing limit. Split the PDF or export fewer pages at a time.','文書または選択範囲が上限を超えました。PDF を分割するか、一度に出力するページ数を減らしてください。'],
  NO_TEXT: ['所選頁面沒有可匯出的文字。掃描文件請選用 OCR 並確認辨識語言。','No editable text was found on the selected pages. For scans, enable OCR and check the recognition language.','選択ページに出力できる文字がありません。スキャン文書の場合は OCR を有効にし、認識言語を確認してください。'],
  OCR_UNAVAILABLE: ['無法載入 OCR，請確認工具箱內有選用的語言模型。','OCR is unavailable. Check that the chosen language model is available locally.','OCR を読み込めません。選択言語のモデルを確認してください。'],
  OCR_FAILED: ['OCR 未完成。請確認語言資源已就緒，或縮小頁碼範圍後重試。','OCR did not complete. Check the language resources or try fewer pages.','OCR を完了できませんでした。言語資源を確認するか、ページ範囲を狭くしてお試しください。'],
  WRITE_FAILED: ['無法產生 Office 檔案，請縮小頁碼範圍後重試。','The Office file could not be written. Try a smaller page range.','Office ファイルを作成できませんでした。ページ範囲を狭くしてお試しください。']
};
for (const [i, lang] of ['zh-TW','en','ja'].entries()) {
  const local = entries => Object.fromEntries(Object.entries(entries).map(([key,values]) => [key,values[i]]));
  registerMessages(lang, 'reverse', {...messages[lang],warnings:local(warnings),errors:local(errors)});
}
