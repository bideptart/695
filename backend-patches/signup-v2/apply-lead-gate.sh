#!/usr/bin/env bash
#
# Applies the email-first sign-up gate to default-api on the unified backend,
# restarts it, and PROVES the new code is the code that is running.
#
#   bash backend-patches/signup-v2/apply-lead-gate.sh            # report only, changes nothing
#   bash backend-patches/signup-v2/apply-lead-gate.sh --apply    # patch, test, restart, verify
#   MCM_LOCAL=1 bash .../apply-lead-gate.sh --apply              # run ON the API box itself
#
# Run from the web box (134.119.214.215), where the `mcm-api-new` alias lives in
# /root/.ssh/config - so this needs root there, or MCM_LOCAL=1 on 104.194.8.181.
#
# Report mode is not optional courtesy: the anchors in the .py were cut against an
# 11 Sep dist snapshot, and the source tree and that snapshot are already known to
# be different vintages. Report mode asks the LIVE files whether the anchors still
# exist, and says no rather than half-applying.
#
# Rollback: every touched file gets a sibling *.bak-signup-lead-gate-<stamp>. The
# last line of an --apply run prints the exact restore command.

set -uo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

# NOT the `mcm-api-new` alias. That Host block pins IdentityFile
# /root/.ssh/mcm_server_ro with IdentitiesOnly yes, which a non-root user cannot
# read, so the alias fails with "Permission denied (publickey,password)" and
# looks exactly like having no access at all. The bare host matches no Host
# block, falls back to the default identities in ~/.ssh, and connects.
HOST="${MCM_HOST:-root@104.194.8.181}"
DIST=/var/www/prod/default-api/dist
APPROOT=/var/www/prod/default-api
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1
LOCAL="${MCM_LOCAL:-0}"

# Every probe has to look like a browser and carry the org header: Cloudflare
# answers 1010 to a bare script UA, and the API wants X-ORG-ID.
API="${MCM_API:-https://api2.mycountrymobile.com}"
ORG="${MCM_ORG_ID:-a894b6f1-9b23-48e7-b3be-36297753d991}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'

sh_() { if [ "$LOCAL" = "1" ]; then bash -c "$1"; else ssh -o BatchMode=yes "$HOST" "$1"; fi; }
put_() { if [ "$LOCAL" = "1" ]; then cp "$1" "$2"; else scp -q "$1" "$HOST:$2"; fi; }

say() { echo; echo "== $* =="; }

# A body with an email and NOTHING else. Before the patch the guard refuses it
# (403 INVALID_PHONE_TYPE) because it has no mobile; after, the check answers.
# It writes nothing - /validator/account only reads - and the address is
# .invalid, so no mail and no account can result.
probe_email_only() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
    -X POST "$API/api/validator/account" \
    -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -H "User-Agent: $UA" \
    -d "{\"email\":\"leadgate-probe-$(date +%s)@example.invalid\"}" 2>/dev/null
}
# The strict guard must stay strict on the routes that create accounts: a
# landline on /signup has to keep being refused after the patch as before it.
probe_signup_landline() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
    -X POST "$API/api/signup" \
    -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -H "User-Agent: $UA" \
    -d '{"email":"leadgate-probe@example.invalid","phone":"+12125550100"}' 2>/dev/null
}

echo "target:   $HOST ($DIST)"
echo "mode:     $([ $APPLY = 1 ] && echo 'APPLY - will patch, restart and verify' || echo 'report only')"
echo "api:      $API"

say "0. reachable?"
if ! sh_ 'test -d '"$DIST" 2>/dev/null; then
  echo "   CANNOT REACH $HOST (or $DIST is missing)."
  echo "   Check 'ssh $HOST hostname' by hand. If you used the mcm-api-new alias,"
  echo "   use the bare host instead - the alias pins a root-only key and fails."
  exit 2
fi
sh_ "cd $APPROOT && echo '   dist present'; pm2 describe default-api >/dev/null 2>&1 && echo '   pm2 knows default-api' || echo '   WARNING: pm2 has no default-api'"

FAILED=0
say "1. how the live API behaves RIGHT NOW (the before half of the proof)"
BEFORE_EMAIL_ONLY=$(probe_email_only)
BEFORE_LANDLINE=$(probe_signup_landline)
echo "   POST /api/validator/account  {email only}      -> $BEFORE_EMAIL_ONLY   (403 = unpatched: the guard wants a mobile)"
echo "   POST /api/signup             {landline phone}  -> $BEFORE_LANDLINE   (403 expected, and must NOT change)"

