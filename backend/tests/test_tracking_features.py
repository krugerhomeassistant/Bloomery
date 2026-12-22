import pytest
from fastapi.testclient import TestClient
from sqlmodel import create_engine

from app import db
from app.config import get_settings
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(
        db, "_engine", create_engine(f"sqlite:///{tmp_path}/test.db", connect_args={"check_same_thread": False})
    )
    monkeypatch.setattr(get_settings(), "allow_registration", "true")
    with TestClient(app) as c:
        assert c.post("/api/auth/register", json={"username": "testuser", "password": "testing1234"}).is_success
        yield c


def test_spotting(client):
    c = client
    path = "/api/logs/2026-03-08"
    overview = "/api/cycle/overview?today=2026-03-12"
    c.put("/api/logs/2026-03-01", json={"flow": "medium"})
    before = c.get(overview).json()
    assert c.put("/api/logs/2026-02-20", json={"flow": "spotting"}).is_success
    assert c.put(path, json={"tags": {"spotting": ["red"]}}).status_code == 422
    assert c.put(path, json={"flow": "spotting", "tags": {"spotting": ["red", "brown"]}}).status_code == 422
    assert c.put(
        path, json={"flow": "spotting", "tags": {"spotting": ["heavy", "red"], "discharge": ["spotting"]}}
    ).is_success
    assert c.put("/api/logs/2026-03-09", json={"tags": {"discharge": ["spotting"]}}).is_success
    assert c.get(overview).json() == before
    assert c.get("/api/report?today=2026-03-12").json()["summary"]["spotting_days"] == 3
    assert c.get("/api/report?today=2026-03-12").json()["cycles"][0]["spotting_days"] == 2
    days = c.get("/api/cycle/calendar?start=2026-03-08&end=2026-03-09").json()
    assert all(day["spotting"] for day in days)
    assert c.post("/api/period/start", json={"day": "2026-03-08"}).status_code == 409
    assert c.put("/api/period", json={"add": ["2026-03-09"]}).status_code == 409
    assert c.post("/api/period/start", json={"day": "2026-03-07"}).is_success
    assert c.get(path).json()["tags"]["spotting"] == ["heavy", "red"]
    assert c.put(path, json={"flow": "light"}).status_code == 409
    assert c.put(path + "?confirm_change=true", json={"flow": "light"}).is_success
    assert c.put(path, json={}).json()["deleted"]


def test_personal_tags(client):
    c = client
    path = "/api/custom-tags"
    log = "/api/logs/2026-03-08"
    tag = c.post(path, json={"name": "Tea"}).json()
    key = tag["id"]
    assert c.post(path, json={"name": " tea "}).status_code == 409
    body = {"tags": {"custom": [key]}}
    assert c.put(log, json=body).is_success
    assert c.patch(path + "/" + key, json={"name": "Coffee", "archived": True}).is_success
    assert c.get(log).json()["tags"] == body["tags"]
    assert c.put(log, json=body).is_success
    assert c.put("/api/logs/2026-03-09", json=body).status_code == 422
    export = c.get("/api/export").json()
    assert export["custom_tags"][0]["name"] == "Coffee"
    other = TestClient(app)
    assert other.post("/api/auth/register", json={"username": "other", "password": "testing1234"}).is_success
    assert other.get(path).json() == []
    assert other.patch(path + "/" + key, json={"archived": False}).status_code == 404
    assert other.put(log, json=body).status_code == 422
    assert other.post("/api/import", json=export).is_success
    assert other.post("/api/import", json=export).is_success
    imported = other.get(path).json()
    assert len(imported) == 1 and imported[0]["id"] != key
    assert other.get(log).json()["tags"]["custom"] == [imported[0]["id"]]
    assert c.patch(path + "/" + key, json={"archived": False}).is_success
    assert c.put("/api/logs/2026-03-09", json=body).is_success


def test_preferences(client):
    c = client
    path = "/api/tracking-preferences"
    key = c.post("/api/custom-tags", json={"name": "Tea"}).json()["id"]
    defaults = c.get(path).json()
    assert c.put(path, json={"favorites": ["custom:foreign"]}).status_code == 422
    prefs = {
        "categoryOrder": ["custom", "flow"],
        "hiddenItems": ["mood:happy"],
        "hiddenCategories": ["pill"],
        "favorites": ["custom:" + key, "symptoms:cramps"],
    }
    assert c.put(path, json=prefs).json() == prefs
    assert c.get(path).json() == prefs
    other = TestClient(app)
    other.post("/api/auth/register", json={"username": "other", "password": "testing1234"})
    assert other.get(path).json() == defaults
    assert other.put(path, json=prefs).status_code == 422
    assert other.post("/api/import", json=c.get("/api/export").json()).is_success
    assert other.get(path).json()["favorites"][0] == "custom:" + other.get("/api/custom-tags").json()[0]["id"]
    assert c.delete(path).json() == defaults
    assert c.get(path).json() == defaults


