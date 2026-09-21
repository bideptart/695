#!/usr/bin/env bash
# esl-manager proves whose call it is before uuid_kill.
#
# V2. The independent security audit of 21 Sep bounced V1 as OPEN. This
# revision decides EVERY uuid the handler can kill, not just the one the
# request named; requires a server stamp before it trusts a tenant; takes
# own-leg identity only from that stamp; and guards the second kill path,
# `removeCallToConf`. `--rollback` still reverses a box carrying the previous
# generation: the edit description lists it, and the manifest decides which
# marker the file is checked for.
#
# Step 15 of the ORDER, and it goes LAST: minter -> socket-api -> esl-manager
# reach -> this. It CHAINS ON the monitor-reach edit (step 11) and refuses any
# other base: edits/e15_esl_hangup_tenant.py pins the md5 the target must be on
# before this edit runs, and an unpinned base exits 3 untouched. This script
# deliberately names exactly one marker, so the check in
# tests/patch-marker-rollback-test.cjs can hold; the earlier step and the
# socket-api half are matched on their own log text instead.
#
# Two switches, both default REPORT:
#   HANGUP_TENANT_ENFORCE   the tenant proof and the unreadable-channel case
#   MONITOR_QUEUE_ENFORCE   the reach, shared with the monitor guard
# Anything but the exact word `enforce` logs one would-refuse line and allows.
#
# esl-manager is a SYSTEMD service, not pm2: systemctl restart esl-manager.
#
# Usage:
#   bash apply-esl-hangup-tenant.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-esl-hangup-tenant.sh --apply         back up and edit, in one step
#   bash apply-esl-hangup-tenant.sh --rollback      two-phase restore, verify everything first
#   bash apply-esl-hangup-tenant.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_HANGUP_TENANT_ESL_V2"
EDITS="e15_esl_hangup_tenant.py"
TARGET="index.js"
DEFAULT_ROOT="/opt/esl-manager/lib"
SERVICE="esl-manager on 104.194.8.181 (systemd, NOT pm2)"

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
  if ! grep -q "monitor-queue" "$ROOT/$TARGET"; then
    echo "  The monitor-reach edit is NOT on this bundle: its monitor-queue log line"
    echo "  is absent. The ORDER puts apply-esl-monitor-reach.sh first - step 11 -"
    echo "  so one restart carries both guards."
  fi
  echo "  Check BEFORE enforcing: socket-api must already carry this lane's other"
  echo "  half - grep its bundle for hangup-identity - or every hang-up arrives with"
  echo "  no tenant and enforce refuses all of them."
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
  echo "  systemctl restart esl-manager  is a DEPLOY and needs the owner's word."
  echo "  It ships in REPORT mode: HANGUP_TENANT_ENFORCE and MONITOR_QUEUE_ENFORCE"
  echo "  are what refuse, and neither is set by applying this."
fi
exit $rc
