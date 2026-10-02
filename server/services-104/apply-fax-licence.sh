#!/usr/bin/env bash
# Makes fax a licensed add-on in default-api. The default-api half of
# docs/FAX-LICENCE-MODEL.md, which is the specification for all of it.
#
# Until now a fax number was its own purchase: a card was authorised, and the
# payment webhook ordered the number. A payment that succeeded and a number that
# failed left somebody charged for nothing they could see. And the number's
# price lived in a table with no screen, beside an add-on row for fax that
# nothing read.
#
# After this, fax is a LICENCE - the add-on row `fax` - and a line is added with
# a spare one. There is one place money is taken (the add-on purchase) and one
# place a number is ordered (adding a line).
#
# NOT ONE FIGURE IS IN THIS PATCH. The price of a licence, its one-off fee, the
# pages a line includes each month, the most pages in one fax, the most licences
# a company may hold, and whether licences are on sale at all are columns and
# `grants` keys of the `fax` row in addon_catalogue, after the company's plan
# override in addon_plan_overrides - edited in the back office (Add-ons), or
# from the command line with set-fax-licence-config.sh. What is not set there
# is "not set" here; a licence with no row or no price is not on sale.
#
# What this changes in default-api (compiled dist/, patched in place):
#
#   controllers/FaxController.js    POST /api/fax/licence      what a licence is on this plan, what
#                                                              the company holds, what one more costs
#                                   POST /api/fax/assign-line  adds a line with a spare licence: no
#                                                              payment; one at a time per company;
#                                                              the number's OWN id at the carrier is
#                                                              looked up and stored (an order answers
#                                                              with the order line's id, which is not
#                                                              it); the number goes back to the
#                                                              carrier, found by its number, if it
#                                                              cannot be recorded
#                                   POST /api/fax/usage        pages used of pages included, per line
#                                   POST /api/fax/reassign-line  gives a line to another person, or
#                                                              to nobody: that one field, the owner
#                                                              columns following; no licence, no money
#                                   POST /api/fax/buy-did-numbers   retired: 409, nothing authorised
#                                   send: refuses more than the most pages in one fax; claims the
#                                   line's allowance from the SMS service and charges only the pages
#                                   beyond it; gives the claim back if the charge or the send fails,
#                                   or the fax turns out to have been sent already
#   routers/faxRoute.js             the four new routes; the old purchase's handler
#   controllers/DID/DidController.js
#                                   POST /api/did/assign-did refuses a fax line before anything is
#                                   changed. It would give the line call handling that rings the
#                                   person's extension, mark it as included with the plan, and perhaps
#                                   make it their outgoing caller ID
#   controllers/CompanyAddonController.js
#                                   EVERY add-on, in the card list, quote and buy: not sold on the
#                                   plan / the plan's own price / included in the plan (recorded with
#                                   no payment and a ledger row for no charge). A purchase whose
#                                   payment SUCCEEDS is recorded in the request itself - what the
#                                   payment webhook writes, idempotent on the same ledger row, so
#                                   whichever runs second does nothing; the webhook is no longer the
#                                   only way an add-on arrives. Fax: licences held may not pass the
#                                   limit; a licence a line is using cannot be cancelled
#   helpers/AddonRenewal.js         EVERY add-on: one the plan includes is not charged at renewal,
#                                   and its switch is put back
#   helpers/AddonCatalogue.js       the held row is recorded at the price the payment carried, so a
#                                   plan's own price is what renews
#   helpers/faxLicence.js           new: the decisions, with no database in them
#   helpers/faxLicenceStore.js      new: the reads and the two writes they need
#
#   bash server/services-104/apply-fax-licence.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-fax-licence.sh --apply    # also patch the live files and restart default-api
#
# IT GOES ON TOP OF THE SETTLEMENT PATCH (apply-fax-settlement.sh; markers
# MCM_FAX_SETTLEMENT_V1, MCM_FAX_RELEASE_V1, MCM_FAX_RELEASE_V2 and its
# helpers/faxCarrier.js), which goes on top of the purchase rules. With no
# argument, on a live tree that does not carry the settlement patch yet - or
# carries it in an earlier form - the copy is given it first, so the copy is
# "live + settlement + this". --apply on such a tree refuses and changes
# nothing.
#
# ONE THING CHANGES FOR EVERY ADD-ON, NOT ONLY FAX: what a purchase costs on a
# plan longer than one month. The price in the catalogue is monthly. The
# purchase divided it by the days of the WHOLE plan period, so on a twelve-month
# plan the first charge was at most one month's price for up to twelve months,
# and the renewal then charged twelve. The first charge is now the period's
# price (monthly x months) in proportion to the days left - the sum the renewal
# charges for a whole period. On a one-month plan nothing changes, to the cent.
#
# BEFORE --apply:
#   * the settlement patch must be live (above)
#   * existing fax lines have no licence row: run backfill-fax-licences.sh
#     (report-only first). Until it has been run a company's existing line is
#     counted as using a licence it does not hold - the line keeps working,
#     but the licence answer shows consumed above held
#   * the `fax` row is unpriced and switched off on a fresh tree, so nothing is
#     on sale until the provider prices it (set-fax-licence-config.sh, or the
#     back office). Existing lines keep sending either way
#   * the SMS service's allowance endpoints are only called once
#     `grants.fax_included_pages` is set. Do not set it before the SMS service
#     has them (install-sms-api-fax.sh): a send from a line with an allowance
#     is refused when the allowance cannot be asked
#
# Sessions are in the database, so the restart signs nobody out. The API is away
# for a few seconds. If default-api does not come back the script restores the
# files it changed and restarts again by itself.
#
# THIRD ROUND (docs/FAX-ROUND-3.md, MCM_FAX_LICENCE_V2 - in the two helpers
# only): a SPARE licence is one that is staying. A licence that has been stopped
# and is running out its period is still held, and still counts towards the most
# a company may hold, but a line can no longer be added on it. And a plan with
# no fax rate card is not sold a licence ("Fax is not available on your plan
# yet."): it could not send a fax with one. On a tree that carries the earlier
# helpers this script reports "would install" for them and --apply brings them
# up to date; apply-numbers-round-3.sh installs the same two files.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the four
# scripts then, in order: purchase rules, settlement, this, numbers round 3.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/fax-licence"
SETTLEMENT="$HERE/fax-settlement"
PURCHASE="$HERE/fax-purchase-rules"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="controllers/FaxController.js routers/faxRoute.js controllers/DID/DidController.js controllers/CompanyAddonController.js helpers/AddonRenewal.js helpers/AddonCatalogue.js"
HELPER_FILES="helpers/faxLicence.js helpers/faxLicenceStore.js"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$SETTLEMENT/patch_dist.py" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $SETTLEMENT or $LIVE"

