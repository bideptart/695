#!/usr/bin/env bash
# default-api lets an axios error carrying the platform's internal service
# credential escape SecurityAlertApiService, and it is dumped whole into
# /root/.pm2/logs/default-api-error-23.log - mode 644 - as
# `'x-secure-code': '<the credential>'`, twice.
#
# `x-secure-code` is set in exactly ONE place in default-api's whole dist:
# SecurityAlertApiService.getHeaders(), line 24. `request()` awaits axios and
# does not catch, so on any failure the AxiosError - which carries
# config.headers - propagates to whatever finally logs it.
#
# This patcher wraps that one call, strips `config` and `request` off the error
# and off `error.response`, and rethrows the SAME object, so the callers that
# read `error.response.status` and `error.response.data` keep working and a
# customer's 422 does not silently become a 503.
#
# FIXING THIS IS A PRECONDITION FOR THE ROTATION. See ../README.md section 8.3.
#
# Closes half of D-R2 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.
#
# Usage:
#   bash apply-default-alert-error-redaction.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-default-alert-error-redaction.sh --apply      back up and edit, in one step
#   bash apply-default-alert-error-redaction.sh --rollback   two-phase restore, verify everything first
#   bash apply-default-alert-error-redaction.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_ALERT_ERROR_REDACTION_V1"
EDITS="e29_default_alert_error_redaction.py"
TARGET="services/SecurityAlertApiService.js"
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
    -h|--help)  sed -n '2,30p' "$0"; exit 0 ;;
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
fi
exit $rc
