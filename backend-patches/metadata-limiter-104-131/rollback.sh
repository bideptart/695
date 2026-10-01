#!/usr/bin/env bash
# Run ON the host.
set -euo pipefail
F=/var/www/prod/default-api/dist/routers/Admin/organisationRoute.js; B=$(ls -t $F.bak-metadata-limiter-* | head -1)
grep -q "13 Sep 2026: the strict 10-per-minute PER-ADDRESS limiter" $F || { echo "REFUSED: $F is not the patched file"; exit 1; }
cp -p "$B" "$F" && pm2 restart default-api >/dev/null && echo "restored $B"
