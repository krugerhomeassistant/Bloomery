from typing import Literal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from .. import notify, push
from ..deps import SessionDep, TodayDep, UserDep
from ..i18n import _

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

Kind = Literal["milestone", "forecast", "recap", "tip", "pill", "daily_log"]
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class NotifyIn(BaseModel):
    url: str = Field("", max_length=500)
    time: str = Field("08:00", pattern=TIME_PATTERN)
    tz: str = "UTC"
    kinds: list[Kind] = []
    times: dict[Kind, str] = {}
    discreet: bool = False

    @field_validator("url")
    @classmethod
    def _http(cls, v: str) -> str:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("URL must start with http:// or https://")
        return v.strip()

    @field_validator("tz")
    @classmethod
    def _tz(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except Exception as e:  # ZoneInfoNotFoundError is a KeyError, which pydantic won't turn into a 422
            raise ValueError(f"unknown time zone {v!r}") from e
        return v

    @field_validator("kinds")
    @classmethod
    def _dedupe_kinds(cls, v: list[Kind]) -> list[Kind]:
        return list(dict.fromkeys(v))

    @field_validator("times")
    @classmethod
    def _validate_times(cls, v: dict[Kind, str]) -> dict[Kind, str]:
        import re

        out: dict[Kind, str] = {}
        for k, t in v.items():
            t = (t or "").strip()
            if not t:
                continue
            if not re.match(TIME_PATTERN, t):
                raise ValueError(f"invalid time {t!r} for {k}")
            out[k] = t
        return out


def _public_cfg(db, uid: int, cfg: dict) -> dict:
    return {k: v for k, v in cfg.items() if k != "last"} | {"status": notify.status_payload(db, uid, cfg)}


@router.get("")
def get(user: UserDep, db: SessionDep):
    return _public_cfg(db, user.id, notify.load(db, user.id))


@router.put("")
def put(body: NotifyIn, user: UserDep, db: SessionDep):
    old_cfg = notify.load(db, user.id)
    new_cfg = {**old_cfg, **body.model_dump()}
    notify.store(db, user.id, new_cfg)
    notify.reconcile_config_change(db, user.id, old_cfg, new_cfg)
    return _public_cfg(db, user.id, notify.load(db, user.id))


def _safe_error_message(error_code: str | None) -> str:
    if error_code == "network_error":
        return _("Could not reach the notification service.")
    if error_code == "provider_http_error":
        return _("The notification service rejected the request.")
    if error_code == "subscription_expired":
        return _("Your device registration expired. Turn device notifications off and on again.")
    return _("Notification delivery failed.")


@router.post("/test")
async def test(body: NotifyIn, user: UserDep, db: SessionDep, today: TodayDep):
    """Send what today's notification would contain (or a hello if there's nothing today)."""
    devices = len(push.subscriptions(db, user.id))
    if not body.url and not devices:
        raise HTTPException(400, _("Turn on notifications for this device or enter a notification URL first"))
    if body.discreet:
        title, text, target_url, tag = notify.discreet_payload()
    else:
        msg = notify.compose(db, user, today, body.kinds) or (
            "🌸 " + _("Bloomery is connected"),
            _("Notifications work! You'll hear from me when there's something worth knowing."),
        )
        title, text = msg
        target_url = f"/?log={today.isoformat()}" if "daily_log" in body.kinds else "/"
        tag = "bloomery-test"
    res = await notify.deliver_detailed(
        db,
        user.id,
        body.url,
        title,
        text,
        target_url=target_url,
        tag=tag,
        discreet=body.discreet,
    )
    cfg = {**notify.load(db, user.id), **body.model_dump()}
    status = notify.record_test_result(db, user.id, cfg, res)
    if res.accepted == 0:
        if devices and not body.url and res.push_expired == 0 and res.error_code is None:
            error_msg = _("Your device didn't accept the notification. Turn device notifications off and on again.")
        else:
            error_msg = _safe_error_message(res.error_code)
        return {
            "ok": False,
            "error": error_msg,
            "error_code": res.error_code,
            "devices": res.push_accepted,
            "status": status,
        }
    return {"ok": True, "title": title, "devices": res.push_accepted, "status": status}


# ---------------------------------------------------------------- Web Push devices
class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSub(BaseModel):
    endpoint: str = Field(max_length=1000, pattern=r"^https://")
    keys: PushKeys


@router.get("/push")
def push_info(user: UserDep, db: SessionDep):
    return {"public_key": push.public_key(db), "devices": len(push.subscriptions(db, user.id))}


@router.post("/push")
def push_subscribe(body: PushSub, request: Request, user: UserDep, db: SessionDep):
    subs = [s for s in push.subscriptions(db, user.id) if s["endpoint"] != body.endpoint]
    origin = urlsplit(request.headers.get("origin", ""))
    contact = f"https://{origin.hostname}" if origin.scheme == "https" and origin.hostname else ""
    subs = [*subs, {**body.model_dump(), "contact": contact}][-10:]  # ponytail: newest 10 devices per user
    push.save_subscriptions(db, user.id, subs)
    return {"devices": len(subs)}


@router.delete("/push")
def push_unsubscribe(endpoint: str, user: UserDep, db: SessionDep):
    subs = [s for s in push.subscriptions(db, user.id) if s["endpoint"] != endpoint]
    push.save_subscriptions(db, user.id, subs)
    return {"devices": len(subs)}
