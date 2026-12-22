"""Round-trip catalog IDs and enforce the same selection rules for every writer."""

import pytest
from fastapi.testclient import TestClient
from sqlmodel import create_engine

from app import db
from app.catalog import CONFLICTS, LABELS, VALID, catalog_json, has_new_conflict
from app.config import get_settings
from app.i18n import LANGS, language
from app.main import app
from app.routers.quick import resolve

DAY = "2026-03-08"
LOG = f"/api/logs/{DAY}"


@pytest.fixture
def owner(tmp_path, monkeypatch):
    monkeypatch.setattr(
        db, "_engine", create_engine(f"sqlite:///{tmp_path}/test.db", connect_args={"check_same_thread": False})
    )
    monkeypatch.setattr(get_settings(), "allow_registration", "true")
    with TestClient(app) as client:
        assert client.post(
            "/api/auth/register", json={"username": "catalog-user", "password": "testing1234"}
        ).is_success
        yield client


def quick(owner):
    token = owner.post("/api/tokens/api").json()["token"]
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})


def test_catalog_exclusions_are_valid():
    for cat, pairs in CONFLICTS.items():
        for a, b in pairs:
            assert a != b and {a, b} <= VALID[cat]
            assert has_new_conflict({cat: [a, b]})
            assert not has_new_conflict({cat: [a, b]}, {cat: [b, a]})
            assert not has_new_conflict({cat: [b]})


def test_pain_free_with_other_symptoms(owner):
    tags = {"symptoms": ["fatigue", "pain_free", "pms"]}
    assert owner.put(LOG, json={"tags": tags}).is_success
    assert owner.get(LOG).json()["tags"] == tags
    for pain in (
        "cramps",
        "headache",
        "joint_pain",
        "migraine_aura",
        "lower_back_pain",
        "leg_pain",
        "vulvar_pain",
        "ovulation_pain",
        "migraine",
        "abdominal_pain",
        "backache",
    ):
        assert owner.put(LOG, json={"tags": {"symptoms": ["pain_free", pain]}}).status_code == 422
    assert quick(owner).post("/api/quick/log", json={"day": DAY, "tags": ["headache", "acne"]}).status_code == 409
    bad = {"day": DAY, "tags": {"symptoms": ["pain_free", "cramps"]}}
    assert owner.post("/api/import", json={"logs": [bad], "replace": True}).status_code == 422
    assert owner.get(LOG).json()["tags"] == tags
    report = owner.get("/api/report?today=" + DAY).json()
    assert "Pain-free" not in str(report)
    assert owner.put(LOG, json={"tags": {"symptoms": ["backache", "migraine", "pms"]}}).is_success
    assert owner.get(LOG).json()["tags"]["symptoms"] == ["backache", "migraine", "pms"]


@pytest.mark.parametrize("code", LANGS)
def test_new_labels_round_trip(code):
    expected = {
        "angry",
        "confident",
        "creative",
        "cup",
        "even_tempered",
        "excited",
        "focused",
        "forgetful",
        "grateful",
        "insecure",
        "leg_pain",
        "liner",
        "loss_of_control",
        "lower_back_pain",
        "migraine",
        "migraine_aura",
        "motivated",
        "ovulation_pain",
        "pad",
        "pain_free",
        "period_underwear",
        "pilates",
        "pms",
        "productive",
        "restless",
        "sensitive",
        "strength_training",
        "tampon",
        "uncreative",
        "unfocused",
        "unmotivated",
        "unproductive",
        "vulvar_pain",
    }
    for group in ("skin", "hair", "breasts", "bladder"):
        expected.update(VALID[group])
    with language(code):
        for cat in catalog_json()["categories"]:
            if cat["id"] == "period_products":
                assert cat["title"] not in {item["label"] for item in cat["items"]}
            for item in cat["items"]:
                if item["id"] in expected:
                    assert resolve(item["label"]) == (cat["id"], item["id"])
                    expected.remove(item["id"])
    assert not expected


def test_private_catalog_data(owner):
    partner = owner.post("/api/tokens/share").json()["token"]
    ha = owner.post("/api/tokens/ha").json()["token"]
    assert owner.put(LOG, json={"flow": "medium"}).is_success
    tags = {
        "symptoms": ["migraine_aura", "leg_pain"],
        "mind": ["unfocused"],
        "mood": ["grateful"],
        "period_products": ["tampon", "liner"],
        "activity": ["pilates"],
    }
    assert owner.put(LOG, json={"flow": "very_heavy", "tags": tags}).is_success
    for url in (f"/api/share/{partner}?today={DAY}", f"/api/ha/{ha}", f"/api/ha/{ha}/calendar.ics"):
        res = owner.get(url)
        assert res.is_success
        assert "very_heavy" not in res.text.lower() and "very heavy" not in res.text.lower()
        for cat, items in tags.items():
            for item in items:
                assert item not in res.text.lower()
                assert LABELS[f"{cat}:{item}"].lower() not in res.text.lower()


def test_mixed_feelings_and_focus(owner):
    legacy = {"symptoms": ["brain_fog"], "activity": ["gym"], "mood": ["calm"]}
    assert owner.put(LOG, json={"tags": legacy}).is_success
    assert owner.get(LOG).json()["tags"] == legacy
    tags = {**legacy, "mood": ["angry", "grateful", "sensitive"], "mind": ["creative", "focused", "unmotivated"]}
    assert owner.put(LOG, json={"tags": tags}).is_success
    for a, b in CONFLICTS["mind"]:
        assert owner.put(LOG, json={"tags": {"mind": [a, b]}}).status_code == 422
    bot = quick(owner)
    assert bot.post("/api/quick/log", json={"tags": ["unfocused"], "day": DAY}).status_code == 409
    assert owner.get(LOG).json()["tags"] == tags
    assert bot.post("/api/quick/log", json={"tags": ["Produktiv"], "day": DAY}).is_success
    assert "productive" in owner.get(LOG).json()["tags"]["mind"]


