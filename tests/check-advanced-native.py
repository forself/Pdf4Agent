"""Independently render actual browser-produced PDFs, including returning CFF FDs."""
import json
from pathlib import Path
import fitz

root=Path(__file__).resolve().parents[1]
directory=root/'output/playwright/advanced-native'
manifest=json.loads((directory/'manifest.json').read_text(encoding='utf-8'))
report={'suite':'advanced-native-mupdf','files':[],'pass':True}
for item in manifest:
    if item['mime']!='application/pdf':
        continue
    fitz.TOOLS.mupdf_warnings(reset=True)
    document=fitz.open(directory/item['name'])
    texts=[]
    for index,page in enumerate(document):
        texts.append(page.get_text())
        pixmap=page.get_pixmap()
        if item['case'].startswith('edit text:'):
            pixmap.save(directory/(item['name']+f'-page-{index+1}.png'))
    warnings=fitz.TOOLS.mupdf_warnings(reset=True)
    text='\n'.join(texts)
    row={**item,'pages':len(document),'warnings':warnings,'text':text,'pass':not bool(warnings.strip())}
    if item['case'].startswith('edit text:'):
        row['pass']=row['pass'] and '繁體中文' in text and '日本語' in text
    report['files'].append(row)
    report['pass']=report['pass'] and row['pass']
    document.close()
(root/'tests/advanced-native-verification-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'pass':report['pass'],'files':len(report['files']),'failed':[row['name'] for row in report['files'] if not row['pass']]}))
raise SystemExit(0 if report['pass'] else 1)
