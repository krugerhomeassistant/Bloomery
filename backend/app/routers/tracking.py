import json
import re
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlmodel import delete, select

from .. import contraception
from .. import feed as feed_mod
from ..catalog import LABELS, PAIN_TAGS, VALID, catalog_json, has_new_conflict
from ..cycles import symptom_heatmap, symptom_patterns
from ..deps import SessionDep, TodayDep, UserDep, bc_config, build_engine
from ..i18n import LANGS, _, language
from ..models import BLEEDING, ChatMessage, CustomTag, DayLog, Flow, InsightCache, Setting, User, has_spotting, now
from ..ratings import LEVELS, RATINGS, rating_summary
from .auth import public_user
from .custom_tags import TagData, import_tags, owned

router = APIRouter(prefix="/api", tags=["tracking"])
D = timedelta


@router.get("/catalog")
def catalog(lang: str = "en"):
    with language(lang):
        return catalog_json()


# ---------------------------------------------------------------- profile
class ProfileIn(BaseModel):
    display_name: str | None = None
    cycle_length: int | None = Field(None, ge=15, le=90)
    period_length: int | None = Field(None, ge=1, le=15)
    luteal_length: int | None = Field(None, ge=8, le=20)
    goal: Literal["track", "conceive", "avoid"] | None = None
    birth_year: int | None = Field(None, ge=1900, le=2100)
    temp_unit: Literal["C", "F"] | None = None
    weight_unit: Literal["kg", "lb"] | None = None
    onboarded: bool | None = None

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        name = value.strip()
        if not 1 <= len(name) <= 50:
            raise ValueError("Enter a name with 1 to 50 characters.")
        return name


@router.put("/profile")
def update_profile(body: ProfileIn, user: UserDep, db: SessionDep):
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(user, k, v)
    db.add(user)
    db.commit()
    db.refresh(user)
    return public_user(user)


class LanguageIn(BaseModel):
    lang: str

    @field_validator("lang")
    @classmethod
    def supported(cls, value: str) -> str:
        if value not in LANGS:
            raise ValueError("Unsupported language")
        return value


@router.put("/language")
def set_language(body: LanguageIn, user: UserDep, db: SessionDep):
    db.merge(Setting(key=f"lang:{user.id}", value=json.dumps(body.lang)))
    db.exec(delete(InsightCache).where(InsightCache.user_id == user.id))  # today's AI insight was in the old language
    db.commit()
    return public_user(user)


class WordsIn(BaseModel):
    """Own word swaps, e.g. "period" -> "tyd van die maand". Whole words, any case."""

    words: list[tuple[str, str]] = Field(max_length=200)

    @field_validator("words")
    @classmethod
    def clean(cls, v: list[tuple[str, str]]) -> list[tuple[str, str]]:
        out: dict[str, str] = {}
        for a, b in v:
            a, b = (" ".join(re.sub(r'["\\\n\r{}]', " ", x).split()) for x in (a, b))
            if a and b and len(a) <= 40 and len(b) <= 40:
                out.setdefault(a.lower(), b)
        return list(out.items())


@router.put("/words")
def set_words(body: WordsIn, user: UserDep, db: SessionDep):
    db.merge(Setting(key=f"words:{user.id}", value=json.dumps(body.words)))
    db.exec(delete(InsightCache).where(InsightCache.user_id == user.id))  # today's insight used the old words
    db.commit()
    return public_user(user)


class LifeStageIn(BaseModel):
    mode: Literal["cycle", "pregnancy", "perimenopause"]
    lmp: date | None = None


@router.put("/life-stage")
def set_life_stage(body: LifeStageIn, user: UserDep, db: SessionDep):
    lmp = body.lmp.isoformat() if body.mode == "pregnancy" and body.lmp else None
    db.merge(Setting(key=f"mode:{user.id}", value=json.dumps({"mode": body.mode, "lmp": lmp})))
    db.exec(
        delete(InsightCache).where(InsightCache.user_id == user.id)
    )  # daily AI insight was written for the old stage
    db.commit()
    return public_user(user)


