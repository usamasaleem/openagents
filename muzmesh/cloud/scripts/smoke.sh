#!/usr/bin/env bash
# Post-deploy check against a URL. Anonymous requests must be blocked (Access login 302/403) and never reach the app.
# With CF_ACCESS_CLIENT_ID/SECRET (a service token) it also proves the app answers behind the gate.
set -euo pipefail
url="${1:?usage: smoke.sh https://host}"; fail=0
for p in / /wsapi/health /v1/muzmesh/about; do
  code="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$url$p")"
  case "$code" in 302|401|403) echo "ok   anonymous $p -> $code";; *) echo "FAIL anonymous $p -> $code"; fail=1;; esac
done
if [ -n "${CF_ACCESS_CLIENT_ID:-}" ]; then
  for i in $(seq 1 30); do
    code="$(curl -s -o /dev/null -m 20 -w '%{http_code}' -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" "$url/wsapi/ready")"
    [ "$code" = 200 ] && break; sleep 10
  done
  [ "$code" = 200 ] && echo "ok   service token /wsapi/ready -> 200" || { echo "FAIL service token /wsapi/ready -> $code"; fail=1; }
fi
exit $fail
