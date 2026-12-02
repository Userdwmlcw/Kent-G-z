"""OTOMATİK SINIFLANDIRMA VE ÖNCELİKLENDİRME

Kural tabanlı, açıklanabilir Türkçe metin analizi (dış servis gerektirmez, her kararın gerekçesi döner):

    aciliyet (1–10) = taban + Σ sinyal puanı (tür başına sınırlı) + ulaşım etkisi + vurgu
      taban         = kategori önem ağırlığı (1–10) × 0,5
      sinyaller     = can güvenliği (≤4), tehlike (≤3), kırılgan grup (≤2), ulaşım (≤2),
                      büyüklük (≤1), süre/tekrar (≤1), "acil" (≤1), hafifletici (≥−2)
      ulaşım etkisi = yavaş 0,5 · yaya 1 · araç 1,5 · kapalı 2
      vurgu         = "!!" veya BÜYÜK HARFLE yazılmış kelime → +0,5

    Seviye: 1–3 Düşük · 4–6 Orta · 7–8 Yüksek · 9–10 Kritik

Ayrıca metne en çok uyan kategori önerilir ve kış kategorilerinde metinden ulaşım etkisi çıkarılır."""

import re
from dataclasses import dataclass, field
from typing import Literal

from app.core.mathutil import clamp, iround, round_half_up
from app.models.enums import MobilityImpact
from app.modules.issues.priority import MOBILITY_RANK
from app.modules.triage.lexicon import (
    CATEGORY_TERMS,
    KIND_CAP,
    MOBILITY_TERMS,
    URGENCY_SIGNALS,
    SignalKind,
)
from app.modules.triage.text import find_phrase, tokenize, tr_lower, tr_upper

UrgencyLevel = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
MOBILITY_POINTS = {MobilityImpact.SLOWED: 0.5, MobilityImpact.PEDESTRIAN_DIFFICULT: 1.0, MobilityImpact.VEHICLE_DIFFICULT: 1.5, MobilityImpact.BLOCKED: 2.0}


@dataclass(frozen=True, slots=True)
class MatchedSignal:
    label: str
    kind: SignalKind
    points: int
    term: str


@dataclass(frozen=True, slots=True)
class SuggestedCategory:
    code: str
    confidence: float
    terms: list[str]


@dataclass(frozen=True, slots=True)
class TriageCategory:
    code: str
    base_weight: int
    winter_ops: bool


@dataclass(slots=True)
class TriageResult:
    score: int
    level: UrgencyLevel
    base: float
    signals: list[MatchedSignal] = field(default_factory=list)
    suggested_category: SuggestedCategory | None = None
    detected_mobility_impact: MobilityImpact | None = None


def level_of(score: float) -> UrgencyLevel:
    if score >= 9:
        return "CRITICAL"
    if score >= 7:
        return "HIGH"
    if score >= 4:
        return "MEDIUM"
    return "LOW"


def category_scores(text: str) -> dict[str, tuple[int, list[str]]]:
    tokens = tokenize(text)
    scores: dict[str, tuple[int, list[str]]] = {}
    if not tokens:
        return scores
    for code, terms in CATEGORY_TERMS.items():
        score, matched = 0, []
        for phrase, weight in terms:
            if find_phrase(tokens, phrase):
                score += weight
                matched.append(phrase.replace("$", ""))
        if score > 0:
            scores[code] = (score, matched)
    return scores


def detect_mobility(text: str) -> MobilityImpact | None:
    tokens = tokenize(text)
    best: MobilityImpact | None = None
    for phrase, impact in MOBILITY_TERMS:
        if find_phrase(tokens, phrase) and (best is None or MOBILITY_RANK[impact] > MOBILITY_RANK[best]):
            best = impact
    return best


def _emphasis(raw: str) -> bool:
    if re.search(r"!{2,}", raw):
        return True
    return any(len(w) >= 4 and any(c.isalpha() for c in w) and w == tr_upper(w) and w != tr_lower(w) for w in raw.split())


def triage(text: str | None, category: TriageCategory, mobility_impact: MobilityImpact | None = None) -> TriageResult:
    raw = text or ""
    tokens = tokenize(raw)
    base = clamp(category.base_weight, 1, 10) * 0.5

    signals: list[MatchedSignal] = []
    seen: set[str] = set()
    for s in URGENCY_SIGNALS:
        if s.label in seen:
            continue
        if find_phrase(tokens, s.phrase):
            seen.add(s.label)
            signals.append(MatchedSignal(s.label, s.kind, s.points, s.phrase.replace("$", "")))

    by_kind: dict[SignalKind, int] = {}
    for sig in signals:
        by_kind[sig.kind] = by_kind.get(sig.kind, 0) + sig.points
    signal_total = sum(clamp(total, *KIND_CAP[kind]) for kind, total in by_kind.items())

    detected = detect_mobility(raw) if category.winter_ops else None
    mobility = mobility_impact or detected
    mobility_points = MOBILITY_POINTS[mobility] if mobility else 0.0
    emphasis_points = 0.5 if _emphasis(raw) else 0.0
    score = iround(clamp(base + signal_total + mobility_points + emphasis_points, 1, 10))

    suggested: SuggestedCategory | None = None
    cats = category_scores(raw)
    if cats:
        best_code, (best_score, best_terms) = max(cats.items(), key=lambda kv: kv[1][0])
        if best_code != category.code:
            selected = cats.get(category.code, (0, []))[0]
            if best_score >= 3 and best_score >= selected * 2:
                suggested = SuggestedCategory(best_code, round_half_up(best_score / (best_score + selected + 1), 1), best_terms)

    return TriageResult(
        score=score,
        level=level_of(score),
        base=round_half_up(base, 1),
        signals=signals,
        suggested_category=suggested,
        detected_mobility_impact=detected,
    )
