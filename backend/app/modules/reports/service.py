"""Bildirim alma ve 50 m kümeleme (tekilleştirme).

Algoritma:
 1. Doğrulama: kategori aktif mi, konum hizmet alanında mı, GPS doğruluğu yeterli mi,
    e-posta doğrulanmış mı, saatlik bildirim kotası aşıldı mı.
 2. Idempotency: aynı kullanıcı + anahtar daha önce işlendiyse aynı sonuç döner.
 3. Fotoğraflar işlem dışında işlenip depolanır (EXIF temizliği, yeniden kodlama).
 4. İşlem başlar; bölge (kategori × H3 r7 hücreleri) danışma kilidiyle kilitlenir.
 5. PostGIS `ST_DWithin` ile kategori yarıçapı (varsayılan 50 m) içindeki en yakın AÇIK kayıt
    aranır (FOR UPDATE).
    5a. Bulunursa → BİRLEŞTİR: bildirim mevcut kayda bağlanır, sayaç artar, öncelik yeniden
        hesaplanır; öncelik yükseldiyse SLA süreleri kısalır. Aynı kişi aynı kaydı ikinci kez
        bildirirse sayaç artmaz (ALREADY_REPORTED).
    5b. Bulunmazsa → YENİ KAYIT: aynı noktada son N günde çözülmüş kayıt varsa yeni kayıt onun
        "tekrarı" olarak işaretlenir (kronik nokta zinciri).
 6. Bildirim sahibine uygulama içi bildirim düşer; commit sonrası alan olayları yayınlanır."""

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError, not_found
from app.core.events import PendingEvents
from app.core.mathutil import round_half_up
from app.core.security import Actor
from app.geo import BoundingBox, LatLng, cells_covering_radius, h3_indexes
from app.geo.sql import advisory_xact_lock, distance_m, geog_point, within
from app.models import (
    Attachment,
    AuditLog,
    Category,
    CriticalFacility,
    Issue,
    IssueStatusHistory,
    Neighbourhood,
    Report,
    SlaPolicy,
    User,
    WeatherAlert,
)
from app.models.enums import (
    AlertSeverity,
    AttachmentKind,
    IssueStatus,
    LocationSource,
    NotificationType,
    Priority,
    ReportChannel,
    UserRole,
)
from app.modules.dispatch.service import notify_nearby_field_teams
from app.modules.issues.priority import (
    PriorityInput,
    compute_priority,
    is_more_urgent,
    more_severe_mobility,
)
from app.modules.issues.sla import DEFAULT_SLA, SlaMinutes, sla_due_dates
from app.modules.issues.status import OPEN_STATUSES, RESOLVED_STATUSES
from app.modules.issues.tracking import generate_tracking_code
from app.modules.notifications.service import Message, notify_users
from app.modules.reports.schemas import (
    CategoryRef,
    CreateReportInput,
    CreateReportResult,
    IssueSummary,
    MergeInfo,
    NearbyCandidate,
    RecurrenceInfo,
    TriageBrief,
)
from app.modules.triage.classifier import TriageCategory, triage
from app.storage.images import StoredPhoto, discard_photos, store_photos

_ALERT_RANK = {AlertSeverity.YELLOW: 1, AlertSeverity.ORANGE: 2, AlertSeverity.RED: 3}


def service_area(ctx: ServiceContext) -> BoundingBox:
    s = ctx.settings
    return BoundingBox(s.city_bbox_min_lat, s.city_bbox_max_lat, s.city_bbox_min_lng, s.city_bbox_max_lng)


def assert_in_service_area(ctx: ServiceContext, p: LatLng) -> None:
    if not service_area(ctx).contains(p):
        raise AppError("OUT_OF_SERVICE_AREA", "Bildirilen konum belediye hizmet alanı dışında.")