say "1. what would change in the live files"
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
GROUNDWORK=1
case $LIVE_RC in
  0) cat "$WORK/live.check" ;;
  4) GROUNDWORK=0
     [ $APPLY = 0 ] || { cat "$WORK/live.err" >&2; die "the settlement patch, as it now stands, is not on the live files. Run apply-fax-settlement.sh --apply first. Nothing was changed."; }
     echo "   the live files do not carry the settlement patch as it now stands (apply-fax-settlement.sh --apply)."
     echo "   This run puts it on the COPY first and tests the copy; --apply will refuse until it is live." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
if [ $GROUNDWORK = 0 ]; then
  python3 "$SETTLEMENT/patch_dist.py" "$WORK/dist" > /dev/null || die "the settlement patch could not be put on the copy - run apply-fax-settlement.sh by itself to see why"
  echo "   the settlement patch is on the copy; on top of it this patch would change:"
  python3 "$RULES/patch_dist.py" "$WORK/dist" --check || die "the copy is not what this patch was cut for"
fi
python3 "$RULES/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$WORK/dist/$f" || die "$f does not parse after patching"
done
echo "   all eight files parse"
python3 "$RULES/patch_dist.py" "$WORK/dist" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
summary() { grep -E '^# (tests|pass|fail) ' "$1" | tr '\n' ' '; echo; }
FAILED=0
run() { # <label> <output file> <command...>
  local label="$1" out="$2"; shift 2
  "$@" > "$out" 2>&1 || FAILED=1
  printf '   %-38s' "$label"; summary "$out"
}
# The rules as written here, and the same file as installed on the copy.
run "the licence rules:" "$WORK/rules.out" node --test "$RULES/test/licence.test.cjs"
run "the licence rules, as installed:" "$WORK/installed.out" env FAX_LICENCE_HELPER="$WORK/dist/helpers/faxLicence.js" node --test "$RULES/test/licence.test.cjs"
run "fax: licence, lines, send, usage:" "$WORK/dist.out" env FAX_LICENCE_DIST="$WORK/dist" node --test "$RULES/test/patched-dist.test.cjs"
run "add-ons: quote, buy, cancel, renew:" "$WORK/addons.out" env FAX_LICENCE_DIST="$WORK/dist" node --test "$RULES/test/patched-addons.test.cjs"
run "a paid add-on, with the real webhook:" "$WORK/fulfil.out" env FAX_LICENCE_DIST="$WORK/dist" node --test "$RULES/test/patched-fulfil.test.cjs"
run "assign-did refuses a fax line:" "$WORK/numbers.out" env FAX_LICENCE_DIST="$WORK/dist" node --test "$RULES/test/patched-numbers.test.cjs"
run "what the two scripts would write:" "$WORK/scripts.out" node --test "$RULES/test/scripts.test.cjs"
# The two earlier patches are in the same files. Their own tests are run on this
# copy too, so that this patch cannot quietly undo one of them.
run "settlement, same copy:" "$WORK/settle.out" env FAX_SETTLEMENT_DIST="$WORK/dist" node --test "$SETTLEMENT/test/patched-dist.test.cjs"
run "releasing a number, same copy:" "$WORK/release.out" env FAX_SETTLEMENT_DIST="$WORK/dist" node --test "$SETTLEMENT/test/patched-release.test.cjs"
run "the purchase rules, same copy:" "$WORK/purchase.out" env FAX_RULES_DIST="$WORK/dist" node --test "$PURCHASE/test/patched-dist.test.cjs"
if [ $FAILED != 0 ]; then
  grep -h -E '^not ok' -A10 "$WORK"/rules.out "$WORK"/installed.out "$WORK"/dist.out "$WORK"/addons.out "$WORK"/fulfil.out "$WORK"/numbers.out "$WORK"/scripts.out "$WORK"/settle.out "$WORK"/release.out "$WORK"/purchase.out | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  [ $GROUNDWORK = 1 ] || echo "   (--apply will refuse until apply-fax-settlement.sh --apply has been run.)"
  exit 0
