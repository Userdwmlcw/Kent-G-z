"""PostGIS ifadeleri (SQLAlchemy)."""

from typing import Any

from geoalchemy2 import Geography
from sqlalchemy import ColumnElement, cast, func, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.geo import LatLng


def geog_point(p: LatLng) -> ColumnElement[Any]:
    return cast(func.ST_SetSRID(func.ST_MakePoint(p.longitude, p.latitude), 4326), Geography(srid=4326))


def distance_m(column: Any, p: LatLng) -> ColumnElement[float]:
    return func.ST_Distance(column, geog_point(p))


def within(column: Any, p: LatLng, radius_m: float) -> ColumnElement[bool]:
    return func.ST_DWithin(column, geog_point(p), radius_m)


async def advisory_xact_lock(session: AsyncSession, key: str) -> None:
    """İşlem süresince geçerli danışma kilidi (sıralı alınırsa kilitlenme oluşmaz)."""
    await session.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": key})
