"""KENT SAĞLIĞI RAPORU — yönetici analitiği ve kestirimci bakım.

Sağlık skoru (0–100), bir kayıt kümesi için (kent geneli, mahalle):
    0,35 × SLA uyumu (zamanında çözülen / çözülen)
  + 0,25 × (1 − min(1, 2 × tekrarlama oranı))
  + 0,25 × (1 − min(1, 2 × gecikmiş açık iş / toplam))
  + 0,15 × hız (1 − medyan çözüm süresi / 7 gün, 0–1 arası)
Veri olmayan bileşen nötr kabul edilir (SLA 0,8; hız 0,5).

Kestirimci bakım: aynı noktada (H3 r10 ≈ 65 m) aynı kategoride ≥2 kez yaşanan sorunlar için olaylar
arası medyan süreden bir sonraki olası arıza tarihi tahmin edilir; risk puanı tekrar sayısı, yakın
tarih, sıklık, hava bağımlılığı ve kategori önemiyle hesaplanır.

Yağış–arıza ilişkisi Spearman sıra korelasyonuyla (scipy) aynı gün ve ertesi gün için ölçülür."""

import itertools
import statistics
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from scipy.stats import spearmanr
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core.context import ServiceContext
from app.core.mathutil import clamp, iround, round_half_up
from app.models import (
    Department,
    District,
    Issue,
    Neighbourhood,
    Team,
    WeatherObservation,
)
from app.models.enums import CategoryGroup, IssueStatus
from app.modules.issues.status import EXCLUDED_FROM_STATS, OPEN_STATUSES

DAY = timedelta(days=1)
TZ_OFFSET = timedelta(hours=3)  # Europe/Istanbul
HealthLevel = Literal["GOOD", "FAIR", "POOR", "CRITICAL"]
WATER_CODES = {"WEATHER.FLOOD", "INFRA.SEWER_OVERFLOW", "INFRA.STORM_DRAIN", "INFRA.WATER_LEAK"}


def health_level(score: float) -> HealthLevel:
    if score >= 80:
        return "GOOD"
    if score >= 65:
        return "FAIR"
    if score >= 50:
        return "POOR"
    return "CRITICAL"


def _r1(v: float | None) -> float | None:
    return None if v is None else round_half_up(v, 1)


def _r2(v: float | None) -> float | None:
    return None if v is None else round_half_up(v, 2)


def _median(values: list[float]) -> float | None:
    return statistics.median(values) if values else None


def _mean(values: list[float]) -> float | None:
    return statistics.fmean(values) if values else None


def spearman(x: list[float], y: list[float]) -> float | None:
    if len(x) != len(y) or len(x) < 5 or len(set(x)) < 2 or len(set(y)) < 2:
        return None
    rho = spearmanr(x, y).statistic
    return None if rho != rho else float(rho)  # NaN kontrolü


def day_key(d: datetime) -> str:
    return (d + TZ_OFFSET).strftime("%Y-%m-%d")


@dataclass(frozen=True, slots=True)
class Row:
    id: UUID
    tracking_code: str
    status: IssueStatus
    first_reported_at: datetime
    assigned_at: datetime | None
    resolved_at: datetime | None
    sla_resolve_due: datetime | None
    recurrence_index: int
    urgency_score: int | None
    h3_r10: str
    latitude: float
    longitude: float
    weather_alert_id: UUID | None
    neighbourhood_id: UUID | None
    neighbourhood: str | None
    department_id: UUID
    assigned_team_id: UUID | None
    category_id: UUID
    category_code: str
    category_name: str
    category_group: CategoryGroup
    category_weight: int
    winter_ops: bool

    @property
    def is_open(self) -> bool:
        return self.status in OPEN_STATUSES


