#!/usr/bin/env bash
# Apply fix 1 (plan list visibility) and fix 2 (SMS allowance) on the live API.
# Run from this host as root:  bash backend-patches/plans-billing/apply.sh
# Every step is its own ssh; the script stops at the first failure.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
R=mcm-api-new                                  # never the IP - fail2ban bans it
D=/var/www/prod/default-api
S=/root/patches-staged/plans-billing-15sep

echo "== 0. stage the files on 104"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/patch_plan_list_visibility.py" "$HERE/patch_sms_allowance.py" \
       "$HERE/company-free-sms.sql" "$HERE/SmsAllowanceHelper.js" "$R:$S/"

echo "== 1. schema: companies.free_sms / free_mms (guarded, runs twice safely)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && mysql -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" < $S/company-free-sms.sql"

echo "== 2. dist patch: plan list visibility"
ssh "$R" "python3 $S/patch_plan_list_visibility.py $D/dist"

echo "== 3. dist patch: SMS allowance (4 files)"
ssh "$R" "python3 $S/patch_sms_allowance.py $D/dist $S/SmsAllowanceHelper.js"

echo "== 4. syntax check every touched file"
ssh "$R" "cd $D && for f in dist/controllers/PlanController.js dist/controllers/SmsController.js dist/helpers/CommonHelper.js dist/models/Company.js dist/helpers/SmsAllowanceHelper.js; do node --check \$f && echo \"ok \$f\"; done"

echo "== 5. reload (zero-downtime cluster reload)"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 4 && pm2 list | grep -E 'default-api' "

echo "== 6. verify: the public list now shows only plans for sale"
curl -s --max-time 20 https://api2.mycountrymobile.com/api/plan/list \
  -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' -A 'Mozilla/5.0' \
  | python3 -c "import sys,json; r=json.load(sys.stdin)['data']['result']['rows']; h=[p['plan_name'] for p in r if int(p.get('show_on_pricing') or 0)==0]; print(len(r),'rows returned to the public;', 'hidden rows leaked:' , h or 'none')"
echo "== done. Rollback: on 104, the .bak-plan-list-visibility-* and .bak-plan-sms-allowance-* files beside each patched file, then pm2 reload default-api."
