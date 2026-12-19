#!/bin/zsh
# Bring the data written on AWS back to the Mac, then make the Mac primary again and stop the VM.
set -eo pipefail
M="$HOME/MuzMesh"; D="$M/failover"; . "$D/watcher.env"
I=i-03a13e6fe15ceae58; V='cd ~/muzmesh-workspace/muzmesh/cloud/vm &&'
PLIST="$HOME/Library/LaunchAgents/com.muzmesh.stable.tunnel.plist"
call() { curl -fsS -m 15 -X "$1" -H @"$D/auth.header" "$WATCHER_URL$2"; }
[[ "$(call GET /state)" == *'"mode":"aws"'* ]] || { echo "no failover is active; nothing to do"; exit 0; }
echo "The site is offline for about a minute while data moves back. The Mac database is kept under a new name."
[[ "$1" == -y ]] || { read -q "?Continue? (y/n) " || exit 1; echo; }
IP=$(aws ec2 describe-instances --instance-ids $I --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
S=(ssh -i "$HOME/.ssh/muzmesh_aws.pem" -o StrictHostKeyChecking=accept-new ubuntu@$IP)
$S "test -f ~/failover/dirty" || { echo "the VM never loaded data; check 'journalctl -u muzmesh-failover' on it"; exit 1; }
$S "$V docker compose stop tunnel backend"
ts=$(date +%Y%m%d-%H%M%S); dump="$M/backups/from-aws-$ts.dump"; (umask 077; $S "$V docker compose exec -T postgres pg_dump -U muzmesh -Fc muzmesh" > "$dump")
/opt/homebrew/bin/pg_restore -l "$dump" >/dev/null
muzmesh stop backend
URL=$(grep -m1 '^DATABASE_URL=' "$M/stable/env" | cut -d= -f2-); ADMIN="${URL%/*}/postgres"
psql "$ADMIN" -v ON_ERROR_STOP=1 -c "ALTER DATABASE muzmesh_stable RENAME TO muzmesh_before_return_${ts//-/_}" -c "CREATE DATABASE muzmesh_stable"
if ! /opt/homebrew/bin/pg_restore -d "$URL" --no-owner --no-privileges --exit-on-error "$dump"; then
  psql "$ADMIN" -c "DROP DATABASE muzmesh_stable" -c "ALTER DATABASE muzmesh_before_return_${ts//-/_} RENAME TO muzmesh_stable"
  echo "restore failed: the Mac database is unchanged and AWS still holds the data"; $S "$V docker compose up -d backend tunnel"; muzmesh start backend; exit 1
fi
muzmesh start backend
for i in {1..30}; do curl -fsS -m 3 http://127.0.0.1:8480/wsapi/health >/dev/null 2>&1 && break; sleep 2; done
$S "rm -f ~/failover/dirty"
call POST /reset >/dev/null
launchctl bootstrap "gui/$UID" "$PLIST" 2>/dev/null || true; rm -f "$D/yielded" "$D/last-push"
aws ec2 stop-instances --instance-ids $I >/dev/null
echo "done: the Mac is primary again and the VM is stopping"
