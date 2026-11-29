"""Independently inspect actual UI downloads with MuPDF, including CJK glyphs.

Run after tests/office-ui.js:
    python tests/check-office-output.py [path/to/office/report.json]
The application itself does not require Python or PyMuPDF.
"""
import hashlib
import json
from pathlib import Path
import sys
import fitz

project = Path(__file__).resolve().parent.parent
source_report = (project / (sys.argv[1] if len(sys.argv) > 1 else "output/playwright/office/report.json")).resolve()
ui = json.loads(source_report.read_text(encoding="utf-8"))
directory = (project / ui["artifactDirectory"] / "independent").resolve()
if not directory.is_relative_to(project / "output"):
    raise RuntimeError("Refusing an output directory outside project/output")
directory.mkdir(parents=True, exist_ok=True)
required = {
    "docx": ["DOCXORIGINALTEST2026", "SECONDDOCUMENTPAGE", "ALPHA", "42", "BETA84", "繁體中文", "日本語"],
    "xlsx": ["OFFLINEWORKBOOK2026", "SECONDWORKSHEET", "ALPHA", "42", "BETA", "84", "126", "GAMMA", "繁體中文", "日本語"],
    "pptx": ["SLIDEONE", "SLIDETWO", "PPTXORIGINALTEST2026", "ALPHA42", "BETA84", "繁體中文", "日本語"],
}
report = {"inspector": "PyMuPDF / MuPDF", "sourceUIReport": str(source_report.relative_to(project)), "cases": []}
for case in ui["tools"]:
    row = {"tool": case["tool"], "mode": case["mode"], "pass": False}
    report["cases"].append(row)
    try:
        assert case["pass"], "The UI conversion did not pass"
        format_name = case["tool"].split("-")[0]
        filename = (project / case["details"]["file"]["path"]).resolve()
        assert filename.is_relative_to(project / "output"), "Unexpected input path"
        data = filename.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        assert digest == case["details"]["preview"]["sha256"], "Actual download differs from the visible candidate"
        fitz.TOOLS.mupdf_warnings(reset=True)
        with fitz.open(stream=data, filetype="pdf") as document:
            assert document.page_count == 2, "The original pages/sheets/slides were lost"
            texts = [page.get_text() for page in document]
            text = "".join("".join(texts).split())
            for expected in required[format_name]:
                assert expected in text, f"Independent extraction lost {expected!r}: {text!r}"
            if case["mode"] == "full":
                producer = document.metadata.get("producer", "")
                assert "libreoffice" in producer.lower() or "zetaoffice" in producer.lower(), "Full output lacks native producer metadata"
            glyphs = {}
            for page_number, page in enumerate(document):
                image_name = f"{format_name}-{case['mode']}-page-{page_number+1}-mupdf.png"
                page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False).save(directory / image_name)
                for block in page.get_text("rawdict")["blocks"]:
                    for line in block.get("lines", []):
                        for span in line.get("spans", []):
                            for char in span.get("chars", []):
                                value = char["c"]
                                if value not in "繁體中文日本語" or value in glyphs:
                                    continue
                                clip = fitz.Rect(char["bbox"]) & page.rect
                                pixels = page.get_pixmap(matrix=fitz.Matrix(3, 3), clip=clip, alpha=False)
                                samples = pixels.samples
                                mask = bytes(1 if max(samples[i:i+3]) < 170 else 0 for i in range(0, len(samples), pixels.n))
                                dark = sum(mask)
                                assert dark > 12, f"Chinese glyph {value} has no visible ink"
                                glyphs[value] = {"page": page_number+1, "bbox": list(char["bbox"]), "darkPixels": dark, "maskSha256": hashlib.sha256(mask).hexdigest()}
            assert set(glyphs) == set("繁體中文日本語"), "The seven CJK characters are not individually inspectable"
            assert len({glyph["maskSha256"] for glyph in glyphs.values()}) >= 6, "Chinese characters rendered as repeated missing-glyph boxes"
            warnings = fitz.TOOLS.mupdf_warnings(reset=True)
            assert not warnings.strip(), "MuPDF reported an invalid font or PDF: " + warnings
            row.update({"pass": True, "sha256": digest, "pages": 2, "text": texts, "producer": document.metadata.get("producer", ""), "glyphs": glyphs, "warnings": warnings})
    except Exception as error:
        row["error"] = str(error)
report["pass"] = len(report["cases"]) == 6 and all(case["pass"] for case in report["cases"])
output = directory / "report.json"
output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
if report["pass"]:
    (project / "tests" / "office-independent-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"pass": report["pass"], "cases": [{k: v for k, v in case.items() if k in ["tool", "mode", "pass", "error"]} for case in report["cases"]], "report": str(output.relative_to(project))}, ensure_ascii=False, indent=2))
raise SystemExit(0 if report["pass"] else 1)
