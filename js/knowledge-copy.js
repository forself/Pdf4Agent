import {registerMessages} from './bricks-ui.js';

const labels={
  open:['文件知識庫','Library','文書ライブラリ'],
  openLabel:['文件知識庫，在新分頁開啟 Knowledge4Agent','Library, open Knowledge4Agent in a new tab','文書ライブラリ、別のタブで Knowledge4Agent を開く'],
  save:['將 OCR 存入知識庫','Save OCR to library','OCR をライブラリに保存'],
  consent:['在此瀏覽器以明文保存這份 PDF、檔名和每頁辨識文字，供 Knowledge4Agent 搜尋。共用裝置請留意隱私。','Store this PDF, its filename and the recognized text of every page unencrypted in this browser for Knowledge4Agent search. Use care on shared devices.','この PDF、ファイル名、各ページの認識結果を暗号化せずにこのブラウザーに保存し、Knowledge4Agent で検索できるようにします。共有端末での利用にご注意ください。'],
  confirm:['確認儲存','Confirm save','保存を確認'],
  cancel:['取消','Cancel','キャンセル'],
  busy:['正在儲存…','Saving…','保存中…'],
  saved:['已存入知識庫。','Saved to this browser.','ライブラリに保存しました。'],
  failed:['尚未儲存。請確認儲存權限和空間，或下載 PDF 後在知識庫匯入。','Not saved. Check storage access and space, or download the PDF and import it into the library.','未保存です。保存権限と空き容量を確認するか、PDF をダウンロードしてライブラリに読み込んでください。'],
  view:['查看已存文件','View saved documents','保存した文書を表示'],
  viewLabel:['查看已存文件，在新分頁開啟本機知識庫','View saved documents in the local library in a new tab','保存した文書を新しいタブで表示'],
  learn:['存入知識庫','Save to library','ライブラリに保存'],
  learnConsent:['將這組校正以明文存入本機知識庫。同一原文已有的校正會被取代。兩份詞庫日後各自管理。','Save this correction unencrypted in the local library. It replaces any rule with the same original text. The two dictionaries remain separate.','補正をローカルライブラリに暗号化せず保存します。同じ原文の補正は上書きします。以後は各辞書で個別に管理します。'],
  copied:['校正已複製到知識庫。','Correction copied to the library.','補正をライブラリにコピーしました。'],
  import:['從知識庫加入','Add from library','ライブラリから追加'],
  importConsent:['將下列 {count} 筆校正複製到此瀏覽器的個人詞庫。只加入符合 PP 規則且原文未登錄的項目。兩份詞庫日後各自管理。','Copy these {count} corrections to this browser’s personal dictionary. Only compatible rules for new terms are included. The two dictionaries remain separate.','以下の {count} 件の補正をこのブラウザーの個人辞書にコピーします。PP 対応の未登録の原文だけを追加します。以後は各辞書で個別に管理します。'],
  noNew:['沒有新詞條可加入。僅支援原文與正確文字等長的 1 至 16 字，原文已登錄的會略過。','No new compatible terms. Use equal lengths of 1–16 characters. Existing terms are skipped.','追加できる項目はありません。同じ長さの 1～16 字で、未登録の原文だけが対象です。'],
  added:['已加入 {count} 筆。啟用個人詞庫後，下次 PP 手寫智慧校正時生效。','Added {count}. Enable the personal dictionary to use them on the next PP handwriting run with smart correction.','{count} 件追加しました。個人辞書を有効にすると、次の PP 手書きスマート補正で反映されます。'],
  unavailable:['無法存取知識庫。請確認此瀏覽器允許儲存且空間足夠。','Unable to access the library. Check storage permission and available space.','ライブラリにアクセスできません。保存権限と空き容量をご確認ください。']
};
['zh-TW','en','ja'].forEach((lang,i)=>registerMessages(lang,'knowledge',
  Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[i]]))));
