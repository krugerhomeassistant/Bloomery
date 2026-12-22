"""Quick logging with an API key, for Home Assistant actions, Siri Shortcuts, NFC tags and scripts.

The key (token kind "api", Profile → Shortcuts & automations) can only use these endpoints:
`Authorization: Bearer <key>`. Days default to today in `tz` (IANA zone) or the server's date.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from ..catalog import CATALOG, LABELS, catalog_json, has_new_conflict
from ..db import get_session
from ..i18n import CATALOGS, _, use_user
from ..models import BLEEDING, DayLog, Setting, User, has_spotting, now
from .tracking import PeriodStart, _get_log, period_start

router = APIRouter(prefix="/api/quick", tags=["quick log"])


async def key_user(db: Annotated[Session, Depends(get_session)], authorization: Annotated[str, Header()] = "") -> User:
    token = authorization.removeprefix("Bearer ").strip()
    row = db.get(Setting, f"api:{token}") if token and token != authorization else None
    user = db.get(User, int(row.value)) if row else None
    if not user:
        raise HTTPException(401, _("Invalid or missing API key"), headers={"WWW-Authenticate": "Bearer"})
    use_user(db, user.id)
    return user


KeyUser = Annotated[User, Depends(key_user)]
DB = Annotated[Session, Depends(get_session)]


def _day(day: date | None, tz: str | None) -> date:
    if day:
        return day
    try:
        return datetime.now(ZoneInfo(tz)).date() if tz else date.today()
    except Exception as e:
        raise HTTPException(422, f"Unknown time zone {tz!r}") from e


def _build_names(catalogs: dict[str, dict[str, str]]) -> dict[str, tuple[str, str]]:
    # Keep the original English and Afrikaans shortcuts in catalog order, including shared test labels.
    names: dict[str, tuple[str, str]] = {}
    aliases: dict[str, set[tuple[str, str]]] = {}
    for category in reversed(CATALOG):
        for item, label, _emoji in category["items"]:
            if item == "none":
                continue
            target = (category["id"], item)
            for name in (item, label, catalogs["af"].get(label, label)):
                names[name.lower()] = target
            for code, catalog in catalogs.items():
                if code != "af" and label in catalog:
                    aliases.setdefault(catalog[label].lower(), set()).add(target)

    # New translations cannot shadow existing commands. Ambiguous names require category:id.
    for alias, choices in aliases.items():
        if len(choices) == 1:
            names.setdefault(alias, next(iter(choices)))
    return names


_BY_NAME = _build_names(CATALOGS)


def resolve(name: str) -> tuple[str, str] | None:
    n = name.strip().lower()
    if ":" in n and f"{n.split(':')[0]}:{n.split(':')[1]}" in LABELS:
        c, i = n.split(":", 1)
        return c, i
    return _BY_NAME.get(n.replace(" ", "_")) or _BY_NAME.get(n)


class QuickLog(BaseModel):
    day: date | None = None
    tz: str | None = Field(None, max_length=64)
    tags: list[str] = Field(
        default_factory=list, max_length=30, description='Ids, labels or "category:id", e.g. ["Cramps", "mood:sad"]'
    )
    flow: str | None = Field(None, pattern="^(spotting|light|medium|heavy)$")
    temperature: float | None = Field(None, ge=30, le=110)
    temperature_unit: str = Field("C", max_length=10, description='"C", "F", or a unit string like "°F" / "degF"')
    note: str | None = Field(None, max_length=1000)


@router.get("/catalog")
def quick_catalog(user: KeyUser):
    """Everything you can log, with ids and labels (for Shortcut menus)."""
    return catalog_json()


@router.post("/period-start")
def quick_period_start(user: KeyUser, db: DB, body: QuickLog | None = None):
    body = body or QuickLog()
    day = _day(body.day, body.tz)
    r = period_start(PeriodStart(day=day), user, db, day)
    return {"ok": True, "date": day.isoformat(), "days": r["days"]}


@router.post("/log")
def quick_log(body: QuickLog, user: KeyUser, db: DB):
    """Add to a day's log without removing anything already logged."""
    day = _day(body.day, body.tz)
    resolved = [(t, resolve(t)) for t in body.tags]
    if unknown := [t for t, r in resolved if not r]:
        raise HTTPException(422, _("Unknown: {items}. See GET /api/quick/catalog", items=", ".join(unknown)))
    if not (resolved or body.flow or body.temperature is not None or body.note):
        raise HTTPException(422, _("Nothing to log"))
    log = _get_log(db, user, day) or DayLog(user_id=user.id, day=day)
    tags = {c: list(v) for c, v in (log.tags or {}).items()}
    pairs = [r for _t, r in resolved if r]
    for cat, item in pairs:
        if item not in tags.setdefault(cat, []):
            tags[cat].append(item)
    if (body.flow in BLEEDING and has_spotting(log)) or (
        (body.flow == "spotting" or ("discharge", "spotting") in pairs)
        and (log.flow in BLEEDING or body.flow in BLEEDING)
    ):
        raise HTTPException(409, _("Change the bleeding type in the daily log first."))
    if has_new_conflict(tags, log.tags):
        raise HTTPException(409, _("Conflicting selections. Review the daily log."))
    log.tags = tags
    if body.flow:
        log.flow = body.flow
    if body.temperature is not None:
        t = body.temperature
        log.temperature = round((t - 32) * 5 / 9, 2) if "F" in body.temperature_unit.upper() else round(t, 2)
        if not 32 <= log.temperature <= 43:  # wrist/skin temperature runs a few degrees under core
            raise HTTPException(422, _("That temperature doesn't look like a body temperature"))
    if body.note:
        log.notes = f"{log.notes}\n{body.note}".strip() if log.notes else body.note
    log.updated_at = now()
    db.add(log)
    db.commit()
    return {"ok": True, "date": day.isoformat(), "logged": [_(LABELS[f"{c}:{i}"]) for c, i in pairs]}