async def issue_summary(session: AsyncSession, issue_id: UUID) -> IssueSummary:
    issue = await session.scalar(
        select(Issue)
        .options(selectinload(Issue.category), selectinload(Issue.neighbourhood))
        .where(Issue.id == issue_id)
        .execution_options(populate_existing=True)
    )
    assert issue is not None
    return IssueSummary(
        id=issue.id,
        tracking_code=issue.tracking_code,
        status=issue.status,
        priority=issue.priority,
        priority_score=float(issue.priority_score),
        report_count=issue.report_count,
        support_count=issue.support_count,
        category=CategoryRef(id=issue.category.id, code=issue.category.code, name=issue.category.name_tr),
        latitude=issue.latitude,
        longitude=issue.longitude,
        neighbourhood=issue.neighbourhood.name if issue.neighbourhood else None,
    )


async def resolve_neighbourhood(session: AsyncSession, p: LatLng) -> UUID | None:
    """Sınır poligonu içeren mahalle; poligon yoksa en yakın mahalle merkezi"""
    pt = geog_point(p)
    center = func.ST_SetSRID(func.ST_MakePoint(Neighbourhood.longitude, Neighbourhood.latitude), 4326)
    return await session.scalar(
        select(Neighbourhood.id)
        .order_by(
            (Neighbourhood.boundary.is_not(None) & func.coalesce(func.ST_Covers(Neighbourhood.boundary, pt), False)).desc(),
            func.ST_Distance(func.geography(center), pt),
        )
        .limit(1)
    )


async def near_critical_facility(session: AsyncSession, p: LatLng, radius_m: float) -> bool:
    return bool(await session.scalar(select(exists().where(within(CriticalFacility.location, p, radius_m)))))


async def active_weather_alert(session: AsyncSession, ctx: ServiceContext) -> WeatherAlert | None:
    now = ctx.now()
    alerts = (await session.scalars(select(WeatherAlert).where(WeatherAlert.starts_at <= now, WeatherAlert.ends_at >= now))).all()
    return max(alerts, key=lambda a: (_ALERT_RANK[a.severity], a.starts_at), default=None)


async def sla_policy_for(session: AsyncSession, category_id: UUID, priority: Priority) -> SlaMinutes:
    policy = await session.scalar(select(SlaPolicy).where(SlaPolicy.category_id == category_id, SlaPolicy.priority == priority))
    return SlaMinutes(policy.response_minutes, policy.resolve_minutes) if policy else DEFAULT_SLA[priority]


async def attach_photos(
    session: AsyncSession, photos: list[StoredPhoto], issue_id: UUID, report_id: UUID | None, uploaded_by: UUID, kind: AttachmentKind
) -> None:
    for p in photos:
        session.add(
            Attachment(
                issue_id=issue_id,
                report_id=report_id,
                uploaded_by=uploaded_by,
                kind=kind,
                storage_key=p.storage_key,
                mime_type=p.mime_type,
                size_bytes=p.size_bytes,
                width=p.width,
                height=p.height,
                sha256=p.sha256,
            )
        )


@dataclass(slots=True)
class _Prepared:
    category: Category
    point: LatLng
    radius_m: int
    citizen_urgency: int
    triage_score: int
    triage_level: str
    triage_labels: list[str]
    ai_signals: dict[str, object]
    mobility: object


async def _replay(session: AsyncSession, actor: Actor, key: str) -> CreateReportResult | None:
    previous = await session.scalar(select(Report).where(Report.reporter_id == actor.id, Report.idempotency_key == key))
    if previous is None:
        return None
    photo_count = await session.scalar(select(func.count()).select_from(Attachment).where(Attachment.report_id == previous.id)) or 0
    summary = await issue_summary(session, previous.issue_id)
    merge = (
        MergeInfo(distance_m=previous.merge_distance_m, previous_priority_score=summary.priority_score, priority_escalated=False)
        if previous.was_merged and previous.merge_distance_m is not None
        else None
    )
    return CreateReportResult(
        outcome="MERGED" if previous.was_merged else "CREATED",
        replayed=True,
        report_id=previous.id,
        issue=summary,
        merge=merge,
        recurrence=None,
        priority_breakdown=None,
        photo_count=photo_count,
        nearby_field_staff_notified=0,
    )


