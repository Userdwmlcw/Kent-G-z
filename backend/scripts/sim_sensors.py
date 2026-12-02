"""Konteyner sensör ağ geçidi simülatörü.

    uv run python -m scripts.sim_sensors [tur=10] [aralık_sn=3] [--mqtt]

Her turda tüm sensörler için doluluk okuması gönderir: gündüz daha hızlı dolar, ara sıra bir
konteyner boşaltılır. Varsayılan HTTP (`X-Device-Key`); `--mqtt` ile `kentgoz/v1/gateways/GW-ERZ-01/readings`
konusuna yayınlar (sahadaki LoRaWAN/NB-IoT ağ geçitleri genellikle MQTT kullanır)."""

import asyncio
import json
import random
import sys
from datetime import UTC, datetime

import httpx
from sqlalchemy import select

from app.core.config import get_settings
from app.main import build_context
from app.models import WasteContainer
from scripts._common import API, device_key

GATEWAY = "GW-ERZ-01"


async def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    rounds = int(args[0]) if args else 10
    interval = float(args[1]) if len(args) > 1 else 3
    use_mqtt = "--mqtt" in sys.argv
    settings = get_settings()
    ctx = build_context(settings)
    async with ctx.sessions() as s:
        sensors = {c.sensor_id: float(c.fill_percent) for c in (await s.scalars(select(WasteContainer).where(WasteContainer.sensor_id.is_not(None)))).all()}
    await ctx.sessions.kw["bind"].dispose()
    sensors.pop("SNS-1008", None)  # seed'deki çevrimdışı sensör susmaya devam eder
    key = device_key(GATEWAY)
    rng = random.Random()
    for r in range(rounds):
        hour = (datetime.now(UTC).hour + 3) % 24
        factor = 1.3 if 8 <= hour <= 21 else 0.4
        readings = []
        for sid, fill in sensors.items():
            fill = 5 if fill > 90 and rng.random() < 0.15 else min(100, fill + rng.uniform(0.2, 2.2) * factor)
            sensors[sid] = fill
            readings.append(
                {"sensorId": sid, "fillPercent": round(fill, 1), "temperatureC": round(rng.uniform(-9, 2), 1), "batteryPercent": rng.randint(20, 95)}
            )
        body = {"readings": readings, "firmware": "gw-sim-2.1"}
        if use_mqtt:
            import aiomqtt

            async with aiomqtt.Client(settings.mqtt_host, settings.mqtt_port, username=settings.mqtt_username, password=settings.mqtt_password) as client:
                await client.publish(f"{settings.mqtt_topic_prefix}/gateways/{GATEWAY}/readings", json.dumps(body), qos=1)
            print(f"[{r + 1}/{rounds}] MQTT ile {len(readings)} okuma yayınlandı")
        else:
            async with httpx.AsyncClient(timeout=30) as http:
                res = await http.post(f"{API}/iot/containers/readings", json=body, headers={"X-Device-Key": key, "X-Firmware-Version": "gw-sim-2.1"})
                data = res.json()
            if not data.get("success"):
                raise SystemExit(f"Hata: {data.get('error')}")
            d = data["data"]
            print(
                f"[{r + 1}/{rounds}] kabul {d['accepted']} · yeni görev {len(d['tasksOpened'])}"
                + "".join(f"\n   → {t['containerCode']}: {t['trackingCode']} ({t['team'] or 'atamasız'}) — {t['reason']}" for t in d["tasksOpened"])
            )
        if r + 1 < rounds:
            await asyncio.sleep(interval)


if __name__ == "__main__":
    asyncio.run(main())
