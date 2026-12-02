"""FastAPI bağımlılıkları: servis bağlamı, oturum, rol ve cihaz doğrulama."""

from collections.abc import AsyncIterator, Callable
from typing import Annotated

from fastapi import Depends, Header, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import ServiceContext
from app.core.errors import AppError
from app.core.security import Actor, decode_access_token
from app.models.enums import UserRole


def get_ctx(request: Request) -> ServiceContext:
    ctx: ServiceContext = request.app.state.ctx
    return ctx


Ctx = Annotated[ServiceContext, Depends(get_ctx)]


async def get_session(ctx: Ctx) -> AsyncIterator[AsyncSession]:
    async with ctx.sessions() as session:
        yield session


Session = Annotated[AsyncSession, Depends(get_session)]


def _bearer(authorization: str | None) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def current_actor(ctx: Ctx, authorization: Annotated[str | None, Header()] = None) -> Actor:
    token = _bearer(authorization)
    if not token:
        raise AppError("UNAUTHORIZED", "Oturum açmanız gerekiyor veya oturumunuzun süresi doldu.")
    return decode_access_token(token, secret=ctx.settings.jwt_secret)


def stream_actor(
    ctx: Ctx,
    authorization: Annotated[str | None, Header()] = None,
    access_token: Annotated[str | None, Query()] = None,
) -> Actor:
    """EventSource başlık gönderemez; canlı akışta anahtar sorgu parametresiyle de kabul edilir."""
    token = _bearer(authorization) or access_token
    if not token:
        raise AppError("UNAUTHORIZED", "Oturum açmanız gerekiyor.")
    return decode_access_token(token, secret=ctx.settings.jwt_secret)


CurrentActor = Annotated[Actor, Depends(current_actor)]


def require_roles(*roles: UserRole) -> Callable[[Actor], Actor]:
    allowed = frozenset(roles)

    def guard(actor: CurrentActor) -> Actor:
        if actor.role not in allowed:
            raise AppError("FORBIDDEN", "Bu işlem için yetkiniz yok.")
        return actor

    return guard
