"""Çekirdek: Issue (gerçek dünyadaki tekil sorun) ve Report (tek bir bildirim) + iş akışı kayıtları."""

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Float,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, TimestampMixin
from app.models._types import PK, enum_col, fk, location_column
from app.models.catalog import Category
from app.models.enums import (
    AttachmentKind,
    IssueStatus,
    LocationSource,
    MobilityImpact,
    Priority,
    ReportChannel,
    ResolutionAction,
)
from app.models.identity import Department, Team, User

if TYPE_CHECKING:
    from app.models.geo import Neighbourhood


class Issue(TimestampMixin, Base):
    __tablename__ = "issues"
    __table_args__ = (
        Index(None, "location", postgresql_using="gist"),
        Index(None, "status", "department_id"),
        Index(None, "category_id", "first_reported_at"),
        Index(None, "h3_r9", "category_id"),
        Index(None, "h3_r10", "category_id"),
        Index(None, "assigned_team_id", "status"),
        Index(None, "first_reported_at"),
        CheckConstraint("urgency_score IS NULL OR urgency_score BETWEEN 1 AND 10", name="urgency_range"),
    )

    id: Mapped[PK]
    tracking_code: Mapped[str] = mapped_column(String(16), unique=True)
    category_id: Mapped[UUID] = mapped_column(fk("categories.id", ondelete="RESTRICT"))
    status: Mapped[IssueStatus] = mapped_column(enum_col(IssueStatus, "issue_status"), default=IssueStatus.NEW)
    priority: Mapped[Priority] = mapped_column(enum_col(Priority, "priority"), default=Priority.P3)
    priority_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal(0))
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location: Mapped[Any | None] = location_column()
    h3_r7: Mapped[str] = mapped_column(String(16))
    h3_r9: Mapped[str] = mapped_column(String(16))
    h3_r10: Mapped[str] = mapped_column(String(16))
    address_text: Mapped[str | None] = mapped_column(String(255))
    neighbourhood_id: Mapped[UUID | None] = mapped_column(fk("neighbourhoods.id", ondelete="SET NULL"))
    department_id: Mapped[UUID] = mapped_column(fk("departments.id", ondelete="RESTRICT"))
    assigned_team_id: Mapped[UUID | None] = mapped_column(fk("teams.id", ondelete="SET NULL"))
    report_count: Mapped[int] = mapped_column(Integer, default=1)
    support_count: Mapped[int] = mapped_column(Integer, default=0)
    merged_into_id: Mapped[UUID | None] = mapped_column(fk("issues.id", ondelete="SET NULL"))
    recurrence_of_id: Mapped[UUID | None] = mapped_column(fk("issues.id", ondelete="SET NULL"))
    recurrence_index: Mapped[int] = mapped_column(SmallInteger, default=0)
    weather_alert_id: Mapped[UUID | None] = mapped_column(fk("weather_alerts.id", ondelete="SET NULL"))
    near_critical_facility: Mapped[bool] = mapped_column(Boolean, default=False)
    resolution_note: Mapped[str | None] = mapped_column(Text)
    resolution_actions: Mapped[list[ResolutionAction]] = mapped_column(
        ARRAY(enum_col(ResolutionAction, "resolution_action")), default=list, server_default=text("'{}'")
    )
    mobility_impact: Mapped[MobilityImpact | None] = mapped_column(enum_col(MobilityImpact, "mobility_impact"))
    urgency_score: Mapped[int | None] = mapped_column(SmallInteger)
    origin_channel: Mapped[ReportChannel] = mapped_column(enum_col(ReportChannel, "report_channel"), default=ReportChannel.WEB)
    resolved_by_id: Mapped[UUID | None] = mapped_column(fk("users.id", ondelete="SET NULL"))
    first_reported_at: Mapped[datetime]
    last_reported_at: Mapped[datetime]
    verified_at: Mapped[datetime | None]
    assigned_at: Mapped[datetime | None]
    started_at: Mapped[datetime | None]
    resolved_at: Mapped[datetime | None]
    closed_at: Mapped[datetime | None]
    sla_response_due: Mapped[datetime | None]
    sla_resolve_due: Mapped[datetime | None]
    sla_breached: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)  # iyimser kilitleme

    category: Mapped[Category] = relationship(lazy="raise")
    department: Mapped[Department] = relationship(lazy="raise")
    assigned_team: Mapped[Team | None] = relationship(lazy="raise")
    neighbourhood: Mapped["Neighbourhood | None"] = relationship(lazy="raise")


