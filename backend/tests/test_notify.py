import asyncio
import json
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from fastapi.testclient import TestClient
from sqlmodel import Session, delete, select

from app import notify
from app.db import get_engine, init_db
from app.deps import hash_pw
from app.main import app
from app.models import DayLog, Setting, User

UTC = ZoneInfo("UTC")


def _new_user_client(username: str, *, lang: str = "en") -> tuple[TestClient, int]:
    init_db()
    with Session(get_engine()) as db:
        existing = db.exec(select(User).where(User.username == username)).first()
        if existing:
            uid = existing.id
            db.exec(delete(DayLog).where(DayLog.user_id == uid))
            for prefix in ("notify:", "notify_state:", "push:", "lang:", "bc:", "mode:", "words:", "lognote:"):
                row = db.get(Setting, f"{prefix}{uid}")
                if row:
                    db.delete(row)
            db.commit()
        else:
            u = User(username=username, password_hash=hash_pw("supersecret"), display_name=username, onboarded=True)
            db.add(u)
            db.commit()
            db.refresh(u)
            uid = u.id
        if lang != "en":
            db.merge(Setting(key=f"lang:{uid}", value=json.dumps(lang)))
            db.commit()
    c = TestClient(app)
    r = c.post("/api/auth/login", json={"username": username, "password": "supersecret"})
    assert r.status_code == 200
    return c, uid


def _mock_http(monkeypatch, handler):
    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


def _clear_all_notify():
    init_db()
    with Session(get_engine()) as db:
        for row in db.exec(select(Setting).where(Setting.key.startswith("notify:"))).all():
            db.delete(row)
        db.commit()


def test_notifications_schedule_and_payloads(monkeypatch):
    sent = []

    def handler(req: httpx.Request):
        sent.append((str(req.url), json.loads(req.content)))
        return httpx.Response(200)

    _mock_http(monkeypatch, handler)
    _clear_all_notify()

    c = TestClient(app)
    c.post("/api/auth/login", json={"username": "ana", "password": "supersecret"})  # user from test_api
    if c.get("/api/auth/me").status_code != 200:
        c.post("/api/auth/register", json={"username": "ana", "password": "supersecret"})
    today = date(2026, 3, 1)
    c.post(f"/api/period/start?today={today}", json={"day": str(today)})
    assert c.put("/api/notifications", json={"url": "ftp://x"}).status_code == 422
    assert c.put("/api/notifications", json={"url": "https://x", "tz": "Mars/Base"}).status_code == 422
    assert c.put("/api/notifications", json={"url": "https://x", "times": {"daily_log": "99:00"}}).status_code == 422

    defaults = c.get("/api/notifications").json()
    assert "daily_log" not in defaults["kinds"]
    assert defaults["discreet"] is False
    assert defaults["times"] == {}

    r = c.put(
        "/api/notifications",
        json={
            "url": "https://ntfy.sh/bloom-test",
            "time": "08:00",
            "tz": "Africa/Johannesburg",
            "kinds": ["milestone", "pill"],
        },
    )
    assert r.status_code == 200 and "last" not in r.json() and "status" in r.json()

    # ntfy gets JSON publish to the root with topic; test push does not count as scheduled send
    test_res = c.post(
        f"/api/notifications/test?today={today}", json={k: v for k, v in r.json().items() if k != "status"}
    )
    assert test_res.json()["ok"] is True
    assert test_res.json()["status"]["last_test"]["status"] == "sent"
    assert all(cat["status"] == "not_checked" for cat in test_res.json()["status"]["categories"])
    url, body = sent[-1]
    assert (
        url.rstrip("/") == "https://ntfy.sh"
        and body["topic"] == "bloom-test"
        and "Pill reminder" in body["message"]
        and body["tags"] == ["cherry_blossom"]
    )
    assert "Your period started" in body["message"]

    # 07:59 local (05:59 UTC) → nothing; 08:00 → one send; same day again → nothing
    t = datetime(2026, 3, 1, 5, 59, tzinfo=UTC)
    n = len(sent)
    assert asyncio.run(notify.tick(t)) == 0
    assert asyncio.run(notify.tick(t + timedelta(minutes=1))) == 1
    assert asyncio.run(notify.tick(t + timedelta(hours=3))) == 0
    assert len(sent) == n + 1


