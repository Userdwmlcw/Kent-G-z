from collections import Counter
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import selectinload

from app.core.deps import Ctx, Session, require_roles
from app.core.errors import AppError, forbidden, not_found
from app.core.ratelimit import rate_limit
from app.core.security import Actor
from app.models import (
    Attachment,
    Camera,
    Category,
    Department,
    Issue,
    IssueStatusHistory,
    Report,
    Team,
    TeamMember,
    User,
    WeatherAlert,
)
from app.models.enums import (
    AttachmentKind,
    CategoryGroup,
    IssueStatus,
    Priority,
    UserRole,
)
from app.modules.dispatch.service import is_team_in_field
from app.modules.issues.presenter import (
    AttachmentItem,
    ChainItem,
    HistoryItem,
    IssueDetail,
    IssueList,
    IssueListSummary,
    ReportItem,
    issue_query,
    to_list_item,
)
from app.modules.issues.status import (
    EXCLUDED_FROM_STATS,
    OPEN_STATUSES,
    RESOLVED_STATUSES,
    STATUS_LABELS,
    geo_reference,
    lifecycle_of,
)
from app.schemas.base import CamelModel, Envelope, ok

STAFF = (UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN)
router = APIRouter(tags=["Sorunlar"])
Staff = Annotated[Actor, Depends(require_roles(*STAFF))]


def _csv[E](raw: str | None, enum: type[E]) -> list[E]:
    if not raw:
        return []
    try:
        return [enum(v.strip()) for v in raw.split(",") if v.strip()][:50]  # type: ignore[call-arg]
    except ValueError as exc:
        raise AppError("VALIDATION_ERROR", f"Geçersiz filtre değeri: {exc}") from exc


@router.get("/issues", response_model=Envelope[IssueList])
async def list_issues(
    actor: Staff,
    session: Session,
    ctx: Ctx,
    statuses: str | None = None,
    priorities: str | None = None,
    groups: str | None = None,
    resolved_within_days: Annotated[int, Query(alias="resolvedWithinDays", ge=0, le=365)] = 7,
    q: Annotated[str | None, Query(max_length=40)] = None,
    limit: Annotated[int, Query(ge=1, le=1500)] = 800,
) -> Envelope[IssueList]:
    """Komuta haritası ve canlı akış: açık kayıtlar + son N günde çözülenler"""
    now = ctx.now()
    query = issue_query().where(Issue.merged_into_id.is_(None), Issue.status.not_in(EXCLUDED_FROM_STATS))
    st = _csv(statuses, IssueStatus)
    if st:
        query = query.where(Issue.status.in_(st))
    else:
        conds: list[ColumnElement[bool]] = [Issue.status.in_(OPEN_STATUSES)]
        if resolved_within_days > 0:
            conds.append(Issue.status.in_(RESOLVED_STATUSES) & (Issue.resolved_at >= now - timedelta(days=resolved_within_days)))
        query = query.where(or_(*conds))
    if actor.role == UserRole.DEPT_MANAGER and actor.department_id:
        query = query.where(Issue.department_id == actor.department_id)
    if pr := _csv(priorities, Priority):
        query = query.where(Issue.priority.in_(pr))
    if gr := _csv(groups, CategoryGroup):
        query = query.where(Issue.category_id.in_(select(Category.id).where(Category.group.in_(gr))))
    if q:
        query = query.where(Issue.tracking_code.contains(q.strip().upper()))
    rows = (await session.scalars(query.order_by(Issue.last_reported_at.desc()).limit(limit))).all()
    items = [to_list_item(r, now) for r in rows]
    return ok(
        IssueList(
            items=items,
            summary=IssueListSummary(
                total=len(items),
                by_urgency=dict(Counter(i.urgency for i in items)),
                by_lifecycle=dict(Counter(i.lifecycle for i in items)),
                sla_breached=sum(1 for i in items if i.sla_breached and i.urgency != "RESOLVED"),
            ),
            generated_at=now,
        )
    )