def metrics_of(rows: list[Row], now: datetime) -> dict[str, Any]:
    resolved = [r for r in rows if r.resolved_at]
    on_time = [r for r in resolved if r.sla_resolve_due is None or r.resolved_at <= r.sla_resolve_due]  # type: ignore[operator]
    open_rows = [r for r in rows if r.is_open]
    open_overdue = sum(1 for r in open_rows if r.sla_resolve_due and r.sla_resolve_due < now)
    recurring = sum(1 for r in rows if r.recurrence_index > 0)
    total = len(rows)
    sla = len(on_time) / len(resolved) if resolved else None
    med = _median([(r.resolved_at - r.first_reported_at).total_seconds() / 3600 for r in resolved])  # type: ignore[operator]
    rate = recurring / total if total else 0.0
    health = (
        100.0
        if total == 0
        else 100
        * (
            0.35 * (sla if sla is not None else 0.8)
            + 0.25 * (1 - min(1.0, 2 * rate))
            + 0.25 * (1 - min(1.0, 2 * open_overdue / total))
            + 0.15 * (0.5 if med is None else clamp(1 - med / (7 * 24), 0, 1))
        )
    )
    urg = [float(r.urgency_score) for r in rows if r.urgency_score is not None]
    return {
        "total": total,
        "open": len(open_rows),
        "resolved": len(resolved),
        "openOverdue": open_overdue,
        "slaCompliance": _r2(sla),
        "medianResolutionHours": _r1(med),
        "recurrenceRate": _r2(rate) or 0.0,
        "recurringCount": recurring,
        "avgUrgency": _r1(_mean(urg)),
        "healthScore": iround(health),
    }


_RECOMMENDATIONS: list[tuple[Any, str]] = [
    (lambda c, g: c == "INFRA.SEWER_OVERFLOW", "Kanal hattını kamerayla inceletin; geçici açma yerine hat yenileme veya çap büyütme planlayın."),
    (lambda c, g: c == "INFRA.WATER_LEAK", "Şebeke basıncını ve boru yaşını inceleyin; bu kesimde hat yenilemesini yatırım planına alın."),
    (lambda c, g: c == "INFRA.MANHOLE", "Rögar kapağı ve çerçevesini kilitli, trafik sınıfına uygun tiple değiştirin."),
    (lambda c, g: c == "INFRA.STORM_DRAIN", "Izgara kapasitesini artırın; yağış uyarısı öncesi önleyici temizlik rotasına ekleyin."),
    (
        lambda c, g: c == "WEATHER.FLOOD",
        "Yağmur suyu drenaj kapasitesi yetersiz; altgeçit pompa/kanal kapasitesi artırılmalı, yoğun yağış uyarısında ekip önceden konuşlandırılmalı.",
    ),
    (lambda c, g: "ROOF" in c or "ICICLE" in c, "Bina sahiplerine tebligat ve kar tutucu uygulaması; kar yağışı sonrası rutin saçak kontrol rotası oluşturun."),
    (lambda c, g: g == CategoryGroup.WEATHER, "Önleyici tuzlama programına alın; kar uyarısında bu nokta ilk müdahale listesinde olsun."),
    (lambda c, g: c == "ROAD.POTHOLE", "Tekrarlayan yama yerine yol yüzeyinde kazıma-serme (kalıcı kaplama) uygulayın."),
    (lambda c, g: c == "ROAD.SIDEWALK", "Kaldırım alt zeminini iyileştirin; parke yerine dayanıklı kaplama değerlendirin."),
    (lambda c, g: c == "ROAD.TRAFFIC_DISRUPTION", "Kavşak sinyal sürelerini ve şerit düzenini inceleyin; yoğun saatlerde trafik ekibi konuşlandırın."),
    (lambda c, g: g == CategoryGroup.LIGHTING, "Hat ve armatürleri toplu yenileyin (LED dönüşümü, besleme hattı kontrolü)."),
    (lambda c, g: c == "WASTE.LITTERING", "Bu noktaya konteyner ekleyin veya kapasiteyi artırın; bilgilendirme levhası ve kamera denetimi uygulayın."),
    (lambda c, g: g == CategoryGroup.WASTE, "Konteyner kapasitesini veya toplama sıklığını artırın; gerekiyorsa yer altı konteyneri planlayın."),
]


