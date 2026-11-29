async (page) => page.evaluate(async () => {
  const { default: Tesseract } = await import('/vendor/tesseract/tesseract.esm.min.js');
  const font = new FontFace('OCRLayoutProbe', 'url(/fonts/NotoSansTC-Regular.otf)'); await font.load(); document.fonts.add(font);
  const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 420; const context = canvas.getContext('2d');
  const results = [];
  for (const [language, text] of [['chi_tra', '繁體中文離線文件測試'], ['jpn', '日本語の文字認識テスト']]) {
    context.fillStyle = '#fff'; context.fillRect(0, 0, 1600, 420); context.fillStyle = '#000'; context.font = '76px OCRLayoutProbe'; context.fillText(text, 90, 230);
    const worker = await Tesseract.createWorker(language, 1, { workerPath: location.origin + '/vendor/tesseract/worker.min.js', corePath: location.origin + '/vendor/tesseract/', langPath: location.origin + '/vendor/tesseract/lang', workerBlobURL: false, gzip: true, cacheMethod: 'none' });
    try { for (const mode of ['3', '6', '7', '13']) { await worker.setParameters({ tessedit_pageseg_mode: mode, user_defined_dpi: '150' }); const result = await worker.recognize(canvas); results.push({ language, source: text, mode, text: result.data.text, confidence: result.data.confidence }); } }
    finally { await worker.terminate(); }
  }
  return results;
})
