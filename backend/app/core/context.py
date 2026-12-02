"""Servislerin ihtiyaç duyduğu bağımlılıklar — testlerde kolayca değiştirilebilir."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.events import EventBus
from app.storage import StorageDriver


def utcnow() -> datetime:
    return datetime.now(UTC)


@dataclass
class ServiceContext:
    sessions: async_sessionmaker[AsyncSession]
    storage: StorageDriver
    events: EventBus
    settings: Settings
    now: Callable[[], datetime] = field(default=utcnow)
