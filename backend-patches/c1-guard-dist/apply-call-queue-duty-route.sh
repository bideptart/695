#!/usr/bin/env bash
# POST /agent/duty names the contact centre it is about.
#
# LAST of the default-api duty chain. RequireWorkdayPermission THROWS AT
# MODULE LOAD on a key the box does not know, so every key this router
# names is checked against the live constants file before anything is
# written. Applying this before the constants patch is an outage.
#
# Usage:
#   bash apply-call-queue-duty-route.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-call-queue-duty-route.sh --apply         back up and edit, in one step
#   bash apply-call-queue-duty-route.sh --rollback      two-phase restore, verify everything first
#   bash apply-call-queue-duty-route.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_PE5_ROUTE_V1"
EDITS="e04_call_queue_duty_route.py"
TARGET="routers/callQueueRoute.js"
DEFAULT_ROOT="/var/www/prod/default-api/dist"
SERVICE="default-api on 104.194.8.181"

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
    -h|--help)  sed -n '2,14p' "$0"; exit 0 ;;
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
fi

if [ "$MODE" = "rollback" ]; then
  # Two phase, and the manifest decides what moves - never a guess.
  echo "  backups on disk for $MARKER:"
  ls -1 "$ROOT"/**/*.bak-"$MARKER"-* 2>/dev/null || find "$ROOT" -name "*.bak-$MARKER-*" -print 2>/dev/null | sed 's/^/    /'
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
exit $rc
