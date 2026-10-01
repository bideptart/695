#!/usr/bin/env bash
# Run ON the host.
set -euo pipefail
F=/var/www/prod/default-api/dist/routers/campaignRoute.js; B=$(ls -t $F.bak-livesnapshot-* | head -1)
grep -q "mcm:campaign-live-snapshot:v1" $F || { echo "REFUSED: $F is not the patched file"; exit 1; }
cp -p "$B" "$F" && pm2 restart default-api >/dev/null && echo "restored $B"
