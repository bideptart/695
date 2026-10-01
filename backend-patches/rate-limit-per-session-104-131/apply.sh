#!/usr/bin/env bash
# Session-keyed AppRateLimit for default-api on the backend host, from 215.
#   bash apply.sh           CHECK ONLY (default): stage, run the patcher against the live file
#   bash apply.sh --apply   patch, restart default-api, verify; restores the backup if verify fails
set -euo pipefail
HOST="${HOST:-mcm-backend-new}"; HERE="$(cd "$(dirname "$0")" && pwd)"
ST="/root/patches-staged/rate-limit-per-session-104-131/$(date -u +%Y%m%dT%H%M%SZ)"
on() { ssh -o BatchMode=yes "$HOST" "$@" < /dev/null; }
on "mkdir -p $ST"; scp -q -r "$HERE"/* "$HOST:$ST/"
on "cd $ST && python3 patch_rate_limit.py" || { echo "PREFLIGHT REFUSED — nothing written"; exit 2; }
[ "${1:-}" = "--apply" ] || { echo "CHECK ONLY — re-run with --apply"; exit 0; }
on "cd $ST && python3 patch_rate_limit.py --apply && pm2 restart default-api >/dev/null && echo restarted default-api at \$(date -u +%H:%M:%SZ)"
for i in $(seq 1 30); do
  sleep 2
  L=$(on "curl -s -m 5 -o /dev/null -D - -X POST -H 'X-Forwarded-For: 198.51.100.44' http://127.0.0.1:3000/api/profile/self | tr -d '\r' | grep -i '^ratelimit-limit:' | awk '{print \$2}'" || true)
  if [ "$L" = "900" ]; then echo "verify: RateLimit-Limit 900 — live"; exit 0; fi
done
echo "!! verify failed (RateLimit-Limit='$L') — restoring the backup"
on "B=\$(ls -t /var/www/prod/default-api/dist/middlewares/RateLimit.js.bak-ratelimit-session-* | head -1); cp -p \$B /var/www/prod/default-api/dist/middlewares/RateLimit.js && pm2 restart default-api >/dev/null && echo restored \$B"
exit 3
