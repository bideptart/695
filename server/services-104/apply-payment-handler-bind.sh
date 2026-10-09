#!/usr/bin/env bash
# Payment failures say why again, and raise their alert.
#
# WHAT WAS WRONG. Four payment routes - POST /api/payment/charge, /add-fundV2,
# /upgrade-trial-plan and /plan-renew - hand Express the controller's methods
# bare (routers/paymentRoute.js: `Main.renewPlanPayment`). A class method
# passed that way loses its object: inside it `this` is undefined. The four
# only use `this` when a payment FAILS, to call this.ingestPaymentFailureAlert,
# so every failed payment answered
#
#     Cannot read properties of undefined (reading 'ingestPaymentFailureAlert')
#
# instead of Stripe's reason (card declined, no such payment method, ...), and
# the payment-failure alert was never raised. Successful payments were not
# affected.
#
# THE FIX binds the four in PaymentController's constructor - the same thing
# that constructor already does for paymentStatusWebhook and
# handleExtraStorageRenewWebhookSuccess. One file, nine lines, no logic changed.
#
#   bash server/services-104/apply-payment-handler-bind.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-payment-handler-bind.sh --apply    # also patch the live file and restart default-api
#
# Sessions are in the database, so the restart signs nobody out; the API is
# away for a few seconds. If default-api does not come back, the original is
# put back and default-api restarted again, by this script.
#
# BACKING OUT: the last lines of --apply print the exact command. A patched
# dist/ does not survive a rebuild of default-api - run this again after one.
# Patches applied EARLIER that also touched PaymentController.js (fax purchase
# rules, numbers round 3) can no longer be --restore'd past this one: back
# this one out first, then theirs.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/payment-handler-bind"
PATCHER="$KIT/patch_dist.py"
TEST="$KIT/test/bound-handlers.cjs"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
REL="controllers/Stripe/PaymentController.js"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -f "$TEST" ] && [ -f "$LIVE/dist/$REL" ] || die "missing $KIT or $LIVE/dist/$REL"

say "1. the live file"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2>&1; RC=$?
cat "$WORK/live.check" | sed 's/^/   /'
[ $RC = 0 ] || die "the live file is not what this patch was cut for. Nothing was changed."
if grep -q 'already patched' "$WORK/live.check"; then
  say "nothing to do - the live file already carries this patch"
  exit 0
fi

say "2. on a copy of the live files"
cp -a "$LIVE/dist" "$WORK/dist" || die "could not copy $LIVE/dist"
D="$WORK/dist"
echo "   the fault, as the routes call the handlers today:"
node "$TEST" "$D" --expect-bug || die "the fault could not be reproduced on a copy of the live files. Nothing was changed."
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
node --check "$D/$REL" || die "$REL does not parse after patching"
python3 "$PATCHER" "$D" --check | grep -q 'already patched' || die "a second run would change the copy again - the patch is not repeatable"
echo "   after the patch:"
node "$TEST" "$D" || die "on the patched copy the handlers still do not see their controller. The live files were not touched."
for earlier in fax-purchase-rules numbers-round-3; do
  P="$HERE/$earlier/patch_dist.py"
  [ -f "$P" ] || continue
  python3 "$P" "$LIVE/dist" --check > "$WORK/$earlier.before" 2>&1
  python3 "$P" "$D" --check > "$WORK/$earlier.after" 2>&1
  cmp -s "$WORK/$earlier.before" "$WORK/$earlier.after" || die "$earlier/patch_dist.py sees a tree that carries this patch differently from the live one. Nothing was changed."
done
echo "   the earlier patches that touched this file see it exactly as before"

cp -a "$LIVE/dist" "$WORK/round" || die "could not copy $LIVE/dist a second time"
cp "$WORK/round/$REL" "$WORK/round.before"
PATCH_STAMP=trip python3 "$PATCHER" "$WORK/round" > /dev/null || die "the second copy could not be patched"
python3 "$PATCHER" "$WORK/round" --restore trip > /dev/null || die "the second copy could not be put back"
cmp -s "$WORK/round.before" "$WORK/round/$REL" || die "patch, then --restore, does not give back the original byte for byte"
echo "   patch, then --restore: the original, byte for byte"

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  exit 0
fi

say "3. applying to the live file"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINAL COULD NOT BE PUT BACK. By hand: cp $LIVE/dist/$REL.bak-paybind-$STAMP $LIVE/dist/$REL" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" > /dev/null || { restore; die "the patcher did not finish on the live file; the original was put back and nothing was restarted."; }
node --check "$LIVE/dist/$REL" || { restore; die "the patched live file does not parse; the original was put back and nothing was restarted."; }
echo "   patched and parsing (original kept as $REL.bak-paybind-$STAMP)"

pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The original was put back."; }
echo "   default-api restarted"

say "4. is default-api up, with the payment routes there and behind sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/payment/plan-renew")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
ALL=1
for r in /api/payment/charge /api/payment/add-fundV2 /api/payment/upgrade-trial-plan /api/payment/plan-renew; do
  c=$(probe "$r"); echo "   POST $r with no session: $c"; [ "$c" = "401" ] || ALL=0
done
echo "   process: ${STATE:-unknown} s"
if [ $UP = 0 ] || [ $ALL = 0 ] || ! echo "$STATE" | grep -q '^online'; then
  echo "   default-api is not answering as it should - putting the original back"
  restore && pm2 restart default-api > /dev/null
  die "default-api did not come back on the patched file. The original was put back and default-api restarted on it."
fi

say "done"
echo "   A failed payment now answers with Stripe's own reason and raises the payment-failure alert."
echo "   To back out:  python3 $PATCHER $LIVE/dist --restore $STAMP && pm2 restart default-api"
