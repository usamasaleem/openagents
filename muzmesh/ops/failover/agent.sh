#!/bin/zsh
# Mac side, every 2 minutes: heartbeat, yield the tunnel during a failover, and push a snapshot every 15 minutes.
D="$HOME/MuzMesh/failover"; . "$D/watcher.env"
PLIST="$HOME/Library/LaunchAgents/com.muzmesh.stable.tunnel.plist"; SVC="gui/$UID/com.muzmesh.stable.tunnel"
call() { curl -fsS -m 15 -X "$1" -H @"$D/auth.header" "$WATCHER_URL$2"; }
log() { echo "$(date '+%F %T') $*"; }

mode=$(call GET /state | /usr/bin/python3 -c 'import sys,json;print(json.load(sys.stdin)["mode"])' 2>/dev/null)
if [[ "$mode" == aws ]]; then
  if launchctl print "$SVC" >/dev/null 2>&1; then
    launchctl bootout "$SVC" && touch "$D/yielded" && log "failover active: stopped the Mac tunnel. Run return.sh to come back."
  fi
  exit 0
fi
if [[ -n "$mode" && -f "$D/yielded" ]]; then
  launchctl bootstrap "gui/$UID" "$PLIST" 2>/dev/null; rm -f "$D/yielded"; log "tunnel restored"
fi
curl -fsS -m 10 http://127.0.0.1:8480/wsapi/health >/dev/null 2>&1 || { log "app unhealthy: no heartbeat"; exit 0; }
launchctl print "$SVC" >/dev/null 2>&1 || { log "tunnel off: no heartbeat"; exit 0; }
call POST /heartbeat >/dev/null || log "heartbeat failed"
if [[ ! -f "$D/last-push" || -n "$(find "$D/last-push" -mmin +14)" ]]; then
  "$D/push.sh" && touch "$D/last-push" || log "snapshot push failed"
fi
