"""Independently inspect browser-generated PDFs with installed PyMuPDF.

Run tests/office-lite-engine.js through playwright-cli first, then:
python tests/office-lite-native.py
"""
import hashlib
import json
from pathlib import Path

import fitz

root = Path(__file__).resolve().parent.parent
directory = root / 'output/playwright/office-lite'
required = {
    'docx': ['DOCX ORIGINAL TEST 2026', 'ALPHA', '42', 'SECOND DOCUMENT PAGE', 'BETA 84', '繁體中文'],
    'xlsx': ['OFFLINE WORKBOOK 2026', '126', 'SECOND WORKSHEET', 'GAMMA', '繁體中文'],
    'pptx': ['SLIDE ONE', 'SLIDE TWO', 'PPTX ORIGINAL TEST 2026', 'ALPHA 42', 'BETA 84', '繁體中文'],
}
report = {'pass': True, 'renderer': 'MuPDF', 'cases': []}
for kind, phrases in required.items():
    target = directory / (kind + '-light-result.pdf')
    fitz.TOOLS.mupdf_warnings(reset=True)
    pages = []
    with fitz.open(target) as document:
        assert document.page_count == 2, (kind, document.page_count)
        for number, page in enumerate(document, 1):
            page.get_pixmap(matrix=fitz.Matrix(1.25, 1.25)).save(directory / (kind + '-mupdf-' + str(number) + '.png'))
            pages.append({'size': [page.rect.width, page.rect.height], 'text': page.get_text()})
    warnings = fitz.TOOLS.mupdf_warnings()
    assert not warnings, (kind, 'The embedded font did not load natively', warnings)
    combined = ' '.join(' '.join(page['text'].split()) for page in pages)
    for phrase in phrases:
        assert phrase in combined, (kind, 'Missing independently extracted text', phrase, combined)
    data = target.read_bytes()
    report['cases'].append({'format': kind, 'pass': True, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'pages': pages, 'fontWarnings': warnings})
for target in [directory / 'native-report.json', root / 'tests/office-lite-native-report.json']:
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'pass': True, 'renderer': 'MuPDF', 'formats': list(required), 'fontWarnings': []}))
