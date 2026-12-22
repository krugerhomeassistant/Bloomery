"""Private avatar pixels. Original image files never leave the browser."""

from base64 import b64decode, b64encode

from fastapi import APIRouter, HTTPException, Request, Response
from sqlmodel import delete

from ..deps import SessionDep, UserDep
from ..models import Setting, User

router = APIRouter(prefix="/api/profile/picture", tags=["profile"])
# One 192 × 192 RGBA frame, without a file header or metadata.
PIXEL_BYTES = 192 * 192 * 4
MEDIA_TYPE = "application/octet-stream"


def picture_key(request: Request, user: User) -> str:
    # A different account may have signed in from another tab.
    if request.headers.get("x-profile-id") != str(user.id):
        raise HTTPException(409, "Profile changed")
    return f"picture:{user.id}"


@router.get("")
def get_picture(request: Request, user: UserDep, db: SessionDep):
    row = db.get(Setting, picture_key(request, user))
    if not row:
        return Response(status_code=204)
    return Response(b64decode(row.value), media_type=MEDIA_TYPE)


@router.put("")
async def save_picture(request: Request, user: UserDep, db: SessionDep):
    key = picture_key(request, user)
    if request.headers.get("content-type") != MEDIA_TYPE:
        raise HTTPException(415, "Expected raw pixels")
    pixels = bytearray()
    async for chunk in request.stream():
        if len(pixels) + len(chunk) > PIXEL_BYTES:
            raise HTTPException(413, "Picture too large")
        pixels.extend(chunk)
    if len(pixels) != PIXEL_BYTES:
        raise HTTPException(422, "Incomplete picture")
    db.merge(Setting(key=key, value=b64encode(pixels).decode("ascii")))
    db.commit()
    return Response(status_code=204)


@router.delete("")
def remove_picture(request: Request, user: UserDep, db: SessionDep):
    db.exec(delete(Setting).where(Setting.key == picture_key(request, user)))
    db.commit()
    return Response(status_code=204)
