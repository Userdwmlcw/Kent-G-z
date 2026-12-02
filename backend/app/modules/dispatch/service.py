"""SAHA ÖNCELİKLİ YÖNLENDİRME

Her iş için merkezden (şantiye/garaj) araç çıkarmak yerine, o anda sahada olan ve soruna en yakın
ekip öne çıkarılır; yol, yakıt ve zaman maliyeti düşer.

 - Saha uygulaması açık olan personel konumunu periyodik olarak gönderir.
 - Konumu `field_location_ttl_min` dakikadan yeni ve OFF_DUTY olmayan ekip "sahada" sayılır.
 - Yeni sorun açıldığında aynı birimin `nearby_dispatch_radius_km` içindeki sahadaki ekiplerine anında bildirim düşer.
 - "Ekip Ata" panelinde sıralama: skor = mesafe(km) + 1,5 × açık iş + (işteyse 1) + (sahada değilse 3)"""

from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.context import ServiceContext
from app.core.errors import AppError, forbidden, not_found
from app.core.mathutil import iround, round_half_up
from app.core.security import Actor
from app.geo import LatLng, haversine_m
from app.models import Issue, Team, TeamMember
from app.models.enums import IssueStatus, NotificationType, TeamDutyStatus, UserRole
from app.modules.issues.status import OPEN_STATUSES, geo_reference
from app.modules.notifications.service import Message, notify_users
from app.schemas.base import CamelModel

DispatchSource = Literal["FIELD", "BASE", "UNKNOWN"]


class DeptRef(CamelModel):
    id: UUID
    name: str


class SuggestedTeam(CamelModel):
    id: UUID
    name: str
    department: DeptRef
    vehicle_code: str | None


class TeamLocation(CamelModel):
    latitude: float
    longitude: float
    updated_at: datetime | None
    age_minutes: int | None


class TeamSuggestion(CamelModel):
    team: SuggestedTeam
    duty_status: TeamDutyStatus
    is_in_field: bool
    source: DispatchSource
    location: TeamLocation | None
    distance_km: float | None
    eta_minutes: int | None
    open_task_count: int
    score: float
    recommended: bool
    reasons: list[str]


class Assumptions(CamelModel):
    road_factor: float
    avg_speed_kmh: float
    location_ttl_minutes: int


class SuggestionIssue(CamelModel):
    id: UUID
    tracking_code: str
    latitude: float
    longitude: float
    department_id: UUID


class TeamSuggestionResult(CamelModel):
    issue: SuggestionIssue
    suggestions: list[TeamSuggestion]
    assumptions: Assumptions


def _assumptions(ctx: ServiceContext) -> Assumptions:
    s = ctx.settings
    return Assumptions(road_factor=s.dispatch_road_factor, avg_speed_kmh=s.dispatch_avg_speed_kmh, location_ttl_minutes=s.field_location_ttl_min)


def is_team_in_field(team: Team, now: datetime, ttl_minutes: int) -> bool:
    return (
        team.duty_status != TeamDutyStatus.OFF_DUTY
        and team.last_latitude is not None
        and team.last_longitude is not None
        and team.last_location_at is not None
        and now - team.last_location_at <= timedelta(minutes=ttl_minutes)
    )


def road_km(a: LatLng, b: LatLng, factor: float) -> float:
    return haversine_m(a, b) / 1000 * factor