def recommendation_for(code: str, group: CategoryGroup) -> str:
    return next((text for test, text in _RECOMMENDATIONS if test(code, group)), "Kök neden analizi yapın ve kalıcı çözüm planlayın.")


def maintenance_forecast(rows: list[Row], now: datetime, limit: int = 20) -> list[dict[str, Any]]:
    groups: dict[str, list[Row]] = defaultdict(list)
    for r in rows:
        groups[f"{r.h3_r10}|{r.category_id}"].append(r)
    items: list[dict[str, Any]] = []
    for key, lst in groups.items():
        if len(lst) < 2:
            continue
        lst.sort(key=lambda r: r.first_reported_at)
        first, last = lst[0], lst[-1]
        intervals = [(b.first_reported_at - a.first_reported_at) / DAY for a, b in itertools.pairwise(lst)]
        med = _median(intervals)
        open_now = any(r.is_open for r in lst)
        predicted = last.first_reported_at + med * DAY if not open_now and med is not None else None
        until = (predicted - now) / DAY if predicted else None
        weather_share = sum(1 for r in lst if r.weather_alert_id) / len(lst)
        recurrence_part = 25 * min(1.0, (len(lst) - 1) / 3)
        if open_now:
            proximity = 30.0
        elif until is None:
            proximity = 0.0
        elif until <= 0:
            proximity = 30.0
        elif until <= 14:
            proximity = 30 * (1 - (until / 14) * 0.5)
        else:
            proximity = 15 * max(0.0, 1 - (until - 14) / 60)
        frequency = 20 * clamp(1 - (med if med is not None else 365) / 120, 0, 1)
        risk = iround(min(100.0, recurrence_part + proximity + frequency + 15 * weather_share + last.category_weight))
        trigger = None
        if open_now:
            trigger = "Sorun şu an yine açık"
        elif until is not None and until <= 0:
            trigger = "Beklenen tekrar tarihi geçti — her an yeniden oluşabilir"
        elif weather_share >= 0.5:
            trigger = "Hava kaynaklı: yağış/kar uyarısında önleyici müdahale"
        elif until is not None and until <= 14:
            trigger = "Önümüzdeki 2 hafta içinde tekrar bekleniyor"
        items.append(
            {
                "key": key,
                "category": {"code": last.category_code, "name": last.category_name, "group": last.category_group},
                "neighbourhood": last.neighbourhood,
                "latitude": last.latitude,
                "longitude": last.longitude,
                "occurrences": len(lst),
                "firstAt": first.first_reported_at,
                "lastAt": last.first_reported_at,
                "medianIntervalDays": _r1(med),
                "predictedNextAt": predicted,
                "daysUntilNext": iround(until) if until is not None else None,
                "isOpenNow": open_now,
                "weatherLinkedShare": _r2(weather_share) or 0.0,
                "riskScore": risk,
                "riskLevel": "HIGH" if risk >= 65 else "MEDIUM" if risk >= 40 else "LOW",
                "recommendation": recommendation_for(last.category_code, last.category_group),
                "trigger": trigger,
                "trackingCodes": [r.tracking_code for r in lst],
            }
        )
    items.sort(key=lambda i: (-i["riskScore"], -i["occurrences"]))
    return items[:limit]


def _week_start(d: datetime) -> datetime:
    local = d + TZ_OFFSET
    local = local.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=local.weekday())
    return local - TZ_OFFSET


