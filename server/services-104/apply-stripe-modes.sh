#!/usr/bin/env bash
# Stripe test / live per company (docs/STRIPE-MODES.md, version 2).
#
# WHAT IT DOES
#   - The organisation keeps a test key set AND a live key set, both checked
#     with Stripe before they are saved (no more test + live mix-ups), and a
#     default mode for new companies.
#   - Each company has its own mode. Switching one parks its customer and cards
#     of the old mode and brings back those of the new one; nothing is deleted.
#     A switch is refused while Stripe reports a payment of that company still
#     in progress, and anything that moves a company into LIVE needs the
#     administrator's password, typing LIVE, and a reason. Everything is in a
#     history.
#   - Every payment uses the keys of its company's mode; the Stripe webhook
#     uses the keys of the event's own mode, so payments that finish after a
#     switch are still recorded.
#   - /api/user/info tells the customer portal its company's mode and
#     publishable key (never a secret); the back office's companies list gets
#     each company's mode.
#   - The old "Add / Update Stripe Details" save goes through the same checks.
#
# Until the back office's Stripe screen is used, an organisation works exactly
# as it does today.
#
#   bash server/services-104/apply-stripe-modes.sh            # test on COPIES (and a throwaway database), change nothing
#   bash server/services-104/apply-stripe-modes.sh --apply    # also add the columns and tables, patch default-api, restart it
#
# The report-only run needs docker (it starts a throwaway MySQL 8.0 for the
# database tests and removes it afterwards).
#
# BACKING OUT: the last lines of --apply print the exact command. The added
# columns and tables stay (they are additive and unused without the code).
# A patched dist/ does not survive a rebuild of default-api - run this again
# after one. Marker: MCM_STRIPE_MODES_V2.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test copies, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/stripe-modes"
PATCHER="$KIT/patch_dist.py"
SCHEMA="$KIT/schema.cjs"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -f "$SCHEMA" ] && [ -d "$LIVE/dist" ] || die "missing $KIT or $LIVE/dist"
FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | awk '{print $2}')

copy_of_live() {
  mkdir -p "$1" && cp -a "$LIVE/dist" "$1/dist" || die "could not copy $LIVE/dist"
  ln -s "$LIVE/node_modules" "$1/node_modules"
}

say "1. the live files and the live database"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2>&1; RC=$?
sed 's/^/   /' "$WORK/live.check"
[ $RC = 0 ] || die "the live files are not what this patch was cut for. Nothing was changed."
node "$SCHEMA" "$LIVE" --check || die "the database could not be read. Nothing was changed."
CODE_TODO=1; grep -q 'would ' "$WORK/live.check" || CODE_TODO=0

say "2. on a copy of the live files"
copy_of_live "$WORK/copy"
D="$WORK/copy/dist"
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
for f in $FILES; do node --check "$D/$f" || die "$f does not parse after patching. The live files were not touched."; done
python3 "$PATCHER" "$D" --check | grep -q 'would ' && die "a second run would change the copy again - the patch is not repeatable"
echo "   patched, every file parses, a second run changes nothing"
run_tests() {
  local label="$1" file="$2"
  STRIPE_MODES_DIST="$D" node --test "$file" > "$WORK/t.out" 2>&1 || { grep -E '^not ok|^# (pass|fail)' "$WORK/t.out" | sed 's/^/   /'; die "$label failed on the patched copy. The live files were not touched."; }
  echo "   $label: $(grep -E '^# pass' "$WORK/t.out" | awk '{print $3}') passed, 0 failed"
}
run_tests "the decisions" "$KIT/test/decisions.test.cjs"
run_tests "the edited files" "$KIT/test/patched-files.test.cjs"
bash "$KIT/test/run-db-test.sh" "$D" > "$WORK/db.out" 2>&1; RC=$?
if [ $RC = 3 ]; then
  sed 's/^/   /' "$WORK/db.out" | tail -3
  die "the database tests could not be run here (they need docker). Nothing was changed."
fi
[ $RC = 0 ] || { grep -E '^not ok|^# (pass|fail)' "$WORK/db.out" | sed 's/^/   /'; die "the database tests failed on the patched copy. The live files were not touched."; }
echo "   the database tests (a throwaway MySQL 8.0, the live tables' definitions): $(grep -E '^# pass' "$WORK/db.out" | awk '{print $3}') passed, 0 failed"

# The fax settings patch edits one of the same files: both orders must work.
if [ -f "$HERE/org-telnyx/patch_dist.py" ]; then
  for order in "org-telnyx stripe-modes" "stripe-modes org-telnyx"; do
    rm -rf "$WORK/both"; copy_of_live "$WORK/both"
    for kit in $order; do python3 "$HERE/$kit/patch_dist.py" "$WORK/both/dist" > /dev/null || die "with the fax settings patch ($order): $kit could not be applied"; done
    for f in $FILES $(python3 "$HERE/org-telnyx/patch_dist.py" "$LIVE/dist" --list | awk '{print $2}'); do node --check "$WORK/both/dist/$f" || die "with the fax settings patch ($order): $f does not parse"; done
  done
  echo "   with the fax settings patch, in either order: both apply and every file parses"
fi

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
echo "   patch, then --restore: the originals, byte for byte, and the new files gone"

if [ $APPLY = 0 ]; then
  say "report only - the live files and the live database were not touched. Re-run with --apply."
  exit 0
fi

say "3. the columns and tables (additive; no row is changed)"
node "$SCHEMA" "$LIVE" --apply || die "the database could not be changed. The code was not touched."
node "$SCHEMA" "$LIVE" --check | grep -q "nothing to add" || die "the schema is not complete after adding it. The code was not touched."

if [ $CODE_TODO = 0 ]; then
  say "the live files already carry this patch - done"
  exit 0
fi

say "4. the code"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. They are kept beside each file as <file>.bak-stripemodes-$STAMP" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" | sed 's/^/   /' || { restore; die "the patcher did not finish on the live files; the originals were put back and nothing was restarted."; }
for f in $FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree; the originals were put back and nothing was restarted."; }; done
echo "   patched and parsing (originals kept as <file>.bak-stripemodes-$STAMP)"

pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The originals were put back."; }
echo "   default-api restarted"

say "5. is default-api up, with the new routes behind sign-in and the webhook answering as before?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "${2:-{\}}" "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  [ "$(probe /api/admin/stripe-modes/organisation)" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
ALL=1
for r in /api/admin/stripe-modes/organisation /api/admin/stripe-modes/switch /api/admin/organisation/add-stripe-details; do
  c=$(probe "$r"); echo "   POST $r with no session: $c"; [ "$c" = "401" ] || ALL=0
done
c=$(probe /api/payment/webhook/payment-status '{"livemode":false,"data":{"object":{}}}'); echo "   POST the Stripe webhook with an event naming no company: $c (422 is what it answered before)"
[ "$c" = "422" ] || ALL=0
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   process: ${STATE:-unknown} s"
if [ $UP = 0 ] || [ $ALL = 0 ] || ! echo "$STATE" | grep -q '^online'; then
  echo "   default-api is not answering as it should - putting the original code back"
  restore && pm2 restart default-api > /dev/null
  die "default-api did not come back on the patched files. The original code was put back and default-api restarted on it (the added columns stay, unused)."
fi

say "done"
echo "   Nothing changes for any organisation until its Stripe screen is used in the back office."
echo "   To back out the code:  python3 $PATCHER $LIVE/dist --restore $STAMP && pm2 restart default-api"
