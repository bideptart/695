#!/usr/bin/env bash
# tenant-api's PrivateCallAuth compares the platform's internal service secret
# with `===`, which stops at the first wrong byte and so leaks how much of a
# guess is right. It also knows exactly one value, so rotating that value means
# changing every holder in the same instant.
#
# Both sides are now hashed to a fixed length and compared with timingSafeEqual
# - the identical shape default-api's copy of this same middleware already uses,
# so the two accepters of ONE credential cannot drift apart - and a SECOND
# value, PRIVATE_CALL_SECRET_NEXT, is accepted beside the primary.
#
# THE ACCEPTED SET IS OTHERWISE UNCHANGED. The scheme is still not checked, on
# purpose: today any two-word Authorization header whose second word is the
# secret passes, and tightening that would change which callers work. It is
# recorded as OPEN in ../README.md rather than slipped in here.
#
# This is the ACCEPTER half of the rotation. Accepters learn the new value
# FIRST; senders move afterwards. Section 8 of ../README.md is the procedure.
#
# Live bytes: /var/www/prod/tenant-api/dist/middlewares/PrivateCallAuth.js,
# md5 4b26650cd2f7881d9f2c07474bedf940, read from 181 on 21 Sep 2026.
#
# Usage:
#   bash apply-tenant-private-call-dual-secret.sh              dry run. THE DEFAULT. Writes nothing.
#   bash apply-tenant-private-call-dual-secret.sh --apply      back up and edit, in one step
#   bash apply-tenant-private-call-dual-secret.sh --rollback   two-phase restore
#   bash apply-tenant-private-call-dual-secret.sh --root <dir> the deployment root
#
# Nothing here is approved for deploy. Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_TENANT_PRIVATE_CALL_DUAL_V1"
EDITS="e25_tenant_private_call_dual_secret.py"
TARGET="middlewares/PrivateCallAuth.js"
DEFAULT_ROOT="/var/www/prod/tenant-api/dist"
SERVICE="tenant-api on 104.194.8.181 (pm2)"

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
  echo "    tr '\\0' '\\n' < /proc/\$(pgrep -f 'tenant-api/dist' | head -1)/environ \\"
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
  echo "  pm2 restart tenant-api  is a DEPLOY and needs the owner's word."
fi
exit $rc