def test_payload_shapes(monkeypatch):
    sent = []
    _mock_http(monkeypatch, lambda r: sent.append((str(r.url), json.loads(r.content))) or httpx.Response(204))
    asyncio.run(notify.send("https://discord.com/api/webhooks/1/x", "T", "M"))
    asyncio.run(notify.send("http://gotify.lan/message?token=abc", "T", "M"))
    asyncio.run(notify.send("https://ntfy.sh/topic-secret", "Bloomery", "Neutral", discreet=True))
    assert sent[0][1] == {"content": "**T**\nM"}
    assert sent[1] == ("http://gotify.lan/message?token=abc", {"title": "T", "message": "M", "priority": 5})
    assert sent[2][1] == {"topic": "topic-secret", "title": "Bloomery", "message": "Neutral"}
    assert "tags" not in sent[2][1]


def test_daily_log_empty_vs_saved_entries_and_explicit_zeros(monkeypatch):
    sent = []
    _mock_http(monkeypatch, lambda r: sent.append(json.loads(r.content)) or httpx.Response(200))
    _clear_all_notify()

    c, uid = _new_user_client("notify_daily")
    cfg = c.put(
        "/api/notifications",
        json={
            "url": "https://ntfy.sh/daily-log-test",
            "time": "20:00",
            "tz": "Europe/Berlin",
            "kinds": ["daily_log"],
        },
    )
    assert cfg.status_code == 200

    # Day 1: no row → sends at 20:00 Europe/Berlin (19:00 UTC in winter)
    t_before = datetime(2026, 1, 10, 18, 59, tzinfo=UTC)
    t_due = datetime(2026, 1, 10, 19, 0, tzinfo=UTC)
    assert asyncio.run(notify.tick(t_before)) == 0
    assert asyncio.run(notify.tick(t_due)) == 1
    assert "Daily log reminder" in sent[-1]["title"]
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid, now_utc=t_due)
        assert st["summary"] == "sent" and st["categories"][0]["status"] == "sent"

    # Day 2: empty DayLog row (empty tags list, whitespace note) → still sends
    with Session(get_engine()) as db:
        db.add(DayLog(user_id=uid, day=date(2026, 1, 11), flow=None, tags={"mood": []}, notes="   "))
        db.commit()
    t2 = datetime(2026, 1, 11, 19, 0, tzinfo=UTC)
    assert asyncio.run(notify.tick(t2)) == 1

    # Days 3..8: each minimal saved entry must suppress the reminder
    minimal_entries = [
        (date(2026, 1, 12), {"flow": "spotting", "tags": {}, "notes": ""}),
        (date(2026, 1, 13), {"flow": "very_heavy", "tags": {}, "notes": ""}),
        (date(2026, 1, 14), {"flow": None, "tags": {}, "notes": "short note"}),
        (date(2026, 1, 15), {"flow": None, "tags": {"energy": ["0"]}, "notes": ""}),
        (date(2026, 1, 16), {"flow": None, "tags": {}, "sleep_hours": 0.0, "notes": ""}),
        (date(2026, 1, 17), {"flow": None, "tags": {}, "water_ml": 0, "notes": ""}),
    ]
    for day, fields in minimal_entries:
        before_count = len(sent)
        with Session(get_engine()) as db:
            db.add(DayLog(user_id=uid, day=day, **fields))
            db.commit()
        t_day = datetime(day.year, day.month, day.day, 19, 0, tzinfo=UTC)
        assert asyncio.run(notify.tick(t_day)) == 0
        assert len(sent) == before_count
        with Session(get_engine()) as db:
            st = notify.status_payload(db, uid, now_utc=t_day)
            assert st["summary"] == "nothing_due"
            assert st["categories"][0]["status"] == "nothing_due"

    # Saved at 19:59 local for 20:00 reminder → skipped
    t_late = datetime(2026, 1, 18, 19, 0, tzinfo=UTC)
    with Session(get_engine()) as db:
        db.add(DayLog(user_id=uid, day=date(2026, 1, 18), notes="just before"))
        db.commit()
    assert asyncio.run(notify.tick(t_late)) == 0


