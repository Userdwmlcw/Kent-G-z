from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import Field

from app.core.deps import Ctx, require_roles
from app.core.ratelimit import rate_limit
from app.core.security import Actor
from app.models.enums import TeamDutyStatus, UserRole
from app.modules.dispatch.service import (
    FieldStatus,
    get_field_status,
    set_duty_status,
    update_field_location,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/field", tags=["Saha"])
Agent = Annotated[Actor, Depends(require_roles(UserRole.FIELD_AGENT))]


class LocationIn(CamelModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(None, ge=0, le=10000)


class DutyIn(CamelModel):
    duty_status: TeamDutyStatus


@router.get("/me", response_model=Envelope[FieldStatus])
async def me(actor: Agent, ctx: Ctx) -> Envelope[FieldStatus]:
    return ok(await get_field_status(ctx, actor))


@router.post("/location", response_model=Envelope[FieldStatus], dependencies=[Depends(rate_limit("field-location", 20, 60))])
async def location(body: LocationIn, actor: Agent, ctx: Ctx) -> Envelope[FieldStatus]:
    """Saha uygulaması açıkken ~1 dakikada bir çağrılır"""
    return ok(await update_field_location(ctx, actor, body.latitude, body.longitude, body.accuracy_m))


@router.post("/duty", response_model=Envelope[FieldStatus])
async def duty(body: DutyIn, actor: Agent, ctx: Ctx) -> Envelope[FieldStatus]:
    return ok(await set_duty_status(ctx, actor, body.duty_status))
