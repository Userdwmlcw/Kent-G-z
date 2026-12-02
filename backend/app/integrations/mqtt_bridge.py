"""MQTT köprüsü — sahadaki donanımın (LoRaWAN/NB-IoT ağ geçitleri, drone yer istasyonları) yerel
protokolüyle sistemi bağlar.

Konu ağacı (`MQTT_TOPIC_PREFIX`, vars. `kentgoz/v1`):

    gateways/{ağGeçidiKodu}/readings                      ← konteyner okumaları   (ReadingsIn)
    stations/{istasyonKodu}/drones/{droneKodu}/telemetry  ← konum, pil, yön       (TelemetryIn)
    stations/{istasyonKodu}/drones/{droneKodu}/detections ← görüntü tespitleri    (DetectionsIn)
    stations/{istasyonKodu}/drones/{droneKodu}/missions/{görevId}/complete ← görev bitti
    stations/{istasyonKodu}/drones/{droneKodu}/mission    → planlanan görev (sunucu yayınlar, retained, QoS 1)

Kimlik broker'da doğrulanır: her cihazın MQTT kullanıcı adı kendi kodudur ve ACL yalnızca kendi konu
dalına yazmasına izin verir (`deploy/mosquitto/acl`). Köprü ayrıca cihazın kayıt defterinde etkin
olduğunu kontrol eder; HTTP uçlarıyla aynı Pydantic şemaları ve servisler kullanılır."""

import asyncio
import json
import logging
from typing import Any
from uuid import UUID

import aiomqtt
from pydantic import ValidationError
from sqlalchemy import select

from app.core import events as ev
from app.core.context import ServiceContext
from app.core.errors import AppError
from app.models import Device, Drone, DroneMission
from app.models.enums import DeviceKind
from app.modules.devices.service import touch_device
from app.modules.drones.service import DetectionInput, MissionOut, Telemetry, complete_mission, ingest_detections, record_telemetry
from app.modules.iot.schemas import CompleteIn, DetectionsIn, ReadingsIn, TelemetryIn
from app.modules.waste.service import SensorReading, ingest_readings

log = logging.getLogger("kentgoz.mqtt")


