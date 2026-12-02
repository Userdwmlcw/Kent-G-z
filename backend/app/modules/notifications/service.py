"""Uygulama içi bildirimler."""

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import insert, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import IssueSupport, Notification, Report
from app.models.enums import NotificationType


@dataclass(frozen=True, slots=True)
class Message:
    type: NotificationType
    title: str
    body: str
    payload: dict[str, Any]


async def notify_users(session: AsyncSession, user_ids: Iterable[UUID], message: Message) -> list[UUID]:
    recipients = list(dict.fromkeys(user_ids))
    if not recipients:
        return []
    await session.execute(
        insert(Notification),
        [{"user_id": uid, "type": message.type, "title": message.title, "body": message.body, "payload": message.payload} for uid in recipients],
    )
    return recipients


async def issue_followers(session: AsyncSession, issue_id: UUID) -> list[UUID]:
    """Sorunu takip eden vatandaşlar: bildirim yapanlar + "ben de gördüm" diyenler (tekil)"""
    q = union(
        select(Report.reporter_id).where(Report.issue_id == issue_id),
        select(IssueSupport.user_id).where(IssueSupport.issue_id == issue_id),
    )
    return list((await session.scalars(q)).all())


async def notify_issue_followers(session: AsyncSession, issue_id: UUID, message: Message, exclude: Iterable[UUID] = ()) -> list[UUID]:
    excluded = set(exclude)
    followers = [u for u in await issue_followers(session, issue_id) if u not in excluded]
    return await notify_users(session, followers, message)
