from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, StringConstraints
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from ..deps import SessionDep, UserDep
from ..i18n import _
from ..models import CustomTag

router = APIRouter(prefix="/api/custom-tags", tags=["tracking"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
Icon = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=16)]
Color = Literal["#BE185D", "#7C3AED", "#0369A1", "#047857", "#C2410C", "#475569"]


class NewTag(BaseModel):
    name: Name
    color: Color = "#7C3AED"
    icon: Icon = "🏷️"


class TagUpdate(BaseModel):
    name: Name | None = None
    color: Color | None = None
    icon: Icon | None = None
    archived: bool | None = None


class TagData(NewTag):
    id: str
    archived: bool = False


def owned(db, user):
    return db.exec(select(CustomTag).where(CustomTag.user_id == user.id).order_by(CustomTag.created_at)).all()


def save(db, tag):
    tag.name_key = None if tag.archived else tag.name.casefold()
    db.add(tag)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, _("This tag name is already in use.")) from None
    db.refresh(tag)
    return tag


@router.get("", response_model=list[TagData])
def tags(db: SessionDep, user: UserDep):
    return owned(db, user)


@router.post("", response_model=TagData)
def create(body: NewTag, db: SessionDep, user: UserDep):
    return save(db, CustomTag(user_id=user.id, **body.model_dump()))


@router.patch("/{tag_id}", response_model=TagData)
def edit(tag_id: str, body: TagUpdate, db: SessionDep, user: UserDep):
    tag = db.get(CustomTag, tag_id)
    if not tag or tag.user_id != user.id:
        raise HTTPException(404, "Unknown tag")
    for key, value in body.model_dump(exclude_none=True).items():
        setattr(tag, key, value)
    return save(db, tag)


def import_tags(db, user, definitions):
    # Match local IDs first. Imported IDs never grant access to another account.
    local = list(owned(db, user))
    mapped = {t.id: t.id for t in local}
    for item in definitions:
        if item.id in mapped:
            continue
        match = next(
            (t for t in local if t.name.casefold() == item.name.casefold() and t.archived == item.archived), None
        )
        if not match:
            match = CustomTag(
                user_id=user.id,
                **item.model_dump(exclude={"id"}),
                name_key=None if item.archived else item.name.casefold(),
            )
            db.add(match)
            local.append(match)
        mapped[item.id] = match.id
    return mapped
