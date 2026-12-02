from dataclasses import dataclass
from datetime import datetime, timedelta

from app.models.enums import Priority


@dataclass(frozen=True, slots=True)
class SlaMinutes:
    response_minutes: int
    resolve_minutes: int


# Politika bulunamazsa kullanılan varsayılan SLA süreleri (dakika)
DEFAULT_SLA = {
    Priority.P1: SlaMinutes(60, 8 * 60),
    Priority.P2: SlaMinutes(4 * 60, 48 * 60),
    Priority.P3: SlaMinutes(24 * 60, 5 * 24 * 60),
    Priority.P4: SlaMinutes(48 * 60, 14 * 24 * 60),
}


def sla_due_dates(reported_at: datetime, policy: SlaMinutes) -> tuple[datetime, datetime]:
    return reported_at + timedelta(minutes=policy.response_minutes), reported_at + timedelta(minutes=policy.resolve_minutes)
