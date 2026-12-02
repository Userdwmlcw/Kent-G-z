"""Drone yer istasyonu simülatörü.

    uv run python -m scripts.sim_drone [DRN-02] [dadaskent|carsi|palandoken] [--mqtt]

Akış: (gerekirse operatör olarak görev planlar) → istasyon sıradaki görevi alır → her rota noktasında
telemetri gönderir → görüntü analizi tespitlerini sentetik hava görüntüsüyle iletir → görevi kapatır.
`--mqtt` ile telemetri ve tespitler `kentgoz/v1/stations/STN-ERZ-01/drones/{kod}/...` konularına yayınlanır."""

import asyncio
import base64
import json
import random
import sys
import uuid
from typing import Any

import httpx

from app.core.config import get_settings
from scripts import seed_data as D
from scripts._common import API, device_key
from scripts.aerial import aerial_image

STATION = "STN-ERZ-01"
FINDINGS = {
    "palandoken": [("SNOW_ACCUMULATION", 0.84), ("ICE", 0.71)],
    "carsi": [("CONTAINER_OVERFLOW", 0.88), ("LITTERING", 0.76)],
    "dadaskent": [("LITTERING", 0.81), ("ILLEGAL_DUMPING", 0.79)],
}


async def call(http: httpx.AsyncClient, method: str, path: str, *, key: str | None = None, token: str | None = None, body: Any = None) -> Any:
    headers = {"X-Device-Key": key} if key else {"Authorization": f"Bearer {token}"}
    r = await http.request(method, f"{API}{path}", json=body, headers=headers)
    data = r.json()
    if not data.get("success"):
        raise SystemExit(f"{path}: {data.get('error')}")
    return data["data"]


async def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    code = args[0] if args else "DRN-02"
    route_key = args[1] if len(args) > 1 else "dadaskent"
    use_mqtt = "--mqtt" in sys.argv
    settings = get_settings()
    route = D.DRONE_ROUTES[route_key]
    key = device_key(STATION)
    async with httpx.AsyncClient(timeout=60) as http:
        mission = (await call(http, "GET", f"/iot/drones/{code}/mission", key=key))["mission"]
        if mission is None:
            login = await http.post(f"{API}/auth/login", json={"email": "operator@kentgoz.test", "password": "KentGoz!2026"})
            token = login.json()["data"]["accessToken"]
            drones = await call(http, "GET", "/drones", token=token)
            drone = next(d for d in drones["items"] if d["code"] == code)
            await call(
                http,
                "POST",
                "/drones/missions",
                token=token,
                body={"droneId": drone["id"], "name": route["name"], "purpose": route["purpose"], "waypoints": route["waypoints"]},
            )
            mission = (await call(http, "GET", f"/iot/drones/{code}/mission", key=key))["mission"]
        print(f"✈️  {code} görevi aldı: {mission['name']}")

        mqtt_client = None
        if use_mqtt:
            import aiomqtt

            mqtt_client = aiomqtt.Client(settings.mqtt_host, settings.mqtt_port, username=settings.mqtt_username, password=settings.mqtt_password)
            await mqtt_client.__aenter__()
        topic = f"{settings.mqtt_topic_prefix}/stations/{STATION}/drones/{code}"
        battery = 95
        for i, wp in enumerate(mission["waypoints"]):
            battery -= random.randint(2, 5)
            tele = {"latitude": wp["latitude"], "longitude": wp["longitude"], "altitudeM": 85, "batteryPercent": battery, "headingDeg": (i * 37) % 360}
            if mqtt_client:
                await mqtt_client.publish(f"{topic}/telemetry", json.dumps(tele), qos=1)
            else:
                await call(http, "POST", f"/iot/drones/{code}/telemetry", key=key, body=tele)
            print(f"   📡 nokta {i + 1}/{len(mission['waypoints'])} · pil %{battery}")
            await asyncio.sleep(1.5)

        detections = []
        for n, (kind, conf) in enumerate(FINDINGS.get(route_key, [])):
            wp = mission["waypoints"][min(len(mission["waypoints"]) - 1, n + 1)]
            img = aerial_image(kind, f"{kind} {conf:.2f}", random.randint(1, 10_000))
            detections.append(
                {
                    "type": kind,
                    "confidence": conf,
                    "latitude": wp["latitude"] + random.uniform(-0.0004, 0.0004),
                    "longitude": wp["longitude"] + random.uniform(-0.0004, 0.0004),
                    "altitudeM": 85,
                    "missionId": mission["id"],
                    "externalId": f"sim-{uuid.uuid4().hex[:12]}",
                    "modelVersion": "kentgoz-yolo-sim-1",
                    "bbox": [0.38, 0.4, 0.25, 0.2],
                    "imageBase64": base64.b64encode(img).decode(),
                }
            )
        if mqtt_client:
            await mqtt_client.publish(f"{topic}/detections", json.dumps({"detections": detections}), qos=1)
            await mqtt_client.publish(f"{topic}/missions/{mission['id']}/complete", "{}", qos=1)
            await mqtt_client.__aexit__(None, None, None)
            print(f"   🎯 {len(detections)} tespit MQTT ile yayınlandı; görev kapatıldı")
        else:
            res = await call(http, "POST", f"/iot/drones/{code}/detections", key=key, body={"detections": detections})
            for d in res["detections"]:
                print(f"   🎯 {d['type']} → {d['status']}{' · ' + d['trackingCode'] if d['trackingCode'] else ''}")
            await call(http, "POST", f"/iot/drones/{code}/missions/{mission['id']}/complete", key=key, body={})
            print("   ✅ görev tamamlandı, drone şarja döndü")


if __name__ == "__main__":
    asyncio.run(main())