def test_private_tracking_stays_private(client):
    c = client
    tag = c.post("/api/custom-tags", json={"name": "private-test-tag"}).json()["id"]
    day = "2026-03-08"
    assert c.put(
        "/api/logs/" + day, json={"flow": "spotting", "tags": {"spotting": ["brown"], "custom": [tag]}}
    ).is_success
    share = c.post("/api/tokens/share").json()["token"]
    ha = c.post("/api/tokens/ha").json()["token"]
    for url in (f"/api/share/{share}?today={day}", f"/api/ha/{ha}/calendar.ics", "/api/catalog"):
        response = c.get(url)
        assert response.is_success
        assert tag not in response.text and "private-test-tag" not in response.text
        if url != "/api/catalog":
            assert "spotting" not in response.text and "brown" not in response.text
    assert c.delete("/api/account").is_success
    assert c.post("/api/auth/register", json={"username": "fresh", "password": "testing1234"}).is_success
    assert c.get("/api/custom-tags").json() == []


def test_period_flow_roundtrip(client):
    flows = ["very_heavy", "heavy", "medium", "light"]
    days = {f"2026-03-0{i}": flow for i, flow in enumerate(flows, 1)}
    for day, flow in days.items():
        path = f"/api/logs/{day}"
        assert client.put(path, json={"flow": flow}).is_success
        assert client.get(path).json()["flow"] == flow

    key = client.post("/api/tokens/api").json()["token"]
    bot = TestClient(app, headers={"Authorization": f"Bearer {key}"})
    assert bot.post("/api/quick/log", json={"day": "2026-03-29", "flow": "very_heavy"}).is_success
    assert client.get("/api/logs/2026-03-29").json()["flow"] == "very_heavy"
    assert client.put("/api/tracking-preferences", json={"favorites": ["flow:very_heavy"]}).is_success
    assert (
        client.put("/api/logs/2026-03-05", json={"flow": "spotting", "tags": {"spotting": ["very_heavy"]}}).status_code
        == 422
    )
    export = client.get("/api/export").json()
    assert {row["day"]: row["flow"] for row in export["logs"]} == {**days, "2026-03-29": "very_heavy"}
    other = TestClient(app)
    assert other.post("/api/auth/register", json={"username": "restore", "password": "testing1234"}).is_success
    assert other.post("/api/import", json=export).is_success
    for day, flow in days.items():
        assert other.get(f"/api/logs/{day}").json()["flow"] == flow
    for account in (client, other):
        cycles = account.get("/api/report?today=2026-03-31").json()["cycles"]
        march = next(c for c in cycles if c["start"] == "2026-03-01")
        assert march["length"] == 28 and march["period_length"] == 4
        assert march["heavy_days"] == march["very_heavy_days"] == 1


def test_import_preserves_logged_heavy_flow(client):
    assert client.put("/api/logs/2026-03-01", json={"flow": "heavy"}).is_success
    csv = "date,flow\n2026-03-01,very heavy\n2026-03-02,very heavy\n2026-03-03,very_heavy\n2026-03-04,3\n"
    assert client.post("/api/import/other", json={"content": csv}).is_success
    flows = [client.get(f"/api/logs/2026-03-0{i}").json()["flow"] for i in range(1, 5)]
    assert flows == ["heavy", "very_heavy", "very_heavy", "heavy"]


