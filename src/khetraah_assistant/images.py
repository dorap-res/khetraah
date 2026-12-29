"""Bounded image processing for a single conversation turn. No persistent upload store."""

import base64
from io import BytesIO

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps
from starlette.concurrency import run_in_threadpool

MAX_IMAGES = 4
MAX_FILE = 6 * 1024 * 1024
MAX_PIXELS = 20_000_000
MAX_TOTAL = 12 * 1024 * 1024
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}


def normalize(data: bytes, mime: str) -> str:
    try:
        with Image.open(BytesIO(data), formats=[FORMATS[mime]]) as source:
            if source.width * source.height > MAX_PIXELS:
                raise HTTPException(413, "Image dimensions are too large")
            if getattr(source, "is_animated", False):
                raise HTTPException(415, "Use a still photo")
            source.thumbnail((1280, 1280))
            frame = ImageOps.exif_transpose(source).convert("RGB")
            # Never pass through the original bytes, filenames or EXIF location data.
            frame.info.clear()
            out = BytesIO()
            frame.save(out, format="JPEG", quality=84)
            return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode("ascii")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(415, "Unreadable photo") from exc


async def prepare(files: list[UploadFile]) -> list[str]:
    if not 1 <= len(files) <= MAX_IMAGES:
        raise HTTPException(413, "Choose one to four photos")
    remaining = MAX_TOTAL
    images = []
    for file in files:
        mime = file.content_type or ""
        if mime not in FORMATS:
            raise HTTPException(415, "Use JPEG, PNG or WebP")
        raw = await file.read(min(remaining, MAX_FILE) + 1)
        remaining -= len(raw)
        if len(raw) > MAX_FILE or remaining < 0:
            raise HTTPException(413, "Photo upload exceeds size limits")
        images.append(await run_in_threadpool(normalize, raw, mime))
    if sum(map(len, images)) > 9_000_000:
        raise HTTPException(413, "Choose smaller photos")
    return images
