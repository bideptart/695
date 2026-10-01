#!/usr/bin/env bash
# AI agents are sales-only at sign-up (owner, 25 Sep 2026). Replaces SignupPlanGuard.js (md5-guarded).
#   bash backend-patches/signup-ai-sales-only-104-131/apply.sh            # preflight (default)
#   bash backend-patches/signup-ai-sales-only-104-131/apply.sh --apply    # replace, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; F=middlewares/SignupPlanGuard.js; S=/root/patches-staged/signup-ai-sales-only
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
WANT=$(cat "$HERE/files/expected-installed.md5"); NEW=$(md5sum "$HERE/files/$F" | cut -d' ' -f1)
post() { curl -s --max-time 25 -X POST "https://api2.mycountrymobile.com$1" -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -A "$UA" --data "$2" | head -c 140; echo; }
uuid_of() { curl -s --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list | python3 -c "import sys,json;print(next(p['uuid'] for p in json.load(sys.stdin)['data']['result']['rows'] if p['plan_name']=='$1'))"; }
AI=$(uuid_of "AI chat agent"); OPEN=$(uuid_of "Sell Essentials"); CO="AI Probe Co $(date +%s)"
probes() {
  echo "   details step, AI chat agent:      $(post /api/validator/account "{\"email\":\"ai-probe@example.invalid\",\"company_name\":\"$CO\",\"plan_uuid\":\"$AI\",\"phone\":\"+44 7400 123456\"}")"
  echo "   details step, Sell Essentials:    $(post /api/validator/account "{\"email\":\"ai-probe@example.invalid\",\"company_name\":\"$CO\",\"plan_uuid\":\"$OPEN\",\"phone\":\"+44 7400 123456\"}")"
}
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S/middlewares"; scp -q "$HERE/files/$F" "$R:$S/$F"; scp -q "$HERE/test_signup_plan_guard.cjs" "$R:$S/"
echo "== 1. preflight"
CUR=$(ssh "$R" "md5sum $D/dist/$F | cut -d' ' -f1"); echo "   installed md5 $CUR (want $WANT or already $NEW)"
[ "$CUR" = "$NEW" ] && { echo "   already installed"; exit 0; }
[ "$CUR" = "$WANT" ] || { echo "STOP: $F is not the measured file"; exit 1; }
ssh "$R" "cd $S && node test_signup_plan_guard.cjs $S/$F | tail -1"
echo "   before:"; probes
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. replace (backup kept)"; ssh "$R" "cd $D/dist && cp $F $F.bak-ai-sales-only-\$(date +%Y%m%d-%H%M%S) && cp $S/$F $F && node --check $F && echo '   syntax ok'"
echo "== 3. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 4. verify (after)"; probes
echo "== done. Roll back: cp dist/$F.bak-ai-sales-only-<stamp> dist/$F, pm2 reload default-api."
