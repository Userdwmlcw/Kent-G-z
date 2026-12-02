"""Kimlik ve organizasyon: kullanıcı, birim, ekip, oturum yenileme anahtarı."""

from datetime import datetime
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import Boolean, Float, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, CreatedAtMixin, TimestampMixin
from app.models._types import PK, enum_col, fk
from app.models.enums import TeamDutyStatus, UserRole

if TYPE_CHECKING:
    from app.models.geo import District


class Department(TimestampMixin, Base):
    """Belediye müdürlükleri / kurumlar (Fen İşleri, Temizlik İşleri, ESKİ ...)"""

    __tablename__ = "departments"

    id: Mapped[PK]
    name: Mapped[str] = mapped_column(String(120))
    code: Mapped[str] = mapped_column(String(32), unique=True)
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(20))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (Index(None, "role"), Index(None, "department_id"))

    id: Mapped[PK]
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    role: Mapped[UserRole] = mapped_column(enum_col(UserRole, "user_role"), default=UserRole.CITIZEN)
    department_id: Mapped[UUID | None] = mapped_column(fk("departments.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    email_verified_at: Mapped[datetime | None]
    last_login_at: Mapped[datetime | None]
    kvkk_consent_at: Mapped[datetime]
    deleted_at: Mapped[datetime | None]

    department: Mapped[Department | None] = relationship(lazy="raise")
    memberships: Mapped[list["TeamMember"]] = relationship(back_populates="user", lazy="raise")


class RefreshToken(CreatedAtMixin, Base):
    """Döndürülen (rotating) yenileme anahtarları — aynı aileden çalıntı anahtar kullanılırsa aile iptal edilir"""

    __tablename__ = "refresh_tokens"
    __table_args__ = (Index(None, "user_id"), Index(None, "family_id"))

    id: Mapped[PK]
    user_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(128), unique=True)
    family_id: Mapped[UUID]
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    user_agent: Mapped[str | None] = mapped_column(String(255))
    ip: Mapped[str | None] = mapped_column(INET)


class Team(TimestampMixin, Base):
    """Saha ekipleri — canlı konum ve görev durumu öncelikli yönlendirmede kullanılır"""

    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("department_id", "name"), Index(None, "department_id", "duty_status"))

    id: Mapped[PK]
    department_id: Mapped[UUID] = mapped_column(fk("departments.id", ondelete="RESTRICT"))
    name: Mapped[str] = mapped_column(String(120))
    district_id: Mapped[UUID | None] = mapped_column(fk("districts.id", ondelete="SET NULL"))
    vehicle_code: Mapped[str | None] = mapped_column(String(32))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    base_latitude: Mapped[float | None] = mapped_column(Float)
    base_longitude: Mapped[float | None] = mapped_column(Float)
    duty_status: Mapped[TeamDutyStatus] = mapped_column(enum_col(TeamDutyStatus, "team_duty_status"), default=TeamDutyStatus.OFF_DUTY)
    duty_changed_at: Mapped[datetime | None]
    last_latitude: Mapped[float | None] = mapped_column(Float)
    last_longitude: Mapped[float | None] = mapped_column(Float)
    last_location_accuracy_m: Mapped[float | None] = mapped_column(Float)
    last_location_at: Mapped[datetime | None]

    department: Mapped[Department] = relationship(lazy="raise")
    district: Mapped["District | None"] = relationship(lazy="raise")
    members: Mapped[list["TeamMember"]] = relationship(back_populates="team", lazy="raise")


class TeamMember(Base):
    __tablename__ = "team_members"
    __table_args__ = (Index(None, "user_id"),)

    team_id: Mapped[UUID] = mapped_column(fk("teams.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(fk("users.id", ondelete="CASCADE"), primary_key=True)
    is_lead: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    joined_at: Mapped[datetime] = mapped_column(server_default=func.now())

    team: Mapped[Team] = relationship(back_populates="members", lazy="raise")
    user: Mapped[User] = relationship(back_populates="memberships", lazy="raise")
