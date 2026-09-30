#!/usr/bin/env bash
# socket-api stamps the verified tenant on EVERY call-hangup, not only a rescue.
#
# V2. The independent security audit of 21 Sep bounced V1 as OPEN; this
# revision answers D-A1, D-A2, D-A3, D-A4 and D-A6 and also stamps
# `remove-call-conf`, the second event in the same loop that can kill a
# channel. `--rollback` still reverses a box carrying the previous generation:
# the edit description lists it, and the manifest decides which marker the
# file is checked for.
#
# Step 14 of the ORDER. It CHAINS ON the monitor-scope edit (step 8) and
# refuses any other base: edits/e14_socket_hangup_identity.py pins the md5 the
# target must be on before this edit runs, and an unpinned base exits 3
# untouched. This script deliberately names exactly one marker, so the check in
# tests/patch-marker-rollback-test.cjs can hold; the earlier step is matched on
# the helper it installs instead.
#
# The stamp is UNCONDITIONAL. The refusal is not: HANGUP_IDENTITY_ENFORCE,
# default report, is the only thing that can turn a hang-up away here, and it
# ships unset. Every field added is additive; nothing existing is dropped.
#
# socket-api is under pm2 on 104.194.8.181.
#
# Usage:
#   bash apply-socket-hangup-identity.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-hangup-identity.sh --apply         back up and edit, in one step
#   bash apply-socket-hangup-identity.sh --rollback      two-phase restore, verify everything first
#   bash apply-socket-hangup-identity.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_HANGUP_TENANT_V2"
EDITS="e14_socket_hangup_identity.py"
TARGET="src/index.js"
DEFAULT_ROOT="/var/www/prod/socket-api/dist"
SERVICE="socket-api on 104.194.8.181 (pm2)"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE="$HERE/edits/mcmsplice.py"
SPEC="$HERE/edits/$EDITS"

MODE="check"
ROOT="$DEFAULT_ROOT"
while [ $# -gt 0 ]; do
  case "$1" in
    --check)    MODE="check" ;;
    --apply)    MODE="apply" ;;
    --rollback) MODE="rollback" ;;
    --root)     shift; ROOT="${1:-}" ;;
    --root=*)   ROOT="${1#--root=}" ;;
    -h|--help)  sed -n '2,22p' "$0"; exit 0 ;;
    *)          echo "REFUSED: unknown argument $1"; exit 2 ;;
  esac
  shift
done

if [ ! -f "$ENGINE" ] || [ ! -f "$SPEC" ]; then
  echo "REFUSED: this script needs $ENGINE and $SPEC beside it"
  exit 2
fi
if [ ! -d "$ROOT" ]; then
  echo "REFUSED: --root $ROOT is not a directory"
  exit 2
fi

echo "==============================================================================="
echo "  $MARKER"
echo "  service : $SERVICE"
echo "  root    : $ROOT"
echo "  mode    : $MODE"
echo "==============================================================================="

if [ -f "$ROOT/$TARGET" ]; then
  echo "  $TARGET md5 now: $(md5sum "$ROOT/$TARGET" | cut -d' ' -f1)"
  if grep -q "$MARKER" "$ROOT/$TARGET"; then
    echo "  ALREADY APPLIED: $TARGET carries $MARKER"
  fi
  if ! grep -q "mcmMonitorScopeNow" "$ROOT/$TARGET"; then
    echo "  The monitor-scope edit is NOT on this bundle: mcmMonitorScopeNow is absent."
    echo "  This edit attaches the minted reach with that helper. Run"
    echo "  apply-socket-monitor-scope.sh first - step 8 of the ORDER."
  fi
fi

if [ "$MODE" = "rollback" ]; then
  echo "  backups on disk for $MARKER:"
  find "$ROOT" -name "*.bak-$MARKER-*" -print 2>/dev/null | sed 's/^/    /'
  python3 "$ENGINE" "$SPEC" rollback "$ROOT" "$HERE"
  rc=$?
  if [ $rc -ne 0 ]; then echo "  rollback did not complete (exit $rc). Nothing was left half done."; fi
  exit $rc
fi

python3 "$ENGINE" "$SPEC" "$MODE" "$ROOT" "$HERE"
rc=$?
if [ "$MODE" = "check" ] && [ $rc -eq 0 ]; then
  echo "  Dry run only. Re-run with --apply to write."
fi
if [ "$MODE" = "apply" ] && [ $rc -eq 0 ]; then
  echo ""
  echo "  A patched file on disk is NOT a patched file in the running process."
  echo "  Restarting socket-api is a DEPLOY and needs the owner's word."
  echo "  It ships in REPORT mode: HANGUP_IDENTITY_ENFORCE is what refuses, and"
  echo "  flipping it is BLOCKED until the website listens for call-hangup-refused."
fi
exit $rc