# ---------------------------------------------------------------- day logs
class LogIn(BaseModel):
    flow: Flow | None = None
    tags: dict[str, list[str]] = {}
    temperature: float | None = Field(None, ge=34, le=43)
    weight: float | None = Field(None, gt=0, lt=500)
    water_ml: int | None = Field(None, ge=0, le=20000)
    sleep_hours: float | None = Field(None, ge=0, le=24)
    notes: str = Field("", max_length=5000)

    @model_validator(mode="after")
    def check_details(self):
        if self.tags.get("spotting") and not has_spotting(self):
            raise ValueError("Spotting details require spotting")
        return self

    @field_validator("tags")
    @classmethod
    def _valid_tags(cls, v: dict[str, list[str]]):
        out = {}
        for cat, vals in v.items():
            if cat in RATINGS:
                if len(vals) > 1 or any(value not in LEVELS for value in vals):
                    raise ValueError("Choose one rating from 0 to 4")
                if vals:
                    out[cat] = vals
                continue
            if cat == "custom":
                if vals:
                    out[cat] = sorted(set(vals))
                continue
            if cat == "spotting":
                levels = {"light", "medium", "heavy"}
                colors = {"red", "brown"}
                values = set(vals)
                if values - levels - colors or len(values & levels) > 1 or len(values & colors) > 1:
                    raise ValueError("Invalid spotting details")
                if values:
                    out[cat] = sorted(values)
                continue
            if cat not in VALID:
                raise ValueError(f"unknown category {cat}")
            bad = set(vals) - VALID[cat]
            if bad:
                raise ValueError(f"unknown {cat} values {sorted(bad)}")
            if vals:
                out[cat] = sorted(set(vals))
        return out


def _get_log(db, user: User, d: date) -> DayLog | None:
    return db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day == d)).first()


def _is_empty(l: DayLog) -> bool:
    return not (l.flow or l.tags or l.temperature or l.weight or l.water_ml or l.sleep_hours is not None or l.notes)


@router.get("/logs")
def list_logs(user: UserDep, db: SessionDep, start: date, end: date):
    rows = db.exec(
        select(DayLog).where(DayLog.user_id == user.id, DayLog.day >= start, DayLog.day <= end).order_by(DayLog.day)
    ).all()
    return [r.model_dump(exclude={"user_id", "id"}) for r in rows]


@router.get("/logs/{day}")
def get_log(day: date, user: UserDep, db: SessionDep):
    l = _get_log(db, user, day)
    return l.model_dump(exclude={"user_id", "id"}) if l else {"day": day, "flow": None, "tags": {}, "notes": ""}


@router.put("/logs/{day}")
def put_log(
    day: date, body: LogIn, user: UserDep, db: SessionDep, confirm_change: bool = False, revision: str | None = None
):
    if revision is not None:
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    l = _get_log(db, user, day)
    if revision is not None and revision != (l.updated_at.isoformat() if l else "empty"):
        raise HTTPException(409, "Entry changed")
    l = l or DayLog(user_id=user.id, day=day)
    if custom := body.tags.get("custom"):
        allowed = {t.id for t in owned(db, user) if not t.archived or t.id in l.tags.get("custom", [])}
        if set(custom) - allowed:
            raise HTTPException(422, "Unknown or archived tag")
    if body.flow in BLEEDING and has_spotting(body) and not (l.flow in BLEEDING and has_spotting(l)):
        raise HTTPException(422, "Choose one bleeding type")
    if not confirm_change and (
        (l.flow in BLEEDING and has_spotting(body) and body.flow not in BLEEDING)
        or (has_spotting(l) and body.flow in BLEEDING and not has_spotting(body))
    ):
        raise HTTPException(409, _("Confirm the change of bleeding type"))
    if has_new_conflict(body.tags, l.tags):
        raise HTTPException(422, _("Conflicting selections. Review the daily log."))
    before = {f"{c}:{v}" for c, vs in (l.tags or {}).items() for v in vs}
    for k, v in body.model_dump().items():
        setattr(l, k, v)
    l.updated_at = now()
    if _is_empty(l):
        if l.id:
            db.delete(l)
        db.commit()
        return {"day": day, "deleted": True}
    db.add(l)
    db.commit()
    db.refresh(l)
    out = l.model_dump(exclude={"user_id", "id"})
    if l.tags:
        eng = build_engine(db, user, day)
        logs = db.exec(select(DayLog).where(DayLog.user_id == user.id)).all()
        pats = symptom_patterns(eng, [(x.day, x.tags) for x in logs], LABELS)["patterns"]
        added: dict[str, list[str]] = {}  # comment only on what was just added
        for c, vs in l.tags.items():
            added[c] = [v for v in vs if f"{c}:{v}" not in before]
        out["note"] = feed_mod.log_note(eng, pats, day, added)
        if out["note"]:  # keep the latest note so Today can show it again as a card
            db.merge(Setting(key=f"lognote:{user.id}", value=json.dumps({"day": day.isoformat(), "text": out["note"]})))
            db.commit()
    return out


