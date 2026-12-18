import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.models.enums import UserRole
from app.schemas.base import CamelModel

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _email(v: str) -> str:
    v = v.strip().lower()
    if not _EMAIL.fullmatch(v):
        raise ValueError("Geçerli bir e-posta adresi girin")
    return v


class LoginIn(CamelModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("email")
    @classmethod
    def _lower(cls, v: str) -> str:
        return _email(v)


class RegisterIn(CamelModel):
    full_name: str = Field(min_length=3, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(min_length=10, max_length=256)
    kvkk_consent: Literal[True]

    @field_validator("email")
    @classmethod
    def _lower(cls, v: str) -> str:
        return _email(v)

    @field_validator("full_name")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @field_validator("password")
    @classmethod
    def _strength(cls, v: str) -> str:
        if not re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]", v):
            raise ValueError("Şifre en az bir harf içermeli")
        if not re.search(r"\d", v):
            raise ValueError("Şifre en az bir rakam içermeli")
        return v


class DepartmentRef(CamelModel):
    id: UUID
    name: str


class TeamRef(CamelModel):
    id: UUID
    name: str


class SessionUser(CamelModel):
    id: UUID
    full_name: str
    email: str
    role: UserRole
    department: DepartmentRef | None


class TokenOut(CamelModel):
    access_token: str
    token_type: Literal["Bearer"] = "Bearer"
    expires_in: int
    user: SessionUser
    email_verification_required: bool | None = None
    # Yalnızca mobil istemciye (X-Client: mobile) gövdede verilir; tarayıcıda httpOnly çerezdedir
    refresh_token: str | None = None


class RefreshIn(CamelModel):
    refresh_token: str = Field(min_length=20, max_length=200)


class Membership(CamelModel):
    is_lead: bool
    team: TeamRef


class MeOut(CamelModel):
    id: UUID
    full_name: str
    email: str
    role: UserRole
    email_verified_at: datetime | None
    department: DepartmentRef | None
    team_memberships: list[Membership]
