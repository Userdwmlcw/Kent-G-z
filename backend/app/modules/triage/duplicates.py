"""MÜKERRER KAYIT TESPİTİ

Aynı kategori grubundaki açık kayıtlar, kategorinin birleştirme yarıçapının 4 katı (en az 200 m)
içinde aranır ve üç sinyal birleştirilir:

    benzerlik = 0,5 × yakınlık + 0,3 × metin benzerliği + 0,2 × aynı kategori
      yakınlık         = 1 − mesafe / arama yarıçapı
      metin benzerliği = min(1, 2 × Jaccard(gövdeler))   (açıklama ve başlıklar)

    ≥ 0,6 → "muhtemel mükerrer" (operatör birleştirmeyi onaylar)."""

from uuid import UUID

from sqlalchemy import func, select

from app.core.context import ServiceContext
from app.core.errors import not_found
from app.core.mathutil import iround, round_half_up
from app.geo import LatLng
from app.geo.sql import distance_m, within
from app.models import Category, Issue, Report
from app.models.enums import IssueStatus
from app.modules.issues.status import OPEN_STATUSES
from app.modules.triage.text import jaccard, stems
from app.schemas.base import CamelModel


class DuplicateCandidate(CamelModel):
    issue_id: UUID
    tracking_code: str
    title: str
    status: IssueStatus
    category_code: str
    distance_m: int
    text_similarity: float
    score: float
    likely: bool
    reasons: list[str]


async def find_duplicate_suspects(
    ctx: ServiceContext, category_id: UUID, point: LatLng, text: str | None = None, exclude_issue_id: UUID | None = None, limit: int = 5
) -> list[DuplicateCandidate]:
    async with ctx.sessions() as session:
        category = await session.get(Category, category_id)
        if category is None:
            raise not_found("Kategori")
        radius = max(200, (category.dedup_radius_m or ctx.settings.default_dedup_radius_m) * 4)
        report_text = (
            select(func.string_agg(Report.description, " "))
            .where(Report.issue_id == Issue.id, Report.description.is_not(None))
            .correlate(Issue)
            .scalar_subquery()
        )
        dist = distance_m(Issue.location, point).label("d")
        q = (
            select(Issue.id, Issue.tracking_code, Issue.title, Issue.status, Issue.category_id, Category.code, Issue.description, report_text, dist)
            .join(Category, Category.id == Issue.category_id)
            .where(Category.group == category.group, Issue.merged_into_id.is_(None), Issue.status.in_(OPEN_STATUSES), within(Issue.location, point, radius))
            .order_by(dist)
            .limit(20)
        )
        if exclude_issue_id:
            q = q.where(Issue.id != exclude_issue_id)
        rows = (await session.execute(q)).all()

    text_stems = stems(text or "")
    out: list[DuplicateCandidate] = []
    for r in rows:
        d = float(r.d)
        proximity = max(0.0, 1 - d / radius)
        other = stems(" ".join([r.title, r.description or "", r[7] or ""]))
        sim = min(1.0, 2 * jaccard(text_stems, other)) if text_stems else 0.0
        same = 1 if r.category_id == category_id else 0
        score = 0.5 * proximity + 0.3 * sim + 0.2 * same
        reasons = [f"{iround(d)} m uzaklıkta", "Aynı kategori" if same else "Aynı kategori grubu"]
        if sim >= 0.2:
            reasons.append(f"Açıklama benzerliği %{iround(sim * 100)}")
        out.append(
            DuplicateCandidate(
                issue_id=r.id,
                tracking_code=r.tracking_code,
                title=r.title,
                status=r.status,
                category_code=r.code,
                distance_m=iround(d),
                text_similarity=round_half_up(sim, 2),
                score=round_half_up(score, 2),
                likely=score >= 0.6,
                reasons=reasons,
            )
        )
    out.sort(key=lambda c: -c.score)
    return out[:limit]
