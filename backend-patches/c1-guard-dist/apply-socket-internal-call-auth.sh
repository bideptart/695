#!/usr/bin/env bash
# socket-api's InternalServerCall tests the Host header the CALLER writes.
# Replace it with the socket's real peer address AND the platform's internal
# service credential, and give the two routes that had no check at all one.
#
# Three lanes recorded this middleware as "UNREAD, only the .d.ts exists". It
# is compiled into the bundle and its rule is `req.hostname == "localhost"` or
# one of two 10.x prefixes - a header, not an address and not a secret. So the
# real rule is: anything that can open a socket to this port and claim to be
# localhost passes. Behind it sit POST /api/v1/transfer-call, which forces
# nothing and is full call redirection, and POST /api/v1/monitor-call.
#
# Whether the edge can route such a request was NOT tested and must not be.
# Nobody sent a request to this host.
#
# Step 30 of the ORDER, AND IT GOES AFTER THE SENDER (step 29,
# apply-default-socket-internal-sender.sh). Sender before requirer: if this
# landed first, the AI receptionist's warm transfer would stop the moment
# enforcement was turned on. It also CHAINS ON the transcript carrier half
# (step 27) and refuses any other base, exit 3.
#
# Two switches, both default REPORT and independent of each other:
#   INTERNAL_CALL_ENFORCE      the nineteen routes that already name this middleware
#   INTERNAL_WEBHOOK_ENFORCE   /api/update-asr and /api/v1/callcenter-update-webhook,
#                              which had NO check at all and whose legitimate
#                              machine caller is NOT established. Do not flip
#                              this one until report lines name a caller.
# Anything but the exact word `enforce` logs one would-refuse line and allows.
#
# PRIVATE_CALL_SECRET is NOT in socket-api's .env on 181 today (measured 0,
# control PORT 1). The credential test FAILS OPEN while it is unset - it logs
# secret-not-configured and allows - so a missing env var can never take these
# routes down. Giving socket-api the same value default-api already has is an
# ENV step in the ORDER, not a file edit.
#
# Usage:
#   bash apply-socket-internal-call-auth.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-internal-call-auth.sh --apply      back up and edit, in one step
#   bash apply-socket-internal-call-auth.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-internal-call-auth.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_INTERNAL_CALL_AUTH_V1"
EDITS="e21_socket_internal_call_auth.py"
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
    -h|--help)  sed -n '2,44p' "$0"; exit 0 ;;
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
  if ! grep -q "MCM_TRANSCRIPT_IDENTITY_V1" "$ROOT/$TARGET"; then
    echo "  The transcript carrier half is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-transcript-identity.sh first - step 27."
  fi
  echo "  SENDER BEFORE REQUIRER: default-api must already be sending the credential"
  echo "  - grep its dist/services/SocketApiService.js for MCM_SOCKET_INTERNAL_SENDER_V1"
  echo "  - and socket-api's .env must carry the same PRIVATE_CALL_SECRET, before"
  echo "  INTERNAL_CALL_ENFORCE is ever set to enforce."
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
  echo "  It ships in REPORT mode: INTERNAL_CALL_ENFORCE and INTERNAL_WEBHOOK_ENFORCE"
  echo "  are what refuse, and applying this sets neither."
fi
exit $rc
