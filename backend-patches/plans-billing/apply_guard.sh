#!/usr/bin/env bash
# Install the plan entitlement guard on the live API - REPORT MODE (PLAN_ENFORCE unset).
#   bash apply_guard.sh
# It refuses nothing. It writes "planGuard: ..." log lines. Read them with guard_report.sh.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
R=mcm-api-new
D=/var/www/prod/default-api
S=/root/patches-staged/plans-billing-15sep

echo "== 0. stage"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/patch_plan_guard.py" "$HERE/PlanEntitlementGuard.js" "$R:$S/"

echo "== 1. confirm report mode (PLAN_ENFORCE must be unset or 'report')"
ssh "$R" "grep -E '^PLAN_ENFORCE=' $D/.env || echo 'PLAN_ENFORCE not set -> report mode'"

echo "== 2. dist patch (helper + auth middleware hook), backed up"
ssh "$R" "python3 $S/patch_plan_guard.py $D/dist $S/PlanEntitlementGuard.js"

echo "== 3. syntax"
ssh "$R" "cd $D && node --check dist/middlewares/AuthMiddleware.js && node --check dist/helpers/PlanEntitlementGuard.js && echo syntax-ok"

echo "== 4. reload"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 4 && pm2 list | grep -E 'default-api'"

echo "== 5. the API still answers (an unauthenticated call must still be a clean 401, not a 500)"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://api2.mycountrymobile.com/api/campaign/list -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' -A 'Mozilla/5.0')
echo "GET /api/campaign/list without a token -> $code"
echo "== done. In a few minutes: bash $HERE/guard_report.sh"
