"""Kent kameraları, akıllı konteynerler, dronlar ve cihaz kayıt defteri."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Float,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, TimestampMixin
from app.models._types import PK, enum_col, fk, location_column
from app.models.enums import (
    CameraCondition,
    CameraStatus,
    CameraStreamType,
    ContainerType,
    DetectionStatus,
    DetectionType,
    DeviceKind,
    DeviceStatus,
    DroneStatus,
    MissionPurpose,
    MissionStatus,
    ReadingSource,
)
from app.models.geo import Neighbourhood
from app.models.identity import Department, User


class Device(TimestampMixin, Base):
    """Sisteme veri gönderen donanım (sensör ağ geçidi, drone istasyonu, kamera analiz sunucusu).

    Her cihazın kendi anahtarı vardır (`kgd_<önek>.<gizli>`); yalnızca gizli kısmın SHA-256 özeti
    saklanır. Anahtar iptal edilebilir ve döndürülebilir; son görülme ve donanım yazılımı izlenir."""

    __tablename__ = "devices"

    id: Mapped[PK]
    code: Mapped[str] = mapped_column(String(48), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[DeviceKind] = mapped_column(enum_col(DeviceKind, "device_kind"))
    status: Mapped[DeviceStatus] = mapped_column(enum_col(DeviceStatus, "device_status"), default=DeviceStatus.ACTIVE)
    key_prefix: Mapped[str] = mapped_column(String(8), unique=True)
    key_hash: Mapped[str] = mapped_column(String(64))
    key_rotated_at: Mapped[datetime | None]
    firmware_version: Mapped[str | None] = mapped_column(String(32))
    last_seen_at: Mapped[datetime | None]
    last_ip: Mapped[str | None] = mapped_column(String(45))
    department_id: Mapped[UUID | None] = mapped_column(fk("departments.id", ondelete="SET NULL"))
    meta: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class Camera(TimestampMixin, Base):
    __tablename__ = "cameras"
    __table_args__ = (Index(None, "location", postgresql_using="gist"),)

    id: Mapped[PK]
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location: Mapped[Any | None] = location_column()
    heading_deg: Mapped[int | None] = mapped_column(SmallInteger)
    neighbourhood_id: Mapped[UUID | None] = mapped_column(fk("neighbourhoods.id", ondelete="SET NULL"))
    department_id: Mapped[UUID | None] = mapped_column(fk("departments.id", ondelete="SET NULL"))
    stream_type: Mapped[CameraStreamType] = mapped_column(enum_col(CameraStreamType, "camera_stream_type"), default=CameraStreamType.SNAPSHOT)
    stream_url: Mapped[str | None] = mapped_column(String(500))
    simulation_profile: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[CameraStatus] = mapped_column(enum_col(CameraStatus, "camera_status"), default=CameraStatus.ONLINE)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_condition: Mapped[CameraCondition] = mapped_column(enum_col(CameraCondition, "camera_condition"), default=CameraCondition.CLEAR)
    last_condition_at: Mapped[datetime | None]

    department: Mapped[Department | None] = relationship(lazy="raise")
    neighbourhood: Mapped[Neighbourhood | None] = relationship(lazy="raise")


class CameraObservation(CreatedAtMixin, Base):
    __tablename__ = "camera_observations"
    __table_args__ = (Index(None, "camera_id", "created_at"),)

    id: Mapped[PK]
    camera_id: Mapped[UUID] = mapped_column(fk("cameras.id", ondelete="CASCADE"))
    observer_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="RESTRICT"))
    condition: Mapped[CameraCondition] = mapped_column(enum_col(CameraCondition, "camera_condition"))
    note: Mapped[str | None] = mapped_column(String(500))
    issue_id: Mapped[UUID | None] = mapped_column(fk("issues.id", ondelete="SET NULL"))

    observer: Mapped[User] = relationship(lazy="raise")


class WasteContainer(TimestampMixin, Base):
    __tablename__ = "waste_containers"
    __table_args__ = (
        Index(None, "fill_percent"),
        Index(None, "location", postgresql_using="gist"),
        CheckConstraint("fill_percent BETWEEN 0 AND 100", name="fill_range"),
    )

    id: Mapped[PK]
    code: Mapped[str] = mapped_column(String(32), unique=True)
    sensor_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    gateway_id: Mapped[UUID | None] = mapped_column(fk("devices.id", ondelete="SET NULL"))
    address: Mapped[str | None] = mapped_column(String(255))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location: Mapped[Any | None] = location_column()
    neighbourhood_id: Mapped[UUID | None] = mapped_column(fk("neighbourhoods.id", ondelete="SET NULL"))
    type: Mapped[ContainerType] = mapped_column(enum_col(ContainerType, "container_type"), default=ContainerType.DOMESTIC)
    capacity_liters: Mapped[int] = mapped_column(Integer, default=770)
    full_threshold: Mapped[int] = mapped_column(SmallInteger, default=85)
    near_full_threshold: Mapped[int] = mapped_column(SmallInteger, default=70)
    fill_percent: Mapped[int] = mapped_column(SmallInteger, default=0)
    temperature_c: Mapped[float | None] = mapped_column(Float)
    battery_percent: Mapped[int | None] = mapped_column(SmallInteger)
    fill_rate_per_hour: Mapped[float | None] = mapped_column(Float)
    predicted_full_at: Mapped[datetime | None]
    last_reading_at: Mapped[datetime | None]
    last_emptied_at: Mapped[datetime | None]
    active_issue_id: Mapped[UUID | None] = mapped_column(fk("issues.id", ondelete="SET NULL"), unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class ContainerReading(CreatedAtMixin, Base):
    __tablename__ = "container_readings"
    __table_args__ = (UniqueConstraint("container_id", "recorded_at"),)

    id: Mapped[PK]
    container_id: Mapped[UUID] = mapped_column(fk("waste_containers.id", ondelete="CASCADE"))
    fill_percent: Mapped[int] = mapped_column(SmallInteger)
    temperature_c: Mapped[float | None] = mapped_column(Float)
    battery_percent: Mapped[int | None] = mapped_column(SmallInteger)
    source: Mapped[ReadingSource] = mapped_column(enum_col(ReadingSource, "reading_source"), default=ReadingSource.SENSOR)
    recorded_at: Mapped[datetime]


class Drone(TimestampMixin, Base):
    __tablename__ = "drones"

    id: Mapped[PK]
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    model: Mapped[str | None] = mapped_column(String(120))
    department_id: Mapped[UUID | None] = mapped_column(fk("departments.id", ondelete="SET NULL"))
    station_id: Mapped[UUID | None] = mapped_column(fk("devices.id", ondelete="SET NULL"))
    status: Mapped[DroneStatus] = mapped_column(enum_col(DroneStatus, "drone_status"), default=DroneStatus.IDLE)
    battery_percent: Mapped[int | None] = mapped_column(SmallInteger)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    altitude_m: Mapped[float | None] = mapped_column(Float)
    heading_deg: Mapped[int | None] = mapped_column(SmallInteger)
    base_latitude: Mapped[float] = mapped_column(Float)
    base_longitude: Mapped[float] = mapped_column(Float)
    last_telemetry_at: Mapped[datetime | None]

    department: Mapped[Department | None] = relationship(lazy="raise")


class DroneMission(CreatedAtMixin, Base):
    __tablename__ = "drone_missions"
    __table_args__ = (Index(None, "drone_id", "status"),)

    id: Mapped[PK]
    drone_id: Mapped[UUID] = mapped_column(fk("drones.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(160))
    purpose: Mapped[MissionPurpose] = mapped_column(enum_col(MissionPurpose, "mission_purpose"), default=MissionPurpose.GENERAL)
    waypoints: Mapped[list[dict[str, float]]] = mapped_column(JSONB)
    status: Mapped[MissionStatus] = mapped_column(enum_col(MissionStatus, "mission_status"), default=MissionStatus.PLANNED)
    created_by_id: Mapped[UUID | None] = mapped_column(fk("users.id", ondelete="SET NULL"))
    started_at: Mapped[datetime | None]
    ended_at: Mapped[datetime | None]

    drone: Mapped[Drone] = relationship(lazy="raise")


class DroneDetection(CreatedAtMixin, Base):
    __tablename__ = "drone_detections"
    __table_args__ = (
        Index(None, "status", "detected_at"),
        UniqueConstraint("drone_id", "external_id"),
        CheckConstraint("confidence BETWEEN 0 AND 1", name="confidence_range"),
    )

    id: Mapped[PK]
    drone_id: Mapped[UUID] = mapped_column(fk("drones.id", ondelete="CASCADE"))
    mission_id: Mapped[UUID | None] = mapped_column(fk("drone_missions.id", ondelete="SET NULL"))
    external_id: Mapped[str | None] = mapped_column(String(64))  # istasyonun tekrar gönderimlerini ayıklamak için
    type: Mapped[DetectionType] = mapped_column(enum_col(DetectionType, "detection_type"))
    confidence: Mapped[float] = mapped_column(Float)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    altitude_m: Mapped[float | None] = mapped_column(Float)
    bbox: Mapped[list[float] | None] = mapped_column(JSONB)
    model_version: Mapped[str | None] = mapped_column(String(48))
    note: Mapped[str | None] = mapped_column(String(500))
    image_key: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[DetectionStatus] = mapped_column(enum_col(DetectionStatus, "detection_status"), default=DetectionStatus.PENDING_REVIEW)
    issue_id: Mapped[UUID | None] = mapped_column(fk("issues.id", ondelete="SET NULL"))
    reviewed_by_id: Mapped[UUID | None] = mapped_column(fk("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None]
    auto_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    detected_at: Mapped[datetime]

    drone: Mapped[Drone] = relationship(lazy="raise")
    mission: Mapped[DroneMission | None] = relationship(lazy="raise")