def test_split_times_bundling_and_timezones_dst(monkeypatch):
    sent = []
    _mock_http(monkeypatch, lambda r: sent.append(json.loads(r.content)) or httpx.Response(200))
    _clear_all_notify()

    # Europe/Berlin DST start: 2026-03-29 (clocks jump 02:00 → 03:00 CEST, UTC+2)
    c, uid = _new_user_client("notify_tz")
    c.post("/api/period/start?today=2026-03-29", json={"day": "2026-03-29"})
    c.put(
        "/api/notifications",
        json={
            "url": "https://ntfy.sh/tz-test",
            "time": "08:00",
            "tz": "Europe/Berlin",
            "kinds": ["milestone", "pill", "daily_log"],
            "times": {"daily_log": "20:00"},
        },
    )

    # 07:59 CEST = 05:59 UTC
    assert asyncio.run(notify.tick(datetime(2026, 3, 29, 5, 59, tzinfo=UTC))) == 0
    # 08:00 CEST = 06:00 UTC → milestone + pill bundled, daily_log still waiting
    assert asyncio.run(notify.tick(datetime(2026, 3, 29, 6, 0, tzinfo=UTC))) == 1
    assert "Pill reminder" in sent[-1]["message"] and "Daily log reminder" not in sent[-1]["message"]
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid, now_utc=datetime(2026, 3, 29, 6, 0, tzinfo=UTC))
        by_kind = {x["kind"]: x["status"] for x in st["categories"]}
        assert by_kind["pill"] == "sent" and by_kind["daily_log"] == "not_checked"

    # 20:00 CEST = 18:00 UTC → daily_log was skipped because period was logged on 2026-03-29
    assert asyncio.run(notify.tick(datetime(2026, 3, 29, 18, 0, tzinfo=UTC))) == 0
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid, now_utc=datetime(2026, 3, 29, 18, 0, tzinfo=UTC))
        by_kind = {x["kind"]: x["status"] for x in st["categories"]}
        assert by_kind["daily_log"] == "nothing_due"

    # Next day in Pacific/Auckland (UTC+13) vs America/New_York (UTC-4)
    c2, uid2 = _new_user_client("notify_auckland")
    c2.put(
        "/api/notifications",
        json={
            "url": "https://ntfy.sh/ak-test",
            "time": "08:00",
            "tz": "Pacific/Auckland",
            "kinds": ["daily_log"],
        },
    )
    # 2026-03-29 19:00 UTC == 2026-03-30 08:00 NZDT
    assert asyncio.run(notify.tick(datetime(2026, 3, 29, 19, 0, tzinfo=UTC))) == 1
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid2, now_utc=datetime(2026, 3, 29, 19, 0, tzinfo=UTC))
        assert st["day"] == "2026-03-30" and st["summary"] == "sent"