@router.get("/issues/{issue_id}", response_model=Envelope[IssueDetail])
async def get_issue(
    issue_id: UUID, actor: Annotated[Actor, Depends(require_roles(*STAFF, UserRole.FIELD_AGENT))], session: Session, ctx: Ctx
) -> Envelope[IssueDetail]:
    """Seçilen arızanın tüm ayrıntısı (Ekip Ata paneli, saha görevi)"""
    now = ctx.now()
    issue = await session.scalar(issue_query().where(Issue.id == issue_id))
    if issue is None:
        raise not_found("Sorun kaydı")
    if actor.role == UserRole.DEPT_MANAGER and actor.department_id != issue.department_id:
        raise forbidden()
    if actor.role == UserRole.FIELD_AGENT:
        member = issue.assigned_team_id and await session.scalar(
            select(func.count()).select_from(TeamMember).where(TeamMember.team_id == issue.assigned_team_id, TeamMember.user_id == actor.id)
        )
        if not member:
            raise forbidden("Bu iş ekibinize atanmamış.")

    department = await session.get(Department, issue.department_id)
    alert = await session.get(WeatherAlert, issue.weather_alert_id) if issue.weather_alert_id else None
    reports = (
        await session.execute(
            select(Report, Camera.id, Camera.code, Camera.name)
            .outerjoin(Camera, Camera.id == Report.camera_id)
            .where(Report.issue_id == issue.id)
            .order_by(Report.created_at)
        )
    ).all()
    attachments = (
        await session.execute(
            select(Attachment, Report.channel)
            .outerjoin(Report, Report.id == Attachment.report_id)
            .where(Attachment.issue_id == issue.id)
            .order_by(Attachment.created_at)
        )
    ).all()
    history = (
        await session.execute(
            select(IssueStatusHistory, User.role)
            .outerjoin(User, User.id == IssueStatusHistory.changed_by)
            .where(IssueStatusHistory.issue_id == issue.id)
            .order_by(IssueStatusHistory.created_at)
        )
    ).all()

    # Kronik nokta zinciri: bu noktada daha önce çözülen kayıtlar (en fazla 10)
    chain: list[ChainItem] = []
    cursor = issue.recurrence_of_id
    while cursor and len(chain) < 10:
        prev = await session.get(Issue, cursor)
        if prev is None:
            break
        chain.append(ChainItem(id=prev.id, tracking_code=prev.tracking_code, first_reported_at=prev.first_reported_at, resolved_at=prev.resolved_at))
        cursor = prev.recurrence_of_id

    base = to_list_item(issue, now).model_dump()
    detail = IssueDetail(
        **base,
        description=issue.description,
        address_text=issue.address_text,
        resolution_note=issue.resolution_note,
        resolution_actions=issue.resolution_actions or [],
        assigned_at=issue.assigned_at,
        started_at=issue.started_at,
        department={"id": department.id, "name": department.name} if department else {},
        weather_alert={"title": alert.title, "severity": alert.severity} if alert else None,
        geo=geo_reference(issue.latitude, issue.longitude),
        reports=[
            ReportItem(
                id=r.id,
                created_at=r.created_at,
                description=r.description,
                citizen_urgency=r.citizen_urgency,
                channel=r.channel,
                was_merged=r.was_merged,
                merge_distance_m=r.merge_distance_m,
                camera={"id": cid, "code": ccode, "name": cname} if cid else None,
                ai_urgency=r.ai_urgency,
                ai_signals=(r.ai_signals or {}).get("signals") if isinstance(r.ai_signals, dict) else r.ai_signals,
            )
            for r, cid, ccode, cname in reports
        ],
        attachments=[
            AttachmentItem(id=a.id, kind=a.kind, source=channel, url=ctx.storage.public_url(a.storage_key), created_at=a.created_at)
            for a, channel in attachments
        ],
        history=[
            HistoryItem(from_=h.from_status, to=h.to_status, label=STATUS_LABELS[h.to_status], note=h.note, at=h.created_at, actor_role=role)
            for h, role in history
        ],
        recurrence_chain=chain,
    )
    return ok(detail)


class TeamItem(CamelModel):
    id: UUID
    name: str
    department: dict[str, object]
    vehicle_code: str | None
    duty_status: str
    is_in_field: bool
    location: dict[str, object] | None
    base: dict[str, float] | None
    open_task_count: int
    member_count: int


class TeamList(CamelModel):
    items: list[TeamItem]


