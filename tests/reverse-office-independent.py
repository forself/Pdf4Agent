"""Open, edit, save and reopen the real UI Office downloads independently."""
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
from decimal import Decimal
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from docx import Document
from openpyxl import load_workbook
from pptx import Presentation
from PIL import Image

project = Path(__file__).resolve().parent.parent
source = project / "output/playwright/reverse-office/report.json"
ui = json.loads(source.read_text(encoding="utf-8"))
directory = project / ui["artifactDirectory"] / "independent"
directory.mkdir(parents=True, exist_ok=True)
edited = 'EDITED & <已改> "native" 2026'
compact = lambda value: re.sub(r"\s+", "", value)
normal = lambda value: re.sub(r"\s+", " ", value.replace("\u00a0", " ")).strip()
report = {"libraries": ["python-docx", "openpyxl", "python-pptx"], "sourceUIReport": str(source.relative_to(project)), "cases": []}
cases = [case for case in ui["cases"] if case.get("details", {}).get("file")]
cases += [{"format": check["name"].split("-")[-1], "scenario": "offline", "pass": check["pass"], "details": check.get("details", {})} for check in ui["checks"] if check["name"].startswith("offline-")]

for case in cases:
    format_name, scenario = case["format"], case["scenario"]
    row = {"format": format_name, "scenario": scenario, "pass": False}
    report["cases"].append(row)
    try:
        assert case["pass"], "The real UI case did not pass"
        details = case["details"]
        path = (project / details["file"]["path"]).resolve()
        assert path.is_relative_to(project / "output")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        assert digest == details["preview"]["sha256"], "Actual Office download differs from displayed candidate"
        with ZipFile(path) as archive:
            assert archive.testzip() is None
            for name in archive.namelist():
                if name.endswith((".xml", ".rels")):
                    ET.fromstring(archive.read(name))
        target = directory / f"{format_name}-{scenario}-edited.{format_name}"
        wanted_pages = 3 if scenario == "all" else 1 if scenario == "scan-auto" else 2
        if format_name == "docx":
            document = Document(path)
            paragraphs = [paragraph.text for paragraph in document.paragraphs]
            marks = document.element.body.findall('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}lastRenderedPageBreak')
            text = "\n".join(paragraphs + [cell.text for table in document.tables for record in table.rows for cell in record.cells])
            page_count = 1 + len(marks)
            assert page_count == wanted_pages, "DOCX section/page count changed"
            candidates = [paragraph for paragraph in document.paragraphs if paragraph.text.strip()]
            assert candidates, "DOCX contains pictures but no editable paragraphs"
            if scenario == "all":
                grids = [[[cell.text for cell in record.cells] for record in table.rows] for table in document.tables]
                assert any(grid[0] == ["ITEM", "QTY", "PRICE"] and grid[3] == ["00123", "=SUM(A1:A2)", "9007199254740993"] for grid in grids), "The ruled table is not a native Word table"
                row["tableRepresentation"] = "native Word table"
            candidates[0].text = edited
            document.save(target)
            reopened = Document(target)
            assert any(paragraph.text == edited for paragraph in reopened.paragraphs), "Word text could not be edited, saved and reopened"
        elif format_name == "xlsx":
            document = load_workbook(path, data_only=False)
            page_count = len(document.worksheets)
            assert page_count == wanted_pages, "XLSX selected worksheet count changed"
            values = [cell for sheet in document for record in sheet for cell in record if cell.value is not None]
            text = "\n".join(str(cell.value) for cell in values)
            assert values, "XLSX has no editable native cells"
            if scenario == "all":
                table = document.worksheets[1]
                rows = [[cell for cell in record if cell.value is not None] for record in table]
                assert any([str(cell.value) for cell in record] == ["ITEM", "QTY", "PRICE"] for record in rows), "Table headers are not three native cells"
                alpha = next(record for record in rows if record and str(record[0].value) == "ALPHA")
                assert alpha[1].value == 2 and Decimal(str(alpha[2].value)) == Decimal("12.50")
                assert alpha[2].number_format == "0.00", "Original decimal precision was not retained"
                for literal in ["00123", "=SUM(A1:A2)", "9007199254740993"]:
                    cell = next(cell for cell in values if cell.value == literal)
                    assert cell.data_type == "s", "Leading zero, formula-like text or unsafe integer was coerced"
                row["safeLiteralCells"] = ["00123", "=SUM(A1:A2)", "9007199254740993"]
            first = values[0]
            original_sheet, coordinate = first.parent.title, first.coordinate
            first.value = edited
            document.save(target)
            reopened = load_workbook(target, data_only=False)
            assert reopened[original_sheet][coordinate].value == edited, "Excel cell could not be edited, saved and reopened"
        else:
            document = Presentation(path)
            page_count = len(document.slides)
            assert page_count == wanted_pages, "PPTX selected slide count changed"
            textboxes = [shape for slide in document.slides for shape in slide.shapes if shape.has_text_frame and shape.text.strip()]
            assert textboxes, "PPTX is a page photograph without editable textboxes"
            text = "\n".join(shape.text for shape in textboxes)
            if scenario == "all":
                pictures = [shape for shape in document.slides[0].shapes if shape.shape_type == 13]
                assert pictures, "The visible original graphic was lost"
                picture = max(pictures, key=lambda shape: shape.width*shape.height)
                image = Image.open(BytesIO(picture.image.blob)).convert("RGBA")
                white = Image.new("RGBA", image.size, "white")
                white.alpha_composite(image)
                pixels = white.convert("RGB")
                dark = sum(1 for value in pixels.getdata() if max(value) < 80)
                blue = sum(1 for r, g, b in pixels.getdata() if r < 100 and g > 90 and b > 150)
                assert blue > 500, "The original blue shape is missing from the slide graphic layer"
                assert dark < 20, "The slide background still contains original raster text, duplicating editable text"
                row["textFreeBackground"] = {"darkPixels": dark, "bluePixels": blue}
            shape = textboxes[0]
            shape.text_frame.text = edited
            document.save(target)
            reopened = Presentation(target)
            assert any(shape.has_text_frame and shape.text == edited for slide in reopened.slides for shape in slide.shapes), "PowerPoint textbox could not be edited, saved and reopened"
        flattened = compact(text)
        if scenario == "scan-auto":
            assert "SCANNEDREVERSE" in flattened and "2026" in flattened and "EDITABLEAFTEROCR" in flattened, "The image-only source was not actually recognized into editable text"
        else:
            for expected in ["繁體中文日本語", 'Café&<Invoice>"quoted"O\'Reilly2026', "€12.50±3×4÷2–—", "XML<tag>&©'apostrophe'"]:
                assert compact(expected) in flattened, "Special or bilingual characters were lost: "+expected
            if scenario == "all":
                assert flattened.index("R1ORIGINALPAGE") < flattened.index("R2TABLEPAGE") < flattened.index("R3LASTPAGE")
            else:
                assert flattened.index("R3LASTPAGE") < flattened.index("R1ORIGINALPAGE") and "R2TABLEPAGE" not in flattened, "Selected pages were not exported in the requested order"
        row.update({"pass": True, "sha256": digest, "logicalPages": page_count, "text": text, "editedFile": str(target.relative_to(project)), "editedAndReopened": True})
    except Exception as error:
        row["error"] = str(error)
report["pass"] = len(report["cases"]) == 12 and all(row["pass"] for row in report["cases"])
path = directory / "report.json"
path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
if report["pass"]:
    (project / "tests/reverse-office-independent-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"pass": report["pass"], "cases": [{key: value for key, value in row.items() if key in ["format", "scenario", "pass", "error"]} for row in report["cases"]], "report": str(path.relative_to(project))}, indent=2))
raise SystemExit(0 if report["pass"] else 1)
