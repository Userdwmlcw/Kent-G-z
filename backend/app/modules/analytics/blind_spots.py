"""Kör nokta tespiti: son N günde sık arıza veren veya çözümü geciken bölgeler.

1. Analiz penceresindeki kayıtlar + (isteğe bağlı) pencereden eski ama hâlâ açık ve SLA'sı aşılmış
   kayıtlar çekilir. Birleştirilmiş/mükerrer/reddedilmiş kayıtlar dışlanır.
2. Her kayıt H3 altıgen hücresine yerleştirilir (eşit alanlı grid → bölgeler adil karşılaştırılır).
   Gruplama pandas ile yapılır.
3. Hücre metrikleri, 0–100 yoğunluk skoru ve Getis-Ord Gi* anlamlılığı hesaplanır.
4. Çıktı: ısı katmanı noktaları (Leaflet.heat: [enlem, boylam, yoğunluk]), altıgen GeoJSON katmanı
   ve skora göre sıralı kör nokta listesi."""

from collections import Counter
from datetime import timedelta
from typing import Any
from uuid import UUID

import h3
import pandas as pd
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import selectinload

from app.core.context import ServiceContext
from app.core.mathutil import round_half_up
from app.geo import cell_center, cell_polygon
from app.models import Category, Issue
from app.models.enums import CategoryGroup
from app.modules.analytics.scoring import (
    ScoringIssue,
    classify_reasons,
    compute_cell_metrics,
    compute_city_stats,
    gi_confidence,
    gi_star,
    heat_weight,
    level_from_score,
    score_cell,
)
from app.modules.issues.status import EXCLUDED_FROM_STATS, OPEN_STATUSES


