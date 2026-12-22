#!/usr/bin/env bash
# Requires the built frontend, backend venv on PATH, Chrome and Playwright on NODE_PATH.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
export BLOOMERY_DATA_DIR=$(mktemp -d)
export BLOOMERY_STATIC_DIR=$PWD/frontend/dist
export BLOOMERY_ALLOW_REGISTRATION=true
test -f "$BLOOMERY_STATIC_DIR/index.html"
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 38319 >"$BLOOMERY_DATA_DIR/server.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..50}; do
  kill -0 "$pid"
  if grep -q 'Uvicorn running on' "$BLOOMERY_DATA_DIR/server.log"; then
    node scripts/test-language.cjs
    node scripts/test-partner.cjs
    node scripts/test-display-name.cjs
    node scripts/test-picture.cjs
    node scripts/test-catalog.cjs
    node scripts/test-today.cjs
    node scripts/test-actions.cjs
    node scripts/test-calendar.cjs
    node scripts/test-layout.cjs
    node scripts/test-check-ins.cjs
    node scripts/test-notifications.cjs
    exit 0
  fi
  sleep .2
done
cat "$BLOOMERY_DATA_DIR/server.log"
exit 1
