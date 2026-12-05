"""Build local-only scan fragments from manually transcribed public records.

python tests/handwriting-corpus.py --fetch
python tests/handwriting-corpus.py  # repeat offline from cached originals
"""
import argparse
import hashlib
import io
import json
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = Path(__file__).with_suffix(".json")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def local_source(source, path, fetch):
    if not path.is_file():
        if not fetch:
            raise FileNotFoundError(f"Missing cached {path.name}; use --fetch.")
        request = urllib.request.Request(source["url"], headers={
            "User-Agent": "Pdf4Agent/1.0 (https://github.com/forself/Pdf4Agent; benchmark)"
        })
        with urllib.request.urlopen(request, timeout=90) as response:
            raw = response.read()
        if sha(raw) != source["sha256"]:
            raise ValueError(f"Changed upstream source: {path.name}")
        path.write_bytes(raw)
    if sha(path.read_bytes()) != source["sha256"]:
        raise ValueError(f"Source digest mismatch: {path.name}")


def chalkboard(out, fetch):
    from PIL import Image

    source = json.loads(MANIFEST.with_name("handwriting-chalkboard.json").read_text(encoding="utf8"))
    original = out / "menu0.jpg"
    local_source(source, original, fetch)
    area = fitz.Rect(source["clip"])
    density = source["pixelsPerPoint"]
    with Image.open(original) as photo:
        if list(photo.size) != source["imageSize"]:
            raise ValueError("Incorrect chalkboard photo dimensions")
        image = io.BytesIO()
        photo.crop(tuple(source["clip"])).convert("RGB").save(image, format="PNG")
    width, height = area.width / density, area.height / density
    name = source["id"] + ".pdf"
    with fitz.open() as doc:
        page = doc.new_page(width=width, height=height)
        page.insert_image(page.rect, stream=image.getvalue())
        doc.save(out / name, deflate=True, no_new_id=True)
    rows = []
    for text, box in source["rows"]:
        x0, y0, x1, y1 = box
        if not area.contains(fitz.Rect(box)):
            raise ValueError("Chalkboard row outside crop")
        rows.append({"text": text, "box": [(x0 - area.x0) / density, (y0 - area.y0) / density,
                                          (x1 - area.x0) / density, (y1 - area.y0) / density]})
    sample = {"id": source["id"], "writer": source["writer"], "split": "external", "pdf": name,
              "width": width, "height": height, "rows": rows, "layout": "contiguous-photograph-region",
              "sourceSHA256": source["sha256"], "sourceClipPixels": source["clip"]}
    (out / "corpus.json").write_text(json.dumps({"samples": [sample]}, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print("Prepared the external chalkboard diagnostic (three rows).")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--chalkboard", action="store_true", help="Build the separate external photo challenge.")
    ap.add_argument("--fetch", action="store_true")
    args = ap.parse_args()
    if args.out is None:
        args.out = ROOT / "output" / ("handwriting-corpus-external" if args.chalkboard else "handwriting-corpus")
    args.out.mkdir(parents=True, exist_ok=True)
    if args.chalkboard:
        chalkboard(args.out, args.fetch)
        return
    manifest = json.loads(MANIFEST.read_text(encoding="utf8"))
    samples = []
    for source in manifest["sources"]:
        writer = source["id"]
        path = args.out / (writer + ".pdf")
        local_source(source, path, args.fetch)
        with fitz.open(path) as doc:
            for region in source["regions"]:
                page = doc[region["page"] - 1]
                clip = fitz.Rect(region["clip"])
                if not page.rect.contains(clip):
                    raise ValueError(f"Invalid crop rectangle: {writer}")
                # Preserve form lines, spacing, background, aspect ratio and contrast.
                # Normalize at 288 dpi; upstream 200/400 dpi scans retain different native detail.
                image = page.get_pixmap(matrix=fitz.Matrix(4, 4), clip=clip, alpha=False)
                name = writer + "-" + region["id"]
                pdfname = name + ".pdf"
                width, height = clip.width + 16, clip.height + 16
                with fitz.open() as composed:
                    outpage = composed.new_page(width=width, height=height)
                    outpage.insert_image(fitz.Rect(8, 8, width - 8, height - 8), stream=image.tobytes("png"))
                    composed.save(args.out / pdfname, deflate=True, no_new_id=True)
                rows = []
                for text, coords in region["rows"]:
                    if not clip.contains(fitz.Rect(coords)):
                        raise ValueError(f"Out-of-bounds row in {name}: {coords}")
                    x0, y0, x1, y1 = coords
                    rows.append({"text": text, "box": [x0 - clip.x0 + 8, y0 - clip.y0 + 8,
                                                       x1 - clip.x0 + 8, y1 - clip.y0 + 8]})
                samples.append({"id": name, "writer": writer, "split": source["split"], "pdf": pdfname,
                                "width": width, "height": height, "rows": rows, "layout": "contiguous-source-region",
                                "sourceSHA256": source["sha256"], "sourcePage": region["page"],
                                "sourceClipPoints": region["clip"]})
    (args.out / "corpus.json").write_text(json.dumps({"samples": samples}, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf8")
    print(f"{len(manifest['sources'])} writers, {len(samples)} scan fragments, {sum(len(s['rows']) for s in samples)} rows")


if __name__ == "__main__":
    main()
