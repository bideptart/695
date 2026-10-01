#!/usr/bin/env bash
# Enforce the Sell dialling tiers on the live API.
#
#   bash backend-patches/sell-dial-tiers/apply.sh            # read-only preflight (default)
#   bash backend-patches/sell-dial-tiers/apply.sh --apply    # patch, reload, verify
#
# Only plans on the SELL line that carry dialler flags are decided; every other company
# passes exactly as before. Escape hatch without a redeploy: DIAL_TIER_ENFORCE=report in
# default-api's .env, then pm2 reload default-api --update-env.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}  # moved from 104.194.8.181 (mcm-api-new) to 104.131.68.96 on 2026-09-25
D=/var/www/prod/default-api
S=/root/patches-staged/sell-dial-tiers
MARKERS="plan-entitlement-guard support-line-sales-led addon-list-accepts-limit renewal-honours-snapshot INBOX_ADMIN_V1"
count_markers() { ssh "$R" "cd $D/dist && n=0; for m in $MARKERS; do c=\$(grep -rl \"\$m\" . --include=*.js 2>/dev/null | grep -vc '\.bak'); [ \"\$c\" -gt 0 ] && n=\$((n+1)); done; echo \$n"; }

echo "== 0. stage on $R (writes only to $S)"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/DialTierGuard.js" "$HERE/patch_dial_tier_guard.py" "$HERE/test_dial_tier_guard.cjs" "$R:$S/"

echo "== 1. preflight"
ssh "$R" "cd $S && node test_dial_tier_guard.cjs | tail -1"
ssh "$R" "python3 $S/patch_dial_tier_guard.py $D/dist $S/DialTierGuard.js --check"
BEFORE=$(count_markers); echo "   other live patches present: $BEFORE of 5 (checked before and after)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }

echo "== 2. patch (backs up what it touches)"
ssh "$R" "python3 $S/patch_dial_tier_guard.py $D/dist $S/DialTierGuard.js"
ssh "$R" "cd $D && node --check dist/routers/campaignRoute.js && node --check dist/helpers/DialTierGuard.js && node -e 'require(\"./dist/routers/campaignRoute.js\")' >/dev/null 2>&1 && echo '   syntax ok, route module loads' || { echo 'FAIL: route does not load - restoring'; for f in dist/routers/campaignRoute.js; do b=\$(ls -t \$f.bak-sell-dial-tiers-* | head -1); cp \$b \$f; done; exit 1; }"

echo "== 3. reload"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 5 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status'], 'restarts', p['pm2_env']['restart_time']) for p in json.load(sys.stdin) if p['name']=='default-api']\""

echo "== 4. verify"
AFTER=$(count_markers); echo "   other live patches: $BEFORE before, $AFTER after"
[ "$AFTER" = "$BEFORE" ] || { echo "FAIL: a live patch marker went missing"; exit 1; }
for path in /api/campaign/upsert /api/campaign/list; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST "https://api2.mycountrymobile.com$path" -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' -H 'Content-Type: application/json' -A 'Mozilla/5.0' --data '{"dialMethod":"PREDICTIVE"}')
  echo "   POST $path without a login -> $code (must be 401, not 500)"
  [ "$code" = 401 ] || { echo "FAIL"; exit 1; }
done
echo "== done. Refusals are logged as 'dialTier: refused' in pm2 logs default-api."
echo "   Roll back: restore dist/routers/campaignRoute.js.bak-sell-dial-tiers-*, pm2 reload default-api."
