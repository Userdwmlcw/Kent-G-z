"""Coğrafya: ilçe, mahalle (sınır poligonu + nüfus), kritik tesis."""

from decimal import Decimal
from typing import Any
from uuid import UUID

from geoalchemy2 import Geography
from sqlalchemy import Float, Index, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin
from app.models._types import PK, enum_col, fk, location_column
from app.models.enums import FacilityType


class District(CreatedAtMixin, Base):
    __tablename__ = "districts"

    id: Mapped[PK]
    name: Mapped[str] = mapped_column(String(80))
    code: Mapped[str] = mapped_column(String(32), unique=True)


class Neighbourhood(CreatedAtMixin, Base):
    __tablename__ = "neighbourhoods"
    __table_args__ = (UniqueConstraint("district_id", "name"), Index(None, "boundary", postgresql_using="gist"))

    id: Mapped[PK]
    district_id: Mapped[UUID] = mapped_column(fk("districts.id", ondelete="RESTRICT"))
    name: Mapped[str] = mapped_column(String(80))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    boundary: Mapped[Any | None] = mapped_column(Geography("MULTIPOLYGON", srid=4326, spatial_index=False))
    population: Mapped[int | None] = mapped_column(Integer)
    area_km2: Mapped[Decimal | None] = mapped_column(Numeric(10, 3))

    district: Mapped[District] = relationship(lazy="raise")


class CriticalFacility(CreatedAtMixin, Base):
    """Öncelik puanında kullanılan kritik tesisler (okul, hastane...)"""

    __tablename__ = "critical_facilities"
    __table_args__ = (Index(None, "location", postgresql_using="gist"),)

    id: Mapped[PK]
    type: Mapped[FacilityType] = mapped_column(enum_col(FacilityType, "facility_type"))
    name: Mapped[str] = mapped_column(String(160))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location: Mapped[Any | None] = location_column()
