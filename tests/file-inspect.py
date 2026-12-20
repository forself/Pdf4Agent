"""Read back browser downloads using MuPDF, Pillow and OOXML readers independent of the app.

Development prerequisites: python -m pip install pymupdf Pillow python-docx openpyxl python-pptx
"""
from io import BytesIO
import json
from pathlib import Path
import re
import sys

import fitz
from PIL import Image

tool, filename, sequence = sys.argv[1:4]
index = int(sequence)
file = Path(filename)
password = "Local-ui-2026"
evidence = {}


def require(condition, message):
    if not condition:
        raise ValueError(f"{tool}: {message}")


def check_text(text, *markers):
    normalized = re.sub(r"\s+", "", text)
    for marker in markers:
        require(re.sub(r"\s+", "", marker) in normalized, f"missing {marker!r}")
    evidence.setdefault("markers", []).extend(markers)


def page_image(page):
    pixmap = page.get_pixmap(alpha=False)
    return Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)


if file.suffix.lower() == ".pdf":
    with fitz.open(file) as doc:
        if tool == "encrypt":
            require(doc.needs_pass and not doc.authenticate("bad-password"), "unencrypted/wrong password accepted")
            require(doc.authenticate(password), "correct password rejected")
            evidence["encryption"] = doc.metadata["encryption"]
            require("256" in evidence["encryption"], "expected AES-256")
        else:
            require(not doc.needs_pass, "unexpected password required")
        page_text = [p.get_text() for p in doc]
        sizes = [[round(p.rect.width), round(p.rect.height)] for p in doc]
        evidence.update(pages=len(doc), sizes=sizes)
        all_text = "\n".join(page_text)
        source_labels = {
            "merge": ["A1","A2","A3","B1","B2"], "split": ["A1","A2"] if index == 0 else ["A3"],
            "extract": ["A3","A1"], "reorder": ["A3","A2","A1"], "delete": ["A1","A3"],
            "rotate": ["A1","A2","A3"], "encrypt": ["A1","A2","A3"], "decrypt": ["A1","A2","A3"],
        }
        if tool in source_labels:
            labels = source_labels[tool]
            require(len(doc) == len(labels), "unexpected page count")
            for text, label in zip(page_text, labels):
                check_text(text, label)
            if tool == "rotate":
                require([p.rotation for p in doc] == [0,180,180], "wrong rotations")
        elif tool in ("images", "scan"):
            expected_size = [595,420] if tool == "images" else [595,842]
            require(sizes == [expected_size,expected_size] and all(p.get_images() for p in doc), "page size/images")
            for p in doc:
                lo, hi = page_image(p).convert("L").getextrema()
                require(hi - lo > 60, "blank embedded image")
        elif tool == "watermark":
            check_text(page_text[0], "測試文字", "A1")
            require("測試文字" not in "".join(page_text[1:]), "unselected page changed")
        elif tool == "page-numbers":
            for i, text in enumerate(page_text):
                check_text(text, f"P{7+i}/3")
        elif tool == "crop":
            require(sizes == [[520,700]], "CropBox dimensions")
            check_text(all_text, "TOP SECRET 4281")
        elif tool == "compress":
            require(sizes == [[600,800]] and doc[0].get_images() and not all_text.strip(), "image recompression")
            require(page_image(doc[0]).convert("L").getextrema()[0] < 80, "empty raster")
        elif tool == "edit":
            check_text(all_text, "EDIT 文字 2026", "PUBLIC HEADER")
        elif tool == "sign":
            area = page_image(doc[0]).crop((60,320,420,480))
            blue = sum(b > r + 45 and b > g + 20 for r,g,b in area.getdata())
            require(blue > 100 and doc[0].get_images(), "signature not painted")
            evidence["signaturePixels"] = blue
        elif tool == "redact-raster":
            pixel = page_image(doc[0]).getpixel((100,200))
            require(max(pixel)<10 and not all_text.strip() and doc[0].get_images(), "redaction is not burned in")
            require("TOP SECRET" not in str(doc.metadata), "source metadata left in output")
            evidence["redactedRGB"] = pixel
        elif tool == "repair":
            check_text(all_text, "TOP SECRET 4281")
            require(file.read_bytes().rstrip().endswith(b"%%EOF") and not doc.is_repaired, "invalid repaired structure")
        elif tool == "compare":
            metadata = json.loads(doc.metadata["subject"])
            records = metadata if isinstance(metadata,list) else metadata["comparisons"]
            changed = records[0]["changedPixels"]
            require(changed > 0, "missing differences")
            require(doc[0].get_images(), "missing comparison visualization")
            evidence["changedPixels"] = changed
        elif tool == "forms":
            values = {w.field_name:w.field_value for w in doc[0].widgets()}
            require(values["FullName"] == "LOCAL 測試" and values["Department"] == "Engineering" and values["Accepted"] not in ("Off","",None), "wrong field values")
            evidence["fields"] = list(values.keys())
        elif tool == "ocr":
            check_text(all_text.upper(), "OFFLINE OCR TEST", "2026", "HELLO WORLD")
            require(sizes == [[900,500]], "scan geometry changed")
        elif tool == "html":
            ink = sum(page_image(doc[0]).convert("L").histogram()[:150])
            require(ink > 500 and doc[0].get_images(), "empty HTML raster")
            evidence["inkPixels"] = ink
        elif tool in ("docx-pdf","xlsx-pdf","pptx-pdf"):
            expected = {"docx-pdf":["DOCX ORIGINAL TEST 2026","SECOND DOCUMENT PAGE"],
                        "xlsx-pdf":["OFFLINE WORKBOOK 2026","SECOND WORKSHEET"],
                        "pptx-pdf":["SLIDE ONE","SLIDE TWO"]}[tool]
            require(len(doc)==2, "second page missing")
            for text, marker in zip(page_text, expected):
                check_text(text, marker)
            check_text(all_text, "繁體中文")
        elif tool == "redact":
            require("TOP SECRET" not in all_text and "4281" not in all_text, "redacted text still extractable")
            check_text(all_text, "PUBLIC HEADER", "VISIBLE FOOTER")
            require(len(doc) == 1 and sizes == [[600,800]], "page geometry changed")
        elif tool == "optimize":
            require(len(doc) == 1 and sizes == [[600,800]], "page geometry changed")
            check_text(all_text, "PUBLIC HEADER", "TOP SECRET 4281", "VISIBLE FOOTER")
        elif tool == "sanitize":
            check_text(all_text, "OFFLINE APPLICATION FORM")
            require(doc.embfile_count() == 0, "attachments kept")
            require(doc.metadata.get("title") != "Original advanced verification fixture", "metadata kept")
            evidence["links"] = len(doc[0].get_links())
        elif tool == "metadata":
            require(doc.metadata.get("title") == "UI META 2026" and doc.metadata.get("author") == "UI 作者", "metadata not written")
            require(len(doc) == 3, "unexpected page count")
            evidence["metadata"] = {"title": doc.metadata["title"], "author": doc.metadata["author"]}
        elif tool == "bookmarks":
            toc = doc.get_toc()
            require(toc == [[1,"UI Cover",1],[2,"UI Child",2],[1,"UI End",3]], f"unexpected outline {toc}")
            evidence["outline"] = toc
        elif tool == "attachments":
            fixture = (Path(__file__).parent / "fixtures" / "sample.png").read_bytes()
            require(doc.embfile_count() == 1 and doc.embfile_get(0) == fixture, "attachment missing or altered")
            for text, label in zip(page_text, ["A1","A2","A3"]):
                check_text(text, label)
        elif tool == "layout":
            require(len(doc) == 1 and sorted(sizes[0]) == [595,842], "expected one A4 sheet")
            check_text(all_text, "A1", "A2", "A3")
        elif tool == "resize":
            require(len(doc) == 3 and all(sorted(s) == [595,842] for s in sizes), "pages not A4")
            for text, label in zip(page_text, ["A1","A2","A3"]):
                check_text(text, label)
        elif tool == "blank-pages":
            require(len(doc) == 3, "blank page not removed")
            for text, label in zip(page_text, ["A1","A2","A3"]):
                check_text(text, label)
        elif tool == "pdfa":
            xmp = doc.get_xml_metadata()
            require("pdfaid" in xmp, "missing PDF/A identification")
            require(len(doc) == 3, "unexpected page count")
            evidence["pdfaid"] = re.findall(r"pdfaid:(?:part|conformance)[=>\"']+\s*([0-9A-Za-z]+)", xmp)
        else:
            raise ValueError(f"missing PDF verifier for {tool}")