# ---------------------------------------------------------------- period editing
class PeriodEdit(BaseModel):
    add: list[date] = []
    remove: list[date] = []


def _set_flow(db, user: User, d: date, flow: str | None):
    l = _get_log(db, user, d)
    if l and has_spotting(l) and l.flow not in BLEEDING:
        return
    if flow is None:
        if l and l.flow:
            l.flow = None
            if _is_empty(l):
                db.delete(l)
            else:
                db.add(l)
        return
    if l is None:
        l = DayLog(user_id=user.id, day=d)
    if l.flow not in BLEEDING:
        l.flow = flow
    db.add(l)


@router.put("/period")
def edit_period(body: PeriodEdit, user: UserDep, db: SessionDep):
    """Calendar edit mode: toggle bleeding days."""
    for d in body.add:
        if (existing := _get_log(db, user, d)) and has_spotting(existing) and existing.flow not in BLEEDING:
            raise HTTPException(409, _("Change the bleeding type in the daily log first."))
    for d in body.add:
        _set_flow(db, user, d, "medium")
    for d in body.remove:
        _set_flow(db, user, d, None)
    db.commit()
    return {"ok": True}


class PeriodStart(BaseModel):
    day: date


@router.post("/period/start")
def period_start(body: PeriodStart, user: UserDep, db: SessionDep, today: TodayDep):
    """Flo-style 'Log period': mark start + expected length (user can trim later)."""
    eng = build_engine(db, user, today)
    skipped = 0
    for i in range(eng.predicted_period):
        target = body.day + D(days=i)
        existing = _get_log(db, user, target)
        if existing and has_spotting(existing) and existing.flow not in BLEEDING:
            if not i:
                raise HTTPException(409, _("Change the bleeding type in the daily log first."))
            skipped += 1
            continue
        _set_flow(db, user, target, "medium")
    db.commit()
    return {"ok": True, "days": eng.predicted_period - skipped}


@router.post("/period/end")
def period_end(body: PeriodStart, user: UserDep, db: SessionDep):
    """Mark `day` as the last period day: clears bleeding in the following contiguous run."""
    d = body.day + D(days=1)
    while (l := _get_log(db, user, d)) and l.flow in BLEEDING:
        _set_flow(db, user, d, None)
        d += D(days=1)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- cycle views
@router.get("/cycle/overview")
def overview(user: UserDep, db: SessionDep, today: TodayDep):
    return build_engine(db, user, today).overview()


@router.get("/cycle/calendar")
def calendar(user: UserDep, db: SessionDep, today: TodayDep, start: date, end: date):
    if (end - start).days > 800:
        raise HTTPException(400, _("Range too large"))
    eng = build_engine(db, user, today)
    days = eng.calendar(start, end)
    logs = {
        l.day.isoformat(): l
        for l in db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day >= start, DayLog.day <= end)).all()
    }
    for d in days:
        l = logs.get(d["date"])
        d["flow"] = l.flow if l else None
        d["spotting"] = bool(l and has_spotting(l))
        d["has_log"] = bool(l and (l.tags or l.notes or l.temperature or l.weight or l.sleep_hours is not None))
    return days


