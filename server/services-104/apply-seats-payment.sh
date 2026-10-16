#!/usr/bin/env bash
# Add people: no seat without a payment the server has verified
# (MCM_SEATS_PAYMENT_V1).
#
# THE FAULT (verified on live 15 Oct 2026)
#   POST /api/user/add-member skipped creating the Stripe PaymentIntent when
#   the body carried payment.status, and created the people and raised
#   companies.licenses when it said "confirmed". Nothing asked Stripe: anyone
#   who can add people could add paid seats without paying.
#
# WHAT IT DOES
#   - A browser-confirmed payment (3-D Secure) is RETRIEVED from Stripe with
#     the company's own Stripe mode keys and must be: succeeded, the amount the
#     server works out (tax included), usd, the company's customer, and carry
#     this company / add_member / the seat count / the tax calculation / the
#     same people in the metadata this server wrote. Otherwise 402.
#   - Each PaymentIntent pays once: new table payment_intent_uses, UNIQUE on
#     payment_intent_id, written in the same transaction as the people and the
#     licence count. Reuse: 409.
#   - People + licence count + use record in ONE transaction, the company row
#     locked and the seats counted again inside it (two requests cannot take
#     the same free seat; the licence count is no longer a stale read + 1).
#   - The transaction is no longer left open on the 3-D Secure path.
#   - Refusals are written to company_audit_logs (ids and codes only).
#   No portal change: add-people already sends payment_intent_id.
#
#   bash server/services-104/apply-seats-payment.sh                    # test on COPIES (and a throwaway database), change nothing
#   bash server/services-104/apply-seats-payment.sh --apply            # add the table, back up, patch default-api, restart it, verify
#   bash server/services-104/apply-seats-payment.sh --restore <stamp>  # put the code back (the table stays; it is harmless)
#
# The report-only run needs docker (a throwaway MySQL 8.0 on an --internal
# network gets the live table DEFINITIONS - no rows - and is removed after).
#
# NOTE: this edits controllers/UserController.js, which Kit A (admin scope)
# and stripe-modes also edit. Their --rollback/--restore put back THEIR
# backups, which predate this patch: after any of those, run this again.
# A rebuild of default-api's dist also removes it. Marker: MCM_SEATS_PAYMENT_V1.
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
KIT="$HERE/seats-payment"
PATCHER="$KIT/patch_dist.py"
SCHEMA="$KIT/schema.cjs"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -f "$SCHEMA" ] && [ -d "$LIVE/dist" ] || die "missing $KIT or $LIVE/dist"
FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | awk '{print $2}')
PORT=$( { grep -E '^APP_PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "${2:-{\}}" "http://127.0.0.1:$PORT$1"; }
pm2_state() {
  pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null
}
healthy() {
  local up=0
  for _ in $(seq 1 40); do
    [ "$(probe /api/user/add-member)" = "401" ] && { up=1; break; }
    sleep 1
  done
  sleep 3
  [ $up = 1 ] || return 1
  local c; c=$(probe /api/user/add-member '{"users":[],"payment":{"status":"confirmed"}}')
  echo "   POST /api/user/add-member with no session (forged body): $c"
  [ "$c" = "401" ] || return 1
  local st; st=$(pm2_state); echo "   process: ${st:-unknown} s"
  echo "$st" | grep -q '^online'
}

if [ "$MODE" = restore ]; then
  say "putting the code back (stamp $RSTAMP)"
  python3 "$PATCHER" "$LIVE/dist" --restore "$RSTAMP" || die "the originals could not be put back; they are beside each file as <file>.bak-seatspay-$RSTAMP"
  pm2 restart default-api > /dev/null || die "pm2 could not restart default-api"
  healthy && echo "   restored and healthy. The table payment_intent_uses stays (unused). To remove it while empty: node $SCHEMA $LIVE --drop" \
          || die "restored, but default-api is not answering as it should - check: pm2 logs default-api"
  exit 0
fi

copy_of_live() {
  mkdir -p "$1" && cp -a "$LIVE/dist" "$1/dist" || die "could not copy $LIVE/dist"
  ln -s "$LIVE/node_modules" "$1/node_modules"
}

say "1. the live files and the live database (read only)"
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
echo "   patched, every file parses (node --check), a second run changes nothing"

SEATS_DIST="$D" node --test "$KIT/test/decisions.test.cjs" > "$WORK/t.out" 2>&1 || { grep -E '^not ok|^# (pass|fail)' "$WORK/t.out" | sed 's/^/   /'; die "the decisions failed on the patched copy. The live files were not touched."; }
echo "   the decisions: $(grep -E '^# pass' "$WORK/t.out" | awk '{print $3}') passed, 0 failed"

bash "$KIT/test/run-db-test.sh" "$D" > "$WORK/db.out" 2>&1; RC=$?
if [ $RC = 3 ]; then
  sed 's/^/   /' "$WORK/db.out" | tail -3
  die "the database tests could not be run here (they need docker and mysqldump). Nothing was changed."
fi
[ $RC = 0 ] || { grep -E '^not ok|^# (pass|fail)|STOPPING' "$WORK/db.out" | sed 's/^/   /'; die "the database tests failed on the patched copy. The live files were not touched."; }
grep -q '^ok - --drop refused' "$WORK/db.out" || die "the table's --drop did not refuse while it held rows"
echo "   add-member end to end (a throwaway MySQL with the live table definitions, fake Stripe, --internal network):"
echo "   $(grep -E '^# pass' "$WORK/db.out" | awk '{print $3}') passed, 0 failed; the migration added the table, a second run added nothing, --drop refused while rows exist"

# The other kits that edit the same file still see themselves as installed.
if [ -f "$HERE/admin-scope-hardening/patch_dist.py" ]; then
  OUT=$(python3 "$HERE/admin-scope-hardening/patch_dist.py" "$D" --dry-run 2>&1) || die "admin scope hardening's dry run failed on the patched copy: $OUT"
  [ -z "$OUT" ] || die "admin scope hardening would change the patched copy again: $OUT"
fi
if [ -f "$HERE/stripe-modes/patch_dist.py" ]; then
  python3 "$HERE/stripe-modes/patch_dist.py" "$D" --check | grep -q 'would ' && die "stripe-modes would change the patched copy again"
fi
for m in MCM_ADMIN_SCOPE_HARDENING_V1 MCM_STRIPE_MODES_V2 MCM_NUMBERS_ROUND3_V1 MCM_LOG_REDACTION_V1; do
  if grep -q "$m" "$LIVE/dist/controllers/UserController.js"; then
    grep -q "$m" "$D/controllers/UserController.js" || die "the patch lost $m from UserController.js"
  fi
done
echo "   admin scope hardening and stripe-modes still report already installed; their markers are kept"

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
echo "   patch, then --restore: the originals, byte for byte, and the new file gone"

if [ "$MODE" = check ]; then
  say "report only - the live files and the live database were not touched. Re-run with --apply."
  exit 0
fi

say "3. the table payment_intent_uses (additive; no existing row is changed)"
node "$SCHEMA" "$LIVE" --apply || die "the database could not be changed. The code was not touched."
node "$SCHEMA" "$LIVE" --check | grep -q "nothing to add" || die "the table is not there after adding it. The code was not touched."

if [ $CODE_TODO = 0 ]; then
  say "the live files already carry this patch - done"
  exit 0
fi

say "4. the code"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. They are kept beside each file as <file>.bak-seatspay-$STAMP" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" | sed 's/^/   /' || { restore; die "the patcher did not finish on the live files; the originals were put back and nothing was restarted."; }
for f in $FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree; the originals were put back and nothing was restarted."; }; done
echo "   patched and parsing (originals kept as <file>.bak-seatspay-$STAMP)"
pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The originals were put back."; }
echo "   default-api restarted"

say "5. is default-api up, with add-member still behind sign-in?"
if ! healthy; then
  echo "   default-api is not answering as it should - putting the original code back"
  restore && pm2 restart default-api > /dev/null
  healthy > /dev/null && echo "   restored and healthy" || echo "   STILL NOT HEALTHY - check: pm2 logs default-api"
  die "default-api did not come back on the patched files. The original code was put back (the added table stays, unused)."
fi

say "done - INSTALLED $STAMP"
echo "   To back out the code:  bash $HERE/apply-seats-payment.sh --restore $STAMP"
