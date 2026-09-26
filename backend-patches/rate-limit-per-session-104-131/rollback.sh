#!/usr/bin/env bash
# Run ON the host. Restores the newest pre-patch RateLimit.js and restarts default-api.
set -euo pipefail
F=/var/www/prod/default-api/dist/middlewares/RateLimit.js
B=$(ls -t $F.bak-ratelimit-session-* | head -1)
grep -q "const signedSession = " $F || { echo "REFUSED: $F is not the patched file — not overwriting"; exit 1; }
cp -p "$B" "$F" && pm2 restart default-api >/dev/null && echo "restored $B, restarted default-api"