@router.get("/feed")
def daily_feed(user: UserDep, db: SessionDep, today: TodayDep):
    """Rule-based cards for Today: milestones, recap, symptom forecasts, phase tip."""
    logs = db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day <= today)).all()
    cards = feed_mod.feed(build_engine(db, user, today), logs, today, user.goal)
    note = db.get(Setting, f"lognote:{user.id}")
    if note and (n := json.loads(note.value))["day"] == today.isoformat():
        cards.insert(0, {"kind": "note", "emoji": "💬", "title": _("About today's log"), "text": n["text"]})
    if bc := contraception.status(bc_config(db, user.id), today):
        cards.insert(0, bc)
    return cards


# ---------------------------------------------------------------- birth control
class ContraceptionIn(BaseModel):
    method: Literal[contraception.METHODS]  # type: ignore[valid-type]
    start: date | None = None  # pack start / ring inserted / first patch / last injection / IUD or implant fitted
    pill_type: Literal["21_7", "24_4", "28", "pop"] | None = None
    expires: date | None = None  # IUD / implant replacement date


@router.get("/contraception")
def get_contraception(user: UserDep, db: SessionDep, today: TodayDep):
    cfg = bc_config(db, user.id)
    return {"config": cfg or {"method": "none"}, "status": contraception.status(cfg, today)}


@router.put("/contraception")
def put_contraception(body: ContraceptionIn, user: UserDep, db: SessionDep, today: TodayDep):
    if body.method in ("pill", "ring", "patch", "injection") and not body.start:
        raise HTTPException(422, _("Choose the start date"))
    key = f"bc:{user.id}"
    if body.method == "none":
        if row := db.get(Setting, key):
            db.delete(row)
    else:
        db.merge(Setting(key=key, value=body.model_dump_json()))
    db.exec(delete(InsightCache).where(InsightCache.user_id == user.id))  # AI insight mentions fertility
    db.commit()
    return get_contraception(user, db, today)


@router.get("/report")
def doctor_report(user: UserDep, db: SessionDep, today: TodayDep, months: int = 6, notes: bool = False):
    """Data for the printable doctor's report (last `months` months)."""
    from ..report import build

    logs = db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day <= today)).all()
    return build(build_engine(db, user, today), logs, user, today, max(1, min(months, 24)), notes)


@router.get("/insights")
def insights(user: UserDep, db: SessionDep, today: TodayDep):
    eng = build_engine(db, user, today)
    logs = db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day <= today)).all()
    cur = eng.current
    temps = []
    if cur:
        temps = [
            {"date": l.day.isoformat(), "value": l.temperature}
            for l in sorted(logs, key=lambda x: x.day)
            if l.temperature and l.day >= cur.start
        ]
    weights = [
        {"date": l.day.isoformat(), "value": l.weight}
        for l in sorted(logs, key=lambda x: x.day)
        if l.weight and l.day >= today - D(days=180)
    ]
    return {
        "ratings": rating_summary(logs, today, PAIN_TAGS),
        "stats": eng.stats(),
        "flags": eng.flags(),
        "symptoms": symptom_patterns(eng, [(l.day, l.tags) for l in logs], LABELS),
        "heatmap": symptom_heatmap(eng, [(l.day, l.tags) for l in logs], LABELS),
        "temperature": temps,
        "weight": weights,
        "overview": eng.overview(),
    }


class TrackingPreferences(BaseModel):
    categoryOrder: list[str] = []
    hiddenCategories: list[str] = []
    hiddenItems: list[str] = []
    favorites: list[str] = []

    @field_validator("*")
    @classmethod
    def unique(cls, values):
        return list(dict.fromkeys(values))


@router.get("/tracking-preferences")
def preferences(user: UserDep, db: SessionDep):
    row = db.get(Setting, f"tracking:{user.id}")
    return TrackingPreferences.model_validate_json(row.value) if row else TrackingPreferences()


Action = Literal["energy", "mood", "sleep"]


class QuickActions(BaseModel):
    enabled: bool = True
    order: list[Action] = ["energy", "mood", "sleep"]

    @field_validator("order")
    @classmethod
    def unique(cls, order):
        if len(set(order)) != len(order):
            raise ValueError("Duplicate action")
        return order


