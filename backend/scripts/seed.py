"""KentGöz — Erzurum pilot başlangıç verisi.

Çalıştırma:  uv run python -m scripts.seed

Oluşturulanlar:
 - 3 ilçe, 15 mahalle, 10 kritik tesis (yaklaşık gerçek koordinatlar)
 - 8 birim, 15 saha ekibi, 24 kategori + SLA politikaları
 - Yönetici, operatör, analist, birim yöneticileri, saha personeli, 30 vatandaş
 - Son 120 güne yayılmış ~230 sorun: senaryolu kümeler (tekrarlayan su baskını, geciken aydınlatma,
   sık taşan konteynerler, yol kenarı kirlilik…) + kent geneline dağılmış arka plan
 - Günlük hava gözlemleri, yoğun yağış uyarıları ve şu an aktif bir don uyarısı
 - 12 simülasyon kamerası, 37 akıllı konteyner (48 saatlik okuma), 3 drone ve görüntülü tespitler
 - Kayıtlı cihazlar: 1 sensör ağ geçidi + 1 drone istasyonu (anahtarlar `.device-keys.json`)

Rastgelelik sabit tohumla üretilir; aynı gün içinde her çalıştırma aynı deseni verir."""

import asyncio
import json
import math
import random
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import func, insert, select, text

from app.core.config import get_settings
from app.core.security import hash_password
from app.geo import LatLng, destination_point, h3_indexes, haversine_m
from app.main import build_context
from app.models import (
    Assignment,
    Camera,
    CameraObservation,
    Category,
    ContainerReading,
    CriticalFacility,
    Department,
    District,
    Drone,
    DroneDetection,
    DroneMission,
    Issue,
    IssueStatusHistory,
    IssueSupport,
    Neighbourhood,
    Notification,
    Report,
    SlaPolicy,
    Team,
    TeamMember,
    User,
    WasteContainer,
    WeatherAlert,
    WeatherObservation,
)
from app.models._types import new_id
from app.models.enums import (
    AlertSeverity,
    CameraCondition,
    CategoryGroup,
    DeviceKind,
    DroneStatus,
    IssueStatus,
    LocationSource,
    MissionStatus,
    MobilityImpact,
    NotificationType,
    Priority,
    ReportChannel,
    ResolutionAction,
    UserRole,
    WeatherAlertType,
)
from app.modules.devices.service import register_device, system_actor
from app.modules.drones.service import confirm_detection
from app.modules.issues.priority import PriorityInput, compute_priority
from app.modules.issues.sla import DEFAULT_SLA, SlaMinutes, sla_due_dates
from app.modules.issues.tracking import generate_tracking_code
from app.modules.triage.classifier import TriageCategory, triage
from app.modules.waste.service import SensorReading, ingest_readings
from app.storage.images import IncomingFile, store_photos
from scripts import seed_data as D
from scripts.aerial import aerial_image

DEMO_PASSWORD = "KentGoz!2026"
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
BACKGROUND_ISSUES = 140
HISTORY_DAYS = 120
KEYS_FILE = Path(__file__).resolve().parent.parent / ".device-keys.json"

rnd = random.Random(2026)
NOW = datetime.now(UTC)


def rand_int(a: int, b: int) -> int:
    return rnd.randint(a, b)


def rand_between(a: float, b: float) -> float:
    return a + rnd.random() * (b - a)


def gaussian() -> float:
    return rnd.gauss(0, 1)


def jitter(center: dict[str, float] | LatLng, spread_m: float) -> LatLng:
    c = center if isinstance(center, LatLng) else LatLng(center["latitude"], center["longitude"])
    return destination_point(c, rnd.random() * 360, min(spread_m * 2, abs(gaussian()) * spread_m * 0.7))


def ll(o: dict[str, Any] | LatLng) -> LatLng:
    return o if isinstance(o, LatLng) else LatLng(o["latitude"], o["longitude"])


def weighted_pick(items: list[Any], weight: Any) -> Any:
    return rnd.choices(items, weights=[weight(i) for i in items], k=1)[0]


def local_time(days_ago: float, local_hour: float) -> datetime:
    """Erzurum yerel saatine (UTC+3) göre "kaç gün önce, saat kaçta" """
    local_midnight = (NOW + 3 * HOUR).replace(hour=0, minute=0, second=0, microsecond=0)
    t = local_midnight - days_ago * DAY + local_hour * HOUR - 3 * HOUR
    return NOW - timedelta(minutes=rand_int(20, 90)) if t > NOW - timedelta(minutes=20) else t


def erzurum_mean_temperature(d: datetime) -> float:
    monthly = [-8.6, -7.1, -1.5, 5.6, 10.5, 15.0, 19.6, 19.4, 14.6, 8.1, 1.2, -5.2]
    m = d.month - 1
    frac = (d.day - 1) / 30
    return monthly[m] * (1 - frac) + monthly[(m + 1) % 12] * frac


def nearest(items: list[dict[str, Any]], p: LatLng) -> dict[str, Any]:
    return min(items, key=lambda i: haversine_m(ll(i), p))


