"""Parola özeti (argon2id), JWT erişim anahtarı ve cihaz anahtarları."""

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.errors import AppError
from app.models.enums import UserRole

_hasher = PasswordHasher()
# Kullanıcı yokken de aynı süreyi harcamak için (kullanıcı adı tahmini zamanlama saldırısına karşı)
_DUMMY_HASH = _hasher.hash("kentgoz-dummy-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


@dataclass(frozen=True, slots=True)
class Actor:
    """Kimliği doğrulanmış, işlemi yapan kullanıcı"""

    id: UUID
    role: UserRole
    department_id: UUID | None


def create_access_token(actor: Actor, *, secret: str, ttl_minutes: int, now: datetime | None = None) -> str:
    issued = now or datetime.now(UTC)
    payload = {
        "sub": str(actor.id),
        "role": actor.role.value,
        "dept": str(actor.department_id) if actor.department_id else None,
        "iat": int(issued.timestamp()),
        "exp": int((issued + timedelta(minutes=ttl_minutes)).timestamp()),
        "typ": "access",
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def decode_access_token(token: str, *, secret: str) -> Actor:
    try:
        payload = jwt.decode(token, secret, algorithms=["HS256"], options={"require": ["sub", "exp"]})
        if payload.get("typ") != "access":
            raise ValueError("token type")
        dept = payload.get("dept")
        return Actor(id=UUID(payload["sub"]), role=UserRole(payload["role"]), department_id=UUID(dept) if dept else None)
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise AppError("UNAUTHORIZED", "Oturum açmanız gerekiyor veya oturumunuzun süresi doldu.") from exc


def new_refresh_token() -> tuple[str, str]:
    """(istemciye verilen anahtar, veritabanında saklanan SHA-256 özeti)"""
    token = secrets.token_urlsafe(48)
    return token, sha256_hex(token)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def new_device_key() -> tuple[str, str, str]:
    """Cihaz anahtarı `kgd_<önek>.<gizli>` biçimindedir. Dönen: (anahtar, önek, gizli kısmın özeti).

    Gizli kısım 256 bit rastgeledir; bu yüzden yavaş bir özet (argon2) gerekmez, SHA-256 yeterlidir
    ve her istekte doğrulama ucuz kalır (sensör ağ geçitleri dakikada çok sayıda istek atar)."""
    prefix = secrets.token_hex(4)
    secret = secrets.token_urlsafe(32)
    return f"kgd_{prefix}.{secret}", prefix, sha256_hex(secret)


def parse_device_key(key: str) -> tuple[str, str] | None:
    if not key.startswith("kgd_") or "." not in key:
        return None
    prefix, _, secret = key[4:].partition(".")
    if len(prefix) != 8 or len(secret) < 32:
        return None
    return prefix, secret


def device_secret_matches(secret: str, stored_hash: str) -> bool:
    return hmac.compare_digest(sha256_hex(secret), stored_hash)