elif tool == "pdf-images":
    with Image.open(file) as image:
        image.load()
        require(image.size==(550,430) and image.format in ("PNG","JPEG"), "wrong image dimensions/format")
        require(image.convert("L").getextrema()[0] < 100, "blank PDF page")
        evidence.update(format=image.format,size=image.size)
elif tool in ("extract-text","pdf-markdown"):
    text=file.read_text(encoding="utf-8-sig")
    check_text(text,"PUBLIC HEADER","TOP SECRET 4281")
    if tool == "pdf-markdown":
        require("#" in text, "missing markdown headings")
elif tool in ("pdf-docx","pdf-xlsx","pdf-pptx"):
    # Edit a real document object, serialize it and reopen it in-memory.
    saved = BytesIO()
    if tool=="pdf-docx":
        from docx import Document
        obj=Document(file)
        text="\n".join(p.text for p in obj.paragraphs)
        first=obj.paragraphs[0]; first.add_run("FILEEDIT")
        obj.save(saved); saved.seek(0)
        require("FILEEDIT" in Document(saved).paragraphs[0].text, "Word edit lost")
    elif tool=="pdf-xlsx":
        from openpyxl import load_workbook
        obj=load_workbook(file)
        text="\n".join(str(value) for s in obj for row in s.values for value in row if value is not None)
        obj.worksheets[0]["ZZ1"]="FILEEDIT";obj.save(saved);saved.seek(0)
        require(load_workbook(saved).worksheets[0]["ZZ1"].value=="FILEEDIT", "Excel edit lost")
    else:
        from pptx import Presentation
        obj=Presentation(file)
        shapes=[sh for slide in obj.slides for sh in slide.shapes if sh.has_text_frame]
        text="\n".join(sh.text for sh in shapes)
        shapes[0].text="FILEEDIT";obj.save(saved);saved.seek(0)
        require(any(sh.has_text_frame and sh.text=="FILEEDIT" for sh in Presentation(saved).slides[0].shapes), "PowerPoint edit lost")
    check_text(text,"R3 LAST PAGE","R1 ORIGINAL PAGE")
    require(text.find("R3")<text.find("R1") and "R2 TABLE PAGE" not in text, "selection/order incorrect")
    evidence["editedAndReopened"]=True
else:
    raise ValueError(f"missing verifier for {tool} / {file.suffix}")
print(json.dumps(evidence,ensure_ascii=True))