@router.get("/teams", response_model=Envelope[TeamList])
async def list_teams(actor: Staff, session: Session, ctx: Ctx) -> Envelope[TeamList]:
    """Ekipler: görev durumu, sahadaki son konum, açık iş sayısı"""
    now = ctx.now()
    open_q = select(Issue.assigned_team_id, func.count().label("n")).where(Issue.status.in_(OPEN_STATUSES)).group_by(Issue.assigned_team_id).subquery()
    member_q = select(TeamMember.team_id, func.count().label("m")).group_by(TeamMember.team_id).subquery()
    query = (
        select(Team, func.coalesce(open_q.c.n, 0), func.coalesce(member_q.c.m, 0))
        .options(selectinload(Team.department))
        .join(Department, Department.id == Team.department_id)
        .outerjoin(open_q, open_q.c.assigned_team_id == Team.id)
        .outerjoin(member_q, member_q.c.team_id == Team.id)
        .where(Team.is_active.is_(True))
        .order_by(Department.name, Team.name)
    )
    if actor.role == UserRole.DEPT_MANAGER and actor.department_id:
        query = query.where(Team.department_id == actor.department_id)
    rows = (await session.execute(query)).all()
    return ok(
        TeamList(
            items=[
                TeamItem(
                    id=t.id,
                    name=t.name,
                    department={"id": t.department.id, "name": t.department.name, "code": t.department.code},
                    vehicle_code=t.vehicle_code,
                    duty_status=t.duty_status,
                    is_in_field=is_team_in_field(t, now, ctx.settings.field_location_ttl_min),
                    location={"latitude": t.last_latitude, "longitude": t.last_longitude, "updatedAt": t.last_location_at}
                    if t.last_latitude is not None and t.last_longitude is not None
                    else None,
                    base={"latitude": t.base_latitude, "longitude": t.base_longitude} if t.base_latitude is not None and t.base_longitude is not None else None,
                    open_task_count=n,
                    member_count=m,
                )
                for t, n, m in rows
            ]
        )
    )


# ── Herkese açık uçlar (oturum gerektirmez) ──────────────────────


class PublicCategory(CamelModel):
    id: UUID
    code: str
    group: CategoryGroup
    name_tr: str
    icon: str | None
    color: str | None
    merge_enabled: bool
    dedup_radius_m: int
    winter_ops: bool
    default_department_id: UUID


class PublicCategories(CamelModel):
    items: list[PublicCategory]


@router.get("/public/categories", response_model=Envelope[PublicCategories])
async def public_categories(session: Session) -> Envelope[PublicCategories]:
    rows = (await session.scalars(select(Category).where(Category.is_active.is_(True)).order_by(Category.group, Category.name_tr))).all()
    return ok(PublicCategories(items=[PublicCategory.model_validate(c) for c in rows]))


class TrackResult(CamelModel):
    tracking_code: str
    status: IssueStatus
    status_label: str
    lifecycle: str
    category: dict[str, str]
    neighbourhood: str | None
    responsible_unit: str | None
    approximate_location: dict[str, float]
    report_count: int
    first_reported_at: object
    resolved_at: object
    has_resolution_photo: bool
    timeline: list[dict[str, object]]


@router.get("/public/track/{code}", response_model=Envelope[TrackResult], dependencies=[Depends(rate_limit("track", 30, 60))])
async def track(code: Annotated[str, Path(pattern=r"^[Kk][Gg]-\d{2}-[2-9A-Za-z]{8}$")], session: Session) -> Envelope[TrackResult]:
    """Takip koduyla sorgulama — kişisel veri ve iç notlar içermez, konum ~100 m'ye yuvarlanır"""
    issue = await session.scalar(issue_query().where(Issue.tracking_code == code.upper()))
    if issue is None:
        raise not_found("Bu takip koduna ait bildirim")
    unit = (
        await session.scalar(select(Department.name).join(Team, Team.department_id == Department.id).where(Team.id == issue.assigned_team_id))
        if issue.assigned_team_id
        else None
    )
    history = (await session.scalars(select(IssueStatusHistory).where(IssueStatusHistory.issue_id == issue.id).order_by(IssueStatusHistory.created_at))).all()
    after = await session.scalar(select(func.count()).select_from(Attachment).where(Attachment.issue_id == issue.id, Attachment.kind == AttachmentKind.AFTER))
    return ok(
        TrackResult(
            tracking_code=issue.tracking_code,
            status=issue.status,
            status_label=STATUS_LABELS[issue.status],
            lifecycle=lifecycle_of(issue.status, issue.recurrence_index),
            category={"name": issue.category.name_tr, "group": issue.category.group},
            neighbourhood=issue.neighbourhood.name if issue.neighbourhood else None,
            responsible_unit=unit,
            approximate_location={"latitude": round(issue.latitude, 3), "longitude": round(issue.longitude, 3)},
            report_count=issue.report_count,
            first_reported_at=issue.first_reported_at,
            resolved_at=issue.resolved_at,
            has_resolution_photo=bool(after),
            timeline=[{"status": h.to_status, "label": STATUS_LABELS[h.to_status], "at": h.created_at} for h in history],
        )
    )
