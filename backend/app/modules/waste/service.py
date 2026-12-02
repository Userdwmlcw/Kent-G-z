"""AKILLI ATIK YÖNETİMİ

1. Konteyner sensörleri (ultrasonik doluluk + sıcaklık + pil) ağ geçidi üzerinden HTTP veya MQTT ile
   veri gönderir.
2. Son boşaltmadan bu yana okumalara en küçük kareler doğrusu uydurulup dolma hızı (%/sa) ve
   tahmini dolma zamanı hesaplanır. Doluluk 30 puandan fazla düşerse konteyner boşaltılmış sayılır.
3. Doluluk eşiği (vars. %85) aşılınca — ya da "yakında dolu" eşiği (vars. %70) aşılmış ve
   `predictive_dispatch_hours` içinde dolacaksa, yani TAŞMADAN ÖNCE — toplama görevi açılır ve en
   uygun temizlik ekibine otomatik atanır. Yakındaki dolmak üzere olan konteynerler aynı tura önerilir.
4. Konteyner dışına / yol kenarına çöp bildirimi geldiğinde yakındaki konteyner doluysa hemen toplama
   açılır; tekrarlayan kirlilik noktaları kapasite, sıklık veya denetim önerisine çevrilir."""

import logging
import statistics
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import UUID

import numpy as np
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import selectinload

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError, not_found
from app.core.mathutil import iround, round_half_up
from app.core.security import Actor
from app.geo import LatLng, haversine_m
from app.geo.sql import distance_m, within
from app.models import (
    Category,
    ContainerReading,
    Issue,
    Neighbourhood,
    Team,
    WasteContainer,
)
from app.models.enums import IssueStatus, ReadingSource, ReportChannel
from app.modules.devices.service import DeviceIdentity, system_actor
from app.modules.issues.status import OPEN_STATUSES
from app.modules.operations.service import (
    StaffReportInput,
    StaffReportResult,
    create_staff_report,
)
from app.schemas.base import CamelModel

log = logging.getLogger("kentgoz.waste")

CONTAINER_FULL_CODE = "WASTE.CONTAINER_FULL"
LITTERING_CODES = frozenset({"WASTE.LITTERING", "WASTE.CONTAINER_OVERFLOW", "WASTE.ILLEGAL_DUMPING"})
SAME_ROUTE_RADIUS_M = 400
LITTER_LINK_RADIUS_M = 40
ContainerState = Literal["OK", "NEAR_FULL", "FULL", "OFFLINE"]


# ── Saf hesaplar ────────────────────────────────────────────────


def estimate_fill_rate(readings: list[tuple[datetime, int]]) -> float | None:
    """En küçük kareler eğimi (%/saat); en az 2 okuma ve 30 dk aralık gerekir"""
    if len(readings) < 2:
        return None
    t0 = readings[0][0]
    xs = np.array([(t - t0).total_seconds() / 3600 for t, _ in readings])
    ys = np.array([f for _, f in readings], dtype=float)
    if xs[-1] - xs[0] < 0.5:
        return None
    dx = xs - xs.mean()
    den = float((dx**2).sum())
    return None if den == 0 else round_half_up(float((dx * (ys - ys.mean())).sum()) / den, 2)


def predict_full_at(fill: int, threshold: int, rate: float | None, at: datetime) -> datetime | None:
    if fill >= threshold:
        return at
    if rate is None or rate < 0.2:
        return None
    return at + timedelta(hours=(threshold - fill) / rate)


def container_state(fill: int, full: int, near: int, last_reading_at: datetime | None, now: datetime, offline_hours: float = 6) -> ContainerState:
    if last_reading_at is None or now - last_reading_at > timedelta(hours=offline_hours):
        return "OFFLINE"
    if fill >= full:
        return "FULL"
    if fill >= near:
        return "NEAR_FULL"
    return "OK"


def should_dispatch(fill: int, full: int, near: int, predicted_full_at: datetime | None, now: datetime, predictive_hours: float) -> tuple[bool, str]:
    """Toplama görevi tetiklenmeli mi? Doluysa ya da yakında dolu + kısa sürede dolacaksa"""
    if fill >= full:
        return True, f"doluluk eşiği (%{full}) aşıldı"
    if fill >= near and predicted_full_at and predicted_full_at - now <= timedelta(hours=predictive_hours):
        mins = max(0, iround((predicted_full_at - now).total_seconds() / 60))
        when = f"{mins} dk" if mins < 60 else f"{iround(mins / 60)} sa"
        return True, f"taşmadan önce önleyici toplama — ~{when} içinde dolacak"
    return False, ""


