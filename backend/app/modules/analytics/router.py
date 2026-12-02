from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.core.deps import Ctx, require_roles
from app.core.errors import AppError
from app.core.security import Actor
from app.models.enums import CategoryGroup, UserRole
from app.modules.analytics.blind_spots import detect_blind_spots
from app.modules.analytics.city_health import city_health_report
from app.schemas.base import Envelope, ok

router = APIRouter(prefix="/analytics", tags=["Analitik"])
Analyst = Annotated[Actor, Depends(require_roles(UserRole.ANALYST, UserRole.ADMIN, UserRole.DEPT_MANAGER, UserRole.OPERATOR))]


def _dept(actor: Actor) -> UUID | None:
    """Birim yöneticisi yalnızca kendi biriminin verisini görür"""
    return actor.department_id if actor.role == UserRole.DEPT_MANAGER else None


def _csv_uuid(raw: str | None) -> list[UUID] | None:
    if not raw:
        return None
    try:
        return [UUID(v.strip()) for v in raw.split(",") if v.strip()][:50]
    except ValueError as exc:
        raise AppError("VALIDATION_ERROR", "categoryIds geçersiz.") from exc


def _csv_groups(raw: str | None) -> list[CategoryGroup] | None:
    if not raw:
        return None
    try:
        return [CategoryGroup(v.strip()) for v in raw.split(",") if v.strip()][:10]
    except ValueError as exc:
        raise AppError("VALIDATION_ERROR", "groups geçersiz.") from exc


@router.get("/blind-spots", response_model=Envelope[dict[str, Any]])
async def blind_spots(
    actor: Analyst,
    ctx: Ctx,
    days: Annotated[int, Query(ge=1, le=365)] = 30,
    resolution: Annotated[int, Query(ge=7, le=10)] = 9,
    category_ids: Annotated[str | None, Query(alias="categoryIds")] = None,
    groups: str | None = None,
    min_score: Annotated[float, Query(alias="minScore", ge=0, le=100)] = 35,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    include_backlog: Annotated[bool, Query(alias="includeBacklog")] = True,
) -> Envelope[dict[str, Any]]:
    """Kör nokta analizi: H3 yoğunluk skoru + Getis-Ord Gi* + ısı haritası katmanı"""
    return ok(
        await detect_blind_spots(
            ctx,
            days=days,
            resolution=resolution,
            category_ids=_csv_uuid(category_ids),
            groups=_csv_groups(groups),
            department_id=_dept(actor),
            min_score=min_score,
            limit=limit,
            include_backlog=include_backlog,
        )
    )


@router.get("/city-health", response_model=Envelope[dict[str, Any]])
async def city_health(actor: Analyst, ctx: Ctx, days: Annotated[int, Query(ge=7, le=365)] = 90) -> Envelope[dict[str, Any]]:
    """Kent Sağlığı Raporu: KPI, eğilim, mahalle yoğunluğu, ekip süreleri, hava–arıza ilişkisi, kestirimci bakım"""
    return ok(await city_health_report(ctx, days=days, department_id=_dept(actor)))
