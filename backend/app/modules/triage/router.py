from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy import select

from app.core.deps import Ctx, CurrentActor, Session, require_roles
from app.core.errors import forbidden, not_found
from app.core.ratelimit import rate_limit
from app.core.security import Actor
from app.geo import LatLng
from app.models import Category, Issue, Report
from app.models.enums import MobilityImpact, UserRole
from app.modules.triage.classifier import TriageCategory, triage
from app.modules.triage.duplicates import DuplicateCandidate, find_duplicate_suspects
from app.modules.triage.merge import MergeResult, merge_issues
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(tags=["Akıllı sınıflandırma"])


class AnalyzeIn(CamelModel):
    category_id: UUID
    text: str | None = Field(None, max_length=2000)
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    mobility_impact: MobilityImpact | None = None


class SignalOut(CamelModel):
    label: str
    kind: str
    points: int
    term: str


class UrgencyOut(CamelModel):
    score: int
    level: str
    base: float
    signals: list[SignalOut]


class AnalyzeOut(CamelModel):
    urgency: UrgencyOut
    suggested_category: dict[str, Any] | None
    detected_mobility_impact: MobilityImpact | None
    duplicates: list[DuplicateCandidate]


@router.post("/triage/analyze", response_model=Envelope[AnalyzeOut], dependencies=[Depends(rate_limit("triage", 60, 60))])
async def analyze(body: AnalyzeIn, actor: CurrentActor, session: Session, ctx: Ctx) -> Envelope[AnalyzeOut]:
    """Bildirim formunda canlı analiz: aciliyet (1–10) + gerekçeler, kategori önerisi, ulaşım etkisi, mükerrer şüphelileri"""
    category = await session.get(Category, body.category_id)
    if category is None:
        raise not_found("Kategori")
    r = triage(body.text, TriageCategory(category.code, category.base_weight, category.winter_ops), body.mobility_impact)
    suggested = None
    if r.suggested_category:
        cat = await session.scalar(select(Category).where(Category.code == r.suggested_category.code))
        if cat:
            suggested = {
                "id": cat.id,
                "code": cat.code,
                "nameTr": cat.name_tr,
                "confidence": r.suggested_category.confidence,
                "terms": r.suggested_category.terms,
            }
    duplicates = (
        await find_duplicate_suspects(ctx, body.category_id, LatLng(body.latitude, body.longitude), body.text)
        if body.latitude is not None and body.longitude is not None
        else []
    )
    return ok(
        AnalyzeOut(
            urgency=UrgencyOut(
                score=r.score, level=r.level, base=r.base, signals=[SignalOut(label=s.label, kind=s.kind, points=s.points, term=s.term) for s in r.signals]
            ),
            suggested_category=suggested,
            detected_mobility_impact=r.detected_mobility_impact,
            duplicates=duplicates,
        )
    )


class DuplicateList(CamelModel):
    items: list[DuplicateCandidate]


@router.get("/issues/{issue_id}/duplicates", response_model=Envelope[DuplicateList])
async def duplicates(
    issue_id: UUID,
    actor: Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN))],
    session: Session,
    ctx: Ctx,
) -> Envelope[DuplicateList]:
    """Operatör paneli: bu kayıtla mükerrer olabilecek açık kayıtlar"""
    issue = await session.get(Issue, issue_id)
    if issue is None:
        raise not_found("Sorun kaydı")
    if actor.role == UserRole.DEPT_MANAGER and actor.department_id != issue.department_id:
        raise forbidden()
    texts = (await session.scalars(select(Report.description).where(Report.issue_id == issue_id).limit(5))).all()
    text = " ".join(t for t in [issue.description, *texts] if t)
    items = await find_duplicate_suspects(ctx, issue.category_id, LatLng(issue.latitude, issue.longitude), text, exclude_issue_id=issue_id)
    return ok(DuplicateList(items=items))


class MergeIn(CamelModel):
    target_issue_id: UUID


@router.post("/issues/{issue_id}/merge", response_model=Envelope[MergeResult])
async def merge(
    issue_id: UUID, body: MergeIn, actor: Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN))], ctx: Ctx
) -> Envelope[MergeResult]:
    return ok(await merge_issues(ctx, actor, issue_id, body.target_issue_id))
