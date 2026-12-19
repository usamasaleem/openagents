#!/bin/zsh
# Encrypt the live database and overwrite one object in R2. The VM restores it when it takes over.
set -eo pipefail
M="$HOME/MuzMesh"; set -a; . "$M/offsite.env"; . "$M/failover/watcher.env"; set +a
export RCLONE_CONFIG_OFFSITE_TYPE=s3 RCLONE_CONFIG_OFFSITE_PROVIDER=Cloudflare RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
  RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" RCLONE_CONFIG_OFFSITE_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" \
  RCLONE_CONFIG_OFFSITE_NO_CHECK_BUCKET=true RCLONE_LOG_LEVEL=ERROR
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
URL=$(grep -m1 '^DATABASE_URL=' "$M/stable/env" | cut -d= -f2-)
/opt/homebrew/bin/pg_dump -Fc -d "$URL" -f "$t/db"
/opt/homebrew/bin/age -r "$FAILOVER_RECIPIENT" -o "$t/db.age" "$t/db"
/opt/homebrew/bin/rclone copyto --s3-no-check-bucket "$t/db.age" "offsite:$R2_BUCKET/${OFFSITE_PREFIX:-muzmesh-stable}/failover/latest.dump.age"
