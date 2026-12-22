"""Daily notifications via ntfy / Gotify / Home Assistant / Discord / any JSON webhook or Web Push.

Works over plain HTTP LAN installs (Web Push needs HTTPS). Settings live in the Setting table under
"notify:<user_id>" and execution status (without health content, URLs or tokens) under "notify_state:<user_id>".
"""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import httpx
from sqlmodel import Session, select

from . import contraception, push
from .db import get_engine
from .deps import bc_config, build_engine
from .feed import feed
from .i18n import _, language, user_lang, user_words
from .models import DayLog, Setting, User, has_saved_entry

log = logging.getLogger("bloomery.notify")
UTC = ZoneInfo("UTC")
KINDS = ("milestone", "forecast", "recap", "tip", "pill", "daily_log")
LEGACY_KINDS = ("milestone", "forecast", "recap", "tip", "pill")
DEFAULTS: dict = {
    "url": "",
    "time": "08:00",
    "tz": "UTC",
    "kinds": ["milestone", "forecast", "recap"],
    "times": {},
    "discreet": False,
    "last": "",
}
MAX_RETRIES = 3
RETRY_DELAYS = (timedelta(minutes=5), timedelta(minutes=15))
STATE_RETENTION_DAYS = 14
_TICK_LOCK = asyncio.Lock()


@dataclass
class DeliveryResult:
    push_accepted: int = 0
    push_failed: int = 0
    push_expired: int = 0
    url_accepted: int = 0
    url_failed: int = 0
    error_code: str | None = None

    @property
    def accepted(self) -> int:
        return self.push_accepted + self.url_accepted

    def channels_dict(self) -> dict[str, int]:
        return {
            "push_accepted": self.push_accepted,
            "push_failed": self.push_failed,
            "push_expired": self.push_expired,
            "url_accepted": self.url_accepted,
            "url_failed": self.url_failed,
        }


def utc_now() -> datetime:
    return datetime.now(UTC)


def key(uid: int) -> str:
    return f"notify:{uid}"


def state_key(uid: int) -> str:
    return f"notify_state:{uid}"


def load(db: Session, uid: int) -> dict:
    row = db.get(Setting, key(uid))
    raw = json.loads(row.value) if row else {}
    cfg = {**DEFAULTS, **raw}
    cfg["times"] = {k: v for k, v in (raw.get("times") or {}).items() if k in KINDS and v}
    cfg["kinds"] = list(dict.fromkeys(k for k in cfg.get("kinds", []) if k in KINDS))
    cfg["discreet"] = bool(cfg.get("discreet", False))
    return cfg


def store(db: Session, uid: int, cfg: dict) -> None:
    db.merge(Setting(key=key(uid), value=json.dumps(cfg)))
    db.commit()


def load_state(db: Session, uid: int) -> dict:
    row = db.get(Setting, state_key(uid))
    if not row:
        return {"records": {}, "last_test": None}
    try:
        raw = json.loads(row.value)
    except Exception:
        return {"records": {}, "last_test": None}
    records = raw.get("records") if isinstance(raw.get("records"), dict) else {}
    last_test = raw.get("last_test") if isinstance(raw.get("last_test"), dict) else None
    return {"records": dict(records), "last_test": last_test}


def store_state(db: Session, uid: int, state: dict, today: date | None = None) -> None:
    ref = today or utc_now().date()
    cutoff = (ref - timedelta(days=STATE_RETENTION_DAYS)).isoformat()
    records = {
        k: v for k, v in (state.get("records") or {}).items() if isinstance(v, dict) and v.get("day", "") >= cutoff
    }
    clean = {"records": records, "last_test": state.get("last_test")}
    db.merge(Setting(key=state_key(uid), value=json.dumps(clean)))
    db.commit()


def kind_time(cfg: dict, kind: str) -> str:
    return (cfg.get("times") or {}).get(kind) or cfg["time"]


def user_local_now(cfg: dict, now_utc: datetime | None = None) -> datetime:
    base = now_utc or utc_now()
    if base.tzinfo is None:
        base = base.replace(tzinfo=UTC)
    try:
        return base.astimezone(ZoneInfo(cfg["tz"]))
    except Exception:
        return base.astimezone(UTC)