async def rank_teams_for_point(ctx: ServiceContext, session: AsyncSession, department_id: UUID, point: LatLng) -> list[TeamSuggestion]:
    """Bir nokta ve birim için ekip sıralaması (sorun henüz açılmadan da kullanılabilir). Skor düşük olan önce."""
    now = ctx.now()
    a = _assumptions(ctx)
    open_counts = (
        select(Issue.assigned_team_id, func.count().label("n"))
        .where(Issue.status.in_(OPEN_STATUSES), Issue.assigned_team_id.is_not(None))
        .group_by(Issue.assigned_team_id)
        .subquery()
    )
    rows = (
        await session.execute(
            select(Team, func.coalesce(open_counts.c.n, 0))
            .options(selectinload(Team.department))
            .outerjoin(open_counts, open_counts.c.assigned_team_id == Team.id)
            .where(Team.department_id == department_id, Team.is_active.is_(True))
        )
    ).all()

    out: list[TeamSuggestion] = []
    for team, open_tasks in rows:
        in_field = is_team_in_field(team, now, a.location_ttl_minutes)
        current = LatLng(team.last_latitude, team.last_longitude) if team.last_latitude is not None and team.last_longitude is not None else None
        base = LatLng(team.base_latitude, team.base_longitude) if team.base_latitude is not None and team.base_longitude is not None else None
        field_km = road_km(current, point, a.road_factor) if in_field and current else None
        base_km = road_km(base, point, a.road_factor) if base else None
        dist = field_km if field_km is not None else base_km
        source: DispatchSource = "FIELD" if field_km is not None else "BASE" if base_km is not None else "UNKNOWN"
        reasons = [
            f"Sahada, ~{round_half_up(field_km or 0, 1)} km uzaklıkta"
            if source == "FIELD"
            else "Şantiyeden çıkış gerekir"
            if source == "BASE"
            else "Konum bilgisi yok"
        ]
        if team.duty_status == TeamDutyStatus.ON_TASK:
            reasons.append("Şu an başka bir işte")
        reasons.append(f"{open_tasks} açık işi var" if open_tasks else "Bekleyen işi yok")
        score = (dist if dist is not None else 50) + 1.5 * open_tasks + (1 if team.duty_status == TeamDutyStatus.ON_TASK else 0) + (0 if in_field else 3)
        out.append(
            TeamSuggestion(
                team=SuggestedTeam(
                    id=team.id, name=team.name, department=DeptRef(id=team.department.id, name=team.department.name), vehicle_code=team.vehicle_code
                ),
                duty_status=team.duty_status,
                is_in_field=in_field,
                source=source,
                location=TeamLocation(
                    latitude=current.latitude,
                    longitude=current.longitude,
                    updated_at=team.last_location_at,
                    age_minutes=iround((now - team.last_location_at).total_seconds() / 60) if team.last_location_at else None,
                )
                if current
                else None,
                distance_km=round_half_up(dist, 1) if dist is not None else None,
                eta_minutes=max(1, iround(dist / a.avg_speed_kmh * 60)) if dist is not None else None,
                open_task_count=open_tasks,
                score=round_half_up(score, 1),
                recommended=False,
                reasons=reasons,
            )
        )
    out.sort(key=lambda s: s.score)
    if out:
        out[0].recommended = True
    return out


async def suggest_teams(ctx: ServiceContext, actor: Actor, issue_id: UUID) -> TeamSuggestionResult:
    async with ctx.sessions() as session:
        issue = await session.get(Issue, issue_id)
        if issue is None:
            raise not_found("Sorun kaydı")
        if actor.role == UserRole.DEPT_MANAGER and actor.department_id != issue.department_id:
            raise forbidden("Bu iş sizin biriminize ait değil.")
        suggestions = await rank_teams_for_point(ctx, session, issue.department_id, LatLng(issue.latitude, issue.longitude))
        return TeamSuggestionResult(
            issue=SuggestionIssue(
                id=issue.id, tracking_code=issue.tracking_code, latitude=issue.latitude, longitude=issue.longitude, department_id=issue.department_id
            ),
            suggestions=suggestions,
            assumptions=_assumptions(ctx),
        )


async def notify_nearby_field_teams(
    ctx: ServiceContext, session: AsyncSession, *, issue_id: UUID, tracking_code: str, title: str, point: LatLng, department_id: UUID
) -> list[UUID]:
    """Yeni açılan sorunu aynı birimin yakındaki sahadaki ekiplerine iletir (bildirim işlemi içinde çağrılır)."""
    s = ctx.settings
    since = ctx.now() - timedelta(minutes=s.field_location_ttl_min)
    teams = (
        await session.scalars(
            select(Team)
            .options(selectinload(Team.members))
            .where(
                Team.department_id == department_id,
                Team.is_active.is_(True),
                Team.duty_status != TeamDutyStatus.OFF_DUTY,
                Team.last_location_at >= since,
            )
        )
    ).all()
    geo = geo_reference(point.latitude, point.longitude)
    recipients: list[UUID] = []
    for team in teams:
        if team.last_latitude is None or team.last_longitude is None:
            continue
        km = road_km(LatLng(team.last_latitude, team.last_longitude), point, s.dispatch_road_factor)
        if km > s.nearby_dispatch_radius_km:
            continue
        recipients += await notify_users(
            session,
            [m.user_id for m in team.members],
            Message(
                NotificationType.NEARBY_ISSUE,
                f"Yakınınızda yeni iş (~{round_half_up(km, 1)} km)",
                f"{title} · {tracking_code} · Konum: {geo['decimal']}",
                {
                    "issueId": str(issue_id),
                    "trackingCode": tracking_code,
                    "teamId": str(team.id),
                    "distanceKm": round_half_up(km, 1),
                    "latitude": point.latitude,
                    "longitude": point.longitude,
                    "directionsUrl": geo["directionsUrl"],
                },
            ),
        )
    return recipients


