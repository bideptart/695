#!/usr/bin/env bash
# esl-manager proves whose channel it is before uuid_audio_stream and
# uuid_setvar, proves whose contact centre it is before callcenter_config, and
# puts this package's tenant proof in FRONT of the other lane's
# conference-member decision without touching that lane's code.
#
# Row 12 of the sweep in ../RESCUE-HANGUP-EVIDENCE.md is the one that matters:
# a signed-in person of one company could start another company's call
# streaming to the transcriber, stop a transcription that was running, and have
# the text filed under a tenant of their choosing. The audio target itself is a
# string literal (ws://localhost:5555) that no browser can move, so this is a
# privacy and disruption defect, not audio exfiltration to an attacker.
# Row 16 is the queue cache. Row 9 is the conference-member gate in front.
#
# Step 28 of the ORDER, and it goes LAST of all. It CHAINS ON the call-control
# proving half (step 22) and refuses any other base:
# edits/e19_esl_transcript_tenant.py pins the md5 the target must be on before
# this edit runs, and an unpinned base exits 3 untouched. This script names
# exactly one marker so the check in tests/patch-marker-rollback-test.cjs can
# hold.
#
# Two switches, both default REPORT:
#   HANGUP_TENANT_ENFORCE   the tenant proof and the queue domain
#   MONITOR_QUEUE_ENFORCE   the reach, shared with the monitor guard
# Anything but the exact word `enforce` logs one would-refuse line and allows.
#
# THE PAYLOAD-SEEDED UUIDS ARE PROVED, NOT DELETED. transcript-stop with a
# foreign `callerUniqueId` reached `uuid_audio_stream <that uuid> pause` with no
# store lookup at all. Deleting that input looks right and is not: the
# CHANNEL_HANGUP handler's automatic cleanup passes ids the same way, and by
# then the call may already have left the store. So every id is put through the
# per-target proof instead, which is what this package's method says anyway.
#
# esl-manager is a SYSTEMD service, not pm2: systemctl restart esl-manager.
#
# Usage:
#   bash apply-esl-transcript-tenant.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-esl-transcript-tenant.sh --apply      back up and edit, in one step
#   bash apply-esl-transcript-tenant.sh --rollback   two-phase restore, verify everything first
#   bash apply-esl-transcript-tenant.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_TRANSCRIPT_TENANT_ESL_V1"
EDITS="e19_esl_transcript_tenant.py"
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
    -h|--help)  sed -n '2,43p' "$0"; exit 0 ;;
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
  if ! grep -q '__mcmCallCtl' "$ROOT/$TARGET"; then
    echo "  The call-control proving half is NOT on this bundle. The ORDER puts"
    echo "  apply-esl-callctl-tenant.sh first - step 22 - so one restart carries all of it."
  fi
  echo "  Check BEFORE enforcing: socket-api must already carry this lane's other"
  echo "  half - grep its bundle for mcmStampTenant - or every transcription"
  echo "  request arrives with no tenant and enforce refuses all of them."
  echo "  This path is BUSY: transcript.request ran 439 times in the seven days to"
  echo "  21 Sep on this host. Watch report mode for a full working day."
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
