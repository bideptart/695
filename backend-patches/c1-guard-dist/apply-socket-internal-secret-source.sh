#!/usr/bin/env bash
# socket-api carries the platform's internal service secret as a STRING LITERAL
# compiled into its own bundle, as the fallback for PRIVATE_CALL_SECRET - and
# the running process is using that fallback, because the variable is not set.
# Delete the literal, read the secret from the environment only, accept a
# second value so it can be rotated without an outage, and compare it in
# constant time.
#
# Measured on 104.194.8.181 (mcm-api-new), read-only, 21 Sep 2026: the literal
# and default-api's live value are the SAME STRING - md5
# 4ba642f1fd8a9066e8650db4b23436e9, 259 bytes, compared by hash only, never
# printed. PRIVATE_CALL_SECRET is 0 in socket-api's .env (control PORT 1) and 0
# in its running process's /proc/<pid>/environ (61 variables present).
#
# THE ORDER IS NOT OPTIONAL. socket-api RUNS on that literal today, and also
# SENDS it. Applying this before the environment variable exists leaves it with
# no credential at all:
#
#   STEP A  set PRIVATE_CALL_SECRET in socket-api's environment to the value
#           default-api uses TODAY, restart socket-api. Nothing changes.
#   STEP B  run this patcher. Still nothing changes.
#   STEP C  only now rotate, two-phase, per ../README.md section 8.
#
# Step A is an OPERATOR step, not a file edit. It is written out as a numbered
# step with a verification command in README section 8, and that command prints
# a hash, never a value.
#
# It CHAINS ON the internal-call auth step (step 32 of the ORDER) and refuses
# any other base by md5, exit 3.
#
# Usage:
#   bash apply-socket-internal-secret-source.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-internal-secret-source.sh --apply      back up and edit, in one step
#   bash apply-socket-internal-secret-source.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-internal-secret-source.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_INTERNAL_SECRET_SOURCE_V1"
EDITS="e22_socket_internal_secret_source.py"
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
    -h|--help)  sed -n '2,41p' "$0"; exit 0 ;;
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
  if ! grep -q "mcmInternalGate" "$ROOT/$TARGET"; then
    echo "  The internal-call auth step is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-internal-call-auth.sh first - step 32."
  fi
  echo ""
  echo "  BEFORE YOU APPLY: socket-api must already HAVE PRIVATE_CALL_SECRET in its"
  echo "  environment, holding the value default-api uses today. This patcher deletes"
  echo "  the literal the process is running on. Check it, printing only a hash:"
  echo "    tr '\\0' '\\n' < /proc/\$(pgrep -f 'socket-api/dist/src/index.js' | head -1)/environ \\"
  echo "      | sed -n 's/^PRIVATE_CALL_SECRET=//p' | tr -d '\\n' | md5sum"
  echo "  It must print 4ba642f1fd8a9066e8650db4b23436e9 before rotation, and the NEW"
  echo "  value's hash after it. If it prints d41d8cd98f00b204e9800998ecf8427e the"
  echo "  variable is EMPTY and step A has not been done."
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
  echo "  On restart it prints one [MCM_INTERNAL_SECRET] line saying whether the"
  echo "  variable is set. It never prints the value. Read that line before"
  echo "  anything else, and rotate only after it says the secret is configured."
fi
exit $rc