class Report(CreatedAtMixin, Base):
    __tablename__ = "reports"
    __table_args__ = (
        UniqueConstraint("reporter_id", "idempotency_key"),
        Index(None, "issue_id"),
        Index(None, "reporter_id", "created_at"),
    )

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    reporter_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="RESTRICT"))
    is_anonymous: Mapped[bool] = mapped_column(Boolean, default=False)
    category_id: Mapped[UUID] = mapped_column(fk("categories.id", ondelete="RESTRICT"))
    description: Mapped[str | None] = mapped_column(Text)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location_accuracy_m: Mapped[float | None] = mapped_column(Float)
    location_source: Mapped[LocationSource] = mapped_column(enum_col(LocationSource, "location_source"), default=LocationSource.MAP_PICK)
    citizen_urgency: Mapped[int] = mapped_column(SmallInteger, default=2)
    channel: Mapped[ReportChannel] = mapped_column(enum_col(ReportChannel, "report_channel"), default=ReportChannel.WEB)
    mobility_impact: Mapped[MobilityImpact | None] = mapped_column(enum_col(MobilityImpact, "mobility_impact"))
    ai_urgency: Mapped[int | None] = mapped_column(SmallInteger)
    ai_signals: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    camera_id: Mapped[UUID | None] = mapped_column(fk("cameras.id", ondelete="SET NULL"))
    device_id: Mapped[UUID | None] = mapped_column(fk("devices.id", ondelete="SET NULL"))
    was_merged: Mapped[bool] = mapped_column(Boolean, default=False)
    merge_distance_m: Mapped[float | None] = mapped_column(Float)
    idempotency_key: Mapped[str | None] = mapped_column(String(64))

    issue: Mapped[Issue] = relationship(lazy="raise")
    reporter: Mapped[User] = relationship(lazy="raise")
    category: Mapped[Category] = relationship(lazy="raise")


class IssueSupport(CreatedAtMixin, Base):
    """ "Ben de gördüm" desteği — kullanıcı başına bir kez"""

    __tablename__ = "issue_supports"

    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="CASCADE"), primary_key=True)


class Attachment(CreatedAtMixin, Base):
    __tablename__ = "attachments"
    __table_args__ = (Index(None, "issue_id", "kind"), Index(None, "sha256"))

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    report_id: Mapped[UUID | None] = mapped_column(fk("reports.id", ondelete="SET NULL"))
    uploaded_by: Mapped[UUID] = mapped_column(fk("users.id", ondelete="RESTRICT"))
    kind: Mapped[AttachmentKind] = mapped_column(enum_col(AttachmentKind, "attachment_kind"))
    storage_key: Mapped[str] = mapped_column(String(255), unique=True)
    mime_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))


class IssueStatusHistory(CreatedAtMixin, Base):
    """Tüm durum değişimleri — süre analizlerinin kaynağı"""

    __tablename__ = "issue_status_history"
    __table_args__ = (Index(None, "issue_id", "created_at"),)

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    from_status: Mapped[IssueStatus | None] = mapped_column(enum_col(IssueStatus, "issue_status"))
    to_status: Mapped[IssueStatus] = mapped_column(enum_col(IssueStatus, "issue_status"))
    changed_by: Mapped[UUID | None] = mapped_column(fk("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(Text)


class Assignment(Base):
    __tablename__ = "assignments"
    __table_args__ = (Index(None, "issue_id"), Index(None, "team_id", "assigned_at"))

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    team_id: Mapped[UUID] = mapped_column(fk("teams.id", ondelete="RESTRICT"))
    assigned_by_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="RESTRICT"))
    note: Mapped[str | None] = mapped_column(Text)
    assigned_at: Mapped[datetime]
    unassigned_at: Mapped[datetime | None]

    team: Mapped[Team] = relationship(lazy="raise")


class Comment(CreatedAtMixin, Base):
    __tablename__ = "comments"
    __table_args__ = (Index(None, "issue_id", "created_at"),)

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    author_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="RESTRICT"))
    body: Mapped[str] = mapped_column(Text)
    is_internal: Mapped[bool] = mapped_column(Boolean, default=False)  # true ise vatandaş görmez


class CitizenFeedback(CreatedAtMixin, Base):
    __tablename__ = "citizen_feedback"
    __table_args__ = (UniqueConstraint("issue_id", "user_id"), CheckConstraint("rating BETWEEN 1 AND 5", name="rating_range"))

    id: Mapped[PK]
    issue_id: Mapped[UUID] = mapped_column(fk("issues.id", ondelete="CASCADE"))
    user_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="CASCADE"))
    rating: Mapped[int] = mapped_column(SmallInteger)
    is_resolved_confirmed: Mapped[bool] = mapped_column(Boolean)
    comment: Mapped[str | None] = mapped_column(Text)
