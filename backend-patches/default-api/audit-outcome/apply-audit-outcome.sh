#!/usr/bin/env bash
#
# STEP 2 OF 2 - the dist patch for the audit-trail outcome gap.
#
# RUN apply-audit-outcome-columns.sh --apply FIRST. This script checks that you
# did and refuses if you did not, because the model declares the two columns and
# an INSERT against a table without them fails - which would stop the audit
# trail recording anything at all.
#
# Host: 104.194.8.181 ("reliablesite"). Service: /var/www/prod/default-api.
#
# DEFAULT MODE IS --check. It reads and writes nothing.
#
# IT DOES NOT RESTART THE SERVICE. Installing files is not deploying. The
# owner's developer performs the deploy, per item and per occasion. Until the
# process is restarted the box goes on running the old code, and `--check`
# after a restart is how you tell.
#
# Run it twice. The second run prints ALREADY APPLIED and changes nothing.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

SELF="apply-audit-outcome.sh"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="check"
ROOT="/var/www/prod/default-api"
DB="mycountrymobile_db"
SKIP_DB_CHECK="no"

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check" ;;
    --apply) MODE="apply" ;;
    --root)  ROOT="${2:?--root needs a directory}"; shift ;;
    --db)    DB="${2:?--db needs a schema name}"; shift ;;
    # For patching a copy that has no database beside it. It prints a loud
    # warning and must never be used against /var/www/prod.
    --no-db-check) SKIP_DB_CHECK="yes" ;;
    -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
rule() { printf -- '---------------------------------------------------------------\n'; }

say "host    : $(hostname)"
say "service : ${ROOT}"
say "mode    : --${MODE}"
rule

# ---------------------------------------------------------- the ordering gate
if [ "${SKIP_DB_CHECK}" = "yes" ]; then
  if [ "${ROOT}" = "/var/www/prod/default-api" ]; then
    say "REFUSING: --no-db-check against the live service. That flag exists for"
    say "patching a copy, not for skipping the check that keeps the trail alive."
    exit 2
  fi
  say "WARNING: --no-db-check. The two columns were NOT verified."
  say "This is only safe because ${ROOT} is not the live service."
else
  MISSING=""
  for COLUMN in outcome status_code; do
    PRESENT="$(mysql -N -B -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='company_audit_logs' AND column_name='${COLUMN}';")"
    say "${DB}.company_audit_logs.${COLUMN} : $([ "${PRESENT}" = "1" ] && echo present || echo MISSING)"
    [ "${PRESENT}" = "1" ] || MISSING="${MISSING} ${COLUMN}"
  done
  if [ -n "${MISSING}" ]; then
    rule
    say "REFUSING: these columns do not exist yet:${MISSING}"
    say ""
    say "The model this patch installs declares them. Writing a row into a table"
    say "that has not got them fails, and the audit trail stops recording"
    say "anything - which is worse than the gap being fixed."
    say ""
    say "Do step 1 first:"
    say "  bash ${HERE}/apply-audit-outcome-columns.sh --check"
    say "  bash ${HERE}/apply-audit-outcome-columns.sh --apply"
    exit 3
  fi
fi
rule

# ------------------------------------------------------------------ the patch
# Backups are written by the patcher itself, in the same run, immediately
# before each file it replaces. node --check runs on every file it wrote, and
# anything that does not parse is rolled back before this script returns.
if [ "${MODE}" = "apply" ]; then
  python3 "${HERE}/patch_audit_outcome.py" --root "${ROOT}" --apply
  STATUS=$?
else
  python3 "${HERE}/patch_audit_outcome.py" --root "${ROOT}"
  STATUS=$?
fi

if [ "${STATUS}" -ne 0 ]; then
  rule
  say "The patch script exited ${STATUS}. Nothing was left half-written:"
  say "it restores every file it touched before returning non-zero."
  exit "${STATUS}"
fi

if [ "${MODE}" = "apply" ]; then
  rule
  say "NEXT, and it is not this script's to do:"
  say ""
  say "  1. Run this script again. It must print ALREADY APPLIED."
  say "  2. The owner approves the restart. Until then the service is still"
  say "     running the old code and the trail still records successes only."
  say "  3. The developer restarts default-api."
  say "  4. Prove it behaviourally, not by exit code. Open one call recording"
  say "     in the browser, then:"
  say ""
  say "     mysql -N -B -e \"SELECT created_at, action, outcome, status_code\\"
  say "       FROM ${DB}.company_audit_logs WHERE action='recordings.play'\\"
  say "       ORDER BY id DESC LIMIT 5;\""
  say ""
  say "     Before the restart that query returns nothing at all - 0 rows in"
  say "     five days against 527 rows for 22 other actions. A row with"
  say "     outcome='succeeded' and status_code=302 is the proof."
fi
