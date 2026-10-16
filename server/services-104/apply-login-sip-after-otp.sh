#!/usr/bin/env bash
# Calling credentials only after the e-mail code (MCM_LOGIN_SIP_AFTER_OTP_V1).
#
# THE FAULT (proven on a copy of live, 15-16 Oct 2026)
#   The SIP secret FreeSWITCH checks is the person's bcrypt password hash, and
#   Kamailio does not authenticate. POST /api/login - the FIRST step, before the
#   e-mail code - answered with sip_credentials (that hash as the SIP password,
#   plus WSS and TURN) and auth.password (the same hash). A password alone was a
#   working phone: register over WSS and call, no code.
#   Also: /api/login/crm had its code check commented out (password alone ->
#   session + SIP); /api/registeration (no sign-in at all) answered a phone
#   number with that person's hash, SIP credentials and a token; the PLAN_RENEW
#   session /api/login gives an expired company's admin before the code could
#   read GET /api/user/info with its SIP credentials; verify-otp and Google
#   sign-in returned auth.password.
#
# WHAT IT DOES (default-api only; no database change)
#   - /api/login step 1: no sip_credentials unless a session is issued in the
#     same answer (a device that already passed the code); never auth.password.
#   - /api/verify-otp, Google sign-in: as before (sip_credentials after the
#     code) but no auth.password.
#   - /api/login/crm and /api/registeration: 410 Gone (no caller anywhere; 0
#     requests in 14 days of nginx logs).
#   - GET /api/user/info for a PLAN_RENEW session: no sip_credentials.
#   No portal change: the portal reads sip_credentials from GET /api/user/info
#   after the code (src/context/user-context.tsx), never from step 1.
#
#   bash server/services-104/apply-login-sip-after-otp.sh                    # test on COPIES, change nothing
#   bash server/services-104/apply-login-sip-after-otp.sh --apply            # the same tests, then back up, patch live, restart default-api, verify
#   bash server/services-104/apply-login-sip-after-otp.sh --restore <stamp>  # put the code back
#
# The copy test restores the newest /root/backups/695-*/mysql-all.sql.gz into a
# throwaway MySQL on a docker --internal network and signs in end to end
# against an unpatched and a patched copy (about 3 minutes). LOGINOTP_SKIP_E2E=1
# skips it (say so when you report).
#
# Files: controllers/AuthController.js, routers/authRoute.js,
# routers/userRoute.js, new helpers/loginSipAfterOtp695.js. NOT
# UserController.js, so it is independent of seats-payment and stripe-modes.
# Admin scope (Kit A) also edits AuthController.js: its --rollback puts back a
# backup that predates this patch - after that, run this again. A rebuild of
# default-api's dist also removes it.
set -uo pipefail

MODE=check
case "${1:-}" in
  ""|--check) MODE=check ;;
  --apply)    MODE=apply ;;
  --restore)  MODE=restore; RSTAMP="${2:-}"; [ -n "$RSTAMP" ] || { echo "STOPPING: --restore takes the stamp printed by --apply." >&2; exit 2; } ;;
  *)          echo "STOPPING: unknown argument '$1'. Use no argument (or --check), --apply, or --restore <stamp>." >&2; exit 2 ;;
