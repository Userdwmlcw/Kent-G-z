from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID

from pydantic import Field

from app.models.enums import (
    IssueStatus,
    LocationSource,
    MobilityImpact,
    Priority,
    ReportChannel,
)
from app.schemas.base import CamelModel
from app.storage.images import IncomingFile


@dataclass(slots=True)
class CreateReportInput:
    category_id: UUID
    latitude: float
    longitude: float
    description: str | None = None
    address_text: str | None = None
    location_accuracy_m: float | None = None
    location_source: LocationSource | None = None
    citizen_urgency: int | None = None  # 1 düşük · 2 normal · 3 acil
    is_anonymous: bool = False
    channel: ReportChannel | None = None
    idempotency_key: str | None = None
    photos: list[IncomingFile] = field(default_factory=list)
    mobility_impact: MobilityImpact | None = None
    camera_id: UUID | None = None
    device_id: UUID | None = None


class ReportFields(CamelModel):
    """JSON veya multipart formdan gelen bildirim alanları"""

    category_id: UUID
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    description: str | None = Field(None, max_length=2000)
    address_text: str | None = Field(None, max_length=255)
    location_accuracy_m: float | None = Field(None, ge=0, le=10000)
    location_source: LocationSource | None = None
    citizen_urgency: int | None = Field(None, ge=1, le=3)
    is_anonymous: bool = False
    channel: Literal[ReportChannel.WEB, ReportChannel.PWA] | None = None
    mobility_impact: MobilityImpact | None = None


class CategoryRef(CamelModel):
    id: UUID
    code: str
    name: str


class IssueSummary(CamelModel):
    id: UUID
    tracking_code: str
    status: IssueStatus
    priority: Priority
    priority_score: float
    report_count: int
    support_count: int
    category: CategoryRef
    latitude: float
    longitude: float
    neighbourhood: str | None


class MergeInfo(CamelModel):
    distance_m: float
    previous_priority_score: float
    priority_escalated: bool


class RecurrenceInfo(CamelModel):
    previous_issue_id: UUID
    previous_tracking_code: str
    recurrence_index: int


class TriageBrief(CamelModel):
    score: int
    level: str
    signals: list[str]


class CreateReportResult(CamelModel):
    outcome: Literal["CREATED", "MERGED", "ALREADY_REPORTED"]
    replayed: bool
    report_id: UUID | None
    issue: IssueSummary
    merge: MergeInfo | None
    recurrence: RecurrenceInfo | None
    priority_breakdown: dict[str, float] | None
    photo_count: int
    nearby_field_staff_notified: int
    triage: TriageBrief | None = None


class DuplicateCheckIn(CamelModel):
    category_id: UUID
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class NearbyCandidate(CamelModel):
    issue_id: UUID
    tracking_code: str
    title: str
    status: IssueStatus
    distance_m: float
    report_count: int
    support_count: int