@router.get("/quick-actions")
def quick_actions(user: UserDep, db: SessionDep):
    row = db.get(Setting, f"actions:{user.id}")
    if row:
        return QuickActions.model_validate_json(row.value)
    prefs = preferences(user, db)
    actions = QuickActions()
    favorites = {key.split(":")[0] for key in prefs.favorites if key not in prefs.hiddenItems}
    actions.order.sort(key=lambda key: key not in favorites)
    return actions


@router.put("/quick-actions")
def save_actions(body: QuickActions, profile: int, user: UserDep, db: SessionDep):
    if profile != user.id:
        raise HTTPException(409, "Profile changed")
    db.merge(Setting(key=f"actions:{user.id}", value=body.model_dump_json()))
    db.commit()
    return body


class CheckInOptions(BaseModel, extra="forbid"):
    mode: Literal["off", "paused", "active"] = "off"
    interval: Literal[1, 2, 7] = 1
    topics: list[Action] = Field(default=["energy", "mood", "sleep"], min_length=1, max_length=3)

    @field_validator("topics")
    @classmethod
    def unique(cls, topics):
        if len(set(topics)) != len(topics):
            raise ValueError("Duplicate topic")
        return topics


class CheckInState(BaseModel):
    options: CheckInOptions = CheckInOptions()
    start: date
    day: date
    skipped: list[Action] = []
    done: bool = False


def check_state(user, db, today):
    row = db.get(Setting, f"checkins:{user.id}")
    state = CheckInState.model_validate_json(row.value) if row else CheckInState(start=today, day=today)
    if state.day != today:
        state.day, state.skipped, state.done = today, [], False
    return state


def store_check(user, db, state):
    db.merge(Setting(key=f"checkins:{user.id}", value=state.model_dump_json()))


