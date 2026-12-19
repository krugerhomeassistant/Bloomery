"""Token-gated read-only access: partner share links and Home Assistant / calendar feeds.
Only the partner link may include explicitly selected symptoms for today. Tokens live in the Setting table:
<kind>:<token> -> user id, <kind>of:<uid> -> token (one active token per kind per user)."""

import secrets
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlmodel import Session, select

from .. import VERSION
from ..catalog import LABELS
from ..deps import SessionDep, TodayDep, UserDep, build_engine
from ..i18n import LANG, N_, Lang, _, language, use_user
from ..models import DayLog, Setting, User

router = APIRouter(tags=["share"])
KINDS = ("share", "ha", "api")  # api = write key for quick logging (routers/quick.py)

PARTNER_TIPS = {
    "menstrual": N_(
        "Period days can mean cramps and low energy. A hot water bottle, snacks and taking a chore off her plate go a long way."
    ),
    "follicular": N_("Energy usually climbs this week. A good time for plans, dates and doing active things together."),
    "fertile": N_("This is the fertile window, the days when pregnancy is most likely."),
    "ovulation": N_("Ovulation is estimated around today, the peak of the fertile window."),
    "luteal": N_(
        "PMS can show up in this phase: tiredness, bloating or a shorter fuse. Extra patience and comfort food are appreciated."
    ),
}

PREGNANCY_TIP = N_(
    "Pregnancy is hard work for the body. Help with meals, chores and appointments, and ask how she's feeling today."
)


# Only specific catalog entries may cross the sharing boundary. Saving individual IDs
# means adding a symptom to the catalog cannot silently expand a previous consent.
SHAREABLE = {key for key in LABELS if key.startswith(("symptoms:", "digestion:"))}


class SymptomSelection(BaseModel):
    items: list[str] = Field(max_length=len(SHAREABLE))
    tz: str = Field(max_length=100)

    @field_validator("items")
    @classmethod
    def allowed(cls, items: list[str]) -> list[str]:
        if not SHAREABLE.issuperset(items):
            raise ValueError("Invalid symptom selection")
        return list(dict.fromkeys(items))

    @field_validator("tz")
    @classmethod
    def timezone(cls, tz: str) -> str:
        try:
            ZoneInfo(tz)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Invalid time zone") from exc
        return tz


class SymptomRequest(SymptomSelection):
    token: str


def _selection(db: Session, uid: int, token: str) -> SymptomSelection | None:
    row = db.get(Setting, f"partner-symptoms:{uid}:{token}")
    if row:
        try:
            return SymptomSelection.model_validate_json(row.value)
        except ValidationError:
            return None  # e.g. a removed catalog entry
    return None


@router.put("/api/tokens/share/symptoms")
def set_symptoms(body: SymptomRequest, user: UserDep, db: SessionDep):
    active = db.get(Setting, f"shareof:{user.id}")
    if not active or active.value != body.token:
        raise HTTPException(409, _("This link is no longer active"))
    key = f"partner-symptoms:{user.id}:{active.value}"
    row = db.get(Setting, key)
    if body.items:
        row = row or Setting(key=key)
        row.value = body.model_dump_json(exclude={"token"})
        db.add(row)
    elif row:
        db.delete(row)
    db.commit()
    return {"items": body.items}


def _shared_symptoms(db: Session, uid: int, token: str) -> dict:
    selection = _selection(db, uid, token)
    if not selection:
        return {}
    # The partner can supply ?today= for the calendar, never for symptom history.
    day = datetime.now(ZoneInfo(selection.tz)).date()
    tags = db.exec(select(DayLog.tags).where(DayLog.user_id == uid, DayLog.day == day)).first() or {}
    labels = []
    for key in selection.items:
        category, item = key.split(":", 1)
        if item in tags.get(category, []):
            labels.append(_(LABELS[key]))
    return {"symptoms": {"date": day.isoformat(), "labels": labels}} if labels else {}


# ---------------------------------------------------------------- token helpers
def _revoke(db: Session, kind: str, uid: int) -> None:
    old = db.get(Setting, f"{kind}of:{uid}")
    if old:
        if s := db.get(Setting, f"{kind}:{old.value}"):
            db.delete(s)
        if kind == "share" and (selection := db.get(Setting, f"partner-symptoms:{uid}:{old.value}")):
            db.delete(selection)
        db.delete(old)


def _owner(db: Session, kind: str, token: str) -> User:
    s = db.get(Setting, f"{kind}:{token}")
    user = db.get(User, int(s.value)) if s else None
    if not user:
        raise HTTPException(404, _("This link is no longer active"))
    use_user(db, user.id)  # partner page / HA / calendar texts in the owner's language
    return user


def _check(kind: str) -> str:
    if kind not in KINDS:
        raise HTTPException(404)
    return kind


@router.get("/api/tokens/{kind}")
def get_token(kind: str, user: UserDep, db: SessionDep):
    s = db.get(Setting, f"{_check(kind)}of:{user.id}")
    if s and kind == "share" and (selection := _selection(db, user.id, s.value)):
        return {"token": s.value, "symptom_items": selection.items}
    return {"token": s.value if s else None}


@router.post("/api/tokens/{kind}")
def create_token(kind: str, user: UserDep, db: SessionDep):
    """Creates a new token; any previous one of this kind stops working."""
    _revoke(db, _check(kind), user.id)
    token = secrets.token_urlsafe(18)
    db.add(Setting(key=f"{kind}:{token}", value=str(user.id)))
    db.add(Setting(key=f"{kind}of:{user.id}", value=token))
    db.commit()
    return {"token": token}


@router.delete("/api/tokens/{kind}")
def delete_token(kind: str, user: UserDep, db: SessionDep):
    _revoke(db, _check(kind), user.id)
    db.commit()
    return {"token": None}