def test_daily_ratings(client):
    scales = ["energy", "pain_level", "hot_flash_level"]
    path = "/api/logs/2026-03-30"
    insights = "/api/insights?today=2026-03-30"
    for key in scales:
        for bad in [["-1"], ["5"], ["1", "2"], ["0", "0"], ["mild"]]:
            assert client.put(path, json={"tags": {key: bad}}).status_code == 422
    for level in range(5):
        tags = {key: [str(level)] for key in scales}
        assert client.put(path, json={"tags": tags}).is_success
        assert client.get(path).json()["tags"] == tags
        data = client.get(insights).json()
        assert not data["symptoms"]["top"]
        for key in scales:
            counts = data["ratings"][key]
            assert counts["missing"] == 29 and counts["unrated"] == 0
            assert counts["levels"][level] == sum(counts["levels"]) == 1
    export = client.get("/api/export").json()
    assert client.put(path, json={"tags": {key: [] for key in scales}}).json()["deleted"]
    assert client.get(path).json()["tags"] == {}
    assert client.get(insights).json()["ratings"]["energy"]["missing"] == 30
    assert client.post("/api/import", json=export).is_success
    assert client.get(path).json()["tags"] == tags
    export["logs"][0]["tags"]["energy"] = ["0", "1"]
    assert client.post("/api/import", json=export).status_code == 422
    assert client.get(path).json()["tags"] == tags


def test_rating_history(client):
    legacy = {"symptoms": ["hot_flashes", "cramps", "fatigue"]}
    for day, tags in [
        ("2026-02-28", legacy),
        ("2026-03-01", legacy),
        ("2026-03-02", {"pain_level": ["0"], "hot_flash_level": ["0"], "energy": ["0"]}),
        ("2026-03-03", {"symptoms": ["pain_free"]}),
        ("2026-03-04", {**legacy, "hot_flash_level": ["3"], "pain_level": ["2"]}),
        ("2026-03-31", legacy),
    ]:
        assert client.put("/api/logs/" + day, json={"tags": tags}).is_success
    ratings = client.get("/api/insights?today=2026-03-30").json()["ratings"]
    assert ratings["pain_level"] == {"levels": [2, 0, 1, 0, 0], "unrated": 1, "missing": 26}
    assert ratings["hot_flash_level"] == {"levels": [1, 0, 0, 1, 0], "unrated": 1, "missing": 27}
    assert ratings["energy"] == {"levels": [1, 0, 0, 0, 0], "unrated": 2, "missing": 27}
    assert client.get("/api/logs/2026-03-01").json()["tags"] == {"symptoms": sorted(legacy["symptoms"])}


def test_rating_conflicts_and_privacy(client):
    day = "2026-03-01"
    path = "/api/logs/" + day
    for tag, key, value in [
        ("pain_free", "pain_level", "1"),
        ("cramps", "pain_level", "0"),
        ("hot_flashes", "hot_flash_level", "0"),
        ("fine", "hot_flash_level", "4"),
    ]:
        assert client.put(path, json={"tags": {"symptoms": [tag], key: [value]}}).status_code == 422
    tags = {"pain_level": ["0"], "energy": ["1"], "hot_flash_level": ["4"]}
    assert client.put(path, json={"tags": tags}).is_success
    key = client.post("/api/tokens/api").json()["token"]
    bot = TestClient(app, headers={"Authorization": f"Bearer {key}"})
    assert bot.post("/api/quick/log", json={"day": day, "tags": ["cramps"]}).status_code == 409
    assert client.get(path).json()["tags"] == tags
    share = client.post("/api/tokens/share").json()["token"]
    ha = client.post("/api/tokens/ha").json()["token"]
    for url in (f"/api/share/{share}?today={day}", f"/api/ha/{ha}", f"/api/ha/{ha}/calendar.ics"):
        res = client.get(url)
        assert res.is_success
        assert all(f'"{key}"' not in res.text for key in tags)


@pytest.mark.parametrize("order", [["custom", "flow"], ["measurements", "custom", "flow", "spotting", "ratings"]])
def test_section_order_roundtrip(client, order):
    path = "/api/tracking-preferences"
    prefs = {"categoryOrder": order, "hiddenCategories": ["flow"], "favorites": ["symptoms:cramps"], "hiddenItems": []}
    assert client.put(path, json=prefs).json() == prefs
    export = client.get("/api/export").json()
    assert export["tracking_preferences"] == prefs
    other = TestClient(app)
    assert other.post("/api/auth/register", json={"username": "second", "password": "testing1234"}).is_success
    assert other.get(path).json()["categoryOrder"] == []
    assert other.post("/api/import", json=export).is_success
    assert other.get(path).json() == prefs
    assert other.delete(path).json()["categoryOrder"] == []
    assert client.get(path).json() == prefs
    for invalid in (
        {"categoryOrder": ["unknown"]},
        {"hiddenCategories": ["ratings"]},
        {"favorites": ["measurements:water"]},
    ):
        assert client.put(path, json=invalid).status_code == 422
        assert other.post("/api/import", json={"logs": [], "tracking_preferences": invalid}).status_code == 422
    assert client.get(path).json() == prefs