def questions(state, prefs, log):
    options = state.options
    elapsed = (state.day - state.start).days
    if state.done or options.mode != "active" or elapsed < 0 or elapsed % options.interval:
        return []
    topics = options.topics
    offset = (elapsed // options.interval) % len(topics)
    result = []
    for key in topics[offset:] + topics[:offset]:
        if key in state.skipped or key in prefs.hiddenCategories:
            continue
        if key == "mood" and all(f"mood:{v}" in prefs.hiddenItems for v in VALID[key]):
            continue
        if log and (log.tags.get(key) or (key == "sleep" and log.sleep_hours is not None)):
            continue
        result.append(key)
    return result


@router.get("/check-ins")
def check_ins(profile: int, user: UserDep, db: SessionDep, today: TodayDep):
    if profile != user.id:
        raise HTTPException(409, "Profile changed")
    state = check_state(user, db, today)
    choices = questions(state, preferences(user, db), _get_log(db, user, today))
    return {"day": today, "options": state.options, "topic": choices[0] if choices else None, "more": len(choices) > 1}


@router.put("/check-ins")
def configure_checks(body: CheckInOptions, profile: int, user: UserDep, db: SessionDep, today: TodayDep):
    if profile != user.id:
        raise HTTPException(409, "Profile changed")
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    state = check_state(user, db, today)
    if state.options.mode != "active" or body.interval != state.options.interval:
        state.start = today
    state.options = body
    store_check(user, db, state)
    db.commit()
    return body


def current_question(user, db, today, key, prefs, log):
    state = check_state(user, db, today)
    if questions(state, prefs, log)[:1] != [key]:
        raise HTTPException(409, "Question changed")
    return state


@router.post("/check-ins/{day}/{topic}/{operation}")
def skip_check(
    day: date,
    topic: Action,
    operation: Literal["skip", "hide"],
    profile: int,
    user: UserDep,
    db: SessionDep,
    today: TodayDep,
):
    if profile != user.id or day != today:
        raise HTTPException(409, "Profile or day changed")
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    state = current_question(user, db, today, topic, preferences(user, db), _get_log(db, user, day))
    state.skipped.append(topic)
    state.done = operation == "hide"
    store_check(user, db, state)
    db.commit()
    return {"ok": True}


class QuickEntry(BaseModel, extra="forbid"):
    profile: int
    action: Action
    check_in: bool = False
    revision: str | None
    values: list[str] = Field(max_length=50)
    sleep_hours: float | None = Field(None, ge=0, le=24)


@router.patch("/logs/{day}")
def quick_entry(day: date, body: QuickEntry, user: UserDep, db: SessionDep, today: TodayDep):
    # Reserve SQLite's writer before reading, including when there is no row yet.
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    key = body.action
    actions = quick_actions(user, db)
    prefs = preferences(user, db)
    if (
        day != today
        or body.profile != user.id
        or (not body.check_in and (not actions.enabled or key not in actions.order))
        or key in prefs.hiddenCategories
    ):
        raise HTTPException(409, "Action unavailable")
    log = _get_log(db, user, day)
    if (log.updated_at.isoformat() if log else None) != body.revision:
        raise HTTPException(409, "Entry changed")
    if body.check_in:
        state = current_question(user, db, today, key, prefs, log)
        if not body.values and (key != "sleep" or body.sleep_hours is None):
            raise HTTPException(422, "Missing answer")
        state.done = True
        store_check(user, db, state)
    log = log or DayLog(user_id=user.id, day=day)
    allowed = LEVELS if key == "energy" else VALID[key]
    if set(body.values) - allowed or (key == "energy" and len(body.values) > 1):
        raise HTTPException(422, "Invalid selection")
    hidden = {v for v in allowed if f"{key}:{v}" in prefs.hiddenItems}
    if hidden.intersection(body.values):
        raise HTTPException(409, "Option unavailable")
    tags = dict(log.tags)
    previous = tags.pop(key, [])
    values = set(body.values) | hidden.intersection(previous)
    if values:
        tags[key] = sorted(values)
    if has_new_conflict({key: list(values)}, {key: previous}):
        raise HTTPException(422, "Conflicting selections")
    log.tags = tags
    if key == "sleep" and "sleep_hours" in body.model_fields_set:
        log.sleep_hours = body.sleep_hours
    if _is_empty(log):
        if log.id:
            db.delete(log)
    else:
        log.updated_at = now()
        db.add(log)
    db.commit()
    return {"ok": True}


def store_preferences(user, db, body):
    options = {
        **VALID,
        "flow": BLEEDING,
        "spotting": {"present"},
        "custom": {tag.id for tag in owned(db, user)},
    }
    keys = {f"{category}:{v}" for category, items in options.items() for v in items}
    # These sections have a position but no visibility or favourite settings.
    sortable = set(options) | {"ratings", "measurements"}
    if (
        set(body.categoryOrder) - sortable
        or set(body.hiddenCategories) - set(options)
        or set(body.hiddenItems + body.favorites) - keys
    ):
        raise HTTPException(422, "Unknown tracking option")
    db.merge(Setting(key=f"tracking:{user.id}", value=body.model_dump_json()))


@router.put("/tracking-preferences")
def set_preferences(body: TrackingPreferences, user: UserDep, db: SessionDep):
    store_preferences(user, db, body)
    db.commit()
    return body


@router.delete("/tracking-preferences")
def reset_preferences(user: UserDep, db: SessionDep):
    db.exec(delete(Setting).where(Setting.key == f"tracking:{user.id}"))
    db.commit()
    return TrackingPreferences()


# ---------------------------------------------------------------- data ownership
@router.get("/export")
def export(user: UserDep, db: SessionDep):
    logs = db.exec(select(DayLog).where(DayLog.user_id == user.id).order_by(DayLog.day)).all()
    return {
        "app": "bloomery",
        "version": 2,
        "tracking_preferences": preferences(user, db),
        "custom_tags": [TagData.model_validate(t, from_attributes=True).model_dump() for t in owned(db, user)],
        "exported_at": now().isoformat(),
        "profile": public_user(user),
        "logs": [l.model_dump(mode="json", exclude={"user_id", "id"}) for l in logs],
    }


class ImportBody(BaseModel):
    tracking_preferences: TrackingPreferences | None = None
    custom_tags: list[TagData] = []
    logs: list[dict]
    replace: bool = False


@router.post("/import")
def import_data(body: ImportBody, user: UserDep, db: SessionDep):
    mapped = import_tags(db, user, body.custom_tags)
    if prefs := body.tracking_preferences:
        for items in (prefs.favorites, prefs.hiddenItems):
            for i, key in enumerate(items):
                if key.startswith("custom:"):
                    target = mapped.get(key[7:])
                    if not target:
                        raise HTTPException(422, "Unknown custom tag")
                    items[i] = "custom:" + target
        db.flush()
        store_preferences(user, db, prefs)
    if body.replace:
        db.exec(delete(DayLog).where(DayLog.user_id == user.id))
    n = 0
    for raw in body.logs:
        try:
            d = date.fromisoformat(str(raw["day"]))
            data = LogIn.model_validate({k: raw.get(k) for k in LogIn.model_fields if raw.get(k) is not None})
            if custom := data.tags.get("custom"):
                data.tags["custom"] = sorted({mapped[i] for i in custom})
        except (ValueError, KeyError) as exc:
            raise HTTPException(422, "Invalid log or unknown tag") from exc
        l = _get_log(db, user, d) or DayLog(user_id=user.id, day=d)
        if not body.replace and (
            (has_spotting(l) and data.flow in BLEEDING and not has_spotting(data))
            or (l.flow in BLEEDING and has_spotting(data) and data.flow not in BLEEDING)
        ):
            raise HTTPException(409, _("Change the bleeding type in the daily log first."))
        if has_new_conflict(data.tags, l.tags):
            raise HTTPException(422, _("Conflicting selections. Review the daily log."))
        for k, v in data.model_dump().items():
            setattr(l, k, v)
        db.add(l)
        n += 1
    db.commit()
    return {"imported": n}


class OtherImport(BaseModel):
    content: str = Field(max_length=20_000_000)


@router.post("/import/other")
def import_other(body: OtherImport, user: UserDep, db: SessionDep):
    """Period history from Flo / Clue / CSV. Never overwrites days you already logged as bleeding."""
    from ..importers import ImportFormatError, parse

    try:
        source, days = parse(body.content)
    except ImportFormatError as e:
        raise HTTPException(422, str(e)) from e
    if not days:
        raise HTTPException(422, f"Recognised a {source} file but found no period days in it.")
    periods = 0
    for d, e in days.items():
        if e.get("flow"):
            _set_flow(db, user, d, e["flow"])
            periods += 1
        if e.get("tags") or e.get("temperature"):
            db.flush()
            l = _get_log(db, user, d) or DayLog(user_id=user.id, day=d)
            tags = {c: set(v) for c, v in (l.tags or {}).items()}
            for c, vs in (e.get("tags") or {}).items():
                tags.setdefault(c, set()).update(vs)
            if has_new_conflict(tags, l.tags):
                raise HTTPException(409, _("Conflicting selections. Review the daily log."))
            l.tags = {c: sorted(v) for c, v in tags.items()}
            if e.get("temperature") and not l.temperature:
                l.temperature = e["temperature"]
            db.add(l)
    db.commit()
    return {
        "source": source,
        "days": len(days),
        "period_days": periods,
        "first": min(days).isoformat(),
        "last": max(days).isoformat(),
    }


@router.delete("/account")
def delete_account(request: Request, user: UserDep, db: SessionDep):
    for m in (DayLog, CustomTag, ChatMessage, InsightCache):
        db.exec(delete(m).where(m.user_id == user.id))
    u = str(user.id)  # per-user settings: <kind>:<uid>, recap:<uid>:<start>, and token rows whose value is the uid
    db.exec(
        delete(Setting).where(
            Setting.key.like(f"%:{u}")
            | Setting.key.like(f"%:{u}:%")
            | (Setting.key.like("share:%") | Setting.key.like("ha:%") | Setting.key.like("api:%"))
            & (Setting.value == u)
        )
    )
    db.delete(user)
    db.commit()
    request.session.clear()
    return {"ok": True}