# ── Sensör verisi alımı ─────────────────────────────────────────


@dataclass(slots=True)
class SensorReading:
    sensor_id: str
    fill_percent: float
    temperature_c: float | None = None
    battery_percent: int | None = None
    recorded_at: datetime | None = None


class TaskOpened(CamelModel):
    container_code: str
    tracking_code: str
    team: str | None
    reason: str


class IngestResult(CamelModel):
    accepted: int = 0
    duplicates: int = 0
    rejected: int = 0
    unknown_sensors: list[str] = Field(default_factory=list)
    foreign_sensors: list[str] = Field(default_factory=list)
    tasks_opened: list[TaskOpened] = Field(default_factory=list)


async def ingest_readings(ctx: ServiceContext, items: list[SensorReading], device: DeviceIdentity | None = None) -> IngestResult:
    now = ctx.now()
    result = IngestResult()
    touched: list[UUID] = []
    async with ctx.sessions() as session:
        sensor_ids = list({i.sensor_id for i in items})
        containers = {
            c.sensor_id: c
            for c in (await session.scalars(select(WasteContainer).where(WasteContainer.sensor_id.in_(sensor_ids), WasteContainer.is_active.is_(True)))).all()
        }
        for item in sorted(items, key=lambda i: i.recorded_at or now):
            c = containers.get(item.sensor_id)
            if c is None:
                if item.sensor_id not in result.unknown_sensors:
                    result.unknown_sensors.append(item.sensor_id)
                continue
            # Ağ geçidine bağlı sensör başka bir ağ geçidinden veri gönderemez
            if device and c.gateway_id and c.gateway_id != device.id:
                if item.sensor_id not in result.foreign_sensors:
                    result.foreign_sensors.append(item.sensor_id)
                continue
            at = item.recorded_at or now
            if at > now + timedelta(minutes=5):  # gelecekten gelen saat hatalı
                result.rejected += 1
                continue
            fill = iround(min(100.0, max(0.0, item.fill_percent)))
            inserted = await session.scalar(
                pg_insert(ContainerReading)
                .values(
                    container_id=c.id,
                    fill_percent=fill,
                    temperature_c=item.temperature_c,
                    battery_percent=item.battery_percent,
                    source=ReadingSource.SENSOR,
                    recorded_at=at,
                )
                .on_conflict_do_nothing(index_elements=["container_id", "recorded_at"])
                .returning(ContainerReading.id)
            )
            if inserted is None:
                result.duplicates += 1
                continue
            result.accepted += 1
            if c.last_reading_at and at < c.last_reading_at:  # geç gelen okuma güncel durumu ezmesin
                continue
            emptied = fill <= c.fill_percent - 30
            last_emptied = at if emptied else c.last_emptied_at
            since = last_emptied or at - timedelta(days=2)
            window = (
                await session.execute(
                    select(ContainerReading.recorded_at, ContainerReading.fill_percent)
                    .where(ContainerReading.container_id == c.id, ContainerReading.recorded_at.between(since, at))
                    .order_by(ContainerReading.recorded_at)
                    .limit(200)
                )
            ).all()
            rate = estimate_fill_rate([(t, f) for t, f in window])
            c.fill_percent = fill
            c.temperature_c = item.temperature_c if item.temperature_c is not None else c.temperature_c
            c.battery_percent = item.battery_percent if item.battery_percent is not None else c.battery_percent
            c.last_reading_at = at
            c.last_emptied_at = last_emptied
            c.fill_rate_per_hour = rate
            c.predicted_full_at = predict_full_at(fill, c.full_threshold, rate, at)
            if device and c.gateway_id is None:
                c.gateway_id = device.id
            if c.id not in touched:
                touched.append(c.id)
        await session.commit()
    for cid in touched:
        ctx.events.emit(ev.CONTAINER_UPDATED, {"containerId": str(cid)})
        try:
            opened = await evaluate_container(ctx, cid)
        except AppError as exc:
            log.warning("Konteyner %s değerlendirilemedi: %s", cid, exc.message)
            continue
        if opened:
            result.tasks_opened.append(opened)
    return result


