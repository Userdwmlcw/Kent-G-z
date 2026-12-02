"""Canlı olay akışı (Server-Sent Events).

Komuta ekranı yeni bildirim, durum değişikliği, konteyner ve drone olaylarını sorgulama yapmadan anında
alır. Her bağlantıya sınırlı bir kuyruk atanır; yavaş istemci diğerlerini bekletmez (eski olaylar düşer)."""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.core import events as ev
from app.core.deps import Ctx, stream_actor
from app.core.security import Actor
from app.models.enums import UserRole

router = APIRouter(tags=["Canlı akış"])
STAFF = {UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN, UserRole.FIELD_AGENT}
PUBLIC_EVENTS = {ev.ISSUE_CREATED, ev.ISSUE_MERGED, ev.ISSUE_STATUS_CHANGED, ev.CONTAINER_UPDATED, ev.DRONE_TELEMETRY, ev.DRONE_DETECTION, ev.MISSION_PLANNED}


@router.get("/events/stream", response_class=StreamingResponse, responses={200: {"content": {"text/event-stream": {}}}})
async def stream(request: Request, ctx: Ctx, actor: Annotated[Actor, Depends(stream_actor)]) -> StreamingResponse:
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
    me = str(actor.id)

    def listener(event: dict[str, Any]) -> None:
        name = event.get("event")
        if name == ev.NOTIFICATION_CREATED:
            if me not in event.get("userIds", []):
                return
            event = {"event": name, "type": event.get("type"), "issueId": event.get("issueId")}
        elif name not in PUBLIC_EVENTS or actor.role not in STAFF:
            return
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(event)

    off = ctx.events.on("*", listener)

    async def body() -> AsyncIterator[str]:
        try:
            yield "retry: 5000\n\n"
            while not await request.is_disconnected():
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                yield f"event: {event['event']}\ndata: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"
        finally:
            off()

    return StreamingResponse(body(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
