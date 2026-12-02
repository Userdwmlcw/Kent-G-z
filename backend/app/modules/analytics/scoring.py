"""Kör nokta skorlama — saf (yan etkisiz) fonksiyonlar, veritabanından bağımsız test edilir.

Her H3 hücresi için 4 alt skor (0–1):
    frequency  = log(1 + sorunSayısı) / log(1 + enYoğunHücreninSorunSayısı)
    delay      = 0,6 × gecikmeOranı + 0,4 × min(1, ortalamaGecikmeSaati / 72)
    recurrence = min(1, tekrarSayısı / 3)
    pressure   = log(1 + bildirimSayısı) / log(1 + enYüksekBildirimSayısı)

    yoğunlukSkoru = 100 × (0,45·frequency + 0,30·delay + 0,15·recurrence + 0,10·pressure)

Logaritmik ölçek, tek bir aşırı yoğun hücrenin diğer tüm hücreleri "sıfır" göstermesini engeller.

Ayrıca istatistiksel anlamlılık için Getis-Ord Gi* sıcak nokta istatistiği hesaplanır: bir hücre
ve komşularının (H3 1. halka) toplam sorun sayısının kent ortalamasından ne kadar saptığını
z-skoru olarak verir. z ≥ 1,65 / 1,96 / 2,58 → %90 / %95 / %99 güvenle "sıcak nokta"."""

import math
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

import h3
import numpy as np

from app.core.mathutil import round_half_up

WEIGHTS = {"frequency": 0.45, "delay": 0.30, "recurrence": 0.15, "pressure": 0.10}
DELAY_SATURATION_HOURS = 72

Reason = Literal["FREQUENT_FAILURES", "DELAYED_RESOLUTION", "RECURRING", "HIGH_CITIZEN_PRESSURE"]
Level = Literal["CRITICAL", "HIGH", "MEDIUM", "LOW"]


@dataclass(frozen=True, slots=True)
class ScoringIssue:
    id: str
    latitude: float
    longitude: float
    is_open: bool
    report_count: int
    priority_score: float
    first_reported_at: datetime
    resolved_at: datetime | None
    sla_resolve_due: datetime | None
    is_recurrence: bool
    category_id: str
    category_code: str
    category_name: str
    neighbourhood: str | None
    is_backlog: bool


@dataclass(slots=True)
class CellMetrics:
    issue_count: int
    open_count: int
    report_count: int
    overdue_count: int
    overdue_ratio: float
    avg_delay_hours: float
    resolved_count: int
    avg_resolution_hours: float | None
    recurrence_count: int
    backlog_count: int


@dataclass(frozen=True, slots=True)
class CityStats:
    max_issue_count: int
    max_report_count: int
    mean_issue_count: float
    std_issue_count: float


@dataclass(frozen=True, slots=True)
class CellScores:
    frequency: float
    delay: float
    recurrence: float
    pressure: float
    density_score: float
    z_score: float


def delay_hours(i: ScoringIssue, now: datetime) -> float:
    if i.sla_resolve_due is None:
        return 0.0
    end = now if i.is_open else (i.resolved_at or now)
    return max(0.0, (end - i.sla_resolve_due).total_seconds() / 3600)


def compute_cell_metrics(issues: list[ScoringIssue], now: datetime) -> CellMetrics:
    delays = [d for d in (delay_hours(i, now) for i in issues) if d > 0]
    resolution = [(i.resolved_at - i.first_reported_at).total_seconds() / 3600 for i in issues if not i.is_open and i.resolved_at]
    n = len(issues)
    return CellMetrics(
        issue_count=n,
        open_count=sum(i.is_open for i in issues),
        report_count=sum(i.report_count for i in issues),
        overdue_count=len(delays),
        overdue_ratio=len(delays) / n if n else 0.0,
        avg_delay_hours=sum(delays) / len(delays) if delays else 0.0,
        resolved_count=len(resolution),
        avg_resolution_hours=sum(resolution) / len(resolution) if resolution else None,
        recurrence_count=sum(i.is_recurrence for i in issues),
        backlog_count=sum(i.is_backlog for i in issues),
    )


