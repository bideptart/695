#!/usr/bin/env bash
# socket-api's internal HTTP gate tested the platform's service credential and
# then, on an UNSET PRIVATE_CALL_SECRET, returned ok:true - it failed OPEN. The
# previous step in the ORDER deletes the credential literal the process was
# actually running on, so after it the variable IS unset unless an operator set
# it first, and the only remaining test is the peer address, which accepts the
# docker bridge 172.17.* - six containers on this box.
#
# This patcher makes the credential test fail CLOSED, accept the rotation's
# second value (PRIVATE_CALL_SECRET_NEXT) beside the primary, and print one
# loud start-up line when neither is set. It never prints a value.
#
# NOTHING BREAKS TODAY. INTERNAL_CALL_ENFORCE and INTERNAL_WEBHOOK_ENFORCE both
# ship UNSET, which is report mode: the gate writes one would-refuse line and
# still calls next(). The behaviour changes only for an operator who turns a
# switch on without giving the process a secret.
#
# Closes D-R3(b) of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.
#
# It CHAINS ON the relay-allowlist step and refuses any other base by md5, exit 3.
#
# Usage:
#   bash apply-socket-internal-gate-fail-closed.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-internal-gate-fail-closed.sh --apply      back up and edit, in one step
#   bash apply-socket-internal-gate-fail-closed.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-internal-gate-fail-closed.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_INTERNAL_GATE_FAIL_CLOSED_V1"
EDITS="e27_socket_internal_gate_fail_closed.py"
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
    -h|--help)  sed -n '2,31p' "$0"; exit 0 ;;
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
  if ! grep -q "MCM_RELAY_FIELD_ALLOWLIST_V1" "$ROOT/$TARGET"; then
    echo "  The relay-allowlist step is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-relay-field-allowlist.sh first."
  fi
  echo ""
  echo "  BEFORE YOU FLIP EITHER SWITCH: the process must HOLD the secret, or the"
  echo "  credential test now says no to everything. Check it, printing only a hash:"
  echo "    tr '\\0' '\\n' < /proc/$(pgrep -f 'socket-api/dist/src/index.js' | head -1)/environ \\"
  echo "      | sed -n 's/^PRIVATE_CALL_SECRET=//p' | tr -d '\\n' | md5sum"
  echo "  d41d8cd98f00b204e9800998ecf8427e means the variable is EMPTY."
  echo "  After a restart the process prints one [MCM_INTERNAL_GATE] line when it is."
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
  echo "  pm2 restart socket-api  is a DEPLOY and needs the owner's word."
fi
exit $rc
