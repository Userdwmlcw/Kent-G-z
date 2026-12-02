"""Öncelik puanı (0–100) — açıklanabilir, toplamsal bir model.

| Bileşen                  | Formül                                | Maks |
|--------------------------|---------------------------------------|------|
| Kategori önemi           | base_weight(1–10) × 4                 | 40   |
| Bildirim yoğunluğu       | min(20, 7 × log2(report_count))       | 20   |
| "Ben de gördüm" desteği  | min(5, 2 × log2(1 + support_count))   | 5    |
| Vatandaş aciliyet algısı | (ortalama aciliyet[1–3] − 1) × 2.5    | 5    |
| Kritik tesis yakınlığı   | okul/hastane vb. yakınında ise 10     | 10   |
| Aktif hava uyarısı       | SARI 5 / TURUNCU 8 / KIRMIZI 10       | 10   |
| Kronik nokta (tekrar)    | min(10, 4 × recurrence_index)         | 10   |
| Ulaşım etkisi (kış)      | yavaş 3 / yaya 5 / araç 7 / kapalı 10 | 10   |
| Metin aciliyeti (1–10)   | max(0, (aciliyet − 5) × 2)            | 10   |

Logaritmik bildirim etkisi: 1→2 bildirim büyük fark yaratır, 20→21 neredeyse hiç; kalabalık
bölgelerdeki sorunlar puanı tek başına domine edemez."""

import math
from dataclasses import asdict, dataclass

from app.models.enums import AlertSeverity, MobilityImpact, Priority

WEATHER_POINTS = {AlertSeverity.YELLOW: 5, AlertSeverity.ORANGE: 8, AlertSeverity.RED: 10}
MOBILITY_POINTS = {MobilityImpact.SLOWED: 3, MobilityImpact.PEDESTRIAN_DIFFICULT: 5, MobilityImpact.VEHICLE_DIFFICULT: 7, MobilityImpact.BLOCKED: 10}
MOBILITY_RANK = {MobilityImpact.SLOWED: 1, MobilityImpact.PEDESTRIAN_DIFFICULT: 2, MobilityImpact.VEHICLE_DIFFICULT: 3, MobilityImpact.BLOCKED: 4}
PRIORITY_RANK = {Priority.P1: 1, Priority.P2: 2, Priority.P3: 3, Priority.P4: 4}


@dataclass(frozen=True, slots=True)
class PriorityInput:
    category_base_weight: int
    report_count: int
    support_count: int
    average_citizen_urgency: float
    near_critical_facility: bool
    weather_alert_severity: AlertSeverity | None
    recurrence_index: int
    mobility_impact: MobilityImpact | None = None
    urgency_score: int | None = None


@dataclass(frozen=True, slots=True)
class PriorityBreakdown:
    category: float
    reports: float
    supports: float
    urgency: float
    critical_facility: float
    weather: float
    recurrence: float
    mobility: float
    text_urgency: float

    def as_camel(self) -> dict[str, float]:
        d = asdict(self)
        return {
            "category": d["category"],
            "reports": d["reports"],
            "supports": d["supports"],
            "urgency": d["urgency"],
            "criticalFacility": d["critical_facility"],
            "weather": d["weather"],
            "recurrence": d["recurrence"],
            "mobility": d["mobility"],
            "textUrgency": d["text_urgency"],
        }


@dataclass(frozen=True, slots=True)
class PriorityResult:
    score: float
    priority: Priority
    breakdown: PriorityBreakdown


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def compute_priority(i: PriorityInput) -> PriorityResult:
    parts = {
        "category": _clamp(i.category_base_weight, 1, 10) * 4,
        "reports": min(20.0, 7 * math.log2(max(1, i.report_count))),
        "supports": min(5.0, 2 * math.log2(1 + max(0, i.support_count))),
        "urgency": (_clamp(i.average_citizen_urgency, 1, 3) - 1) * 2.5,
        "critical_facility": 10.0 if i.near_critical_facility else 0.0,
        "weather": float(WEATHER_POINTS[i.weather_alert_severity]) if i.weather_alert_severity else 0.0,
        "recurrence": min(10.0, 4 * max(0, i.recurrence_index)),
        "mobility": float(MOBILITY_POINTS[i.mobility_impact]) if i.mobility_impact else 0.0,
        "text_urgency": _clamp((i.urgency_score - 5) * 2, 0, 10) if i.urgency_score else 0.0,
    }
    score = round(_clamp(sum(parts.values()), 0, 100), 2)
    breakdown = PriorityBreakdown(**{k: round(v, 2) for k, v in parts.items()})
    return PriorityResult(score=score, priority=priority_from_score(score), breakdown=breakdown)


def priority_from_score(score: float) -> Priority:
    if score >= 75:
        return Priority.P1
    if score >= 55:
        return Priority.P2
    if score >= 35:
        return Priority.P3
    return Priority.P4


def more_severe_mobility(a: MobilityImpact | None, b: MobilityImpact | None) -> MobilityImpact | None:
    if b is None:
        return a
    if a is None:
        return b
    return b if MOBILITY_RANK[b] > MOBILITY_RANK[a] else a


def more_urgent(a: Priority, b: Priority) -> Priority:
    return a if PRIORITY_RANK[a] <= PRIORITY_RANK[b] else b


def is_more_urgent(candidate: Priority, current: Priority) -> bool:
    return PRIORITY_RANK[candidate] < PRIORITY_RANK[current]
