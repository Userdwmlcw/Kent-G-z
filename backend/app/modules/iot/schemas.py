"""Cihaz yükleri — HTTP ve MQTT aynı şemaları kullanır."""

from datetime import datetime
from uuid import UUID

from pydantic import Field

from app.models.enums import DetectionType, DroneStatus
from app.schemas.base import CamelModel


class ReadingIn(CamelModel):
    sensor_id: str = Field(min_length=1, max_length=64)
    fill_percent: float = Field(ge=0, le=150)
    temperature_c: float | None = Field(None, ge=-60, le=90)
    battery_percent: int | None = Field(None, ge=0, le=100)
    recorded_at: datetime | None = None


class ReadingsIn(CamelModel):
    readings: list[ReadingIn] = Field(min_length=1, max_length=500)
    firmware: str | None = Field(None, max_length=32)


class TelemetryIn(CamelModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    altitude_m: float | None = Field(None, ge=0, le=500)
    battery_percent: int | None = Field(None, ge=0, le=100)
    heading_deg: int | None = Field(None, ge=0, le=359)
    status: DroneStatus | None = None


class DetectionIn(CamelModel):
    type: DetectionType
    confidence: float = Field(ge=0, le=1)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    altitude_m: float | None = Field(None, ge=0, le=500)
    note: str | None = Field(None, max_length=500)
    detected_at: datetime | None = None
    mission_id: UUID | None = None
    external_id: str | None = Field(None, max_length=64)
    bbox: list[float] | None = Field(None, min_length=4, max_length=4, description="Görüntüde [x, y, genişlik, yükseklik], 0–1")
    model_version: str | None = Field(None, max_length=48)
    image_base64: str | None = Field(None, max_length=8_500_000)


class DetectionsIn(CamelModel):
    detections: list[DetectionIn] = Field(min_length=1, max_length=20)


class CompleteIn(CamelModel):
    aborted: bool = False
