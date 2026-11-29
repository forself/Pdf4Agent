"""Independent native-font regression for tests/font-native-glyphs.js outputs."""
import hashlib
import json
from pathlib import Path

import fitz

root = Path(__file__).resolve().parent.parent
directory = root / 'output/font-probe'
phrases = ['繁體中文・日本語', '繁體中文 2026 ABC123', '頁 1／1 2026']
report = {'pass': True, 'renderer': 'MuPDF', 'cases': []}
for index, phrase in enumerate(phrases):
    target = directory / ('glyph-case-' + str(index) + '.pdf')
    fitz.TOOLS.mupdf_warnings(reset=True)
    with fitz.open(target) as document:
        page = document[1]
        text = page.get_text()
        page.get_pixmap(matrix=fitz.Matrix(2, 2)).save(directory / ('glyph-case-' + str(index) + '-mupdf.png'))
    warnings = fitz.TOOLS.mupdf_warnings()
    assert not warnings, (phrase, warnings)
    assert phrase in text, (phrase, text)
    data = target.read_bytes()
    report['cases'].append({'phrase': phrase, 'pass': True, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'text': text, 'fontWarnings': warnings})
for target in [directory / 'glyph-native-report.json', root / 'tests/font-glyph-native-report.json']:
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'pass': True, 'renderer': 'MuPDF', 'cases': len(phrases), 'fontWarnings': []}))
