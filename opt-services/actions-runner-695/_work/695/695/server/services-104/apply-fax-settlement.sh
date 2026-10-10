#!/usr/bin/env bash
# Makes what a fax costs follow what actually happened to it, gives a released
# fax number back to the carrier that holds it, and keeps secrets out of the
# request log. The default-api half of docs/FAX-V2-CONTRACT.md, sections 1, 2,
# 6 and 7.
#
# default-api charges for a fax BEFORE the SMS service sends it, from a page
# count the browser supplied. That first charge was the last word, except when
# the fax failed outright. Three things were wrong with that, and two more
# turned up next to them:
#
#   a fax sent twice        the SMS service now recognises a repeated send (same
#                           idempotency key) and does not send it again - but
#                           default-api had already charged for it, and kept it
#   more pages than charged the carrier reports the real page count on delivery;
#                           a fax of more pages than the browser said went out
#                           at the smaller price
#   a released fax number   the nightly job that finally gives a released number
#                           back asked the voice carrier for every number. A fax
#                           number is held at Telnyx: it was never given back
#                           there, so it would be paid for after the customer
#                           had stopped paying us. And Release itself asked the
#                           voice carrier first, so on a fax number it failed
#   whose number it is      neither release route asked. Anybody signed in could
#                           have any company's number terminated at the carrier,
#                           or marked released, by naming it
#   the request log         logs/requests-<date>.log held Stripe's client secret
#                           for every fax number purchase (in a field called
#                           payment_intent), every sign-in code (otp), and would
#                           hold a card number if one were ever posted
#
# What this changes in default-api (compiled dist/, patched in place):
#
#   controllers/FaxController.js    send: when the SMS service answers
#                                   duplicate: true the charge just taken goes
#                                   back and the answer says so. Webhook: when
#                                   it answers billing.action = "charge" the
#                                   amount is taken the way a send's is; if it
#                                   cannot be, one FAX_SETTLEMENT_SHORTFALL line
#                                   and the carrier is still answered 200
#   controllers/CronController.js   a fax number whose 30 days after release are
#                                   up is found at Telnyx BY ITS NUMBER and
#                                   released by the id Telnyx answers with. The
#                                   id kept on the row is not used: a number
#                                   order answers with the order line's id, not
#                                   the number's, and a release by it fails.
#                                   If Telnyx cannot be asked, or refuses, or
#                                   there is no key, the row is KEPT and the
#                                   reason logged (FAX_NUMBER_RELEASE_REFUSED);
#                                   it is tried again the next night. Only when
#                                   Telnyx answers and does not list the number
#                                   on the account is the row archived as
#                                   released (FAX_NUMBER_ALREADY_RELEASED) - a
#                                   404 from a release no longer means that
#   controllers/DID/DidwwController.js
#                                   DELETE /api/did/delete-did, the portal's
#                                   Release: the number is looked up on the
#                                   caller's own account before any carrier is
#                                   called (404 otherwise). A fax number is then
#                                   taken out of service and kept for 30 days,
#                                   like any released number, with no carrier
#                                   call; any other number goes on as before
#   controllers/DID/DidwwControllerOwn.js
#                                   DELETE /api/didw/delete-did: the same lookup,
#                                   nothing else
#   middlewares/Logger.js           the text written to the log file is passed
#                                   through helpers/requestLogRedaction first.
#                                   The request and the response are not touched
#   helpers/faxSettlement.js        new: the decisions, with no database in them
#   helpers/requestLogRedaction.js  new: what the log may not hold
#   helpers/faxCarrier.js           new: finding a fax number at Telnyx by its
#                                   number, and releasing it by the id found.
#                                   services/TelnyxService is not changed
#
#   bash server/services-104/apply-fax-settlement.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-fax-settlement.sh --apply    # also patch the live files and restart default-api
#
# Sessions are in the database, so the restart signs nobody out. The API is away
# for a few seconds. If default-api does not come back, or the request log is
# still showing a secret, the script restores the files it changed and restarts
# again by itself.
#
# A PART refund (fewer pages than charged) needed nothing: the webhook already
# gives back the two amounts the SMS service states. The tests here pin that.
#
# THE NIGHTLY JOB IS THE ONE PLACE A FAX NUMBER LEAVES THE CARRIER. Release on a
# fax number answers at once - "Number released. It is kept for 30 days in case
# you need it back, then given back to the carrier." - and the number shows
# under Numbers > Released with Undo, like any other. Telnyx is asked 30 days
# later, at night. If it refuses then, nobody is at a screen to be told: the
# refusal is a FAX_NUMBER_RELEASE_REFUSED line in default-api's error log every
# night until somebody deals with it, and the number stays ours meanwhile.
#
# WHAT THIS DOES NOT CHANGE: what Release does to a number that is not a fax
# number, once it is known to be the caller's own. On this tree that is still
# an immediate termination at the voice carrier followed by an update that
# matches the number without its "+"; both are as they were.
#
# FAX_NUMBER_RELEASE_MODE=report in default-api's .env (and a restart) stops the
# nightly job releasing fax numbers at Telnyx: it logs FAX_NUMBER_RELEASE_REPORT
# and keeps the row instead. Other numbers are not affected.
#
# Before --apply, look at what the nightly job will meet. Any row this returns
# will be released AT TELNYX thirty days after its deleted_at:
#   SELECT did_number, did_id, deleted_at FROM did_numbers
#    WHERE is_fax_enabled = 1 AND deleted_at IS NOT NULL;
#
# This sits on top of apply-fax-purchase-rules.sh and shares no anchor with it;
# on a fresh dist/ run both, in either order. A patched dist/ does not survive a
# rebuild or a host move. Re-run this then.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/fax-settlement"
EARLIER="$HERE/fax-purchase-rules"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="controllers/FaxController.js middlewares/Logger.js controllers/CronController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js"
HELPER_FILES="helpers/faxSettlement.js helpers/requestLogRedaction.js helpers/faxCarrier.js"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES or $LIVE"

