#!/usr/bin/env bash
# socket-api's two internal HTTP relay routes, /api/v1/transfer-call and
# /api/v1/monitor-call, pass the WHOLE request body through to the call
# manager. The call manager decides "is this a server-stamped request" by
# reading one string, `tenant_proof`, out of that body. So anything that can
# reach those two routes can name any tenant and end or redirect any call.
#
# This patcher makes both routes COPY AN ALLOWLIST of operational fields and
# set the tenant themselves, from one dedicated field (`acting_for_domain`) and
# from nowhere else. A forged {tenant_proof, domain, allowed_queue_uuids} in a
# request body now reaches nothing at all.
#
# It also deletes `tenant_proof` on the `call-monitor` SOCKET event, the one
# accepted event that e14 and e18 between them never strip (D-R4). That one is
# inert today - the monitor guard does not read the stamp - and is fixed
# because the rule has to be true, not nearly true.
#
# Closes D-R3(a) and D-R4 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.
#
# THE ONE LEGITIMATE CALLER SENDS NO TENANT. Measured read-only on
# 104.194.8.181, 21 Sep 2026: default-api's `aiTransferCall` is the only caller
# of /api/v1/transfer-call, and the AI call agent behind it
# (/opt/mcm-livekit/services/call-agent/agent_runtime/db.py:337) sends exactly
# {uuid, type, value}. /api/v1/monitor-call has NO caller in default-api or
# tenant-api at all. So an internal transfer stays unstamped after this edit,
# exactly as it is unstamped before it - which also means
# HANGUP_TENANT_ENFORCE=enforce refuses an AI warm transfer TODAY. That is a
# rollout precondition, written into ../README.md section 8, not a regression
# introduced here.
#
# It CHAINS ON the transcribe-login step (the last socket-api step in the
# ORDER) and refuses any other base by md5, exit 3.
#
# Usage:
#   bash apply-socket-relay-field-allowlist.sh              dry run. THE DEFAULT. Writes nothing at all.
#   bash apply-socket-relay-field-allowlist.sh --apply      back up and edit, in one step
#   bash apply-socket-relay-field-allowlist.sh --rollback   two-phase restore, verify everything first
#   bash apply-socket-relay-field-allowlist.sh --root <dir> the deployment root (default below)
#
# Nothing here is approved for deploy. See ../README.md for the ORDER.
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed. Taken from the command,
# never read through a pipe.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
export PYTHONDONTWRITEBYTECODE=1

MARKER="MCM_RELAY_FIELD_ALLOWLIST_V1"
EDITS="e26_socket_relay_field_allowlist.py"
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
    -h|--help)  sed -n '2,42p' "$0"; exit 0 ;;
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
  if ! grep -q "MCM_INTERNAL_SOCKET_LOGIN_V1" "$ROOT/$TARGET"; then
    echo "  The transcribe-login step is NOT on this bundle. The ORDER puts"
    echo "  apply-socket-transcribe-login.sh first."
  fi
  echo ""
  echo "  AFTER THIS EDIT an internal relay must name the tenant it is acting for"
  echo "  in acting_for_domain. Nothing sends that field yet, so every relay call"
  echo "  logs one line with reason no-acting-for-domain and is ALLOWED while"
  echo "  INTERNAL_CALL_ENFORCE is unset. Count them before flipping anything:"
  echo "    grep -c 'no-acting-for-domain' /root/.pm2/logs/socket-api-out-*.log"
  echo "  and the control, which must be non-zero if the logger works at all:"
  echo "    grep -c 'relay-tenant' /root/.pm2/logs/socket-api-out-*.log"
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
fi
exit $rc
