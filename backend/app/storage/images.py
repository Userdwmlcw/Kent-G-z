"""Fotoğrafı güvenli hâle getirme ve depoya yazma.

1. Sihirli bayt kontrolü (yalnızca JPEG/PNG/WEBP) — dosya adına/başlığa güvenilmez
2. EXIF yönüne göre döndürme, ardından WebP olarak yeniden kodlama → EXIF/GPS/cihaz bilgisi
   gibi tüm meta veriler silinir (KVKK) ve resim kılığındaki betik dosyalar etkisizleşir
3. En uzun kenar 2048 px ile sınırlandırılır; dekompresyon bombalarına karşı piksel sınırı vardır"""

import asyncio
import hashlib
import io
from dataclasses import dataclass
from datetime import datetime

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.errors import AppError
from app.storage import StorageDriver, new_image_key

MAX_DIMENSION = 2048
Image.MAX_IMAGE_PIXELS = 40_000_000


@dataclass(frozen=True, slots=True)
class IncomingFile:
    filename: str
    data: bytes


@dataclass(frozen=True, slots=True)
class StoredPhoto:
    storage_key: str
    mime_type: str
    width: int
    height: int
    size_bytes: int
    sha256: str


def detect_image_type(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _process(file: IncomingFile) -> tuple[bytes, int, int]:
    if detect_image_type(file.data) is None:
        raise AppError("UNSUPPORTED_MEDIA_TYPE", f'"{file.filename}" desteklenmeyen bir dosya türü. Yalnızca JPEG, PNG veya WEBP yükleyin.')
    try:
        with Image.open(io.BytesIO(file.data)) as src:
            img: Image.Image = ImageOps.exif_transpose(src)
            img.thumbnail((MAX_DIMENSION, MAX_DIMENSION))
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            out = io.BytesIO()
            img.save(out, "WEBP", quality=82, method=4)  # meta veri yazılmaz
            return out.getvalue(), img.width, img.height
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise AppError("UNSUPPORTED_MEDIA_TYPE", f'"{file.filename}" okunamadı veya bozuk bir görsel.') from exc


async def store_photos(storage: StorageDriver, files: list[IncomingFile], now: datetime, *, folder: str = "issues") -> list[StoredPhoto]:
    """Fotoğrafları işleyip depoya yazar. Biri başarısız olursa yazılanlar silinir (ya hep ya hiç)."""
    processed = await asyncio.gather(*(asyncio.to_thread(_process, f) for f in files))
    stored: list[StoredPhoto] = []
    try:
        for data, width, height in processed:
            key = new_image_key(now, folder=folder)
            await storage.put(key, data, "image/webp")
            stored.append(StoredPhoto(key, "image/webp", width, height, len(data), hashlib.sha256(data).hexdigest()))
        return stored
    except BaseException:
        await discard_photos(storage, stored)
        raise


async def discard_photos(storage: StorageDriver, photos: list[StoredPhoto]) -> None:
    await asyncio.gather(*(storage.delete(p.storage_key) for p in photos), return_exceptions=True)