class MqttBridge:
    def __init__(self, ctx: ServiceContext) -> None:
        self.ctx = ctx
        s = ctx.settings
        self.prefix = s.mqtt_topic_prefix.rstrip("/")
        self._client: aiomqtt.Client | None = None
        self._task: asyncio.Task[None] | None = None
        self._off = ctx.events.on(ev.MISSION_PLANNED, self._on_mission_planned)
        self.connected = asyncio.Event()

    # ── yaşam döngüsü ──
    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="mqtt-bridge")

    async def stop(self) -> None:
        self._off()
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _run(self) -> None:
        s = self.ctx.settings
        backoff = 1.0
        while True:
            try:
                async with aiomqtt.Client(
                    hostname=s.mqtt_host,
                    port=s.mqtt_port,
                    username=s.mqtt_username,
                    password=s.mqtt_password,
                    identifier=s.mqtt_client_id,
                    tls_params=aiomqtt.TLSParameters() if s.mqtt_tls else None,
                    keepalive=30,
                ) as client:
                    self._client = client
                    for topic in (
                        "gateways/+/readings",
                        "stations/+/drones/+/telemetry",
                        "stations/+/drones/+/detections",
                        "stations/+/drones/+/missions/+/complete",
                    ):
                        await client.subscribe(f"{self.prefix}/{topic}", qos=1)
                    log.info("MQTT bağlantısı kuruldu: %s:%s", s.mqtt_host, s.mqtt_port)
                    self.connected.set()
                    backoff = 1.0
                    async for message in client.messages:
                        await self.handle(str(message.topic), bytes(message.payload) if message.payload else b"")
            except asyncio.CancelledError:
                raise
            except aiomqtt.MqttError as exc:
                self.connected.clear()
                self._client = None
                log.warning("MQTT bağlantısı yok (%s); %.0f sn sonra tekrar denenecek", exc, backoff)
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2)

    # ── gelen mesajlar ──
    async def handle(self, topic: str, payload: bytes) -> dict[str, Any] | None:
        """Bir MQTT mesajını işler. Testlerden doğrudan da çağrılabilir."""
        parts = topic.removeprefix(f"{self.prefix}/").split("/")
        try:
            data = json.loads(payload or b"{}")
        except json.JSONDecodeError:
            log.warning("Geçersiz JSON: %s", topic)
            return None
        try:
            match parts:
                case ["gateways", code, "readings"]:
                    device = await touch_device(self.ctx, code, {DeviceKind.SENSOR_GATEWAY})
                    if device is None:
                        self._ignored(topic)
                        return None
                    body = ReadingsIn.model_validate(data)
                    items = [SensorReading(r.sensor_id, r.fill_percent, r.temperature_c, r.battery_percent, r.recorded_at) for r in body.readings]
                    return (await ingest_readings(self.ctx, items, device)).model_dump(by_alias=True)
                case ["stations", station, "drones", drone, "telemetry"]:
                    device = await touch_device(self.ctx, station, {DeviceKind.DRONE_STATION})
                    if device is None:
                        self._ignored(topic)
                        return None
                    t = TelemetryIn.model_validate(data)
                    ack = await record_telemetry(
                        self.ctx, drone, Telemetry(t.latitude, t.longitude, t.altitude_m, t.battery_percent, t.heading_deg, t.status), device
                    )
                    return ack.model_dump(by_alias=True)
                case ["stations", station, "drones", drone, "detections"]:
                    device = await touch_device(self.ctx, station, {DeviceKind.DRONE_STATION})
                    if device is None:
                        self._ignored(topic)
                        return None
                    body2 = DetectionsIn.model_validate(data)
                    res = await ingest_detections(self.ctx, drone, [DetectionInput(**d.model_dump(by_alias=False)) for d in body2.detections], device)
                    return res.model_dump(by_alias=True)
                case ["stations", station, "drones", drone, "missions", mission_id, "complete"]:
                    device = await touch_device(self.ctx, station, {DeviceKind.DRONE_STATION})
                    if device is None:
                        self._ignored(topic)
                        return None
                    body3 = CompleteIn.model_validate(data)
                    return (await complete_mission(self.ctx, drone, UUID(mission_id), body3.aborted, device)).model_dump(by_alias=True)
        except ValidationError as exc:
            log.warning("Şemaya uymayan yük (%s): %s", topic, exc.errors()[:3])
        except (AppError, ValueError) as exc:
            log.warning("MQTT mesajı işlenemedi (%s): %s", topic, getattr(exc, "message", exc))
        return None

    def _ignored(self, topic: str) -> None:
        log.warning("Kayıtsız veya devre dışı cihazdan mesaj yok sayıldı: %s", topic)

    # ── giden komutlar ──
    async def _on_mission_planned(self, event: dict[str, Any]) -> None:
        if self._client is None:
            return
        async with self.ctx.sessions() as session:
            row = (
                await session.execute(
                    select(DroneMission, Drone.code, Device.code)
                    .join(Drone, Drone.id == DroneMission.drone_id)
                    .join(Device, Device.id == Drone.station_id)
                    .where(DroneMission.id == UUID(event["missionId"]))
                )
            ).first()
        if row is None:
            return  # drone henüz bir istasyona bağlanmamış; istasyon HTTP ile görevi çeker
        mission, drone_code, station_code = row
        topic = f"{self.prefix}/stations/{station_code}/drones/{drone_code}/mission"
        payload = MissionOut.model_validate(mission).model_dump_json(by_alias=True)
        await self._client.publish(topic, payload, qos=1, retain=True)
        log.info("Görev istasyona iletildi: %s", topic)