def test_retries_errors_no_target_and_time_change_idempotency(monkeypatch):
    mode = {"status": 503}
    sent = []

    def handler(req: httpx.Request):
        if mode["status"] == "timeout":
            raise httpx.ConnectTimeout("secret-token-should-not-leak")
        sent.append(json.loads(req.content))
        return httpx.Response(mode["status"])

    _mock_http(monkeypatch, handler)
    _clear_all_notify()

    # 1) no_target when neither URL nor push device is configured, then registering allows same-day send
    c, uid = _new_user_client("notify_retry")
    t0 = datetime(2026, 4, 2, 18, 0, tzinfo=UTC)  # 20:00 Europe/Berlin (CEST)
    c.put(
        "/api/notifications",
        json={"url": "", "time": "20:00", "tz": "Europe/Berlin", "kinds": ["daily_log"]},
    )
    assert asyncio.run(notify.tick(t0)) == 0
    with Session(get_engine()) as db:
        assert notify.status_payload(db, uid, now_utc=t0)["summary"] == "no_target"

    # Now add a URL with secret query token; test failure sanitizes token
    c.put(
        "/api/notifications",
        json={
            "url": "http://gotify.lan/message?token=SUPER_SECRET_TOKEN",
            "time": "20:00",
            "tz": "Europe/Berlin",
            "kinds": ["daily_log"],
        },
    )
    mode["status"] = "timeout"
    tr = c.post(
        "/api/notifications/test?today=2026-04-02",
        json={
            "url": "http://gotify.lan/message?token=SUPER_SECRET_TOKEN",
            "time": "20:00",
            "tz": "Europe/Berlin",
            "kinds": ["daily_log"],
        },
    ).json()
    assert tr["ok"] is False
    assert "SUPER_SECRET_TOKEN" not in json.dumps(tr)
    assert tr["status"]["last_test"]["status"] == "failed"

    # Scheduled tick fails with 503 → failed, no immediate retry before 5 min backoff
    mode["status"] = 503
    assert asyncio.run(notify.tick(t0)) == 0
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid, now_utc=t0)
        assert st["summary"] == "failed"
        assert st["categories"][0]["attempts"] == 1
        assert st["categories"][0]["error_code"] == "provider_http_error"

    n_before = len(sent)
    assert asyncio.run(notify.tick(t0 + timedelta(minutes=2))) == 0
    assert len(sent) == n_before

    # Retry succeeds after 5 min backoff; subsequent ticks & time change do NOT duplicate
    mode["status"] = 200
    assert asyncio.run(notify.tick(t0 + timedelta(minutes=5))) == 1
    assert asyncio.run(notify.tick(t0 + timedelta(minutes=30))) == 0
    with Session(get_engine()) as db:
        raw_state = db.get(Setting, notify.state_key(uid)).value
        assert "SUPER_SECRET_TOKEN" not in raw_state
        assert "gotify.lan" not in raw_state
        assert "Daily log reminder" not in raw_state
        st = notify.status_payload(db, uid, now_utc=t0 + timedelta(minutes=5))
        assert st["summary"] == "sent" and st["categories"][0]["attempts"] == 2

    # Same-day time change after SENT must NOT re-send
    with Session(get_engine()) as db:
        old_cfg = notify.load(db, uid)
        new_cfg = {**old_cfg, "time": "21:00"}
        notify.store(db, uid, new_cfg)
        notify.reconcile_config_change(db, uid, old_cfg, new_cfg, now_utc=t0 + timedelta(hours=1))
    assert asyncio.run(notify.tick(t0 + timedelta(hours=1))) == 0

    # Same-day time change after NOTHING_DUE MUST re-check at new time
    t_next = datetime(2026, 4, 3, 19, 0, tzinfo=UTC)  # 21:00 CEST
    with Session(get_engine()) as db:
        db.add(DayLog(user_id=uid, day=date(2026, 4, 3), notes="temp"))
        db.commit()
    assert asyncio.run(notify.tick(t_next)) == 0
    with Session(get_engine()) as db:
        assert notify.status_payload(db, uid, now_utc=t_next)["summary"] == "nothing_due"
        # Remove the entry and change the reminder time to 22:00 CEST
        row = db.exec(select(DayLog).where(DayLog.user_id == uid, DayLog.day == date(2026, 4, 3))).first()
        db.delete(row)
        db.commit()
        old_cfg = notify.load(db, uid)
        new_cfg = {**old_cfg, "time": "22:00"}
        notify.store(db, uid, new_cfg)
        notify.reconcile_config_change(db, uid, old_cfg, new_cfg, now_utc=t_next + timedelta(minutes=30))
    assert asyncio.run(notify.tick(t_next + timedelta(hours=1))) == 1