def compute_city_stats(cells: list[CellMetrics]) -> CityStats:
    if not cells:
        return CityStats(0, 0, 0.0, 0.0)
    counts = np.array([c.issue_count for c in cells], dtype=float)
    return CityStats(int(counts.max()), max(c.report_count for c in cells), float(counts.mean()), float(counts.std()))


def _log_ratio(value: float, maximum: float) -> float:
    return math.log1p(value) / math.log1p(maximum) if maximum > 0 else 0.0


def score_cell(m: CellMetrics, city: CityStats) -> CellScores:
    frequency = _log_ratio(m.issue_count, city.max_issue_count)
    delay = 0.6 * m.overdue_ratio + 0.4 * min(1.0, m.avg_delay_hours / DELAY_SATURATION_HOURS)
    recurrence = min(1.0, m.recurrence_count / 3)
    pressure = _log_ratio(m.report_count, city.max_report_count)
    density = 100 * (WEIGHTS["frequency"] * frequency + WEIGHTS["delay"] * delay + WEIGHTS["recurrence"] * recurrence + WEIGHTS["pressure"] * pressure)
    z = (m.issue_count - city.mean_issue_count) / city.std_issue_count if city.std_issue_count > 0 else 0.0
    return CellScores(
        round_half_up(frequency, 3),
        round_half_up(delay, 3),
        round_half_up(recurrence, 3),
        round_half_up(pressure, 3),
        round_half_up(min(100.0, density), 1),
        round_half_up(z, 2),
    )


def classify_reasons(m: CellMetrics) -> list[Reason]:
    reasons: list[Reason] = []
    if m.issue_count >= 3:
        reasons.append("FREQUENT_FAILURES")
    if m.overdue_count > 0 and (m.overdue_ratio >= 0.34 or m.avg_delay_hours >= 24):
        reasons.append("DELAYED_RESOLUTION")
    if m.recurrence_count > 0:
        reasons.append("RECURRING")
    if m.issue_count > 0 and m.report_count / m.issue_count >= 3:
        reasons.append("HIGH_CITIZEN_PRESSURE")
    return reasons


def level_from_score(score: float) -> Level:
    if score >= 75:
        return "CRITICAL"
    if score >= 55:
        return "HIGH"
    if score >= 35:
        return "MEDIUM"
    return "LOW"


def heat_weight(i: ScoringIssue, now: datetime) -> float:
    """Isı katmanında bir kaydın ağırlığı: gecikmiş, tekrarlayan, öncelikli kayıtlar daha "sıcak"."""
    delay = min(1.0, delay_hours(i, now) / DELAY_SATURATION_HOURS)
    return 1 + i.priority_score / 100 + delay + (0.5 if i.is_recurrence else 0) + math.log2(max(1, i.report_count)) * 0.25


def gi_star(counts: dict[str, int]) -> dict[str, float]:
    """Getis-Ord Gi* z-skorları. Çalışma alanı: sorun olan hücreler + 1. halka komşuları (sıfır değerli).
    Ağırlıklar ikili: hücrenin kendisi ve 6 komşusu = 1."""
    study = set(counts)
    for cell in counts:
        study.update(h3.grid_disk(cell, 1))
    cells = sorted(study)
    n = len(cells)
    if n < 3:
        return {c: 0.0 for c in counts}
    x = np.array([counts.get(c, 0) for c in cells], dtype=float)
    mean = x.mean()
    s = math.sqrt(max(0.0, (x**2).mean() - mean**2))
    if s == 0:
        return {c: 0.0 for c in counts}
    index = {c: k for k, c in enumerate(cells)}
    out: dict[str, float] = {}
    for cell in counts:
        neigh = [index[c] for c in h3.grid_disk(cell, 1) if c in index]
        w = len(neigh)
        num = x[neigh].sum() - mean * w
        den = s * math.sqrt((n * w - w**2) / (n - 1))
        out[cell] = round_half_up(num / den, 2) if den > 0 else 0.0
    return out


def gi_confidence(z: float) -> int | None:
    if z >= 2.58:
        return 99
    if z >= 1.96:
        return 95
    if z >= 1.65:
        return 90
    return None
