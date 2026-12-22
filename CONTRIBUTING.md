# Contributing

Thanks for helping! Issues and pull requests are welcome. Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Develop

```bash
# backend (Python 3.13)
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt pytest
BLOOMERY_DATA_DIR=./data uvicorn app.main:app --reload --port 8000
# frontend (Node 24), proxies /api to :8000
cd frontend && npm ci && npm run dev
# demo data
python scripts/seed_demo.py http://localhost:8000
```

## Translations

Strings are written in English in the code and looked up by their exact text: `t('Hello {name}', { name })` in the frontend (`frontend/src/locales/<lang>.ts`) and `_('Hello {name}', name=...)` in the backend (`backend/app/locales/<lang>.py`). To add a language:

1. Copy `locales/af.ts` and `locales/af.py`, translate the values (keep `{placeholders}` identical), register the language once in `backend/app/locales/languages.json`. Use a native name, BCP 47 locale, direction, day suffix, 12 month names and 7 weekday names starting on Monday. The current two-form messages support languages with singular and plural like English. Review additional plural categories and right-to-left layouts before enabling other languages.
2. Copy `custom_components/bloomery/translations/en.json` to `<lang>.json` and translate it.
3. `npm run i18n` and `python -m app.i18n` list anything still missing; CI fails on gaps.

Run the frontend command from `frontend/` and the backend command from `backend/`.
Use `node i18n-check.mjs --source` and `python -m app.i18n --source` for the English keys as JSON.
Use `--lang af --dump` on either checker to list gaps in one language. Checkers exit nonzero for missing
keys or incompatible placeholders. The backend tests also validate Home Assistant translations.

## Checks (same as CI)

`scripts/check.sh` runs Ruff, backend tests, the frontend translation check and the build. Run the Home Assistant checks separately from the repository root.

```bash
pip install ruff && ruff check . && ruff format --check .
python -m pytest backend/tests
(cd frontend && npm run i18n && npm run build)
# Home Assistant integration (Python 3.13)
pip install pytest-homeassistant-custom-component mypy
python -m pytest -c tests_ha/pytest.ini tests_ha --cov=custom_components.bloomery --cov-fail-under=95
mypy custom_components/bloomery
```

## Optional browser checks

After building the frontend, install Chrome and make Playwright available to Node and uvicorn available on PATH. From the repository root run `bash scripts/test-language.sh` for multilingual UI checks and `bash scripts/test-tracking.sh` for the daily log. Both start a temporary server with an isolated database. Use Node 24 or later for `node --test frontend/sleep.test.mjs`.

## Releasing (maintainers)

1. Note changes under `## [Unreleased]` in `CHANGELOG.md` as you go.
2. `python scripts/bump.py X.Y.Z` (updates backend, integration and frontend versions and the changelog).
3. `git commit -am "Release vX.Y.Z" && git push`

When a version that has no release yet reaches `main`, CI runs every check, publishes `ghcr.io/krugerhomeassistant/bloomery:X.Y.Z` (+ `X.Y`), then creates the `vX.Y.Z` tag and GitHub release with notes and `bloomery.zip`, which HACS offers as an update.
