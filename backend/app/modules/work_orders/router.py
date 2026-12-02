from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Request
from pydantic import Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.deps import Ctx, Session, require_roles
from app.core.forms import read_body, validate
from app.core.security import Actor
from app.models import Attachment, Issue, TeamMember
from app.models.enums import (
    AttachmentKind,
    IssueStatus,
    MobilityImpact,
    Priority,
    ReportChannel,
    ResolutionAction,
    UserRole,
)
from app.modules.dispatch.service import TeamSuggestionResult, suggest_teams
from app.modules.issues.status import (
    OPEN_STATUSES,
    geo_reference,
    lifecycle_of,
    urgency_of,
)
from app.modules.work_orders.service import (
    AssignCommand,
    ResolveCommand,
    StartCommand,
    WorkOrderResult,
    assign_and_resolve_work_order,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/work-orders", tags=["İş emirleri"])
Dispatcher = Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN))]
FieldWorker = Annotated[Actor, Depends(require_roles(UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN))]


class AssignIn(CamelModel):
    team_id: UUID
    note: str | None = Field(None, max_length=500)
    expected_version: int | None = Field(None, ge=1)


class StartIn(CamelModel):
    note: str | None = Field(None, max_length=500)
    expected_version: int | None = Field(None, ge=1)


class ResolveFields(CamelModel):
    resolution_note: str = Field(min_length=10, max_length=2000)
    expected_version: int | None = Field(None, ge=1)
    actions: list[ResolutionAction] = Field(default_factory=list, max_length=8)

    @field_validator("actions", mode="before")
    @classmethod
    def _csv(cls, v: Any) -> Any:
        """Multipart'ta "SNOW_PLOWING,SALTING" biçiminde gelir"""
        if isinstance(v, str):
            return [s.strip() for s in v.split(",") if s.strip()]
        return v


@router.get("/{issue_id}/team-suggestions", response_model=Envelope[TeamSuggestionResult])
async def team_suggestions(issue_id: UUID, actor: Dispatcher, ctx: Ctx) -> Envelope[TeamSuggestionResult]:
    """Saha öncelikli ekip önerileri (mesafe, varış süresi, iş yükü)"""
    return ok(await suggest_teams(ctx, actor, issue_id))


@router.post("/{issue_id}/assign", response_model=Envelope[WorkOrderResult])
async def assign(issue_id: UUID, body: AssignIn, actor: Dispatcher, ctx: Ctx) -> Envelope[WorkOrderResult]:
    return ok(await assign_and_resolve_work_order(ctx, actor, AssignCommand(issue_id, body.team_id, body.note, body.expected_version)))


@router.post("/{issue_id}/start", response_model=Envelope[WorkOrderResult])
async def start(issue_id: UUID, actor: FieldWorker, ctx: Ctx, body: Annotated[StartIn | None, Body()] = None) -> Envelope[WorkOrderResult]:
    b = body or StartIn()
    return ok(await assign_and_resolve_work_order(ctx, actor, StartCommand(issue_id, b.note, b.expected_version)))


@router.post(
    "/{issue_id}/resolve",
    response_model=Envelope[WorkOrderResult],
    openapi_extra={"requestBody": {"content": {"multipart/form-data": {}}}},
)
async def resolve(issue_id: UUID, request: Request, actor: FieldWorker, ctx: Ctx) -> Envelope[WorkOrderResult]:
    """multipart/form-data: `resolutionNote` (≥10), `actions` (virgüllü), `afterPhotos` (≥1), `beforePhotos`"""
    s = ctx.settings
    body = await read_body(request, file_fields=("afterPhotos", "beforePhotos"), max_files=s.max_photos_per_request, max_file_mb=s.max_upload_mb)
    f = validate(ResolveFields, body.fields)
    return ok(
        await assign_and_resolve_work_order(
            ctx,
            actor,
            ResolveCommand(issue_id, f.resolution_note, body.files.get("afterPhotos", []), body.files.get("beforePhotos", []), f.actions, f.expected_version),
        )
    )


class FieldTask(CamelModel):
    id: UUID
    tracking_code: str
    title: str
    description: str | None
    status: IssueStatus
    priority: Priority
    priority_score: float
    recurrence_index: int
    mobility_impact: MobilityImpact | None
    origin_channel: ReportChannel
    latitude: float
    longitude: float
    address_text: str | None
    report_count: int
    assigned_at: datetime | None
    sla_resolve_due: datetime | None
    version: int
    category: dict[str, Any]
    neighbourhood: dict[str, str] | None
    assigned_team: dict[str, Any] | None
    lifecycle: str
    urgency: str
    sla_breached: bool
    geo: dict[str, Any]
    photo_urls: list[str]


class FieldTasks(CamelModel):
    items: list[FieldTask]


@router.get("/mine", response_model=Envelope[FieldTasks])
async def my_tasks(actor: Annotated[Actor, Depends(require_roles(UserRole.FIELD_AGENT))], session: Session, ctx: Ctx) -> Envelope[FieldTasks]:
    """Saha ekibi → ekibime atanmış açık işler (öncelik ve SLA'ya göre sıralı)"""
    team_ids = select(TeamMember.team_id).where(TeamMember.user_id == actor.id)
    statuses = [s for s in OPEN_STATUSES if s not in (IssueStatus.NEW, IssueStatus.VERIFIED)]
    issues = (
        await session.scalars(
            select(Issue)
            .options(selectinload(Issue.category), selectinload(Issue.neighbourhood), selectinload(Issue.assigned_team))
            .where(Issue.assigned_team_id.in_(team_ids), Issue.status.in_(statuses))
            .order_by(Issue.priority, Issue.sla_resolve_due.asc().nulls_last())
            .limit(200)
        )
    ).all()
    keys: dict[UUID, list[str]] = {}
    if issues:
        for issue_id, key in (
            await session.execute(
                select(Attachment.issue_id, Attachment.storage_key)
                .where(Attachment.issue_id.in_([i.id for i in issues]), Attachment.kind == AttachmentKind.REPORT)
                .order_by(Attachment.created_at)
            )
        ).all():
            keys.setdefault(issue_id, []).append(key)
    now = ctx.now()
    return ok(
        FieldTasks(
            items=[
                FieldTask(
                    id=i.id,
                    tracking_code=i.tracking_code,
                    title=i.title,
                    description=i.description,
                    status=i.status,
                    priority=i.priority,
                    priority_score=float(i.priority_score),
                    recurrence_index=i.recurrence_index,
                    mobility_impact=i.mobility_impact,
                    origin_channel=i.origin_channel,
                    latitude=i.latitude,
                    longitude=i.longitude,
                    address_text=i.address_text,
                    report_count=i.report_count,
                    assigned_at=i.assigned_at,
                    sla_resolve_due=i.sla_resolve_due,
                    version=i.version,
                    category={"code": i.category.code, "nameTr": i.category.name_tr, "group": i.category.group, "winterOps": i.category.winter_ops},
                    neighbourhood={"name": i.neighbourhood.name} if i.neighbourhood else None,
                    assigned_team={"id": i.assigned_team.id, "name": i.assigned_team.name} if i.assigned_team else None,
                    lifecycle=lifecycle_of(i.status, i.recurrence_index),
                    urgency=urgency_of(i.priority, i.status),
                    sla_breached=i.sla_resolve_due is not None and i.sla_resolve_due < now,
                    geo=geo_reference(i.latitude, i.longitude),
                    photo_urls=[ctx.storage.public_url(k) for k in keys.get(i.id, [])[:3]],
                )
                for i in issues
            ]
        )
    )