async def detect_blind_spots(
    ctx: ServiceContext,
    *,
    days: int = 30,
    resolution: int = 9,
    category_ids: list[UUID] | None = None,
    groups: list[CategoryGroup] | None = None,
    department_id: UUID | None = None,
    min_score: float = 35,
    limit: int = 50,
    include_backlog: bool = True,
) -> dict[str, Any]:
    now = ctx.now()
    days = max(1, min(365, days))
    resolution = max(7, min(10, resolution))
    since = now - timedelta(days=days)

    q = (
        select(Issue)
        .options(selectinload(Issue.category), selectinload(Issue.neighbourhood))
        .where(Issue.merged_into_id.is_(None), Issue.status.not_in(EXCLUDED_FROM_STATS))
    )
    window = [and_(Issue.first_reported_at >= since, Issue.first_reported_at <= now)]
    if include_backlog:
        window.append(and_(Issue.first_reported_at < since, Issue.status.in_(OPEN_STATUSES), Issue.sla_resolve_due < now))
    q = q.where(or_(*window))
    if department_id:
        q = q.where(Issue.department_id == department_id)
    if category_ids:
        q = q.where(Issue.category_id.in_(category_ids))
    if groups:
        q = q.where(Issue.category_id.in_(select(Category.id).where(Category.group.in_(groups))))
    async with ctx.sessions() as session:
        rows = (await session.scalars(q)).all()

    issues = [
        ScoringIssue(
            id=str(r.id),
            latitude=r.latitude,
            longitude=r.longitude,
            is_open=r.status in OPEN_STATUSES,
            report_count=r.report_count,
            priority_score=float(r.priority_score),
            first_reported_at=r.first_reported_at,
            resolved_at=r.resolved_at,
            sla_resolve_due=r.sla_resolve_due,
            is_recurrence=r.recurrence_of_id is not None,
            category_id=str(r.category_id),
            category_code=r.category.code,
            category_name=r.category.name_tr,
            neighbourhood=r.neighbourhood.name if r.neighbourhood else None,
            is_backlog=r.first_reported_at < since,
        )
        for r in rows
    ]

    by_level = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0}
    features: list[dict[str, Any]] = []
    spots: list[dict[str, Any]] = []
    points: list[list[float]] = []
    max_density = 0.0
    mean_per_cell = 0.0

    if issues:
        df = pd.DataFrame({"idx": range(len(issues)), "lat": [i.latitude for i in issues], "lng": [i.longitude for i in issues]})
        df["cell"] = [h3.latlng_to_cell(a, b, resolution) for a, b in zip(df.lat, df.lng, strict=True)]
        grouped = {cell: [issues[k] for k in idx] for cell, idx in df.groupby("cell")["idx"]}
        metrics = {cell: compute_cell_metrics(lst, now) for cell, lst in grouped.items()}
        city = compute_city_stats(list(metrics.values()))
        mean_per_cell = city.mean_issue_count
        gi = gi_star({cell: m.issue_count for cell, m in metrics.items()})

        for cell, m in metrics.items():
            scores = score_cell(m, city)
            reasons = classify_reasons(m)
            level = level_from_score(scores.density_score)
            # Kör nokta: skor eşiği aşılmalı VE ya sık arıza ya da gecikme gerekçesi olmalı
            is_spot = scores.density_score >= min_score and ("FREQUENT_FAILURES" in reasons or "DELAYED_RESOLUTION" in reasons)
            max_density = max(max_density, scores.density_score)
            features.append(
                {
                    "type": "Feature",
                    "id": cell,
                    "geometry": {"type": "Polygon", "coordinates": [cell_polygon(cell)]},
                    "properties": {
                        "cell": cell,
                        "densityScore": scores.density_score,
                        "level": level,
                        "issueCount": m.issue_count,
                        "overdueCount": m.overdue_count,
                        "recurrenceCount": m.recurrence_count,
                        "avgDelayHours": round_half_up(m.avg_delay_hours, 1),
                        "isBlindSpot": is_spot,
                        "giStar": gi.get(cell, 0.0),
                    },
                }
            )
            if not is_spot:
                continue
            by_level[level] += 1
            lst = grouped[cell]
            cats = Counter(i.category_id for i in lst).most_common()
            dominant_id, dominant_n = cats[0]
            sample = {i.category_id: i for i in lst}
            hoods = Counter(i.neighbourhood for i in lst if i.neighbourhood).most_common(1)
            center = cell_center(cell)
            spots.append(
                {
                    "cell": cell,
                    "center": {"latitude": center.latitude, "longitude": center.longitude},
                    "level": level,
                    "reasons": reasons,
                    "scores": {
                        "frequency": scores.frequency,
                        "delay": scores.delay,
                        "recurrence": scores.recurrence,
                        "pressure": scores.pressure,
                        "densityScore": scores.density_score,
                        "zScore": scores.z_score,
                        "giStar": gi.get(cell, 0.0),
                        "giConfidence": gi_confidence(gi.get(cell, 0.0)),
                    },
                    "metrics": {
                        "issueCount": m.issue_count,
                        "openCount": m.open_count,
                        "reportCount": m.report_count,
                        "overdueCount": m.overdue_count,
                        "overdueRatio": round_half_up(m.overdue_ratio, 2),
                        "avgDelayHours": round_half_up(m.avg_delay_hours, 1),
                        "resolvedCount": m.resolved_count,
                        "avgResolutionHours": round_half_up(m.avg_resolution_hours, 1) if m.avg_resolution_hours is not None else None,
                        "recurrenceCount": m.recurrence_count,
                        "backlogCount": m.backlog_count,
                    },
                    "neighbourhood": hoods[0][0] if hoods else None,
                    "dominantCategory": {
                        "id": dominant_id,
                        "code": sample[dominant_id].category_code,
                        "name": sample[dominant_id].category_name,
                        "share": round_half_up(dominant_n / m.issue_count, 2) if m.issue_count else 0,
                    },
                    "topCategories": [{"code": sample[c].category_code, "name": sample[c].category_name, "count": n} for c, n in cats[:3]],
                    "sampleIssueIds": [i.id for i in sorted(lst, key=lambda i: -i.priority_score)[:5]],
                }
            )
        spots.sort(key=lambda s: (-s["scores"]["densityScore"], -s["metrics"]["issueCount"]))
        features.sort(key=lambda f: -f["properties"]["densityScore"])
        weights = [heat_weight(i, now) for i in issues]
        top = max(weights)
        points = [[round(i.latitude, 6), round(i.longitude, 6), round_half_up(w / top, 3)] for i, w in zip(issues, weights, strict=True)]

    return {
        "window": {"from": since, "to": now, "days": days},
        "resolution": resolution,
        "generatedAt": now,
        "summary": {
            "totalIssues": len(issues),
            "cellsAnalyzed": len(features),
            "blindSpotCount": len(spots),
            "byLevel": by_level,
            "maxDensityScore": max_density,
            "cityMeanIssuesPerCell": round_half_up(mean_per_cell, 1),
            "significantHotspots": sum(1 for s in spots if s["scores"]["giConfidence"]),
        },
        "heatmap": {"points": points, "maxIntensity": 1},
        "hexagons": {"type": "FeatureCollection", "features": features},
        "blindSpots": spots[: max(1, min(500, limit))],
    }
