#!/usr/bin/env bash
# Number Stock: every number (assigned, free, expired, released), any country, on the live default-api.
#   bash backend-patches/did-stock-lifecycle-104-131/apply.sh            # preflight (default)
#   bash backend-patches/did-stock-lifecycle-104-131/apply.sh --apply    # patch, check, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/did-stock
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" "https://api2.mycountrymobile.com$1"; }
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S/helpers && ln -s $D/dist/models $S/models"
scp -q "$HERE/files/helpers/DidStockLifecycle.js" "$R:$S/helpers/"; scp -qr "$HERE/patch_did_stock.py" "$HERE/files" "$HERE/test_did_stock.cjs" "$R:$S/"
echo "== 1. preflight"
ssh "$R" "python3 $S/patch_did_stock.py $D/dist $S/files --check"
ssh "$R" "cd $D && NODE_PATH=$D/node_modules node $S/test_did_stock.cjs $S/helpers/DidStockLifecycle.js $ORG 2>&1 | grep -v '^Executing' | tail -1"
echo "   before: GET /api/admin/did/inventory/levels (no login) -> $(code /api/admin/did/inventory/levels)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_did_stock.py $D/dist $S/files && cd $D && node --check dist/controllers/Admin/DidController.js && node --check dist/helpers/DidStockLifecycle.js && echo '   syntax ok'"
echo "== 3. the controller as it loads (no request made)"
# The app reads .env itself (dotenv, from this cwd); sourcing it through bash breaks on values such as <...>.
if ! ssh "$R" "cd $D && timeout 60 node -e '
const C=require(\"$D/dist/controllers/Admin/DidController.js\").default; const c=new C();
const ok=typeof c.getInventoryLevels===\"function\" && typeof c.getInventoryList===\"function\" && String(C.prototype.getInventoryList).includes(\"DidStockLifecycle\");
console.log(\"   controller loads, delegates:\", ok); process.exit(ok?0:1);' 2>/dev/null"; then
  echo "FAIL - restoring"; ssh "$R" "cd $D/dist && b=\$(ls -t controllers/Admin/DidController.js.bak-did-stock-lifecycle-104-131-* | head -1) && cp \$b controllers/Admin/DidController.js && rm -f helpers/DidStockLifecycle.js"; exit 1
fi
echo "== 4. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify"
for p in /api/admin/did/inventory/levels /api/admin/did/inventory/list; do c=$(code $p); echo "   GET $p without a login -> $c (want 401)"; [ "$c" = 401 ] || { echo "FAIL"; exit 1; }; done
ssh "$R" "cd $D && NODE_PATH=$D/node_modules node $S/test_did_stock.cjs $D/dist/helpers/DidStockLifecycle.js $ORG 2>&1 | grep -v '^Executing' | tail -1"
ssh "$R" "E=\$(pm2 jlist | python3 -c \"import sys,json;[print(p['pm2_env']['pm_err_log_path']) for p in json.load(sys.stdin) if p['name']=='default-api']\"); echo \"   load errors since reload: \$(tail -n 300 \$E | grep -ciE 'Cannot find module|SyntaxError|is not a function')\""
echo "== done. Roll back: cp dist/controllers/Admin/DidController.js.bak-did-stock-lifecycle-104-131-<stamp> back, rm dist/helpers/DidStockLifecycle.js, pm2 reload default-api."
