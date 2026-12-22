"""Translation guards: nothing may rebind `_`, and each registered catalog must cover every marked string."""

import ast
import json
import pathlib

from app.i18n import (
    CATALOGS,
    LANGS,
    LANGUAGES,
    MONTHS,
    N_,
    WEEKDAYS,
    _,
    check_catalog,
    extract_source_strings,
    fmt_date,
    language,
)
from app.locales import af

APP = pathlib.Path(__file__).resolve().parents[1] / "app"


def _modules():
    for f in APP.rglob("*.py"):
        if "locales" not in f.parts:
            yield f, ast.parse(f.read_text())


def test_underscore_never_rebound():
    """`for _ in`, `_, x = ...` etc. silently replace the translation function in that scope."""
    bad = []
    for f, tree in _modules():
        uses_gettext = any(
            isinstance(n, ast.ImportFrom) and any(a.name == "_" for a in n.names) for n in ast.walk(tree)
        )
        if not uses_gettext:
            continue
        for node in ast.walk(tree):
            targets = []
            if isinstance(node, ast.Assign | ast.For | ast.comprehension):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            for tgt in targets:
                for n in ast.walk(tgt):
                    if isinstance(n, ast.Name) and n.id == "_" and not isinstance(node, ast.comprehension):
                        bad.append(f"{f.name}:{n.lineno}")
    assert not bad, f"`_` rebound at {bad}"


def test_all_catalogs_complete():
    assert set(LANGS) == set(MONTHS) == set(WEEKDAYS) == {"en", *CATALOGS}
    sources = extract_source_strings()
    for lang, catalog in CATALOGS.items():
        missing, bad = check_catalog(catalog, sources)
        assert not missing, (lang, missing)
        assert not bad, (lang, bad)


def test_placeholder_validation():
    assert check_catalog({"Day {n}": "Tag {n} {n}", "x": "  ", "a": "a{"}, {"x"}) == (["x"], ["Day {n}", "a"])


def test_home_assistant_translations():
    def flatten(obj, path=()):
        if isinstance(obj, dict):
            for key, value in obj.items():
                yield from flatten(value, (*path, key))
        else:
            yield path, obj

    folder = APP.parents[1] / "custom_components/bloomery/translations"
    english = dict(flatten(json.loads((folder / "en.json").read_text())))
    for code in CATALOGS:
        entries = dict(flatten(json.loads((folder / f"{code}.json").read_text())))
        assert english.keys() == entries.keys()
        for key, text in english.items():
            value = entries[key]
            assert value.strip() and text.count("**") == value.count("**"), (code, key)
            assert check_catalog({text: value}, {text}) == ([], []), (code, key)


def test_language_switch():
    from datetime import date

    assert _("Period") == "Period" and N_("x") == "x"
    with language("af"):
        assert _("Period") == af.STRINGS["Period"]
        assert fmt_date(date(2026, 3, 5), weekday=True) == "Do 5 Mrt"
    assert fmt_date(date(2026, 3, 5), year=True) == "5 Mar 2026"


def test_catalog_and_quick_log_names_in_afrikaans():
    from fastapi.testclient import TestClient

    from app.main import app
    from app.routers.quick import resolve

    cats = TestClient(app).get("/api/catalog?lang=af").json()["categories"]
    assert cats[0]["title"] == "Simptome" and any(i["label"] == "Krampe" for i in cats[0]["items"])
    assert resolve("krampe") == resolve("Cramps") == ("symptoms", "cramps")


def test_word_swaps():
    with language("en", (("period", "time of the month"), ("period pain", "cramps"))):
        assert _("Period") == "Time of the month"  # capital kept
        assert _("Your period is late") == "Your time of the month is late"
        assert _("Period in {n} days", n=3) == "Time of the month in 3 days"
        assert _("PERIOD {n}", n=1) == "TIME OF THE MONTH 1"  # {placeholders} are never touched
        assert _("Day {n}", n="period") == "Day period"  # nor are values the user typed
    with language("af", (("maandstonde", "tyd van die maand"),)):
        assert _("Period") == "Tyd van die maand"
    assert _("Period") == "Period"  # contextvar reset


def test_words_api(monkeypatch):
    from fastapi.testclient import TestClient

    from app.db import init_db
    from app.main import app
    from app.routers import auth

    init_db()
    monkeypatch.setattr(auth, "registration_open", lambda db: True)
    c = TestClient(app)
    c.post("/api/auth/register", json={"username": "wordy", "password": "wordywordy", "display_name": "W"})
    me = c.put(
        "/api/words", json={"words": [["Period", "tyd"], ["period", "dup"], ["", "x"], ['bad"{x}', "ok"]]}
    ).json()
    assert me["words"] == [["period", "tyd"], ["bad x", "ok"]]
    assert c.get("/api/auth/me").json()["words"] == me["words"]
    assert c.put("/api/words", json={"words": []}).json()["words"] == []


