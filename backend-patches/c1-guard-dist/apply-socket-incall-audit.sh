#!/usr/bin/env bash
# socket-api: audit every in-call verb (call-hangup, call-transfer, park-call,
# add-call-conf, remove-call-conf, conf-member-control) and the new
# record-control event (recording pause/resume/start/stop, reason required on
# pause/stop) BEFORE the NATS publish that tells esl-manager to act.
#
# Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md, including S3a (pause
# dispatches first and is audited in parallel; every other verb writes the
# audit row first, 1500ms timeout, timeout = failure).
#
# held-calls is READ-ONLY in this bundle (it answers the console strip's Take
# list) and is NOT audited by this edit - there is no hold/unhold ACTION
# event to audit. See edits/e31_socket_incall_audit.py.
#
# Step 27b of the ORDER - between step 27 (apply-socket-transcript-identity.sh,
# e18) and step 30 (apply-socket-internal-call-auth.sh, e21). CHAINS ON e18
# and refuses any other base, exit 3.
#
# INCALL_AUDIT_FAILCLOSED ships UNSET - report mode: an audit failure logs one
# would-refuse line and the verb proceeds. `enforce` is the only value that
# refuses. Flipping it needs a watch day with zero unexpected would-refuse
# lines, same standing rule as every switch in this chain.
#
# The receiving half is backend-patches/default-api/incall-audit/ - apply that
# FIRST (sender before requirer is the wrong order here since this is
# report-first, but the row has nowhere to land without it).
#
# Usage:
#   bash apply-socket-incall-audit.sh             dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-incall-audit.sh --apply     back up and edit, in one step
#   bash apply-socket-incall-audit.sh --rollback  two-phase restore, verify everything first
#   bash apply-socket-incall-audit.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_INCALL_AUDIT_V1"
EDITS="e31_socket_incall_audit.py"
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
    -h|--help)  sed -n '2,38p' "$0"; exit 0 ;;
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
  if ! grep -q "MCM_TRANSCRIPT_IDENTITY_V1" "$ROOT/$TARGET"; then
    echo "  The transcript carrier half is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-transcript-identity.sh first - step 27."
  fi
  echo "  Check BEFORE applying: backend-patches/default-api/incall-audit/ must"
  echo "  already be installed on default-api, or every write from this edit"
  echo "  fails (report mode: warns and proceeds; enforce mode: refuses)."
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
  echo "  It ships in REPORT mode: INCALL_AUDIT_FAILCLOSED is what refuses, and"
  echo "  applying this does not set it."
fi
exit $rc
