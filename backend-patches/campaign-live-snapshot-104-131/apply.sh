#!/usr/bin/env bash
# default-api /api/campaign/live/snapshot, from 215.  bash apply.sh (check)  |  bash apply.sh --apply
set -euo pipefail
HOST="${HOST:-mcm-backend-new}"; HERE="$(cd "$(dirname "$0")" && pwd)"
ST="/root/patches-staged/campaign-live-snapshot-104-131/$(date -u +%Y%m%dT%H%M%SZ)"
on() { ssh -o BatchMode=yes "$HOST" "$@" < /dev/null; }
on "mkdir -p $ST"; scp -q -r "$HERE"/* "$HOST:$ST/"
on "cd $ST && python3 patch_live_snapshot.py" || { echo "PREFLIGHT REFUSED"; exit 2; }
[ "${1:-}" = "--apply" ] || { echo "CHECK ONLY"; exit 0; }
on "cd $ST && python3 patch_live_snapshot.py --apply && pm2 restart default-api >/dev/null && echo restarted default-api at \$(date -u +%H:%M:%SZ)"
probe() { on "curl -s -m 6 -o /dev/null -w %{http_code} -X POST -H 'Authorization: Bearer a.b.c' -H 'X-Forwarded-For: 198.51.100.44' http://127.0.0.1:3000/api/campaign/live/snapshot"; }
for i in $(seq 1 30); do sleep 2; c=$(probe || true); [ "$c" = "401" ] && { echo "verify: /api/campaign/live/snapshot answers 401 (routed; was 404)"; exit 0; }; done
echo "!! verify failed ($c) — restoring"; on "bash $ST/rollback.sh"; exit 3
