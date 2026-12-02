"""Operatörün onayladığı mükerrer kaydı ana kayda birleştirme.

- kaynak kaydın bildirimleri, fotoğrafları ve "ben de gördüm" destekleri ana kayda taşınır,
- ana kaydın sayaçları, aciliyet puanı, ulaşım etkisi ve öncelik puanı (yalnız yukarı) güncellenir,
- kaynak kayıt DUPLICATE olur ve `merged_into_id` ile ana kayda bağlanır,
- kaynak kaydı takip eden vatandaşlara yeni takip kodu bildirilir."""

from decimal import Decimal
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import selectinload

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError, forbidden, not_found
from app.core.events import PendingEvents
from app.core.security import Actor
from app.models import (
    Attachment,
    AuditLog,
    Issue,
    IssueStatusHistory,
    IssueSupport,
    Report,
    WeatherAlert,
)
from app.models.enums import IssueStatus, NotificationType, UserRole
from app.modules.issues.priority import (
    PriorityInput,
    compute_priority,
    is_more_urgent,
    more_severe_mobility,
)
from app.modules.issues.status import OPEN_STATUSES
from app.modules.notifications.service import Message, notify_issue_followers
from app.schemas.base import CamelModel

DISPATCHERS = frozenset({UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN})


class MergeTarget(CamelModel):
    id: UUID
    tracking_code: str
    report_count: int
    support_count: int
    priority_score: float
    urgency_score: int | None


class MergeSource(CamelModel):
    id: UUID
    tracking_code: str
    status: IssueStatus


class MergeResult(CamelModel):
    target: MergeTarget
    source: MergeSource
    moved_reports: int
    notified_citizen_count: int


