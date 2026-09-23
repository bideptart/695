#!/usr/bin/env bash
# chat-api prints the platform's internal service credential into a pm2 log
# file that every local account on the box can read - 247 times in
# /root/.pm2/logs/chat-api-out-2.log, mode 644, under a /root that is mode 0755.
#
# One statement does it: `console.log("MainApiService ~ config:", config)`
# inside MainApiService.callMainApi. node's inspector walks config.headers and
# prints `Authorization: 'Bearer Bearer <the credential>'` in full. Found
# read-only on 181 by loading the value into memory and printing only the part
# of each matching line BEFORE it - 247 of 247 lines, one distinct prefix.
#
# This patcher makes that line print the method, the url and the header NAMES
# with a fixed mask. Never a value. Never a length. Never a hash - a hash of a
# secret is a stable identifier for that secret and this log is world-readable.
#
# FIXING THIS IS A PRECONDITION FOR THE ROTATION. Rotating without it puts the
# NEW credential in the same file within hours. See ../README.md section 8.3,
# which also carries the operator steps for purging the two files that already
# hold the old one.
#
# Closes half of D-R2 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.
#
# Usage:
#   bash apply-chat-config-log-redaction.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-chat-config-log-redaction.sh --apply      back up and edit, in one step
#   bash apply-chat-config-log-redaction.sh --rollback   two-phase restore, verify everything first
#   bash apply-chat-config-log-redaction.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_CHAT_CONFIG_LOG_REDACTION_V1"
EDITS="e28_chat_config_log_redaction.py"
TARGET="src/index.js"
DEFAULT_ROOT="/var/www/prod/chat-api/dist"
SERVICE="chat-api on 104.194.8.181 (pm2)"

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
    -h|--help)  sed -n '2,32p' "$0"; exit 0 ;;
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
  echo "  pm2 restart chat-api  is a DEPLOY and needs the owner's word."
fi
exit $rc
