"""Uygulama hataları ve yanıt zarfına dönüştürülmeleri."""

from dataclasses import dataclass
from typing import Literal

ErrorCode = Literal[
    "VALIDATION_ERROR",
    "UNAUTHORIZED",
    "INVALID_CREDENTIALS",
    "FORBIDDEN",
    "EMAIL_NOT_VERIFIED",
    "NOT_FOUND",
    "CONFLICT",
    "VERSION_CONFLICT",
    "INVALID_TRANSITION",
    "OUT_OF_SERVICE_AREA",
    "LOW_LOCATION_ACCURACY",
    "CATEGORY_INACTIVE",
    "TEAM_INACTIVE",
    "TEAM_DEPARTMENT_MISMATCH",
    "NOT_TEAM_MEMBER",
    "PHOTO_REQUIRED",
    "UNSUPPORTED_MEDIA_TYPE",
    "PAYLOAD_TOO_LARGE",
    "RATE_LIMITED",
    "DEVICE_UNAUTHORIZED",
    "INTERNAL_ERROR",
]

DEFAULT_STATUS: dict[str, int] = {
    "VALIDATION_ERROR": 422,
    "UNAUTHORIZED": 401,
    "INVALID_CREDENTIALS": 401,
    "FORBIDDEN": 403,
    "EMAIL_NOT_VERIFIED": 403,
    "NOT_FOUND": 404,
    "CONFLICT": 409,
    "VERSION_CONFLICT": 409,
    "INVALID_TRANSITION": 409,
    "OUT_OF_SERVICE_AREA": 422,
    "LOW_LOCATION_ACCURACY": 422,
    "CATEGORY_INACTIVE": 422,
    "TEAM_INACTIVE": 422,
    "TEAM_DEPARTMENT_MISMATCH": 422,
    "NOT_TEAM_MEMBER": 403,
    "PHOTO_REQUIRED": 422,
    "UNSUPPORTED_MEDIA_TYPE": 415,
    "PAYLOAD_TOO_LARGE": 413,
    "RATE_LIMITED": 429,
    "DEVICE_UNAUTHORIZED": 401,
    "INTERNAL_ERROR": 500,
}


@dataclass(frozen=True, slots=True)
class ErrorDetail:
    field: str
    issue: str


class AppError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        status_code: int | None = None,
        details: list[ErrorDetail] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code or DEFAULT_STATUS[code]
        self.details = details


def not_found(entity: str) -> AppError:
    return AppError("NOT_FOUND", f"{entity} bulunamadı.")


def forbidden(message: str = "Bu işlem için yetkiniz yok.") -> AppError:
    return AppError("FORBIDDEN", message)


def conflict(message: str) -> AppError:
    return AppError("CONFLICT", message)
