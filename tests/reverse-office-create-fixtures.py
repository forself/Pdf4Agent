"""Original PDF fixtures for PDF -> editable Office end-to-end verification."""
from pathlib import Path
import hashlib
import json
import subprocess
import fitz
from PIL import Image, ImageDraw, ImageFont

project = Path(__file__).resolve().parent.parent
directory = project / "tests" / "fixtures"
directory.mkdir(exist_ok=True)
font = project / "fonts" / "NotoSansTC-Regular.otf"
font_candidates = [Path("C:/Windows/Fonts/arialbd.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")]
scan_font = next((path for path in font_candidates if path.exists()), None)
if scan_font is None:
    raise RuntimeError("An Arial Bold or DejaVu Sans Bold font is needed for the original scan fixture")
scan = Image.new("RGB", (1800, 1000), "white")
draw = ImageDraw.Draw(scan)
for text, y, size in [("SCANNED REVERSE", 150, 110), ("DOCUMENT 2026", 360, 110), ("EDITABLE AFTER OCR", 580, 95)]:
    draw.text((95, y), text, font=ImageFont.truetype(str(scan_font), size), fill="black")
scan_image = directory / "reverse-office-scan.png"
scan.save(scan_image, optimize=True)

subprocess.run(['node', str(project / 'tests' / 'reverse-office-build-pdf.mjs')], check=True, cwd=project)
target = directory / 'reverse-office-source.pdf'

fitz.TOOLS.mupdf_warnings(reset=True)
with fitz.open(target) as reopened:
    pages = [item.get_text().replace('\u00a0', ' ') for item in reopened]
    assert "繁體中文 日本語" in pages[0]
    assert 'Café & <Invoice> "quoted" O\'Reilly 2026' in pages[0]
    assert "€ 12.50 ± 3 × 4 ÷ 2 – —" in pages[0]
    assert "ALPHA" in pages[1] and "20.25" in pages[1]
    assert "R3 LAST PAGE" in pages[2]
    assert not pages[3].strip(), "The scan must not have a pre-existing text layer"
    reopened[0].get_pixmap().save(directory / "reverse-office-source-page1.png")
    warnings = fitz.TOOLS.mupdf_warnings(reset=True)
    assert not warnings.strip(), warnings
metadata = {"file": str(target.relative_to(project)), "pages": 4, "textPages": [1, 2, 3], "imageOnlyPages": [4], "sha256": hashlib.sha256(target.read_bytes()).hexdigest(), "bytes": target.stat().st_size, "text": pages, "nativeWarnings": warnings}
(project / "tests" / "reverse-office-fixture-report.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({key: metadata[key] for key in ["file", "pages", "bytes", "sha256", "nativeWarnings"]}, ensure_ascii=False, indent=2))