async def _clear_stale_task(ctx: ServiceContext, container_id: UUID) -> bool:
    """Konteynerin hâlâ açık bir toplama görevi var mı? Görev kapanmışsa bağı temizler."""
    async with ctx.sessions.begin() as session:
        c = await session.get(WasteContainer, container_id)
        if c is None or c.active_issue_id is None:
            return False
        status = await session.scalar(select(Issue.status).where(Issue.id == c.active_issue_id))
        if status in OPEN_STATUSES:
            return True
        c.active_issue_id = None
        return False


async def evaluate_container(ctx: ServiceContext, container_id: UUID) -> TaskOpened | None:
    if await _clear_stale_task(ctx, container_id):
        return None
    async with ctx.sessions() as session:
        c = await session.get(WasteContainer, container_id)
        if c is None:
            return None
        go, reason = should_dispatch(
            c.fill_percent, c.full_threshold, c.near_full_threshold, c.predicted_full_at, ctx.now(), ctx.settings.predictive_dispatch_hours
        )
        code = c.code
    if not go:
        return None
    actor = await system_actor(ctx)
    res = await open_collection_task(ctx, actor, container_id, reason, "auto" if ctx.settings.auto_dispatch_full_containers else None)
    team = res.assignment.issue.assigned_team.name if res.assignment and res.assignment.issue.assigned_team else None
    return TaskOpened(container_code=code, tracking_code=res.report.issue.tracking_code, team=team, reason=reason)


class RouteSuggestion(CamelModel):
    code: str
    fill_percent: int
    distance_m: int


class CollectionTaskResult(StaffReportResult):
    route_suggestions: list[RouteSuggestion]


async def open_collection_task(ctx: ServiceContext, actor: Actor, container_id: UUID, reason: str, team: UUID | Literal["auto"] | None) -> CollectionTaskResult:
    """Toplama görevi aç. `team`: "auto" → en uygun ekip, kimlik → o ekip, None → atamasız.
    Açıklamaya aynı turda boşaltılması önerilen yakındaki konteynerler eklenir."""
    if await _clear_stale_task(ctx, container_id):
        raise AppError("CONFLICT", "Bu konteyner için açık bir toplama görevi zaten var.")
    now = ctx.now()
    async with ctx.sessions() as session:
        c = await session.get(WasteContainer, container_id)
        if c is None:
            raise not_found("Konteyner")
        category = await session.scalar(select(Category).where(Category.code == CONTAINER_FULL_CODE))
        if category is None:
            raise not_found("Dolu konteyner kategorisi")
        if isinstance(team, UUID) and await session.get(Team, team) is None:
            raise not_found("Ekip")
        others = (
            await session.scalars(
                select(WasteContainer).where(
                    WasteContainer.is_active.is_(True),
                    WasteContainer.id != c.id,
                    WasteContainer.active_issue_id.is_(None),
                    WasteContainer.fill_percent >= 50,
                    within(WasteContainer.location, LatLng(c.latitude, c.longitude), SAME_ROUTE_RADIUS_M),
                )
            )
        ).all()
        point = LatLng(c.latitude, c.longitude)
        route = sorted(
            (
                RouteSuggestion(code=o.code, fill_percent=o.fill_percent, distance_m=iround(haversine_m(point, LatLng(o.latitude, o.longitude))))
                for o in others
                if o.fill_percent >= o.near_full_threshold - 10
            ),
            key=lambda r: -r.fill_percent,
        )[:5]
        eta = f" Tahmini dolma: {iround((c.predicted_full_at - now).total_seconds() / 60)} dk." if c.predicted_full_at and c.predicted_full_at > now else ""
        route_text = f" Aynı turda boşaltılması önerilen: {', '.join(f'{r.code} (%{r.fill_percent}, {r.distance_m} m)' for r in route)}." if route else ""
        description = f"{c.code} konteyneri %{c.fill_percent} dolu — {reason}.{eta}{route_text}{f' Adres: {c.address}.' if c.address else ''}"
        data = StaffReportInput(
            category_id=category.id,
            latitude=c.latitude,
            longitude=c.longitude,
            address_text=c.address,
            description=description[:2000],
            citizen_urgency=3 if c.fill_percent >= 100 else 2,
            channel=ReportChannel.IOT_SENSOR,
            assign_team_id=team,
            assign_note=f"Rota önerisi:{route_text}" if route_text else None,
            device_id=c.gateway_id,
        )
    result = await create_staff_report(ctx, actor, data)
    async with ctx.sessions.begin() as session:
        taken = await session.scalar(select(func.count()).select_from(WasteContainer).where(WasteContainer.active_issue_id == result.report.issue.id))
        if not taken:  # görev başka bir konteynerin göreviyle birleşmediyse bu konteynere bağla
            c2 = await session.get(WasteContainer, container_id)
            if c2:
                c2.active_issue_id = result.report.issue.id
    return CollectionTaskResult(**result.model_dump(), route_suggestions=route)


