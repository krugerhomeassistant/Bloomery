from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.routers import share


def test_partner_symptoms_are_filtered_and_bound_to_one_link(monkeypatch):
    monkeypatch.setattr(get_settings(), "allow_registration", "true")
    tz = "Europe/Budapest"

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 3, 31, 23, 30, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(share, "datetime", Clock)
    day = Clock.now(ZoneInfo(tz)).date()
    yesterday = day - timedelta(days=1)
    endpoint = "/api/tokens/share/symptoms"
    with TestClient(app) as owner, TestClient(app) as partner, TestClient(app) as other:
        for client, name in ((owner, "symptom-owner"), (other, "symptom-other")):
            assert client.post("/api/auth/register", json={"username": name, "password": "test-only"}).is_success
        token = owner.post("/api/tokens/share").json()["token"]
        url = f"/api/share/{token}"
        tags = {"symptoms": ["cramps", "acne"], "digestion": ["nausea"], "mood": ["sad"], "sex": ["unprotected"]}
        assert owner.put(f"/api/logs/{day}", json={"tags": tags, "notes": "private text"}).is_success
        assert owner.put(f"/api/logs/{yesterday}", json={"tags": {"symptoms": ["headache"]}}).is_success
        assert other.put(f"/api/logs/{day}", json={"tags": {"symptoms": ["headache"]}}).is_success
        assert "symptoms" not in partner.get(url).json()

        choices = ["symptoms:cramps", "symptoms:headache", "digestion:nausea"]
        body = {"token": token, "items": choices, "tz": tz}
        assert partner.put(endpoint, json=body).status_code == 401
        assert other.put(endpoint, json=body).status_code == 409
        for bad in (
            "sex:unprotected",
            "mood:sad",
            "notes",
            "custom:private",
            "energy:2",
            "sleep:woke_tired",
            "spotting:red",
            "skin:acne",
            "symptoms:invented",
        ):
            assert owner.put(endpoint, json={**body, "items": [bad]}).status_code == 422
        assert owner.put(endpoint, json={**body, "tz": "Bad/Zone"}).status_code == 422
        assert owner.put(endpoint, json=body).is_success
        assert owner.get("/api/tokens/share").json()["symptom_items"] == choices
        result = partner.get(f"{url}?today={yesterday}")
        assert result.headers["cache-control"] == "no-store"
        assert result.json()["symptoms"] == {"date": str(day), "labels": ["Cramps", "Nausea"]}
        translated = partner.get(url, params={"lang": "hu", "today": yesterday}).json()
        assert translated["symptoms"] == {"date": str(day), "labels": ["Görcsök", "Hányinger"]}
        assert translated["status"]["label"] != result.json()["status"]["label"]
        assert partner.get(url, params={"lang": "xx"}).status_code == 422
        assert owner.get("/api/auth/me").json()["lang"] == "en"
        assert partner.get(url).json()["symptoms"] == result.json()["symptoms"]
        assert owner.put("/api/language", json={"lang": "hu"}).json()["lang"] == "hu"
        assert partner.get(url).json()["symptoms"] == translated["symptoms"]
        assert partner.get(url, params={"lang": "en"}).json()["symptoms"] == result.json()["symptoms"]
        assert owner.get("/api/auth/me").json()["lang"] == "hu"
        assert owner.put("/api/words", json={"words": [["görcsök", "hasgörcsök"], ["cramps", "custom"]]}).is_success
        assert partner.get(url, params={"lang": "hu"}).json()["symptoms"]["labels"] == ["Görcsök", "Hányinger"]
        assert partner.get(url, params={"lang": "en"}).json()["symptoms"] == result.json()["symptoms"]
        assert owner.put("/api/words", json={"words": []}).is_success
        assert owner.put("/api/language", json={"lang": "en"}).is_success
        for hidden in ("Acne", "Headache", "private text", "unprotected", "sad", "symptom_items"):
            assert hidden not in result.text
        ha = owner.post("/api/tokens/ha").json()["token"]
        for path in (f"/api/ha/{ha}", f"/api/ha/{ha}/calendar.ics"):
            assert "Cramps" not in partner.get(path).text
        assert owner.put(endpoint, json={**body, "items": ["symptoms:headache"]}).is_success
        assert "symptoms" not in partner.get(url).json()
        assert owner.put(endpoint, json={**body, "items": []}).is_success
        assert owner.get("/api/tokens/share").json() == {"token": token}
        assert partner.get(url).is_success and "symptoms" not in partner.get(url).json()

        assert owner.put(endpoint, json=body).is_success
        new = owner.post("/api/tokens/share").json()["token"]
        assert owner.put(endpoint, json=body).status_code == 409
        assert partner.get(url).status_code == 404
        expired = partner.get(url, params={"lang": "hu"})
        assert expired.status_code == 404 and expired.json()["detail"] == "Ez a link már nem aktív"
        assert "symptoms" not in partner.get(f"/api/share/{new}").json()
        assert owner.put(endpoint, json={**body, "token": new}).is_success
        owner.delete("/api/tokens/share")
        assert partner.get(f"/api/share/{new}").status_code == 404
        assert owner.delete("/api/account").is_success
        assert other.delete("/api/account").is_success
