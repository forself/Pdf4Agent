"""Build or verify the optional GLM-OCR STORE archive with bounded memory."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import struct
import tempfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "output/glm-cache"
DIST = ROOT / "dist"
ZIP = DIST / "Pdf4Agent-glm-ocr.zip"
INFO = ROOT / "js/glm-pack-info.js"
MANIFEST = ROOT / "licenses/glm-pack.json"
CHUNK = 16 * 1024 * 1024
BUFFER = 1024 * 1024
PREFIX = "globalThis.Pdf4AgentGlmPackInfo = "


def sha(stream):
    h = hashlib.sha256()
    for block in iter(lambda: stream.read(BUFFER), b""):
        h.update(block)
    return h.hexdigest()


def file_matches(path, spec):
    if not path.is_file() or path.stat().st_size != spec["bytes"]:
        return False
    with path.open("rb") as stream:
        return sha(stream) == spec["sha256"]


def get_source(spec):
    path = ROOT / spec["local"] if "local" in spec else CACHE / spec["path"]
    if file_matches(path, spec):
        return path
    if "local" in spec:
        raise ValueError(f"Repository notice missing or changed: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
    try:
        for attempt in range(3):
            try:
                print(f"Fetching {spec['path']} ({spec['bytes']:,} bytes)", flush=True)
                req = urllib.request.Request(spec["url"], headers={"User-Agent": "Pdf4Agent GLM package builder"})
                with urllib.request.urlopen(req, timeout=120) as response, temp.open("wb") as out:
                    shutil.copyfileobj(response, out, BUFFER)
                if not file_matches(temp, spec):
                    raise ValueError(f"Upstream content mismatch: {spec['path']}")
                os.replace(temp, path)
                return path
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)
    finally:
        temp.unlink(missing_ok=True)


def specs(manifest):
    assets = {}
    for item in manifest["assets"]:
        name = item["path"]
        if name in assets or not name.startswith(("runtime/", "model/", "licenses/", "sources/")) or "\\" in name or ".." in name.split("/"):
            raise ValueError("Invalid archive path: " + name)
        assets[name] = item
    local_files = {"SOURCES.json": MANIFEST, "LICENSE-Pdf4Agent.txt": ROOT / "LICENSE"}
    for lang in ("en", "zh-TW"):
        local_files[f"README.{lang}.md"] = ROOT / f"licenses/glm-pack/README.{lang}.md"
    for name, path in local_files.items():
        with path.open("rb") as stream:
            assets[name] = dict(path=name, local=path.relative_to(ROOT).as_posix(), bytes=path.stat().st_size, sha256=sha(stream))
    return dict(sorted(assets.items()))


def build(output, assets):
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_STORED) as archive:
        for name, spec in assets.items():
            entry = zipfile.ZipInfo(name, date_time=(2000, 1, 1, 0, 0, 0))
            entry.create_system = 0
            entry.external_attr = 0o100644 << 16
            with get_source(spec).open("rb") as source, archive.open(entry, "w") as target:
                shutil.copyfileobj(source, target, BUFFER)


def verify_source_correspondence(archive, manifest, assets):
    eigen_revision = "1d8b82b0740839c0de7f1242a3585e3390ff5f33"
    def check(name, markers):
        data = archive.read(name)
        if not all(value.encode() in data for value in markers):
            raise ValueError("Source/build correspondence failed: " + name)
    check("sources/onnxruntime/cmake/deps.txt", [eigen_revision, "json;", "v3.11.3", "v3.0.1", "v20260818.211311"])
    check("sources/onnxruntime/cmake/vcpkg-ports/eigen3/portfile.cmake", [eigen_revision])
    check("sources/onnxruntime/tools/ci_build/build_args.py", ["emsdk_version", 'default="4.0.23"'])
    for header in ("Barrier.h", "EigenNonBlockingThreadPool.h"):
        check("sources/onnxruntime/include/onnxruntime/core/platform/" + header, ["Public License v. 2.0"])
    check("runtime/ort-wasm-simd-threaded.asyncify.wasm", ["git-commit-id=" + manifest["onnxRuntime"][:9]])
    with zipfile.ZipFile(io.BytesIO(archive.read("sources/Eigen-source.zip"))) as eigen:
        prefix = "eigen-" + eigen_revision + "/"
        for name in ("COPYING.MPL2", "Eigen/Core", "Eigen/src/Core/Matrix.h"):
            if not eigen.read(prefix + name):
                raise ValueError("Missing Eigen source " + name)
    if eigen_revision not in assets["sources/Eigen-source.zip"]["url"]:
        raise ValueError("Eigen source revision mismatch")


def validate(output, manifest, assets):
    entries = []
    with output.open("rb") as raw, zipfile.ZipFile(output) as archive:
        if archive.namelist() != list(assets):
            raise ValueError("Unexpected/missing archive entry or order")
        for entry in archive.infolist():
            spec = assets[entry.filename]
            with archive.open(entry) as member:
                if entry.compress_type != zipfile.ZIP_STORED or entry.file_size != spec["bytes"] or sha(member) != spec["sha256"]:
                    raise ValueError("Corrupt entry: " + entry.filename)
            if entry.filename.startswith(("model/", "runtime/")):
                raw.seek(entry.header_offset)
                head = raw.read(30)
                name_len, extra_len = struct.unpack_from("<HH", head, 26)
                if head[:4] != b"PK\x03\x04" or raw.read(name_len).decode() != entry.filename:
                    raise ValueError("Invalid local header: " + entry.filename)
                entries.append(dict(path=entry.filename, offset=entry.header_offset+30+name_len+extra_len,
                                    bytes=entry.file_size, sha256=spec["sha256"]))
        verify_source_correspondence(archive, manifest, assets)
        raw.seek(0)
        whole = hashlib.sha256()
        chunks = []
        for block in iter(lambda: raw.read(CHUNK), b""):
            whole.update(block)
            chunks.append(hashlib.sha256(block).hexdigest())
    return dict(version=manifest["version"], bytes=output.stat().st_size, sha256=whole.hexdigest(),
                chunkBytes=CHUNK, chunkSHA256=chunks, files=entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--build", action="store_true")
    mode.add_argument("--verify", action="store_true")
    parser.add_argument("--zip", type=Path, default=ZIP, help="Verify an alternate copy against the release index")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_bytes())
    assets = specs(manifest)
    if args.build:
        DIST.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=DIST, suffix=".zip", delete=False) as stream:
            pending = Path(stream.name)
        try:
            build(pending, assets)
            data = validate(pending, manifest, assets)
            pending.replace(ZIP)
        finally:
            pending.unlink(missing_ok=True)
        INFO.write_bytes((PREFIX + json.dumps(data, indent=2) + ";\n").encode())
        ZIP.with_suffix(".zip.sha256").write_bytes(f"{data['sha256']}  {ZIP.name}\n".encode())
    else:
        data = validate(args.zip, manifest, assets)
        published = INFO.read_text(encoding="utf8")
        if published != PREFIX + json.dumps(data, indent=2) + ";\n":
            raise ValueError("Published file index, archive SHA-256 or chunk hashes differ")
        if ZIP.with_suffix(".zip.sha256").read_text().strip() != f"{data['sha256']}  {ZIP.name}":
            raise ValueError("Published checksum differs")
    print(f"PASS {len(assets)} entries, {len(data['files'])} runtime/model assets, {len(data['chunkSHA256'])} verified blocks, {data['bytes']:,} bytes, SHA-256 {data['sha256']}")


if __name__ == "__main__":
    main()

