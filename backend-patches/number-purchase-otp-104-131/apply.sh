#!/usr/bin/env bash
# Super-admin "Buy numbers" with an emailed approval code, on the live default-api.
#   bash backend-patches/number-purchase-otp-104-131/apply.sh            # preflight (default)
#   bash backend-patches/number-purchase-otp-104-131/apply.sh --apply    # patch, check, reload, verify
# Tested beforehand against a throwaway MySQL (test_number_purchase.cjs, 35 checks). This script sends
# no email and buys nothing: the purchase step only queues until the DIDWW script is connected.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/number-purchase
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X "$1" -A "$UA" -H "X-ORG-ID: $ORG" -H 'Content-Type: application/json' --data '{}' "https://api2.mycountrymobile.com$2"; }
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -qr "$HERE/patch_number_purchase.py" "$HERE/files" "$R:$S/"
echo "== 1. preflight"
ssh "$R" "python3 $S/patch_number_purchase.py $D/dist $S/files --check"
echo "   before: POST /api/admin/number-purchase/request (no login) -> $(code POST /api/admin/number-purchase/request) (404 = not mounted yet)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
restore() { ssh "$R" "cd $D/dist && b=\$(ls -t routers/Admin/index.js.bak-number-purchase-otp-104-131-* | head -1) && cp \$b routers/Admin/index.js && rm -f controllers/Admin/NumberPurchaseController.js helpers/NumberPurchaseExecutor.js routers/Admin/numberPurchaseRoute.js && echo '   restored'"; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_number_purchase.py $D/dist $S/files && cd $D && for f in controllers/Admin/NumberPurchaseController.js helpers/NumberPurchaseExecutor.js routers/Admin/numberPurchaseRoute.js routers/Admin/index.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'" || { echo "FAIL - restoring"; restore; exit 1; }
echo "== 3. the admin router as it loads (no request made; the app reads .env itself)"
if ! ssh "$R" "cd $D && timeout 60 node -e '
const idx=require(\"$D/dist/routers/Admin/index.js\").default; const m=idx.stack.find(l=>String(l.regexp).includes(\"number-purchase\"));
const r=require(\"$D/dist/routers/Admin/numberPurchaseRoute.js\").default;
const first=r.stack[0]; const routes=r.stack.filter(l=>l.route).map(l=>Object.keys(l.route.methods)[0].toUpperCase()+\" \"+l.route.path);
const guardFirst=!first.route && first.name===\"superAdminOnly\";
console.log(\"   mounted:\", !!m, \" super-admin guard first:\", guardFirst, \" routes:\", routes.join(\", \"));
process.exit(m && guardFirst && routes.length===5 ? 0 : 1);' 2>/dev/null"; then echo "FAIL - restoring"; restore; exit 1; fi
echo "== 4. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify"
for p in "POST /api/admin/number-purchase/request" "POST /api/admin/number-purchase/verify" "POST /api/admin/number-purchase/resend" "POST /api/admin/number-purchase/cancel" "GET /api/admin/number-purchase/list"; do
  c=$(code $p); echo "   $p without a login -> $c (want 401)"; [ "$c" = 401 ] || { echo "FAIL"; exit 1; }; done
ssh "$R" "E=\$(pm2 jlist | python3 -c \"import sys,json;[print(p['pm2_env']['pm_err_log_path']) for p in json.load(sys.stdin) if p['name']=='default-api']\"); echo \"   load errors since reload: \$(tail -n 300 \$E | grep -ciE 'Cannot find module|SyntaxError|is not a function')\""
echo "== done. Roll back: restore dist/routers/Admin/index.js.bak-number-purchase-otp-104-131-<stamp>, delete the three new files, pm2 reload default-api."