async def sync_team_duty_after_work(session: AsyncSession, team_id: UUID, event: Literal["STARTED", "RESOLVED"], now: datetime) -> None:
    """İş başlarken ekip ON_TASK olur; çözümden sonra elinde başka iş kalmadıysa AVAILABLE olur"""
    if event == "STARTED":
        await session.execute(update(Team).where(Team.id == team_id).values(duty_status=TeamDutyStatus.ON_TASK, duty_changed_at=now))
        return
    working = await session.scalar(select(func.count()).select_from(Issue).where(Issue.assigned_team_id == team_id, Issue.status == IssueStatus.IN_PROGRESS))
    if not working:
        await session.execute(
            update(Team).where(Team.id == team_id, Team.duty_status == TeamDutyStatus.ON_TASK).values(duty_status=TeamDutyStatus.AVAILABLE, duty_changed_at=now)
        )


# ── Saha personeli: konum ve görev durumu ─────────────────────────


class FieldTeam(CamelModel):
    id: UUID
    name: str
    department: str
    duty_status: TeamDutyStatus
    last_location_at: datetime | None
    is_in_field: bool


class FieldStatus(CamelModel):
    teams: list[FieldTeam]


async def _member_team_ids(session: AsyncSession, actor: Actor) -> list[UUID]:
    if actor.role != UserRole.FIELD_AGENT:
        raise forbidden("Bu işlem yalnızca saha personeli içindir.")
    ids = list((await session.scalars(select(TeamMember.team_id).where(TeamMember.user_id == actor.id))).all())
    if not ids:
        raise AppError("NOT_TEAM_MEMBER", "Herhangi bir ekibe kayıtlı değilsiniz.")
    return ids


async def _field_status(ctx: ServiceContext, session: AsyncSession, ids: list[UUID]) -> FieldStatus:
    now = ctx.now()
    teams = (await session.scalars(select(Team).options(selectinload(Team.department)).where(Team.id.in_(ids)).order_by(Team.name))).all()
    return FieldStatus(
        teams=[
            FieldTeam(
                id=t.id,
                name=t.name,
                department=t.department.name,
                duty_status=t.duty_status,
                last_location_at=t.last_location_at,
                is_in_field=is_team_in_field(t, now, ctx.settings.field_location_ttl_min),
            )
            for t in teams
        ]
    )


async def get_field_status(ctx: ServiceContext, actor: Actor) -> FieldStatus:
    async with ctx.sessions() as session:
        return await _field_status(ctx, session, await _member_team_ids(session, actor))


async def update_field_location(ctx: ServiceContext, actor: Actor, latitude: float, longitude: float, accuracy_m: float | None) -> FieldStatus:
    """Saha uygulamasından gelen konum — kullanıcının üyesi olduğu tüm ekipler güncellenir"""
    now = ctx.now()
    async with ctx.sessions.begin() as session:
        ids = await _member_team_ids(session, actor)
        await session.execute(
            update(Team)
            .where(Team.id.in_(ids))
            .values(last_latitude=latitude, last_longitude=longitude, last_location_accuracy_m=accuracy_m, last_location_at=now)
        )
        # Vardiya dışıyken konum gönderen ekip sahaya çıkmış sayılır
        await session.execute(
            update(Team).where(Team.id.in_(ids), Team.duty_status == TeamDutyStatus.OFF_DUTY).values(duty_status=TeamDutyStatus.AVAILABLE, duty_changed_at=now)
        )
    return await get_field_status(ctx, actor)


async def set_duty_status(ctx: ServiceContext, actor: Actor, duty: TeamDutyStatus) -> FieldStatus:
    async with ctx.sessions.begin() as session:
        ids = await _member_team_ids(session, actor)
        await session.execute(update(Team).where(Team.id.in_(ids)).values(duty_status=duty, duty_changed_at=ctx.now()))
    return await get_field_status(ctx, actor)
