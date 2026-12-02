"""Kategoriler ve SLA politikaları."""

from uuid import UUID

from sqlalchemy import Boolean, Index, Integer, SmallInteger, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, TimestampMixin
from app.models._types import PK, enum_col, fk
from app.models.enums import CategoryGroup, Priority
from app.models.identity import Department


class Category(TimestampMixin, Base):
    __tablename__ = "categories"
    __table_args__ = (Index(None, "group"),)

    id: Mapped[PK]
    code: Mapped[str] = mapped_column(String(48), unique=True)  # ör. ROAD.POTHOLE
    group: Mapped[CategoryGroup] = mapped_column(enum_col(CategoryGroup, "category_group"))
    name_tr: Mapped[str] = mapped_column(String(120))
    name_en: Mapped[str] = mapped_column(String(120))
    icon: Mapped[str | None] = mapped_column(String(48))
    color: Mapped[str | None] = mapped_column(String(9))
    default_department_id: Mapped[UUID] = mapped_column(fk("departments.id", ondelete="RESTRICT"))
    base_weight: Mapped[int] = mapped_column(SmallInteger, default=5)  # 1–10
    dedup_radius_m: Mapped[int] = mapped_column(SmallInteger, default=50)
    merge_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    is_weather_sensitive: Mapped[bool] = mapped_column(Boolean, default=False)
    winter_ops: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    default_department: Mapped[Department] = relationship(lazy="raise")


class SlaPolicy(TimestampMixin, Base):
    __tablename__ = "sla_policies"
    __table_args__ = (UniqueConstraint("category_id", "priority"),)

    id: Mapped[PK]
    category_id: Mapped[UUID] = mapped_column(fk("categories.id", ondelete="CASCADE"))
    priority: Mapped[Priority] = mapped_column(enum_col(Priority, "priority"))
    response_minutes: Mapped[int] = mapped_column(Integer)
    resolve_minutes: Mapped[int] = mapped_column(Integer)
