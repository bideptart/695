#!/bin/bash
# Build the performance portal and publish it to https://performance.mycountrymobile.com
#
#   ./publish.sh          build, check, publish
#   ./publish.sh --check  build and check only; the live site is not touched
#
# The live site is plain files in /var/www/performance/dist, which this user owns,
# so publishing needs no root. Every API call goes to the shared unified
# backend (api2.mycountrymobile.com); that address is baked into the files
# at BUILD time from /home/performance/env/.env.production, not read while running.
set -euo pipefail
cd /home/performance/src

LIVE=/var/www/performance/dist
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1
say() { echo "[$(date '+%H:%M:%S')] $*"; }

[ -d node_modules ] || { say "installing dependencies (first run only)"; npm ci --no-audit --no-fund; }

say "building (takes a minute or two)"
rm -rf dist
PORTAL_ENV_DIR=/home/performance/env npx vite build > /tmp/performance-build.$$.log 2>&1 || {
  tail -30 /tmp/performance-build.$$.log; rm -f /tmp/performance-build.$$.log
  echo "BUILD FAILED - the live site was not touched"; exit 1; }
rm -f /tmp/performance-build.$$.log

# A build made without the right settings file silently talks to the wrong API
# and the page just spins forever. Refuse to publish that.
hosts=$(grep -rhoE "https://api[0-9a-z.-]*\.mycountrymobile\.com" dist/assets/*.js | sort -u)
echo "$hosts" | grep -qx "https://api2.mycountrymobile.com" || { echo "API host in the build is: $hosts - expected api2. NOT publishing."; exit 1; }
echo "$hosts" | grep -q "api-qa" && { echo "The build points at the QA API. NOT publishing."; exit 1; }
grep -rqs "performance" dist/assets/*.js || { echo "The build does not carry the performance scope. NOT publishing."; exit 1; }
[ -f dist/index.html ] || { echo "No index.html in the build. NOT publishing."; exit 1; }
say "checks passed (API: api2, scope: performance)"

[ "$CHECK_ONLY" = 1 ] && { say "--check: the live site was not touched"; exit 0; }

# Assets first, index.html last, so a browser never loads a page whose files
# are not there yet. Old hashed assets stay, so pages already open keep working.
rsync -a --exclude index.html dist/ "$LIVE"/
rsync -a dist/index.html "$LIVE"/index.html
say "published to $LIVE - live at https://performance.mycountrymobile.com"
