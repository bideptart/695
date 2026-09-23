#!/usr/bin/env bash
# default-api's PrivateCallAuth knows exactly ONE internal service secret, so
# rotating that secret means changing every holder in the same instant. There
# are at least eleven holders on 104.194.8.181. Teach it a SECOND value,
# PRIVATE_CALL_SECRET_NEXT, so they can be moved across one at a time.
#
# The comparison was already constant time and is left exactly as it is. Only
# the set of accepted values changes, and only while both variables are set.
# With NEITHER set the middleware still refuses everything.
#
# This is the ACCEPTER half of the rotation. Accepters learn the new value
# FIRST; senders move afterwards. The two-phase procedure is section 8 of
# ../README.md. Nothing here rotates anything by itself.
#
# Live bytes: /var/www/prod/default-api/dist/middlewares/PrivateCallAuth.js,
# md5 6834e0a3b7495d91e29b233788714af8, read from 181 on 21 Sep 2026.
#
# Usage:
#   bash apply-default-private-call-dual-secret.sh              dry run. THE DEFAULT. Writes nothing.
#   bash apply-default-private-call-dual-secret.sh --apply      back up and edit, in one step
#   bash apply-default-private-call-dual-secret.sh --rollback   two-phase restore
#   bash apply-default-private-call-dual-secret.sh --root <dir> the deployment root
#
# Nothing here is approved for deploy. Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_PRIVATE_CALL_DUAL_SECRET_V1"
EDITS="e24_default_private_call_dual_secret.py"
TARGET="middlewares/PrivateCallAuth.js"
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
    -h|--help)  sed -n '2,25p' "$0"; exit 0 ;;
    *)          echo "REFUSED: unknown argument $1"; exit 2 ;;
  esac
  shift
done

if [ ! -f "$ENGINE" ] || [ ! -f "$SPEC" ]; then
  echo "REFUSED: this script needs $ENGINE and $SPEC beside it"; exit 2
fi
if [ ! -d "$ROOT" ]; then
  echo "REFUSED: --root $ROOT is not a directory"; exit 2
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
  echo "  This changes nothing until PRIVATE_CALL_SECRET_NEXT is set. Confirm the"
  echo "  running process's values by hash only, never by printing them:"
  echo "    tr '\\0' '\\n' < /proc/\$(pgrep -f 'default-api/dist' | head -1)/environ \\"
  echo "      | sed -n 's/^PRIVATE_CALL_SECRET_NEXT=//p' | tr -d '\\n' | md5sum"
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
if [ "$MODE" = "check" ] && [ $rc -eq 0 ]; then echo "  Dry run only. Re-run with --apply to write."; fi
if [ "$MODE" = "apply" ] && [ $rc -eq 0 ]; then
  echo ""
  echo "  A patched file on disk is NOT a patched file in the running process."
  echo "  pm2 restart default-api  is a DEPLOY and needs the owner's word."
fi
exit $rc