def test_discreet_mode_german_and_account_deletion(monkeypatch):
    sent = []
    _mock_http(monkeypatch, lambda r: sent.append(json.loads(r.content)) or httpx.Response(200))
    _clear_all_notify()

    c, uid = _new_user_client("notify_de", lang="de")
    c.put(
        "/api/notifications",
        json={
            "url": "https://ntfy.sh/de-test",
            "time": "08:00",
            "tz": "Europe/Berlin",
            "kinds": ["daily_log"],
            "discreet": True,
        },
    )
    tr = c.post(
        "/api/notifications/test?today=2026-05-01",
        json={
            "url": "https://ntfy.sh/de-test",
            "time": "08:00",
            "tz": "Europe/Berlin",
            "kinds": ["daily_log"],
            "discreet": True,
        },
    ).json()
    assert tr["ok"] is True and tr["title"] == "Bloomery"
    assert "tags" not in sent[-1]
    assert "Tagesprotokoll" not in sent[-1]["message"]

    # Account deletion removes notify_state:<uid>
    assert c.delete("/api/account").status_code == 200
    with Session(get_engine()) as db:
        assert db.get(Setting, notify.state_key(uid)) is None
        assert db.get(Setting, notify.key(uid)) is None


def test_restart_persistence_retry_cancel_and_partial_success(monkeypatch):
    import base64
    import os

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    def b64(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

    url_status = {"code": 503}
    push_status = {"code": 201}
    url_calls = []
    push_calls = []

    def handler(req: httpx.Request):
        if "web.push.apple.com" in str(req.url):
            push_calls.append(str(req.url))
            return httpx.Response(push_status["code"])
        url_calls.append(str(req.url))
        return httpx.Response(url_status["code"])

    _mock_http(monkeypatch, handler)
    _clear_all_notify()

    c, uid = _new_user_client("notify_restart")
    c.put(
        "/api/notifications",
        json={"url": "https://ntfy.sh/restart-test", "time": "20:00", "tz": "Europe/Berlin", "kinds": ["daily_log"]},
    )

    # 1) Fail with 503 -> dispose DB engine (simulate restart) -> retry state persists
    t1 = datetime(2026, 6, 1, 18, 0, tzinfo=UTC)  # 20:00 CEST
    assert asyncio.run(notify.tick(t1)) == 0
    get_engine().dispose()
    with Session(get_engine()) as db:
        st = notify.status_payload(db, uid, now_utc=t1)
        assert st["summary"] == "failed" and st["categories"][0]["attempts"] == 1
        rec = notify.load_state(db, uid)["records"]["2026-06-01:daily_log"]
        assert rec["next_retry_at"] is not None

    # Save an entry during backoff -> after +5 min retry cancels to nothing_due without sending
    with Session(get_engine()) as db:
        db.add(DayLog(user_id=uid, day=date(2026, 6, 1), notes="logged in time"))
        db.commit()
    before_url = len(url_calls)
    assert asyncio.run(notify.tick(t1 + timedelta(minutes=5))) == 0
    assert len(url_calls) == before_url
    with Session(get_engine()) as db:
        assert notify.status_payload(db, uid, now_utc=t1 + timedelta(minutes=5))["summary"] == "nothing_due"

    # 2) Partial success (URL 503, Push 201) -> status is sent, no duplicate retry, survives restart
    device = ec.generate_private_key(ec.SECP256R1())
    p256dh = device.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    sub = {
        "endpoint": "https://web.push.apple.com/partial",
        "keys": {"p256dh": b64(p256dh), "auth": b64(os.urandom(16))},
    }
    assert c.post("/api/notifications/push", json=sub).status_code == 200
    t2 = datetime(2026, 6, 2, 18, 0, tzinfo=UTC)  # 20:00 CEST
    url_calls.clear()
    push_calls.clear()
    assert asyncio.run(notify.tick(t2)) == 1
    assert len(url_calls) == 1 and len(push_calls) == 1
    get_engine().dispose()
    with Session(get_engine()) as db:
        rec = notify.load_state(db, uid)["records"]["2026-06-02:daily_log"]
        assert rec["status"] == "sent"
        assert rec["channels"]["url_failed"] == 1 and rec["channels"]["push_accepted"] == 1
    assert asyncio.run(notify.tick(t2 + timedelta(minutes=10))) == 0
    assert len(url_calls) == 1 and len(push_calls) == 1
