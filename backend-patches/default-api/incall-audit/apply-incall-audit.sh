#!/usr/bin/env bash
#
# The receiving half of the in-call audit hop: POST /api/internal/audit/incall
# on default-api. STEP 1 - apply this BEFORE socket-api's e31
# (backend-patches/c1-guard-dist/apply-socket-incall-audit.sh), or every write
# from the relay fails (report mode: warns and proceeds; enforce mode:
# refuses) until this lands. Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md.
#
# RUN THE MIGRATION FIRST, on the real database, the owner's developer's step:
#   migrations/20260924120000-company-audit-logs-incall-columns.js
# adds actor_extension/domain/meta/refusal_code to company_audit_logs. This
# script checks those four columns exist before writing any file, and refuses
# if they do not - the model this patch installs declares them, and a row
# without them being droppable silently is the exact bug MCM_AUDIT_OUTCOME_V1
# already fixed once for outcome/status_code.
#
# Also requires audit-outcome (C9) already applied - EXPECTED_PRE in
# patch_incall_audit.py pins the POST-C9 md5 of services/AuditLogService.js
# and models/CompanyAuditLog.js, and refuses a pristine pre-C9 file.
#
# Host: 104.194.8.181 ("reliablesite"). Service: /var/www/prod/default-api.
#
# DEFAULT MODE IS --check. It reads and writes nothing.
# IT DOES NOT RESTART THE SERVICE.
#
# Usage:
#   bash apply-incall-audit.sh                    dry run. THE DEFAULT.
#   bash apply-incall-audit.sh --apply             back up and edit
#   bash apply-incall-audit.sh --rollback --apply  two-phase restore
#   bash apply-incall-audit.sh --root <dir>        default /var/www/prod/default-api/dist
#   bash apply-incall-audit.sh --db <schema>       default mycountrymobile_db
#   bash apply-incall-audit.sh --no-db-check       skip the column check - only
#                                                   for a copy with no database
#                                                   beside it, never --root
#                                                   /var/www/prod/default-api/dist
#
# Exit codes: 0 ok, 2 usage, 3 REFUSED, 4 failed.
set -u
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh" 2>/dev/null || echo /dev/null)"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="check"
ROOT="/var/www/prod/default-api/dist"
DB="mycountrymobile_db"
SKIP_DB_CHECK="no"
ROLLBACK="no"

while [ $# -gt 0 ]; do
  case "$1" in
    --check)        MODE="check" ;;
    --apply)        MODE="apply" ;;
    --rollback)      ROLLBACK="yes" ;;
    --root)         shift; ROOT="${1:-}" ;;
    --root=*)       ROOT="${1#--root=}" ;;
    --db)           shift; DB="${1:-}" ;;
    --no-db-check)  SKIP_DB_CHECK="yes" ;;
    -h|--help)      sed -n '2,34p' "$0"; exit 0 ;;
    *)              echo "REFUSED: unknown argument $1"; exit 2 ;;
  esac
  shift
done

if [ ! -d "$ROOT" ]; then
  echo "REFUSED: --root $ROOT is not a directory"
  exit 2
fi

echo "==============================================================================="
echo "  MCM_INCALL_AUDIT_V1 (default-api half)"
echo "  root    : $ROOT"
echo "  mode    : $MODE$([ "$ROLLBACK" = yes ] && echo ' --rollback')"
echo "==============================================================================="

if [ "$MODE" = "apply" ] && [ "$ROLLBACK" = "no" ]; then
  if [ "$SKIP_DB_CHECK" = "yes" ]; then
    if [ "$ROOT" = "/var/www/prod/default-api/dist" ]; then
      echo "REFUSING: --no-db-check against the live service."
      exit 2
    fi
    echo "WARNING: --no-db-check. The four columns were NOT verified."
  else
    MISSING=""
    for COLUMN in actor_extension domain meta refusal_code; do
      PRESENT="$(mysql -N -B -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='company_audit_logs' AND column_name='${COLUMN}';" 2>/dev/null)"
      echo "  ${DB}.company_audit_logs.${COLUMN} : $([ "$PRESENT" = "1" ] && echo present || echo MISSING)"
      [ "$PRESENT" = "1" ] || MISSING="$MISSING $COLUMN"
    done
    if [ -n "$MISSING" ]; then
      echo "REFUSED: these columns do not exist yet:$MISSING"
      echo "Run the migration first: migrations/20260924120000-company-audit-logs-incall-columns.js"
      exit 3
    fi
  fi
fi

if [ "$ROLLBACK" = "yes" ]; then
  ARGS="$ROOT --rollback"
  [ "$MODE" = "apply" ] && ARGS="$ARGS --apply"
  python3 "$HERE/patch_incall_audit.py" $ARGS
  exit $?
fi

if [ "$MODE" = "apply" ]; then
  python3 "$HERE/patch_incall_audit.py" "$ROOT" --apply
else
  python3 "$HERE/patch_incall_audit.py" "$ROOT"
fi
rc=$?
if [ $rc -eq 0 ] && [ "$MODE" = "apply" ]; then
  echo ""
  echo "  A patched file on disk is NOT a patched file in the running process."
  echo "  Restarting default-api is a DEPLOY and needs the owner's word."
  echo "  NEXT: apply socket-api's e31 (apply-socket-incall-audit.sh), THEN"
  echo "  restart default-api, THEN restart socket-api."
fi
exit $rc