def resolution_note_for(c: dict[str, Any]) -> str:
    code, group = c["code"], c["group"]
    if group == "WEATHER":
        if "ROOF" in code or "ICICLE" in code:
            return "Alan şeritle kapatıldı, saçak buzları ve çatıdaki kar kütlesi merdivenli araçla indirildi."
        if "SNOW" in code or "ICE" in code:
            return "Yol küreme aracıyla açıldı, tuzlama yapıldı; yaya geçitlerine kum serpildi."
        return "Bölgeye müdahale edildi; tahliye çalışması tamamlandı."
    return {
        "INFRASTRUCTURE": "Arızalı hat bölümü değiştirildi, hat basınç testi yapıldı.",
        "WASTE": "Alan temizlendi, konteyner boşaltılıp dezenfekte edildi.",
        "ROAD": "Bozulan bölüm kesilerek sıcak asfalt ile yamandı.",
        "LIGHTING": "Armatür ve sigorta değiştirildi, aydınlatma test edildi.",
        "PARKS": "Hasarlı ekipman sökülüp yenisiyle değiştirildi.",
    }.get(group, "Gerekli müdahale yapıldı.")


def actions_for(c: dict[str, Any]) -> list[ResolutionAction]:
    code = c["code"]
    if "ROOF" in code or "ICICLE" in code:
        return [ResolutionAction.SAFETY_CORDON, ResolutionAction.ICICLE_REMOVAL, ResolutionAction.ROOF_SNOW_REMOVAL]
    if "ICE" in code:
        return [ResolutionAction.SALTING, ResolutionAction.GRITTING]
    return [ResolutionAction.SNOW_PLOWING, ResolutionAction.SALTING, *([ResolutionAction.SNOW_HAULING] if rnd.random() < 0.4 else [])]


def sla_for(c: dict[str, Any], p: Priority) -> SlaMinutes:
    """Meteorolojik olaylarda SLA süreleri yarıya iner (acil müdahale)"""
    base = DEFAULT_SLA[p]
    f = 0.5 if c["group"] == "WEATHER" else 1
    return SlaMinutes(round(base.response_minutes * f), round(base.resolve_minutes * f))


@dataclass
class Planned:
    id: UUID
    tracking_code: str
    resolved_at: datetime | None
    recurrence_index: int
    point: LatLng


