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
