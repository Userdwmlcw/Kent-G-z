"""Hataları yanıt zarfına çeviren FastAPI işleyicileri."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.envelope import fail
from app.core.errors import AppError

log = logging.getLogger("kentgoz.errors")

_HTTP_CODES = {
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "NOT_FOUND",
    413: "PAYLOAD_TOO_LARGE",
    415: "UNSUPPORTED_MEDIA_TYPE",
    429: "RATE_LIMITED",
}


def _loc(loc: tuple[int | str, ...]) -> str:
    parts = [str(p) for p in loc if p not in ("body", "query", "path", "header")]
    return ".".join(parts) or "(root)"


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError) -> JSONResponse:
        details = [{"field": d.field, "issue": d.issue} for d in exc.details] if exc.details else None
        return JSONResponse(fail(exc.code, exc.message, details), status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [{"field": _loc(tuple(e.get("loc", ()))), "issue": str(e.get("msg", ""))} for e in exc.errors()]
        return JSONResponse(fail("VALIDATION_ERROR", "Gönderilen veriler geçersiz.", details), status_code=422)

    @app.exception_handler(IntegrityError)
    async def integrity_error(_: Request, exc: IntegrityError) -> JSONResponse:
        sqlstate = getattr(exc.orig, "sqlstate", None) or getattr(getattr(exc.orig, "__cause__", None), "sqlstate", None)
        if sqlstate == "23505":
            return JSONResponse(fail("CONFLICT", "Bu kayıt zaten mevcut."), status_code=409)
        if sqlstate == "23503":
            return JSONResponse(fail("VALIDATION_ERROR", "İlişkili kayıt bulunamadı."), status_code=422)
        log.exception("Veritabanı bütünlük hatası")
        return JSONResponse(fail("INTERNAL_ERROR", "Beklenmeyen bir hata oluştu."), status_code=500)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(exc.status_code, "VALIDATION_ERROR" if exc.status_code < 500 else "INTERNAL_ERROR")
        message = f"{request.method} {request.url.path} bulunamadı." if exc.status_code in (404, 405) else str(exc.detail)
        return JSONResponse(fail(code, message), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("İşlenmeyen hata", exc_info=exc)
        return JSONResponse(fail("INTERNAL_ERROR", "Beklenmeyen bir hata oluştu."), status_code=500)
