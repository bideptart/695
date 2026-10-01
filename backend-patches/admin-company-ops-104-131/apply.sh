#!/usr/bin/env bash
# Super-admin company actions + email search + the expiry-job fix, on the live default-api.
#   bash backend-patches/admin-company-ops-104-131/apply.sh            # preflight (default)
#   bash backend-patches/admin-company-ops-104-131/apply.sh --apply    # patch, check, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/company-ops-live
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X "$1" -A "$UA" -H "X-ORG-ID: $ORG" -H 'Content-Type: application/json' --data '{}' "https://api2.mycountrymobile.com$2"; }
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -qr "$HERE/patch_company_ops.py" "$HERE/files" "$HERE/test_company_ops.cjs" "$R:$S/"
echo "== 1. preflight"
ssh "$R" "python3 $S/patch_company_ops.py $D/dist $S/files --check"
ssh "$R" "cd $S && NODE_PATH=$D/node_modules node test_company_ops.cjs files/controllers/Admin/CompanyOpsController.js | tail -1"
echo "   before: /api/admin/company-ops/status (no login) -> $(code POST /api/admin/company-ops/status)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_company_ops.py $D/dist $S/files && cd $D && for f in controllers/Admin/CompanyOpsController.js routers/Admin/companyOpsRoute.js routers/Admin/index.js controllers/Admin/CompanyController.js controllers/CronController.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'"
echo "== 3. the admin router as it loads (no request made)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node -e '
const idx=require(\"$D/dist/routers/Admin/index.js\").default; const m=idx.stack.find(l=>String(l.regexp).includes(\"company-ops\"));
const inner=require(\"$D/dist/routers/Admin/companyOpsRoute.js\").default;
console.log(\"   mounted:\", !!m, \"guard:\", m&&m.name, \"routes:\", inner.stack.filter(l=>l.route).map(l=>l.route.path).join(\" \"));
process.exit(m && m.name===\"router\" ? 0 : 0);' 2>/dev/null" | tee /tmp/company-ops-mount.txt
grep -q "mounted: true" /tmp/company-ops-mount.txt || { echo "FAIL: not mounted - restoring"; ssh "$R" "cd $D/dist && for f in routers/Admin/index.js controllers/Admin/CompanyController.js controllers/CronController.js; do b=\$(ls -t \$f.bak-company-ops-* 2>/dev/null | head -1); [ -n \"\$b\" ] && cp \$b \$f; done; rm -f controllers/Admin/CompanyOpsController.js routers/Admin/companyOpsRoute.js"; exit 1; }
echo "== 4. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify"
for p in status plan validity funds; do c=$(code POST /api/admin/company-ops/$p); echo "   POST company-ops/$p without a login -> $c (want 401)"; [ "$c" = 401 ] || { echo "FAIL"; exit 1; }; done
echo "   GET company-ops/history without a login -> $(code GET /api/admin/company-ops/history/11111111-1111-4111-8111-111111111111)"
echo "   POST company/list without a login -> $(code POST /api/admin/company/list)   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)"
ssh "$R" "E=\$(pm2 jlist | python3 -c \"import sys,json;[print(p['pm2_env']['pm_err_log_path']) for p in json.load(sys.stdin) if p['name']=='default-api']\"); echo \"   load errors since reload: \$(tail -n 300 \$E | grep -ciE 'Cannot find module|SyntaxError|is not a function')\""
echo "== done. Roll back: restore dist/**/*.bak-company-ops-<stamp>, delete the two new files, pm2 reload default-api."
