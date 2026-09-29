#!/usr/bin/env bash
# default-api get-meta-data limiter, from 215.  bash apply.sh (check)  |  bash apply.sh --apply
set -euo pipefail
HOST="${HOST:-mcm-backend-new}"; HERE="$(cd "$(dirname "$0")" && pwd)"
ST="/root/patches-staged/metadata-limiter-104-131/$(date -u +%Y%m%dT%H%M%SZ)"
on() { ssh -o BatchMode=yes "$HOST" "$@" < /dev/null; }
on "mkdir -p $ST"; scp -q -r "$HERE"/* "$HOST:$ST/"
on "cd $ST && python3 patch_metadata_limiter.py" || { echo "PREFLIGHT REFUSED"; exit 2; }
[ "${1:-}" = "--apply" ] || { echo "CHECK ONLY"; exit 0; }
on "cd $ST && python3 patch_metadata_limiter.py --apply && pm2 restart default-api >/dev/null && echo restarted default-api at \$(date -u +%H:%M:%SZ)"
probe() { on "for i in \$(seq 1 12); do c=\$(curl -s -m 6 -o /dev/null -w %{http_code} -X POST -H 'Content-Type: application/json' -H 'X-Forwarded-For: 198.51.100.61' -d '{\"domain\":\"https://unified.mycountrymobile.com\"}' http://127.0.0.1:3000/api/admin/organisation/get-meta-data); done; echo \$c"; }
for i in $(seq 1 30); do sleep 2; c=$(probe || true); [ "$c" = "200" ] && { echo "verify: get-meta-data answers 200 on the 12th call in a row (was 429 after 10)"; exit 0; }; done
echo "!! verify failed ($c) — restoring"; on "bash $ST/rollback.sh"; exit 3