async def on_collection_resolved(ctx: ServiceContext, issue_id: UUID) -> None:
    """Toplama görevi çözüldü → konteyner boşaltıldı say, görevi ayır"""
    now = ctx.now()
    async with ctx.sessions.begin() as session:
        c = await session.scalar(select(WasteContainer).where(WasteContainer.active_issue_id == issue_id))
        if c is None:
            return
        await session.execute(
            pg_insert(ContainerReading)
            .values(container_id=c.id, fill_percent=5, source=ReadingSource.MANUAL, recorded_at=now)
            .on_conflict_do_nothing(index_elements=["container_id", "recorded_at"])
        )
        c.active_issue_id = None
        c.last_emptied_at = now
        c.fill_percent = 5
        c.fill_rate_per_hour = None
        c.predicted_full_at = None
        c.last_reading_at = now
    ctx.events.emit(ev.CONTAINER_UPDATED, {"containerId": str(c.id)})


async def on_littering_reported(ctx: ServiceContext, issue_id: UUID) -> CollectionTaskResult | None:
    """Konteyner dışı çöp / taşma bildirimi: 40 m içindeki konteyner doluya yakınsa hemen toplama aç"""
    async with ctx.sessions() as session:
        issue = await session.get(Issue, issue_id)
        if issue is None:
            return None
        p = LatLng(issue.latitude, issue.longitude)
        nearest = await session.scalar(
            select(WasteContainer)
            .where(WasteContainer.is_active.is_(True), within(WasteContainer.location, p, LITTER_LINK_RADIUS_M))
            .order_by(distance_m(WasteContainer.location, p))
            .limit(1)
        )
        if nearest is None:
            return None
        cid, fill, near = nearest.id, nearest.fill_percent, nearest.near_full_threshold
    if await _clear_stale_task(ctx, cid) or fill < near:
        return None
    actor = await system_actor(ctx)
    return await open_collection_task(
        ctx, actor, cid, "yanında konteyner dışı çöp bildirildi (taşma kaynaklı kirlilik)", "auto" if ctx.settings.auto_dispatch_full_containers else None
    )


def register_waste_automation(ctx: ServiceContext) -> list[Any]:
    """Alan olaylarına abonelik: toplama çözüldü → boşaltıldı; kirlilik bildirimi → dolu konteynere toplama"""

    async def on_status(e: dict[str, Any]) -> None:
        if e.get("to") == IssueStatus.RESOLVED:
            await on_collection_resolved(ctx, UUID(e["issueId"]))

    async def on_created(e: dict[str, Any]) -> None:
        if e.get("categoryCode") in LITTERING_CODES:
            await on_littering_reported(ctx, UUID(e["issueId"]))

    return [ctx.events.on(ev.ISSUE_STATUS_CHANGED, on_status), ctx.events.on(ev.ISSUE_CREATED, on_created)]


# ── Sorgular ────────────────────────────────────────────────────


class ActiveIssue(CamelModel):
    id: UUID
    tracking_code: str
    status: IssueStatus
    assigned_team: dict[str, Any] | None


class ContainerSummary(CamelModel):
    id: UUID
    code: str
    sensor_id: str | None
    address: str | None
    latitude: float
    longitude: float
    type: str
    capacity_liters: int
    full_threshold: int
    near_full_threshold: int
    fill_percent: int
    temperature_c: float | None
    battery_percent: int | None
    fill_rate_per_hour: float | None
    predicted_full_at: datetime | None
    last_reading_at: datetime | None
    last_emptied_at: datetime | None
    neighbourhood: str | None
    state: ContainerState
    active_issue: ActiveIssue | None


class ReadingPoint(CamelModel):
    fill_percent: int
    at: datetime
    source: ReadingSource


class LitterNearby(CamelModel):
    id: UUID
    tracking_code: str
    title: str
    status: IssueStatus
    first_reported_at: datetime
    distance_m: int


