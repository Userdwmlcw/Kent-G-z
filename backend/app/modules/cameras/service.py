"""Kent kameraları ve personel gözlemleri."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.context import ServiceContext
from app.core.errors import not_found
from app.core.mathutil import iround
from app.core.security import Actor
from app.geo import LatLng
from app.geo.sql import distance_m, within
from app.models import Camera, CameraObservation, Issue
from app.models.enums import CameraCondition, CameraStatus, CameraStreamType
from app.modules.issues.status import (
    OPEN_STATUSES,
    geo_reference,
    lifecycle_of,
    urgency_of,
)
from app.schemas.base import CamelModel

CAMERA_VIEW_RADIUS_M = 300  # "yakındaki açık işler" bu mesafeyle bulunur


class LastObservation(CamelModel):
    at: datetime
    condition: CameraCondition
    note: str | None
    observer: str


class CameraSummary(CamelModel):
    id: UUID
    code: str
    name: str
    latitude: float
    longitude: float
    heading_deg: int | None
    stream_type: CameraStreamType
    stream_url: str | None
    simulation_profile: str | None
    status: CameraStatus
    neighbourhood: str | None
    department: dict[str, Any] | None
    last_condition: CameraCondition
    last_condition_at: datetime | None
    last_observation: LastObservation | None
    nearby_open_issues: int
    geo: dict[str, Any]


class ObservationItem(CamelModel):
    id: UUID
    condition: CameraCondition
    note: str | None
    issue_id: UUID | None
    at: datetime
    observer: str


class NearbyIssue(CamelModel):
    id: UUID
    tracking_code: str
    title: str
    status: str
    urgency: str
    lifecycle: str
    distance_m: int


class CameraDetail(CameraSummary):
    observations: list[ObservationItem]
    nearby_issues: list[NearbyIssue]


def _camera_query() -> Any:
    return select(Camera).options(selectinload(Camera.neighbourhood), selectinload(Camera.department))


async def _last_observations(session: AsyncSession, ids: list[UUID]) -> dict[UUID, CameraObservation]:
    if not ids:
        return {}
    rows = (
        await session.scalars(
            select(CameraObservation)
            .options(selectinload(CameraObservation.observer))
            .where(CameraObservation.camera_id.in_(ids))
            .distinct(CameraObservation.camera_id)
            .order_by(CameraObservation.camera_id, CameraObservation.created_at.desc())
        )
    ).all()
    return {o.camera_id: o for o in rows}


def _present(c: Camera, last: CameraObservation | None, nearby: int) -> dict[str, Any]:
    return {
        "id": c.id,
        "code": c.code,
        "name": c.name,
        "latitude": c.latitude,
        "longitude": c.longitude,
        "heading_deg": c.heading_deg,
        "stream_type": c.stream_type,
        "stream_url": c.stream_url,
        "simulation_profile": c.simulation_profile,
        "status": c.status,
        "neighbourhood": c.neighbourhood.name if c.neighbourhood else None,
        "department": {"id": c.department.id, "name": c.department.name} if c.department else None,
        "last_condition": c.last_condition,
        "last_condition_at": c.last_condition_at,
        "last_observation": LastObservation(at=last.created_at, condition=last.condition, note=last.note, observer=last.observer.full_name) if last else None,
        "nearby_open_issues": nearby,
        "geo": geo_reference(c.latitude, c.longitude),
    }


async def list_cameras(ctx: ServiceContext) -> list[CameraSummary]:
    async with ctx.sessions() as session:
        cams = (await session.scalars(_camera_query().where(Camera.is_active.is_(True)).order_by(Camera.code))).all()
        counts = dict(
            (
                await session.execute(
                    select(Camera.id, func.count(Issue.id))
                    .outerjoin(
                        Issue,
                        Issue.merged_into_id.is_(None)
                        & Issue.status.in_(OPEN_STATUSES)
                        & func.ST_DWithin(Issue.location, Camera.location, CAMERA_VIEW_RADIUS_M),
                    )
                    .where(Camera.is_active.is_(True))
                    .group_by(Camera.id)
                )
            ).all()
        )
        last = await _last_observations(session, [c.id for c in cams])
        return [CameraSummary(**_present(c, last.get(c.id), counts.get(c.id, 0))) for c in cams]


async def get_camera(ctx: ServiceContext, camera_id: UUID) -> CameraDetail:
    async with ctx.sessions() as session:
        cam = await session.scalar(_camera_query().where(Camera.id == camera_id))
        if cam is None:
            raise not_found("Kamera")
        point = LatLng(cam.latitude, cam.longitude)
        observations = (
            await session.scalars(
                select(CameraObservation)
                .options(selectinload(CameraObservation.observer))
                .where(CameraObservation.camera_id == cam.id)
                .order_by(CameraObservation.created_at.desc())
                .limit(20)
            )
        ).all()
        dist = distance_m(Issue.location, point).label("d")
        nearby = (
            await session.execute(
                select(Issue, dist)
                .where(Issue.merged_into_id.is_(None), Issue.status.in_(OPEN_STATUSES), within(Issue.location, point, CAMERA_VIEW_RADIUS_M))
                .order_by(dist)
                .limit(10)
            )
        ).all()
        return CameraDetail(
            **_present(cam, observations[0] if observations else None, len(nearby)),
            observations=[
                ObservationItem(id=o.id, condition=o.condition, note=o.note, issue_id=o.issue_id, at=o.created_at, observer=o.observer.full_name)
                for o in observations
            ],
            nearby_issues=[
                NearbyIssue(
                    id=i.id,
                    tracking_code=i.tracking_code,
                    title=i.title,
                    status=i.status,
                    urgency=urgency_of(i.priority, i.status),
                    lifecycle=lifecycle_of(i.status, i.recurrence_index),
                    distance_m=iround(float(d)),
                )
                for i, d in nearby
            ],
        )


class ObservationOut(CamelModel):
    id: UUID
    condition: CameraCondition
    at: datetime


async def add_observation(
    ctx: ServiceContext, actor: Actor, camera_id: UUID, condition: CameraCondition, note: str | None = None, issue_id: UUID | None = None
) -> ObservationOut:
    """Kamera başındaki personelin gözlemi — kameranın son durumunu günceller (değişkenlik izleme)"""
    now = ctx.now()
    async with ctx.sessions.begin() as session:
        cam = await session.get(Camera, camera_id)
        if cam is None:
            raise not_found("Kamera")
        obs = CameraObservation(camera_id=camera_id, observer_id=actor.id, condition=condition, note=note, issue_id=issue_id, created_at=now)
        session.add(obs)
        cam.last_condition = condition
        cam.last_condition_at = now
        await session.flush()
        return ObservationOut(id=obs.id, condition=obs.condition, at=obs.created_at)
