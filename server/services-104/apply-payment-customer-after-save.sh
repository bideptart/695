#!/usr/bin/env bash
# A first purchase with a new card charges the customer the card was saved to.
#
# WHAT WAS WRONG. Billing > Add-ons (CompanyAddonController.buy) and buying
# licences (UserController.buyCompanyLicense) read the company's Stripe
# customer BEFORE saving the new card, then charged that value. saveCard makes
# the customer when the company has none and returns it, but these two never
# read it back - so a company with no customer yet (a new company, or every
# company after moving to another Stripe account) was charged with customer ""
# and Stripe refused: "You passed an empty string for 'customer'". They also
# went on to charge when the card could not be saved. Every other purchase
# path already uses the customer saveCard returns.
#
# THE FIX keeps saveCard's answer, stops with its reason when it failed, and
# charges the customer it returns. Two files, nothing else changed.
#
#   bash server/services-104/apply-payment-customer-after-save.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-payment-customer-after-save.sh --apply    # also patch the live files and restart default-api
#
# Sessions are in the database, so the restart signs nobody out. If
# default-api does not come back, the originals are put back and default-api
# restarted again, by this script. The last lines of --apply print the exact
# back-out command. Re-run after any rebuild of default-api.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/payment-customer-after-save"
PATCHER="$KIT/patch_dist.py"
TEST="$KIT/test/addon-buy-customer.cjs"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
FILES="controllers/CompanyAddonController.js controllers/UserController.js"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
for f in $FILES; do [ -f "$LIVE/dist/$f" ] || die "missing $LIVE/dist/$f"; done
[ -f "$PATCHER" ] && [ -f "$TEST" ] || die "missing $KIT"

say "1. the live files"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2>&1; RC=$?
cat "$WORK/live.check" | sed 's/^/   /'
[ $RC = 0 ] || die "the live files are not what this patch was cut for. Nothing was changed."
if ! grep -q 'would patch' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "2. on a copy of the live files"
cp -a "$LIVE/dist" "$WORK/dist" || die "could not copy $LIVE/dist"
D="$WORK/dist"
echo "   the fault, as the add-on purchase runs today:"
node "$TEST" "$D" --expect-bug || die "the fault could not be reproduced on a copy of the live files. Nothing was changed."
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
for f in $FILES; do node --check "$D/$f" || die "$f does not parse after patching"; done
python3 "$PATCHER" "$D" --check | grep -q 'would patch' && die "a second run would change the copy again - the patch is not repeatable"
for f in $FILES; do grep -q 'customer_id = savedCard.customer_id || customer_id;' "$D/$f" || die "$f does not charge the saved card's customer after patching"; done
echo "   after the patch:"
node "$TEST" "$D" || die "on the patched copy the purchase still does not charge the new customer. The live files were not touched."
SAVE_FAILS=1 node "$TEST" "$D" || die "on the patched copy a card that could not be saved is still charged. The live files were not touched."
for P in "$HERE"/*/patch_dist.py; do
  earlier=$(basename "$(dirname "$P")")
  [ "$earlier" = "payment-customer-after-save" ] && continue
  python3 "$P" "$LIVE/dist" --check > "$WORK/$earlier.before" 2>&1
  python3 "$P" "$D" --check > "$WORK/$earlier.after" 2>&1
  cmp -s "$WORK/$earlier.before" "$WORK/$earlier.after" || die "$earlier/patch_dist.py sees a tree that carries this patch differently from the live one. Nothing was changed."
done
echo "   every other patch kit sees the files exactly as before"

cp -a "$LIVE/dist" "$WORK/round" || die "could not copy $LIVE/dist a second time"
for f in $FILES; do cp "$WORK/round/$f" "$WORK/round.before.$(basename $f)"; done
PATCH_STAMP=trip python3 "$PATCHER" "$WORK/round" > /dev/null || die "the second copy could not be patched"
python3 "$PATCHER" "$WORK/round" --restore trip > /dev/null || die "the second copy could not be put back"
for f in $FILES; do cmp -s "$WORK/round.before.$(basename $f)" "$WORK/round/$f" || die "patch, then --restore, does not give back $f byte for byte"; done
echo "   patch, then --restore: the original, byte for byte"

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  exit 0
fi

say "3. applying to the live files"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT BE PUT BACK. By hand: python3 $PATCHER $LIVE/dist --restore $STAMP (or copy each *.bak-paycust-$STAMP back)" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" > /dev/null || { restore; die "the patcher did not finish on the live files; the originals were put back and nothing was restarted."; }
for f in $FILES; do node --check "$LIVE/dist/$f" || { restore; die "the patched $f does not parse; the originals were put back and nothing was restarted."; }; done
echo "   patched and parsing (originals kept as *.bak-paycust-$STAMP)"

pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The originals were put back."; }
echo "   default-api restarted"

say "4. is default-api up, with the purchase routes there and behind sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/company-addon/buy")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
ALL=1
for r in /api/company-addon/buy /api/payment/plan-renew; do
  c=$(probe "$r"); echo "   POST $r with no session: $c"; [ "$c" = "401" ] || ALL=0
done
echo "   process: ${STATE:-unknown} s"
if [ $UP = 0 ] || [ $ALL = 0 ] || ! echo "$STATE" | grep -q '^online'; then
  echo "   default-api is not answering as it should - putting the originals back"
  restore && pm2 restart default-api > /dev/null
  die "default-api did not come back on the patched file. The originals were put back and default-api restarted on them."
fi

say "done"
echo "   A first purchase with a new card now charges the customer the card was saved to."
echo "   To back out:  python3 $PATCHER $LIVE/dist --restore $STAMP && pm2 restart default-api"