class IssueBuilder:
    """Gerçekçi yaşam döngüsü üreten sorun planlayıcı (bildirim, destek, tarihçe, atama, bildirim)"""

    def __init__(self, deps: dict[str, Any]) -> None:
        self.d = deps
        self.issues: list[dict[str, Any]] = []
        self.reports: list[dict[str, Any]] = []
        self.supports: list[dict[str, Any]] = []
        self.history: list[dict[str, Any]] = []
        self.assignments: list[dict[str, Any]] = []
        self.notifications: list[dict[str, Any]] = []

    def plan(
        self,
        category: dict[str, Any],
        point: LatLng,
        reported_at: datetime,
        delay_factor: float,
        reports_range: list[int],
        recurrence_of: Planned | None,
        must_resolve_before: datetime | None,
        description: str | None,
        reject_chance: float = 0.0,
        force_open: bool = False,
    ) -> Planned:
        s = self.d["settings"]
        issue_id = new_id()
        tracking = generate_tracking_code(reported_at)
        hood = nearest(self.d["neighbourhoods"], point)
        near_facility = any(haversine_m(ll(f), point) <= s.critical_facility_radius_m for f in D.CRITICAL_FACILITIES)
        alert = self.d["alert_at"](reported_at) if category["isWeatherSensitive"] else None
        if recurrence_of and recurrence_of.resolved_at and reported_at - recurrence_of.resolved_at <= timedelta(days=s.recurrence_window_days):
            rec = recurrence_of
        else:
            rec = None
        rec_index = rec.recurrence_index + 1 if rec else 0

        report_count = rand_int(*reports_range)
        reporters = rnd.sample(self.d["citizen_ids"], report_count)
        urgencies = [rand_int(2, 3) if category["baseWeight"] >= 8 else rand_int(1, 3) for _ in reporters]
        others = [c for c in self.d["citizen_ids"] if c not in reporters]
        supporters = rnd.sample(others, rand_int(0, min(6, report_count * 2)))

        winter = bool(category.get("winterOps"))
        mobility = (
            rnd.choice(
                [
                    MobilityImpact.SLOWED,
                    MobilityImpact.PEDESTRIAN_DIFFICULT,
                    MobilityImpact.VEHICLE_DIFFICULT,
                    MobilityImpact.VEHICLE_DIFFICULT,
                    MobilityImpact.BLOCKED,
                ]
            )
            if winter and "ROOF" not in category["code"] and "ICICLE" not in category["code"]
            else None
        )
        near_cam = next((c for c in self.d["cameras"] if haversine_m(ll(c), point) <= 300), None)
        from_camera = near_cam is not None and category["group"] == "WEATHER" and rnd.random() < 0.45
        if from_camera:
            reporters[0] = self.d["operator_id"]

        pool = D.DESCRIPTIONS.get(category["code"], [])
        texts = [
            (rnd.choice(pool) if pool and rnd.random() < 0.85 else description) if i == 0 else (rnd.choice(pool) if pool and rnd.random() < 0.4 else None)
            for i in range(len(reporters))
        ]
        tri = [triage(t, TriageCategory(category["code"], category["baseWeight"], winter)) for t in texts]
        urgency_score = max(t.score for t in tri)
        pr = compute_priority(
            PriorityInput(
                category_base_weight=category["baseWeight"],
                report_count=report_count,
                support_count=len(supporters),
                average_citizen_urgency=sum(urgencies) / len(urgencies),
                near_critical_facility=near_facility,
                weather_alert_severity=alert["severity"] if alert else None,
                recurrence_index=rec_index,
                mobility_impact=mobility,
                urgency_score=urgency_score,
            )
        )
        policy = sla_for(category, pr.priority)
        resp_due, resolve_due = sla_due_dates(reported_at, policy)

        # Çözüm süresi: medyanı SLA'nın ~%55'i olan log-normal dağılım × senaryo gecikme katsayısı
        duration = timedelta(minutes=policy.resolve_minutes) * delay_factor * math.exp(math.log(0.55) + 0.6 * gaussian())
        resolved_at: datetime | None = reported_at + max(timedelta(minutes=45), duration)
        if must_resolve_before and resolved_at >= must_resolve_before:
            resolved_at = max(reported_at + HOUR, must_resolve_before - rand_int(6, 30) * HOUR)
        if resolved_at > NOW or force_open:
            resolved_at = None

        rejected = rnd.random() < reject_chance
        team = self._pick_team(category["department"], hood["district"])
        agent = rnd.choice(self.d["team_agents"][team["id"]])
        lifetime = (resolved_at or NOW) - reported_at
        verified = assigned = started = closed = None
        age_h = (NOW - reported_at) / HOUR
        if rejected:
            status, resolved_at = IssueStatus.REJECTED, None
        elif resolved_at:
            verified, assigned, started = reported_at + lifetime * 0.05, reported_at + lifetime * 0.12, reported_at + lifetime * 0.3
            close_at = resolved_at + 3 * DAY
            status, closed = (IssueStatus.CLOSED, close_at) if close_at < NOW else (IssueStatus.RESOLVED, None)
        elif age_h < 3:
            status = IssueStatus.NEW
        elif age_h < 10:
            status, verified = IssueStatus.VERIFIED, reported_at + timedelta(minutes=rand_int(20, 120))
        else:
            verified = reported_at + timedelta(minutes=rand_int(20, 120))
            assigned = verified + timedelta(minutes=rand_int(10, 240))
            if rnd.random() < 0.55:
                status = IssueStatus.IN_PROGRESS
                started = min(assigned + rand_int(1, 10) * HOUR, NOW - timedelta(minutes=30))
            else:
                status = IssueStatus.ASSIGNED
        is_open = resolved_at is None and not rejected
        breached = resolved_at > resolve_due if resolved_at else (is_open and resolve_due < NOW)
        h3i = h3_indexes(point)
        cat_id = self.d["category_ids"][category["code"]]
        self.issues.append(
            {
                "id": issue_id,
                "tracking_code": tracking,
                "category_id": cat_id,
                "status": status,
                "priority": pr.priority,
                "priority_score": Decimal(str(pr.score)),
                "title": f"{category['nameTr']} — {hood['name']}",
                "description": description,
                "latitude": point.latitude,
                "longitude": point.longitude,
                "h3_r7": h3i.r7,
                "h3_r9": h3i.r9,
                "h3_r10": h3i.r10,
                "neighbourhood_id": hood["id"],
                "department_id": self.d["department_ids"][category["department"]],
                "assigned_team_id": team["id"] if assigned else None,
                "report_count": report_count,
                "support_count": len(supporters),
                "recurrence_of_id": rec.id if rec else None,
                "recurrence_index": rec_index,
                "weather_alert_id": alert["id"] if alert else None,
                "near_critical_facility": near_facility,
                "resolution_note": resolution_note_for(category) if resolved_at else None,
                "resolution_actions": actions_for(category) if resolved_at and winter else [],
                "mobility_impact": mobility,
                "urgency_score": urgency_score,
                "origin_channel": ReportChannel.CAMERA if from_camera else ReportChannel.WEB,
                "resolved_by_id": agent if resolved_at else None,
                "first_reported_at": reported_at,
                "last_reported_at": reported_at,
                "verified_at": verified,
                "assigned_at": assigned,
                "started_at": started,
                "resolved_at": resolved_at,
                "closed_at": closed,
                "sla_response_due": resp_due,
                "sla_resolve_due": resolve_due,
                "sla_breached": breached,
                "created_at": reported_at,
            }
        )
        window_end = min(resolved_at or NOW, reported_at + 3 * DAY)
        last = reported_at
        for i, reporter in enumerate(reporters):
            created = reported_at if i == 0 else reported_at + (max(window_end, reported_at + timedelta(minutes=1)) - reported_at) * rnd.random()
            last = max(last, created)
            rp = point if i == 0 else jitter(point, min(20, category["dedupRadiusM"] / 3))
            self.reports.append(
                {
                    "id": new_id(),
                    "issue_id": issue_id,
                    "reporter_id": reporter,
                    "is_anonymous": rnd.random() < 0.1,
                    "category_id": cat_id,
                    "description": texts[i],
                    "ai_urgency": tri[i].score,
                    "ai_signals": {"signals": [{"label": x.label, "kind": x.kind, "points": x.points} for x in tri[i].signals]},
                    "latitude": rp.latitude,
                    "longitude": rp.longitude,
                    "location_accuracy_m": round(rand_between(4, 35), 1),
                    "location_source": LocationSource.GPS if rnd.random() < 0.7 else LocationSource.MAP_PICK,
                    "citizen_urgency": urgencies[i],
                    "channel": ReportChannel.CAMERA if i == 0 and from_camera else (ReportChannel.OPERATOR_PHONE if rnd.random() < 0.08 else ReportChannel.WEB),
                    "camera_id": near_cam["id"] if i == 0 and from_camera and near_cam else None,
                    "mobility_impact": mobility,
                    "was_merged": i > 0,
                    "merge_distance_m": round(haversine_m(point, rp), 1) if i > 0 else None,
                    "created_at": created,
                }
            )
        self.issues[-1]["last_reported_at"] = last
        for uid in supporters:
            self.supports.append({"issue_id": issue_id, "user_id": uid, "created_at": reported_at + (window_end - reported_at) * rnd.random()})

        op = self.d["operator_id"]

        def push(frm: IssueStatus | None, to: IssueStatus, at: datetime, by: UUID, note: str | None = None) -> None:
            self.history.append({"id": new_id(), "issue_id": issue_id, "from_status": frm, "to_status": to, "changed_by": by, "created_at": at, "note": note})

        push(None, IssueStatus.NEW, reported_at, reporters[0])
        if rejected:
            push(IssueStatus.NEW, IssueStatus.REJECTED, reported_at + 2 * HOUR, op, "Mükerrer / asılsız bildirim.")
        if verified:
            push(IssueStatus.NEW, IssueStatus.VERIFIED, verified, op)
        if assigned:
            push(IssueStatus.VERIFIED, IssueStatus.ASSIGNED, assigned, op, f"{team['name']} ekibine atandı.")
            self.assignments.append({"id": new_id(), "issue_id": issue_id, "team_id": team["id"], "assigned_by_id": op, "assigned_at": assigned})
        if started:
            push(IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, started, agent)
        if resolved_at:
            push(IssueStatus.IN_PROGRESS, IssueStatus.RESOLVED, resolved_at, agent, resolution_note_for(category))
            if NOW - resolved_at < 10 * DAY:
                for uid in dict.fromkeys(reporters + supporters):
                    self.notifications.append(
                        {
                            "id": new_id(),
                            "user_id": uid,
                            "type": NotificationType.ISSUE_RESOLVED,
                            "title": "Bildirdiğiniz sorun çözüldü",
                            "body": f"{tracking} numaralı bildiriminiz çözüldü.",
                            "payload": {"issueId": str(issue_id), "trackingCode": tracking},
                            "created_at": resolved_at,
                        }
                    )
        if closed:
            push(IssueStatus.RESOLVED, IssueStatus.CLOSED, closed, op, "Vatandaş itirazı olmadan kapatıldı.")
        return Planned(issue_id, tracking, resolved_at, rec_index, point)

    def _pick_team(self, department: str, district: str) -> dict[str, Any]:
        cands = [t for t in self.d["teams"] if t["department"] == department]
        local = [t for t in cands if t["district"] == district]
        return rnd.choice(local or cands)

    async def persist(self, session: Any) -> None:
        for model, rows in (
            (Issue, self.issues),
            (Report, self.reports),
            (IssueStatusHistory, self.history),
            (Assignment, self.assignments),
            (Notification, self.notifications),
        ):
            for i in range(0, len(rows), 500):
                await session.execute(insert(model), rows[i : i + 500])
        seen: set[tuple[UUID, UUID]] = set()
        supports = [s for s in self.supports if (s["issue_id"], s["user_id"]) not in seen and not seen.add((s["issue_id"], s["user_id"]))]  # type: ignore[func-returns-value]
        if supports:
            await session.execute(insert(IssueSupport), supports)


