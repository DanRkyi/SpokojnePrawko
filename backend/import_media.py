"""Fetch only required members of official ZIPs, verify CRC, and make browser media.

python -m backend.import_media --workers 6
Repeat safely to resume interrupted work. Converted assets are committed one at a time.
"""
import argparse
import hashlib
import io
import json
import re
import subprocess
import tempfile
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import imageio_ffmpeg
from PIL import Image
from remotezip import RemoteZip

from backend.database import MEDIA_DIR, connect, initialize

SOURCES = (
    "https://www.gov.pl/pliki/mi/multimedia_do_pytan.zip",
    "https://www.gov.pl/attachment/71d22a89-4c2d-4b08-9f47-99286bb0c964",
)
_local = threading.local()


def normalized(name):
    return unicodedata.normalize("NFC", name.replace("\\", "/").rsplit("/", 1)[-1]).casefold()


def read_member(url, member):
    if not hasattr(_local, "archives"):
        _local.archives = {}
    for attempt in range(3):
        try:
            if url not in _local.archives:
                _local.archives[url] = RemoteZip(url, timeout=90)
            archive = _local.archives[url]
            info = archive.getinfo(member)
            if info.file_size > 150_000_000:
                raise ValueError(f"Unexpected media size: {member}")
            return archive.read(member)  # ZipFile checks the member CRC.
        except Exception:
            if url in _local.archives:
                _local.archives.pop(url).close()
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def convert(name, url, member):
    data = read_member(url, member)
    digest = hashlib.sha256(data).hexdigest()
    kind = "video" if Path(name).suffix.lower() in {".wmv", ".mp4", ".avi"} else "image"
    filename = digest + (".mp4" if kind == "video" else ".jpg")
    destination = MEDIA_DIR / filename
    duration = 0.0
    with tempfile.TemporaryDirectory(dir=MEDIA_DIR) as tmp:
        output = Path(tmp) / filename
        if kind == "image":
            with Image.open(io.BytesIO(data)) as picture:
                picture.convert("RGB").save(output, "JPEG", quality=95)
        else:
            source = Path(tmp) / "source.wmv"
            source.write_bytes(data)
            ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
            subprocess.run([ffmpeg, "-nostdin", "-v", "error", "-y", "-i", str(source),
                            "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast",
                            "-crf", "20", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                            "-c:a", "aac", "-movflags", "+faststart", "-threads", "2", str(output)],
                           check=True, capture_output=True, timeout=180)
            probe = subprocess.run([ffmpeg, "-i", str(output)], capture_output=True, text=True, timeout=30)
            match = re.search(r"Duration: (\d+):(\d+):([\d.]+)", probe.stderr)
            if not match:
                raise ValueError(f"Cannot determine video duration: {name}")
            duration = int(match[1]) * 3600 + int(match[2]) * 60 + float(match[3])
            if not 0 < duration < 180:
                raise ValueError(f"Unexpected video duration: {name}")
        output.replace(destination)
    with connect() as connection, connection:
        connection.execute("INSERT OR REPLACE INTO media_assets VALUES (?, ?, ?, ?, ?, ?)",
                           (name, filename, kind, duration, url, digest))
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=6, choices=range(1, 9))
    args = parser.parse_args()
    initialize()
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    index = {}
    for url in SOURCES:
        with RemoteZip(url, timeout=90) as archive:
            for info in archive.infolist():
                if not info.is_dir():
                    key = normalized(info.filename)
                    # The supplementary archive overrides matching names from the original.
                    index[key] = (url, info.filename)
    with connect() as connection:
        wanted = [row[0] for row in connection.execute("SELECT DISTINCT media FROM questions WHERE media != ''")]
        existing = {row["original_name"] for row in connection.execute("SELECT * FROM media_assets")
                    if (MEDIA_DIR / row["filename"]).is_file()}
    missing = [name for name in wanted if normalized(name) not in index]
    pending = [name for name in wanted if name not in existing and normalized(name) in index]
    print(json.dumps({"required_files": len(wanted), "already_ready": len(existing), "to_import": len(pending),
                      "not_in_archives": missing}, ensure_ascii=False), flush=True)
    failures = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(convert, name, *index[normalized(name)]): name for name in pending}
        for count, future in enumerate(as_completed(futures), 1):
            try:
                future.result()
            except Exception as error:
                failures.append({"name": futures[future], "error": str(error)})
                print(f"ERROR {futures[future]}: {error}", flush=True)
            if count % 50 == 0 or count == len(futures):
                print(f"Processed {count}/{len(futures)}; failures: {len(failures)}", flush=True)
    report = {"required": len(wanted), "imported": len(pending) - len(failures),
              "missing": missing, "failures": failures, "sources": SOURCES}
    (MEDIA_DIR.parent / "media-import-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False), flush=True)
    if missing or failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
