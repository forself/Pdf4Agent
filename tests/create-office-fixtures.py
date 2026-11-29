"""Create original OOXML documents for actual browser conversion tests.

DOCX/XLSX use standard ZIP/XML packages; PPTX uses python-pptx. No Office
installation, downloaded documents, or private data are involved.
"""
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from xml.sax.saxutils import escape
from io import BytesIO
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor

root = Path(__file__).parent / "fixtures"
root.mkdir(exist_ok=True)
fixed_time = (2024, 1, 1, 0, 0, 0)

def package(name, entries):
    with ZipFile(root / name, "w", ZIP_DEFLATED) as archive:
        for path, content in sorted(entries.items()):
            info = ZipInfo(path, fixed_time)
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, content.encode("utf-8") if isinstance(content, str) else content)

rels_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
office_rels = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
types_ns = "http://schemas.openxmlformats.org/package/2006/content-types"
root_rels = lambda target: f'<?xml version="1.0"?><Relationships xmlns="{rels_ns}"><Relationship Id="rId1" Type="{office_rels}officeDocument" Target="{target}"/></Relationships>'

document = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>
<w:p><w:r><w:rPr><w:b/><w:sz w:val="48"/></w:rPr><w:t>DOCX ORIGINAL TEST 2026</w:t></w:r></w:p>
<w:p><w:r><w:t>Document body generated locally.</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:rFonts w:eastAsia="Noto Sans TC"/></w:rPr><w:t>繁體中文 日本語 測試</w:t></w:r></w:p>
<w:tbl><w:tblPr><w:tblW w:w="7500" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/><w:gridCol w:w="2500"/></w:tblGrid>
<w:tr><w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>ITEM</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="2500" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>VALUE</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>ALPHA</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>42</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2540000" cy="1587500"/><wp:docPr id="1" name="Original local image"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="original.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="1587500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
<w:p><w:r><w:br w:type="page"/></w:r></w:p>
<w:p><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr><w:t>SECOND DOCUMENT PAGE</w:t></w:r></w:p>
<w:p><w:r><w:t>BETA 84</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>'''
styles = '''<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Noto Sans TC"/><w:sz w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'''
package("office-sample.docx", {
    "[Content_Types].xml": f'<Types xmlns="{types_ns}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": root_rels("word/document.xml"),
    "word/document.xml": document,
    "word/styles.xml": styles,
    "word/_rels/document.xml.rels": f'<Relationships xmlns="{rels_ns}"><Relationship Id="rId1" Type="{office_rels}styles" Target="styles.xml"/><Relationship Id="rId2" Type="{office_rels}image" Target="media/original.png"/></Relationships>',
    "word/media/original.png": (root / "sample.png").read_bytes(),
})

main_ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
strings = ["OFFLINE WORKBOOK 2026", "ALPHA", "BETA", "TOTAL", "繁體中文 日本語", "報表", "SECOND WORKSHEET", "GAMMA"]
sheet1 = f'''<worksheet xmlns="{main_ns}"><dimension ref="A1:B5"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="36" customWidth="1"/><col min="2" max="2" width="16" customWidth="1"/></cols><sheetData>
<row r="1"><c r="A1" t="s" s="1"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>42</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>BETA</t></is></c><c r="B3"><v>84</v></c></row><row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><f>SUM(B2:B3)</f><v>126</v></c></row><row r="5"><c r="A5" t="s"><v>4</v></c><c r="B5" t="s"><v>5</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>'''
sheet2 = f'''<worksheet xmlns="{main_ns}"><dimension ref="A1:B2"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="36" customWidth="1"/><col min="2" max="2" width="16" customWidth="1"/></cols><sheetData><row r="1"><c r="A1" t="s" s="1"><v>6</v></c></row><row r="2"><c r="A2" t="s"><v>7</v></c><c r="B2"><v>7</v></c></row></sheetData><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/></worksheet>'''
xlsx_styles = f'''<styleSheet xmlns="{main_ns}"><fonts count="2"><font><sz val="12"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'''
package("office-sample.xlsx", {
    "[Content_Types].xml": f'<Types xmlns="{types_ns}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    "_rels/.rels": root_rels("xl/workbook.xml"),
    "xl/workbook.xml": f'<workbook xmlns="{main_ns}" xmlns:r="{office_rels[:-1]}"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Second" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Summary!$A$1:$B$5</definedName><definedName name="_xlnm.Print_Area" localSheetId="1">Second!$A$1:$B$2</definedName></definedNames><calcPr calcId="191029"/></workbook>',
    "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{rels_ns}"><Relationship Id="rId1" Type="{office_rels}worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{office_rels}worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="{office_rels}styles" Target="styles.xml"/><Relationship Id="rId4" Type="{office_rels}sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet1,
    "xl/worksheets/sheet2.xml": sheet2,
    "xl/styles.xml": xlsx_styles,
    "xl/sharedStrings.xml": f'<sst xmlns="{main_ns}" count="8" uniqueCount="8">'+''.join(f'<si><t>{escape(text)}</t></si>' for text in strings)+'</sst>',
})

presentation = Presentation()
presentation.slide_width = Inches(13.3333333333)
presentation.slide_height = Inches(7.5)
presentation.core_properties.title = "Original offline presentation fixture"
presentation.core_properties.author = "Local fixture generator"
presentation.core_properties.created = datetime(2024, 1, 1)
presentation.core_properties.modified = datetime(2024, 1, 1)
for index, name in enumerate(["ONE", "TWO"]):
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    def text_box(text, x, y, width, height, size=28, chinese=False):
        box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(width), Inches(height))
        paragraph = box.text_frame.paragraphs[0]
        paragraph.text = text
        paragraph.font.size = Pt(size)
        paragraph.font.name = "Noto Sans TC" if chinese else "Arial"
        paragraph.font.color.rgb = RGBColor(25, 50, 80)
        return box
    text_box("SLIDE "+name, .6, .5, 11.5, .7, 36)
    text_box("PPTX ORIGINAL TEST 2026", .6, 1.4, 11.5, .6, 26)
    text_box("繁體中文 日本語 簡報", .6, 2.2, 7, .6, 24, True)
    text_box("ALPHA 42" if index == 0 else "BETA 84", .6, 3.1, 5, .6, 26)
    rectangle = slide.shapes.add_shape(1, Inches(9), Inches(2.5), Inches(2), Inches(1.5))
    rectangle.fill.solid()
    rectangle.fill.fore_color.rgb = RGBColor(45, 140, 210)
    rectangle.line.color.rgb = RGBColor(45, 140, 210)
    if index == 0:
        slide.shapes.add_picture(str(root / "sample.png"), Inches(.6), Inches(4.2), width=Inches(4), height=Inches(2.5))
buffer = BytesIO()
presentation.save(buffer)
with ZipFile(BytesIO(buffer.getvalue())) as archive:
    package("office-sample.pptx", {entry.filename: archive.read(entry.filename) for entry in archive.infolist()})
for name in ["office-sample.docx", "office-sample.xlsx", "office-sample.pptx"]:
    with ZipFile(root / name) as archive:
        assert archive.testzip() is None
        assert "[Content_Types].xml" in archive.namelist()
    print(name, (root / name).stat().st_size, "bytes")
