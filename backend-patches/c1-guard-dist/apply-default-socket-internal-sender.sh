#!/usr/bin/env bash
# default-api SENDS the platform's internal service credential on every call
# into socket-api. THE SENDER, AND IT GOES BEFORE THE REQUIRER.
#
# socket-api's internal HTTP routes are about to require
# `Authorization: Bearer <PRIVATE_CALL_SECRET>` (step 30,
# apply-socket-internal-call-auth.sh). default-api sends no credential at all
# today: measured in dist/services/SocketApiService.js on 181, `Authorization`
# 0 and `PRIVATE_CALL_SECRET` 0, against the control `axios`, present. Its
# `callSocketApi` builds an axios config with no `headers` key.
#
# The credential is the platform's own, not a new one:
# default-api's middlewares/PrivateCallAuth.js already enforces exactly this
# header and this secret. This edit sends what that middleware already accepts.
#
# Step 29 of the ORDER. On its own it changes NO behaviour: it adds a header
# that nothing checks yet. That is the whole point of running it first - the
# AI receptionist's warm transfer through POST /api/v1/transfer-call keeps
# working when the requirer lands.
#
# Usage:
#   bash apply-default-socket-internal-sender.sh              dry run. THE DEFAULT. Writes nothing.
#   bash apply-default-socket-internal-sender.sh --apply      back up and edit, in one step
#   bash apply-default-socket-internal-sender.sh --rollback   two-phase restore, verify first
#   bash apply-default-socket-internal-sender.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_SOCKET_INTERNAL_SENDER_V1"
EDITS="e20_default_socket_internal_sender.py"
TARGET="services/SocketApiService.js"
DEFAULT_ROOT="/var/www/prod/default-api/dist"
SERVICE="default-api on 104.194.8.181 (pm2)"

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
  echo "  This adds a header nothing checks yet. Run it BEFORE step 30, never after."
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
  echo "  pm2 restart default-api  is a DEPLOY and needs the owner's word."
  echo "  It adds a request header and refuses nothing. The requirer is step 30."
fi
exit $rc
