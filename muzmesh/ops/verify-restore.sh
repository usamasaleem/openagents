#!/usr/bin/env bash
# Prove the newest backup restores, and that migrations roll back and forward on it.
# Uses a throwaway Postgres in a temp folder; never touches the live database.
#   muzmesh/ops/verify-restore.sh [dump] [rollback-to-revision]
set -euo pipefail
PGB=${PGB:-/opt/homebrew/opt/postgresql@16/bin}
DUMP=${1:-$(ls -t "$HOME"/MuzMesh/backups/*.dump | head -1)}
BACK=${2:-}
BACKEND=${BACKEND:-$(cd "$(dirname "$0")/../../workspace/backend" && pwd)}
T=$(mktemp -d /tmp/mm-restore.XXXXXX); PORT=55432
cleanup() { "$PGB/pg_ctl" -D "$T/data" stop >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
q() { "$PGB/psql" -h "$T" -p $PORT -U muzmesh -d restored -Atc "$1"; }
"$PGB/initdb" -D "$T/data" -U muzmesh --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$T/data" -o "-p $PORT -k $T" -l "$T/log" start >/dev/null; sleep 2
"$PGB/createdb" -h "$T" -p $PORT -U muzmesh restored
start=$(date +%s)
"$PGB/pg_restore" -h "$T" -p $PORT -U muzmesh -d restored --no-owner "$DUMP" 2>"$T/err" || true
echo "backup     $(basename "$DUMP")  restored in $(( $(date +%s) - start ))s, errors: $(grep -c ERROR "$T/err" || true)"
echo "revision   $(q 'select version_num from alembic_version')"
for t in workspaces events files routines; do echo "$t $(q "select count(*) from $t")"; done
URL="postgresql://muzmesh@/restored?host=$T&port=$PORT"
alembic() { (cd "$BACKEND" && PYTHONPATH=. DATABASE_URL="$URL" .venv/bin/alembic "$@" 2>&1 | grep -E "Running|Error" || true); }
alembic upgrade head; echo "upgraded   $(q 'select version_num from alembic_version')"
if [[ -n "$BACK" ]]; then
  alembic downgrade "$BACK"; echo "rolled back $(q 'select version_num from alembic_version')"
  alembic upgrade head; echo "re-upgraded $(q 'select version_num from alembic_version')"
fi
echo "events after: $(q 'select count(*) from events')"