esac
if [ "$MODE" != restore ] && [ $# -gt 1 ]; then echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/login-sip-after-otp"
PATCHER="$KIT/patch_dist.py"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -d "$LIVE/dist" ] || die "missing $KIT or $LIVE/dist"
FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | awk '{print $2}')
PORT=$( { grep -E '^APP_PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$2"; }
pm2_state() {
  pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null
}
up() {
  for _ in $(seq 1 40); do [ "$(code GET /api/user/info)" = "401" ] && return 0; sleep 1; done
  return 1
}
healthy_patched() {
  up || return 1
  sleep 3
  local a b c st
  a=$(code GET /api/user/info); b=$(code POST /api/login/crm); c=$(code POST /api/registeration)
  echo "   GET /api/user/info with no session: $a (want 401)"
  echo "   POST /api/login/crm:                $b (want 410)"
  echo "   POST /api/registeration:            $c (want 410)"
  st=$(pm2_state); echo "   process: ${st:-unknown} s"
  [ "$a" = 401 ] && [ "$b" = 410 ] && [ "$c" = 410 ] && echo "$st" | grep -q '^online'
}

if [ "$MODE" = restore ]; then
  say "putting the code back (stamp $RSTAMP)"
  python3 "$PATCHER" "$LIVE/dist" --restore "$RSTAMP" || die "the originals could not be put back; they are beside each file as <file>.bak-loginotp-$RSTAMP"
  pm2 restart default-api > /dev/null || die "pm2 could not restart default-api"
  if up; then st=$(pm2_state); echo "   restored; default-api answers (401 without a session); process: ${st:-unknown} s"; exit 0; fi
  die "restored, but default-api is not answering as it should - check: pm2 logs default-api"
fi

copy_of_live() {
  mkdir -p "$1" && cp -a "$LIVE/dist" "$1/dist" || die "could not copy $LIVE/dist"
}

say "1. the live files (read only)"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2>&1; RC=$?
sed 's/^/   /' "$WORK/live.check"
[ $RC = 0 ] || die "the live files are not what this patch was cut for. Nothing was changed."
CODE_TODO=1; grep -q 'would ' "$WORK/live.check" || CODE_TODO=0

say "2. on a copy of the live files"
copy_of_live "$WORK/before"
copy_of_live "$WORK/copy"
D="$WORK/copy/dist"
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
for f in $FILES; do node --check "$D/$f" || die "$f does not parse after patching. The live files were not touched."; done
python3 "$PATCHER" "$D" --check | grep -q 'would ' && die "a second run would change the copy again - the patch is not repeatable"
echo "   patched, every file parses (node --check), a second run changes nothing"
LOGINOTP_DIST="$D" node --test "$KIT/test/decisions.test.cjs" > "$WORK/t.out" 2>&1 || { grep -E '^not ok|^# (pass|fail)' "$WORK/t.out" | sed 's/^/   /'; die "the decisions failed on the patched copy. The live files were not touched."; }
echo "   the decisions: $(grep -E '^# pass' "$WORK/t.out" | awk '{print $3}') passed, 0 failed"

if [ -n "${LOGINOTP_SKIP_E2E:-}" ]; then
  echo "   SKIPPED (LOGINOTP_SKIP_E2E): the end-to-end sign-in on a restored copy"
else
  echo "   sign-in end to end on a restored copy (unpatched vs patched, --internal network):"
  bash "$KIT/test/run-copy-e2e.sh" "$WORK/before/dist" "$D" > "$WORK/e2e.out" 2>&1; RC=$?
  if [ $RC = 3 ]; then sed 's/^/   /' "$WORK/e2e.out" | tail -3; die "the end-to-end test could not be run here (docker, the images and a backup are needed). Nothing was changed. LOGINOTP_SKIP_E2E=1 skips it."; fi
  sed 's/^/   /' "$WORK/e2e.out" | grep -E "copy database|NOT OK|# (pass|fail)|trusted-device"
  [ $RC = 0 ] || die "the end-to-end test failed on the patched copy. The live files were not touched."
fi

# The other kits that edit these files still see themselves as installed.
if [ -f "$HERE/admin-scope-hardening/patch_dist.py" ]; then
  OUT=$(python3 "$HERE/admin-scope-hardening/patch_dist.py" "$D" --dry-run 2>&1) || die "admin scope hardening's dry run failed on the patched copy: $OUT"
  [ -z "$OUT" ] || die "admin scope hardening would change the patched copy again: $OUT"
fi
if [ -f "$HERE/stripe-modes/patch_dist.py" ]; then
  python3 "$HERE/stripe-modes/patch_dist.py" "$D" --check > "$WORK/sm.out" 2>&1 || die "stripe-modes' check failed on the patched copy: $(head -2 "$WORK/sm.out")"
  grep -q 'would ' "$WORK/sm.out" && die "stripe-modes would change the patched copy again"
fi
if [ -f "$HERE/seats-payment/patch_dist.py" ]; then
  # Installed or not, seats-payment must still find its anchors on the patched copy.
  python3 "$HERE/seats-payment/patch_dist.py" "$D" --check > "$WORK/sp.out" 2>&1 || die "seats-payment's check failed on the patched copy: $(head -2 "$WORK/sp.out")"
fi
for m in MCM_ADMIN_SCOPE_HARDENING_V1 MCM_NUMBERS_ROUND3_V1 MCM_LOG_REDACTION_V1; do
  if grep -q "$m" "$LIVE/dist/controllers/AuthController.js"; then
    grep -q "$m" "$D/controllers/AuthController.js" || die "the patch lost $m from AuthController.js"
  fi
done
cmp -s "$LIVE/dist/controllers/UserController.js" "$D/controllers/UserController.js" || die "the patch changed UserController.js"
echo "   admin scope hardening (and stripe-modes / seats-payment when present) still check clean; their markers are kept; UserController.js untouched"

copy_of_live "$WORK/round"
PATCH_STAMP=trip python3 "$PATCHER" "$WORK/round/dist" > /dev/null || die "the second copy could not be patched"
python3 "$PATCHER" "$WORK/round/dist" --restore trip > /dev/null || die "the second copy could not be put back"
for f in $FILES; do
  if [ -e "$LIVE/dist/$f" ]; then
    cmp -s "$LIVE/dist/$f" "$WORK/round/dist/$f" || die "patch, then --restore, does not give back $f byte for byte"
  else
    [ ! -e "$WORK/round/dist/$f" ] || die "patch, then --restore, leaves the new file $f behind"
  fi
done
LEFT=$(cd "$WORK/round/dist" && find . -name '*.new-loginotp-trip' -o -name '*.tmp-loginotp' -o -name '.login-sip-after-otp-trip.json' | head -3)
[ -z "$LEFT" ] || die "patch, then --restore, leaves $LEFT behind"
echo "   patch, then --restore: the originals, byte for byte, and the new file gone (the *.bak-loginotp-<stamp> copies stay)"

if [ "$MODE" = check ]; then
  say "report only - the live files were not touched. Re-run with --apply."
  exit 0
fi

if [ $CODE_TODO = 0 ]; then
  say "the live files already carry this patch - done"
  exit 0
fi

say "3. the code"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. They are kept beside each file as <file>.bak-loginotp-$STAMP" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" | sed 's/^/   /'
[ "${PIPESTATUS[0]}" = 0 ] || { restore; die "the patcher did not finish on the live files; the originals were put back and nothing was restarted."; }
for f in $FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree; the originals were put back and nothing was restarted."; }; done
echo "   patched and parsing (originals kept as <file>.bak-loginotp-$STAMP)"
pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The originals were put back."; }
echo "   default-api restarted"

say "4. is default-api up, with the retired routes answering 410?"
if ! healthy_patched; then
  echo "   default-api is not answering as it should - putting the original code back"
  restore && pm2 restart default-api > /dev/null
  up && echo "   restored and answering" || echo "   STILL NOT ANSWERING - check: pm2 logs default-api"
  die "default-api did not come back right on the patched files. The original code was put back."
fi

say "done - INSTALLED $STAMP"
echo "   Smoke test: sign in at the website with a test account (step 1 has no sip_credentials; after the code the phone registers)."
echo "   To back out:  bash $HERE/apply-login-sip-after-otp.sh --restore $STAMP"
