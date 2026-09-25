#!/usr/bin/env bash
# Sign-up validations in order, with no external dependency: local phone check + plan eligibility.
#   bash backend-patches/signup-phone-check-104-131/apply.sh            # preflight (default)
#   bash backend-patches/signup-phone-check-104-131/apply.sh --apply    # patch, check, reload, verify
# Every probe uses an @example.invalid address that never received a code, so none can create an
# account: the email proof in the handler refuses it even when every guard passes.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/signup-validations-live
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
post() { curl -s --max-time 25 -X POST "https://api2.mycountrymobile.com$1" -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -A "$UA" --data "$2" | head -c 150; echo; }
uuid_of() { curl -s --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list | python3 -c "import sys,json;print(next(p['uuid'] for p in json.load(sys.stdin)['data']['result']['rows'] if p['plan_name']=='$1'))"; }
OPEN=$(uuid_of "Sell Essentials"); LED=$(uuid_of "Sell Advanced"); CO="Probe Co $(date +%s)"
probes() {
  echo "   details step, open plan + UK mobile:     $(post /api/validator/account "{\"email\":\"probe-$1@example.invalid\",\"company_name\":\"$CO\",\"plan_uuid\":\"$OPEN\",\"phone\":\"+44 7400 123456\"}")"
  echo "   details step, sales-led plan:            $(post /api/validator/account "{\"email\":\"probe-$1@example.invalid\",\"company_name\":\"$CO\",\"plan_uuid\":\"$LED\",\"phone\":\"+44 7400 123456\"}")"
  echo "   /signup, landline:                       $(post /api/signup "{\"email\":\"probe-$1@example.invalid\",\"phone\":\"+44 20 7946 0958\",\"plan_uuid\":\"$OPEN\"}")"
  echo "   /signup, mobile + sales-led plan:        $(post /api/signup "{\"email\":\"probe-$1@example.invalid\",\"phone\":\"+44 7400 123456\",\"plan_uuid\":\"$LED\"}")"
  echo "   /signup, mobile + open plan, no code:    $(post /api/signup "{\"email\":\"probe-$1@example.invalid\",\"phone\":\"+44 7400 123456\",\"plan_uuid\":\"$OPEN\"}")"
}
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -qr "$HERE/patch_signup_validations.py" "$HERE/files" "$HERE/test_signup_phone_check.cjs" "$HERE/test_signup_plan_guard.cjs" "$R:$S/"
echo "== 1. preflight"; ssh "$R" "python3 $S/patch_signup_validations.py $D/dist $S/files --check"
ssh "$R" "cd $S && NODE_PATH=$D/node_modules node test_signup_phone_check.cjs files/middlewares/SignupIdentityValidationGuard.js 2>/dev/null | tail -1; node test_signup_plan_guard.cjs files/middlewares/SignupPlanGuard.js | tail -1"
echo "   before:"; probes before
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_signup_validations.py $D/dist $S/files && cd $D && for f in middlewares/SignupIdentityValidationGuard.js middlewares/SignupPlanGuard.js routers/authRoute.js routers/validatorRoute.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'"
echo "== 3. chains as they load (no request made)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node -e '
const show=(f,paths)=>{const r=require(\"$D/dist/\"+f);const router=r.default||r;for(const l of router.stack||[]) if(l.route&&paths.includes(l.route.path)) console.log(\"   \"+l.route.path+\": \"+l.route.stack.map(s=>s.name||\"anonymous\").join(\" > \"));};
show(\"routers/authRoute.js\",[\"/signup\",\"/signup-on-trial\"]); show(\"routers/validatorRoute.js\",[\"/account\"]); setTimeout(()=>process.exit(0),300);' 2>/dev/null" | tee /tmp/signup-validations-chains.txt
[ "$(grep -c 'signupIdentityValidationGuard > signupPlanGuard' /tmp/signup-validations-chains.txt)" = 2 ] && grep -q 'signupIdentityValidationGuardOptional > signupPlanGuardOptional' /tmp/signup-validations-chains.txt \
  || { echo "FAIL: chains not as intended - restoring"; ssh "$R" "cd $D/dist && for f in middlewares/SignupIdentityValidationGuard.js routers/authRoute.js routers/validatorRoute.js; do b=\$(ls -t \$f.bak-signup-validations-* 2>/dev/null | head -1); [ -n \"\$b\" ] && cp \$b \$f; done; rm -f middlewares/SignupPlanGuard.js"; exit 1; }
echo "== 4. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify (after)"; probes after
echo "   email-first step: $(post /api/validator/account '{"email":"verify@example.invalid"}' | head -c 45)   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)"
echo "== done. Roll back: restore dist/**/*.bak-signup-validations-<stamp>, delete dist/middlewares/SignupPlanGuard.js, pm2 reload default-api."
