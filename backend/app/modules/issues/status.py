"""Durum makinesi ve harita sınıfları."""

from typing import Literal

from app.core.errors import AppError
from app.models.enums import IssueStatus, Priority, UserRole

OPEN_STATUSES: tuple[IssueStatus, ...] = (
    IssueStatus.NEW,
    IssueStatus.VERIFIED,
    IssueStatus.ASSIGNED,
    IssueStatus.IN_PROGRESS,
    IssueStatus.ON_HOLD,
    IssueStatus.REOPENED,
)
RESOLVED_STATUSES: tuple[IssueStatus, ...] = (IssueStatus.RESOLVED, IssueStatus.CLOSED)
EXCLUDED_FROM_STATS: tuple[IssueStatus, ...] = (IssueStatus.REJECTED, IssueStatus.DUPLICATE)

_DISPATCH = frozenset({UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN})
_FIELD = frozenset({UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ADMIN})
_HOLD = _DISPATCH | {UserRole.FIELD_AGENT}
_CLOSE = _DISPATCH | {UserRole.CITIZEN}

# kaynak → hedef → bu geçişi yapabilecek roller
TRANSITIONS: dict[IssueStatus, dict[IssueStatus, frozenset[UserRole]]] = {
    IssueStatus.NEW: {IssueStatus.VERIFIED: _DISPATCH, IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.REJECTED: _DISPATCH, IssueStatus.DUPLICATE: _DISPATCH},
    IssueStatus.VERIFIED: {IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.REJECTED: _DISPATCH, IssueStatus.DUPLICATE: _DISPATCH, IssueStatus.ON_HOLD: _DISPATCH},
    IssueStatus.ASSIGNED: {IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.IN_PROGRESS: _FIELD, IssueStatus.RESOLVED: _FIELD, IssueStatus.ON_HOLD: _HOLD},
    IssueStatus.IN_PROGRESS: {IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.RESOLVED: _FIELD, IssueStatus.ON_HOLD: _HOLD},
    IssueStatus.ON_HOLD: {IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.IN_PROGRESS: _FIELD},
    IssueStatus.RESOLVED: {IssueStatus.CLOSED: _CLOSE, IssueStatus.REOPENED: _CLOSE},
    IssueStatus.REOPENED: {IssueStatus.ASSIGNED: _DISPATCH, IssueStatus.REJECTED: _DISPATCH},
}


def allowed_transitions(current: IssueStatus, role: UserRole) -> list[IssueStatus]:
    return [to for to, roles in TRANSITIONS.get(current, {}).items() if role in roles]


def assert_transition(current: IssueStatus, to: IssueStatus, role: UserRole) -> None:
    roles = TRANSITIONS.get(current, {}).get(to)
    if roles is None:
        raise AppError("INVALID_TRANSITION", f"{current} durumundan {to} durumuna geçilemez.")
    if role not in roles:
        raise AppError("FORBIDDEN", f"{role} rolü {current} → {to} geçişini yapamaz.")


Lifecycle = Literal["FIRST_TIME", "RECURRING", "RESOLVED"]
Urgency = Literal["CRITICAL", "HIGH", "NORMAL", "RESOLVED"]


def lifecycle_of(status: IssueStatus, recurrence_index: int) -> Lifecycle:
    """Harita dolgu rengi: ilk kez (mavi) · tekrar eden (mor) · çözüldü (yeşil)"""
    if status in RESOLVED_STATUSES:
        return "RESOLVED"
    return "RECURRING" if recurrence_index > 0 else "FIRST_TIME"


def urgency_of(priority: Priority, status: IssueStatus) -> Urgency:
    """Kritik = kırmızı, Yüksek = turuncu, Normal = mavi, Çözüldü = yeşil"""
    if status in RESOLVED_STATUSES:
        return "RESOLVED"
    if priority == Priority.P1:
        return "CRITICAL"
    if priority == Priority.P2:
        return "HIGH"
    return "NORMAL"


STATUS_LABELS = {
    IssueStatus.NEW: "Yeni",
    IssueStatus.VERIFIED: "Doğrulandı",
    IssueStatus.ASSIGNED: "Ekibe atandı",
    IssueStatus.IN_PROGRESS: "Çalışma sürüyor",
    IssueStatus.ON_HOLD: "Beklemede",
    IssueStatus.RESOLVED: "Çözüldü",
    IssueStatus.CLOSED: "Kapatıldı",
    IssueStatus.REJECTED: "Reddedildi",
    IssueStatus.DUPLICATE: "Mükerrer",
    IssueStatus.REOPENED: "Yeniden açıldı",
}


def _dms(value: float, pos: str, neg: str) -> str:
    hemi = pos if value >= 0 else neg
    a = abs(value)
    deg = int(a)
    mf = (a - deg) * 60
    minutes = int(mf)
    seconds = (mf - minutes) * 60
    return f"{deg}°{minutes:02d}'{seconds:04.1f}\"{hemi}"


def geo_reference(latitude: float, longitude: float) -> dict[str, object]:
    """Koordinatın ekiplere aktarılabilir biçimleri (ondalık, DMS, harita bağlantıları)"""
    lat, lng = f"{latitude:.6f}", f"{longitude:.6f}"
    return {
        "latitude": latitude,
        "longitude": longitude,
        "decimal": f"{lat}, {lng}",
        "dms": f"{_dms(latitude, 'N', 'S')} {_dms(longitude, 'E', 'W')}",
        "googleMapsUrl": f"https://www.google.com/maps/search/?api=1&query={lat}%2C{lng}",
        "directionsUrl": f"https://www.google.com/maps/dir/?api=1&destination={lat}%2C{lng}&travelmode=driving",
        "osmUrl": f"https://www.openstreetmap.org/?mlat={lat}&mlon={lng}#map=18/{lat}/{lng}",
    }
