"""DRONE GÖZETİMİ

- Yer istasyonu uçuştaki drone'un konumunu/pilini telemetri olarak (HTTP veya MQTT) gönderir.
- Görüntü analizi hattı (istasyonda veya bulutta çalışan nesne tespiti) her tespiti tür, güven, konum,
  sınırlayıcı kutu ve havadan kare ile iletir. İstasyonun kendi tespit kimliği (`externalId`) varsa
  tekrar gönderimler ayıklanır.
- Tespitler "onay bekliyor" kuyruğuna düşer; operatör onaylarsa sorun kaydı (kanal DRONE) açılır, kare
  kanıt olarak eklenir ve istenirse ekibe atanır. `drone_auto_confirm_confidence` üzerindeki tespitler
  beklemeden kayda dönüşür (atama operatöre kalır).
- Kayıt, vatandaş bildirimiyle aynı birleştirme algoritmasından geçer: aynı noktada açık kayıt varsa ona eklenir.
- Bir istasyon yalnızca kendisine bağlı dronlar adına veri gönderebilir (ilk kullanımda bağlanır)."""

import base64
import binascii
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError, forbidden, not_found
from app.core.mathutil import iround
from app.core.security import Actor
from app.geo import LatLng
from app.models import Category, Drone, DroneDetection, DroneMission, Issue, User
from app.models.enums import (
    DetectionStatus,
    DetectionType,
    DroneStatus,
    MissionPurpose,
    MissionStatus,
    MobilityImpact,
    ReportChannel,
)
from app.modules.devices.service import DeviceIdentity, system_actor
from app.modules.operations.service import (
    StaffReportInput,
    StaffReportResult,
    create_staff_report,
)
from app.modules.reports.service import service_area
from app.schemas.base import CamelModel
from app.storage.images import IncomingFile, store_photos

DETECTION_CATEGORY: dict[DetectionType, str] = {
    DetectionType.SNOW_ACCUMULATION: "WEATHER.SNOW_ACCUMULATION",
    DetectionType.ROAD_BLOCKED_SNOW: "WEATHER.SNOW_BLOCKED",
    DetectionType.ICE: "WEATHER.ICE",
    DetectionType.ROOF_ICE: "WEATHER.ROOF_ICE",
    DetectionType.LITTERING: "WASTE.LITTERING",
    DetectionType.ILLEGAL_DUMPING: "WASTE.ILLEGAL_DUMPING",
    DetectionType.CONTAINER_OVERFLOW: "WASTE.CONTAINER_OVERFLOW",
    DetectionType.FLOOD: "WEATHER.FLOOD",
    DetectionType.ROAD_DAMAGE: "ROAD.POTHOLE",
    DetectionType.FALLEN_TREE: "WEATHER.TREE_FALL",
    DetectionType.TRAFFIC_CONGESTION: "ROAD.TRAFFIC_DISRUPTION",
}
DETECTION_LABEL: dict[DetectionType, str] = {
    DetectionType.SNOW_ACCUMULATION: "Yoğun kar birikimi",
    DetectionType.ROAD_BLOCKED_SNOW: "Kar nedeniyle kapanan yol",
    DetectionType.ICE: "Buzlanma",
    DetectionType.ROOF_ICE: "Çatıda kar / buz kütlesi",
    DetectionType.LITTERING: "Yol kenarına atılmış çöp",
    DetectionType.ILLEGAL_DUMPING: "Kaçak moloz / atık dökümü",
    DetectionType.CONTAINER_OVERFLOW: "Taşan konteyner",
    DetectionType.FLOOD: "Su baskını",
    DetectionType.ROAD_DAMAGE: "Yol hasarı",
    DetectionType.FALLEN_TREE: "Devrilen ağaç",
    DetectionType.TRAFFIC_CONGESTION: "Trafik sıkışıklığı",
}
DETECTION_MOBILITY = {
    DetectionType.ROAD_BLOCKED_SNOW: MobilityImpact.BLOCKED,
    DetectionType.SNOW_ACCUMULATION: MobilityImpact.VEHICLE_DIFFICULT,
    DetectionType.ICE: MobilityImpact.PEDESTRIAN_DIFFICULT,
}
MAX_IMAGE_BYTES = 6 * 1024 * 1024


