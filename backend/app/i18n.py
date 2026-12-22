"""Tiny gettext-style translation: `_("English text with {placeholders}", **values)`.

The active language lives in a ContextVar, set once per request (deps.current_user / quick-log key / share and
Home Assistant feeds) and per user in the notification scheduler, so pure functions just call `_()`.
Catalogs map the exact English source string to its translation (app/locales/<lang>.py); a missing entry falls
back to English. Run `python -m app.i18n` to list strings used in the code that a catalog doesn't cover yet.
"""

from __future__ import annotations

import json
import re
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from importlib import import_module
from pathlib import Path
from typing import Any

LANGUAGES = json.loads(Path(__file__).with_name("locales").joinpath("languages.json").read_text(encoding="utf-8"))
LANGS = {code: entry["name"] for code, entry in LANGUAGES.items()}
CATALOGS: dict[str, dict[str, str]] = {
    code: import_module(f".locales.{code}", package=__package__).STRINGS for code in LANGS if code != "en"
}
LANG: ContextVar[str] = ContextVar("lang", default="en")
WORDS: ContextVar[tuple[tuple[str, str], ...]] = ContextVar("words", default=())  # the user's own word swaps


@lru_cache(maxsize=64)
def _swaps(words: tuple[tuple[str, str], ...]) -> list[tuple[re.Pattern[str], str]]:
    # longest first so "period pain" wins over "period"; never match inside {placeholders}
    return [
        (re.compile(rf"(?<![\w{{}}]){re.escape(a)}(?![\w{{}}])", re.IGNORECASE), b)
        for a, b in sorted(words, key=lambda w: -len(w[0]))
    ]


def swap(text: str) -> str:
    """Apply the user's word swaps, keeping Capitalised / UPPER case of what they replace."""
    for rx, b in _swaps(WORDS.get()):
        text = rx.sub(
            lambda m, b=b: (
                b.upper() if len(m[0]) > 1 and m[0].isupper() else b[:1].upper() + b[1:] if m[0][:1].isupper() else b
            ),
            text,
        )
    return text


def _(text: str, /, **values: Any) -> str:
    lang = LANG.get()
    s = CATALOGS.get(lang, {}).get(text, text) if lang != "en" else text
    if WORDS.get():
        s = swap(s)  # before formatting, so names and notes the user typed are left alone
    return s.format(**values) if values else s


MONTHS = {code: entry["months"] for code, entry in LANGUAGES.items()}
WEEKDAYS = {code: entry["weekdays"] for code, entry in LANGUAGES.items()}


def fmt_date(d: Any, year: bool = False, weekday: bool = False) -> str:
    """'29 Jan', 'Thu 29 Jan', '7 Apr 2027' in the active language."""
    lang = LANG.get() if LANG.get() in MONTHS else "en"
    if lang == "hu":
        s = (f"{d.year}. " if year else "") + f"{MONTHS[lang][d.month - 1]} {d.day}."
        return f"{s}, {WEEKDAYS[lang][d.weekday()]}" if weekday else s
    suffix = LANGUAGES[lang]["daySuffix"]
    s = f"{d.day}{suffix} {MONTHS[lang][d.month - 1]}" + (f" {d.year}" if year else "")
    return f"{WEEKDAYS[lang][d.weekday()]} {s}" if weekday else s


def N_(text: str) -> str:
    return text


def plural(n: int, one: str, many: str, /, **values: Any) -> str:
    language_info = LANGUAGES.get(LANG.get(), LANGUAGES["en"])
    return _(one if n in language_info["singularCounts"] else many, n=n, **values)


def user_lang(db: Any, uid: int) -> str:
    from .models import Setting

    row = db.get(Setting, f"lang:{uid}")
    code = json.loads(row.value) if row else "en"
    return code if code in LANGS else "en"


def user_words(db: Any, uid: int) -> tuple[tuple[str, str], ...]:
    from .models import Setting

    row = db.get(Setting, f"words:{uid}")
    return tuple((a, b) for a, b in json.loads(row.value)) if row else ()


def use_user(db: Any, uid: int) -> None:
    """Set the active language and word swaps for the rest of this request."""
    LANG.set(user_lang(db, uid))
    WORDS.set(user_words(db, uid))


@contextmanager
def language(lang: str, words: tuple[tuple[str, str], ...] = ()):
    t1, t2 = LANG.set(lang if lang in LANGS else "en"), WORDS.set(words)
    try:
        yield
    finally:
        LANG.reset(t1)
        WORDS.reset(t2)


def extract_source_strings() -> set[str]:
    import ast
    import pathlib

    used: set[str] = set()
    for f in pathlib.Path(__file__).parent.rglob("*.py"):
        if "locales" in f.parts:
            continue
        for node in ast.walk(ast.parse(f.read_text())):
            if isinstance(node, ast.Call) and getattr(node.func, "id", "") in ("_", "plural", "N_"):
                used |= {a.value for a in node.args if isinstance(a, ast.Constant) and isinstance(a.value, str)}
    from .catalog import CATALOG, FLOW

    used |= {c["title"] for c in CATALOG} | {label for c in CATALOG for _i, label, _e in c["items"]}
    used |= {label for _i, label, _e in FLOW}
    return used


def check_catalog(strings: dict[str, str], sources: set[str]) -> tuple[list[str], list[str]]:
    import string

    def fields(text):
        return sorted(
            (name, spec, conversion or "")
            for _, name, spec, conversion in string.Formatter().parse(text)
            if name is not None
        )

    missing = sorted(k for k in sources if not strings.get(k, "").strip())
    bad = []
    for source, target in strings.items():
        try:
            if fields(source) == fields(target):
                continue
        except ValueError:
            pass
        bad.append(source)
    return missing, bad


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=CATALOGS)
    parser.add_argument("--dump", action="store_true", help="Print missing strings as JSON")
    parser.add_argument("--source", action="store_true", help="Print all source strings as JSON")
    args = parser.parse_args()
    sources = extract_source_strings()
    if args.source:
        print(json.dumps(sorted(sources), ensure_ascii=False))
        raise SystemExit(0)
    results = {}
    failed = False
    for code, strings in CATALOGS.items():
        if args.lang and args.lang != code:
            continue
        missing, bad = check_catalog(strings, sources)
        failed |= bool(missing or bad)
        results[code] = missing
        if not args.dump:
            print(f"{code}: {len(sources)} strings, {len(missing)} missing, {len(bad)} placeholder errors")
            for key in missing + bad:
                print(" ", repr(key))
    if args.dump:
        print(json.dumps(results[args.lang] if args.lang else results, ensure_ascii=False))
    raise SystemExit(int(failed))
