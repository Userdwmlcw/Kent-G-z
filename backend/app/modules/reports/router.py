from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.deps import Ctx, CurrentActor, Session
from app.core.forms import idempotency_key, read_body, validate
from app.core.ratelimit import rate_limit
from app.geo import LatLng
from app.models import Issue, Report
from app.models.enums import IssueStatus, Priority
from app.modules.reports import service
from app.modules.reports.schemas import (
    CreateReportInput,
    CreateReportResult,
    DuplicateCheckIn,
    NearbyCandidate,
    ReportFields,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/reports", tags=["Bildirim"])


class Candidates(CamelModel):
    candidates: list[NearbyCandidate]


@router.post("/check-duplicates", response_model=Envelope[Candidates])
async def check_duplicates(body: DuplicateCheckIn, actor: CurrentActor, ctx: Ctx) -> Envelope[Candidates]:
    return ok(Candidates(candidates=await service.find_nearby_open(ctx, body.category_id, LatLng(body.latitude, body.longitude))))


@router.post(
    "",
    response_model=Envelope[CreateReportResult],
    responses={201: {"description": "Yeni kayıt açıldı"}, 200: {"description": "Mevcut kayda eklendi / tekrar gönderim"}},
    dependencies=[Depends(rate_limit("reports", 30, 3600))],
    openapi_extra={"requestBody": {"content": {"application/json": {}, "multipart/form-data": {}}}},
)
async def create_report(request: Request, response: Response, actor: CurrentActor, ctx: Ctx) -> Envelope[CreateReportResult]:
    """Yeni bildirim — `application/json` (fotoğrafsız) veya `multipart/form-data` (+ `photos` dosyaları)."""
    s = ctx.settings
    body = await read_body(request, file_fields=("photos",), max_files=s.max_photos_per_request, max_file_mb=s.max_upload_mb)
    fields = validate(ReportFields, body.fields)
    data = CreateReportInput(
        **fields.model_dump(exclude_none=True, by_alias=False), idempotency_key=idempotency_key(request), photos=body.files.get("photos", [])
    )
    result = await service.create_or_merge_report(ctx, actor, data)
    response.status_code = 201 if result.outcome == "CREATED" and not result.replayed else 200
    return ok(result)


class MyIssue(CamelModel):
    id: UUID
    tracking_code: str
    title: str
    status: IssueStatus
    priority: Priority
    report_count: int
    resolved_at: datetime | None
    category: dict[str, str]


class MyReport(CamelModel):
    id: UUID
    created_at: datetime
    was_merged: bool
    issue: MyIssue


class MyReports(CamelModel):
    items: list[MyReport]
    next_cursor: UUID | None


@router.get("/mine", response_model=Envelope[MyReports])
async def my_reports(actor: CurrentActor, session: Session, limit: Annotated[int, Query(ge=1, le=100)] = 20, cursor: UUID | None = None) -> Envelope[MyReports]:
    q = (
        select(Report)
        .options(selectinload(Report.issue).selectinload(Issue.category))
        .where(Report.reporter_id == actor.id)
        .order_by(Report.id.desc())
        .limit(limit + 1)
    )
    if cursor:
        q = q.where(Report.id < cursor)
    rows = list((await session.scalars(q)).all())
    page = rows[:limit]
    items = [
        MyReport(
            id=r.id,
            created_at=r.created_at,
            was_merged=r.was_merged,
            issue=MyIssue(
                id=r.issue.id,
                tracking_code=r.issue.tracking_code,
                title=r.issue.title,
                status=r.issue.status,
                priority=r.issue.priority,
                report_count=r.issue.report_count,
                resolved_at=r.issue.resolved_at,
                category={"code": r.issue.category.code, "nameTr": r.issue.category.name_tr},
            ),
        )
        for r in page
    ]
    return ok(MyReports(items=items, next_cursor=page[-1].id if len(rows) > limit else None))
