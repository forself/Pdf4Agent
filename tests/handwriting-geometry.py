"""Check OCR on image-only PDFs with rotated, cropped, offset and scaled page coordinates.

Run python tests/handwriting-geometry.py [--pack path/to/model.zip] from the repo.
Requires Python with PyMuPDF, Pillow, Playwright, and a locally installed Chrome.
"""
import argparse
import base64
import io
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import fitz
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "handwriting-geometry"
SIZE = (320, 210)
ROWS = [("OPEN DATA", 24, 64), ("HELLO WORLD", 101, 158)]
CASES = [(0, 1), (90, 1), (180, 1), (270, 1), (90, 2), (270, 1.25)]
ALL_CASES = CASES + [(180, 2)]  # Last page has a stale invisible OCR layer.


def create_fixture():
    pixels = Image.new("RGB", (SIZE[0] * 3, SIZE[1] * 3), "white")
    draw = ImageDraw.Draw(pixels)
    font = ImageFont.truetype(str(ROOT / "fonts/NotoSansTC-Regular.otf"), 78)
    for text, left, baseline in ROWS:
        draw.text((left * 3, baseline * 3), text, anchor="ls", font=font, fill="black")
    buf = io.BytesIO()
    pixels.save(buf, format="PNG")
    with fitz.open() as doc:
        for index, (rotation, unit) in enumerate(ALL_CASES):
            width, height = SIZE if rotation in (0, 180) else SIZE[::-1]
            left, bottom = 27.25, 46.5
            right, top = left + width / unit, bottom + height / unit
            page = doc.new_page()
            page.insert_image(page.rect, stream=buf.getvalue())
            name = page.get_images(full=True)[0][7]
            doc.xref_set_key(page.xref, "MediaBox", f"[-12.75 9 {right+15} {top+21}]")
            doc.xref_set_key(page.xref, "CropBox", f"[{left} {bottom} {right} {top}]")
            doc.xref_set_key(page.xref, "Rotate", str(rotation))
            doc.xref_set_key(page.xref, "UserUnit", str(unit))
            # Counterrotate the picture so all pages look identical when displayed upright.
            matrix = {
                0: (right-left, 0, 0, top-bottom, left, bottom),
                90: (0, top-bottom, left-right, 0, right, bottom),
                180: (left-right, 0, 0, bottom-top, right, top),
                270: (0, bottom-top, right-left, 0, left, top),
            }[rotation]
            command = "q " + " ".join(map(str, matrix)) + f" cm /{name} Do Q"
            if index == len(CASES):
                page.insert_font(fontname="helv")
                command += "\nBT /helv 6 Tf 3 Tr 1 0 0 1 44 72 Tm (STALE OCR) Tj ET"
            doc.update_stream(page.get_contents()[0], command.encode("ascii"))
        doc.save(OUT / "source.pdf", deflate=True)