# ---------------------------------------------------------------- partner view
@router.get("/api/share/{token}")
def partner_view(token: str, db: SessionDep, today: TodayDep, lang: Lang | None = None):
    # Localize expired links too. Without an override, keep the owner's language for older clients.
    with language(lang or "en"):
        user = _owner(db, "share", token)
        if lang and lang != LANG.get():
            # The owner's word replacements only apply in their own language.
            with language(lang):
                return _partner_data(user, db, today, token)
        return _partner_data(user, db, today, token)


def _partner_data(user: User, db: Session, today: date, token: str):
    eng = build_engine(db, user, today)
    ov = eng.overview()
    days = [{"date": (i := eng.day_info(today + timedelta(days=n)))["date"], "kind": i["kind"]} for n in range(35)]
    phase = ov["status"].get("phase")
    return {
        "name": user.display_name or user.username,
        "today": ov["today"],
        "status": ov["status"],
        "current_cycle": ov["current_cycle"],
        "predicted_cycle_length": ov["predicted_cycle_length"],
        "next_period": ov["next_period"],
        "phase": phase,
        "tip": _(PARTNER_TIPS[phase]) if phase in PARTNER_TIPS else (_(PREGNANCY_TIP) if ov["pregnancy"] else None),
        "days": days,
        **_shared_symptoms(db, user.id, token),
        "pregnancy": ov["pregnancy"],
        "hormonal": ov["hormonal"],
    }


# ---------------------------------------------------------------- Home Assistant
def _local_today(tz: str | None) -> date:
    try:
        return datetime.now(ZoneInfo(tz)).date() if tz else date.today()
    except Exception:
        return date.today()


@router.get("/api/ha/{token}")
def ha_state(token: str, db: SessionDep, tz: str | None = None):
    """Flat JSON for Home Assistant REST sensors. `tz` = IANA zone so 'today' matches the user's day."""
    user = _owner(db, "ha", token)
    today = _local_today(tz)
    eng = build_engine(db, user, today)
    ov, st = eng.overview(), eng.status()
    cur = eng.current
    nxt = eng.next_period
    preg = ov["pregnancy"] or {}
    return {
        "user_id": user.id,
        "name": user.display_name or user.username,
        "version": VERSION,
        "mode": ov["mode"],
        "pregnancy_week": preg.get("week"),
        "due_date": preg.get("due"),
        "state": st.get("state"),
        "label": st.get("label"),
        "headline": st.get("headline"),
        "summary": st.get("sub"),
        "cycle_day": st.get("cycle_day"),
        "phase": st.get("phase"),
        "pregnancy_chance": st.get("chance"),
        "in_period": st.get("state") == "period",
        "fertile": st.get("phase") in ("fertile", "ovulation"),
        "days_until_period": (nxt - today).days if nxt else None,
        "next_period": ov["next_period"],
        "ovulation": cur.ovulation.isoformat() if cur else None,
        "cycle_length": ov["predicted_cycle_length"],
        "period_length": ov["predicted_period_length"],
        "today": today.isoformat(),
        "events": [{**e, "start": e["start"].isoformat(), "end": e["end"].isoformat()} for e in _events(eng, today)],
    }


EVENT_KINDS = ("period", "fertile", "ovulation")


def _events(eng, today: date) -> list[dict]:
    """Calendar events: logged/predicted periods, fertile windows, ovulation (last 60 days + predictions). End inclusive."""
    out = []
    for s in eng.segments:
        if s.end < today - timedelta(days=60):
            continue
        out += [
            {
                "kind": "period",
                "title": _("Predicted period") if s.predicted else _("Period"),
                "start": s.start,
                "end": s.period_end,
            },
        ]
        if not eng.profile.hormonal:  # no ovulation on hormonal birth control
            out += [
                {"kind": "fertile", "title": _("Fertile window"), "start": s.fertile_start, "end": s.fertile_end},
                {"kind": "ovulation", "title": _("Ovulation (estimated)"), "start": s.ovulation, "end": s.ovulation},
            ]
    if eng.pregnancy():  # only the cycle that led to the pregnancy, no future predictions
        lmp = date.fromisoformat(eng.pregnancy()["lmp"])
        out = [e for e in out if e["start"] <= lmp + timedelta(days=28)]
    return out


@router.get("/api/ha/{token}/calendar.ics")
def ha_calendar(token: str, db: SessionDep, tz: str | None = None, type: str | None = None):
    """iCalendar feed (HA Remote Calendar, Google/Apple/Outlook). `type=period,fertile,ovulation` limits event kinds,
    so each kind can be subscribed as its own calendar with its own colour."""
    user = _owner(db, "ha", token)
    today = _local_today(tz)
    kinds = set((type or ",".join(EVENT_KINDS)).split(",")) & set(EVENT_KINDS)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Bloomery//Cycle//EN",
        "CALSCALE:GREGORIAN",
        f"X-WR-CALNAME:Bloomery{'' if len(kinds) == 3 else ' ' + ' & '.join(sorted(kinds)).title()}",
    ]
    for e in _events(build_engine(db, user, today), today):
        if e["kind"] in kinds:
            lines += [
                "BEGIN:VEVENT",
                f"UID:{e['kind']}-{e['start'].isoformat()}@bloomery",
                f"DTSTAMP:{stamp}",
                f"DTSTART;VALUE=DATE:{e['start']:%Y%m%d}",
                f"DTEND;VALUE=DATE:{e['end'] + timedelta(days=1):%Y%m%d}",
                f"SUMMARY:{e['title']}",
                "TRANSP:TRANSPARENT",
                "END:VEVENT",
            ]
    lines.append("END:VCALENDAR")
    return Response("\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8")