async def _drone_for(ctx: ServiceContext, code: str, device: DeviceIdentity | None) -> Drone:
    async with ctx.sessions.begin() as session:
        drone = await session.scalar(select(Drone).where(Drone.code == code))
        if drone is None:
            raise not_found("Drone")
        if device is not None:
            if drone.station_id and drone.station_id != device.id:
                raise forbidden("Bu drone başka bir istasyona bağlı.")
            if drone.station_id is None:
                drone.station_id = device.id
        return drone


# ── Yer istasyonu ───────────────────────────────────────────────


@dataclass(slots=True)
class Telemetry:
    latitude: float
    longitude: float
    altitude_m: float | None = None
    battery_percent: int | None = None
    heading_deg: int | None = None
    status: DroneStatus | None = None


class TelemetryAck(CamelModel):
    code: str
    status: DroneStatus
    last_telemetry_at: datetime


async def record_telemetry(ctx: ServiceContext, code: str, t: Telemetry, device: DeviceIdentity | None = None) -> TelemetryAck:
    drone = await _drone_for(ctx, code, device)
    now = ctx.now()
    async with ctx.sessions.begin() as session:
        d = await session.get(Drone, drone.id)
        assert d is not None
        d.latitude, d.longitude = t.latitude, t.longitude
        d.altitude_m = t.altitude_m if t.altitude_m is not None else d.altitude_m
        d.battery_percent = t.battery_percent if t.battery_percent is not None else d.battery_percent
        d.heading_deg = t.heading_deg if t.heading_deg is not None else d.heading_deg
        d.status = t.status or DroneStatus.IN_FLIGHT
        d.last_telemetry_at = now
        ack = TelemetryAck(code=d.code, status=d.status, last_telemetry_at=now)
    ctx.events.emit(
        ev.DRONE_TELEMETRY,
        {
            "droneId": str(drone.id),
            "code": code,
            "latitude": t.latitude,
            "longitude": t.longitude,
            "batteryPercent": t.battery_percent,
            "headingDeg": t.heading_deg,
        },
    )
    return ack


