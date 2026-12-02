"""Uygulamayla birlikte çalışan arka plan bileşenleri: atık otomasyonu, MQTT köprüsü, periyodik görevler."""

import asyncio
from collections.abc import Awaitable, Callable

from app.core.context import ServiceContext
from app.integrations.mqtt_bridge import MqttBridge
from app.jobs import mark_sla_breaches, predictive_waste_check, start_periodic
from app.modules.waste.service import register_waste_automation


async def start_runtime(ctx: ServiceContext, *, background: bool) -> Callable[[], Awaitable[None]]:
    offs = register_waste_automation(ctx)
    tasks: list[asyncio.Task[None]] = []
    bridge: MqttBridge | None = None
    if background:
        tasks.append(start_periodic("önleyici-atık", 300, lambda: predictive_waste_check(ctx)))
        tasks.append(start_periodic("sla-ihlal", 900, lambda: mark_sla_breaches(ctx)))
        if ctx.settings.mqtt_enabled:
            bridge = MqttBridge(ctx)
            bridge.start()

    async def stop() -> None:
        for off in offs:
            off()
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if bridge:
            await bridge.stop()
        await ctx.events.drain()

    return stop
