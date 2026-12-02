from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update

from app.core.deps import Ctx, CurrentActor, Session
from app.core.errors import not_found
from app.models import Notification
from app.models.enums import NotificationType
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/notifications", tags=["Bildirimler"])


class NotificationItem(CamelModel):
    id: UUID
    type: NotificationType
    title: str
    body: str
    payload: dict[str, Any] | None
    read_at: datetime | None
    created_at: datetime


class NotificationList(CamelModel):
    items: list[NotificationItem]
    unread_count: int


@router.get("", response_model=Envelope[NotificationList])
async def list_notifications(
    actor: CurrentActor, session: Session, unread_only: Annotated[bool, Query(alias="unreadOnly")] = False, limit: Annotated[int, Query(ge=1, le=100)] = 30
) -> Envelope[NotificationList]:
    q = select(Notification).where(Notification.user_id == actor.id)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    items = (await session.scalars(q.order_by(Notification.created_at.desc()).limit(limit))).all()
    unread = await session.scalar(select(func.count()).select_from(Notification).where(Notification.user_id == actor.id, Notification.read_at.is_(None)))
    return ok(NotificationList(items=[NotificationItem.model_validate(n) for n in items], unread_count=unread or 0))


@router.post("/{notification_id}/read", response_model=Envelope[dict[str, Any]])
async def mark_read(notification_id: UUID, actor: CurrentActor, session: Session, ctx: Ctx) -> Envelope[dict[str, Any]]:
    result = await session.execute(
        update(Notification)
        .where(Notification.id == notification_id, Notification.user_id == actor.id, Notification.read_at.is_(None))
        .values(read_at=ctx.now())
    )
    if result.rowcount == 0:  # type: ignore[attr-defined]
        exists = await session.scalar(
            select(func.count()).select_from(Notification).where(Notification.id == notification_id, Notification.user_id == actor.id)
        )
        if not exists:
            raise not_found("Bildirim")
    await session.commit()
    return ok({"id": str(notification_id), "read": True})
