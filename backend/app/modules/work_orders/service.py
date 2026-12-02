"""İş emri yaşam döngüsü — tek giriş noktası `assign_and_resolve_work_order`.

  ASSIGN  (OPERATOR | DEPT_MANAGER | ADMIN)
    NEW/VERIFIED/REOPENED/ON_HOLD/ASSIGNED/IN_PROGRESS → ASSIGNED
    · NEW ise önce otomatik VERIFIED kaydı düşülür (doğrulama + atama tek adım)
    · Önceki aktif atama kapatılır, yeni Assignment satırı açılır
    · Ekip üyelerine görev, vatandaşlara "ekibe yönlendirildi" bildirimi

  START   (atanan ekibin üyesi FIELD_AGENT | birim yöneticisi | ADMIN)
    ASSIGNED/ON_HOLD → IN_PROGRESS; vatandaşlara "ekip sahada" bildirimi

  RESOLVE (atanan ekibin üyesi FIELD_AGENT | birim yöneticisi | ADMIN)
    ASSIGNED/IN_PROGRESS → RESOLVED
    · En az 1 "sonrası" fotoğrafı ve en az 10 karakterlik çözüm notu zorunlu
    · Kış operasyonu işlerinde yapılan müdahale (küreme, tuzlama…) zorunlu
    · SLA ihlali çözüm anında kesinleşir

Tüm değişiklikler tek işlemde yapılır; sürüm (version) kontrolü ile eşzamanlı düzenlemeler
409 VERSION_CONFLICT ile reddedilir."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError, ErrorDetail, forbidden, not_found
from app.core.events import PendingEvents
from app.core.mathutil import round_half_up
from app.core.security import Actor
from app.models import (
    Assignment,
    Attachment,
    AuditLog,
    Category,
    Issue,
    IssueStatusHistory,
    Team,
    TeamMember,
)
from app.models.enums import (
    AttachmentKind,
    IssueStatus,
    NotificationType,
    ResolutionAction,
    UserRole,
)
from app.modules.dispatch.service import sync_team_duty_after_work
from app.modules.issues.status import assert_transition, geo_reference
from app.modules.notifications.service import (
    Message,
    notify_issue_followers,
    notify_users,
)
from app.schemas.base import CamelModel
from app.storage.images import IncomingFile, StoredPhoto, discard_photos, store_photos

DISPATCH_ROLES = frozenset({UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN})
FIELD_ROLES = frozenset({UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN})


@dataclass(slots=True)
class AssignCommand:
    issue_id: UUID
    team_id: UUID
    note: str | None = None
    expected_version: int | None = None
    action: Literal["ASSIGN"] = "ASSIGN"


@dataclass(slots=True)
class StartCommand:
    issue_id: UUID
    note: str | None = None
    expected_version: int | None = None
    action: Literal["START"] = "START"


@dataclass(slots=True)
class ResolveCommand:
    issue_id: UUID
    resolution_note: str
    after_photos: list[IncomingFile]
    before_photos: list[IncomingFile] = field(default_factory=list)
    actions: list[ResolutionAction] = field(default_factory=list)
    expected_version: int | None = None
    action: Literal["RESOLVE"] = "RESOLVE"


WorkOrderCommand = AssignCommand | StartCommand | ResolveCommand


class ResultTeam(CamelModel):
    id: UUID
    name: str
    department: str


class ResultIssue(CamelModel):
    id: UUID
    tracking_code: str
    status: IssueStatus
    previous_status: IssueStatus
    version: int
    assigned_team: ResultTeam | None
    assigned_at: datetime | None
    started_at: datetime | None
    resolved_at: datetime | None
    resolution_hours: float | None
    sla_resolve_due: datetime | None
    sla_breached: bool


class ResultAttachment(CamelModel):
    id: UUID
    kind: AttachmentKind
    url: str
    width: int | None
    height: int | None


class WorkOrderResult(CamelModel):
    action: Literal["ASSIGN", "START", "RESOLVE"]
    issue: ResultIssue
    assignment_id: UUID | None
    attachments: list[ResultAttachment]
    notified_citizen_count: int
    notified_staff_count: int


async def assign_and_resolve_work_order(ctx: ServiceContext, actor: Actor, command: WorkOrderCommand) -> WorkOrderResult:
    match command:
        case AssignCommand():
            return await _assign(ctx, actor, command)
        case StartCommand():
            return await _start(ctx, actor, command)
        case ResolveCommand():
            return await _resolve(ctx, actor, command)


# ── yardımcılar ──────────────────────────────────────────────────


async def _load_for_update(session: AsyncSession, issue_id: UUID) -> Issue:
    """Satırı işlem boyunca kilitler (aynı işe eşzamanlı müdahaleleri sıraya sokar)"""
    issue = await session.scalar(select(Issue).options(selectinload(Issue.category)).where(Issue.id == issue_id).with_for_update(of=Issue))
    if issue is None:
        raise not_found("Sorun kaydı")
    if issue.merged_into_id:
        raise AppError("CONFLICT", "Bu kayıt başka bir kayıtla birleştirilmiş; ana kayıt üzerinden işlem yapın.")
    return issue


def _check_version(issue: Issue, expected: int | None) -> None:
    if expected is not None and expected != issue.version:
        raise AppError("VERSION_CONFLICT", f"Kayıt siz görüntüledikten sonra değişti (beklenen sürüm {expected}, güncel {issue.version}). Sayfayı yenileyin.")


async def _assert_field_access(session: AsyncSession, actor: Actor, issue: Issue) -> None:
    if actor.role == UserRole.ADMIN:
        return
    if actor.role == UserRole.DEPT_MANAGER:
        if issue.department_id != actor.department_id:
            raise forbidden("Bu iş sizin biriminize ait değil.")
        return
    if actor.role != UserRole.FIELD_AGENT:
        raise forbidden()
    if issue.assigned_team_id is None:
        raise AppError("INVALID_TRANSITION", "Bu iş henüz bir ekibe atanmamış.")
    member = await session.get(TeamMember, (issue.assigned_team_id, actor.id))
    if member is None:
        raise AppError("NOT_TEAM_MEMBER", "Bu iş sizin ekibinize atanmamış.")


def _history(issue_id: UUID, frm: IssueStatus | None, to: IssueStatus, actor: Actor, note: str | None, now: datetime) -> IssueStatusHistory:
    return IssueStatusHistory(issue_id=issue_id, from_status=frm, to_status=to, changed_by=actor.id, note=note, created_at=now)


async def _result(
    ctx: ServiceContext,
    session: AsyncSession,
    action: Literal["ASSIGN", "START", "RESOLVE"],
    issue: Issue,
    previous: IssueStatus,
    assignment_id: UUID | None,
    attachments: list[Attachment],
    citizens: int,
    staff: int,
) -> WorkOrderResult:
    team = (
        await session.scalar(select(Team).options(selectinload(Team.department)).where(Team.id == issue.assigned_team_id)) if issue.assigned_team_id else None
    )
    return WorkOrderResult(
        action=action,
        issue=ResultIssue(
            id=issue.id,
            tracking_code=issue.tracking_code,
            status=issue.status,
            previous_status=previous,
            version=issue.version,
            assigned_team=ResultTeam(id=team.id, name=team.name, department=team.department.name) if team else None,
            assigned_at=issue.assigned_at,
            started_at=issue.started_at,
            resolved_at=issue.resolved_at,
            resolution_hours=round_half_up((issue.resolved_at - issue.first_reported_at).total_seconds() / 3600, 1) if issue.resolved_at else None,
            sla_resolve_due=issue.sla_resolve_due,
            sla_breached=issue.sla_breached,
        ),
        assignment_id=assignment_id,
        attachments=[ResultAttachment(id=a.id, kind=a.kind, url=ctx.storage.public_url(a.storage_key), width=a.width, height=a.height) for a in attachments],
        notified_citizen_count=citizens,
        notified_staff_count=staff,
    )


def _issue_payload(issue: Issue, previous: IssueStatus, to: IssueStatus, actor: Actor) -> dict[str, object]:
    return {
        "issueId": str(issue.id),
        "trackingCode": issue.tracking_code,
        "from": previous.value,
        "to": to.value,
        "actorId": str(actor.id),
        "categoryCode": issue.category.code,
        "teamId": str(issue.assigned_team_id) if issue.assigned_team_id else None,
    }


# ── ASSIGN ───────────────────────────────────────────────────────


async def _assign(ctx: ServiceContext, actor: Actor, cmd: AssignCommand) -> WorkOrderResult:
    if actor.role not in DISPATCH_ROLES:
        raise forbidden("İş atamasını yalnızca operatör veya birim yöneticisi yapabilir.")
    now = ctx.now()
    pending = PendingEvents(ctx.events)
    async with ctx.sessions.begin() as session:
        issue = await _load_for_update(session, cmd.issue_id)
        _check_version(issue, cmd.expected_version)
        team = await session.scalar(select(Team).options(selectinload(Team.department), selectinload(Team.members)).where(Team.id == cmd.team_id))
        if team is None:
            raise not_found("Ekip")
        if not team.is_active:
            raise AppError("TEAM_INACTIVE", "Seçilen ekip aktif değil.")
        if actor.role == UserRole.DEPT_MANAGER:
            if issue.department_id != actor.department_id:
                raise forbidden("Yalnızca kendi biriminizin işlerini atayabilirsiniz.")
            if team.department_id != actor.department_id:
                raise AppError("TEAM_DEPARTMENT_MISMATCH", "Yalnızca kendi biriminizin ekiplerine atama yapabilirsiniz.")
        if issue.status == IssueStatus.ASSIGNED and issue.assigned_team_id == team.id:
            raise AppError("CONFLICT", "Bu iş zaten bu ekibe atanmış.")

        previous = issue.status
        # NEW → VERIFIED → ASSIGNED: doğrulama adımı tarihçede ayrıca görünür (süre analizleri için)
        if previous == IssueStatus.NEW:
            assert_transition(IssueStatus.NEW, IssueStatus.VERIFIED, actor.role)
            session.add(_history(issue.id, IssueStatus.NEW, IssueStatus.VERIFIED, actor, "Atama sırasında doğrulandı.", now))
            assert_transition(IssueStatus.VERIFIED, IssueStatus.ASSIGNED, actor.role)
        else:
            assert_transition(previous, IssueStatus.ASSIGNED, actor.role)

        await session.execute(update(Assignment).where(Assignment.issue_id == issue.id, Assignment.unassigned_at.is_(None)).values(unassigned_at=now))
        assignment = Assignment(issue_id=issue.id, team_id=team.id, assigned_by_id=actor.id, note=cmd.note, assigned_at=now)
        session.add(assignment)
        old_team, old_dept = issue.assigned_team_id, issue.department_id
        issue.status = IssueStatus.ASSIGNED
        issue.assigned_team_id = team.id
        issue.department_id = team.department_id  # başka birimin ekibine yönlendirildiyse sorumluluk o birime geçer
        issue.assigned_at = now
        issue.verified_at = issue.verified_at or now
        issue.version += 1
        session.add(
            _history(
                issue.id,
                IssueStatus.VERIFIED if previous == IssueStatus.NEW else previous,
                IssueStatus.ASSIGNED,
                actor,
                cmd.note or f"{team.name} ekibine atandı.",
                now,
            )
        )
        session.add(
            AuditLog(
                actor_id=actor.id,
                action="WORK_ORDER_ASSIGNED",
                entity_type="issue",
                entity_id=issue.id,
                diff={
                    "status": [previous, IssueStatus.ASSIGNED],
                    "team": [str(old_team) if old_team else None, str(team.id)],
                    "department": [str(old_dept), str(team.department_id)],
                },
            )
        )
        await session.flush()
        geo = geo_reference(issue.latitude, issue.longitude)
        staff = await notify_users(
            session,
            [m.user_id for m in team.members],
            Message(
                NotificationType.ISSUE_ASSIGNED,
                "Yeni iş emri",
                f"{issue.tracking_code} · {issue.title} · Koordinat: {geo['decimal']} ({geo['dms']})",
                {
                    "issueId": str(issue.id),
                    "trackingCode": issue.tracking_code,
                    "assignmentId": str(assignment.id),
                    "latitude": issue.latitude,
                    "longitude": issue.longitude,
                    "googleMapsUrl": geo["googleMapsUrl"],
                    "directionsUrl": geo["directionsUrl"],
                },
            ),
        )
        citizens = await notify_issue_followers(
            session,
            issue.id,
            Message(
                NotificationType.ISSUE_STATUS_CHANGED,
                "Bildiriminiz ilgili ekibe yönlendirildi",
                f"{issue.tracking_code} numaralı bildiriminiz {team.department.name} — {team.name} ekibine atandı.",
                {"issueId": str(issue.id), "trackingCode": issue.tracking_code, "status": IssueStatus.ASSIGNED},
            ),
            [actor.id],
        )
        pending.add(ev.ISSUE_STATUS_CHANGED, _issue_payload(issue, previous, IssueStatus.ASSIGNED, actor))
        pending.add(ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in staff + citizens], "type": NotificationType.ISSUE_ASSIGNED, "issueId": str(issue.id)})
        result = await _result(ctx, session, "ASSIGN", issue, previous, assignment.id, [], len(citizens), len(staff))
    pending.flush()
    return result


# ── START ────────────────────────────────────────────────────────


async def _start(ctx: ServiceContext, actor: Actor, cmd: StartCommand) -> WorkOrderResult:
    if actor.role not in FIELD_ROLES:
        raise forbidden("İşi yalnızca saha ekibi başlatabilir.")
    now = ctx.now()
    pending = PendingEvents(ctx.events)
    async with ctx.sessions.begin() as session:
        issue = await _load_for_update(session, cmd.issue_id)
        _check_version(issue, cmd.expected_version)
        await _assert_field_access(session, actor, issue)
        assert_transition(issue.status, IssueStatus.IN_PROGRESS, actor.role)
        previous = issue.status
        issue.status = IssueStatus.IN_PROGRESS
        issue.started_at = issue.started_at or now
        issue.version += 1
        if issue.assigned_team_id:
            await sync_team_duty_after_work(session, issue.assigned_team_id, "STARTED", now)
        session.add(_history(issue.id, previous, IssueStatus.IN_PROGRESS, actor, cmd.note, now))
        session.add(
            AuditLog(
                actor_id=actor.id, action="WORK_ORDER_STARTED", entity_type="issue", entity_id=issue.id, diff={"status": [previous, IssueStatus.IN_PROGRESS]}
            )
        )
        await session.flush()
        citizens = await notify_issue_followers(
            session,
            issue.id,
            Message(
                NotificationType.ISSUE_STATUS_CHANGED,
                "Ekip sahada çalışmaya başladı",
                f"{issue.tracking_code} numaralı bildiriminiz için ekip çalışmaya başladı.",
                {"issueId": str(issue.id), "trackingCode": issue.tracking_code, "status": IssueStatus.IN_PROGRESS},
            ),
            [actor.id],
        )
        pending.add(ev.ISSUE_STATUS_CHANGED, _issue_payload(issue, previous, IssueStatus.IN_PROGRESS, actor))
        pending.add(ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in citizens], "type": NotificationType.ISSUE_STATUS_CHANGED, "issueId": str(issue.id)})
        result = await _result(ctx, session, "START", issue, previous, None, [], len(citizens), 0)
    pending.flush()
    return result


# ── RESOLVE ──────────────────────────────────────────────────────


def _truncate(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


async def _resolve(ctx: ServiceContext, actor: Actor, cmd: ResolveCommand) -> WorkOrderResult:
    if actor.role not in FIELD_ROLES:
        raise forbidden("İşi yalnızca saha ekibi kapatabilir.")
    note = cmd.resolution_note.strip()
    if len(note) < 10:
        raise AppError("VALIDATION_ERROR", "Çözüm notu en az 10 karakter olmalı.", details=[ErrorDetail("resolutionNote", "too_short")])
    if not cmd.after_photos:
        raise AppError("PHOTO_REQUIRED", "İşi kapatmak için en az bir çözüm sonrası fotoğrafı yükleyin.")

    # Erken yetki kontrolü — yetkisiz kullanıcının dosyalarını hiç işlememek için
    async with ctx.sessions() as session:
        preview = await session.scalar(select(Issue).options(selectinload(Issue.category)).where(Issue.id == cmd.issue_id))
        if preview is None:
            raise not_found("Sorun kaydı")
        await _assert_field_access(session, actor, preview)
        winter = preview.category.winter_ops
    actions = list(dict.fromkeys(cmd.actions))
    if winter and not actions:
        raise AppError(
            "VALIDATION_ERROR",
            "Kış operasyonu işlerinde yapılan müdahaleyi (kar küreme, tuzlama vb.) işaretleyin.",
            details=[ErrorDetail("actions", "required")],
        )

    now = ctx.now()
    after = await store_photos(ctx.storage, cmd.after_photos, now)
    before: list[StoredPhoto] = []
    try:
        before = await store_photos(ctx.storage, cmd.before_photos, now) if cmd.before_photos else []
    except BaseException:
        await discard_photos(ctx.storage, after)
        raise
    pending = PendingEvents(ctx.events)
    try:
        async with ctx.sessions.begin() as session:
            issue = await _load_for_update(session, cmd.issue_id)
            _check_version(issue, cmd.expected_version)
            await _assert_field_access(session, actor, issue)
            assert_transition(issue.status, IssueStatus.RESOLVED, actor.role)
            previous = issue.status
            breached = issue.sla_breached or (issue.sla_resolve_due is not None and now > issue.sla_resolve_due)
            issue.status = IssueStatus.RESOLVED
            issue.started_at = issue.started_at or now
            issue.resolved_at = now
            issue.resolved_by_id = actor.id
            issue.resolution_note = note
            issue.resolution_actions = actions
            issue.sla_breached = breached
            issue.version += 1
            await session.flush()
            if issue.assigned_team_id:
                await sync_team_duty_after_work(session, issue.assigned_team_id, "RESOLVED", now)
            if previous == IssueStatus.ASSIGNED:
                # İşe başla adımı atlandıysa tarihçeye örtük başlangıç düşülür
                session.add(_history(issue.id, IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, actor, "Çözümle birlikte başlatıldı.", now))
            session.add(
                _history(
                    issue.id,
                    IssueStatus.IN_PROGRESS if previous == IssueStatus.ASSIGNED else previous,
                    IssueStatus.RESOLVED,
                    actor,
                    note,
                    now + timedelta(milliseconds=1),
                )
            )
            rows = [
                Attachment(
                    issue_id=issue.id,
                    uploaded_by=actor.id,
                    kind=kind,
                    storage_key=p.storage_key,
                    mime_type=p.mime_type,
                    size_bytes=p.size_bytes,
                    width=p.width,
                    height=p.height,
                    sha256=p.sha256,
                    created_at=now,
                )
                for kind, photos in ((AttachmentKind.BEFORE, before), (AttachmentKind.AFTER, after))
                for p in photos
            ]
            session.add_all(rows)
            await session.flush()
            session.add(
                AuditLog(
                    actor_id=actor.id,
                    action="WORK_ORDER_RESOLVED",
                    entity_type="issue",
                    entity_id=issue.id,
                    diff={"status": [previous, IssueStatus.RESOLVED], "slaBreached": breached, "attachments": [str(a.id) for a in rows]},
                )
            )
            citizens = await notify_issue_followers(
                session,
                issue.id,
                Message(
                    NotificationType.ISSUE_RESOLVED,
                    "Bildirdiğiniz sorun çözüldü",
                    f'{issue.tracking_code} numaralı bildiriminiz çözüldü: "{_truncate(note, 140)}". Sorun devam ediyorsa 7 gün içinde itiraz edebilirsiniz.',
                    {
                        "issueId": str(issue.id),
                        "trackingCode": issue.tracking_code,
                        "status": IssueStatus.RESOLVED,
                        "afterPhotoUrls": [ctx.storage.public_url(p.storage_key) for p in after],
                        "feedbackDeadline": (now + timedelta(days=7)).isoformat(),
                    },
                ),
                [actor.id],
            )
            pending.add(ev.ISSUE_STATUS_CHANGED, _issue_payload(issue, previous, IssueStatus.RESOLVED, actor))
            pending.add(ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in citizens], "type": NotificationType.ISSUE_RESOLVED, "issueId": str(issue.id)})
            result = await _result(ctx, session, "RESOLVE", issue, previous, None, rows, len(citizens), 0)
    except BaseException:
        await discard_photos(ctx.storage, before + after)
        raise
    pending.flush()
    return result


async def category_of(session: AsyncSession, issue_id: UUID) -> Category | None:
    return await session.scalar(select(Category).join(Issue, Issue.category_id == Category.id).where(Issue.id == issue_id))
