"""Demo yardımcısı: sahadaki ekiplerin ve uçuştaki dronların son konum zamanını "şimdi" yapar.

Seed'den 45 dakika sonra ekipler "sahada", 10 dakika sonra dronlar "bağlantıda" sayılmaz;
sunum öncesi `uv run python -m scripts.refresh_field` çalıştırın."""

import asyncio
from datetime import UTC, datetime

from sqlalchemy import update

from app.core.config import get_settings
from app.main import build_context
from app.models import Drone, Team
from app.models.enums import DroneStatus, TeamDutyStatus


async def main() -> None:
    settings = get_settings()
    if settings.is_production:
        raise SystemExit("Üretimde çalıştırılamaz.")
    ctx = build_context(settings)
    now = datetime.now(UTC)
    async with ctx.sessions.begin() as s:
        teams = await s.execute(update(Team).where(Team.duty_status != TeamDutyStatus.OFF_DUTY, Team.last_latitude.is_not(None)).values(last_location_at=now))
        drones = await s.execute(update(Drone).where(Drone.status == DroneStatus.IN_FLIGHT).values(last_telemetry_at=now))
    await ctx.sessions.kw["bind"].dispose()
    print(f"✅ {teams.rowcount} sahadaki ekibin, {drones.rowcount} uçuştaki dronun konumu tazelendi.")


if __name__ == "__main__":
    asyncio.run(main())
