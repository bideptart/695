#!/usr/bin/env bash
# One-paste production switch-on for Licensing (T2 change; owner-approved 28 Oct 2026).
#
#   bash server/services-104/licensing/go-live.sh            # checks only: tells you what it would do
#   bash server/services-104/licensing/go-live.sh --go       # does it
#
# Order, stopping at the first failure:
#   1. Gate: no live calls, checked twice, two minutes apart (FreeSWITCH).
#   2. apply-licensing.sh --apply --also-wallet-atomic   (backs up the six tables it writes,
#      runs the additive migration, patches default-api, restarts it, probes, and restores the
#      old files itself if the probes fail)
#   3. apply-licensing.sh --smoke                          (read-only probes, pm2 status, error log)
#   4. backfill.js, REPORT-ONLY                            (gives every company its subscription;
#      nothing is written until you run it with --apply, shown at the end)
# Rollback at any point:  bash server/services-104/licensing/rollback.sh <STAMP>   (the STAMP is printed)
set -uo pipefail

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
GO=0
[ "${1:-}" = "--go" ] && GO=1
say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }

calls() { docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | grep -oE '^[0-9]+' | head -1; }

say "0. what this will do"
echo "   gate (no live calls x2) -> apply kit + wallet patch -> smoke -> backfill report-only"
[ "$GO" = 1 ] || { echo; echo "Checks only. Nothing was changed. Run again with --go to do it."; exit 0; }

say "1. gate: live calls must be 0, twice, two minutes apart"
c1=$(calls); echo "   first check:  ${c1:-unknown} live calls ($(date -u +%T))"
[ "${c1:-x}" = "0" ] || die "live calls are not 0 (or FreeSWITCH could not be read). Try again when it is quiet."
echo "   waiting 2 minutes..."; sleep 125
c2=$(calls); echo "   second check: ${c2:-unknown} live calls ($(date -u +%T))"
[ "${c2:-x}" = "0" ] || die "live calls are not 0 on the second check. Nothing was changed."

say "2. apply the kit (with the atomic wallet patch)"
bash "$KIT/apply-licensing.sh" --apply --also-wallet-atomic || die "the apply stopped (it restores its own files on a failed probe). Read the message above."

say "3. smoke checks"
bash "$KIT/apply-licensing.sh" --smoke || die "a smoke check failed. Consider: bash $KIT/rollback.sh <STAMP printed above> --apply"

say "4. backfill, report only"
( cd "$LIVE" && node dist/helpers/licensing/backfill.js ) || die "the backfill report failed. Nothing was written."

say "DONE"
echo "   Licensing is installed. Read the backfill report above, then write it with:"
echo "     cd $LIVE && node dist/helpers/licensing/backfill.js --apply"
echo "   The Licensing section in the admin menu starts working for each company as soon as it has been backfilled."
