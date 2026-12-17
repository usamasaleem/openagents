#!/usr/bin/env bash
# Encrypted Postgres backup to a private R2 bucket. Used by CI before every migration and by the nightly job.
# Needs: DATABASE_URL, AGE_RECIPIENT (public key), R2_BUCKET, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.
# For a dry run set BACKUP_LOCAL_DIR instead of the R2_* variables.
set -euo pipefail
tag="${1:-nightly}"; ts="$(date -u +%Y%m%d-%H%M%S)"; name="muzmesh-cloud-${tag}-${ts}.dump.age"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" | age -r "$AGE_RECIPIENT" > "$tmp/$name"
[ -s "$tmp/$name" ] || { echo "empty backup" >&2; exit 1; }
if [ -n "${BACKUP_LOCAL_DIR:-}" ]; then mkdir -p "$BACKUP_LOCAL_DIR"; cp "$tmp/$name" "$BACKUP_LOCAL_DIR/"; else
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
         RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" RCLONE_CONFIG_R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com" RCLONE_LOG_LEVEL=ERROR
  rclone copyto "$tmp/$name" "R2:${R2_BUCKET}/db/${name}"
fi
echo "backup ok: $name ($(wc -c < "$tmp/$name") bytes)"
