<div align="center">

<img src="docs/assets/hero.jpg" alt="Bloomery — your cycle, your server, your data" width="100%">

# 🌸 Bloomery

**A beautiful, private, self-hosted period & cycle tracker — with smart predictions, daily insights and an optional AI assistant.**

[![Release](https://img.shields.io/github/v/release/krugerhomeassistant/Bloomery?color=FF4A7D)](https://github.com/krugerhomeassistant/Bloomery/releases)
[![CI](https://github.com/krugerhomeassistant/Bloomery/actions/workflows/ci.yml/badge.svg)](https://github.com/krugerhomeassistant/Bloomery/actions/workflows/ci.yml)
[![HACS](https://img.shields.io/badge/HACS-custom-41BDF5?logo=homeassistantcommunitystore&logoColor=white)](docs/home-assistant.md)
[![HA quality scale](https://img.shields.io/badge/HA%20quality%20scale-platinum%20(self--assessed)-E5E4E2?logo=homeassistant&logoColor=white)](custom_components/bloomery/quality_scale.yaml)
[![Docker image](https://img.shields.io/badge/ghcr.io-bloomery-FF4A7D?logo=docker&logoColor=white)](https://github.com/krugerhomeassistant/Bloomery/pkgs/container/bloomery)
![Platforms](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-22ADA5)
![RAM](https://img.shields.io/badge/RAM-~60%20MB-7C5CE0)
![Python](https://img.shields.io/badge/FastAPI-Python%203.13-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React%2019-PWA-61DAFB?logo=react&logoColor=black)
[![License: MIT](https://img.shields.io/badge/license-MIT-2D2A3E)](LICENSE)

[Features](#-features) · [Screenshots](#-screenshots) · [Install](#-install-in-60-seconds) · [ZimaOS](#-zimaos--casaos) · [AI](#-ai-assistant) · [Home Assistant](#-home-assistant--calendar) · [Privacy](#-privacy) · [How it works](#-how-predictions-work) · [Roadmap](#-roadmap)

</div>

> **Fork build** — To try the calendar and partner changes in this branch, run `docker build -t bloomery:local .` from the repository root and use `bloomery:local` as the image. The release badges and prebuilt image links point to upstream.

---

Period apps know some of the most personal data about you, and most of them live on someone else's servers. **Bloomery** gives you the polished experience of a modern cycle tracker, but it runs on **your** hardware: a NAS, a Raspberry Pi, a home server or a $5 VPS. One container, one SQLite file, no telemetry, no ads, no accounts anywhere but your own.

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### 🌷 Today at a glance
A big, colour-coded **cycle ring** that tells you what matters right now: *Period · Day 2*, *Ovulation in 3 days*, *Period in 12 days* or *Late by 2 days*, with your chance of pregnancy and a week strip on top.

### 📅 Calendar
Logged periods, **predicted periods**, fertile window and ovulation day across 13 months. In the calendar and weekly view, a dashed teal circle marks **Predicted ovulation**. A solid circle marks a day identified from a basal temperature shift. Tap **Edit period** to tick days on and off. Enable **Show cycle days** to see a smaller number below each date. It starts at 1 for each logged or projected cycle and stays blank when no cycle is available. The switch is saved for your account in this browser.

### 📝 One-tap logging
Flow plus **10 categories** of chips: symptoms, mood, sex & libido, discharge, digestion, activity, pill, ovulation and pregnancy tests. Also basal temperature, weight, water, sleep and notes, all searchable.

</td>
<td width="50%" valign="top">

### 🔮 Predictions that learn
Recency-weighted cycle length, learned period length, **BBT thermal-shift ovulation detection** and a learned luteal phase. Late cycles push predictions forward automatically.

### 💡 Daily feed
- **Heads-ups** from *your own* history: *"You might notice tender breasts today (4 of your last 5 cycles)"*
- Milestones: period started, fertile window opens, period due, late
- **Last-cycle recap** and rotating phase tips
- A helpful note every time you log

### 🔔 Notifications
A daily message with milestones, heads-ups, recaps, tips or a **pill reminder**, as a **native notification on your phone or computer** (HTTPS installs; iPhone: add to Home Screen) or via **ntfy, Gotify, Home Assistant or Discord**. No app store needed.

### 💞 Partner sharing
A private read-only link for your partner showing where you are in your cycle, the next 5 weeks and tips on how to support you. A dashed green circle marks **Predicted ovulation**.

**Profile → Partner sharing → Choose symptoms** lets you select individual symptoms or whole categories (Symptoms and Digestion and stool). Tap **Save selection** to opt in. Anyone with the link can see matching entries for the current day in the time zone used when saving. The selection applies every day. Earlier days, private notes, moods, sexual activity and unselected tags stay private. Home Assistant and calendar feeds never include symptoms.

**Stop sharing symptoms** clears the selection and keeps the link active. The server applies the change to subsequent requests. An open partner page refreshes every minute and when it becomes visible. Existing links start with sharing off, and creating a new link always resets the selection.

### 🤰 Life stages
Switch to **Pregnancy** mode for your week, due date, baby-size cards and trimester tips, or **Perimenopause** mode for wider prediction ranges, days since your last period and the 12-month menopause marker. Your history stays intact.

### 💊 Birth control
Pill, ring, patch, injection, IUD or implant: where you are in the pack or schedule, reminders on the days something needs doing, and no misleading fertile-window predictions on hormonal methods.

### 🔐 App lock
Optional 4-digit PIN when you come back after being away (1 minute to 4 hours, your choice per device; 15 minutes by default), or **unlock with Face ID / Touch ID / fingerprint** (passkeys, HTTPS installs).

### 🏠 Home Assistant & calendar
A **Home Assistant integration** built to HA's Platinum quality rules (HACS, UI setup, no YAML): cycle sensors plus colour-coded **Periods / Fertile windows / Ovulation calendars**, and a private **iCalendar feed** for Google, Apple or Outlook.

### 📊 Insights
A **doctor's report** you can print or save as PDF, averages, regularity, **cycle length over time**, a **symptom map by cycle day**, cycle history, symptom ↔ phase patterns, temperature and weight charts, plus gentle health-check flags.

</td>
</tr>
<tr>
<td valign="top">

### ✨ AI assistant *(optional)*
A daily personalised insight, a **written recap of every cycle** (tap any cycle in Insights), plus a chat that already knows your cycle history. Connect **Claude, OpenAI, OpenRouter, Ollama** or any OpenAI-compatible server, **right from the app**.

</td>
<td valign="top">

### 🌍 Languages
Choose **English**, **Afrikaans** or **Magyar** (Hungarian) in Profile → Language for the app, daily insights, notifications and calendar feeds. The Home Assistant integration also includes Hungarian translations.

The partner page starts in the browser’s language (English if unsupported). Its language selector changes the page, tips and shared symptom labels together. The choice is saved in that browser separately from the account language and applies to other partner links opened there.

**My words** lets anyone swap any word for their own ("period" → "time of the month") everywhere, including notifications and AI replies.

### 🏠 Built for self-hosting
Multi-arch Docker image · ~60 MB RAM · installable **PWA** · dark mode · multi-user · argon2 passwords · **import your history from Flo, Clue, Apple Health or CSV** · **nightly backups to your server and Google Drive (optionally encrypted)** · JSON export · one-tap account deletion.

</td>
</tr>
</table>

## 📸 Screenshots

<div align="center">

| Today | Daily feed | Log your day | After logging |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/today-light.png" width="200"> | <img src="docs/screenshots/feed-light.png" width="200"> | <img src="docs/screenshots/log-light.png" width="200"> | <img src="docs/screenshots/note-light.png" width="200"> |
| **Calendar** | **Insights** | **Body patterns** | **AI assistant** |
| <img src="docs/screenshots/calendar-light.png" width="200"> | <img src="docs/screenshots/insights-light.png" width="200"> | <img src="docs/screenshots/patterns-light.png" width="200"> | <img src="docs/screenshots/assistant-light.png" width="200"> |

<details>
<summary><b>🌙 Dark mode</b></summary>
<br>

| Today | Calendar | Insights | AI setup |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/today-dark.png" width="200"> | <img src="docs/screenshots/calendar-dark.png" width="200"> | <img src="docs/screenshots/insights-dark.png" width="200"> | <img src="docs/screenshots/ai-settings-dark.png" width="200"> |

</details>
</div>

## 🚀 Install in 60 seconds

**Docker (one line):**

```bash
docker run -d --name bloomery -p 8420:8000 -v bloomery-data:/data --restart unless-stopped \
  ghcr.io/krugerhomeassistant/bloomery:latest
```

**Or Docker Compose:**

```bash
git clone https://github.com/krugerhomeassistant/Bloomery.git && cd Bloomery
docker compose up -d            # pulls the prebuilt image (use --build to build from source)
```

Open **http://your-server:8420**. The first account you create becomes the owner, and sign-ups close automatically after that.

📱 **On your phone:** open the URL, then use your browser menu → **Add to Home Screen**. It launches full-screen, like a native app.

## 🧊 ZimaOS / CasaOS

1. Dashboard → **App Store** → **+** → **Install a customized app** → **Import**
2. Paste [`docker-compose.zimaos.yml`](docker-compose.zimaos.yml) → **Install**
3. Open `http://<zima-ip>:8420`

Data lives in `/DATA/AppData/bloomery`. The app is capped at 256 MB RAM (it uses ~60 MB), so it happily runs next to everything else on small boxes.

## 🤖 AI assistant

Everything works without AI. Turning it on adds a **personalised daily insight** and a **chat** that answers questions like *"why am I so tired before my period?"* using your own logs.

Set it up in the app: **Profile → AI assistant → pick a provider → paste key → Test → Save.**

| Provider | Default model | Notes |
|---|---|---|
| **Claude (Anthropic)** | `claude-haiku-4-5` | Fast and inexpensive; Sonnet/Opus for richer answers |
| **OpenAI** | `gpt-5-mini` | |
| **OpenRouter** | `openrouter/auto` | One key, hundreds of models |
| **Ollama** | `llama3.2:3b` | 100% local. Needs ~3–4 GB free RAM (`docker compose --profile ai up -d`) |
| **Custom** | — | Any OpenAI-compatible server: LM Studio, vLLM, LiteLLM… |

Only the owner account can change AI settings. The API key is stored in your database and **never sent back to the browser**.

## 🔔 Notifications

**Profile → Daily reminders & heads-ups** → turn on **This device** (HTTPS installs; on iPhone/iPad open Bloomery from the Home Screen first) and/or paste a URL below → **Send test** → **Save**. You get at most one message a day at your chosen time, and nothing on quiet days.

| Service | URL to paste |
|---|---|
| **ntfy** (easiest) | `https://ntfy.sh/<hard-to-guess-topic>` or your own ntfy server |
| **Gotify** | `https://gotify.lan/message?token=<app-token>` |
| **Home Assistant** | `http://homeassistant.local:8123/api/webhook/<id>` (`trigger.json.title` / `.message`) |
| **Discord** | channel webhook URL |

## 🏠 Home Assistant & calendar

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=krugerhomeassistant&repository=Bloomery&category=integration)

1. Add this repo to HACS as a custom **Integration** repository (button above), download **Bloomery**, restart HA.
2. In Bloomery: **Profile → Home Assistant & calendar → Create feed**, copy the integration URL.
3. In HA: **Settings → Devices & services → Add integration → Bloomery**, paste it.

Add your API key under the integration's **Configure** to get **Log period start** and **Log** actions (dashboard buttons, NFC tags, voice). You get a *Bloomery* device with **status, cycle day, phase, days until period, next period, ovulation, pregnancy chance, life stage** (and pregnancy week / due date) sensors, **period** and **fertile window** binary sensors, and **Periods**, **Fertile windows** and **Ovulation** calendars, each with its own colour. Read-only, refreshed every 15 minutes and at midnight.

📖 **[Full integration guide](docs/home-assistant.md)**: entities, automation examples, troubleshooting, removal.

**Other calendar apps:** subscribe to the `.ics` link shown in the same Profile section; add `&type=period`, `&type=fertile` or `&type=ovulation` to get one calendar per type with its own colour.

Feeds contain cycle dates only, never symptoms or notes. **New token** invalidates the old links (HA asks for the new one); **Turn off** removes them.

## ⚡ Siri Shortcuts & automations

**Profile → Shortcuts & automations → Create API key**, then follow the in-app steps for a *"Hey Siri, my period started"* shortcut, a symptom menu shortcut, or Home Assistant. The key can only add logs (`POST /api/quick/period-start`, `POST /api/quick/log`), never read or delete. The same page shows a **daily automation that sends your Apple Watch wrist temperature** (or a thermometer app's reading) so ovulation gets confirmed without logging anything.

```bash
curl -X POST https://bloomery.example/api/quick/log -H "Authorization: Bearer YOUR_KEY" \
     -H "Content-Type: application/json" -d '{"tags": ["cramps", "mood:sad"], "note": "rough day"}'
```

## 💾 Backups

**Profile → Backups & restore** (server owner only).

- A consistent snapshot of the whole database every night (default 03:00, keeps the newest 14) in `/data/backups`, plus **Back up now**.
- **Encryption**: set a passphrase and backups are AES-256-GCM encrypted (key derived with Argon2id). Keep the passphrase somewhere safe; without it an encrypted backup can't be restored.
- **Google Drive**: create a free OAuth client once (steps are shown in the app; Bloomery must be reached over HTTPS) and each backup is also uploaded to a *Bloomery backups* folder. Bloomery only gets the `drive.file` permission, so it can only see files it created.
- **Restore** from a server backup, an uploaded file or straight from Google Drive. A safety copy of the current data is saved first. On a brand-new server: create an account, connect the same Google client and restore.

## 🔒 Privacy

- **Your data never leaves your server** unless you enable a cloud AI provider. Even then, only a compact summary of your recent cycle (no username, no password) is sent, and only when you use an AI feature.
- No analytics, no trackers, no external fonts or CDNs; everything is bundled.
- Passwords hashed with **argon2id**; signed, HTTP-only session cookies; **login brute-force throttling** (10 failures / 15 min per IP).
- Security headers on every response (no framing, no sniffing, no referrer); API responses are `no-store`, so health data never lands in shared caches.
- **Export** everything as JSON at any time, or **delete** your account and all data in one tap.

## 🧠 How predictions work

<details>
<summary>Open the maths</summary>

- **Periods** are runs of bleeding days (spotting never starts a period); gaps of up to 2 days are merged.
- **Next cycle length** is a recency-weighted average of your last 6 cycles (15–90 days), blended with your configured default until 3 cycles exist.
- **Ovulation** uses the *3-over-6* basal temperature rule when you log BBT; otherwise *next period − luteal length*. Your luteal length is learned from BBT-confirmed cycles.
- **Fertile window** is ovulation −5 to +1 days (sperm survival plus egg lifespan).
- **Heads-ups:** a symptom is forecast when you logged it within ±1 day of today's position (aligned to cycle start *or* to your next period) in ≥2 past cycles and ≥50% of them.
- **Health flags:** cycles outside 21–35 days, variation >9 days, periods >7 days, or 7+ days late.

</details>

> ⚠️ **Bloomery is not a medical device and not a method of contraception.** Predictions are estimates. Talk to a healthcare professional about anything that worries you.

## 🏗️ Architecture

```mermaid
flowchart LR
  P["📱 Browser / PWA<br/>React 19 · Tailwind 4"] -- HTTPS --> A
  subgraph C["🐳 bloomery container (~60 MB)"]
    A["FastAPI"] --> E["Cycle engine<br/>predictions · feed"]
    A --> D[("SQLite<br/>/data/bloomery.db")]
  end
  A -. optional .-> L["🤖 LLM<br/>Claude · OpenAI · Ollama"]
```

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4, React Router 7, PWA (Workbox) |
| Backend | Python 3.13, FastAPI, SQLModel/SQLite (WAL), httpx |
| Image | Multi-stage, non-root, healthcheck, `linux/amd64` + `linux/arm64` |

Deeper docs: [Architecture](docs/ARCHITECTURE.md) · [Wiki](docs/WIKI.md) · [Plan](docs/PLAN.md) · API reference at `/api/docs` on your instance.

## ⚙️ Configuration

All optional. Set in `.env` or the container environment ([full list](.env.example)).

| Variable | Default | Purpose |
|---|---|---|
| `BLOOMERY_PORT` | `8420` | Host port (compose) |
| `BLOOMERY_ALLOW_REGISTRATION` | `auto` | `auto` = open until the first account · `true` · `false` |
| `BLOOMERY_SECURE_COOKIES` | `false` | Set `true` behind HTTPS |
| `BLOOMERY_SECRET_KEY` | auto-generated | Session signing key (stored in `/data/secret.key`) |
| `BLOOMERY_AI_*` | — | Optional AI defaults; the in-app settings override them |

**Exposing it on a domain?** Put it behind a reverse proxy with HTTPS (Nginx Proxy Manager, Caddy, Traefik, Cloudflare Tunnel) and set `BLOOMERY_SECURE_COOKIES=true`. Only do that if you *always* use the HTTPS address, because browsers won't send secure cookies over plain `http://`.

**Moving from another app?** Profile → **Import data** accepts:
- **Apple Health**: *Health → your picture → Export All Health Data*, unzip it, and pick `export.xml`. Your phone reads the file itself and uploads only periods, cycle symptoms, basal temperature, cervical mucus and test results; the rest of your health data never leaves the device.
- **Flo** (*Settings → Request my data*), a **Clue** backup (`.cluedata`), or a **CSV** (a `date` column plus a `period`/`flow` column, or `start`/`end` columns). These import period history.

Days you've already logged are never overwritten; imported symptoms are added to them.

**Backups:** copy the `/data` volume (`bloomery.db` + `secret.key`), or use in-app **Export**.

## ⬆️ Updating & releases

Bloomery uses [semantic versioning](https://semver.org/); every release is listed in the [changelog](CHANGELOG.md) and on [GitHub Releases](https://github.com/krugerhomeassistant/Bloomery/releases).

- **App**: `docker compose pull && docker compose up -d` (or *Update* in ZimaOS). Pin `ghcr.io/krugerhomeassistant/bloomery:1.2` (patch updates only) or `:1.2.0` (exact) instead of `:latest` if you prefer.
- **Home Assistant**: HACS shows each release as an update.

## 🛠️ Development

```bash
# backend
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
.venv/bin/uvicorn app.main:app --reload          # http://localhost:8000
.venv/bin/python -m pytest -q

# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev         # http://localhost:5173

# demo data: user demo / demodemo
python scripts/seed_demo.py http://localhost:8000
```

Linting, Home Assistant tests and the release process are in [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md). Everyone taking part follows our [Code of Conduct](CODE_OF_CONDUCT.md).

## 🗺️ Roadmap

- [x] Predictions, calendar, logging, insights
- [x] AI assistant with in-app provider setup
- [x] Daily feed: heads-ups, milestones, recaps
- [x] Multi-arch image on GHCR
- [x] Notifications via ntfy / Gotify / Home Assistant / Discord
- [x] App lock (PIN)
- [x] Import from Flo, Clue, Apple Health and CSV
- [x] AI-written cycle recaps
- [x] Pregnancy and perimenopause modes
- [x] Partner sharing (read-only link)
- [x] Home Assistant integration (HACS) + calendar feed
- [x] Streaming AI replies
- [x] Translations: English, Afrikaans and Hungarian (add yours, see [CONTRIBUTING.md](CONTRIBUTING.md#translations))

Ideas and bug reports are welcome. [Open an issue](https://github.com/krugerhomeassistant/Bloomery/issues).

## 📄 License

[MIT](LICENSE): free to use, modify and share.

<div align="center">
<br>
<sub>Made with 🌸 for people who'd rather keep their cycle to themselves.</sub>
</div>
