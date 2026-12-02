"""Giriş, kayıt ve döndürülen yenileme anahtarları."""

from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import selectinload

from app.core.context import ServiceContext
from app.core.errors import AppError, not_found
from app.core.security import (
    Actor,
    create_access_token,
    hash_password,
    new_refresh_token,
    sha256_hex,
    verify_password,
)
from app.models import RefreshToken, Team, TeamMember, User
from app.models._types import new_id
from app.models.enums import UserRole
from app.modules.auth.schemas import (
    DepartmentRef,
    LoginIn,
    Membership,
    MeOut,
    RegisterIn,
    SessionUser,
    TeamRef,
    TokenOut,
)


@dataclass(frozen=True, slots=True)
class IssuedSession:
    token: TokenOut
    refresh_token: str


def _session_user(user: User) -> SessionUser:
    dept = DepartmentRef(id=user.department.id, name=user.department.name) if user.department else None
    return SessionUser(id=user.id, full_name=user.full_name, email=user.email, role=user.role, department=dept)


async def _issue(ctx: ServiceContext, user: User, *, family_id: UUID | None = None, user_agent: str | None, ip: str | None) -> IssuedSession:
    s = ctx.settings
    actor = Actor(id=user.id, role=user.role, department_id=user.department_id)
    access = create_access_token(actor, secret=s.jwt_secret, ttl_minutes=s.jwt_access_ttl_minutes, now=ctx.now())
    raw, digest = new_refresh_token()
    async with ctx.sessions.begin() as session:
        session.add(
            RefreshToken(
                user_id=user.id,
                token_hash=digest,
                family_id=family_id or new_id(),
                expires_at=ctx.now() + timedelta(days=s.jwt_refresh_ttl_days),
                user_agent=(user_agent or "")[:255] or None,
                ip=ip,
            )
        )
    return IssuedSession(TokenOut(access_token=access, expires_in=s.jwt_access_ttl_minutes * 60, user=_session_user(user)), raw)


async def login(ctx: ServiceContext, body: LoginIn, *, user_agent: str | None, ip: str | None) -> IssuedSession:
    async with ctx.sessions() as session:
        user = await session.scalar(select(User).options(selectinload(User.department)).where(User.email == body.email))
        valid = verify_password(user.password_hash if user else None, body.password)
        if not user or not valid or not user.is_active or user.deleted_at is not None:
            raise AppError("INVALID_CREDENTIALS", "E-posta veya şifre hatalı.")
        user.last_login_at = ctx.now()
        await session.commit()
    return await _issue(ctx, user, user_agent=user_agent, ip=ip)


async def register(ctx: ServiceContext, body: RegisterIn, *, user_agent: str | None, ip: str | None) -> IssuedSession:
    now = ctx.now()
    async with ctx.sessions.begin() as session:
        if await session.scalar(select(User.id).where(User.email == body.email)):
            raise AppError("CONFLICT", "Bu e-posta adresiyle zaten bir hesap var.")
        user = User(
            email=body.email,
            full_name=body.full_name,
            password_hash=hash_password(body.password),
            role=UserRole.CITIZEN,
            kvkk_consent_at=now,
            email_verified_at=now if ctx.settings.auto_verify_email else None,
        )
        session.add(user)
        await session.flush()
        user.department = None
    issued = await _issue(ctx, user, user_agent=user_agent, ip=ip)
    issued.token.email_verification_required = user.email_verified_at is None
    return issued


async def refresh(ctx: ServiceContext, raw_token: str, *, user_agent: str | None, ip: str | None) -> IssuedSession:
    """Anahtarı döndürür. İptal edilmiş bir anahtar tekrar kullanılırsa (çalınma belirtisi) tüm aile iptal edilir."""
    now = ctx.now()
    failure: str | None = None
    user: User | None = None
    family = None
    async with ctx.sessions.begin() as session:
        stored = await session.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256_hex(raw_token)).with_for_update())
        if stored is None:
            failure = "Oturum yenilenemedi. Lütfen tekrar giriş yapın."
        elif stored.revoked_at is not None:
            # Yeniden kullanım: aile iptali kalıcı olmalı, bu yüzden hata işlem bittikten sonra fırlatılır
            await session.execute(
                update(RefreshToken).where(RefreshToken.family_id == stored.family_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now)
            )
            failure = "Oturum güvenlik nedeniyle sonlandırıldı. Lütfen tekrar giriş yapın."
        elif stored.expires_at <= now:
            failure = "Oturumun süresi doldu. Lütfen tekrar giriş yapın."
        else:
            stored.revoked_at = now
            user = await session.scalar(select(User).options(selectinload(User.department)).where(User.id == stored.user_id))
            if user is None or not user.is_active or user.deleted_at is not None:
                failure = "Hesap etkin değil."
            family = stored.family_id
    if failure or user is None:
        raise AppError("UNAUTHORIZED", failure or "Oturum yenilenemedi.")
    return await _issue(ctx, user, family_id=family, user_agent=user_agent, ip=ip)


async def logout(ctx: ServiceContext, raw_token: str) -> None:
    async with ctx.sessions.begin() as session:
        stored = await session.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256_hex(raw_token)))
        if stored is not None:
            await session.execute(
                update(RefreshToken).where(RefreshToken.family_id == stored.family_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=ctx.now())
            )


async def me(ctx: ServiceContext, actor: Actor) -> MeOut:
    async with ctx.sessions() as session:
        user = await session.scalar(
            select(User).options(selectinload(User.department), selectinload(User.memberships).selectinload(TeamMember.team)).where(User.id == actor.id)
        )
        if user is None:
            raise not_found("Kullanıcı")
        teams: list[tuple[bool, Team]] = [(m.is_lead, m.team) for m in user.memberships]
        return MeOut(
            id=user.id,
            full_name=user.full_name,
            email=user.email,
            role=user.role,
            email_verified_at=user.email_verified_at,
            department=DepartmentRef(id=user.department.id, name=user.department.name) if user.department else None,
            team_memberships=[Membership(is_lead=lead, team=TeamRef(id=t.id, name=t.name)) for lead, t in teams],
        )
