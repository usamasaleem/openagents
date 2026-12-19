#!/usr/bin/env bash
# Muzmesh: one-command native dev loop (no Docker).
#
#   workspace/scripts/dev.sh            backend (SQLite, --reload) + frontend (next dev, Turbopack)
#   workspace/scripts/dev.sh backend    backend only
#   workspace/scripts/dev.sh frontend   frontend only (point it elsewhere with NEXT_PUBLIC_API_URL)
#
# Dependencies are installed only when their lockfile changed (stamp files), so a
# warm start skips installs entirely. Ctrl-C stops both with SIGINT, which lets
# Turbopack persist its dev cache (.next/dev/cache): the next start compiles the
# workspace route in ~1.3s instead of ~7.8s. A SIGTERM/kill skips that write.
#
# Env overrides: DATABASE_URL (default SQLite in backend/.dev.db), BACKEND_PORT
# (8000), FRONTEND_PORT (3001), NEXT_PUBLIC_API_URL (http://127.0.0.1:$BACKEND_PORT).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BE="$ROOT/backend"
FE="$ROOT/frontend"
MODE="${1:-all}"
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3001}"

hash_of() { cat "$@" 2>/dev/null | shasum | cut -d' ' -f1; }

ensure_backend_deps() {
  command -v uv >/dev/null || { echo "dev.sh: install uv (https://docs.astral.sh/uv/)" >&2; exit 1; }
  local want; want="$(hash_of "$BE/requirements.txt" "$BE/requirements-dev.txt")"
  if [[ ! -x "$BE/.venv/bin/python" ]]; then uv venv -q -p 3.12 "$BE/.venv"; fi
  if [[ "$(cat "$BE/.venv/.deps-stamp" 2>/dev/null)" != "$want" ]]; then
    echo "dev.sh: syncing backend deps (uv)"
    uv pip install -q -p "$BE/.venv" -r "$BE/requirements.txt" -r "$BE/requirements-dev.txt"
    echo "$want" > "$BE/.venv/.deps-stamp"
  fi
}

ensure_frontend_deps() {
  local want; want="$(hash_of "$FE/package-lock.json")"
  if [[ ! -d "$FE/node_modules" || "$(cat "$FE/node_modules/.deps-stamp" 2>/dev/null)" != "$want" ]]; then
    echo "dev.sh: npm ci (lockfile changed)"
    (cd "$FE" && npm ci --no-audit --no-fund --prefer-offline)
    echo "$want" > "$FE/node_modules/.deps-stamp"
  fi
}

PIDS=()
cleanup() {
  trap - INT TERM EXIT
  for p in "${PIDS[@]:-}"; do [[ -n "$p" ]] && kill -INT "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

start_backend() {
  ensure_backend_deps
  (
    cd "$BE"
    export DATABASE_URL="${DATABASE_URL:-sqlite:///$BE/.dev.db}"
    export AUTH_MODE="${AUTH_MODE:-workspace_token}" IDENTITY_MODE="${IDENTITY_MODE:-standalone}"
    export CORS_ORIGINS="${CORS_ORIGINS:-http://127.0.0.1:$FRONTEND_PORT,http://localhost:$FRONTEND_PORT}"
    exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$BACKEND_PORT" --reload --reload-dir app
  ) &
  PIDS+=("$!")
}

start_frontend() {
  ensure_frontend_deps
  (
    cd "$FE"
    export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://127.0.0.1:$BACKEND_PORT}"
    exec node_modules/.bin/next dev -H 127.0.0.1 -p "$FRONTEND_PORT"
  ) &
  PIDS+=("$!")
}

case "$MODE" in
  all) start_backend; start_frontend ;;
  backend) start_backend ;;
  frontend) start_frontend ;;
  *) echo "usage: dev.sh [all|backend|frontend]" >&2; exit 2 ;;
esac

# Open http://127.0.0.1:$FRONTEND_PORT (not localhost) to get the self-hosted token form.
echo "dev.sh: frontend http://127.0.0.1:$FRONTEND_PORT  backend http://127.0.0.1:$BACKEND_PORT"
wait
