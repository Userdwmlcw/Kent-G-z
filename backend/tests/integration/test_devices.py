import asyncio
import base64
import json
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.integrations.mqtt_bridge import MqttBridge
from app.models import Category, ContainerReading, Drone, Issue, Team, WasteContainer
from app.models.enums import CategoryGroup, DetectionStatus, DeviceKind, IssueStatus, ReportChannel
from app.modules.devices.service import register_device
from app.modules.drones.service import DetectionInput, confirm_detection, dismiss_detection, ingest_detections
from app.modules.reports.schemas import CreateReportInput
from app.modules.reports.service import create_or_merge_report
from app.modules.waste.service import SensorReading, ingest_readings, register_waste_automation
from app.modules.work_orders.service import ResolveCommand, StartCommand, assign_and_resolve_work_order
from app.storage.images import IncomingFile
from tests.conftest import BASE_POINT, bearer, jpeg


@pytest.fixture
async def waste(ctx, fx):
    async with ctx.sessions.begin() as s:
        tmz = (await s.execute(select(Category.default_department_id).where(Category.id == fx.category.id))).scalar()
        dept = fx.department
        for code, name, weight in (("WASTE.CONTAINER_FULL", "Dolu konteyner", 5), ("WASTE.LITTERING", "Yol kenarı çöp", 4)):
            s.add(
                Category(code=code, group=CategoryGroup.WASTE, name_tr=name, name_en=name, default_department_id=dept.id, base_weight=weight, dedup_radius_m=15)
            )
        c = WasteContainer(code="K-001", sensor_id="SNS-1", latitude=BASE_POINT[0], longitude=BASE_POINT[1])
        s.add(c)
        s.add(
            WasteContainer(code="K-002", sensor_id="SNS-2", latitude=BASE_POINT[0] + 0.001, longitude=BASE_POINT[1], fill_percent=74, last_reading_at=ctx.now())
        )
        await s.flush()
        assert tmz
        return c.id


def rd(ctx, fill, hours_ago, sensor="SNS-1"):
    return SensorReading(sensor, fill, recorded_at=ctx.now() - timedelta(hours=hours_ago))


async def test_container_fills_and_dispatches_then_empties(ctx, fx, waste):
    offs = register_waste_automation(ctx)
    res = await ingest_readings(ctx, [rd(ctx, 40, 5), rd(ctx, 50, 3)])
    assert res.accepted == 2 and not res.tasks_opened
    res = await ingest_readings(ctx, [rd(ctx, 88, 0)])
    assert len(res.tasks_opened) == 1 and res.tasks_opened[0].team is not None
    async with ctx.sessions() as s:
        c = await s.get(WasteContainer, waste)
        issue = await s.get(Issue, c.active_issue_id)
        assert issue.origin_channel == ReportChannel.IOT_SENSOR and issue.status == IssueStatus.ASSIGNED
        assert "K-002" in issue.description  # aynı tura önerilen yakın konteyner
        team = await s.get(Team, issue.assigned_team_id)
    dup = await ingest_readings(ctx, [rd(ctx, 88, 0), SensorReading("YOK-1", 30)])
    assert dup.duplicates == 1 and dup.unknown_sensors == ["YOK-1"] and not dup.tasks_opened
    # Ekip görevi kapatır → konteyner boşaltılmış sayılır
    assert team is not None
    ctx.now.advance(minutes=40)
    await assign_and_resolve_work_order(ctx, fx.admin, StartCommand(issue.id))
    await assign_and_resolve_work_order(ctx, fx.admin, ResolveCommand(issue.id, "Konteyner boşaltıldı, çevre temizlendi.", [IncomingFile("x.jpg", jpeg())]))
    await ctx.events.drain()
    async with ctx.sessions() as s:
        c = await s.get(WasteContainer, waste)
        assert c.active_issue_id is None and c.fill_percent == 5
        manual = (await s.scalars(select(ContainerReading).where(ContainerReading.container_id == waste, ContainerReading.source == "MANUAL"))).all()
        assert len(manual) == 1
    for off in offs:
        off()