def test_display_name_changes_only_presentation(client):
    before = client.get("/api/auth/me").json()
    for name in ("", "  \t ", "a" * 51):
        assert client.put("/api/profile", json={"display_name": name}).status_code == 422
    assert client.get("/api/auth/me").json() == before
    name = "🌷" * 50
    patch = {"display_name": f"  {name}  ", "username": "different", "is_owner": False}
    assert client.put("/api/profile", json=patch).json() == {**before, "display_name": name}
    assert client.post("/api/auth/logout").is_success
    login = client.post("/api/auth/login", json={"username": before["username"], "password": "testing1234"})
    assert login.json() == {**before, "display_name": name}
    for kind in ("share", "ha"):
        assert client.get(f"/api/tokens/{kind}").json() == {"token": None}


def test_private_profile_picture(client):
    url = "/api/profile/picture"
    owner = client.get("/api/auth/me").json()
    headers = {"X-Profile-Id": str(owner["id"]), "Content-Type": "application/octet-stream"}
    first = bytes([20, 70, 180, 255]) * (192 * 192)
    second = bytes([160, 90, 50, 255]) * (192 * 192)
    other = TestClient(app)
    assert other.get(url, headers=headers).status_code == 401
    assert other.put(url, headers=headers, content=first).status_code == 401
    assert other.delete(url, headers=headers).status_code == 401
    assert client.get(url, headers=headers).status_code == 204
    assert client.put(url, headers=headers, content=first).status_code == 204
    assert client.put(url, headers=headers, content=first[:-1]).status_code == 422
    assert client.put(url, headers=headers, content=first + b"x").status_code == 413
    assert client.put(url, headers={**headers, "Content-Type": "image/png"}, content=first).status_code == 415
    picture = client.get(url, headers=headers)
    assert picture.content == first
    assert picture.headers["cache-control"] == "no-store"
    assert client.get("/api/auth/me").json() == owner
    assert "picture" not in client.get("/api/export").text

    account = other.post("/api/auth/register", json={"username": "other", "password": "testing1234"}).json()
    own = {**headers, "X-Profile-Id": str(account["id"])}
    assert other.get(url, headers=headers).status_code == 409
    assert other.put(url, headers=headers, content=second).status_code == 409
    assert other.delete(url, headers=headers).status_code == 409
    assert other.get(url, headers=own).status_code == 204
    assert other.put(url, headers=own, content=second).is_success
    assert client.get(url, headers=headers).content == first
    assert client.put(url, headers=headers, content=second).is_success
    assert client.get(url, headers=headers).content == second
    assert client.delete(url, headers=headers).is_success
    assert client.get(url, headers=headers).status_code == 204
    assert other.get(url, headers=own).content == second
    assert other.delete("/api/account").is_success
    fresh = other.post("/api/auth/register", json={"username": "fresh", "password": "testing1234"}).json()
    assert other.get(url, headers={"X-Profile-Id": str(fresh["id"])}).status_code == 204


def test_quick_actions(client):
    uid = client.get("/api/auth/me").json()["id"]
    path = "/api/logs/2026-03-08?today=2026-03-08"
    actions = f"/api/quick-actions?profile={uid}"
    body = {"profile": uid, "revision": None, "values": ["0"], "action": "energy"}
    assert client.patch(path, json={**body, "notes": "ignored?"}).status_code == 422
    assert client.patch(path, json={**body, "values": ["5"]}).status_code == 422
    assert client.patch(path, json=body).is_success
    assert client.patch(path, json=body).status_code == 409
    assert client.put(path + "&revision=empty", json={}).status_code == 409
    first = client.get(path).json()
    assert first["tags"] == {"energy": ["0"]}
    revision = first["updated_at"]
    body.update(revision=revision, action="sleep", values=["woke_tired", "woke_rested"])
    assert client.patch(path, json=body).status_code == 422
    assert client.put(
        path,
        params={"revision": revision},
        json={**first, "notes": "keep", "sleep_hours": 7.25, "tags": {"mood": ["calm"], "energy": ["0"]}},
    ).is_success
    body.update(values=["woke_rested"])
    assert client.patch(path, json=body).status_code == 409
    body.update(revision=client.get(path).json()["updated_at"])
    assert client.patch(path, json=body).is_success
    assert client.put(path, params={"revision": body["revision"]}, json={}).status_code == 409
    saved = client.get(path).json()
    assert saved["tags"] == {"mood": ["calm"], "energy": ["0"], "sleep": ["woke_rested"]}
    assert saved["sleep_hours"] == 7.25 and saved["notes"] == "keep"
    assert client.put(actions, json={"order": ["sleep", "sleep"]}).status_code == 422
    assert client.put(actions, json={"order": ["custom"]}).status_code == 422
    assert client.put(actions, json={"enabled": False, "order": ["sleep"]}).is_success
    body.update(revision=saved["updated_at"], values=[])
    assert client.patch(path, json=body).status_code == 409
    assert client.post("/api/auth/register", json={"username": "other35", "password": "testing1234"}).is_success
    assert client.get(path).json()["tags"] == {}
    assert client.get(actions).json()["enabled"]
    assert client.put(actions, json={"order": []}).status_code == 409
    assert client.patch(path, json={**body, "revision": None}).status_code == 409


