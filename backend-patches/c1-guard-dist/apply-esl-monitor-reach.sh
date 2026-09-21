#!/usr/bin/env bash
# esl-manager intersects the caller's reach with the queue it reads off the channel.
#
# Step 11 of the ORDER, and it goes LAST: minter -> socket-api -> esl-manager.
# The reach is data.allowed_queue_uuids: absent refuses, null is every queue,
# [] is none, a list is those. Ships in REPORT mode; MONITOR_QUEUE_ENFORCE=enforce
# is what actually refuses.
#
# esl-manager is a SYSTEMD service, not pm2: systemctl restart esl-manager.
#
# Usage:
#   bash apply-esl-monitor-reach.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-esl-monitor-reach.sh --apply         back up and edit, in one step
#   bash apply-esl-monitor-reach.sh --rollback      two-phase restore, verify everything first
#   bash apply-esl-monitor-reach.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_C2_ESL_MONITOR_REACH_V1"
EDITS="e10_esl_monitor_reach.py"
TARGET="index.js"
DEFAULT_ROOT="/opt/esl-manager/lib"
SERVICE="esl-manager on 104.194.8.181 (systemd, NOT pm2)"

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
    -h|--help)  sed -n '2,20p' "$0"; exit 0 ;;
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

# What is on disk right now, before anything is decided.
if [ -n "$TARGET" ] && [ -f "$ROOT/$TARGET" ]; then
  echo "  $TARGET md5 now: $(md5sum "$ROOT/$TARGET" | cut -d' ' -f1)"
  if grep -q "$MARKER" "$ROOT/$TARGET"; then
    echo "  ALREADY APPLIED: $TARGET carries $MARKER"
  fi
  # The clash this lane exists to settle. The refusal itself is an anchor in
  # e10_esl_monitor_reach.py, so it holds for --check too; this is only the
  # friendlier message. Matched on the retired guard's own log text rather than
  # its marker, so this script names exactly one marker.
  if grep -q "no monitor_scope on the request" "$ROOT/$TARGET"; then
    echo "  This bundle already carries the RETIRED S-3 monitor guard, which"
    echo "  reads data.monitor_scope - a field nothing sends. Roll that one off"
    echo "  first. See ../contact-center-authz/RETIRED-patch_esl_monitor_queue.md"
  fi
fi

if [ "$MODE" = "rollback" ]; then
  # Two phase, and the manifest decides what moves - never a guess.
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
  echo "  systemctl restart esl-manager  is a DEPLOY and needs the owner's word."
  echo "  It ships in REPORT mode: MONITOR_QUEUE_ENFORCE is what refuses."
fi
exit $rc
