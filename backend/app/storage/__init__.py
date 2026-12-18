"""Dosya depolama soyutlaması — üretimde S3/MinIO sürücüsüyle değiştirilebilir."""

import asyncio
import re
from datetime import datetime
from pathlib import Path
from typing import Protocol
from uuid import uuid4

_KEY_PATTERN = re.compile(r"^(issues|aerial)/\d{4}/\d{2}/[0-9a-f-]{36}\.(webp|jpg|png)$")


def is_valid_storage_key(key: str) -> bool:
    return bool(_KEY_PATTERN.fullmatch(key))


def new_image_key(now: datetime, extension: str = "webp", *, folder: str = "issues") -> str:
    return f"{folder}/{now:%Y}/{now:%m}/{uuid4()}.{extension}"


class StorageDriver(Protocol):
    async def put(self, key: str, data: bytes, content_type: str) -> None: ...
    async def get(self, key: str) -> bytes: ...
    async def delete(self, key: str) -> None: ...
    def public_url(self, key: str) -> str: ...


class LocalDiskStorage:
    def __init__(self, root_dir: str, url_prefix: str = "/api/v1/media") -> None:
        self.root = Path(root_dir).resolve()
        self.url_prefix = url_prefix

    def _resolve(self, key: str) -> Path:
        if not is_valid_storage_key(key):
            raise ValueError(f"Geçersiz depolama anahtarı: {key}")
        full = (self.root / key).resolve()
        if not full.is_relative_to(self.root):
            raise ValueError("Depolama kökü dışına erişim engellendi.")
        return full

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        path = self._resolve(key)

        def write() -> None:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as fh:
                fh.write(data)

        await asyncio.to_thread(write)

    async def get(self, key: str) -> bytes:
        return await asyncio.to_thread(self._resolve(key).read_bytes)

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self._resolve(key).unlink, missing_ok=True)

    def public_url(self, key: str) -> str:
        return f"{self.url_prefix}/{key}"