class QuietFiles(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def process(pack):
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietFiles, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel=os.environ.get("PDF4AGENT_BROWSER_CHANNEL", "chrome"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/api/runner.html")
            page.wait_for_function("!!window.pdf4agent")
            page.evaluate("() => {const i=document.body.appendChild(document.createElement('input'));i.type='file';i.multiple=true}")
            page.locator("input").set_input_files([OUT / "source.pdf", pack])
            response = page.evaluate("""async () => {
                const [scan, model] = document.querySelector('input').files;
                const result = await window.pdf4agent.run({tool:'ocr',
                    files:[{name:scan.name,bytes:scan}],
                    options:{ocrMode:'handwriting',handwritingPack:{name:model.name,bytes:model}}});
                const bytes = result.outputs[0].bytes;
                const pdfjs = await import('/vendor/pdfjs/pdf.mjs');
                pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
                const doc=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;
                const geometry=[];
                for(let n=1;n<=doc.numPages;n++){
                    const p=await doc.getPage(n), v=p.getViewport({scale:1}), items=[];
                    for(const item of (await p.getTextContent()).items){
                        if (!item.str.trim()) continue;
                        const t=pdfjs.Util.transform(v.transform,item.transform);
                        const length=item.width*Math.hypot(t[0],t[1])/Math.hypot(item.transform[0],item.transform[1]);
                        items.push({text:item.str,x:t[4],y:t[5],width:length,angle:Math.atan2(t[1],t[0])});
                    }
                    geometry.push({width:v.width,height:v.height,items});
                }
                await doc.destroy();
                const reader=new FileReader();
                const encoded=new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error)});
                reader.readAsDataURL(new Blob([bytes]));
                return {encoded:await encoded,geometry};
            }""")
            (OUT / "result.pdf").write_bytes(base64.b64decode(response["encoded"]))
            browser.close()
            return response["geometry"]
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def verify(geometry):
    rendered = []
    with fitz.open(OUT / "source.pdf") as original, fitz.open(OUT / "result.pdf") as result:
        assert len(original) == len(result) == len(geometry) == len(ALL_CASES)
        for i, (source, dest, view) in enumerate(zip(original, result, geometry)):
            label = f"page {i+1} (rotation, UserUnit)={ALL_CASES[i]}"
            assert (view["width"], view["height"]) == SIZE, (label, view)
            source_image, dest_image = source.get_images(), dest.get_images()
            assert len(source_image) == len(dest_image) == 1, label
            before = source.get_pixmap(alpha=False).pil_image()
            after = dest.get_pixmap(alpha=False).pil_image()
            assert before.size == after.size == SIZE, (label, before.size, after.size)
            delta = ImageChops.difference(before, after)
            if i < len(CASES):
                assert not source.get_text().strip(), label
                for key in ("MediaBox", "CropBox", "Rotate", "UserUnit"):
                    assert original.xref_get_key(source.xref, key) == result.xref_get_key(dest.xref, key), (label, key)
                assert original.xref_stream_raw(source_image[0][0]) == result.xref_stream_raw(dest_image[0][0]), label
                assert delta.getbbox() is None, label + " changed rendered image"
                rendered.append(before)
            else:
                assert "STALE OCR" in source.get_text() and "STALE" not in dest.get_text(), label
                assert max(ImageStat.Stat(delta).mean) < 2, label + " changed scan appearance"
            assert len(view["items"]) == len(ROWS), (label, view)
            for row, item in zip(ROWS, view["items"]):
                text, _, baseline = row
                assert item["text"].replace(" ", "") == text.replace(" ", "") and abs(item["angle"]) < .01, (label, item)
                assert text.replace(" ", "") in dest.get_text().replace(" ", "").replace("\n", ""), (label, dest.get_text())
                upper = baseline - 35
                band = before.crop((0, upper, SIZE[0], baseline + 6)).convert("L").point(lambda v: 255 if v < 160 else 0)
                x0, y0, x1, y1 = band.getbbox()
                assert abs(item["x"] - x0) <= 10, (label, item, x0)
                assert abs(item["x"] + item["width"] - x1) <= 10, (label, item, x1)
                assert y0 + upper < item["y"] <= y1 + upper + 10, (label, item, upper + y0, upper + y1)
    overview = Image.new("RGB", (SIZE[0] * 3, SIZE[1] * 2), "white")
    for i, surface in enumerate(rendered):
        overview.paste(surface, ((i % 3) * SIZE[0], (i // 3) * SIZE[1]))
    overview.save(OUT / "scan-pages.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, default=ROOT / "dist/Pdf4Agent-handwriting.zip")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    create_fixture()
    observed = process(args.pack.resolve())
    (OUT / "geometry.json").write_text(json.dumps(observed, indent=2), encoding="utf-8")
    verify(observed)
    print(f"PASS {len(CASES)} image-only pages retained their dimensions, boxes, original image stream and rendered pixels. Replaced stale OCR on a rotated page. Verified 14 OCR line positions.")
