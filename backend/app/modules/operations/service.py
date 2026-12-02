"""Merkez birimlerin (kamera izleme, koordinasyon) ve otomatik kaynakların (sensör, drone) raporu.

1. Kayıt vatandaş bildirimiyle aynı algoritmadan geçer (tekilleştirme, tekrar, öncelik).
2. Kameradan geldiyse kamera gözlem kaydı oluşturulur ve sorunla ilişkilendirilir.
3. `assign_team_id` verildiyse iş aynı adımda saha ekibine atanır ("auto" → sistemin önerdiği ekip)."""

from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID

from app.core.context import ServiceContext
from app.core.errors import AppError, not_found
from app.core.security import Actor
from app.geo import LatLng
from app.models import Camera, Category, Issue, Team
from app.models.enums import (
    CameraCondition,
    IssueStatus,
    LocationSource,
    MobilityImpact,
    ReportChannel,
)
from app.modules.cameras.service import add_observation
from app.modules.dispatch.service import rank_teams_for_point
from app.modules.reports.schemas import CreateReportInput, CreateReportResult
from app.modules.reports.service import create_or_merge_report
from app.modules.work_orders.service import (
    AssignCommand,
    WorkOrderResult,
    assign_and_resolve_work_order,
)
from app.schemas.base import CamelModel
from app.storage.images import IncomingFile

ASSIGNABLE = frozenset({IssueStatus.NEW, IssueStatus.VERIFIED, IssueStatus.REOPENED, IssueStatus.ON_HOLD, IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS})


@dataclass(slots=True)
class StaffReportInput:
    category_id: UUID
    latitude: float
    longitude: float
    description: str | None = None
    address_text: str | None = None
    citizen_urgency: int | None = None
    mobility_impact: MobilityImpact | None = None
    camera_id: UUID | None = None
    observed_condition: CameraCondition | None = None
    assign_team_id: UUID | Literal["auto"] | None = None
    assign_note: str | None = None
    channel: ReportChannel | None = None
    device_id: UUID | None = None
    photos: list[IncomingFile] = field(default_factory=list)


class StaffReportResult(CamelModel):
    report: CreateReportResult
    assignment: WorkOrderResult | None
    assignment_skipped: str | None


async def create_staff_report(ctx: ServiceContext, actor: Actor, data: StaffReportInput) -> StaffReportResult:
    async with ctx.sessions() as session:
        if data.camera_id:
            cam = await session.get(Camera, data.camera_id)
            if cam is None or not cam.is_active:
                raise not_found("Kamera")
        team_id: UUID | None = None
        if data.assign_team_id == "auto":
            category = await session.get(Category, data.category_id)
            if category is None:
                raise not_found("Kategori")
            ranked = await rank_teams_for_point(ctx, session, category.default_department_id, LatLng(data.latitude, data.longitude))
            team_id = ranked[0].team.id if ranked else None
        elif data.assign_team_id:
            if await session.get(Team, data.assign_team_id) is None:
                raise not_found("Ekip")
            team_id = data.assign_team_id

    channel = data.channel or (ReportChannel.CAMERA if data.camera_id else ReportChannel.STAFF_OBSERVATION)
    report = await create_or_merge_report(
        ctx,
        actor,
        CreateReportInput(
            category_id=data.category_id,
            latitude=data.latitude,
            longitude=data.longitude,
            description=data.description,
            address_text=data.address_text,
            citizen_urgency=data.citizen_urgency,
            mobility_impact=data.mobility_impact,
            camera_id=data.camera_id,
            device_id=data.device_id,
            channel=channel,
            location_source=LocationSource.MAP_PICK,
            photos=data.photos,
        ),
    )
    if data.camera_id:
        await add_observation(ctx, actor, data.camera_id, data.observed_condition or CameraCondition.OTHER, data.description, report.issue.id)

    assignment: WorkOrderResult | None = None
    skipped: str | None = None
    if data.assign_team_id and team_id is None:
        skipped = "Bu birim için uygun ekip bulunamadı."
    elif team_id:
        async with ctx.sessions() as session:
            issue = await session.get(Issue, report.issue.id)
            assert issue is not None
            status, current_team, version = issue.status, issue.assigned_team_id, issue.version
        if current_team == team_id:
            skipped = "Kayıt zaten bu ekibe atanmış."
        elif status not in ASSIGNABLE:
            skipped = "Kayıt bu durumda atanamaz."
        else:
            default_note = {
                ReportChannel.CAMERA: "Kamera izleme merkezinden gönderildi.",
                ReportChannel.IOT_SENSOR: "Sensör verisiyle otomatik gönderildi.",
                ReportChannel.DRONE: "Drone tespitiyle gönderildi.",
            }.get(channel, "Merkez gözlemiyle gönderildi.")
            try:
                assignment = await assign_and_resolve_work_order(ctx, actor, AssignCommand(report.issue.id, team_id, data.assign_note or default_note, version))
            except AppError as exc:
                skipped = exc.message
    return StaffReportResult(report=report, assignment=assignment, assignment_skipped=skipped)
