"""Sorun kayıtlarının API gösterimi (komuta haritası, akış, ayrıntı)."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, select
from sqlalchemy.orm import selectinload

from app.models import Issue
from app.models.enums import (
    CategoryGroup,
    IssueStatus,
    MobilityImpact,
    Priority,
    ReportChannel,
    ResolutionAction,
)
from app.modules.issues.status import (
    OPEN_STATUSES,
    STATUS_LABELS,
    Lifecycle,
    Urgency,
    lifecycle_of,
    urgency_of,
)
from app.schemas.base import CamelModel


class IssueCategory(CamelModel):
    code: str
    name: str
    group: CategoryGroup
    color: str | None
    icon: str | None
    winter_ops: bool


class TeamBrief(CamelModel):
    id: UUID
    name: str


class IssueListItem(CamelModel):
    id: UUID
    tracking_code: str
    title: str
    status: IssueStatus
    status_label: str
    priority: Priority
    priority_score: float
    urgency: Urgency
    lifecycle: Lifecycle
    recurrence_index: int
    mobility_impact: MobilityImpact | None
    origin_channel: ReportChannel
    urgency_score: int | None
    latitude: float
    longitude: float
    category: IssueCategory
    neighbourhood: str | None
    report_count: int
    support_count: int
    first_reported_at: datetime
    last_reported_at: datetime
    resolved_at: datetime | None
    sla_resolve_due: datetime | None
    sla_breached: bool
    near_critical_facility: bool
    assigned_team: TeamBrief | None
    version: int
    updated_at: datetime


def issue_query() -> Select[Issue]:
    return select(Issue).options(selectinload(Issue.category), selectinload(Issue.neighbourhood), selectinload(Issue.assigned_team))


def to_list_item(i: Issue, now: datetime) -> IssueListItem:
    is_open = i.status in OPEN_STATUSES
    return IssueListItem(
        id=i.id,
        tracking_code=i.tracking_code,
        title=i.title,
        status=i.status,
        status_label=STATUS_LABELS[i.status],
        priority=i.priority,
        priority_score=float(i.priority_score),
        urgency=urgency_of(i.priority, i.status),
        lifecycle=lifecycle_of(i.status, i.recurrence_index),
        recurrence_index=i.recurrence_index,
        mobility_impact=i.mobility_impact,
        origin_channel=i.origin_channel,
        urgency_score=i.urgency_score,
        latitude=i.latitude,
        longitude=i.longitude,
        category=IssueCategory(
            code=i.category.code,
            name=i.category.name_tr,
            group=i.category.group,
            color=i.category.color,
            icon=i.category.icon,
            winter_ops=i.category.winter_ops,
        ),
        neighbourhood=i.neighbourhood.name if i.neighbourhood else None,
        report_count=i.report_count,
        support_count=i.support_count,
        first_reported_at=i.first_reported_at,
        last_reported_at=i.last_reported_at,
        resolved_at=i.resolved_at,
        sla_resolve_due=i.sla_resolve_due,
        sla_breached=i.sla_breached or (is_open and i.sla_resolve_due is not None and i.sla_resolve_due < now),
        near_critical_facility=i.near_critical_facility,
        assigned_team=TeamBrief(id=i.assigned_team.id, name=i.assigned_team.name) if i.assigned_team else None,
        version=i.version,
        updated_at=i.updated_at,
    )


class IssueListSummary(CamelModel):
    total: int
    by_urgency: dict[str, int]
    by_lifecycle: dict[str, int]
    sla_breached: int


class IssueList(CamelModel):
    items: list[IssueListItem]
    summary: IssueListSummary
    generated_at: datetime


class ReportItem(CamelModel):
    id: UUID
    created_at: datetime
    description: str | None
    citizen_urgency: int
    channel: ReportChannel
    was_merged: bool
    merge_distance_m: float | None
    camera: dict[str, Any] | None
    ai_urgency: int | None
    ai_signals: list[dict[str, Any]] | None


class AttachmentItem(CamelModel):
    id: UUID
    kind: str
    source: ReportChannel | None
    url: str
    created_at: datetime


class HistoryItem(CamelModel):
    from_: IssueStatus | None = None
    to: IssueStatus
    label: str
    note: str | None
    at: datetime
    actor_role: str | None

    model_config = {**CamelModel.model_config, "alias_generator": lambda n: "from" if n == "from_" else CamelModel.model_config["alias_generator"](n)}  # type: ignore[misc,operator]


class ChainItem(CamelModel):
    id: UUID
    tracking_code: str
    first_reported_at: datetime
    resolved_at: datetime | None


class IssueDetail(IssueListItem):
    description: str | None
    address_text: str | None
    resolution_note: str | None
    resolution_actions: list[ResolutionAction]
    assigned_at: datetime | None
    started_at: datetime | None
    department: dict[str, Any]
    weather_alert: dict[str, Any] | None
    geo: dict[str, Any]
    reports: list[ReportItem]
    attachments: list[AttachmentItem]
    history: list[HistoryItem]
    recurrence_chain: list[ChainItem]