async def create_or_merge_report(ctx: ServiceContext, actor: Actor, data: CreateReportInput) -> CreateReportResult:
    now = ctx.now()
    s = ctx.settings
    point = LatLng(data.latitude, data.longitude)

    # 1) Doğrulamalar
    assert_in_service_area(ctx, point)
    if data.location_accuracy_m is not None and data.location_accuracy_m > s.max_location_accuracy_m:
        raise AppError("LOW_LOCATION_ACCURACY", f"Konum doğruluğu düşük (±{round(data.location_accuracy_m)} m). Lütfen noktayı haritada işaretleyin.")

    async with ctx.sessions() as session:
        category = await session.get(Category, data.category_id)
        reporter = await session.get(User, actor.id)
        if category is None:
            raise not_found("Kategori")
        if not category.is_active:
            raise AppError("CATEGORY_INACTIVE", "Bu kategori artık bildirim kabul etmiyor.")
        if reporter is None or not reporter.is_active or reporter.deleted_at is not None:
            raise AppError("UNAUTHORIZED", "Hesap aktif değil.")
        if reporter.email_verified_at is None:
            raise AppError("EMAIL_NOT_VERIFIED", "Bildirim yapabilmek için e-posta adresinizi doğrulayın.")

        # 2) Idempotency
        if data.idempotency_key:
            replay = await _replay(session, actor, data.idempotency_key)
            if replay:
                return replay

        # Kötüye kullanım koruması: vatandaş başına saatlik kota (personel ve cihazlar muaf)
        is_citizen = actor.role == UserRole.CITIZEN
        if is_citizen:
            count = await session.scalar(
                select(func.count()).select_from(Report).where(Report.reporter_id == actor.id, Report.created_at >= now - timedelta(hours=1))
            )
            if (count or 0) >= s.reports_per_user_per_hour:
                raise AppError("RATE_LIMITED", "Kısa sürede çok fazla bildirim yaptınız. Lütfen daha sonra tekrar deneyin.")

    # Akıllı sınıflandırma: metinden 1–10 aciliyet ve (kış kategorilerinde) ulaşım etkisi
    analysis = triage(data.description, TriageCategory(category.code, category.base_weight, category.winter_ops), data.mobility_impact)
    mobility = (data.mobility_impact or analysis.detected_mobility_impact) if category.winter_ops else None
    ai_signals = [{"label": sig.label, "kind": sig.kind, "points": sig.points} for sig in analysis.signals]

    # 3) Fotoğraflar (işlem dışında — CPU yoğun)
    photos = await store_photos(ctx.storage, data.photos, now) if data.photos else []

    radius = (category.dedup_radius_m or s.default_dedup_radius_m) if category.merge_enabled else 0
    urgency = data.citizen_urgency or 2
    pending = PendingEvents(ctx.events)
    channel = data.channel or ReportChannel.WEB

    def new_report(issue_id: UUID, *, merged: bool, merge_distance: float | None) -> Report:
        return Report(
            issue_id=issue_id,
            reporter_id=actor.id,
            is_anonymous=data.is_anonymous,
            category_id=category.id,
            description=data.description,
            latitude=point.latitude,
            longitude=point.longitude,
            location_accuracy_m=data.location_accuracy_m,
            location_source=data.location_source or LocationSource.MAP_PICK,
            citizen_urgency=urgency,
            channel=channel,
            mobility_impact=mobility,
            camera_id=data.camera_id,
            device_id=data.device_id,
            ai_urgency=analysis.score,
            ai_signals={"signals": ai_signals},
            was_merged=merged,
            merge_distance_m=merge_distance,
            idempotency_key=data.idempotency_key,
            created_at=now,
        )

    try:
        async with ctx.sessions.begin() as session:
            # 4) Bölge kilidi
            for cell in cells_covering_radius(point, max(radius, 1), 7):
                await advisory_xact_lock(session, f"report:{category.id}:{cell}")

            # 5) Açık kayıt araması
            nearby = None
            if category.merge_enabled:
                dist = distance_m(Issue.location, point).label("d")
                nearby = (
                    await session.execute(
                        select(Issue, dist)
                        .where(
                            Issue.category_id == category.id,
                            Issue.merged_into_id.is_(None),
                            Issue.status.in_(OPEN_STATUSES),
                            within(Issue.location, point, radius),
                        )
                        .order_by(dist, Issue.first_reported_at)
                        .limit(1)
                        .with_for_update(of=Issue)
                    )
                ).first()

            if nearby:
                # 5a) BİRLEŞTİR
                existing, d = nearby
                d = round_half_up(float(d), 1)
                already = await session.scalar(select(Report.id).where(Report.issue_id == existing.id, Report.reporter_id == actor.id).limit(1))
                if already:
                    result = CreateReportResult(
                        outcome="ALREADY_REPORTED",
                        replayed=False,
                        report_id=already,
                        issue=await issue_summary(session, existing.id),
                        merge=MergeInfo(distance_m=d, previous_priority_score=float(existing.priority_score), priority_escalated=False),
                        recurrence=None,
                        priority_breakdown=None,
                        photo_count=0,
                        nearby_field_staff_notified=0,
                    )
                else:
                    report = new_report(existing.id, merged=True, merge_distance=d)
                    session.add(report)
                    await session.flush()
                    await attach_photos(session, photos, existing.id, report.id, actor.id, AttachmentKind.REPORT)

                    alert_sev = (
                        await session.scalar(select(WeatherAlert.severity).where(WeatherAlert.id == existing.weather_alert_id))
                        if existing.weather_alert_id
                        else None
                    )
                    avg_urgency = await session.scalar(select(func.avg(Report.citizen_urgency)).where(Report.issue_id == existing.id))
                    merged_mobility = more_severe_mobility(existing.mobility_impact, mobility)
                    merged_urgency = max(existing.urgency_score or 0, analysis.score)
                    pr = compute_priority(
                        PriorityInput(
                            category_base_weight=category.base_weight,
                            report_count=existing.report_count + 1,
                            support_count=existing.support_count,
                            average_citizen_urgency=float(avg_urgency or 2),
                            near_critical_facility=existing.near_critical_facility,
                            weather_alert_severity=alert_sev,
                            recurrence_index=existing.recurrence_index,
                            mobility_impact=merged_mobility,
                            urgency_score=merged_urgency,
                        )
                    )
                    # Puan yalnızca yukarı yönlü güncellenir: operatörün yükselttiği öncelik düşürülmez
                    previous_score = float(existing.priority_score)
                    new_score = max(previous_score, pr.score)
                    escalated = is_more_urgent(pr.priority, existing.priority)
                    new_priority = pr.priority if escalated else existing.priority
                    if escalated:
                        resp, resolve = sla_due_dates(existing.first_reported_at, await sla_policy_for(session, category.id, new_priority))
                        existing.sla_response_due = min(existing.sla_response_due, resp) if existing.sla_response_due else resp
                        existing.sla_resolve_due = min(existing.sla_resolve_due, resolve) if existing.sla_resolve_due else resolve
                    old_count, old_priority = existing.report_count, existing.priority
                    existing.report_count += 1
                    existing.priority_score = Decimal(str(new_score))
                    existing.mobility_impact = merged_mobility
                    existing.urgency_score = merged_urgency
                    existing.priority = new_priority
                    existing.last_reported_at = now
                    existing.version += 1

                    session.add(
                        AuditLog(
                            actor_id=actor.id,
                            device_id=data.device_id,
                            action="REPORT_MERGED",
                            entity_type="issue",
                            entity_id=existing.id,
                            diff={
                                "reportId": str(report.id),
                                "distanceM": d,
                                "reportCount": [old_count, existing.report_count],
                                "priorityScore": [previous_score, new_score],
                                "priority": [old_priority, new_priority],
                            },
                        )
                    )
                    await session.flush()
                    recipients = await notify_users(
                        session,
                        [actor.id] if is_citizen else [],
                        Message(
                            NotificationType.ISSUE_MERGED,
                            "Bildiriminiz mevcut bir kayda eklendi",
                            f"Bu sorun daha önce bildirilmiş ({existing.tracking_code}). Bildiriminiz kayda eklendi; toplam {existing.report_count} bildirim ile önceliği güncellendi.",
                            {"issueId": str(existing.id), "trackingCode": existing.tracking_code, "reportId": str(report.id)},
                        ),
                    )
                    pending.add(
                        ev.ISSUE_MERGED,
                        {"issueId": str(existing.id), "reportId": str(report.id), "reportCount": existing.report_count, "priorityScore": new_score},
                    )
                    pending.add(
                        ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in recipients], "type": NotificationType.ISSUE_MERGED, "issueId": str(existing.id)}
                    )
                    result = CreateReportResult(
                        outcome="MERGED",
                        replayed=False,
                        report_id=report.id,
                        issue=await issue_summary(session, existing.id),
                        merge=MergeInfo(distance_m=d, previous_priority_score=previous_score, priority_escalated=escalated),
                        recurrence=None,
                        priority_breakdown=pr.breakdown.as_camel(),
                        photo_count=len(photos),
                        nearby_field_staff_notified=0,
                    )
            else:
                # 5b) YENİ KAYIT
                previous = (
                    await session.execute(
                        select(Issue.id, Issue.tracking_code, Issue.recurrence_index)
                        .where(
                            Issue.category_id == category.id,
                            Issue.merged_into_id.is_(None),
                            Issue.status.in_(RESOLVED_STATUSES),
                            Issue.resolved_at >= now - timedelta(days=s.recurrence_window_days),
                            within(Issue.location, point, max(radius, s.default_dedup_radius_m)),
                        )
                        .order_by(Issue.resolved_at.desc())
                        .limit(1)
                    )
                ).first()
                recurrence_index = previous.recurrence_index + 1 if previous else 0
                neighbourhood_id = await resolve_neighbourhood(session, point)
                near_facility = await near_critical_facility(session, point, s.critical_facility_radius_m)
                alert = await active_weather_alert(session, ctx) if category.is_weather_sensitive else None
                pr = compute_priority(
                    PriorityInput(
                        category_base_weight=category.base_weight,
                        report_count=1,
                        support_count=0,
                        average_citizen_urgency=urgency,
                        near_critical_facility=near_facility,
                        weather_alert_severity=alert.severity if alert else None,
                        recurrence_index=recurrence_index,
                        mobility_impact=mobility,
                        urgency_score=analysis.score,
                    )
                )
                resp_due, resolve_due = sla_due_dates(now, await sla_policy_for(session, category.id, pr.priority))
                n_name = await session.scalar(select(Neighbourhood.name).where(Neighbourhood.id == neighbourhood_id)) if neighbourhood_id else None
                h3i = h3_indexes(point)
                issue = Issue(
                    tracking_code=generate_tracking_code(now),
                    category_id=category.id,
                    status=IssueStatus.NEW,
                    priority=pr.priority,
                    priority_score=Decimal(str(pr.score)),
                    title=f"{category.name_tr} — {n_name}" if n_name else category.name_tr,
                    description=data.description,
                    latitude=point.latitude,
                    longitude=point.longitude,
                    h3_r7=h3i.r7,
                    h3_r9=h3i.r9,
                    h3_r10=h3i.r10,
                    address_text=data.address_text,
                    neighbourhood_id=neighbourhood_id,
                    department_id=category.default_department_id,
                    report_count=1,
                    support_count=0,
                    recurrence_of_id=previous.id if previous else None,
                    recurrence_index=recurrence_index,
                    weather_alert_id=alert.id if alert else None,
                    near_critical_facility=near_facility,
                    mobility_impact=mobility,
                    urgency_score=analysis.score,
                    origin_channel=channel,
                    first_reported_at=now,
                    last_reported_at=now,
                    sla_response_due=resp_due,
                    sla_resolve_due=resolve_due,
                )
                session.add(issue)
                await session.flush()
                report = new_report(issue.id, merged=False, merge_distance=None)
                session.add(report)
                await session.flush()
                await attach_photos(session, photos, issue.id, report.id, actor.id, AttachmentKind.REPORT)
                session.add(IssueStatusHistory(issue_id=issue.id, from_status=None, to_status=IssueStatus.NEW, changed_by=actor.id, created_at=now))
                session.add(
                    AuditLog(
                        actor_id=actor.id,
                        device_id=data.device_id,
                        action="ISSUE_CREATED",
                        entity_type="issue",
                        entity_id=issue.id,
                        diff={
                            "reportId": str(report.id),
                            "priority": pr.priority,
                            "priorityScore": pr.score,
                            "recurrenceOf": str(previous.id) if previous else None,
                        },
                    )
                )
                recipients = await notify_users(
                    session,
                    [actor.id] if is_citizen else [],
                    Message(
                        NotificationType.ISSUE_CREATED,
                        "Bildiriminiz alındı",
                        f"Takip kodunuz {issue.tracking_code}. Bu noktada daha önce çözülen bir sorun ({previous.tracking_code}) tekrarladığı için kaydınız öncelikli incelenecek."
                        if previous
                        else f"Takip kodunuz {issue.tracking_code}. Durum değişikliklerinde size haber vereceğiz.",
                        {"issueId": str(issue.id), "trackingCode": issue.tracking_code, "reportId": str(report.id)},
                    ),
                )
                # Saha öncelikli yönlendirme: yakındaki sahadaki ekiplere anında ilet
                nearby_staff = await notify_nearby_field_teams(
                    ctx, session, issue_id=issue.id, tracking_code=issue.tracking_code, title=issue.title, point=point, department_id=issue.department_id
                )
                if nearby_staff:
                    pending.add(
                        ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in nearby_staff], "type": NotificationType.NEARBY_ISSUE, "issueId": str(issue.id)}
                    )
                pending.add(
                    ev.ISSUE_CREATED,
                    {
                        "issueId": str(issue.id),
                        "trackingCode": issue.tracking_code,
                        "departmentId": str(issue.department_id),
                        "categoryId": str(category.id),
                        "categoryCode": category.code,
                        "latitude": point.latitude,
                        "longitude": point.longitude,
                        "channel": channel.value,
                    },
                )
                pending.add(
                    ev.NOTIFICATION_CREATED, {"userIds": [str(u) for u in recipients], "type": NotificationType.ISSUE_CREATED, "issueId": str(issue.id)}
                )
                result = CreateReportResult(
                    outcome="CREATED",
                    replayed=False,
                    report_id=report.id,
                    issue=await issue_summary(session, issue.id),
                    merge=None,
                    recurrence=RecurrenceInfo(previous_issue_id=previous.id, previous_tracking_code=previous.tracking_code, recurrence_index=recurrence_index)
                    if previous
                    else None,
                    priority_breakdown=pr.breakdown.as_camel(),
                    photo_count=len(photos),
                    nearby_field_staff_notified=len(nearby_staff),
                )
    except IntegrityError:
        await discard_photos(ctx.storage, photos)
        # Aynı idempotency anahtarıyla eşzamanlı iki istek: ikincisi UNIQUE ihlaline düşer → ilk sonucu döndür
        if data.idempotency_key:
            async with ctx.sessions() as session:
                replay = await _replay(session, actor, data.idempotency_key)
                if replay:
                    return replay
        raise
    except BaseException:
        await discard_photos(ctx.storage, photos)
        raise

    if result.outcome == "ALREADY_REPORTED":
        await discard_photos(ctx.storage, photos)  # fotoğraflar hiçbir kayda bağlanmadı
    pending.flush()
    result.triage = TriageBrief(score=analysis.score, level=analysis.level, signals=[sig.label for sig in analysis.signals])
    return result


async def find_nearby_open(ctx: ServiceContext, category_id: UUID, p: LatLng) -> list[NearbyCandidate]:
    """Gönderim öncesi "bu sorun zaten bildirilmiş mi?" önerisi — yarıçap ×2, vatandaş karar verir"""
    async with ctx.sessions() as session:
        radius_m = await session.scalar(select(Category.dedup_radius_m).where(Category.id == category_id))
        if radius_m is None:
            raise not_found("Kategori")
        radius = (radius_m or ctx.settings.default_dedup_radius_m) * 2
        dist = distance_m(Issue.location, p).label("d")
        rows = (
            await session.execute(
                select(Issue, dist)
                .where(Issue.category_id == category_id, Issue.merged_into_id.is_(None), Issue.status.in_(OPEN_STATUSES), within(Issue.location, p, radius))
                .order_by(dist)
                .limit(5)
            )
        ).all()
        return [
            NearbyCandidate(
                issue_id=i.id,
                tracking_code=i.tracking_code,
                title=i.title,
                status=i.status,
                distance_m=round_half_up(float(d), 1),
                report_count=i.report_count,
                support_count=i.support_count,
            )
            for i, d in rows
        ]
