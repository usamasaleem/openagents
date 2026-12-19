#!/bin/bash
# VM side, at boot. Does nothing unless the watcher says a failover is active.
set -euo pipefail
F="$HOME/failover"; cd "$HOME/muzmesh-workspace/muzmesh/cloud/vm"
. "$F/watcher.env"
mode=""
for i in $(seq 1 12); do
  mode=$(curl -fsS -m 10 -H @"$F/auth.header" "$WATCHER_URL/state" | python3 -c 'import sys,json;print(json.load(sys.stdin)["mode"])' || true)
  [[ "$mode" == aws ]] && break; sleep 10
done
[[ "$mode" == aws ]] || { echo "no failover (mode=$mode): staying off the tunnel"; docker compose stop tunnel; exit 0; }
if [[ ! -f "$F/dirty" ]]; then
  set -a; . "$F/offsite.env"; set +a
  export RCLONE_CONFIG_OFFSITE_TYPE=s3 RCLONE_CONFIG_OFFSITE_PROVIDER=Cloudflare RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
    RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" RCLONE_CONFIG_OFFSITE_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" \
    RCLONE_CONFIG_OFFSITE_NO_CHECK_BUCKET=true
  t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
  rclone copyto "offsite:$R2_BUCKET/${OFFSITE_PREFIX:-muzmesh-stable}/failover/latest.dump.age" "$t/db.age"
  age -d -i "$F/age.key" -o "$t/db" "$t/db.age"
  docker compose up -d postgres
  until docker compose exec -T postgres pg_isready -U muzmesh >/dev/null 2>&1; do sleep 2; done
  docker compose stop backend frontend
  docker compose exec -T postgres psql -U muzmesh -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS muzmesh WITH (FORCE)" -c "CREATE DATABASE muzmesh OWNER muzmesh"
  docker compose exec -T postgres pg_restore -U muzmesh -d muzmesh --no-owner --no-privileges --exit-on-error < "$t/db"
  touch "$F/dirty"
fi
docker compose up -d backend frontend edge
for i in $(seq 1 60); do docker compose exec -T edge wget -qO- http://backend:8000/health >/dev/null 2>&1 && break; sleep 5; done
docker compose exec -T edge wget -qO- http://backend:8000/health >/dev/null
docker compose up -d tunnel
echo "serving"