async def test_predictive_dispatch_before_overflow(ctx, fx, waste):
    res = await ingest_readings(ctx, [rd(ctx, 50, 4), rd(ctx, 62, 2), rd(ctx, 74, 0)])
    assert len(res.tasks_opened) == 1 and "önleyici" in res.tasks_opened[0].reason


async def test_littering_next_to_full_container_opens_collection(ctx, fx, waste):
    offs = register_waste_automation(ctx)
    await ingest_readings(ctx, [rd(ctx, 60, 6), rd(ctx, 78, 0)])  # yavaş dolum → görev yok
    async with ctx.sessions() as s:
        litter = await s.scalar(select(Category.id).where(Category.code == "WASTE.LITTERING"))
    await create_or_merge_report(
        ctx,
        fx.citizens[0],
        CreateReportInput(category_id=litter, latitude=BASE_POINT[0] + 0.0001, longitude=BASE_POINT[1], description="Konteyner dolu, çöp yere atılmış"),
    )
    await ctx.events.drain()
    async with ctx.sessions() as s:
        assert (await s.get(WasteContainer, waste)).active_issue_id is not None
    for off in offs:
        off()


@pytest.fixture
async def drone(ctx, fx):
    async with ctx.sessions.begin() as s:
        for code in ("WEATHER.SNOW_ACCUMULATION",):
            assert code
        s.add(
            Category(
                code="ROAD.TRAFFIC_DISRUPTION",
                group=CategoryGroup.ROAD,
                name_tr="Trafik",
                name_en="Traffic",
                default_department_id=fx.department.id,
                base_weight=6,
                dedup_radius_m=150,
            )
        )
        s.add(Drone(code="DRN-T", name="Test", base_latitude=39.93, base_longitude=41.26))


async def test_drone_detections_pending_auto_and_dismiss(ctx, fx, drone):
    img = base64.b64encode(jpeg("#eeeeee")).decode()
    r = await ingest_detections(
        ctx,
        "DRN-T",
        [
            DetectionInput("SNOW_ACCUMULATION", 0.8, *BASE_POINT, image_base64=img, external_id="det-1"),
            DetectionInput("SNOW_ACCUMULATION", 0.8, 41.0, 29.0),
            DetectionInput("TRAFFIC_CONGESTION", 0.97, BASE_POINT[0] + 0.01, BASE_POINT[1]),
        ],
    )
    assert r.accepted == 2 and r.rejected[0].reason.startswith("Konum")
    pending = next(d for d in r.detections if d.status == DetectionStatus.PENDING_REVIEW)
    auto = next(d for d in r.detections if d.status == DetectionStatus.CONFIRMED)
    assert auto.tracking_code
    again = await ingest_detections(ctx, "DRN-T", [DetectionInput("SNOW_ACCUMULATION", 0.8, *BASE_POINT, external_id="det-1")])
    assert again.duplicates == 1 and again.accepted == 0
    confirmed = await confirm_detection(ctx, fx.operator, pending.id)
    async with ctx.sessions() as s:
        issue = await s.get(Issue, confirmed.report.issue.id)
        assert issue.origin_channel == ReportChannel.DRONE and issue.mobility_impact is not None
    d2 = await ingest_detections(ctx, "DRN-T", [DetectionInput("SNOW_ACCUMULATION", 0.5, *BASE_POINT)])
    res = await dismiss_detection(ctx, fx.operator, d2.detections[0].id, "gölge")
    assert res["status"] == DetectionStatus.DISMISSED


