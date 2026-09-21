#!/usr/bin/env bash
# socket-api stamps the verified tenant on EVERY event that can act on a channel.
#
# e14 stamped the two events that reach uuid_kill. The sweep in
# ../RESCUE-HANGUP-EVIDENCE.md found six more in the SAME nine-event loop that
# reach uuid_transfer, uuid_setvar, valet_park or `conference ... dial` with a
# browser-supplied identifier. This edit widens e14's own block to all eight,
# deletes the browser-named transfer aliases as well, and makes a refusal also
# emit `call-control-refused` - additively, so the documented
# `call-hangup-refused` contract is unchanged.
#
# Step 21 of the ORDER. It CHAINS ON the hang-up carrier (step 14) and refuses
# any other base: edits/e16_socket_callctl_identity.py pins the md5 the target
# must be on before this edit runs, and an unpinned base exits 3 untouched.
# This script deliberately names exactly one marker, so the check in
# tests/patch-marker-rollback-test.cjs can hold; the earlier steps are matched
# on their own log text instead.
#
# The stamp is UNCONDITIONAL. The refusal is not: HANGUP_IDENTITY_ENFORCE,
# default report, is the only thing that can turn a request away here, and it
# ships unset and is BLOCKED. Every field added is additive.
#
# socket-api is under pm2 on 104.194.8.181.
#
# Usage:
#   bash apply-socket-callctl-identity.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-callctl-identity.sh --apply         back up and edit, in one step
#   bash apply-socket-callctl-identity.sh --rollback      two-phase restore, verify everything first
#   bash apply-socket-callctl-identity.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_CALLCTL_IDENTITY_V1"
EDITS="e16_socket_callctl_identity.py"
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
  if ! grep -q "hangup-identity" "$ROOT/$TARGET"; then
    echo "  The hang-up carrier is NOT on this bundle: its hangup-identity log line"
    echo "  is absent. The ORDER puts apply-socket-hangup-identity.sh first - step 14."
  fi
  echo "  Check BEFORE enforcing: esl-manager must already carry this lane's other"
  echo "  half - grep its bundle for the call-control log line - or the stamp is"
  echo "  written and nothing reads it."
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
  echo "  It ships in REPORT mode: HANGUP_IDENTITY_ENFORCE is what refuses, it is"
  echo "  not set by applying this, and README section 4 BLOCKS setting it."
fi
exit $rc
