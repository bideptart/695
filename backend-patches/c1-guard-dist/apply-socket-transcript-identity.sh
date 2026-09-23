#!/usr/bin/env bash
# socket-api stamps the verified tenant on the TRANSCRIPT loop and on the QUEUE
# CACHE loop - the two loops in the bundle that reach a switch command and that
# no earlier edit in this chain touches.
#
# Row 12 of the sweep in ../RESCUE-HANGUP-EVIDENCE.md: `transcript`,
# `transcript-stop`, `transcript-restart` and `transcript-prerecorded` are
# accepted from any signed-in browser with NO call to ensureVerifiedUser, and
# the payload - including the browser's own `domain` - is forwarded to NATS
# `transcript.request` byte for byte. esl-manager then resolves a call from a
# platform-wide store and streams its audio to the transcriber. Row 16: the
# cache loop does the same for `callcenter_config queue load@domain`.
#
# Step 27 of the ORDER. It CHAINS ON the call-control carrier half (step 21)
# and refuses any other base: edits/e18_socket_transcript_identity.py pins the
# md5 the target must be on before this edit runs, and an unpinned base exits 3
# untouched. This script names exactly one marker so the check in
# tests/patch-marker-rollback-test.cjs can hold.
#
# The stamp is unconditional. The refusal is not: HANGUP_IDENTITY_ENFORCE is
# the existing switch, it ships unset, and anything but the exact word
# `enforce` writes one would-refuse line and lets the request through. A
# refusal uses the existing `call-control-refused` contract.
#
# Usage:
#   bash apply-socket-transcript-identity.sh             dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-transcript-identity.sh --apply     back up and edit, in one step
#   bash apply-socket-transcript-identity.sh --rollback  two-phase restore, verify everything first
#   bash apply-socket-transcript-identity.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_TRANSCRIPT_IDENTITY_V1"
EDITS="e18_socket_transcript_identity.py"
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
    -h|--help)  sed -n '2,33p' "$0"; exit 0 ;;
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
  if ! grep -q "call-control-refused" "$ROOT/$TARGET"; then
    echo "  The call-control carrier half is NOT on this bundle: call-control-refused"
    echo "  is absent. The ORDER puts apply-socket-callctl-identity.sh first - step 21."
  fi
  echo "  Check BEFORE enforcing: esl-manager must already carry this lane's other"
  echo "  half - grep its bundle for transcript-tenant - or every transcription"
  echo "  request arrives with a tenant nothing compares it to."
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
  echo "  It ships in REPORT mode: HANGUP_IDENTITY_ENFORCE is what refuses and"
  echo "  applying this does not set it."
fi
exit $rc
