"""KentGöz API — uygulama fabrikası."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text
from starlette.middleware.base import RequestResponseEndpoint

from app.api import api_router
from app.core.config import Settings, get_settings
from app.core.context import ServiceContext
from app.core.db import create_engine, create_sessionmaker
from app.core.events import EventBus
from app.core.handlers import register_error_handlers
from app.schemas.base import Envelope, ok
from app.storage import LocalDiskStorage

log = logging.getLogger("kentgoz")


def build_context(settings: Settings) -> ServiceContext:
    engine = create_engine(settings.async_database_url, pool_size=settings.db_pool_size, echo=settings.db_echo)
    return ServiceContext(
        sessions=create_sessionmaker(engine),
        storage=LocalDiskStorage(settings.upload_dir),
        events=EventBus(),
        settings=settings,
    )


def create_app(ctx: ServiceContext | None = None, *, background: bool = True) -> FastAPI:
    """`background=False` testlerde MQTT köprüsünü ve zamanlanmış görevleri kapatır."""
    settings = ctx.settings if ctx else get_settings()
    context = ctx or build_context(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        from app.runtime import start_runtime

        stop = await start_runtime(context, background=background)
        try:
            yield
        finally:
            await stop()
            if ctx is None:
                await context.sessions.kw["bind"].dispose()

    app = FastAPI(
        title="KentGöz API",
        version="2.0.0",
        description="Akıllı kent kör nokta bildirim, ekip yönlendirme, sensör/drone veri toplama ve mekânsal analiz API'si.",
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url=None,
        openapi_url="/openapi.json",
    )
    app.state.ctx = context
    register_error_handlers(app)

    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Device-Key"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Cross-Origin-Resource-Policy", "same-site")
        if settings.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response

    @app.get("/health", tags=["Sistem"], response_model=Envelope[dict[str, str]])
    async def health() -> Envelope[dict[str, str]]:
        return ok({"status": "ok"})

    @app.get("/ready", tags=["Sistem"], response_model=Envelope[dict[str, str]])
    async def ready() -> Envelope[dict[str, str]]:
        async with context.sessions() as session:
            await session.execute(text("SELECT 1"))
        return ok({"status": "ready"})

    app.include_router(api_router)
    return app