say "2. do the anchors still exist in the LIVE dist?"
put_ "$HERE/patch_default_api_signup_lead_gate.py" /tmp/patch_lead_gate.py
if ! sh_ "python3 /tmp/patch_lead_gate.py $DIST --check"; then
  echo
  echo "   STOPPING. The compiled shape has moved since these anchors were cut."
  echo "   Re-cut them against the live file - do not loosen them to fit."
  exit 1
fi

if [ $APPLY = 0 ]; then
  echo
  echo "Nothing was changed. Re-run with --apply when you are ready."
  exit 0
fi

say "3. backing up and applying"
sh_ "python3 /tmp/patch_lead_gate.py $DIST" || { echo "   patch failed - nothing restarted"; exit 1; }

say "4. does the patched JavaScript still parse?"
for rel in middlewares/SignupIdentityValidationGuard.js routers/validatorRoute.js \
           controllers/ValidatorController.js controllers/AuthController.js; do
  sh_ "node --check $DIST/$rel" && echo "   parses: $rel"
done

say "5. do the patched modules LOAD in the real deployment?"
# With the real node_modules. If this passes, a restart cannot fail on resolution.
sh_ "cd $APPROOT && node -e '
  require(\"./dist/middlewares/SignupIdentityValidationGuard.js\");
  require(\"./dist/routers/validatorRoute.js\");
  console.log(\"   both modules loaded cleanly\");
'" || { echo "   MODULES DO NOT LOAD - roll back before restarting (see last line)"; exit 1; }

say "6. the behaviour tests, against the live dist"
for t in signup-lead-gate-guard-test.cjs signup-lead-gate-account-test.cjs signup-lead-gate-otp-window-test.cjs signup-lead-gate-captcha-test.cjs; do
  put_ "$HERE/tests/$t" "/tmp/$t"
  sh_ "node /tmp/$t $DIST" || { echo "   $t FAILED against the live dist - roll back"; exit 1; }
done

say "7. restarting default-api"
sh_ "pm2 restart default-api --update-env"
sleep 4
sh_ "pm2 list | grep default-api"

say "8. is the NEW code the code that is running? (the after half)"
AFTER_EMAIL_ONLY=$(probe_email_only)
AFTER_LANDLINE=$(probe_signup_landline)
echo "   POST /api/validator/account  {email only}      -> $AFTER_EMAIL_ONLY   (was $BEFORE_EMAIL_ONLY)"
echo "   POST /api/signup             {landline phone}  -> $AFTER_LANDLINE   (was $BEFORE_LANDLINE)"
echo
if [ "$AFTER_EMAIL_ONLY" = "403" ]; then
  echo "   NOT LIVE: an email-only body is still refused. The files changed but the"
  echo "   running process did not pick them up. Check pm2, then roll back."
  FAILED=1
else
  echo "   LIVE: an email-only body is now answered, so the pop-up's first call works."
fi
if [ "$AFTER_LANDLINE" != "$BEFORE_LANDLINE" ]; then
  echo "   REGRESSION: /api/signup changed its answer to a landline ($BEFORE_LANDLINE -> $AFTER_LANDLINE)."
  echo "   The strict guard was supposed to be untouched. Roll back."
  FAILED=1
else
  echo "   UNCHANGED: /api/signup still refuses a landline, exactly as before."
fi

say "9. is the enumeration brake actually armed?"
# An email-only body is now put through the human check - but only while
# CAPTCHA_SIGNUP=on. Without it the patch is an unbraked enumeration oracle.
CAPTCHA_ON=$(sh_ "grep -c '^CAPTCHA_SIGNUP=on' $APPROOT/.env 2>/dev/null || echo 0" | tr -d '[:space:]')
if [ "$CAPTCHA_ON" = "0" ]; then
  echo "   NOT ARMED: CAPTCHA_SIGNUP is not on, so the email-only check has only the"
  echo "   10/min per-IP limiter in front of it. Arm it before the new sign-up ships:"
  echo "     ssh $HOST \"echo 'CAPTCHA_SIGNUP=on' >> $APPROOT/.env && pm2 restart default-api --update-env\""
  FAILED=1
else
  echo "   ARMED: CAPTCHA_SIGNUP=on, so a partial body must pass the human check."
fi

echo
STAMP_GLOB="*.bak-signup-lead-gate-*"
if [ $FAILED = 1 ]; then
  echo "== FINISHED WITH PROBLEMS - see above =="
else
  echo "== DONE - patched, restarted, and proven live =="
fi
echo
echo "Roll back (restores all four files, then restart):"
echo "  ssh $HOST 'for f in \$(ls -d $DIST/**/$STAMP_GLOB $DIST/*/$STAMP_GLOB 2>/dev/null); do mv \"\$f\" \"\${f%%.bak-signup-lead-gate-*}\"; done; pm2 restart default-api --update-env'"
exit $FAILED