class Waypoint(CamelModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    altitude_m: float | None = Field(None, ge=20, le=120)


class MissionOut(CamelModel):
    id: UUID
    drone_id: UUID
    name: str
    purpose: MissionPurpose
    waypoints: list[dict[str, float]]
    status: MissionStatus
    created_by_id: UUID | None
    started_at: datetime | None
    ended_at: datetime | None
    created_at: datetime
    drone_ref: dict[str, str] | None = Field(None, serialization_alias="drone")
    count: dict[str, int] | None = Field(None, serialization_alias="_count")


async def claim_next_mission(ctx: ServiceContext, code: str, device: DeviceIdentity | None = None) -> MissionOut | None:
    """İstasyon sıradaki planlanmış görevi alır (görev IN_PROGRESS olur)"""
    drone = await _drone_for(ctx, code, device)
    async with ctx.sessions.begin() as session:
        running = await session.scalar(select(DroneMission).where(DroneMission.drone_id == drone.id, DroneMission.status == MissionStatus.IN_PROGRESS))
        if running:
            return MissionOut.model_validate(running)
        nxt = await session.scalar(
            select(DroneMission)
            .where(DroneMission.drone_id == drone.id, DroneMission.status == MissionStatus.PLANNED)
            .order_by(DroneMission.created_at)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if nxt is None:
            return None
        nxt.status = MissionStatus.IN_PROGRESS
        nxt.started_at = ctx.now()
        await session.flush()
        return MissionOut.model_validate(nxt)


async def complete_mission(ctx: ServiceContext, code: str, mission_id: UUID, aborted: bool = False, device: DeviceIdentity | None = None) -> MissionOut:
    drone = await _drone_for(ctx, code, device)
    async with ctx.sessions.begin() as session:
        mission = await session.scalar(select(DroneMission).where(DroneMission.id == mission_id, DroneMission.drone_id == drone.id))
        if mission is None:
            raise not_found("Görev")
        d = await session.get(Drone, drone.id)
        assert d is not None
        d.status = DroneStatus.CHARGING
        mission.status = MissionStatus.ABORTED if aborted else MissionStatus.COMPLETED
        mission.ended_at = ctx.now()
        await session.flush()
        return MissionOut.model_validate(mission)


@dataclass(slots=True)
class DetectionInput:
    type: DetectionType
    confidence: float
    latitude: float
    longitude: float
    altitude_m: float | None = None
    note: str | None = None
    detected_at: datetime | None = None
    mission_id: UUID | None = None
    external_id: str | None = None
    bbox: list[float] | None = None
    model_version: str | None = None
    image_base64: str | None = None


class CreatedDetection(CamelModel):
    id: UUID
    type: DetectionType
    status: DetectionStatus
    tracking_code: str | None


class Rejection(CamelModel):
    index: int
    reason: str


class DetectionIngest(CamelModel):
    accepted: int
    duplicates: int = 0
    rejected: list[Rejection] = Field(default_factory=list)
    detections: list[CreatedDetection] = Field(default_factory=list)


async def ingest_detections(ctx: ServiceContext, code: str, items: list[DetectionInput], device: DeviceIdentity | None = None) -> DetectionIngest:
    drone = await _drone_for(ctx, code, device)
    now = ctx.now()
    area = service_area(ctx)
    result = DetectionIngest(accepted=0)
    for index, item in enumerate(items):
        if not area.contains(LatLng(item.latitude, item.longitude)):
            result.rejected.append(Rejection(index=index, reason="Konum hizmet alanı dışında"))
            continue
        if item.external_id:
            async with ctx.sessions() as session:
                if await session.scalar(select(DroneDetection.id).where(DroneDetection.drone_id == drone.id, DroneDetection.external_id == item.external_id)):
                    result.duplicates += 1
                    continue
        image_key: str | None = None
        if item.image_base64:
            try:
                raw = base64.b64decode(item.image_base64, validate=True)
            except (binascii.Error, ValueError):
                result.rejected.append(Rejection(index=index, reason="Görüntü base64 biçiminde değil"))
                continue
            if len(raw) > MAX_IMAGE_BYTES:
                result.rejected.append(Rejection(index=index, reason="Görüntü 6 MB sınırını aşıyor"))
                continue
            try:
                stored = await store_photos(ctx.storage, [IncomingFile(f"drone-{index}.jpg", raw)], now, folder="aerial")
            except AppError as exc:
                result.rejected.append(Rejection(index=index, reason=exc.message))
                continue
            image_key = stored[0].storage_key
        async with ctx.sessions.begin() as session:
            det = DroneDetection(
                drone_id=drone.id,
                mission_id=item.mission_id,
                external_id=item.external_id,
                type=DetectionType(item.type),
                confidence=min(1.0, max(0.0, item.confidence)),
                latitude=item.latitude,
                longitude=item.longitude,
                altitude_m=item.altitude_m,
                bbox=item.bbox,
                model_version=item.model_version,
                note=item.note,
                image_key=image_key,
                detected_at=item.detected_at or now,
            )
            session.add(det)
            await session.flush()
            det_id, det_type, confidence = det.id, det.type, det.confidence
        status, tracking = DetectionStatus.PENDING_REVIEW, None
        if confidence >= ctx.settings.drone_auto_confirm_confidence:
            confirmed = await confirm_detection(ctx, await system_actor(ctx), det_id, auto=True)
            status, tracking = DetectionStatus.CONFIRMED, confirmed.report.issue.tracking_code
        ctx.events.emit(ev.DRONE_DETECTION, {"detectionId": str(det_id), "droneCode": code, "type": str(det_type), "status": str(status)})
        result.detections.append(CreatedDetection(id=det_id, type=det_type, status=status, tracking_code=tracking))
        result.accepted += 1
    return result


# ── Operatör onayı ──────────────────────────────────────────────


class ConfirmResult(StaffReportResult):
    detection_id: UUID


async def confirm_detection(
    ctx: ServiceContext,
    actor: Actor,
    detection_id: UUID,
    *,
    category_id: UUID | None = None,
    assign_team_id: UUID | None = None,
    note: str | None = None,
    auto: bool = False,
) -> ConfirmResult:
    async with ctx.sessions() as session:
        d = await session.scalar(select(DroneDetection).options(selectinload(DroneDetection.drone)).where(DroneDetection.id == detection_id))
        if d is None:
            raise not_found("Tespit")
        if d.status != DetectionStatus.PENDING_REVIEW:
            raise AppError("CONFLICT", "Bu tespit zaten değerlendirildi.")
        cat = category_id or await session.scalar(select(Category.id).where(Category.code == DETECTION_CATEGORY[d.type]))
        if cat is None:
            raise not_found("Tespit türüne karşılık gelen kategori")
        photos = [IncomingFile(f"{d.drone.code}.webp", await ctx.storage.get(d.image_key))] if d.image_key else []
        parts = [
            f"Drone tespiti ({d.drone.code} · {d.drone.name}): {DETECTION_LABEL[d.type]}, güven %{iround(d.confidence * 100)}",
            f"irtifa {iround(d.altitude_m)} m" if d.altitude_m else None,
            d.note,
            note,
        ]
        data = StaffReportInput(
            category_id=cat,
            latitude=d.latitude,
            longitude=d.longitude,
            description=" · ".join(p for p in parts if p)[:2000],
            mobility_impact=DETECTION_MOBILITY.get(d.type),
            citizen_urgency=3 if d.confidence >= 0.85 else 2,
            channel=ReportChannel.DRONE,
            assign_team_id=assign_team_id,
            device_id=d.drone.station_id,
            photos=photos,
        )
    result = await create_staff_report(ctx, actor, data)
    async with ctx.sessions.begin() as session:
        d2 = await session.scalar(select(DroneDetection).where(DroneDetection.id == detection_id).with_for_update())
        assert d2 is not None
        if d2.status != DetectionStatus.PENDING_REVIEW:
            raise AppError("CONFLICT", "Bu tespit zaten değerlendirildi.")
        d2.status = DetectionStatus.CONFIRMED
        d2.issue_id = result.report.issue.id
        d2.reviewed_by_id = None if auto else actor.id
        d2.reviewed_at = ctx.now()
        d2.auto_confirmed = auto
    return ConfirmResult(**result.model_dump(), detection_id=detection_id)


async def dismiss_detection(ctx: ServiceContext, actor: Actor, detection_id: UUID, reason: str | None = None) -> dict[str, Any]:
    async with ctx.sessions.begin() as session:
        d = await session.scalar(select(DroneDetection).where(DroneDetection.id == detection_id).with_for_update())
        if d is None:
            raise not_found("Tespit")
        if d.status != DetectionStatus.PENDING_REVIEW:
            raise AppError("CONFLICT", "Bu tespit zaten değerlendirildi.")
        d.status = DetectionStatus.DISMISSED
        d.reviewed_by_id = actor.id
        d.reviewed_at = ctx.now()
        if reason:
            d.note = f"{d.note} · Reddedildi: {reason}" if d.note else f"Reddedildi: {reason}"
        return {"id": str(d.id), "status": d.status}


# ── Sorgular ────────────────────────────────────────────────────


class DroneOut(CamelModel):
    id: UUID
    code: str
    name: str
    model: str | None
    department: str | None
    status: DroneStatus
    battery_percent: int | None
    position: dict[str, float | None] | None
    heading_deg: int | None
    base: dict[str, float]
    last_telemetry_at: datetime | None
    active_mission: MissionOut | None
    planned_missions: int
    pending_detections: int
    station: str | None = None


async def list_drones(ctx: ServiceContext) -> list[DroneOut]:
    now = ctx.now()
    stale_after = timedelta(minutes=ctx.settings.drone_telemetry_stale_minutes)
    async with ctx.sessions() as session:
        drones = (await session.scalars(select(Drone).options(selectinload(Drone.department)).order_by(Drone.code))).all()
        missions = (
            await session.scalars(
                select(DroneMission).where(DroneMission.status.in_([MissionStatus.IN_PROGRESS, MissionStatus.PLANNED])).order_by(DroneMission.created_at)
            )
        ).all()
        pending = dict(
            (
                await session.execute(
                    select(DroneDetection.drone_id, func.count())
                    .where(DroneDetection.status == DetectionStatus.PENDING_REVIEW)
                    .group_by(DroneDetection.drone_id)
                )
            ).all()
        )
    out = []
    for d in drones:
        mine = [m for m in missions if m.drone_id == d.id]
        stale = d.last_telemetry_at is None or now - d.last_telemetry_at > stale_after
        active = next((m for m in mine if m.status == MissionStatus.IN_PROGRESS), None)
        out.append(
            DroneOut(
                id=d.id,
                code=d.code,
                name=d.name,
                model=d.model,
                department=d.department.name if d.department else None,
                status=DroneStatus.OFFLINE if d.status == DroneStatus.IN_FLIGHT and stale else d.status,
                battery_percent=d.battery_percent,
                position={"latitude": d.latitude, "longitude": d.longitude, "altitudeM": d.altitude_m}
                if d.latitude is not None and d.longitude is not None
                else None,
                heading_deg=d.heading_deg,
                base={"latitude": d.base_latitude, "longitude": d.base_longitude},
                last_telemetry_at=d.last_telemetry_at,
                active_mission=MissionOut.model_validate(active) if active else None,
                planned_missions=sum(1 for m in mine if m.status == MissionStatus.PLANNED),
                pending_detections=pending.get(d.id, 0),
            )
        )
    return out


class DetectionOut(CamelModel):
    id: UUID
    type: DetectionType
    type_label: str
    category_code: str
    confidence: float
    latitude: float
    longitude: float
    altitude_m: float | None
    bbox: list[float] | None
    model_version: str | None
    note: str | None
    image_url: str | None
    status: DetectionStatus
    auto_confirmed: bool
    detected_at: datetime
    drone: dict[str, str]
    mission: str | None
    issue: dict[str, Any] | None
    reviewed_by: str | None


async def list_detections(ctx: ServiceContext, status: DetectionStatus | None, limit: int) -> list[DetectionOut]:
    async with ctx.sessions() as session:
        q = (
            select(DroneDetection, User.full_name, Issue)
            .options(selectinload(DroneDetection.drone), selectinload(DroneDetection.mission), selectinload(Issue.assigned_team))
            .outerjoin(User, User.id == DroneDetection.reviewed_by_id)
            .outerjoin(Issue, Issue.id == DroneDetection.issue_id)
            .order_by(DroneDetection.detected_at.desc())
            .limit(limit)
        )
        if status:
            q = q.where(DroneDetection.status == status)
        rows = (await session.execute(q)).all()
    return [
        DetectionOut(
            id=d.id,
            type=d.type,
            type_label=DETECTION_LABEL[d.type],
            category_code=DETECTION_CATEGORY[d.type],
            confidence=d.confidence,
            latitude=d.latitude,
            longitude=d.longitude,
            altitude_m=d.altitude_m,
            bbox=d.bbox,
            model_version=d.model_version,
            note=d.note,
            image_url=ctx.storage.public_url(d.image_key) if d.image_key else None,
            status=d.status,
            auto_confirmed=d.auto_confirmed,
            detected_at=d.detected_at,
            drone={"code": d.drone.code, "name": d.drone.name},
            mission=d.mission.name if d.mission else None,
            issue={
                "id": issue.id,
                "trackingCode": issue.tracking_code,
                "status": issue.status,
                "assignedTeam": {"name": issue.assigned_team.name} if issue.assigned_team else None,
            }
            if issue
            else None,
            reviewed_by=reviewer,
        )
        for d, reviewer, issue in rows
    ]


async def list_missions(ctx: ServiceContext, limit: int = 30) -> list[MissionOut]:
    async with ctx.sessions() as session:
        counts = select(DroneDetection.mission_id, func.count().label("n")).group_by(DroneDetection.mission_id).subquery()
        rows = (
            await session.execute(
                select(DroneMission, func.coalesce(counts.c.n, 0))
                .options(selectinload(DroneMission.drone))
                .outerjoin(counts, counts.c.mission_id == DroneMission.id)
                .order_by(DroneMission.created_at.desc())
                .limit(limit)
            )
        ).all()
    out = []
    for m, n in rows:
        mo = MissionOut.model_validate(m)
        mo.drone_ref = {"code": m.drone.code, "name": m.drone.name}
        mo.count = {"detections": n}
        out.append(mo)
    return out


async def plan_mission(ctx: ServiceContext, actor: Actor, drone_id: UUID, name: str, purpose: MissionPurpose, waypoints: list[Waypoint]) -> MissionOut:
    area = service_area(ctx)
    if any(not area.contains(LatLng(w.latitude, w.longitude)) for w in waypoints):
        raise AppError("OUT_OF_SERVICE_AREA", "Rota noktalarından biri hizmet alanı dışında.")
    async with ctx.sessions.begin() as session:
        drone = await session.get(Drone, drone_id)
        if drone is None:
            raise not_found("Drone")
        if drone.status == DroneStatus.MAINTENANCE:
            raise AppError("CONFLICT", "Drone bakımda, görev planlanamaz.")
        mission = DroneMission(
            drone_id=drone.id,
            name=name,
            purpose=purpose,
            created_by_id=actor.id,
            waypoints=[{"latitude": w.latitude, "longitude": w.longitude, "altitudeM": w.altitude_m or 80} for w in waypoints],
        )
        session.add(mission)
        await session.flush()
        out = MissionOut.model_validate(mission)
        code = drone.code
    ctx.events.emit(ev.MISSION_PLANNED, {"missionId": str(out.id), "droneCode": code})
    return out
