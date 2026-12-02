"""Model yardımcıları: UUIDv7 birincil anahtar, enum kolonu, hesaplanan konum kolonu."""

from enum import StrEnum
from typing import Annotated, Any
from uuid import UUID

from geoalchemy2 import Geography
from sqlalchemy import Computed, Enum, ForeignKey
from sqlalchemy.orm import mapped_column
from uuid6 import uuid7


def new_id() -> UUID:
    return uuid7()


PK = Annotated[UUID, mapped_column(primary_key=True, default=new_id)]


def enum_col[E: StrEnum](enum: type[E], name: str) -> Enum:
    return Enum(enum, name=name, native_enum=True, values_callable=lambda e: [m.value for m in e], validate_strings=True)


def fk(target: str, *, ondelete: str) -> ForeignKey:
    return ForeignKey(target, ondelete=ondelete)


LOCATION_EXPR = "(st_setsrid(st_makepoint(longitude, latitude), 4326))::geography"


def location_column() -> Any:
    """`latitude`/`longitude` kolonlarından veritabanında hesaplanan coğrafya kolonu.

    Uygulama yalnızca koordinatları yazar; mekânsal sorgular (ST_DWithin) GiST indeksli
    bu kolon üzerinde çalışır."""
    return mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        Computed(LOCATION_EXPR, persisted=True),
        nullable=True,
    )
