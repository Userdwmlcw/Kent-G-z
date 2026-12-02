"""Meteoroloji, analitik özetler, bildirimler, denetim kaydı."""

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Float,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, CreatedAtMixin
from app.models._types import PK, enum_col, fk
from app.models.enums import (
    AlertSeverity,
    HotspotStatus,
    NotificationType,
    WeatherAlertType,
)


class WeatherObservation(CreatedAtMixin, Base):
    __tablename__ = "weather_observations"
    __table_args__ = (UniqueConstraint("neighbourhood_id", "observed_at"), Index(None, "observed_at"))

    id: Mapped[PK]
    neighbourhood_id: Mapped[UUID | None] = mapped_column(fk("neighbourhoods.id", ondelete="CASCADE"))
    observed_at: Mapped[datetime]
    temperature_c: Mapped[float | None] = mapped_column(Float)
    precipitation_mm: Mapped[float | None] = mapped_column(Float)
    snowfall_cm: Mapped[float | None] = mapped_column(Float)
    wind_speed_kmh: Mapped[float | None] = mapped_column(Float)
    wind_gust_kmh: Mapped[float | None] = mapped_column(Float)
    weather_code: Mapped[int | None] = mapped_column(SmallInteger)
    source: Mapped[str] = mapped_column(String(32), default="open-meteo")


class WeatherAlert(CreatedAtMixin, Base):
    __tablename__ = "weather_alerts"
    __table_args__ = (Index(None, "starts_at", "ends_at"),)

    id: Mapped[PK]
    type: Mapped[WeatherAlertType] = mapped_column(enum_col(WeatherAlertType, "weather_alert_type"))
    severity: Mapped[AlertSeverity] = mapped_column(enum_col(AlertSeverity, "alert_severity"))
    title: Mapped[str] = mapped_column(String(160))
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    rule_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class RecurringHotspot(Base):
    """Kronik / tekrarlayan sorun noktaları (zamanlanmış görevle hesaplanır)"""

    __tablename__ = "recurring_hotspots"
    __table_args__ = (UniqueConstraint("h3_r10", "category_id"), Index(None, "recurrence_score"))

    id: Mapped[PK]
    h3_r10: Mapped[str] = mapped_column(String(16))
    category_id: Mapped[UUID] = mapped_column(fk("categories.id", ondelete="CASCADE"))
    neighbourhood_id: Mapped[UUID | None] = mapped_column(fk("neighbourhoods.id", ondelete="SET NULL"))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    issue_count: Mapped[int] = mapped_column(Integer)
    recurrence_count: Mapped[int] = mapped_column(Integer)
    first_seen_at: Mapped[datetime]
    last_seen_at: Mapped[datetime]
    median_days_between: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    total_resolution_hours: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    recurrence_score: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    status: Mapped[HotspotStatus] = mapped_column(enum_col(HotspotStatus, "hotspot_status"), default=HotspotStatus.ACTIVE)
    note: Mapped[str | None] = mapped_column(Text)
    computed_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Notification(CreatedAtMixin, Base):
    __tablename__ = "notifications"
    __table_args__ = (Index(None, "user_id", "read_at"),)

    id: Mapped[PK]
    user_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="CASCADE"))
    type: Mapped[NotificationType] = mapped_column(enum_col(NotificationType, "notification_type"))
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    read_at: Mapped[datetime | None]


class AuditLog(CreatedAtMixin, Base):
    """Yalnızca ekleme yapılan denetim kaydı"""

    __tablename__ = "audit_logs"
    __table_args__ = (Index(None, "entity_type", "entity_id"), Index(None, "actor_id", "created_at"))

    id: Mapped[PK]
    actor_id: Mapped[UUID | None] = mapped_column(fk("users.id", ondelete="SET NULL"))
    device_id: Mapped[UUID | None] = mapped_column(fk("devices.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(64))
    entity_type: Mapped[str] = mapped_column(String(48))
    entity_id: Mapped[UUID]
    diff: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    ip: Mapped[str | None] = mapped_column(INET)
