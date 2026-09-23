#!/usr/bin/env bash
# The platform's internal service credential is also a SOCKET LOGIN on
# socket-api, and inside ensureVerifiedUser it RETURNS EARLY - so the
# verification every call-control guard in this package stands on never runs.
#
# The previous step guarded it with the socket's real peer address and shipped
# in report mode because nobody could establish who legitimately uses it. The
# re-audit established it: NOBODY does. On 104.194.8.181, counts only,
# connectionTranscribe is 0 across every pm2 log, against a control of 31,362
# connectionRegister and 31,368 userType lines. Nothing has ever logged in this
# way, in the whole retained history.
#
# So this patcher REMOVES the login instead of guarding it harder. A token that
# matches the internal credential is refused as a socket login, whatever address
# it comes from. The peer address is still read and still logged, so the report
# period shows where such a login would have come from.
#
# Closes D-R5 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.
#
# REPORT-FIRST, ON ITS OWN SWITCH. TRANSCRIBE_LOGIN_REMOVED ships unset: one
# would-refuse line per attempt and the login still works. Only the literal word
# `enforce` refuses; a typo reports. It is separate from INTERNAL_SOCKET_ENFORCE
# because that switch also governs the peer test.
#
# It CHAINS ON the fail-closed step and refuses any other base by md5, exit 3.
#
# Usage:
#   bash apply-socket-transcribe-login-removed.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-transcribe-login-removed.sh --apply      back up and edit, in one step
#   bash apply-socket-transcribe-login-removed.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-transcribe-login-removed.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_TRANSCRIBE_LOGIN_REMOVED_V1"
EDITS="e30_socket_transcribe_login_removed.py"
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
  if ! grep -q "mcmSecretPrimary" "$ROOT/$TARGET"; then
    echo "  The fail-closed step is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-internal-gate-fail-closed.sh first."
  fi
  echo ""
  echo "  IT SHIPS IN REPORT. TRANSCRIBE_LOGIN_REMOVED is unset, so a credential"
  echo "  login still works and writes one would-refuse line. Watch a full working"
  echo "  day before flipping it, and read BOTH numbers:"
  echo "    grep -c socket-login-removed /root/.pm2/logs/socket-api-out-*.log   must be 0"
  echo "    grep -c connectionRegister   /root/.pm2/logs/socket-api-out-*.log   the control"
  echo "  If the first is not 0, something DOES use this login. Find it first."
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
