"""Ortak test altyapısı: gerçek PostGIS test veritabanı, ayarlanabilir saat, temel veri."""

import os
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import pytest
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from alembic import command

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/kentgoz_test")
os.environ.setdefault("JWT_SECRET", "test-secret-test-secret-test-secret-0001")
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/kentgoz_test")
os.environ["MQTT_ENABLED"] = "false"
os.environ["AUTO_VERIFY_EMAIL"] = "true"

from app.core.config import Settings
from app.core.context import ServiceContext
from app.core.db import create_engine, create_sessionmaker
from app.core.events import EventBus
from app.core.ratelimit import limiter
from app.core.security import Actor, create_access_token, hash_password
from app.main import create_app
from app.models import Category, Department, District, Neighbourhood, Team, TeamMember, User
from app.models.enums import CategoryGroup, TeamDutyStatus, UserRole
from app.storage import LocalDiskStorage

BASE_POINT = (39.9055, 41.2715)
PASSWORD = "Test!12345"


class Clock:
    def __init__(self) -> None:
        self.now = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kw: float) -> None:
        self.now += timedelta(**kw)


@pytest.fixture(scope="session")
def settings() -> Settings:
    return Settings()  # type: ignore[call-arg]


@pytest.fixture(scope="session", autouse=True)
def migrate(settings: Settings) -> None:
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")


@pytest.fixture(scope="session")
async def engine(settings: Settings, migrate: None) -> AsyncIterator[Any]:
    eng = create_engine(settings.async_database_url, pool_size=5)
    yield eng
    await eng.dispose()


@pytest.fixture
async def ctx(engine: Any, settings: Settings, tmp_path: Any) -> AsyncIterator[ServiceContext]:
    async with engine.begin() as conn:
        tables = (
            (await conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('alembic_version','spatial_ref_sys')")))
            .scalars()
            .all()
        )
        await conn.execute(text(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE"))
    limiter.reset()
    import app.modules.devices.service as devsvc

    devsvc._system = None
    c = ServiceContext(
        sessions=create_sessionmaker(engine), storage=LocalDiskStorage(str(tmp_path / "uploads")), events=EventBus(), settings=settings, now=Clock()
    )
    yield c
    await c.events.drain()


@dataclass
class Fixtures:
    department: Department
    other_department: Department
    category: Category
    winter_category: Category
    team: Team
    other_team: Team
    operator: Actor
    admin: Actor
    agent: Actor
    citizens: list[Actor]


def actor_of(u: User) -> Actor:
    return Actor(id=u.id, role=u.role, department_id=u.department_id)


@pytest.fixture
async def fx(ctx: ServiceContext) -> Fixtures:
    now = ctx.now()
    pw = hash_password(PASSWORD)
    async with ctx.sessions.begin() as s:
        dist = District(code="YAKUTIYE", name="Yakutiye")
        s.add(dist)
        await s.flush()
        s.add(Neighbourhood(district_id=dist.id, name="Lalapaşa", latitude=BASE_POINT[0], longitude=BASE_POINT[1], population=10000))
        fen = Department(code="FEN", name="Fen İşleri")
        afet = Department(code="AFET", name="Karla Mücadele")
        s.add_all([fen, afet])
        await s.flush()
        pothole = Category(
            code="ROAD.POTHOLE",
            group=CategoryGroup.ROAD,
            name_tr="Yol çukuru",
            name_en="Pothole",
            default_department_id=fen.id,
            base_weight=7,
            dedup_radius_m=50,
        )
        snow = Category(
            code="WEATHER.SNOW_ACCUMULATION",
            group=CategoryGroup.WEATHER,
            name_tr="Kar birikimi",
            name_en="Snow",
            default_department_id=afet.id,
            base_weight=8,
            dedup_radius_m=100,
            winter_ops=True,
            is_weather_sensitive=True,
        )
        s.add_all([pothole, snow])
        team = Team(department_id=fen.id, name="Asfalt Ekibi 1", base_latitude=39.94, base_longitude=41.25)
        other = Team(
            department_id=fen.id,
            name="Asfalt Ekibi 2",
            base_latitude=39.94,
            base_longitude=41.25,
            duty_status=TeamDutyStatus.AVAILABLE,
            last_latitude=BASE_POINT[0] + 0.002,
            last_longitude=BASE_POINT[1],
            last_location_at=now,
        )
        s.add_all([team, other])

        def user(email: str, role: UserRole, dept: UUID | None = None) -> User:
            u = User(email=email, password_hash=pw, full_name=email.split("@")[0], role=role, department_id=dept, email_verified_at=now, kvkk_consent_at=now)
            s.add(u)
            return u

        op = user("operator@test.local", UserRole.OPERATOR)
        admin = user("admin@test.local", UserRole.ADMIN)
        agent = user("saha@test.local", UserRole.FIELD_AGENT, fen.id)
        citizens = [user(f"vatandas{i}@test.local", UserRole.CITIZEN) for i in range(4)]
        await s.flush()
        s.add(TeamMember(team_id=team.id, user_id=agent.id, is_lead=True))
    return Fixtures(fen, afet, pothole, snow, team, other, actor_of(op), actor_of(admin), actor_of(agent), [actor_of(c) for c in citizens])


@pytest.fixture
async def client(ctx: ServiceContext) -> AsyncIterator[AsyncClient]:
    app = create_app(ctx, background=False)
    async with app.router.lifespan_context(app), AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


def bearer(ctx: ServiceContext, actor: Actor) -> dict[str, str]:
    return {"authorization": f"Bearer {create_access_token(actor, secret=ctx.settings.jwt_secret, ttl_minutes=30, now=datetime.now(UTC))}"}


def jpeg(color: str = "#ff8800") -> bytes:
    import io

    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (64, 48), color).save(out, "JPEG")
    return out.getvalue()
