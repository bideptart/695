#!/usr/bin/env bash
# esl-manager proves whose channel it is before uuid_transfer, uuid_setvar,
# valet_park and `conference ... dial` - not only before uuid_kill.
#
# The sweep in ../RESCUE-HANGUP-EVIDENCE.md left five paths open after the
# hang-up pair: call-transfer, call-seperate, add-call-conf, merge-call and
# park-call. Each took a BROWSER-supplied identifier with nothing comparing the
# target channel to the caller's tenant. This edit puts every one of those
# identifiers through the SAME per-target decision the hang-up guard already
# uses, proves a conference off switch state rather than off its name, refuses
# any browser string that could break out of an ESL command line or a dial
# string, and never lets a browser name a channel variable.
#
# Step 22 of the ORDER, and it goes LAST. It CHAINS ON the hang-up proving half
# (step 15) and refuses any other base: edits/e17_esl_callctl_tenant.py pins the
# md5 the target must be on before this edit runs, and an unpinned base exits 3
# untouched. This script deliberately names exactly one marker, so the check in
# tests/patch-marker-rollback-test.cjs can hold; the earlier steps are matched
# on their own log text instead.
#
# Two switches, both default REPORT:
#   HANGUP_TENANT_ENFORCE   the tenant proof, the conference and the arguments
#   MONITOR_QUEUE_ENFORCE   the reach, shared with the monitor guard
# Anything but the exact word `enforce` logs one would-refuse line and allows.
#
# esl-manager is a SYSTEMD service, not pm2: systemctl restart esl-manager.
#
# Usage:
#   bash apply-esl-callctl-tenant.sh                 dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-esl-callctl-tenant.sh --apply         back up and edit, in one step
#   bash apply-esl-callctl-tenant.sh --rollback      two-phase restore, verify everything first
#   bash apply-esl-callctl-tenant.sh --root <dir>    the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
# Keep the package clean: no __pycache__ beside the edit descriptions.
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_CALLCTL_TENANT_ESL_V1"
EDITS="e17_esl_callctl_tenant.py"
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
    -h|--help)  sed -n '2,36p' "$0"; exit 0 ;;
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
  if ! grep -q "hangup-tenant" "$ROOT/$TARGET"; then
    echo "  The hang-up proving half is NOT on this bundle: its hangup-tenant log line"
    echo "  is absent. The ORDER puts apply-esl-hangup-tenant.sh first - step 15 -"
    echo "  so one restart carries all three guards."
  fi
  echo "  Check BEFORE enforcing: socket-api must already carry this lane's other"
  echo "  half - grep its bundle for park-call beside hangup-identity - or every transfer,"
  echo "  merge, park and separation arrives with no tenant and enforce refuses all."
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