async def city_health_report(ctx: ServiceContext, *, days: int = 90, department_id: UUID | None = None) -> dict[str, Any]:
    now = ctx.now()
    days = max(7, min(365, days))
    since = now - days * DAY
    prev_since = since - days * DAY

    q = (
        select(Issue)
        .options(selectinload(Issue.category), selectinload(Issue.neighbourhood))
        .where(Issue.merged_into_id.is_(None), Issue.status.not_in(EXCLUDED_FROM_STATS))
    )
    if department_id:
        q = q.where(Issue.department_id == department_id)
    async with ctx.sessions() as session:
        issues = (await session.scalars(q)).all()
        hoods = (await session.execute(select(Neighbourhood, District.name).join(District, District.id == Neighbourhood.district_id))).all()
        tq = select(Team).options(selectinload(Team.department)).where(Team.is_active.is_(True))
        if department_id:
            tq = tq.where(Team.department_id == department_id)
        teams = (await session.scalars(tq)).all()
        departments = (await session.scalars(select(Department))).all()
        weather = (
            await session.scalars(
                select(WeatherObservation)
                .where(WeatherObservation.neighbourhood_id.is_(None), WeatherObservation.observed_at.between(since, now))
                .order_by(WeatherObservation.observed_at)
            )
        ).all()
        bq = (
            select(Issue.assigned_team_id, func.count())
            .where(
                Issue.merged_into_id.is_(None),
                Issue.status.in_([IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, IssueStatus.ON_HOLD]),
                Issue.assigned_team_id.is_not(None),
            )
            .group_by(Issue.assigned_team_id)
        )
        if department_id:
            bq = bq.where(Issue.department_id == department_id)
        backlog = dict((await session.execute(bq)).all())

    rows = [
        Row(
            id=i.id,
            tracking_code=i.tracking_code,
            status=i.status,
            first_reported_at=i.first_reported_at,
            assigned_at=i.assigned_at,
            resolved_at=i.resolved_at,
            sla_resolve_due=i.sla_resolve_due,
            recurrence_index=i.recurrence_index,
            urgency_score=i.urgency_score,
            h3_r10=i.h3_r10,
            latitude=i.latitude,
            longitude=i.longitude,
            weather_alert_id=i.weather_alert_id,
            neighbourhood_id=i.neighbourhood_id,
            neighbourhood=i.neighbourhood.name if i.neighbourhood else None,
            department_id=i.department_id,
            assigned_team_id=i.assigned_team_id,
            category_id=i.category_id,
            category_code=i.category.code,
            category_name=i.category.name_tr,
            category_group=i.category.group,
            category_weight=i.category.base_weight,
            winter_ops=i.category.winter_ops,
        )
        for i in issues
    ]
    current = [r for r in rows if since <= r.first_reported_at <= now]
    previous = [r for r in rows if prev_since <= r.first_reported_at < since]
    kpis = metrics_of(current, now)
    prev = metrics_of(previous, since)

    weeks: list[dict[str, Any]] = []
    w = _week_start(since)
    while w <= now:
        end = w + 7 * DAY
        weeks.append(
            {
                "week": day_key(w),
                "opened": sum(1 for r in current if w <= r.first_reported_at < end),
                "resolved": sum(1 for r in rows if r.resolved_at and w <= r.resolved_at < end),
                "resolvedLate": sum(1 for r in rows if r.resolved_at and w <= r.resolved_at < end and r.sla_resolve_due and r.resolved_at > r.sla_resolve_due),
            }
        )
        w = end

    by_group: dict[CategoryGroup, list[Row]] = defaultdict(list)
    for r in current:
        by_group[r.category_group].append(r)
    category_groups = sorted(({"group": g, **metrics_of(lst, now)} for g, lst in by_group.items()), key=lambda x: -x["total"])

    by_hood: dict[UUID, list[Row]] = defaultdict(list)
    for r in current:
        if r.neighbourhood_id:
            by_hood[r.neighbourhood_id].append(r)
    hood_rows = []
    for n, district in hoods:
        lst = by_hood.get(n.id, [])
        m = metrics_of(lst, now)
        cats: dict[str, int] = defaultdict(int)
        for r in lst:
            cats[r.category_name] += 1
        top = max(cats.items(), key=lambda kv: kv[1], default=None)
        hood_rows.append(
            {
                "id": n.id,
                "name": n.name,
                "district": district,
                "population": n.population,
                "per10k": _r1(m["total"] / n.population * 10_000) if n.population else None,
                "topCategory": {"name": top[0], "count": top[1]} if top else None,
                "level": health_level(m["healthScore"]),
                **m,
            }
        )
    hood_rows.sort(key=lambda h: -(h["per10k"] or 0))

    team_rows: list[dict[str, Any]] = []
    for t in teams:
        lst = [r for r in current if r.assigned_team_id == t.id and r.assigned_at]
        resolved = [r for r in lst if r.resolved_at]
        on_time = [r for r in resolved if r.sla_resolve_due is None or r.resolved_at <= r.sla_resolve_due]  # type: ignore[operator]
        team_rows.append(
            {
                "id": t.id,
                "name": t.name,
                "department": t.department.name,
                "assigned": len(lst),
                "resolved": len(resolved),
                "openBacklog": backlog.get(t.id, 0),
                "avgWaitHours": _r1(_mean([(r.assigned_at - r.first_reported_at).total_seconds() / 3600 for r in lst])),  # type: ignore[operator]
                "avgFieldHours": _r1(_mean([(r.resolved_at - r.assigned_at).total_seconds() / 3600 for r in resolved])),  # type: ignore[operator]
                "medianResolutionHours": _r1(_median([(r.resolved_at - r.first_reported_at).total_seconds() / 3600 for r in resolved])),  # type: ignore[operator]
                "slaCompliance": _r2(len(on_time) / len(resolved)) if resolved else None,
            }
        )
    team_rows = sorted((t for t in team_rows if t["assigned"] or t["openBacklog"]), key=lambda t: -(t["avgFieldHours"] or 0))

    dept_rows = sorted(
        (d for d in ({"id": d.id, "name": d.name, **metrics_of([r for r in current if r.department_id == d.id], now)} for d in departments) if d["total"] > 0),
        key=lambda d: d["slaCompliance"] if d["slaCompliance"] is not None else 1,
    )

    daily: dict[str, dict[str, float]] = {}
    d = since
    while d <= now:
        daily[day_key(d)] = {"precipitationMm": 0.0, "snowfallCm": 0.0, "waterIssues": 0, "winterIssues": 0}
        d += DAY
    for obs in weather:
        row = daily.get(day_key(obs.observed_at))
        if row is not None:
            row["precipitationMm"] += obs.precipitation_mm or 0
            row["snowfallCm"] += obs.snowfall_cm or 0
    for r in current:
        row = daily.get(day_key(r.first_reported_at))
        if row is None:
            continue
        if r.category_code in WATER_CODES:
            row["waterIssues"] += 1
        if r.winter_ops:
            row["winterIssues"] += 1
    series: list[dict[str, Any]] = [
        {
            "date": k,
            "precipitationMm": _r1(v["precipitationMm"]) or 0.0,
            "snowfallCm": _r1(v["snowfallCm"]) or 0.0,
            "waterIssues": int(v["waterIssues"]),
            "winterIssues": int(v["winterIssues"]),
        }
        for k, v in daily.items()
    ]
    precip = [float(s["precipitationMm"]) for s in series]
    water = [float(s["waterIssues"]) for s in series]

    return {
        "window": {"from": since, "to": now, "days": days},
        "generatedAt": now,
        "kpis": {
            **kpis,
            "level": health_level(kpis["healthScore"]),
            "previous": {
                "total": prev["total"],
                "slaCompliance": prev["slaCompliance"],
                "medianResolutionHours": prev["medianResolutionHours"],
                "healthScore": prev["healthScore"] if prev["total"] > 0 else None,
            },
        },
        "weeklyTrend": weeks,
        "categoryGroups": category_groups,
        "neighbourhoods": hood_rows,
        "teams": team_rows,
        "departments": dept_rows,
        "weather": {
            "series": series,
            "correlation": {"sameDay": _r2(spearman(precip, water)), "nextDay": _r2(spearman(precip[:-1], water[1:])), "days": len(series)},
        },
        "maintenance": maintenance_forecast(rows, now),
    }
