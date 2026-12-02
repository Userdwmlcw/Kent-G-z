"""Donanım uçları — her istek `X-Device-Key: kgd_<önek>.<gizli>` ile doğrulanır."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, Request

from app.core.deps import Ctx
from app.core.ratelimit import client_ip
from app.models.enums import DeviceKind
from app.modules.devices.service import DeviceIdentity, authenticate_device
from app.modules.drones.service import (
    DetectionIngest,
    DetectionInput,
    MissionOut,
    Telemetry,
    TelemetryAck,
    claim_next_mission,
    complete_mission,
    ingest_detections,
    record_telemetry,
)
from app.modules.iot.schemas import CompleteIn, DetectionsIn, ReadingsIn, TelemetryIn
from app.modules.waste.service import IngestResult, SensorReading, ingest_readings
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/iot", tags=["Cihazlar (donanım)"])


def device_of(*kinds: DeviceKind):  # type: ignore[no-untyped-def]
    async def dep(
        request: Request, ctx: Ctx, x_device_key: Annotated[str | None, Header()] = None, x_firmware_version: Annotated[str | None, Header()] = None
    ) -> DeviceIdentity:
        return await authenticate_device(ctx, x_device_key, kinds=set(kinds), ip=client_ip(request), firmware=x_firmware_version)

    return dep


Gateway = Annotated[DeviceIdentity, Depends(device_of(DeviceKind.SENSOR_GATEWAY))]
Station = Annotated[DeviceIdentity, Depends(device_of(DeviceKind.DRONE_STATION))]


@router.post("/containers/readings", response_model=Envelope[IngestResult])
async def readings(body: ReadingsIn, device: Gateway, ctx: Ctx) -> Envelope[IngestResult]:
    """Konteyner sensör okumaları (toplu, ≤500). Bilinmeyen/yabancı sensör ve yinelenen okuma ayrı raporlanır."""
    items = [SensorReading(r.sensor_id, r.fill_percent, r.temperature_c, r.battery_percent, r.recorded_at) for r in body.readings]
    return ok(await ingest_readings(ctx, items, device))


@router.post("/drones/{code}/telemetry", response_model=Envelope[TelemetryAck])
async def telemetry(code: str, body: TelemetryIn, device: Station, ctx: Ctx) -> Envelope[TelemetryAck]:
    return ok(
        await record_telemetry(
            ctx, code, Telemetry(body.latitude, body.longitude, body.altitude_m, body.battery_percent, body.heading_deg, body.status), device
        )
    )


class MissionEnvelope(CamelModel):
    mission: MissionOut | None


@router.get("/drones/{code}/mission", response_model=Envelope[MissionEnvelope])
async def next_mission(code: str, device: Station, ctx: Ctx) -> Envelope[MissionEnvelope]:
    """Sıradaki görev (alınan görev IN_PROGRESS olur)"""
    return ok(MissionEnvelope(mission=await claim_next_mission(ctx, code, device)))


@router.post("/drones/{code}/missions/{mission_id}/complete", response_model=Envelope[MissionOut])
async def complete(code: str, mission_id: UUID, device: Station, ctx: Ctx, body: Annotated[CompleteIn | None, Body()] = None) -> Envelope[MissionOut]:
    return ok(await complete_mission(ctx, code, mission_id, bool(body and body.aborted), device))


@router.post("/drones/{code}/detections", response_model=Envelope[DetectionIngest])
async def detections(code: str, body: DetectionsIn, device: Station, ctx: Ctx) -> Envelope[DetectionIngest]:
    """Görüntü analizi tespitleri (≤20, görüntü base64 ≤6 MB)"""
    items = [DetectionInput(**d.model_dump(by_alias=False)) for d in body.detections]
    return ok(await ingest_detections(ctx, code, items, device))