def test_quick_visibility(client):
    uid = client.get("/api/auth/me").json()["id"]
    path = "/api/logs/2026-03-08?today=2026-03-08"
    assert client.put(path, json={"tags": {"sleep": ["woke_rested"]}}).is_success
    prefs = {"hiddenCategories": ["mood"], "hiddenItems": ["sleep:woke_rested"], "favorites": ["sleep:vivid_dreams"]}
    assert client.put("/api/tracking-preferences", json=prefs).is_success
    assert client.get("/api/quick-actions").json()["order"][0] == "sleep"
    body = {"profile": uid, "revision": client.get(path).json()["updated_at"], "action": "mood", "values": ["calm"]}
    assert client.patch(path, json=body).status_code == 409
    body.update(action="sleep", values=["woke_rested"])
    assert client.patch(path, json=body).status_code == 409
    assert client.patch(path, json={**body, "values": ["woke_tired"]}).status_code == 422
    assert client.patch(path, json={**body, "values": [], "sleep_hours": 0}).is_success
    assert client.get(path).json()["tags"] == {"sleep": ["woke_rested"]}


def test_check_ins(client):
    uid = client.get("/api/auth/me").json()["id"]
    path = f"/api/check-ins?profile={uid}&today=2026-03-08"
    log = "/api/logs/2026-03-08?today=2026-03-08"
    assert client.get(path).json()["topic"] is None
    assert client.put(path, json={"topics": []}).status_code == 422
    assert client.put(path, json={"mode": "active", "interval": 2}).is_success
    assert client.get(path).json()["topic"] == "energy"
    assert client.get(path.replace("03-08", "03-09")).json()["topic"] is None
    assert client.get(path.replace("03-08", "03-10")).json()["topic"] == "mood"
    skip = path.replace("?", "/2026-03-08/energy/skip?")
    assert client.post(skip).is_success
    assert client.post(skip).status_code == 409
    assert "updated_at" not in client.get(log).json()
    assert client.get(path).json()["topic"] == "mood"
    assert client.put(log, json={"tags": {"mood": ["calm"]}, "notes": "keep"}).is_success
    assert client.get(path).json()["topic"] == "sleep"
    body = {"profile": uid, "revision": None, "values": [], "action": "sleep", "sleep_hours": 0, "check_in": True}
    assert client.patch(log, json=body).status_code == 409
    body["revision"] = client.get(log).json()["updated_at"]
    assert client.patch(log, json=body).is_success
    assert client.get(path).json()["topic"] is None
    saved = client.get(log).json()
    assert saved["sleep_hours"] == 0 and saved["notes"] == "keep" and saved["tags"] == {"mood": ["calm"]}


def test_check_ins_no_questions(client):
    uid = client.get("/api/auth/me").json()["id"]
    path = f"/api/check-ins?profile={uid}&today=2026-03-08"
    assert client.put(path, json={"mode": "active"}).is_success
    log = "/api/logs/2026-03-08?today=2026-03-08"
    assert client.put(log, json={"tags": {"energy": ["0"]}, "sleep_hours": 0}).is_success
    assert client.get(path).json()["topic"] == "mood"
    assert client.put("/api/tracking-preferences", json={"hiddenCategories": ["mood"]}).is_success
    assert client.get(path).json()["topic"] is None