def test_language_persists_and_rejects_unknown_codes(monkeypatch):
    from fastapi.testclient import TestClient

    from app.db import init_db
    from app.main import app
    from app.routers import auth

    init_db()
    monkeypatch.setattr(auth, "registration_open", lambda db: True)
    client = TestClient(app)
    creds = {"username": "polyglot", "password": "testing1234"}
    assert client.post("/api/auth/register", json={**creds, "lang": "af"}).json()["lang"] == "af"
    assert client.put("/api/language", json={"lang": "unknown"}).status_code == 422
    for code in LANGS:
        assert client.put("/api/language", json={"lang": code}).json()["lang"] == code
        assert client.get("/api/auth/me").json()["lang"] == code


def test_german_dates_and_quick_log():
    from datetime import date

    from app.catalog import catalog_json
    from app.routers.quick import resolve

    with language("de"):
        assert fmt_date(date(2026, 3, 5), weekday=True, year=True) == "Do. 5. März 2026"
        assert _("Period") == "Periode"
        assert catalog_json()["flow"][0]["label"] == "Schmierblutung"
        assert catalog_json()["flow"][-1]["label"] == "Sehr stark"
        assert resolve("Krämpfe") == resolve("cramps") == ("symptoms", "cramps")
        assert resolve("symptoms:cramps") == ("symptoms", "cramps")
    assert _("Period") == "Period"


def test_language_metadata():
    import re

    from app.i18n import plural

    assert "en" in LANGUAGES
    for code, meta in LANGUAGES.items():
        assert re.fullmatch("[a-z]{2}", code)
        assert meta["locale"].split("-")[0] == code
        assert meta["direction"] in ("rtl", "ltr") and meta["name"].strip()
        assert len(meta["months"]) == 12 and len(meta["weekdays"]) == 7
        assert all(s.strip() for s in meta["months"] + meta["weekdays"])
        with language(code):
            for n in (0, 1, 2, 11, 21):
                expected = "{n} day" if n in meta["singularCounts"] else "{n} days"
                assert plural(n, "{n} day", "{n} days") == _(expected, n=n)


def test_danish_display_and_quick_log():
    from datetime import date

    from app.catalog import catalog_json
    from app.i18n import plural
    from app.routers.quick import resolve

    with language("da"):
        assert fmt_date(date(2026, 3, 5), weekday=True, year=True) == "tors. 5. mar. 2026"
        assert plural(1, "{n} day", "{n} days") == "1 dag"
        assert plural(2, "{n} day", "{n} days") == "2 dage"
        assert resolve("Kramper") == resolve("cramps") == ("symptoms", "cramps")
        assert resolve("Ledsmerter") == ("symptoms", "joint_pain")
        labels = [f["label"] for f in catalog_json()["flow"]]
        assert labels == ["Pletblødning", "Let", "Moderat", "Kraftig", "Meget kraftig"]


def test_dutch_display_and_quick_log():
    from datetime import date

    from app.catalog import catalog_json
    from app.i18n import plural
    from app.routers.quick import resolve

    with language("nl"):
        assert fmt_date(date(2026, 3, 5), weekday=True, year=True) == "do 5 mrt 2026"
        assert plural(1, "{n} day", "{n} days") == "1 dag"
        assert plural(2, "{n} day", "{n} days") == "2 dagen"
        assert resolve("Krampen") == resolve("cramps") == ("symptoms", "cramps")
        assert resolve("Gewrichtspijn") == ("symptoms", "joint_pain")
        labels = [f["label"] for f in catalog_json()["flow"]]
        assert labels == ["Spotting", "Licht", "Gemiddeld", "Zwaar", "Zeer zwaar"]


def test_swedish_display_and_quick_log():
    from datetime import date

    from app.catalog import catalog_json
    from app.i18n import plural
    from app.routers.quick import resolve

    with language("sv"):
        assert fmt_date(date(2026, 3, 5), weekday=True, year=True) == "tors 5 mars 2026"
        assert plural(1, "{n} day", "{n} days") == "1 dag"
        assert plural(2, "{n} day", "{n} days") == "2 dagar"
        assert resolve("Kramper") == resolve("cramps") == ("symptoms", "cramps")
        assert resolve("Ledvärk") == ("symptoms", "joint_pain")
        labels = [f["label"] for f in catalog_json()["flow"]]
        assert labels == ["Stänkblödning", "Lätt", "Medel", "Kraftig", "Mycket kraftig"]


def test_hungarian_dates_and_quick_log():
    from datetime import date

    from app.routers.quick import resolve

    with language("hu"):
        assert _("Period") == "Menstruáció"
        assert fmt_date(date(2026, 3, 5), weekday=True, year=True) == "2026. márc. 5., Cs"
        assert resolve("Görcsök") == ("symptoms", "cramps")
