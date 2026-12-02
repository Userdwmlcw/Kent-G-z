"""Cihaz kayıt defteri ve kimlik doğrulama.

Her donanım (sensör ağ geçidi, drone istasyonu, kamera analiz sunucusu) kendi anahtarıyla
`X-Device-Key: kgd_<önek>.<gizli>` başlığı gönderir. Önek ile cihaz bulunur, gizli kısmın SHA-256
özeti sabit zamanlı karşılaştırılır. Anahtar iptal edilebilir/döndürülebilir; son görülme, IP ve
donanım yazılımı sürümü kaydedilir. MQTT üzerinden gelen veride kimlik broker (kullanıcı adı =
cihaz kodu, ACL) tarafından doğrulanır; köprü yalnızca kayıtlı ve etkin cihazların konularını işler."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import select

from app.core.context import ServiceContext
from app.core.errors import AppError, conflict, not_found
from app.core.security import (
    Actor,
    device_secret_matches,
    hash_password,
    new_device_key,
    parse_device_key,
)
from app.models import Device, User
from app.models.enums import DeviceKind, DeviceStatus, UserRole
from app.schemas.base import CamelModel


@dataclass(frozen=True, slots=True)
class DeviceIdentity:
    id: UUID
    code: str
    kind: DeviceKind


async def authenticate_device(
    ctx: ServiceContext, raw_key: str | None, *, kinds: set[DeviceKind], ip: str | None = None, firmware: str | None = None
) -> DeviceIdentity:
    parsed = parse_device_key(raw_key or "")
    if parsed is None:
        raise AppError("DEVICE_UNAUTHORIZED", "Geçersiz cihaz anahtarı.")
    prefix, secret = parsed
    async with ctx.sessions.begin() as session:
        device = await session.scalar(select(Device).where(Device.key_prefix == prefix))
        if device is None or not device_secret_matches(secret, device.key_hash):
            raise AppError("DEVICE_UNAUTHORIZED", "Geçersiz cihaz anahtarı.")
        if device.status != DeviceStatus.ACTIVE:
            raise AppError("DEVICE_UNAUTHORIZED", "Cihaz devre dışı bırakılmış.")
        if device.kind not in kinds:
            raise AppError("FORBIDDEN", "Bu cihaz türü bu uç noktayı kullanamaz.")
        device.last_seen_at = ctx.now()
        device.last_ip = ip
        if firmware:
            device.firmware_version = firmware[:32]
        return DeviceIdentity(device.id, device.code, device.kind)


async def touch_device(ctx: ServiceContext, code: str, kinds: set[DeviceKind]) -> DeviceIdentity | None:
    """MQTT köprüsü: broker'ın doğruladığı cihaz kodunu kayıt defterinde arar (etkin değilse veri işlenmez)."""
    async with ctx.sessions.begin() as session:
        device = await session.scalar(select(Device).where(Device.code == code))
        if device is None or device.status != DeviceStatus.ACTIVE or device.kind not in kinds:
            return None
        device.last_seen_at = ctx.now()
        return DeviceIdentity(device.id, device.code, device.kind)


class DeviceOut(CamelModel):
    id: UUID
    code: str
    name: str
    kind: DeviceKind
    status: DeviceStatus
    key_prefix: str
    firmware_version: str | None
    last_seen_at: datetime | None
    last_ip: str | None
    key_rotated_at: datetime | None


class IssuedKey(CamelModel):
    device: DeviceOut
    api_key: str


async def register_device(ctx: ServiceContext, code: str, name: str, kind: DeviceKind, department_id: UUID | None = None) -> IssuedKey:
    key, prefix, digest = new_device_key()
    async with ctx.sessions.begin() as session:
        if await session.scalar(select(Device.id).where(Device.code == code)):
            raise conflict(f"{code} kodlu cihaz zaten kayıtlı.")
        device = Device(code=code, name=name, kind=kind, key_prefix=prefix, key_hash=digest, department_id=department_id)
        session.add(device)
        await session.flush()
        return IssuedKey(device=DeviceOut.model_validate(device), api_key=key)


async def rotate_key(ctx: ServiceContext, device_id: UUID) -> IssuedKey:
    key, prefix, digest = new_device_key()
    async with ctx.sessions.begin() as session:
        device = await session.get(Device, device_id)
        if device is None:
            raise not_found("Cihaz")
        device.key_prefix, device.key_hash, device.key_rotated_at = prefix, digest, ctx.now()
        await session.flush()
        return IssuedKey(device=DeviceOut.model_validate(device), api_key=key)


async def set_status(ctx: ServiceContext, device_id: UUID, status: DeviceStatus) -> DeviceOut:
    async with ctx.sessions.begin() as session:
        device = await session.get(Device, device_id)
        if device is None:
            raise not_found("Cihaz")
        device.status = status
        await session.flush()
        return DeviceOut.model_validate(device)


async def list_devices(ctx: ServiceContext) -> list[DeviceOut]:
    async with ctx.sessions() as session:
        return [DeviceOut.model_validate(d) for d in (await session.scalars(select(Device).order_by(Device.kind, Device.code))).all()]


_system: tuple[str, Actor] | None = None  # (e-posta, aktör) önbelleği


async def system_actor(ctx: ServiceContext) -> Actor:
    """Sensör ve drone kaynaklı otomatik kayıtları açan "KentGöz Otomasyon" kullanıcısı.
    Yoksa oluşturulur; şifresi rastgele olduğundan bu hesapla giriş yapılamaz."""
    global _system
    import secrets

    email = ctx.settings.system_user_email
    async with ctx.sessions.begin() as session:
        if _system and _system[0] == email and await session.scalar(select(User.id).where(User.id == _system[1].id)):
            return _system[1]
        user = await session.scalar(select(User).where(User.email == email))
        if user is None:
            now = ctx.now()
            user = User(
                email=email,
                full_name="KentGöz Otomasyon",
                role=UserRole.OPERATOR,
                password_hash=hash_password(secrets.token_hex(32)),
                email_verified_at=now,
                kvkk_consent_at=now,
            )
            session.add(user)
            await session.flush()
        actor = Actor(id=user.id, role=user.role, department_id=user.department_id)
    _system = (email, actor)
    return actor