async def merge_issues(ctx: ServiceContext, actor: Actor, source_id: UUID, target_id: UUID) -> MergeResult:
    if actor.role not in DISPATCHERS:
        raise forbidden("Birleştirmeyi yalnızca operatör veya birim yöneticisi yapabilir.")
    if source_id == target_id:
        raise AppError("VALIDATION_ERROR", "Bir kayıt kendisiyle birleştirilemez.")
    now = ctx.now()
    pending = PendingEvents(ctx.events)
    async with ctx.sessions.begin() as session:
        # Kilitlenmeyi önlemek için iki satır her zaman aynı sırayla kilitlenir
        await session.execute(select(Issue.id).where(Issue.id.in_(sorted([source_id, target_id]))).order_by(Issue.id).with_for_update())
        source = await session.scalar(select(Issue).options(selectinload(Issue.category)).where(Issue.id == source_id))
        target = await session.scalar(select(Issue).options(selectinload(Issue.category)).where(Issue.id == target_id))
        if source is None:
            raise not_found("Birleştirilecek kayıt")
        if target is None:
            raise not_found("Ana kayıt")
        if source.merged_into_id or target.merged_into_id:
            raise AppError("CONFLICT", "Kayıtlardan biri zaten birleştirilmiş.")
        if source.status not in OPEN_STATUSES:
            raise AppError("INVALID_TRANSITION", "Yalnızca açık bir kayıt birleştirilebilir.")
        if target.status not in OPEN_STATUSES:
            raise AppError("INVALID_TRANSITION", "Ana kayıt açık olmalı.")
        if source.category.group != target.category.group:
            raise AppError("VALIDATION_ERROR", "Farklı kategori gruplarındaki kayıtlar birleştirilemez.")
        if actor.role == UserRole.DEPT_MANAGER and (source.department_id != actor.department_id or target.department_id != actor.department_id):
            raise forbidden("Yalnızca kendi biriminizin kayıtlarını birleştirebilirsiniz.")

        moved = (await session.execute(update(Report).where(Report.issue_id == source.id).values(issue_id=target.id, was_merged=True))).rowcount  # type: ignore[attr-defined]
        await session.execute(update(Attachment).where(Attachment.issue_id == source.id).values(issue_id=target.id))
        supports = (await session.scalars(select(IssueSupport).where(IssueSupport.issue_id == source.id))).all()
        if supports:
            await session.execute(
                pg_insert(IssueSupport)
                .values([{"issue_id": target.id, "user_id": s.user_id, "created_at": s.created_at} for s in supports])
                .on_conflict_do_nothing()
            )
            await session.execute(delete(IssueSupport).where(IssueSupport.issue_id == source.id))

        report_count = await session.scalar(select(func.count()).select_from(Report).where(Report.issue_id == target.id)) or 0
        support_count = await session.scalar(select(func.count()).select_from(IssueSupport).where(IssueSupport.issue_id == target.id)) or 0
        avg_urgency, max_ai = (
            await session.execute(select(func.avg(Report.citizen_urgency), func.max(Report.ai_urgency)).where(Report.issue_id == target.id))
        ).one()
        urgency_score = max(target.urgency_score or 0, source.urgency_score or 0, max_ai or 0) or None
        mobility = more_severe_mobility(target.mobility_impact, source.mobility_impact)
        severity = await session.scalar(select(WeatherAlert.severity).where(WeatherAlert.id == target.weather_alert_id)) if target.weather_alert_id else None
        pr = compute_priority(
            PriorityInput(
                category_base_weight=target.category.base_weight,
                report_count=report_count,
                support_count=support_count,
                average_citizen_urgency=float(avg_urgency or 2),
                near_critical_facility=target.near_critical_facility or source.near_critical_facility,
                weather_alert_severity=severity,
                recurrence_index=max(target.recurrence_index, source.recurrence_index),
                mobility_impact=mobility,
                urgency_score=urgency_score,
            )
        )
        new_score = max(float(target.priority_score), pr.score)
        old_target_count = target.report_count
        target.report_count = report_count
        target.support_count = support_count
        target.urgency_score = urgency_score
        target.mobility_impact = mobility
        target.priority_score = Decimal(str(new_score))
        target.priority = pr.priority if is_more_urgent(pr.priority, target.priority) else target.priority
        target.near_critical_facility = target.near_critical_facility or source.near_critical_facility
        target.first_reported_at = min(source.first_reported_at, target.first_reported_at)
        target.last_reported_at = max(source.last_reported_at, target.last_reported_at)
        target.version += 1
        source_status = source.status
        source.status = IssueStatus.DUPLICATE
        source.merged_into_id = target.id
        source.report_count = 0
        source.support_count = 0
        source.version += 1

        note = f"{source.tracking_code} kaydı {target.tracking_code} ile birleştirildi."
        session.add_all(
            [
                IssueStatusHistory(
                    issue_id=source.id, from_status=source_status, to_status=IssueStatus.DUPLICATE, changed_by=actor.id, note=note, created_at=now
                ),
                IssueStatusHistory(issue_id=target.id, from_status=target.status, to_status=target.status, changed_by=actor.id, note=note, created_at=now),
                AuditLog(
                    actor_id=actor.id,
                    action="ISSUES_MERGED",
                    entity_type="issue",
                    entity_id=target.id,
                    diff={"source": str(source.id), "movedReports": moved, "reportCount": [old_target_count, report_count]},
                ),
            ]
        )
        await session.flush()
        recipients = await notify_issue_followers(
            session,
            target.id,
            Message(
                NotificationType.ISSUE_MERGED,
                "Bildiriminiz başka bir kayıtla birleştirildi",
                f"{source.tracking_code} numaralı bildiriminiz aynı sorun için açılmış {target.tracking_code} kaydına eklendi. Takibe bu kodla devam edebilirsiniz.",
                {"issueId": str(target.id), "trackingCode": target.tracking_code, "previousTrackingCode": source.tracking_code},
            ),
            [actor.id],
        )
        pending.add(ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in recipients], "type": NotificationType.ISSUE_MERGED, "issueId": str(target.id)})
        result = MergeResult(
            target=MergeTarget(
                id=target.id,
                tracking_code=target.tracking_code,
                report_count=report_count,
                support_count=support_count,
                priority_score=new_score,
                urgency_score=urgency_score,
            ),
            source=MergeSource(id=source.id, tracking_code=source.tracking_code, status=IssueStatus.DUPLICATE),
            moved_reports=moved,
            notified_citizen_count=len(recipients),
        )
    pending.flush()
    return result
