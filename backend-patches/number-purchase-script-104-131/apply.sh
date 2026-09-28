#!/usr/bin/env bash
# Number buying through the stock script: quote -> emailed code -> purchase -> purchase record.
#   bash backend-patches/number-purchase-script-104-131/apply.sh            # preflight (default)
#   bash backend-patches/number-purchase-script-104-131/apply.sh --apply    # patch, migrate, check, reload, verify
# Nothing here contacts the carrier or buys anything. Tested beforehand on a throwaway MySQL with a fake
# carrier: test_stock_script.cjs (26), test_purchase_e2e.cjs (29), test_stock_lifecycle.cjs (10).
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/number-purchase-script
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X "$1" -A "$UA" -H "X-ORG-ID: $ORG" -H 'Content-Type: application/json' --data '{}' "https://api2.mycountrymobile.com$2"; }
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -qr "$HERE/patch_number_purchase_script.py" "$HERE/files" "$R:$S/"
echo "== 1. preflight"
ssh "$R" "python3 $S/patch_number_purchase_script.py $D/dist $S/files --check"
echo "   the API and the runner must read the same MySQL (the stock script always uses 127.0.0.1:3306):"
ssh "$R" "cd $D && timeout 60 node -e '
const C=require(\"$D/dist/models/Company\").default; const mysql=require(\"mysql2/promise\");
(async()=>{ const [[a]]=await C.sequelize.query(\"select @@server_uuid u, database() d\");
const c=await mysql.createConnection({host:\"127.0.0.1\",port:3306,user:process.env.DB_USER||process.env.DB_USERNAME,password:process.env.DB_PASSWORD||process.env.DB_PASS,database:process.env.DB_NAME||\"mycountrymobile_db\"});
const [[b]]=await c.query(\"select @@server_uuid u, database() d\"); await c.end();
const same=a.u===b.u&&a.d===b.d; console.log(\"   same server and database:\", same); process.exit(same?0:1); })().catch(e=>{console.log(\"   FAIL\",e.message);process.exit(1)});' 2>/dev/null" || { echo "STOP: the API and 127.0.0.1:3306 are different databases"; exit 1; }
echo "   before: GET /api/admin/number-purchase/options (no login) -> $(code GET /api/admin/number-purchase/options) (401: every admin route needs a login first)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
restore() { ssh "$R" "cd $D/dist && for f in controllers/Admin/NumberPurchaseController.js helpers/NumberPurchaseExecutor.js routers/Admin/numberPurchaseRoute.js helpers/DidStockLifecycle.js; do b=\$(ls -t \$f.bak-number-purchase-script-104-131-* 2>/dev/null | head -1); [ -n \"\$b\" ] && cp \$b \$f; done; rm -f helpers/NumberPurchaseRules.js helpers/NumberPurchaseSchema.js helpers/NumberPurchaseMail.js helpers/NumberPurchaseRunner.js; echo '   files restored (the installed /opt script and any created tables are left; both are inert without these files)'"; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_number_purchase_script.py $D/dist $S/files && cd $D && for f in controllers/Admin/NumberPurchaseController.js routers/Admin/numberPurchaseRoute.js helpers/NumberPurchaseExecutor.js helpers/NumberPurchaseRules.js helpers/NumberPurchaseSchema.js helpers/NumberPurchaseMail.js helpers/NumberPurchaseRunner.js helpers/DidStockLifecycle.js; do node --check dist/\$f || exit 1; done && node --check /opt/did-inventory/stock-inventory.js && echo '   syntax ok'" || { echo "FAIL - restoring"; restore; exit 1; }
echo "== 3. checks (no request made, nothing bought)"
if ! ssh "$R" "cd $D && timeout 90 node -e '
const fs=require(\"fs\"), crypto=require(\"crypto\");
const pin=fs.readFileSync(\"$D/dist/helpers/NumberPurchaseRunner.js\",\"utf8\").match(/SCRIPT_SHA256 = \"([0-9a-f]{64})\"/)[1];
const sha=crypto.createHash(\"sha256\").update(fs.readFileSync(\"/opt/did-inventory/stock-inventory.js\")).digest(\"hex\");
console.log(\"   installed script matches the runner pin:\", pin===sha, sha.slice(0,16));
const r=require(\"$D/dist/routers/Admin/numberPurchaseRoute.js\").default; const first=r.stack[0];
const routes=r.stack.filter(l=>l.route).map(l=>Object.keys(l.route.methods)[0].toUpperCase()+\" \"+l.route.path);
console.log(\"   super-admin guard first:\", !first.route && first.name===\"superAdminOnly\", \" routes:\", routes.join(\", \"));
const idx=require(\"$D/dist/routers/Admin/index.js\").default; const m=idx.stack.some(l=>String(l.regexp).includes(\"number-purchase\"));
console.log(\"   mounted:\", m);
process.exit(pin===sha && m && routes.length===9 && first.name===\"superAdminOnly\" ? 0 : 1);' 2>/dev/null"; then echo "FAIL - restoring"; restore; exit 1; fi
echo "== 4. migrate (create tables and columns; add the append-only triggers if the DB user may)"
ssh "$R" "cd $D && timeout 90 node -e '
const C=require(\"$D/dist/models/Company\").default; const S=require(\"$D/dist/helpers/NumberPurchaseSchema\");
S.ensure(async (sql,p)=>(await C.sequelize.query(sql,{replacements:p}))[0]).then(r=>{console.log(\"   schema ready;\", r.message); process.exit(0)}).catch(e=>{console.log(\"   FAIL\", e.message); process.exit(1)});' 2>/dev/null" || { echo "FAIL - restoring files"; restore; exit 1; }
echo "== 5. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 6. verify"
for p in "GET /api/admin/number-purchase/options" "POST /api/admin/number-purchase/request" "GET /api/admin/number-purchase/status/11111111-1111-4111-8111-111111111111" "POST /api/admin/number-purchase/send-code" "POST /api/admin/number-purchase/verify" "GET /api/admin/number-purchase/list" "GET /api/admin/number-purchase/record/PUR-2026-000001" "GET /api/admin/did/inventory/levels"; do
  c=$(code $p); echo "   $p without a login -> $c (want 401)"; [ "$c" = 401 ] || { echo "FAIL"; exit 1; }; done
ssh "$R" "E=\$(pm2 jlist | python3 -c \"import sys,json;[print(p['pm2_env']['pm_err_log_path']) for p in json.load(sys.stdin) if p['name']=='default-api']\"); echo \"   load errors since reload: \$(tail -n 300 \$E | grep -ciE 'Cannot find module|SyntaxError|is not a function')\""
echo "== done. Roll back: restore the four dist/**/*.bak-number-purchase-script-104-131-<stamp>, delete the four new helpers, pm2 reload default-api."
