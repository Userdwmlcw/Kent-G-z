from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from pydantic import Field

from app.core.deps import Ctx, Session, require_roles
from app.core.errors import not_found
from app.core.forms import read_body, validate
from app.core.security import Actor
from app.geo import LatLng
from app.models import Category
from app.models.enums import CameraCondition, MobilityImpact, UserRole
from app.modules.cameras.service import (
    CameraDetail,
    CameraSummary,
    ObservationOut,
    add_observation,
    get_camera,
    list_cameras,
)
from app.modules.dispatch.service import TeamSuggestion, rank_teams_for_point
from app.modules.operations.service import (
    StaffReportInput,
    StaffReportResult,
    create_staff_report,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(tags=["Merkez operasyonları"])
DISPATCHERS = (UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN)
Dispatcher = Annotated[Actor, Depends(require_roles(*DISPATCHERS))]
Viewer = Annotated[Actor, Depends(require_roles(*DISPATCHERS, UserRole.ANALYST))]


class CameraList(CamelModel):
    items: list[CameraSummary]


@router.get("/cameras", response_model=Envelope[CameraList])
async def cameras(actor: Viewer, ctx: Ctx) -> Envelope[CameraList]:
    return ok(CameraList(items=await list_cameras(ctx)))


@router.get("/cameras/{camera_id}", response_model=Envelope[CameraDetail])
async def camera(camera_id: UUID, actor: Viewer, ctx: Ctx) -> Envelope[CameraDetail]:
    return ok(await get_camera(ctx, camera_id))


class ObservationIn(CamelModel):
    condition: CameraCondition
    note: str | None = Field(None, max_length=500)


@router.post("/cameras/{camera_id}/observations", status_code=status.HTTP_201_CREATED, response_model=Envelope[ObservationOut])
async def observe(camera_id: UUID, body: ObservationIn, actor: Dispatcher, ctx: Ctx) -> Envelope[ObservationOut]:
    return ok(await add_observation(ctx, actor, camera_id, body.condition, body.note))


class StaffReportFields(CamelModel):
    category_id: UUID
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    description: str | None = Field(None, min_length=3, max_length=2000)
    address_text: str | None = Field(None, max_length=255)
    citizen_urgency: int | None = Field(None, ge=1, le=3)
    mobility_impact: MobilityImpact | None = None
    camera_id: UUID | None = None
    observed_condition: CameraCondition | None = None
    assign_team_id: UUID | None = None
    assign_note: str | None = Field(None, max_length=500)


@router.post(
    "/operations/reports",
    response_model=Envelope[StaffReportResult],
    openapi_extra={"requestBody": {"content": {"application/json": {}, "multipart/form-data": {}}}},
)
async def staff_report(request: Request, response: Response, actor: Dispatcher, ctx: Ctx) -> Envelope[StaffReportResult]:
    """Merkez raporu: kameradan veya doğrudan gözlemle sorun açar; `assignTeamId` verilirse aynı adımda ekibe gönderir."""
    s = ctx.settings
    body = await read_body(request, file_fields=("photos",), max_files=s.max_photos_per_request, max_file_mb=s.max_upload_mb)
    f = validate(StaffReportFields, body.fields)
    result = await create_staff_report(ctx, actor, StaffReportInput(**f.model_dump(by_alias=False), photos=body.files.get("photos", [])))
    response.status_code = 201 if result.report.outcome == "CREATED" else 200
    return ok(result)


class RankOut(CamelModel):
    suggestions: list[TeamSuggestion]


@router.get("/dispatch/rank", response_model=Envelope[RankOut])
async def rank(
    actor: Dispatcher,
    session: Session,
    ctx: Ctx,
    category_id: Annotated[UUID, Query(alias="categoryId")],
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> Envelope[RankOut]:
    """Henüz açılmamış bir rapor için ekip sıralaması (kamera / drone onay ekranı)"""
    category = await session.get(Category, category_id)
    if category is None:
        raise not_found("Kategori")
    return ok(RankOut(suggestions=await rank_teams_for_point(ctx, session, category.default_department_id, LatLng(latitude, longitude))))
