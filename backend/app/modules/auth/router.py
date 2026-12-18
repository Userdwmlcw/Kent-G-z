from typing import Annotated

from fastapi import APIRouter, Body, Cookie, Depends, Header, Request, Response, status

from app.core.deps import Ctx, CurrentActor
from app.core.errors import AppError
from app.core.ratelimit import client_ip, rate_limit
from app.modules.auth import service
from app.modules.auth.schemas import LoginIn, MeOut, RefreshIn, RegisterIn, TokenOut
from app.modules.auth.service import IssuedSession
from app.schemas.base import Envelope, ok

router = APIRouter(prefix="/auth", tags=["Kimlik"])

REFRESH_COOKIE = "kg_refresh"
COOKIE_PATH = "/api/v1/auth"


def _set_cookie(response: Response, ctx: Ctx, token: str) -> None:
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=ctx.settings.jwt_refresh_ttl_days * 86400,
        httponly=True,
        secure=ctx.settings.is_production,
        samesite="strict",
        path=COOKIE_PATH,
    )


MobileHeader = Annotated[str | None, Header(alias="X-Client")]


def _deliver(response: Response, ctx: Ctx, issued: IssuedSession, client: str | None) -> Envelope[TokenOut]:
    """Tarayıcı: yenileme anahtarı httpOnly çerezde. Mobil uygulama (`X-Client: mobile`): çerez saklayamadığı
    için anahtar gövdede döner ve cihazın güvenli deposunda (Keychain / Keystore) tutulur."""
    if client == "mobile":
        issued.token.refresh_token = issued.refresh_token
    else:
        _set_cookie(response, ctx, issued.refresh_token)
    return ok(issued.token)


@router.post("/login", response_model=Envelope[TokenOut], dependencies=[Depends(rate_limit("login", 10, 60))])
async def login(body: LoginIn, request: Request, response: Response, ctx: Ctx, x_client: MobileHeader = None) -> Envelope[TokenOut]:
    issued = await service.login(ctx, body, user_agent=request.headers.get("user-agent"), ip=client_ip(request))
    return _deliver(response, ctx, issued, x_client)


@router.post("/register", status_code=status.HTTP_201_CREATED, response_model=Envelope[TokenOut], dependencies=[Depends(rate_limit("register", 5, 600))])
async def register(body: RegisterIn, request: Request, response: Response, ctx: Ctx, x_client: MobileHeader = None) -> Envelope[TokenOut]:
    issued = await service.register(ctx, body, user_agent=request.headers.get("user-agent"), ip=client_ip(request))
    return _deliver(response, ctx, issued, x_client)


@router.post("/refresh", response_model=Envelope[TokenOut], dependencies=[Depends(rate_limit("refresh", 30, 60))])
async def refresh(
    request: Request,
    response: Response,
    ctx: Ctx,
    kg_refresh: Annotated[str | None, Cookie()] = None,
    body: Annotated[RefreshIn | None, Body()] = None,
    x_client: MobileHeader = None,
) -> Envelope[TokenOut]:
    token = (body.refresh_token if body else None) or kg_refresh
    if not token:
        raise AppError("UNAUTHORIZED", "Oturum bulunamadı.")
    issued = await service.refresh(ctx, token, user_agent=request.headers.get("user-agent"), ip=client_ip(request))
    return _deliver(response, ctx, issued, x_client)


@router.post("/logout", response_model=Envelope[dict[str, bool]])
async def logout(
    response: Response, ctx: Ctx, kg_refresh: Annotated[str | None, Cookie()] = None, body: Annotated[RefreshIn | None, Body()] = None
) -> Envelope[dict[str, bool]]:
    token = (body.refresh_token if body else None) or kg_refresh
    if token:
        await service.logout(ctx, token)
    response.delete_cookie(REFRESH_COOKIE, path=COOKIE_PATH)
    return ok({"loggedOut": True})


@router.get("/me", response_model=Envelope[MeOut])
async def me(actor: CurrentActor, ctx: Ctx) -> Envelope[MeOut]:
    return ok(await service.me(ctx, actor))