say "1. what would change in the live files"
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check || die "the live files are not what this patch was cut for"

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
python3 "$RULES/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$WORK/dist/$f" || die "$f does not parse after patching"
done
echo "   all eight files parse"
python3 "$RULES/patch_dist.py" "$WORK/dist" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
summary() { grep -E '^# (tests|pass|fail) ' "$1" | tr '\n' ' '; echo; }
node --test "$RULES/test/settlement.test.cjs" > "$WORK/settlement.out" 2>&1; R1=$?
echo -n "   the settlement rules:          "; summary "$WORK/settlement.out"
node --test "$RULES/test/redaction.test.cjs" > "$WORK/redaction.out" 2>&1; R2=$?
echo -n "   the log redaction:             "; summary "$WORK/redaction.out"
FAX_SETTLEMENT_DIST="$WORK/dist" node --test "$RULES/test/patched-dist.test.cjs" > "$WORK/dist.out" 2>&1; R3=$?
echo -n "   the patched files:             "; summary "$WORK/dist.out"
FAX_SETTLEMENT_DIST="$WORK/dist" node --test "$RULES/test/patched-release.test.cjs" > "$WORK/release.out" 2>&1; R5=$?
echo -n "   releasing a number:            "; summary "$WORK/release.out"
# The fax purchase rules are in the same controller. Their own tests are run on
# this copy too, so that this patch cannot quietly undo one of them.
R4=0
: > "$WORK/earlier.out"
if grep -q 'MCM_FAX_PURCHASE_RULES_V2' "$WORK/dist/controllers/FaxController.js" && [ -f "$EARLIER/test/patched-dist.test.cjs" ]; then
  FAX_RULES_DIST="$WORK/dist" node --test "$EARLIER/test/patched-dist.test.cjs" > "$WORK/earlier.out" 2>&1; R4=$?
  echo -n "   the purchase rules, same copy: "; summary "$WORK/earlier.out"
