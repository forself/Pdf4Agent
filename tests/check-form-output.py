"""Verify saved editable/flattened UI PDFs with an independent native reader."""
import hashlib
import json
from pathlib import Path
import sys
import fitz

project = Path(__file__).resolve().parent.parent
filename = project / (sys.argv[1] if len(sys.argv) > 1 else "output/playwright/advanced/targeted-forms-report.json")
ui = json.loads(filename.read_text(encoding="utf-8"))
case = next(case for case in ui["tools"] if case["tool"] == "forms")
assert case["pass"], "The actual form UI test did not pass"
details = case["details"]
directory = project / ui["artifactDirectory"] / "independent-form"
directory.mkdir(parents=True, exist_ok=True)
report = {"inspector": "PyMuPDF / MuPDF", "cases": []}
for name, artifact, preview in [("editable", details["file"], details["editablePreview"]), ("flattened", details["flatFile"], details["flatPreview"])]:
    row = {"name": name, "pass": False}
    report["cases"].append(row)
    try:
        data = (project / artifact["path"]).read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        assert digest == preview["sha256"], "Saved PDF differs from the actual preview candidate"
        fitz.TOOLS.mupdf_warnings(reset=True)
        with fitz.open(stream=data, filetype="pdf") as document:
            assert document.page_count == 1
            page = document[0]
            widgets = {widget.field_name: widget.field_value for widget in (page.widgets() or [])}
            links = page.get_links()
            assert len(links) == 1 and links[0].get("uri") == "https://example.invalid/retained-link", "Ordinary link annotation was lost"
            page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False).save(directory / (name+"-mupdf.png"))
            text = page.get_text()
            if name == "editable":
                assert widgets.get("FullName") == "Offline Tester 繁體中文"
                assert widgets.get("Department") == "Engineering"
                assert str(widgets.get("Accepted")).lower() in ["yes", "true", "on", "1"]
            else:
                assert not widgets, "Flattened output retained interactive widgets"
                assert "Offline Tester" in text and "繁體中文" in text and "Engineering" in text, "Flattening removed visible field values"
            warnings = fitz.TOOLS.mupdf_warnings(reset=True)
            assert not warnings.strip(), "Native PDF/xref/font error: "+warnings
            row.update({"pass": True, "sha256": digest, "widgetCount": len(widgets), "retainedLinks": [link.get("uri") for link in links], "text": text, "warnings": warnings})
    except Exception as error:
        row["error"] = str(error)
report["pass"] = all(case["pass"] for case in report["cases"])
target = directory / "report.json"
target.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
if report["pass"]:
    (project / "tests" / "forms-independent-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"pass": report["pass"], "cases": [{k: v for k, v in case.items() if k in ["name", "pass", "error", "widgetCount", "retainedLinks"]} for case in report["cases"]], "report": str(target.relative_to(project))}, ensure_ascii=False, indent=2))
raise SystemExit(0 if report["pass"] else 1)