def _error_code_for_exception(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return "provider_http_error"
    if isinstance(exc, httpx.HTTPError):
        return "network_error"
    return "delivery_error"


def _error_code_for_url(exc: Exception) -> str:
    return _error_code_for_exception(exc)


async def send(url: str, title: str, message: str, *, discreet: bool = False) -> None:
    """Pick the payload shape from the URL. Raises httpx errors on failure."""
    u = urlsplit(url)
    async with httpx.AsyncClient(timeout=15) as c:
        if "ntfy" in u.netloc:  # JSON publish keeps emoji/unicode safe (headers can't carry them)
            payload: dict = {"topic": u.path.strip("/"), "title": title, "message": message}
            if not discreet:
                payload["tags"] = ["cherry_blossom"]
            r = await c.post(f"{u.scheme}://{u.netloc}", json=payload)
        elif "discord" in u.netloc:
            r = await c.post(url, json={"content": f"**{title}**\n{message}"})
        else:  # Gotify (…/message?token=…), Home Assistant webhook, generic
            r = await c.post(url, json={"title": title, "message": message, "priority": 5})
        r.raise_for_status()


async def deliver_detailed(
    db: Session,
    uid: int,
    url: str,
    title: str,
    message: str,
    *,
    target_url: str = "/",
    tag: str = "bloomery-daily",
    discreet: bool = False,
) -> DeliveryResult:
    """Send to the configured URL and every push-enabled device, returning honest per-channel counts."""
    res = DeliveryResult()
    if url:
        try:
            await send(url, title, message, discreet=discreet)
            res.url_accepted = 1
        except Exception as e:
            res.url_failed = 1
            res.error_code = res.error_code or _error_code_for_url(e)
            if isinstance(e, httpx.HTTPStatusError):
                log.warning("notification to user %s via URL rejected: HTTP %s", uid, e.response.status_code)
            else:
                log.warning("notification to user %s via URL failed: %s", uid, e.__class__.__name__)
    try:
        pr = await push.send_detailed(db, uid, title, message, url=target_url, tag=tag)
        res.push_accepted = pr.accepted
        res.push_failed = pr.failed
        res.push_expired = pr.expired
        if pr.error_code and not res.error_code:
            res.error_code = pr.error_code
    except Exception as e:
        res.push_failed += 1
        res.error_code = res.error_code or _error_code_for_exception(e)
        log.warning("push to user %s failed: %s", uid, e.__class__.__name__)
    if res.accepted == 0 and not res.error_code and res.push_expired > 0:
        res.error_code = "subscription_expired"
    return res


async def deliver(db: Session, uid: int, url: str, title: str, message: str) -> int:
    """Send to the configured URL (ntfy/Gotify/HA/Discord) and to every push-enabled device. Returns deliveries."""
    return (await deliver_detailed(db, uid, url, title, message)).accepted


def daily_log_entry_exists(db: Session, uid: int, today: date) -> bool:
    row = db.exec(select(DayLog).where(DayLog.user_id == uid, DayLog.day == today)).first()
    return has_saved_entry(row)


def compose_by_kind(db: Session, user: User, today: date, kinds: list[str]) -> dict[str, list[dict]]:
    wanted = set(kinds)
    grouped: dict[str, list[dict]] = {}
    if wanted & {"milestone", "forecast", "recap", "tip"}:
        logs = db.exec(select(DayLog).where(DayLog.user_id == user.id, DayLog.day <= today)).all()
        for c in feed(build_engine(db, user, today), logs, today, user.goal):
            k = c.get("kind")
            if k in wanted:
                grouped.setdefault(k, []).append(c)
    if "pill" in wanted:  # birth control reminders
        bc = contraception.status(bc_config(db, user.id), today)
        if bc and bc["action"]:
            grouped.setdefault("pill", []).append(bc)
        elif not bc_config(db, user.id):  # no method set up: the classic daily pill reminder
            grouped.setdefault("pill", []).append(
                {"emoji": "💊", "title": _("Pill reminder"), "text": _("Time to take your pill.")}
            )
    if "daily_log" in wanted and user.id is not None and not daily_log_entry_exists(db, user.id, today):
        grouped.setdefault("daily_log", []).append(
            {
                "emoji": "📝",
                "title": _("Daily log reminder"),
                "text": _("You haven't logged today yet. Tap to open today's log."),
            }
        )
    return grouped


def discreet_payload() -> tuple[str, str, str, str]:
    return "Bloomery", _("You have a new update in Bloomery."), "/", "bloomery-update"


def format_payload(
    cards_by_kind: dict[str, list[dict]], active_kinds: list[str], today: date, *, discreet: bool
) -> tuple[str, str, str, str]:
    if discreet:
        return discreet_payload()
    order = ["pill", "milestone", "forecast", "recap", "tip", "daily_log"]
    cards: list[dict] = []
    for k in order:
        if k in active_kinds:
            cards.extend(cards_by_kind.get(k, []))
    more = " " + _("(+{n} more)", n=len(cards) - 1) if len(cards) > 1 else ""
    title = f"{cards[0]['emoji']} {cards[0]['title']}{more}"
    body = "\n\n".join(f"{c['emoji']} {c['title']}: {c['text']}" for c in cards)
    target_url = f"/?log={today.isoformat()}" if "daily_log" in active_kinds else "/"
    tag = "bloomery-daily-log" if active_kinds == ["daily_log"] else "bloomery-daily"
    return title, body, target_url, tag


def compose(db: Session, user: User, today: date, kinds: list[str]) -> tuple[str, str] | None:
    grouped = compose_by_kind(db, user, today, kinds)
    active = [k for k in KINDS if grouped.get(k)]
    if not active:
        return None
    title, body, _url, _tag = format_payload(grouped, active, today, discreet=False)
    return title, body


def reconcile_config_change(
    db: Session, uid: int, old_cfg: dict, new_cfg: dict, now_utc: datetime | None = None
) -> None:
    """Allow re-evaluation after a same-day schedule/timezone change without re-sending already accepted reminders."""
    base = now_utc or utc_now()
    old_day = user_local_now(old_cfg, base).date().isoformat()
    new_day = user_local_now(new_cfg, base).date().isoformat()
    days = {old_day, new_day}
    tz_changed = old_cfg.get("tz") != new_cfg.get("tz")

    state = load_state(db, uid)
    changed = False
    for kind in KINDS:
        if tz_changed or kind_time(old_cfg, kind) != kind_time(new_cfg, kind):
            for day_str in days:
                rkey = f"{day_str}:{kind}"
                rec = state["records"].get(rkey)
                if rec and rec.get("status") in ("nothing_due", "failed", "no_target"):
                    state["records"].pop(rkey, None)
                    changed = True

    if changed:
        store_state(db, uid, state, user_local_now(new_cfg, base).date())

    if old_cfg.get("last") in days and (tz_changed or old_cfg.get("time") != new_cfg.get("time")):
        updated = dict(new_cfg)
        updated["last"] = ""
        store(db, uid, updated)


def record_test_result(
    db: Session, uid: int, cfg: dict, result: DeliveryResult, now_utc: datetime | None = None
) -> dict:
    """Record a manual test-push outcome separately so it never counts as a scheduled reminder."""
    local = user_local_now(cfg, now_utc)
    if result.accepted > 0:
        status = "sent"
        error_code = None
    else:
        status = "no_target" if result.error_code == "subscription_expired" else "failed"
        error_code = result.error_code or "delivery_error"
    state = load_state(db, uid)
    state["last_test"] = {
        "day": local.date().isoformat(),
        "at": local.isoformat(timespec="seconds"),
        "status": status,
        "channels": result.channels_dict(),
        "error_code": error_code,
    }
    store_state(db, uid, state, local.date())
    return status_payload(db, uid, cfg, now_utc=now_utc)


def status_payload(db: Session, uid: int, cfg: dict | None = None, now_utc: datetime | None = None) -> dict:
    cfg = cfg if cfg is not None else load(db, uid)
    local = user_local_now(cfg, now_utc)
    day_str = local.date().isoformat()
    state = load_state(db, uid)
    devices = len(push.subscriptions(db, uid))
    has_url = bool(cfg.get("url"))
    active_kinds = [k for k in KINDS if k in cfg.get("kinds", [])]

    categories: list[dict] = []
    checked_times: list[str] = []
    for k in active_kinds:
        rec = state["records"].get(f"{day_str}:{k}")
        if rec:
            if rec.get("checked_at"):
                checked_times.append(rec["checked_at"])
            categories.append(
                {
                    "kind": k,
                    "scheduled_time": kind_time(cfg, k),
                    "status": rec.get("status", "not_checked"),
                    "checked_at": rec.get("checked_at"),
                    "sent_at": rec.get("sent_at"),
                    "attempts": rec.get("attempts", 0),
                    "error_code": rec.get("error_code"),
                }
            )
        else:
            categories.append(
                {
                    "kind": k,
                    "scheduled_time": kind_time(cfg, k),
                    "status": "not_checked",
                    "checked_at": None,
                    "sent_at": None,
                    "attempts": 0,
                    "error_code": None,
                }
            )

    statuses = {c["status"] for c in categories}
    if not active_kinds:
        summary = "off"
    elif "failed" in statuses:
        summary = "failed"
    elif "sent" in statuses:
        summary = "sent"
    elif not has_url and devices == 0:
        summary = "no_target"
    elif "nothing_due" in statuses:
        summary = "nothing_due"
    else:
        summary = "not_checked"

    return {
        "day": day_str,
        "tz": cfg["tz"],
        "devices": devices,
        "has_url": has_url,
        "summary": summary,
        "checked_at": max(checked_times) if checked_times else None,
        "categories": categories,
        "last_test": state.get("last_test"),
    }


def _due_for_retry(rec: dict, now_utc: datetime, has_target: bool) -> bool:
    status = rec.get("status")
    if status in ("sent", "nothing_due"):
        return False
    if status == "no_target":
        return has_target
    if status == "failed":
        next_at = rec.get("next_retry_at")
        if not next_at:
            return False
        try:
            retry_dt = datetime.fromisoformat(next_at)
        except ValueError:
            return False
        if retry_dt.tzinfo is None:
            retry_dt = retry_dt.replace(tzinfo=UTC)
        return now_utc >= retry_dt
    return True


async def tick(now_utc: datetime | None = None) -> int:
    """Evaluate and send due notifications per user/category with idempotency and honest delivery tracking."""
    base_utc = now_utc or utc_now()
    if base_utc.tzinfo is None:
        base_utc = base_utc.replace(tzinfo=UTC)
    else:
        base_utc = base_utc.astimezone(UTC)

    sent = 0
    async with _TICK_LOCK:
        with Session(get_engine()) as db:
            rows = db.exec(select(Setting).where(Setting.key.startswith("notify:"))).all()
            for row in rows:
                try:
                    uid = int(row.key.split(":")[1])
                except (IndexError, ValueError):
                    continue
                cfg = load(db, uid)
                active_kinds = [k for k in KINDS if k in cfg["kinds"]]
                if not active_kinds:
                    continue
                state = load_state(db, uid)
                local = user_local_now(cfg, base_utc)
                today = local.date()
                day_str = today.isoformat()
                hhmm = local.strftime("%H:%M")
                local_iso = local.isoformat(timespec="seconds")
                has_target = bool(cfg["url"]) or bool(push.subscriptions(db, uid))
                has_today_records = any(k.startswith(f"{day_str}:") for k in state["records"])
                legacy_done = cfg.get("last") == day_str and not has_today_records

                due_by_time: dict[str, list[str]] = {}
                for kind in active_kinds:
                    if legacy_done and kind in LEGACY_KINDS:
                        continue
                    sched = kind_time(cfg, kind)
                    if hhmm < sched:
                        continue
                    rec = state["records"].get(f"{day_str}:{kind}")
                    if rec and not _due_for_retry(rec, base_utc, has_target):
                        continue
                    due_by_time.setdefault(sched, []).append(kind)

                if not due_by_time:
                    continue

                user = db.get(User, uid)
                dirty = False

                for sched in sorted(due_by_time):
                    kinds_group = due_by_time[sched]
                    has_target = bool(cfg["url"]) or bool(push.subscriptions(db, uid))
                    if not has_target:
                        for kind in kinds_group:
                            rkey = f"{day_str}:{kind}"
                            prev = state["records"].get(rkey)
                            if not prev or prev.get("status") != "no_target" or prev.get("scheduled_time") != sched:
                                state["records"][rkey] = {
                                    "day": day_str,
                                    "kind": kind,
                                    "scheduled_time": sched,
                                    "status": "no_target",
                                    "checked_at": local_iso,
                                    "sent_at": None,
                                    "attempts": prev.get("attempts", 0) if prev else 0,
                                    "channels": {},
                                    "next_retry_at": None,
                                    "error_code": prev.get("error_code") if prev else None,
                                }
                                dirty = True
                        continue

                    if user is None:
                        continue

                    with language(user_lang(db, uid), user_words(db, uid)):
                        grouped = compose_by_kind(db, user, today, kinds_group)
                        nothing_kinds = [k for k in kinds_group if not grouped.get(k)]
                        send_kinds = [k for k in kinds_group if grouped.get(k)]
                        payload = (
                            format_payload(grouped, send_kinds, today, discreet=bool(cfg.get("discreet")))
                            if send_kinds
                            else None
                        )

                    for kind in nothing_kinds:
                        rkey = f"{day_str}:{kind}"
                        prev = state["records"].get(rkey)
                        state["records"][rkey] = {
                            "day": day_str,
                            "kind": kind,
                            "scheduled_time": sched,
                            "status": "nothing_due",
                            "checked_at": local_iso,
                            "sent_at": None,
                            "attempts": prev.get("attempts", 0) if prev else 0,
                            "channels": {},
                            "next_retry_at": None,
                            "error_code": None,
                        }
                        dirty = True

                    if payload and send_kinds:
                        title, body, target_url, tag = payload
                        res = await deliver_detailed(
                            db,
                            uid,
                            cfg["url"],
                            title,
                            body,
                            target_url=target_url,
                            tag=tag,
                            discreet=bool(cfg.get("discreet")),
                        )
                        still_has_target = bool(cfg["url"]) or bool(push.subscriptions(db, uid))
                        for kind in send_kinds:
                            rkey = f"{day_str}:{kind}"
                            prev = state["records"].get(rkey) or {}
                            attempts = int(prev.get("attempts", 0)) + 1
                            if res.accepted > 0:
                                rec = {
                                    "day": day_str,
                                    "kind": kind,
                                    "scheduled_time": sched,
                                    "status": "sent",
                                    "checked_at": local_iso,
                                    "sent_at": local_iso,
                                    "attempts": attempts,
                                    "channels": res.channels_dict(),
                                    "next_retry_at": None,
                                    "error_code": None,
                                }
                            elif not still_has_target:
                                rec = {
                                    "day": day_str,
                                    "kind": kind,
                                    "scheduled_time": sched,
                                    "status": "no_target",
                                    "checked_at": local_iso,
                                    "sent_at": None,
                                    "attempts": attempts,
                                    "channels": res.channels_dict(),
                                    "next_retry_at": None,
                                    "error_code": "subscription_expired",
                                }
                            else:
                                next_retry = (
                                    (base_utc + RETRY_DELAYS[attempts - 1]).isoformat()
                                    if attempts < MAX_RETRIES
                                    else None
                                )
                                rec = {
                                    "day": day_str,
                                    "kind": kind,
                                    "scheduled_time": sched,
                                    "status": "failed",
                                    "checked_at": local_iso,
                                    "sent_at": None,
                                    "attempts": attempts,
                                    "channels": res.channels_dict(),
                                    "next_retry_at": next_retry,
                                    "error_code": res.error_code or "delivery_error",
                                }
                            state["records"][rkey] = rec
                            dirty = True
                        sent += res.accepted

                if dirty:
                    store_state(db, uid, state, today)
    return sent


async def scheduler() -> None:
    while True:
        try:
            await tick()
        except Exception:
            log.exception("notification tick failed")
        await asyncio.sleep(60)
