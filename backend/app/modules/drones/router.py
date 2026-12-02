from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Query, status
from pydantic import Field

from app.core.deps import Ctx, require_roles
from app.core.security import Actor
from app.models.enums import DetectionStatus, MissionPurpose, UserRole
from app.modules.drones.service import (
    ConfirmResult,
    DetectionOut,
    DroneOut,
    MissionOut,
    Waypoint,
    confirm_detection,
    dismiss_detection,
    list_detections,
    list_drones,
    list_missions,
    plan_mission,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/drones", tags=["Drone gözetimi"])
Viewer = Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN))]
Dispatcher = Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN))]


class Items[T](CamelModel):
    items: list[T]


@router.get("", response_model=Envelope[Items[DroneOut]])
async def drones(actor: Viewer, ctx: Ctx) -> Envelope[Items[DroneOut]]:
    return ok(Items[DroneOut](items=await list_drones(ctx)))


@router.get("/detections", response_model=Envelope[Items[DetectionOut]])
async def detections(
    actor: Viewer,
    ctx: Ctx,
    status_: Annotated[DetectionStatus | Literal["ALL"], Query(alias="status")] = DetectionStatus.PENDING_REVIEW,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Envelope[Items[DetectionOut]]:
    return ok(Items[DetectionOut](items=await list_detections(ctx, None if status_ == "ALL" else status_, limit)))


class ConfirmIn(CamelModel):
    category_id: UUID | None = None
    assign_team_id: UUID | None = None
    note: str | None = Field(None, max_length=500)


@router.post("/detections/{detection_id}/confirm", response_model=Envelope[ConfirmResult])
async def confirm(detection_id: UUID, actor: Dispatcher, ctx: Ctx, body: Annotated[ConfirmIn | None, Body()] = None) -> Envelope[ConfirmResult]:
    """Tespiti işe dönüştür; `assignTeamId` verilirse aynı adımda ekibe gönderir"""
    b = body or ConfirmIn()
    return ok(await confirm_detection(ctx, actor, detection_id, category_id=b.category_id, assign_team_id=b.assign_team_id, note=b.note))


class DismissIn(CamelModel):
    reason: str | None = Field(None, max_length=200)


@router.post("/detections/{detection_id}/dismiss", response_model=Envelope[dict[str, Any]])
async def dismiss(detection_id: UUID, actor: Dispatcher, ctx: Ctx, body: Annotated[DismissIn | None, Body()] = None) -> Envelope[dict[str, Any]]:
    return ok(await dismiss_detection(ctx, actor, detection_id, body.reason if body else None))


@router.get("/missions", response_model=Envelope[Items[MissionOut]])
async def missions(actor: Viewer, ctx: Ctx) -> Envelope[Items[MissionOut]]:
    return ok(Items[MissionOut](items=await list_missions(ctx)))


class PlanIn(CamelModel):
    drone_id: UUID
    name: str = Field(min_length=3, max_length=160)
    purpose: MissionPurpose = MissionPurpose.GENERAL
    waypoints: list[Waypoint] = Field(min_length=2, max_length=50)


@router.post("/missions", status_code=status.HTTP_201_CREATED, response_model=Envelope[MissionOut])
async def plan(body: PlanIn, actor: Dispatcher, ctx: Ctx) -> Envelope[MissionOut]:
    """Görev planlar; MQTT etkinse istasyona `.../mission` konusuyla anında iletilir"""
    return ok(await plan_mission(ctx, actor, body.drone_id, body.name, body.purpose, body.waypoints))
