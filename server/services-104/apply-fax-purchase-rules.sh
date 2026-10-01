#!/usr/bin/env bash
# Makes the server decide who may buy a fax number and what they may buy.
#
# The fax routes in default-api checked that somebody was signed in and nothing
# else. The portal's screen was the only rule: it offers United States local
# numbers, hides the option on a trial, and names the person the line is for.
# A request sent by hand could buy a toll-free number, buy on a trial plan, and
# any signed-in user could call the purchase route at all.
#
# What this changes in default-api (compiled dist/, patched in place):
#
#   routers/faxRoute.js            buying needs the permissions the portal
#                                  already gates on: buy and assign_number.
#                                  Using a line needs no role key - see below
#   controllers/FaxController.js   search, reservation and purchase refuse
#                                  anything but a US local number, and a company
#                                  on a trial or an expired plan; the purchase
#                                  takes the person the line is for and checks
#                                  they are in the buyer's company; a fax can
#                                  only be sent from a line assigned to the
#                                  sender, checked before anything is charged
#   validators/FaxValidator.js     accepts that one new field
#   Stripe/PaymentController.js    the payment webhook provisions the number to
#                                  that person instead of to whoever paid
#   routers/smsV1Route.js          the two older, unsigned fax webhook addresses
#                                  go behind the Telnyx signature check
#   helpers/faxPurchaseRules.js    new: the rules themselves, with no database
#                                  in them, so they can be tested
#
#   bash server/services-104/apply-fax-purchase-rules.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-fax-purchase-rules.sh --apply    # also patch the live files and restart default-api
#
# Sessions are in the database, so the restart signs nobody out. The API is away
# for a few seconds. If default-api does not come back, the script restores the
# files it changed and restarts again by itself.
#
# THE LINE IS THE LICENCE. A fax line is bought for one person, and having it
# assigned is what lets that person fax - not a tick-box in their role. The
# first version of this patch put the role key messages.action.send_fax on the
# send and list routes; only 7 of 42 role trees on 695 carry it, so a line could
# be bought for somebody who was then refused the use of it. This version takes
# that key off and checks the assignment instead. Running it on a tree that has
# the first version upgrades it.
#
# An administrator who should be able to buy and is refused after this: set
# FAX_PERMISSION_MODE=report in default-api's .env and restart. The buying
# guards (only) then log what they would have refused instead of refusing.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run this then.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/fax-purchase-rules"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="routers/faxRoute.js controllers/FaxController.js validators/FaxValidator.js controllers/Stripe/PaymentController.js routers/smsV1Route.js"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES or $LIVE"

say "1. what would change in the live files"
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check || die "the live files are not what this patch was cut for"

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
python3 "$RULES/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
for f in $PATCHED_FILES helpers/faxPurchaseRules.js; do
  node --check "$WORK/dist/$f" || die "$f does not parse after patching"
done
echo "   all six files parse"
summary() { grep -E '^# (tests|pass|fail) ' "$1" | tr '\n' ' '; echo; }
node --test "$RULES/test/rules.test.cjs" > "$WORK/rules.out" 2>&1; R1=$?
echo -n "   the rules:                 "; summary "$WORK/rules.out"
FAX_RULES_DIST="$WORK/dist" node --test "$RULES/test/patched-dist.test.cjs" > "$WORK/dist.out" 2>&1; R2=$?
echo -n "   the patched files:         "; summary "$WORK/dist.out"
if [ $R1 != 0 ] || [ $R2 != 0 ]; then
  grep -h -E '^not ok' -A10 "$WORK/rules.out" "$WORK/dist.out" | head -50
  die "the tests failed on the patched copy. The live files were not touched."
fi

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  exit 0
fi
if ! python3 "$RULES/patch_dist.py" "$LIVE/dist" --check | grep -q 'would'; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "3. applying to the live files"
HELPER_EXISTED=0; [ -f "$LIVE/dist/helpers/faxPurchaseRules.js" ] && HELPER_EXISTED=1
PATCH_STAMP="$STAMP" python3 "$RULES/patch_dist.py" "$LIVE/dist" || die "patching failed part-way. Compare the .bak-faxrules-$STAMP files with the originals before restarting anything."
restore() {
  for f in $PATCHED_FILES; do
    [ -f "$LIVE/dist/$f.bak-faxrules-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-faxrules-$STAMP" "$LIVE/dist/$f"
  done
  [ $HELPER_EXISTED = 0 ] && rm -f "$LIVE/dist/helpers/faxPurchaseRules.js"
}
for f in $PATCHED_FILES helpers/faxPurchaseRules.js; do
  node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. The originals were restored; nothing was restarted."; }
done
echo "   patched and parsing (originals kept as *.bak-faxrules-$STAMP)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, and are the fax routes still behind sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
UP=0
for _ in $(seq 1 40); do
  code=$(curl -s -o /dev/null -m 3 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/fax/list")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
BUY=$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/fax/buy-did-numbers")
OLD=$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X GET "http://127.0.0.1:$PORT/api/v1/webhook/fax")
echo "   POST /api/fax/buy-did-numbers with no session: $BUY   GET /api/v1/webhook/fax: $OLD"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ "$BUY" = "401" ]; then
  say "DONE - the rules are live"
  echo
  echo "To back out: copy each *.bak-faxrules-$STAMP file under $LIVE/dist back over its original,"
  echo "remove dist/helpers/faxPurchaseRules.js, and restart default-api."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
