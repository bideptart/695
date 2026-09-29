#!/usr/bin/env bash
# Apply support-line-sales-led on the live API.
#
#   bash backend-patches/support-line-sales-led/apply.sh            # read-only preflight (default)
#   bash backend-patches/support-line-sales-led/apply.sh --apply    # preflight, then apply
#
# Order is the whole point: the schema change runs BEFORE the dist patch. The
# dist patch makes sales_led a model attribute, and a model attribute with no
# column behind it breaks every plan query on the site.
#
# Existing companies are untouched: the SQL only adds - one ENUM value at the
# end of the list, one column defaulting to 0 - and step 2 proves no existing
# plan row changed by fingerprinting every (uuid, product_line) before and after.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK_ONLY=0; [ "${1:-}" = "--check" ] && CHECK_ONLY=1
API_HOST=${MCM_API_HOST:-mcm-backend-new}  # moved from 104.194.8.181 (mcm-api-new) to 104.131.68.96 on 2026-09-25
API_DIR=/var/www/prod/default-api
STAGE=/root/patches-staged/support-line-sales-led
SQL() { ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && mysql -N -B -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" -e \"$1\""; }
FINGERPRINT="SELECT CONCAT(COUNT(*), ' plans, fingerprint ', MD5(GROUP_CONCAT(CONCAT(uuid, ':', product_line) ORDER BY uuid))) FROM plans"
MARKERS="renewal-honours-snapshot own-plan-bypasses-status captcha-legacy-row-hotfix addon-list-accepts-limit"
count_markers() { ssh "$API_HOST" "cd $API_DIR/dist && n=0; for m in $MARKERS; do c=\$(grep -rl \"\$m\" . --include=*.js 2>/dev/null | grep -vc '\.bak'); [ \"\$c\" -gt 0 ] && n=\$((n+1)); done; echo \$n"; }

echo "== 0a. stage on $API_HOST (writes only to $STAGE)"
ssh "$API_HOST" "mkdir -p $STAGE"
scp -q "$HERE/patch_default_api_support_line.py" "$HERE/support-line-sales-led.sql" "$HERE/support-line-sales-led.down.sql" "$API_HOST:$STAGE/"

echo "== 0b. preflight"
ssh "$API_HOST" "python3 $STAGE/patch_default_api_support_line.py $API_DIR/dist --check"
COL=$(SQL "SELECT CONCAT(COLUMN_TYPE,'|',IS_NULLABLE,'|',IFNULL(COLUMN_DEFAULT,'NULL')) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plans' AND COLUMN_NAME='product_line'")
echo "   plans.product_line is: $COL"
case "$COL" in
  "enum('BUSINESS','SUPPORT','SELL','AI')|NO|BUSINESS") echo "   matches the definition this patch extends";;
  "enum('BUSINESS','SUPPORT','SELL','AI','CX')|NO|BUSINESS") echo "   CX already present";;
  *) echo "STOP: plans.product_line is not what this patch expects - not modifying a column I do not recognise"; exit 1;;
esac
echo "   plans.sales_led present: $(SQL "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plans' AND COLUMN_NAME='sales_led'")"
echo "   plans by line: $(SQL "SELECT GROUP_CONCAT(CONCAT(product_line,'=',n) ORDER BY product_line) FROM (SELECT product_line, COUNT(*) n FROM plans GROUP BY product_line) t")"
BEFORE=$(SQL "$FINGERPRINT"); echo "   before: $BEFORE"
MARK_BEFORE=$(count_markers); echo "   live backend patches present: $MARK_BEFORE of 4"

if [ "$CHECK_ONLY" = "1" ]; then echo "== --check: preflight only, nothing was written. Re-run with --apply."; exit 0; fi

echo "== 1. schema (guarded, additive)"
ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && mysql -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" < $STAGE/support-line-sales-led.sql"

echo "== 2. verify the schema, and that no existing plan row changed"
COL=$(SQL "SELECT CONCAT(COLUMN_TYPE,'|',IS_NULLABLE,'|',IFNULL(COLUMN_DEFAULT,'NULL')) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plans' AND COLUMN_NAME='product_line'")
SL=$(SQL "SELECT CONCAT(COLUMN_TYPE,'|',IS_NULLABLE,'|',IFNULL(COLUMN_DEFAULT,'NULL')) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plans' AND COLUMN_NAME='sales_led'")
echo "   product_line: $COL"; echo "   sales_led:    $SL"
[ "$COL" = "enum('BUSINESS','SUPPORT','SELL','AI','CX')|NO|BUSINESS" ] || { echo "FAIL: product_line not as expected"; exit 1; }
case "$SL" in tinyint*"|NO|0") ;; *) echo "FAIL: sales_led not as expected"; exit 1;; esac
AFTER=$(SQL "$FINGERPRINT"); echo "   after:  $AFTER"
[ "$AFTER" = "$BEFORE" ] || { echo "FAIL: existing plan rows changed - roll back with support-line-sales-led.down.sql"; exit 1; }
echo "   existing plans: identical"

echo "== 3. dist patch (backs up what it touches)"
ssh "$API_HOST" "python3 $STAGE/patch_default_api_support_line.py $API_DIR/dist"
ssh "$API_HOST" "cd $API_DIR && for f in dist/models/Plan.js dist/controllers/Admin/PlansController.js; do node --check \$f || exit 1; echo \"   syntax ok \$f\"; done"

echo "== 4. reload"
ssh "$API_HOST" "pm2 reload default-api --update-env >/dev/null && sleep 5 && pm2 jlist | python3 -c \"import sys,json; a=[x for x in json.load(sys.stdin) if x['name']=='default-api'][0]; print('   default-api', a['pm2_env']['status'], 'pid', a['pid'])\""

echo "== 5. verify: other live patches intact, public list answers and carries sales_led"
MARK_AFTER=$(count_markers); echo "   live backend patches: $MARK_BEFORE before, $MARK_AFTER after"
[ "$MARK_AFTER" -ge "$MARK_BEFORE" ] || { echo "FAIL: a live patch was lost"; exit 1; }
body=$(mktemp)
curl -s --max-time 20 "https://api2.mycountrymobile.com/api/plan/list" -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' \
  -H 'User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36' -o "$body" -w "   plan/list: %{http_code}\n"
python3 - "$body" <<'PYV'
import json, sys
rows = json.load(open(sys.argv[1]))["data"]["result"]["rows"]
missing = [r.get("plan_name") for r in rows if "sales_led" not in r]
nonzero = [r.get("plan_name") for r in rows if r.get("sales_led") not in (0, None)]
print("   rows:", len(rows), "| without sales_led:", missing or "none", "| sales_led not 0:", nonzero or "none")
sys.exit(1 if (missing or nonzero or not rows) else 0)
PYV
rm -f "$body"
echo "== done. Rollback: support-line-sales-led.down.sql, then restore the .bak-support-line-sales-led-* files and reload."
