"""Tüm modül yönlendiricilerinin `/api/v1` altında toplanması."""

from fastapi import APIRouter

from app.modules.analytics.router import router as analytics_router
from app.modules.auth.router import router as auth_router
from app.modules.devices.router import router as devices_router
from app.modules.drones.router import router as drones_router
from app.modules.events.router import router as events_router
from app.modules.field.router import router as field_router
from app.modules.iot.router import router as iot_router
from app.modules.issues.router import router as issues_router
from app.modules.media.router import router as media_router
from app.modules.notifications.router import router as notifications_router
from app.modules.operations.router import router as operations_router
from app.modules.reports.router import router as reports_router
from app.modules.triage.router import router as triage_router
from app.modules.waste.router import router as waste_router
from app.modules.work_orders.router import router as work_orders_router

api_router = APIRouter(prefix="/api/v1")
for r in (
    auth_router,
    reports_router,
    issues_router,
    work_orders_router,
    field_router,
    operations_router,
    triage_router,
    analytics_router,
    waste_router,
    drones_router,
    iot_router,
    devices_router,
    notifications_router,
    events_router,
    media_router,
):
    api_router.include_router(r)
