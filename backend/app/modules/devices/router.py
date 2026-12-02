from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import Field

from app.core.deps import Ctx, require_roles
from app.core.security import Actor
from app.models.enums import DeviceKind, DeviceStatus, UserRole
from app.modules.devices.service import (
    DeviceOut,
    IssuedKey,
    list_devices,
    register_device,
    rotate_key,
    set_status,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/devices", tags=["Cihaz yönetimi"])
Admin = Annotated[Actor, Depends(require_roles(UserRole.ADMIN))]


class DeviceList(CamelModel):
    items: list[DeviceOut]


class DeviceIn(CamelModel):
    code: str = Field(pattern=r"^[A-Z0-9][A-Z0-9_-]{2,47}$")
    name: str = Field(min_length=3, max_length=120)
    kind: DeviceKind
    department_id: UUID | None = None


class StatusIn(CamelModel):
    status: DeviceStatus


@router.get("", response_model=Envelope[DeviceList])
async def devices(actor: Admin, ctx: Ctx) -> Envelope[DeviceList]:
    return ok(DeviceList(items=await list_devices(ctx)))


@router.post("", status_code=status.HTTP_201_CREATED, response_model=Envelope[IssuedKey])
async def create(body: DeviceIn, actor: Admin, ctx: Ctx) -> Envelope[IssuedKey]:
    """Cihazı kaydeder. Anahtar yalnızca bu yanıtta bir kez gösterilir; sunucuda özeti saklanır."""
    return ok(await register_device(ctx, body.code, body.name, body.kind, body.department_id))


@router.post("/{device_id}/rotate-key", response_model=Envelope[IssuedKey])
async def rotate(device_id: UUID, actor: Admin, ctx: Ctx) -> Envelope[IssuedKey]:
    return ok(await rotate_key(ctx, device_id))


@router.post("/{device_id}/status", response_model=Envelope[DeviceOut])
async def change_status(device_id: UUID, body: StatusIn, actor: Admin, ctx: Ctx) -> Envelope[DeviceOut]:
    return ok(await set_status(ctx, device_id, body.status))