else
  echo "   the purchase rules are not on this tree - run apply-fax-purchase-rules.sh as well"
fi
if [ $R1 != 0 ] || [ $R2 != 0 ] || [ $R3 != 0 ] || [ $R4 != 0 ] || [ $R5 != 0 ]; then
  grep -h -E '^not ok' -A10 "$WORK/settlement.out" "$WORK/redaction.out" "$WORK/dist.out" "$WORK/release.out" "$WORK/earlier.out" | head -60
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
EXISTED=""
for f in $HELPER_FILES; do [ -f "$LIVE/dist/$f" ] && EXISTED="$EXISTED $f"; done
PATCH_STAMP="$STAMP" python3 "$RULES/patch_dist.py" "$LIVE/dist" || die "patching failed part-way. Compare the .bak-faxsettle-$STAMP files with the originals before restarting anything."
restore() {
  for f in $PATCHED_FILES; do
    [ -f "$LIVE/dist/$f.bak-faxsettle-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-faxsettle-$STAMP" "$LIVE/dist/$f"
  done
  # The helpers last: a patched file must never be left without its helper.
  for f in $HELPER_FILES; do
    case " $EXISTED " in
      *" $f "*) [ -f "$LIVE/dist/$f.bak-faxsettle-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-faxsettle-$STAMP" "$LIVE/dist/$f" ;;
      *)        rm -f "$LIVE/dist/$f" ;;
    esac
  done
}
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. The originals were restored; nothing was restarted."; }
done
echo "   patched and parsing (originals kept as *.bak-faxsettle-$STAMP)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, and is the request log clean?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
# A made-up value under a secret name, sent to a route that refuses anybody not
# signed in. The logger writes the address line for every request, so the entry
# must appear - and must not carry the value.
PROBE_ID="mcmprobe$STAMP"
PROBE_SECRET="probe-value-$STAMP-$RANDOM"
UP=0
for _ in $(seq 1 40); do
  code=$(curl -s -o /dev/null -m 3 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/fax/list?probe=$PROBE_ID&token=$PROBE_SECRET")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
SEND=$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/fax/send")
# Not a number: with no session this is refused before the handler is reached.
RELEASE=$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X DELETE "http://127.0.0.1:$PORT/api/did/delete-did/0")
echo "   POST /api/fax/send with no session: $SEND   DELETE /api/did/delete-did/0 with no session: $RELEASE"
# The two newest request logs: the day may have turned (the file is named in UTC).
LOGGED=0; LEAKED=0
for f in $(ls -t "$LIVE"/logs/requests-*.log 2>/dev/null | head -2); do
  grep -a -F -q "probe=$PROBE_ID" "$f" && LOGGED=1
  grep -a -F -q "$PROBE_SECRET" "$f" && LEAKED=1
done
echo "   the probe request is in the request log: $([ $LOGGED = 1 ] && echo yes || echo NO)   its secret value is in the log: $([ $LEAKED = 1 ] && echo YES || echo no)"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ "$SEND" = "401" ] && [ "$RELEASE" = "401" ] && [ $LOGGED = 1 ] && [ $LEAKED = 0 ]; then
  say "DONE - the settlement rules are live"
  echo
  echo "The nightly job (02:30 UTC) will now release at Telnyx any fax number that was"
  echo "released more than 30 days ago. To hold that back: FAX_NUMBER_RELEASE_MODE=report"
  echo "in $LIVE/.env, then restart default-api."
  echo
  echo "To back out: copy each *.bak-faxsettle-$STAMP file under $LIVE/dist back over its original,"
  echo "remove dist/helpers/faxSettlement.js, dist/helpers/requestLogRedaction.js and dist/helpers/faxCarrier.js, and restart default-api."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
