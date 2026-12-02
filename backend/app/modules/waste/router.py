from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, status

from app.core.deps import Ctx, require_roles
from app.core.security import Actor
from app.models.enums import UserRole
from app.modules.waste.service import (
    CollectionTaskResult,
    ContainerDetail,
    ContainerSummary,
    get_container,
    list_containers,
    open_collection_task,
    waste_overview,
)
from app.schemas.base import CamelModel, Envelope, ok

router = APIRouter(prefix="/waste", tags=["Akıllı atık"])
Viewer = Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN))]
Dispatcher = Annotated[Actor, Depends(require_roles(UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN))]


class ContainerList(CamelModel):
    items: list[ContainerSummary]


class DispatchIn(CamelModel):
    team_id: UUID | None = None


@router.get("/overview", response_model=Envelope[dict[str, Any]])
async def overview(actor: Viewer, ctx: Ctx) -> Envelope[dict[str, Any]]:
    """KPI'lar (dolu, dolmak üzere, açık görev, medyan müdahale, sensör sorunları) + kirlilik noktaları ve öneriler"""
    return ok(await waste_overview(ctx))


@router.get("/containers", response_model=Envelope[ContainerList])
async def containers(actor: Viewer, ctx: Ctx) -> Envelope[ContainerList]:
    return ok(ContainerList(items=await list_containers(ctx)))


@router.get("/containers/{container_id}", response_model=Envelope[ContainerDetail])
async def container(container_id: UUID, actor: Viewer, ctx: Ctx) -> Envelope[ContainerDetail]:
    """72 saatlik okumalar ve 60 m içindeki kirlilik bildirimleriyle"""
    return ok(await get_container(ctx, container_id))


@router.post("/containers/{container_id}/dispatch", status_code=status.HTTP_201_CREATED, response_model=Envelope[CollectionTaskResult])
async def dispatch(container_id: UUID, actor: Dispatcher, ctx: Ctx, body: Annotated[DispatchIn | None, Body()] = None) -> Envelope[CollectionTaskResult]:
    """Elle toplama görevi (`teamId` verilmezse en uygun ekip)"""
    team: UUID | Literal["auto"] = body.team_id if body and body.team_id else "auto"
    return ok(await open_collection_task(ctx, actor, container_id, "operatör tarafından toplama gönderildi", team))
