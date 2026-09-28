#!/bin/bash
# Build the pbx portal and publish it to https://pbx.mycountrymobile.com
#
#   ./publish.sh          build, check, publish
#   ./publish.sh --check  build and check only; the live site is not touched
#
# The live site is plain files in /var/www/pbx/dist, which this user owns,
# so publishing needs no root. Every API call goes to the shared unified
# backend (api2.mycountrymobile.com); that address is baked into the files
# at BUILD time from /home/pbx/env/.env.production, not read while running.
set -euo pipefail
cd /home/pbx/src

LIVE=/var/www/pbx/dist
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1
say() { echo "[$(date '+%H:%M:%S')] $*"; }

[ -d node_modules ] || { say "installing dependencies (first run only)"; npm ci --no-audit --no-fund; }

say "building (takes a minute or two)"
rm -rf dist
PORTAL_ENV_DIR=/home/pbx/env npx vite build > /tmp/pbx-build.$$.log 2>&1 || {
  tail -30 /tmp/pbx-build.$$.log; rm -f /tmp/pbx-build.$$.log
  echo "BUILD FAILED - the live site was not touched"; exit 1; }
rm -f /tmp/pbx-build.$$.log

# A build made without the right settings file silently talks to the wrong API
# and the page just spins forever. Refuse to publish that.
hosts=$(grep -rhoE "https://api[0-9a-z.-]*\.mycountrymobile\.com" dist/assets/*.js | sort -u)
echo "$hosts" | grep -qx "https://api2.mycountrymobile.com" || { echo "API host in the build is: $hosts - expected api2. NOT publishing."; exit 1; }
echo "$hosts" | grep -q "api-qa" && { echo "The build points at the QA API. NOT publishing."; exit 1; }
grep -rqs "pbx" dist/assets/*.js || { echo "The build does not carry the pbx scope. NOT publishing."; exit 1; }
[ -f dist/index.html ] || { echo "No index.html in the build. NOT publishing."; exit 1; }
say "checks passed (API: api2, scope: pbx)"

[ "$CHECK_ONLY" = 1 ] && { say "--check: the live site was not touched"; exit 0; }

# Assets first, index.html last, so a browser never loads a page whose files
# are not there yet. Old hashed assets stay, so pages already open keep working.
rsync -a --exclude index.html dist/ "$LIVE"/
rsync -a dist/index.html "$LIVE"/index.html
say "published to $LIVE - live at https://pbx.mycountrymobile.com"