async def test_device_http_auth_scoping_and_pending_image_access(client, ctx, fx, waste, drone):
    gw = await register_device(ctx, "GW-T", "Ağ geçidi", DeviceKind.SENSOR_GATEWAY)
    st = await register_device(ctx, "STN-T", "İstasyon", DeviceKind.DRONE_STATION)
    payload = {"readings": [{"sensorId": "SNS-1", "fillPercent": 40}]}
    assert (await client.post("/api/v1/iot/containers/readings", json=payload, headers={"x-device-key": "yanlis"})).status_code == 401
    assert (await client.post("/api/v1/iot/containers/readings", json=payload, headers={"x-device-key": st.api_key})).status_code == 403
    ok = await client.post("/api/v1/iot/containers/readings", json=payload, headers={"x-device-key": gw.api_key, "x-firmware-version": "1.4.2"})
    assert ok.status_code == 200 and ok.json()["data"]["accepted"] == 1
    # Sensör artık GW-T'ye bağlı; başka ağ geçidi onun adına veri gönderemez
    gw2 = await register_device(ctx, "GW-T2", "Ağ geçidi 2", DeviceKind.SENSOR_GATEWAY)
    foreign = await client.post("/api/v1/iot/containers/readings", json=payload, headers={"x-device-key": gw2.api_key})
    assert foreign.json()["data"]["foreignSensors"] == ["SNS-1"]
    tele = await client.post(
        "/api/v1/iot/drones/DRN-T/telemetry", json={"latitude": 39.9, "longitude": 41.27, "batteryPercent": 80}, headers={"x-device-key": st.api_key}
    )
    assert tele.status_code == 200
    det = await client.post(
        "/api/v1/iot/drones/DRN-T/detections",
        json={
            "detections": [
                {
                    "type": "SNOW_ACCUMULATION",
                    "confidence": 0.7,
                    "latitude": BASE_POINT[0],
                    "longitude": BASE_POINT[1],
                    "imageBase64": base64.b64encode(jpeg()).decode(),
                }
            ]
        },
        headers={"x-device-key": st.api_key},
    )
    assert det.status_code == 200
    lst = await client.get("/api/v1/drones/detections", headers=bearer(ctx, fx.operator))
    url = lst.json()["data"]["items"][0]["imageUrl"]
    assert (await client.get(url, headers=bearer(ctx, fx.operator))).headers["content-type"] == "image/webp"
    assert (await client.get(url, headers=bearer(ctx, fx.citizens[0]))).status_code == 404
    # Anahtar döndürülünce eskisi geçersiz olur
    rot = await client.post(f"/api/v1/devices/{gw.device.id}/rotate-key", headers=bearer(ctx, fx.admin))
    assert rot.status_code == 200
    assert (await client.post("/api/v1/iot/containers/readings", json=payload, headers={"x-device-key": gw.api_key})).status_code == 401


async def test_mqtt_bridge_routes_messages_to_services(ctx, fx, waste, drone):
    await register_device(ctx, "GW-M", "MQTT ağ geçidi", DeviceKind.SENSOR_GATEWAY)
    await register_device(ctx, "STN-M", "MQTT istasyonu", DeviceKind.DRONE_STATION)
    bridge = MqttBridge(ctx)
    r = await bridge.handle("kentgoz/v1/gateways/GW-M/readings", json.dumps({"readings": [{"sensorId": "SNS-1", "fillPercent": 33}]}).encode())
    assert r and r["accepted"] == 1
    assert await bridge.handle("kentgoz/v1/gateways/BILINMEYEN/readings", b'{"readings":[{"sensorId":"SNS-1","fillPercent":1}]}') is None
    t = await bridge.handle("kentgoz/v1/stations/STN-M/drones/DRN-T/telemetry", json.dumps({"latitude": 39.91, "longitude": 41.27, "headingDeg": 90}).encode())
    assert t and t["status"] == "IN_FLIGHT"
    assert await bridge.handle("kentgoz/v1/stations/STN-M/drones/DRN-T/telemetry", b'{"latitude": 999}') is None
    await bridge.stop()


async def test_sse_stream_delivers_domain_events(ctx, fx):
    from starlette.requests import Request

    from app.core import events as ev
    from app.modules.events.router import stream

    scope = {"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b""}

    async def receive():
        await asyncio.sleep(3600)

    resp = await stream(Request(scope, receive), ctx, fx.operator)
    it = resp.body_iterator
    assert (await anext(it)).startswith("retry")
    ctx.events.emit(ev.ISSUE_CREATED, {"issueId": "x", "trackingCode": "KG-26-ABCDEFGH"})
    chunk = await asyncio.wait_for(anext(it), 2)
    assert "event: issue.created" in chunk and "KG-26-ABCDEFGH" in chunk
    await it.aclose()
