"""JSON veya multipart/form-data gövdesini tek biçimde okuma ve Pydantic ile doğrulama."""

import re
from dataclasses import dataclass, field
from typing import Any

from fastapi import Request
from pydantic import BaseModel, ValidationError
from starlette.datastructures import UploadFile

from app.core.errors import AppError, ErrorDetail
from app.storage.images import IncomingFile

_IDEMPOTENCY = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


@dataclass(slots=True)
class ParsedBody:
    fields: dict[str, Any]
    files: dict[str, list[IncomingFile]] = field(default_factory=dict)


async def read_body(request: Request, *, file_fields: tuple[str, ...], max_files: int, max_file_mb: float) -> ParsedBody:
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("multipart/form-data"):
        form = await request.form(max_files=max_files + 1, max_fields=30, max_part_size=1024 * 1024)
        fields: dict[str, Any] = {}
        files: dict[str, list[IncomingFile]] = {}
        try:
            for key, value in form.multi_items():
                if isinstance(value, UploadFile):
                    if key not in file_fields:
                        raise AppError("VALIDATION_ERROR", f"Beklenmeyen dosya alanı: {key}", details=[ErrorDetail(key, "unexpected_file_field")])
                    data = await value.read(int(max_file_mb * 1024 * 1024) + 1)
                    if len(data) > max_file_mb * 1024 * 1024:
                        raise AppError("PAYLOAD_TOO_LARGE", f'"{value.filename}" {max_file_mb:g} MB sınırını aşıyor.')
                    files.setdefault(key, []).append(IncomingFile(value.filename or key, data))
                else:
                    fields[key] = value
        finally:
            await form.close()
        total = sum(len(v) for v in files.values())
        if total > max_files:
            raise AppError("VALIDATION_ERROR", f"En fazla {max_files} fotoğraf yükleyebilirsiniz.", details=[ErrorDetail(file_fields[0], "too_many")])
        return ParsedBody(fields, files)
    if content_type.startswith("application/json") or not content_type:
        try:
            raw = await request.json() if await request.body() else {}
        except ValueError as exc:
            raise AppError("VALIDATION_ERROR", "Geçersiz JSON gövdesi.") from exc
        if not isinstance(raw, dict):
            raise AppError("VALIDATION_ERROR", "Gövde bir JSON nesnesi olmalı.")
        return ParsedBody(raw)
    raise AppError("UNSUPPORTED_MEDIA_TYPE", "İçerik türü application/json veya multipart/form-data olmalı.")


def validate[M: BaseModel](model: type[M], raw: Any) -> M:
    try:
        return model.model_validate(raw)
    except ValidationError as exc:
        details = [ErrorDetail(".".join(str(p) for p in e["loc"]) or "(root)", e["msg"]) for e in exc.errors()]
        raise AppError("VALIDATION_ERROR", "Gönderilen veriler geçersiz.", details=details) from exc


def idempotency_key(request: Request) -> str | None:
    key = request.headers.get("idempotency-key")
    if key is None:
        return None
    key = key.strip()
    if not _IDEMPOTENCY.fullmatch(key):
        raise AppError("VALIDATION_ERROR", "Idempotency-Key 8–64 karakter, harf/rakam/-/_ olmalı", details=[ErrorDetail("Idempotency-Key", "invalid")])
    return key