def test_period_products_are_independent_of_bleeding(owner):
    overview = f"/api/cycle/overview?today={DAY}"
    before = owner.get(overview).json()
    products = ["cup", "liner", "pad", "period_underwear", "tampon"]
    tags = {"period_products": products}
    assert owner.put(LOG, json={"tags": tags}).is_success
    assert owner.get(LOG).json()["flow"] is None
    assert owner.get(overview).json() == before
    bot = quick(owner)
    assert bot.post("/api/quick/log", json={"tags": ["gym", "pilates", "strength_training"], "day": DAY}).is_success
    assert bot.post("/api/quick/log", json={"tags": ["activity:none"], "day": DAY}).status_code == 409
    assert owner.put(LOG, json={"tags": {"activity": ["none", "gym"]}}).status_code == 422
    saved = owner.get("/api/export").json()["logs"]
    assert owner.post("/api/import", json={"logs": saved, "replace": True}).is_success
    assert owner.get(LOG).json()["tags"] == {**tags, "activity": ["gym", "pilates", "strength_training"]}
    assert owner.get(overview).json() == before


def test_sleep_duration(owner):
    assert owner.put(LOG, json={"sleep_hours": None}).json()["deleted"]
    for hours in (0, 7.5831, 455 / 60, 24):
        assert owner.put(LOG, json={"sleep_hours": hours}).is_success
        assert owner.get(LOG).json()["sleep_hours"] == hours
        assert owner.get(f"/api/cycle/calendar?start={DAY}&end={DAY}&today={DAY}").json()[0]["has_log"]
    for invalid in (-1, 24.01):
        assert owner.put(LOG, json={"sleep_hours": invalid}).status_code == 422
    assert owner.put(LOG, json={"sleep_hours": None}).json()["deleted"]


def test_sleep_quality(owner):
    tags = {"sleep": ["restless_sleep", "vivid_dreams", "woke_rested"], "symptoms": ["insomnia", "night_sweats"]}
    assert owner.put(LOG, json={"sleep_hours": 455 / 60, "tags": tags}).is_success
    assert owner.put(LOG, json={"tags": {"sleep": ["woke_rested", "woke_tired"]}}).status_code == 422
    key = owner.post("/api/tokens/api").json()["token"]
    bot = TestClient(app, headers={"Authorization": f"Bearer {key}"})
    assert bot.post("/api/quick/log", json={"day": DAY, "tags": ["woke_tired"]}).status_code == 409
    assert bot.post("/api/quick/log", json={"day": DAY, "tags": ["night_sweats", "insomnia"]}).is_success
    export = owner.get("/api/export").json()
    assert export["logs"][0]["tags"] == tags
    assert owner.post("/api/import", json={**export, "replace": True}).is_success
    assert owner.get(LOG).json()["sleep_hours"] == 455 / 60
    assert owner.get(LOG).json()["tags"] == tags
    top = owner.get(f"/api/insights?today={DAY}").json()["symptoms"]["top"]
    assert {item["tag"]: item["count"] for item in top} == {f"{c}:{v}": 1 for c, vs in tags.items() for v in vs}
    share = owner.post("/api/tokens/share").json()["token"]
    ha = owner.post("/api/tokens/ha").json()["token"]
    for url in (f"/api/share/{share}?today={DAY}", f"/api/ha/{ha}", f"/api/ha/{ha}/calendar.ics"):
        res = owner.get(url)
        assert res.is_success
        assert all(key not in res.text for key in ["sleep_hours", *tags["sleep"], *tags["symptoms"]])


def test_body_groups(owner):
    tags = {
        "symptoms": ["acne", "swollen_breasts", "tender_breasts"],
        "skin": ["dry_skin", "itchy_skin"],
        "breasts": ["heavy_breasts", "nipple_discharge"],
        "hair": ["normal_hair"],
        "bladder": ["burning_urination", "urinary_urgency", "urine_leakage"],
    }
    assert owner.put(LOG, json={"tags": tags}).is_success
    bot = quick(owner)
    for cat, normal in (("skin", "normal_skin"), ("breasts", "no_breast_symptoms")):
        assert owner.put(LOG, json={"tags": {**tags, cat: [normal]}}).status_code == 422
        assert bot.post("/api/quick/log", json={"day": DAY, "tags": [normal]}).status_code == 409
    export = owner.get("/api/export").json()
    assert owner.post("/api/import", json={**export, "replace": True}).is_success
    assert owner.get(LOG).json()["tags"] == tags
    share = owner.post("/api/tokens/share").json()["token"]
    ha = owner.post("/api/tokens/ha").json()["token"]
    for url in (f"/api/share/{share}?today={DAY}", f"/api/ha/{ha}", f"/api/ha/{ha}/calendar.ics"):
        res = owner.get(url)
        assert res.is_success
        for cat, items in tags.items():
            for item in items:
                assert item not in res.text and LABELS[f"{cat}:{item}"] not in res.text


def test_reused_symptoms_stay_in_their_original_category():
    for cat, normal, symptoms in (
        ("skin", "normal_skin", ["acne"]),
        ("breasts", "no_breast_symptoms", ["swollen_breasts", "tender_breasts"]),
    ):
        for item in symptoms:
            assert [key for key, items in VALID.items() if item in items] == ["symptoms"]
            assert has_new_conflict({cat: [normal], "symptoms": [item]})
            assert not has_new_conflict({"hair": ["normal_hair"], "symptoms": [item]})
