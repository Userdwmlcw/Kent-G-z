from fastapi import APIRouter, Response
from sqlalchemy import func, select

from app.core.deps import Ctx, CurrentActor, Session
from app.core.errors import forbidden, not_found
from app.models import Attachment, DroneDetection, Report
from app.models.enums import AttachmentKind, UserRole
from app.storage import is_valid_storage_key

router = APIRouter(tags=["Medya"])


@router.get("/media/{key:path}", response_class=Response, responses={200: {"content": {"image/webp": {}}}})
async def media(key: str, actor: CurrentActor, session: Session, ctx: Ctx) -> Response:
    """Yüklenen fotoğraflar. Personel tümünü; vatandaş yalnızca kendi bildirdiği kayıtların fotoğraflarını görür.
    İnceleme bekleyen drone hava görüntüleri yalnızca personele sunulur."""
    if not is_valid_storage_key(key):
        raise not_found("Dosya")
    attachment = await session.scalar(select(Attachment).where(Attachment.storage_key == key))
    if attachment is not None:
        if actor.role == UserRole.CITIZEN:
            if attachment.kind == AttachmentKind.INTERNAL:
                raise forbidden()
            follows = await session.scalar(
                select(func.count()).select_from(Report).where(Report.issue_id == attachment.issue_id, Report.reporter_id == actor.id)
            )
            if not follows:
                raise forbidden()
        mime = attachment.mime_type
    else:
        if actor.role == UserRole.CITIZEN:
            raise not_found("Dosya")
        if not await session.scalar(select(DroneDetection.id).where(DroneDetection.image_key == key).limit(1)):
            raise not_found("Dosya")
        mime = "image/webp"
    try:
        data = await ctx.storage.get(key)
    except FileNotFoundError as exc:
        raise not_found("Dosya") from exc
    return Response(data, media_type=mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})