async def truncate_all(session: Any) -> None:
    tables = (
        (await session.execute(text("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('alembic_version','spatial_ref_sys')")))
        .scalars()
        .all()
    )
    if tables:
        await session.execute(text(f"TRUNCATE TABLE {', '.join(f'public.{t}' for t in tables)} RESTART IDENTITY CASCADE"))


async def main() -> None:
    settings = get_settings()
    if settings.is_production:
        raise SystemExit("Seed üretim ortamında çalıştırılamaz.")
    ctx = build_context(settings)
    print("🧹 Tablolar temizleniyor...")
    async with ctx.sessions.begin() as session:
        await truncate_all(session)

    async with ctx.sessions.begin() as s:
        # Coğrafya
        district_ids = {}
        for d in D.DISTRICTS:
            row = District(code=d["code"], name=d["name"])
            s.add(row)
            await s.flush()
            district_ids[d["code"]] = row.id
        hoods = [{**n, "id": new_id()} for n in D.NEIGHBOURHOODS]
        await s.execute(
            insert(Neighbourhood),
            [
                {
                    "id": n["id"],
                    "district_id": district_ids[n["district"]],
                    "name": n["name"],
                    "latitude": n["latitude"],
                    "longitude": n["longitude"],
                    "population": n["population"],
                }
                for n in hoods
            ],
        )
        await s.execute(insert(CriticalFacility), [{**f, "id": new_id()} for f in D.CRITICAL_FACILITIES])

        # Organizasyon
        department_ids = {}
        for d in D.DEPARTMENTS:
            row = Department(code=d["code"], name=d["name"], email=d["email"])
            s.add(row)
            await s.flush()
            department_ids[d["code"]] = row.id
        category_ids = {}
        for c in D.CATEGORIES:
            row = Category(
                code=c["code"],
                group=CategoryGroup(c["group"]),
                name_tr=c["nameTr"],
                name_en=c["nameEn"],
                icon=c["icon"],
                color=c["color"],
                default_department_id=department_ids[c["department"]],
                base_weight=c["baseWeight"],
                dedup_radius_m=c["dedupRadiusM"],
                merge_enabled=c["group"] in D.MERGE_ENABLED_GROUPS,
                is_weather_sensitive=c["isWeatherSensitive"],
                winter_ops=bool(c.get("winterOps")),
            )
            s.add(row)
            await s.flush()
            category_ids[c["code"]] = row.id
        await s.execute(
            insert(SlaPolicy),
            [
                {
                    "id": new_id(),
                    "category_id": category_ids[c["code"]],
                    "priority": p,
                    "response_minutes": sla_for(c, p).response_minutes,
                    "resolve_minutes": sla_for(c, p).resolve_minutes,
                }
                for c in D.CATEGORIES
                for p in Priority
            ],
        )

        print("👥 Kullanıcılar oluşturuluyor...")
        pw = hash_password(DEMO_PASSWORD)
        verified_at = NOW - 200 * DAY
        users: list[dict[str, Any]] = []
        name_index = 0

        def add_user(email: str, role: UserRole, department_id: UUID | None = None) -> UUID:
            nonlocal name_index
            uid = new_id()
            full = f"{D.FIRST_NAMES[name_index % len(D.FIRST_NAMES)]} {D.LAST_NAMES[(name_index * 7) % len(D.LAST_NAMES)]}"
            name_index += 1
            users.append(
                {
                    "id": uid,
                    "email": email,
                    "password_hash": pw,
                    "full_name": full,
                    "role": role,
                    "department_id": department_id,
                    "email_verified_at": verified_at,
                    "kvkk_consent_at": verified_at,
                }
            )
            return uid

        add_user("admin@kentgoz.test", UserRole.ADMIN)
        operator_id = add_user("operator@kentgoz.test", UserRole.OPERATOR)
        add_user("operator2@kentgoz.test", UserRole.OPERATOR)
        add_user("analist@kentgoz.test", UserRole.ANALYST)
        for d in D.DEPARTMENTS:
            add_user(f"mudur.{d['code'].lower()}@kentgoz.test", UserRole.DEPT_MANAGER, department_ids[d["code"]])
        teams = [{**t, "id": new_id(), "index": i} for i, t in enumerate(D.TEAMS)]
        members, team_agents = [], {}
        for t in teams:
            agents = [add_user(f"saha{t['index'] + 1}.{n}@kentgoz.test", UserRole.FIELD_AGENT, department_ids[t["department"]]) for n in (1, 2)]
            team_agents[t["id"]] = agents
            members += [{"team_id": t["id"], "user_id": a, "is_lead": i == 0} for i, a in enumerate(agents)]
        citizen_ids = [add_user(f"vatandas{i + 1}@kentgoz.test", UserRole.CITIZEN) for i in range(30)]
        await s.execute(insert(User), users)
        team_rows = []
        for t in teams:
            depot, field = D.DEPOTS.get(t["department"]), D.FIELD_POSITIONS.get(t["name"])
            team_rows.append(
                {
                    "id": t["id"],
                    "department_id": department_ids[t["department"]],
                    "name": t["name"],
                    "district_id": district_ids[t["district"]] if t["district"] else None,
                    "vehicle_code": t["vehicleCode"],
                    "base_latitude": depot["latitude"] if depot else None,
                    "base_longitude": depot["longitude"] if depot else None,
                    "duty_status": field["status"] if field else "OFF_DUTY",
                    "duty_changed_at": NOW - 2 * HOUR if field else None,
                    "last_latitude": field["latitude"] if field else None,
                    "last_longitude": field["longitude"] if field else None,
                    "last_location_accuracy_m": 12 if field else None,
                    "last_location_at": NOW - timedelta(minutes=rand_int(1, 6)) if field else None,
                }
            )
        await s.execute(insert(Team), team_rows)
        await s.execute(insert(TeamMember), members)

        print("🌦️  Hava gözlemleri ve uyarılar...")
        rain_days = set(D.HEAVY_RAIN_DAYS_AGO)
        obs = []
        for days_ago in range(HISTORY_DAYS, -1, -1):
            day = local_time(days_ago, 12)
            temp = erzurum_mean_temperature(day) + gaussian() * 2.5
            heavy = days_ago in rain_days
            precip = rand_between(22, 38) if heavy else (rand_between(0.2, 6) if rnd.random() < 0.3 else 0)
            obs.append(
                {
                    "id": new_id(),
                    "observed_at": day,
                    "temperature_c": round(temp, 1),
                    "precipitation_mm": round(precip, 1),
                    "snowfall_cm": round(precip * 0.9, 1) if temp < 0 and precip > 0 else 0,
                    "wind_speed_kmh": round(rand_between(5, 45 if heavy else 25), 1),
                    "wind_gust_kmh": round(rand_between(15, 75 if heavy else 40), 1),
                    "weather_code": 65 if heavy else (73 if temp < 0 else 61) if precip > 0 else 1,
                    "source": "open-meteo",
                }
            )
        await s.execute(insert(WeatherObservation), obs)
        alerts = []
        for days_ago in D.HEAVY_RAIN_DAYS_AGO:
            start = local_time(days_ago, 5)
            alerts.append(
                {
                    "id": new_id(),
                    "severity": AlertSeverity.ORANGE,
                    "starts_at": start,
                    "ends_at": start + 19 * HOUR,
                    "type": WeatherAlertType.HEAVY_RAIN,
                    "title": "Kuvvetli sağanak yağış uyarısı",
                    "rule_snapshot": {"rule": "precipitation_mm_24h >= 20"},
                }
            )
        alerts.append(
            {
                "id": new_id(),
                "severity": AlertSeverity.YELLOW,
                "starts_at": NOW - 3 * DAY,
                "ends_at": NOW + 2 * DAY,
                "type": WeatherAlertType.FROST,
                "title": "Zirai don ve buzlanma uyarısı",
                "rule_snapshot": {"rule": "min_temperature_c <= -5"},
            }
        )
        await s.execute(insert(WeatherAlert), alerts)

        def alert_at(t: datetime) -> dict[str, Any] | None:
            return next((a for a in alerts if a["starts_at"] <= t <= a["ends_at"]), None)

        print("📹 Kameralar...")
        profile_condition = {
            "clear": CameraCondition.CLEAR,
            "clear_traffic": CameraCondition.TRAFFIC_JAM,
            "snow_light": CameraCondition.SNOW_LIGHT,
            "snow_heavy": CameraCondition.SNOW_HEAVY,
            "ice": CameraCondition.ICE,
            "roof_ice": CameraCondition.ROOF_ICE,
        }
        notes = {
            CameraCondition.SNOW_HEAVY: "Şeritlerde kar birikti, araçlar yavaş ilerliyor.",
            CameraCondition.SNOW_LIGHT: "Hafif kar yağışı, yol açık.",
            CameraCondition.ICE: "Kaldırım ve yol kenarında buzlanma görülüyor.",
            CameraCondition.ROOF_ICE: "Bina saçaklarında buz sarkıtları var.",
            CameraCondition.TRAFFIC_JAM: "Yoğun trafik.",
            CameraCondition.CLEAR: "Normal.",
        }
        cameras = [{**c, "id": new_id()} for c in D.CAMERAS]
        await s.execute(
            insert(Camera),
            [
                {
                    "id": c["id"],
                    "code": c["code"],
                    "name": c["name"],
                    "latitude": c["latitude"],
                    "longitude": c["longitude"],
                    "heading_deg": c["headingDeg"],
                    "department_id": department_ids.get(c["department"]),
                    "neighbourhood_id": nearest(hoods, ll(c))["id"],
                    "stream_type": "SIMULATED",
                    "simulation_profile": c["profile"],
                    "last_condition": profile_condition[c["profile"]],
                    "last_condition_at": NOW - timedelta(minutes=rand_int(5, 40)),
                }
                for c in cameras
            ],
        )
        obs_rows = []
        for c in cameras:
            final = profile_condition[c["profile"]]
            hist = (
                [CameraCondition.CLEAR, CameraCondition.SNOW_LIGHT, final]
                if final == CameraCondition.SNOW_HEAVY
                else [CameraCondition.SNOW_LIGHT, final]
                if final == CameraCondition.CLEAR
                else [CameraCondition.CLEAR, final]
            )
            for i, cond in enumerate(hist):
                obs_rows.append(
                    {
                        "id": new_id(),
                        "camera_id": c["id"],
                        "observer_id": operator_id,
                        "condition": cond,
                        "note": notes.get(cond),
                        "created_at": NOW - timedelta(minutes=(len(hist) - i) * rand_int(70, 150)),
                    }
                )
        await s.execute(insert(CameraObservation), obs_rows)

        print("📍 Sorun kayıtları üretiliyor...")
        builder = IssueBuilder(
            {
                "settings": settings,
                "category_ids": category_ids,
                "department_ids": department_ids,
                "neighbourhoods": hoods,
                "teams": teams,
                "team_agents": team_agents,
                "citizen_ids": citizen_ids,
                "operator_id": operator_id,
                "alert_at": alert_at,
                "cameras": cameras,
            }
        )
        cats = {c["code"]: c for c in D.CATEGORIES}
        for sc in D.SCENARIOS:
            category = cats[sc["category"]]
            anchor = jitter(sc["center"], 5)
            previous: Planned | None = None
            days = sorted(sc["daysAgo"], reverse=True)
            for idx, days_ago in enumerate(days):
                reported = local_time(days_ago, rand_int(7, 21))
                nxt = days[idx + 1] if idx + 1 < len(days) else None
                next_start = local_time(nxt, 6) if sc["chain"] and nxt is not None else None
                previous = builder.plan(
                    category,
                    jitter(anchor, sc["spreadM"]) if sc["chain"] else jitter(sc["center"], sc["spreadM"]),
                    reported,
                    sc["delayFactor"],
                    sc["reportsPerIssue"],
                    previous if sc["chain"] else None,
                    next_start,
                    sc["label"],
                    force_open=(sc.get("lastOpen") is True and nxt is None) or (sc.get("openWithinDays") is not None and days_ago <= sc["openWithinDays"]),
                )
        background = [c for c in D.CATEGORIES if c["code"] not in ("WEATHER.FLOOD", "WASTE.CONTAINER_FULL")]
        for _ in range(BACKGROUND_ISSUES):
            days_ago = rand_int(0, HISTORY_DAYS)
            winter = days_ago <= 25

            def weight(c: dict[str, Any], winter: bool = winter) -> float:
                if c.get("winterOps"):
                    return 2.5 if winter else 0
                if c["code"] == "ROAD.POTHOLE":
                    return 4
                if c["group"] == "WASTE" or c["code"] == "LIGHT.STREETLIGHT":
                    return 3
                return 1.5

            category = weighted_pick(background, weight)
            hood = weighted_pick(hoods, lambda n: n["population"])
            builder.plan(
                category, jitter(hood, 500), local_time(days_ago, rand_int(6, 23)), rand_between(0.6, 1.6), [1, 3], None, None, None, reject_chance=0.04
            )
        await builder.persist(s)

    # ── Cihazlar ──
    print("🔌 Cihazlar kaydediliyor...")
    gateway = await register_device(ctx, "GW-ERZ-01", "Erzurum LoRaWAN ağ geçidi (merkez)", DeviceKind.SENSOR_GATEWAY, department_ids["TEMIZLIK"])
    station = await register_device(ctx, "STN-ERZ-01", "Büyükşehir hizmet binası drone istasyonu", DeviceKind.DRONE_STATION, department_ids["AFET"])
    KEYS_FILE.write_text(json.dumps({"GW-ERZ-01": gateway.api_key, "STN-ERZ-01": station.api_key}, indent=2))
    KEYS_FILE.chmod(0o600)

    # ── Akıllı konteynerler ──
    print("🗑️  Akıllı konteynerler ve 48 saatlik sensör geçmişi...")
    placements = [
        {"center": cl, "spread": 80, "rate": cl["rate"], "address": cl["name"], "underground": True} for cl in D.CONTAINER_CLUSTERS for _ in range(cl["count"])
    ] + [{"center": n, "spread": 380, "rate": [0.7, 2.1], "address": f"{n['name']} Mah.", "underground": False} for n in hoods for _ in range(2)]
    finals: list[SensorReading] = []
    reading_rows: list[dict[str, Any]] = []
    container_rows: list[dict[str, Any]] = []
    offline_index, steps = 7, 96
    for i, pl in enumerate(placements):
        cid, sensor = new_id(), f"SNS-{1001 + i}"
        p = jitter(pl["center"], pl["spread"])
        rate = rand_between(*pl["rate"])
        row = {
            "id": cid,
            "code": f"K-{i + 1:03d}",
            "sensor_id": sensor,
            "gateway_id": gateway.device.id,
            "address": f"{pl['address']} · {'cadde kenarı' if i % 2 else 'sokak girişi'}",
            "latitude": p.latitude,
            "longitude": p.longitude,
            "neighbourhood_id": nearest(hoods, p)["id"],
            "type": "UNDERGROUND" if pl["underground"] else ("RECYCLING" if i % 5 == 0 else "DOMESTIC"),
            "capacity_liters": 3000 if pl["underground"] else (770 if i % 3 else 1100),
            "full_threshold": 85,
            "near_full_threshold": 70,
        }
        fill, battery = rand_between(0, 60), rand_int(18, 100)
        last_step = steps - 18 if i == offline_index else steps  # bir sensör 9 saattir veri göndermiyor
        for k in range(last_step + 1):
            at = NOW - timedelta(minutes=(steps - k) * 30 + 1)
            local_hour = (at.hour + 3) % 24
            day_factor = 1.35 if 8 <= local_hour <= 21 else 0.35
            if k > 0:
                fill += rate * 0.5 * day_factor + gaussian() * 0.6
            if fill >= 85 + rand_between(4, 14) and k < last_step - 2:
                fill = rand_between(2, 8)
            fill = min(100.0, max(0.0, fill))
            if k % 12 == 0:
                battery = max(5, battery - 1)
            reading = {"fill_percent": round(fill), "temperature_c": round(rand_between(-9, 2), 1), "battery_percent": battery, "recorded_at": at}
            if k == last_step and i != offline_index:
                finals.append(SensorReading(sensor, reading["fill_percent"], reading["temperature_c"], battery, at))
            else:
                reading_rows.append({"id": new_id(), "container_id": cid, "source": "SENSOR", **reading})
        if i == offline_index:
            row.update(fill_percent=round(fill), last_reading_at=NOW - 9 * HOUR, battery_percent=3)
        container_rows.append(row)
    async with ctx.sessions.begin() as s:
        await s.execute(insert(WasteContainer), container_rows)
        for i in range(0, len(reading_rows), 1000):
            await s.execute(insert(ContainerReading), reading_rows[i : i + 1000])
    ingest = await ingest_readings(ctx, finals)
    print(f"   {len(container_rows)} konteyner · {len(ingest.tasks_opened)} otomatik toplama görevi açıldı")

    # ── Dronlar ──
    print("🚁 Dronlar ve havadan tespitler...")
    drone_ids: dict[str, UUID] = {}
    route = D.DRONE_ROUTES["palandoken"]["waypoints"]
    async with ctx.sessions.begin() as s:
        for i, d in enumerate(D.DRONES):
            flying = i == 0
            pos = route[2] if flying else D.DRONE_BASE
            row = Drone(
                code=d["code"],
                name=d["name"],
                model=d["model"],
                department_id=department_ids.get(d["department"]),
                station_id=station.device.id,
                status=DroneStatus.IN_FLIGHT if flying else (DroneStatus.CHARGING if i == 1 else DroneStatus.IDLE),
                battery_percent=[64, 38, 100][i],
                latitude=pos["latitude"],
                longitude=pos["longitude"],
                altitude_m=85 if flying else 0,
                heading_deg=165 if flying else 0,
                base_latitude=D.DRONE_BASE["latitude"],
                base_longitude=D.DRONE_BASE["longitude"],
                last_telemetry_at=NOW - timedelta(seconds=20) if flying else NOW - 2 * HOUR,
            )
            s.add(row)
            await s.flush()
            drone_ids[d["code"]] = row.id

        async def mission(code: str, key: str, status: MissionStatus, started_ago_min: int) -> UUID:
            r = D.DRONE_ROUTES[key]
            m = DroneMission(
                drone_id=drone_ids[code],
                name=r["name"],
                purpose=r["purpose"],
                waypoints=[{**w, "altitudeM": 85} for w in r["waypoints"]],
                status=status,
                created_by_id=operator_id,
                started_at=NOW - timedelta(minutes=started_ago_min),
                ended_at=NOW - timedelta(minutes=started_ago_min - 25) if status == MissionStatus.COMPLETED else None,
            )
            s.add(m)
            await s.flush()
            return m.id

        winter_m = await mission("DRN-01", "palandoken", MissionStatus.IN_PROGRESS, 12)
        waste_m = await mission("DRN-02", "carsi", MissionStatus.COMPLETED, 300)
        dadas_m = await mission("DRN-02", "dadaskent", MissionStatus.COMPLETED, 1500)

    plan = [
        ("DRN-01", winter_m, "SNOW_ACCUMULATION", 0.88, (39.8708, 41.2781), 4, None),
        ("DRN-01", winter_m, "ROAD_BLOCKED_SNOW", 0.81, (39.8657, 41.2812), 2, None),
        ("DRN-01", winter_m, "ICE", 0.74, (39.8851, 41.2727), 8, None),
        ("DRN-01", winter_m, "ROOF_ICE", 0.69, (39.8938, 41.2702), 10, None),
        ("DRN-02", waste_m, "CONTAINER_OVERFLOW", 0.86, (39.9049, 41.2793), 290, None),
        ("DRN-02", waste_m, "LITTERING", 0.78, (39.9013, 41.2828), 285, None),
        ("DRN-02", dadas_m, "ILLEGAL_DUMPING", 0.83, (39.9268, 41.2052), 1480, None),
        ("DRN-02", dadas_m, "LITTERING", 0.95, (39.9231, 41.2151), 1485, "CONFIRM"),
        ("DRN-03", None, "TRAFFIC_CONGESTION", 0.79, (39.9188, 41.2699), 35, None),
        ("DRN-03", None, "FALLEN_TREE", 0.52, (39.9125, 41.2585), 140, "DISMISSED"),
    ]
    system = await system_actor(ctx)
    for i, (code, mission_id, kind, conf, (lat, lng), ago, special) in enumerate(plan):
        stored = await store_photos(ctx.storage, [IncomingFile(f"{code}.jpg", aerial_image(kind, f"{kind} {conf:.2f}", 7000 + i))], NOW, folder="aerial")
        async with ctx.sessions.begin() as s:
            det = DroneDetection(
                drone_id=drone_ids[code],
                mission_id=mission_id,
                type=kind,
                confidence=conf,
                latitude=lat,
                longitude=lng,
                altitude_m=85,
                image_key=stored[0].storage_key,
                detected_at=NOW - timedelta(minutes=ago),
                model_version="kentgoz-yolo-sim-1",
                status="DISMISSED" if special == "DISMISSED" else "PENDING_REVIEW",
                note="Reddedildi: gölge yanlış algılandı" if special == "DISMISSED" else None,
                reviewed_by_id=operator_id if special == "DISMISSED" else None,
            )
            s.add(det)
            await s.flush()
            det_id = det.id
        if special == "CONFIRM":
            await confirm_detection(ctx, system, det_id, auto=True)

    async with ctx.sessions() as s:
        total = await s.scalar(select(func.count()).select_from(Issue))
        reports = await s.scalar(select(func.count()).select_from(Report))
        open_n = await s.scalar(
            select(func.count()).select_from(Issue).where(Issue.status.in_(["NEW", "VERIFIED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "REOPENED"]))
        )
        chronic = await s.scalar(select(func.count()).select_from(Issue).where(Issue.recurrence_of_id.is_not(None)))
        breached = await s.scalar(select(func.count()).select_from(Issue).where(Issue.sla_breached.is_(True)))
    await ctx.events.drain()
    await ctx.sessions.kw["bind"].dispose()
    print(f"""
✅ Seed tamamlandı ({settings.city_name})
   Sorun kaydı ............ {total}
   Bildirim ............... {reports}
   Açık kayıt ............. {open_n}
   Tekrarlayan (kronik) ... {chronic}
   SLA ihlali ............. {breached}

🔑 Demo hesapları (şifre: {DEMO_PASSWORD})
   admin@kentgoz.test · operator@kentgoz.test · analist@kentgoz.test
   mudur.fen@kentgoz.test · mudur.temizlik@kentgoz.test ...
   saha1.1@kentgoz.test (Asfalt Ekibi 1) · vatandas1@kentgoz.test … vatandas30@kentgoz.test
🔌 Cihaz anahtarları: {KEYS_FILE.name} (GW-ERZ-01, STN-ERZ-01)
""")


if __name__ == "__main__":
    asyncio.run(main())
