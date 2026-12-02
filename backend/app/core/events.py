"""Uygulama içi olay yolu.

Olaylar veritabanı işlemi başarıyla tamamlandıktan sonra yayınlanır. Canlı akış (SSE),
MQTT komutları ve otomasyonlar bu olaylara abone olur; servis katmanı iletim kanallarını bilmez."""

import asyncio
import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable
from typing import Any

log = logging.getLogger("kentgoz.events")

Listener = Callable[[dict[str, Any]], Awaitable[None] | None]

# Olay adları
ISSUE_CREATED = "issue.created"
ISSUE_MERGED = "issue.merged"
ISSUE_STATUS_CHANGED = "issue.status_changed"
NOTIFICATION_CREATED = "notification.created"
CONTAINER_UPDATED = "container.updated"
DRONE_TELEMETRY = "drone.telemetry"
DRONE_DETECTION = "drone.detection"
MISSION_PLANNED = "drone.mission_planned"


class EventBus:
    def __init__(self) -> None:
        self._listeners: dict[str, list[Listener]] = defaultdict(list)
        self._wildcard: list[Listener] = []
        self._tasks: set[asyncio.Task[None]] = set()

    def on(self, name: str, listener: Listener) -> Callable[[], None]:
        target = self._wildcard if name == "*" else self._listeners[name]
        target.append(listener)
        return lambda: target.remove(listener) if listener in target else None

    def emit(self, name: str, payload: dict[str, Any]) -> None:
        for listener in [*self._listeners.get(name, ()), *self._wildcard]:
            event = payload if listener not in self._wildcard else {"event": name, **payload}
            try:
                result = listener(event)
            except Exception:
                log.exception("Olay dinleyicisi hata verdi: %s", name)
                continue
            if asyncio.iscoroutine(result):
                task = asyncio.get_running_loop().create_task(self._guard(name, result))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)

    async def _guard(self, name: str, coro: Awaitable[None]) -> None:
        try:
            await coro
        except Exception:
            log.exception("Asenkron olay dinleyicisi hata verdi: %s", name)

    async def drain(self) -> None:
        """Bekleyen asenkron dinleyicileri tamamlar (testler ve kapanış için)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)


class PendingEvents:
    """İşlem içinde biriktirilen, commit sonrası yayınlanacak olaylar"""

    def __init__(self, bus: EventBus) -> None:
        self._bus = bus
        self._queue: list[tuple[str, dict[str, Any]]] = []

    def add(self, name: str, payload: dict[str, Any]) -> None:
        self._queue.append((name, payload))

    def flush(self) -> None:
        queue, self._queue = self._queue, []
        for name, payload in queue:
            self._bus.emit(name, payload)