class ContainerDetail(ContainerSummary):
    readings: list[ReadingPoint]
    nearby_littering: list[LitterNearby]


async def _summaries(ctx: ServiceContext, where: Any = None) -> list[ContainerSummary]:
    now = ctx.now()
    async with ctx.sessions() as session:
        q = (
            select(WasteContainer, Neighbourhood.name, Issue)
            .outerjoin(Neighbourhood, Neighbourhood.id == WasteContainer.neighbourhood_id)
            .outerjoin(Issue, Issue.id == WasteContainer.active_issue_id)
            .options(selectinload(Issue.assigned_team))
            .where(WasteContainer.is_active.is_(True))
            .order_by(WasteContainer.fill_percent.desc(), WasteContainer.code)
        )
        if where is not None:
            q = q.where(where)
        rows = (await session.execute(q)).all()
        out = []
        for c, hood, issue in rows:
            active = (
                ActiveIssue(
                    id=issue.id,
                    tracking_code=issue.tracking_code,
                    status=issue.status,
                    assigned_team={"id": issue.assigned_team.id, "name": issue.assigned_team.name} if issue.assigned_team else None,
                )
                if issue is not None and issue.status in OPEN_STATUSES
                else None
            )
            out.append(
                ContainerSummary(
                    id=c.id,
                    code=c.code,
                    sensor_id=c.sensor_id,
                    address=c.address,
                    latitude=c.latitude,
                    longitude=c.longitude,
                    type=c.type,
                    capacity_liters=c.capacity_liters,
                    full_threshold=c.full_threshold,
                    near_full_threshold=c.near_full_threshold,
                    fill_percent=c.fill_percent,
                    temperature_c=c.temperature_c,
                    battery_percent=c.battery_percent,
                    fill_rate_per_hour=c.fill_rate_per_hour,
                    predicted_full_at=c.predicted_full_at,
                    last_reading_at=c.last_reading_at,
                    last_emptied_at=c.last_emptied_at,
                    neighbourhood=hood,
                    state=container_state(c.fill_percent, c.full_threshold, c.near_full_threshold, c.last_reading_at, now, ctx.settings.sensor_offline_hours),
                    active_issue=active,
                )
            )
        return out


async def list_containers(ctx: ServiceContext) -> list[ContainerSummary]:
    return await _summaries(ctx)


async def _litter_issues(ctx: ServiceContext, since: datetime, point: LatLng | None = None, radius: float | None = None) -> list[tuple[Issue, float | None]]:
    async with ctx.sessions() as session:
        cats = select(Category.id).where(Category.code.in_(LITTERING_CODES))
        cols: list[Any] = [Issue]
        if point is not None:
            cols.append(distance_m(Issue.location, point).label("d"))
        q = (
            select(*cols)
            .options(selectinload(Issue.neighbourhood))
            .where(Issue.category_id.in_(cats), Issue.merged_into_id.is_(None), Issue.first_reported_at >= since)
        )
        if point is not None and radius is not None:
            q = q.where(within(Issue.location, point, radius)).order_by(Issue.first_reported_at.desc()).limit(20)
        rows = (await session.execute(q)).all()
        return [(r[0], float(r[1]) if point is not None else None) for r in rows]


async def get_container(ctx: ServiceContext, container_id: UUID) -> ContainerDetail:
    found = await _summaries(ctx, WasteContainer.id == container_id)
    if not found:
        raise not_found("Konteyner")
    s = found[0]
    now = ctx.now()
    async with ctx.sessions() as session:
        readings = (
            await session.scalars(
                select(ContainerReading)
                .where(ContainerReading.container_id == container_id, ContainerReading.recorded_at >= now - timedelta(days=3))
                .order_by(ContainerReading.recorded_at)
            )
        ).all()
    litter = await _litter_issues(ctx, now - timedelta(days=60), LatLng(s.latitude, s.longitude), 60)
    return ContainerDetail(
        **s.model_dump(),
        readings=[ReadingPoint(fill_percent=r.fill_percent, at=r.recorded_at, source=r.source) for r in readings],
        nearby_littering=[
            LitterNearby(
                id=i.id, tracking_code=i.tracking_code, title=i.title, status=i.status, first_reported_at=i.first_reported_at, distance_m=iround(d or 0)
            )
            for i, d in litter
        ],
    )


