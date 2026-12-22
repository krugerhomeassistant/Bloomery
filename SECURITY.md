# Security policy

Bloomery stores health data, so security reports are taken seriously.

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately via
[GitHub security advisories](https://github.com/krugerhomeassistant/Bloomery/security/advisories/new).
You'll get a reply within a week, and a fix in the next release for confirmed issues.

## Supported versions

Only the latest release receives fixes. Update with `docker compose pull && docker compose up -d`.

## Design notes

- All data stays in your SQLite file (`/data`); nothing is sent anywhere unless you configure a cloud AI provider or notifications.
- Passwords and PINs are hashed with Argon2; logins are throttled per IP.
- Partner, Home Assistant and calendar links use random, revocable read-only tokens. Only partner links can show symptoms. This is off by default. Anyone with the link can see matching symptom and digestion labels for the current day in the time zone saved at opt-in. The selection repeats daily until cleared or the link is replaced or revoked. Moods, sex, custom tags and notes stay private.
- Run Bloomery behind HTTPS (or a private network such as Tailscale) when it's reachable from outside your home.
