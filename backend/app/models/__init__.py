"""Tüm modeller — Alembic'in meta veriyi görebilmesi için burada içe aktarılır."""

from app.models.catalog import Category, SlaPolicy
from app.models.field_ops import (
    Camera,
    CameraObservation,
    ContainerReading,
    Device,
    Drone,
    DroneDetection,
    DroneMission,
    WasteContainer,
)
from app.models.geo import CriticalFacility, District, Neighbourhood
from app.models.identity import Department, RefreshToken, Team, TeamMember, User
from app.models.issues import (
    Assignment,
    Attachment,
    CitizenFeedback,
    Comment,
    Issue,
    IssueStatusHistory,
    IssueSupport,
    Report,
)
from app.models.system import (
    AuditLog,
    Notification,
    RecurringHotspot,
    WeatherAlert,
    WeatherObservation,
)

__all__ = [
    "Assignment",
    "Attachment",
    "AuditLog",
    "Camera",
    "CameraObservation",
    "Category",
    "CitizenFeedback",
    "Comment",
    "ContainerReading",
    "CriticalFacility",
    "Department",
    "Device",
    "District",
    "Drone",
    "DroneDetection",
    "DroneMission",
    "Issue",
    "IssueStatusHistory",
    "IssueSupport",
    "Neighbourhood",
    "Notification",
    "RecurringHotspot",
    "RefreshToken",
    "Report",
    "SlaPolicy",
    "Team",
    "TeamMember",
    "User",
    "WasteContainer",
    "WeatherAlert",
    "WeatherObservation",
]