async def waste_overview(ctx: ServiceContext) -> dict[str, Any]:
    """Atık paneli: KPI'lar + kirlilik sıcak noktaları ve önleyici öneriler"""
    now = ctx.now()
    containers = await list_containers(ctx)
    async with ctx.sessions() as session:
        full_cat = select(Category.id).where(Category.code == CONTAINER_FULL_CODE)
        full_issues = (
            await session.scalars(
                select(Issue).where(Issue.category_id.in_(full_cat), Issue.merged_into_id.is_(None), Issue.first_reported_at >= now - timedelta(days=60))
            )
        ).all()
        emptied = await session.scalar(
            select(func.count())
            .select_from(ContainerReading)
            .where(ContainerReading.source == ReadingSource.MANUAL, ContainerReading.recorded_at >= now - timedelta(days=1))
        )
    litter = [i for i, _ in await _litter_issues(ctx, now - timedelta(days=60))]
    response = [
        (i.resolved_at - i.first_reported_at).total_seconds() / 60 for i in full_issues if i.resolved_at and i.first_reported_at >= now - timedelta(days=30)
    ]

    def ll(x: Any) -> LatLng:
        return LatLng(x.latitude, x.longitude)

    used: set[int] = set()
    hotspots: list[dict[str, Any]] = []
    for c in containers:
        near = [k for k, li in enumerate(litter) if haversine_m(ll(c), ll(li)) <= 50]
        used.update(near)
        full_events = sum(1 for f in full_issues if haversine_m(ll(c), ll(f)) <= 20)
        if len(near) < 2 and full_events < 4:
            continue
        if len(near) >= 2 and full_events >= 4:
            rec = "Kapasite yetersiz: konteyner sık doluyor ve çevresi kirleniyor — ek/büyük hacimli konteyner koyun veya toplama sıklığını artırın."
        elif len(near) >= 2:
            rec = "Konteyner dolmadan çöp dışarı bırakılıyor: bilgilendirme levhası, kamera denetimi ve idari yaptırım uygulayın."
        else:
            rec = "Sık doluyor: toplama rotasında öne alın, yoğun günlerde ek sefer planlayın."
        hotspots.append(
            {
                "kind": "CONTAINER",
                "label": f"{c.code} çevresi",
                "latitude": c.latitude,
                "longitude": c.longitude,
                "neighbourhood": c.neighbourhood,
                "litterReports": len(near),
                "fullEvents": full_events,
                "containerCode": c.code,
                "recommendation": rec,
            }
        )
    cells: dict[str, list[Issue]] = {}
    for k, li in enumerate(litter):
        if k in used or any(haversine_m(ll(c), ll(li)) <= 100 for c in containers):
            continue
        cells.setdefault(li.h3_r9, []).append(li)
    for lst in cells.values():
        if len(lst) < 2:
            continue
        hotspots.append(
            {
                "kind": "NO_CONTAINER",
                "label": "Konteynersiz bölge",
                "latitude": statistics.fmean(i.latitude for i in lst),
                "longitude": statistics.fmean(i.longitude for i in lst),
                "neighbourhood": lst[0].neighbourhood.name if lst[0].neighbourhood else None,
                "litterReports": len(lst),
                "fullEvents": 0,
                "containerCode": None,
                "recommendation": "Yakında konteyner yok ve çöp yol kenarına bırakılıyor: bu noktaya konteyner yerleştirin.",
            }
        )
    hotspots.sort(key=lambda h: -(h["litterReports"] * 2 + h["fullEvents"]))
    by_state = {s: sum(1 for c in containers if c.state == s) for s in ("FULL", "NEAR_FULL", "OFFLINE")}
    return {
        "generatedAt": now,
        "kpis": {
            "total": len(containers),
            "full": by_state["FULL"],
            "nearFull": by_state["NEAR_FULL"],
            "offline": by_state["OFFLINE"],
            "lowBattery": sum(1 for c in containers if c.battery_percent is not None and c.battery_percent < 20),
            "fillingSoon": sum(1 for c in containers if c.state != "FULL" and c.predicted_full_at and c.predicted_full_at - now <= timedelta(hours=6)),
            "openTasks": sum(1 for c in containers if c.active_issue),
            "emptiedLast24h": emptied or 0,
            "medianResponseMinutes": iround(statistics.median(response)) if response else None,
            "litterReports60d": len(litter),
            "openLitterReports": sum(1 for i in litter if i.status in OPEN_STATUSES),
        },
        "hotspots": hotspots[:15],
    }
