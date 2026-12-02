"""Tüm yanıtların ortak zarfı: {success, data} veya {success:false, error}."""

from typing import Any

from pydantic import BaseModel


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[dict[str, str]] | None = None


class Envelope[T](BaseModel):
    success: bool = True
    data: T


class ErrorEnvelope(BaseModel):
    success: bool = False
    error: ErrorBody


def ok[T](data: T) -> dict[str, Any]:
    return {"success": True, "data": data}


def fail(code: str, message: str, details: list[dict[str, str]] | None = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message}
    if details:
        error["details"] = details
    return {"success": False, "error": error}
