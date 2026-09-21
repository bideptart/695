#!/usr/bin/env bash
# The platform's internal service credential is also a SOCKET LOGIN on
# socket-api, in two places - and one of them, inside ensureVerifiedUser,
# RETURNS EARLY, so the verification every call-control guard in this package
# stands on never runs. Require the socket's real peer address as well as the
# credential, and compare the credential in constant time.
#
# Both sites used `===` against a value that, before the previous step, was a
# string literal compiled into this same bundle. Anyone holding that literal
# was a valid socket login.
#
# WHO LEGITIMATELY USES IT IS NOT ESTABLISHED. Measured on 104.194.8.181,
# read-only, 21 Sep 2026: `transcribe-con` appears ONLY in socket-api's own
# bundle across all of /opt, /var/www/prod and /etc/freeswitch (control
# `socket.io`, 17 files), and only in the committed replica in this repository
# (control `socket.io`, three files under src/). The consumer may be off-host.
#
# THAT IS WHY IT SHIPS IN REPORT MODE. INTERNAL_SOCKET_ENFORCE is unset: a
# socket that would be refused is logged with its peer address and allowed.
# Watch a full working day of those lines and let them name the caller BEFORE
# flipping anything. Anything but the exact word `enforce` reports and allows.
#
# It CHAINS ON the environment-only secret step and refuses any other base by
# md5, exit 3.
#
# Usage:
#   bash apply-socket-transcribe-login.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-transcribe-login.sh --apply      back up and edit, in one step
#   bash apply-socket-transcribe-login.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-transcribe-login.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_INTERNAL_SOCKET_LOGIN_V1"
EDITS="e23_socket_transcribe_login.py"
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
    -h|--help)  sed -n '2,34p' "$0"; exit 0 ;;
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
  if ! grep -q "mcmInternalTokenOk" "$ROOT/$TARGET"; then
    echo "  The environment-only secret step is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-internal-secret-source.sh first."
  fi
  echo ""
  echo "  A LOOPBACK PEER ONLY MEANS THE REAL CLIENT WHILE NOTHING PROXIES THIS PORT."
  echo "  Measured on 181 on 21 Sep: no enabled nginx site mentions 3003. Check again"
  echo "  before enforcing, and do not accept a forwarded header instead:"
  echo "    grep -rln 3003 /etc/nginx/sites-enabled/   # must print nothing"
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
  echo "  It ships in REPORT mode: INTERNAL_SOCKET_ENFORCE is what refuses, and"
  echo "  applying this does not set it. Watch for lines with"
  echo "  \"kind\":\"internal-socket\" for a full working day first."
fi
exit $rc
