"""Periyodik arka plan görevleri.

 - Önleyici atık kontrolü: yeni okuma gelmese de tahmini dolma zamanı yaklaşan konteynerler için görev açar.
 - SLA ihlal işaretleme: çözüm süresi geçen açık işler `sla_breached` olur (rapor ve sıralamalar için).

Tek API süreci için asyncio döngüsü yeterlidir; yatay ölçeklemede bu görevler tek bir çalışana
(ör. ayrı `worker` konteyneri) taşınmalıdır."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import timedelta

from sqlalchemy import select, update

from app.core.context import ServiceContext
from app.models import Issue, WasteContainer
from app.modules.issues.status import OPEN_STATUSES
from app.modules.waste.service import evaluate_container

log = logging.getLogger("kentgoz.jobs")


async def predictive_waste_check(ctx: ServiceContext) -> int:
    now = ctx.now()
    horizon = now + timedelta(hours=ctx.settings.predictive_dispatch_hours)
    async with ctx.sessions() as session:
        ids = (
            await session.scalars(
                select(WasteContainer.id).where(
                    WasteContainer.is_active.is_(True),
                    WasteContainer.active_issue_id.is_(None),
                    WasteContainer.predicted_full_at <= horizon,
                    WasteContainer.last_reading_at >= now - timedelta(hours=ctx.settings.sensor_offline_hours),
                )
            )
        ).all()
    opened = 0
    for cid in ids:
        if await evaluate_container(ctx, cid):
            opened += 1
    return opened


async def mark_sla_breaches(ctx: ServiceContext) -> int:
    async with ctx.sessions.begin() as session:
        result = await session.execute(
            update(Issue).where(Issue.status.in_(OPEN_STATUSES), Issue.sla_breached.is_(False), Issue.sla_resolve_due < ctx.now()).values(sla_breached=True)
        )
        return int(result.rowcount or 0)  # type: ignore[attr-defined]


def start_periodic(name: str, every_s: float, fn: Callable[[], Awaitable[int]]) -> asyncio.Task[None]:
    async def loop() -> None:
        await asyncio.sleep(5)
        while True:
            try:
                n = await fn()
                if n:
                    log.info("%s: %d kayıt işlendi", name, n)
            except Exception:
                log.exception("%s görevi hata verdi", name)
            await asyncio.sleep(every_s)

    return asyncio.create_task(loop(), name=name)
