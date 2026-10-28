#!/usr/bin/env bash
# One-paste switch-on of "features follow the seat's plan" in REPORT mode
# (kit: server/services-104/licensing-seat-features, design docs/LICENSING-SEAT-FEATURES.md).
#
#   bash server/services-104/licensing/scripts/go-seat-features.sh         # DRY RUN: checks and the kit's own dry run; changes nothing
#   bash server/services-104/licensing/scripts/go-seat-features.sh --go    # does it
#
# Order, stopping at the first failure:
#   1. gate: no live calls, checked twice, two minutes apart (FreeSWITCH)
#   2. apply-seat-features.sh --apply     (backup, migration 002, patch, plain restart, probe;
#                                          it restores its own files if its probe fails)
#   3. LICENSING_SEAT_FEATURES=report appended to default-api's .env WITH a leading newline
#      (refused if the line is already there with another value)
#   4. pm2 restart default-api            (plain restart - never --update-env)
#   5. smoke: 401 probes without a session, pm2 online, error-log grep
# Report mode changes no behaviour; it logs what the seat's plan would allow.
# Rollback: remove the LICENSING_SEAT_FEATURES line, plain restart; then
#   bash server/services-104/licensing-seat-features/rollback.sh <STAMP> --apply
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SF="$(cd "$HERE/../../licensing-seat-features" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
ENVF="$LIVE/.env"
GO=0
for a in "$@"; do case "$a" in --go) GO=1 ;; *) echo "STOPPING: unknown argument '$a'. Use no argument (dry run) or --go." >&2; exit 2 ;; esac; done
say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
calls() { docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | grep -oE '^[0-9]+' | head -1; }
envv() { { grep -E "^$1=" "$ENVF" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }

[ -f "$SF/apply-seat-features.sh" ] || die "missing $SF/apply-seat-features.sh"
[ -f "$ENVF" ] || die "missing $ENVF"

say "0. what this will do"
echo "   gate (no live calls x2) -> apply-seat-features.sh --apply -> LICENSING_SEAT_FEATURES=report in .env -> plain restart -> smoke"
CUR=$(envv LICENSING_SEAT_FEATURES)
echo "   LICENSING_SEAT_FEATURES now: ${CUR:-unset}"
[ -z "$CUR" ] || [ "$CUR" = "report" ] || die "LICENSING_SEAT_FEATURES is already '$CUR' in $ENVF. This script only switches on report mode; change it by hand."

if [ $GO = 0 ]; then
  say "1. the seat-features kit's own dry run (patches a copy, runs its tests, changes nothing)"
  bash "$SF/apply-seat-features.sh" || die "the kit's dry run failed. Nothing was changed."
  echo
  echo "DRY RUN - nothing was changed. Run again with --go to do it."
  exit 0
fi

say "1. gate: live calls must be 0, twice, two minutes apart"
c1=$(calls); echo "   first check:  ${c1:-unknown} live calls ($(date -u +%T))"
[ "${c1:-x}" = "0" ] || die "live calls are not 0 (or FreeSWITCH could not be read). Try again when it is quiet."
echo "   waiting 2 minutes..."; sleep 125
c2=$(calls); echo "   second check: ${c2:-unknown} live calls ($(date -u +%T))"
[ "${c2:-x}" = "0" ] || die "live calls are not 0 on the second check. Nothing was changed."

say "2. apply the seat-features kit"
bash "$SF/apply-seat-features.sh" --apply || die "the apply stopped (it restores its own files on a failed probe). Read the message above."

say "3. LICENSING_SEAT_FEATURES=report"
if [ "$(envv LICENSING_SEAT_FEATURES)" = "report" ]; then
  echo "   already set"
else
  cp -a "$ENVF" "$ENVF.bak-seatfeatures-$(date -u +%Y%m%dT%H%M%SZ)" || die "could not back up $ENVF"
  printf '\nLICENSING_SEAT_FEATURES=report\n' >> "$ENVF" || die "could not write $ENVF"
  [ "$(envv LICENSING_SEAT_FEATURES)" = "report" ] || die "the line did not read back from $ENVF"
  echo "   written (with a leading newline); .env backed up beside it"
fi

say "4. plain restart"
pm2 restart default-api > /dev/null || die "pm2 could not restart default-api"
echo "   default-api restarted"

say "5. smoke"
PORT=$(envv PORT); PORT=${PORT:-3000}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$2"; }
UP=0
for _ in $(seq 1 40); do [ "$(code POST /api/company-license/list)" = "401" ] && { UP=1; break; }; sleep 1; done
BAD=0
[ $UP = 1 ] || BAD=1
for r in "POST /api/company-license/list" "GET /api/licensing/snapshot" "GET /api/user/info" "POST /api/user/current-plan-detail"; do
  a=$(code ${r% *} ${r#* }); printf '   %-40s %s\n' "$r" "$a"; [ "$a" = "401" ] || BAD=1
done
pm2 jlist 2>/dev/null | python3 -c 'import sys,json
ok=[p for p in json.load(sys.stdin) if p["name"]=="default-api" and p["pm2_env"]["status"]=="online"]
print("   default-api", "online" if ok else "NOT online"); sys.exit(0 if ok else 1)' || BAD=1
LOG=$(pm2 logs default-api --err --lines 200 --nostream 2>/dev/null | grep -iE 'seatPlan|SEAT_FEATURES|TypeError|ReferenceError|Cannot find module' | tail -10 || true)
if [ -n "$LOG" ]; then echo "   error log (review; may predate this window):"; echo "$LOG" | sed 's/^/     /'; fi
[ $BAD = 0 ] || die "smoke failed. Roll back: remove the LICENSING_SEAT_FEATURES line from $ENVF, pm2 restart default-api, then $SF/rollback.sh <STAMP printed above> --apply"
say "DONE - seat features are installed in REPORT mode"
echo "   Read what they would change in: pm2 logs default-api --out | grep -i seat"