fi
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "3. applying to the live files"
EXISTED=""
for f in $HELPER_FILES; do [ -f "$LIVE/dist/$f" ] && EXISTED="$EXISTED $f"; done
PATCH_STAMP="$STAMP" python3 "$RULES/patch_dist.py" "$LIVE/dist" || die "patching failed part-way. Compare the .bak-faxlicence-$STAMP files with the originals before restarting anything."
restore() {
  for f in $PATCHED_FILES; do
    [ -f "$LIVE/dist/$f.bak-faxlicence-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-faxlicence-$STAMP" "$LIVE/dist/$f"
  done
  # The helpers last: a patched file must never be left without its helper.
  for f in $HELPER_FILES; do
    case " $EXISTED " in
      *" $f "*) [ -f "$LIVE/dist/$f.bak-faxlicence-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-faxlicence-$STAMP" "$LIVE/dist/$f" ;;
      *)        rm -f "$LIVE/dist/$f" ;;
    esac
  done
}
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. The originals were restored; nothing was restarted."; }
done
echo "   patched and parsing (originals kept as *.bak-faxlicence-$STAMP)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, and are the new routes there and behind sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe /api/fax/list)
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
# With no session each of these is refused before its handler is reached: 401
# says the route exists and is behind sign-in. A route that is not there is 404.
ROUTES_OK=1
answer=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$PORT/api/company-addon/catalogue")
echo "   GET /api/company-addon/catalogue with no session: $answer"
[ "$answer" = "401" ] || ROUTES_OK=0
for route in /api/fax/licence /api/fax/assign-line /api/fax/reassign-line /api/fax/usage /api/fax/buy-did-numbers /api/fax/send /api/did/assign-did/0 /api/company-addon/quote /api/company-addon/buy /api/company-addon/cancel; do
  answer=$(probe "$route")
  echo "   POST $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ]; then
  say "DONE - fax is a licensed add-on"
  echo
  echo "Nothing is on sale until the fax row is priced and switched on:"
  echo "  bash $HERE/set-fax-licence-config.sh            # shows the row and the plan overrides as they are"
  echo "Existing fax lines need a licence row each:"
  echo "  bash $HERE/backfill-fax-licences.sh             # shows what it would write"
  echo
  echo "To back out: copy each *.bak-faxlicence-$STAMP file under $LIVE/dist back over its original,"
  echo "remove dist/helpers/faxLicence.js and dist/helpers/faxLicenceStore.js, and restart default-api."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
