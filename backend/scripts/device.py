"""Cihaz kayıt defteri komut satırı aracı.

    uv run python -m scripts.device list
    uv run python -m scripts.device add GW-ERZ-02 "Palandöken ağ geçidi" SENSOR_GATEWAY
    uv run python -m scripts.device rotate GW-ERZ-02
    uv run python -m scripts.device disable GW-ERZ-02

Anahtar yalnızca oluşturma/döndürme anında bir kez yazdırılır; sunucuda yalnızca özeti tutulur."""

import asyncio
import sys

from sqlalchemy import select

from app.core.config import get_settings
from app.main import build_context
from app.models import Device
from app.models.enums import DeviceKind, DeviceStatus
from app.modules.devices.service import list_devices, register_device, rotate_key, set_status


async def main() -> None:
    ctx = build_context(get_settings())
    cmd, *rest = sys.argv[1:] or ["list"]
    try:
        if cmd == "list":
            for d in await list_devices(ctx):
                print(f"{d.code:14} {d.kind:16} {d.status:9} önek={d.key_prefix} son={d.last_seen_at or '—'} fw={d.firmware_version or '—'}")
        elif cmd == "add":
            code, name, kind = rest
            issued = await register_device(ctx, code, name, DeviceKind(kind))
            print(f"{issued.device.code} kaydedildi.\nANAHTAR (bir kez gösterilir): {issued.api_key}")
        elif cmd in ("rotate", "disable", "enable"):
            async with ctx.sessions() as s:
                device_id = await s.scalar(select(Device.id).where(Device.code == rest[0]))
            if device_id is None:
                raise SystemExit("Cihaz bulunamadı.")
            if cmd == "rotate":
                print(f"YENİ ANAHTAR: {(await rotate_key(ctx, device_id)).api_key}")
            else:
                await set_status(ctx, device_id, DeviceStatus.DISABLED if cmd == "disable" else DeviceStatus.ACTIVE)
                print("Durum güncellendi.")
        else:
            raise SystemExit(__doc__)
    finally:
        await ctx.sessions.kw["bind"].dispose()


if __name__ == "__main__":
    asyncio.run(main())
