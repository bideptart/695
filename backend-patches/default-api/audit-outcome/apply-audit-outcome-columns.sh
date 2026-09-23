#!/usr/bin/env bash
#
# STEP 1 OF 2 - the two columns the audit-outcome change depends on.
#
#   company_audit_logs.outcome       VARCHAR(12) NOT NULL DEFAULT 'succeeded'
#   company_audit_logs.status_code   SMALLINT UNSIGNED NULL
#
# RUN THIS BEFORE apply-audit-outcome.sh, AND NOT THE OTHER WAY ROUND.
#
# A denial recorded into a table with no outcome column is indistinguishable
# from a success, which is worse than not recording it. The dist patch script
# refuses to run until these two columns exist, so the ordering is enforced by
# the scripts and not only by this comment.
#
# Host: 104.194.8.181 ("reliablesite"). Schema: mycountrymobile_db - the only
# schema on the box that holds this table, confirmed 20 Sep 2026.
#
# DEFAULT MODE IS --check. It reads and changes nothing. You have to type
# --apply to change the database. Run it twice: the second run prints
# ALREADY APPLIED and does nothing.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

# Named rather than taken from $0, so the message is right even when the
# script is piped in over ssh (`ssh host 'bash -s -- --check' < this-file`).
SELF="apply-audit-outcome-columns.sh"
MODE="check"
DB="mycountrymobile_db"
TABLE="company_audit_logs"
BACKUP_DIR="/var/backups/mcm-audit-outcome"

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check" ;;
    --apply) MODE="apply" ;;
    --db) DB="${2:?--db needs a schema name}"; shift ;;
    -h|--help) sed -n '2,25p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
rule() { printf -- '---------------------------------------------------------------\n'; }

q() { mysql -N -B -e "$1"; }

say "host      : $(hostname)"
say "database  : ${DB}"
say "table     : ${TABLE}"
say "mode      : --${MODE}"
rule

if [ "$(q "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB}' AND table_name='${TABLE}';")" != "1" ]; then
  say "REFUSING: ${DB}.${TABLE} does not exist on this host."
  say "Nothing was changed."
  exit 3
fi

has_column() {
  [ "$(q "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='${TABLE}' AND column_name='$1';")" = "1" ]
}
has_index() {
  [ "$(q "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='${DB}' AND table_name='${TABLE}' AND index_name='$1';")" != "0" ]
}

HAS_OUTCOME=no;     has_column outcome     && HAS_OUTCOME=yes
HAS_STATUS=no;      has_column status_code && HAS_STATUS=yes
HAS_INDEX=no;       has_index company_audit_logs_company_outcome_time && HAS_INDEX=yes
ROWS="$(q "SELECT COUNT(*) FROM \`${DB}\`.\`${TABLE}\`;")"

say "outcome column      : ${HAS_OUTCOME}"
say "status_code column  : ${HAS_STATUS}"
say "outcome index       : ${HAS_INDEX}"
say "rows in table       : ${ROWS}"
rule

if [ "${HAS_OUTCOME}" = "yes" ] && [ "${HAS_STATUS}" = "yes" ] && [ "${HAS_INDEX}" = "yes" ]; then
  say "ALREADY APPLIED - both columns and the index are present. Nothing to do."
  exit 0
fi

# Built from what is missing, so a half-applied table finishes cleanly.
ALTERS=""
[ "${HAS_OUTCOME}" = "no" ] && ALTERS="${ALTERS}  ADD COLUMN \`outcome\` VARCHAR(12) NOT NULL DEFAULT 'succeeded' AFTER \`client_ip\`,\n"
[ "${HAS_STATUS}"  = "no" ] && ALTERS="${ALTERS}  ADD COLUMN \`status_code\` SMALLINT UNSIGNED NULL AFTER \`outcome\`,\n"
[ "${HAS_INDEX}"   = "no" ] && ALTERS="${ALTERS}  ADD INDEX \`company_audit_logs_company_outcome_time\` (\`company_uuid\`,\`outcome\`,\`created_at\`),\n"
SQL="ALTER TABLE \`${DB}\`.\`${TABLE}\`\n$(printf '%b' "${ALTERS}" | sed '$ s/,$/;/')"

say "The statement that would run:"
say ""
printf '%b\n' "${SQL}"
say ""
say "Existing rows keep outcome='succeeded'. That is not a guess: every row"
say "already in this table was written under the old 2xx-only rule, so a"
say "success is the only thing any of them could have been. status_code stays"
say "NULL on them, because NULL says 'not recorded' and 200 would be a lie."
rule

if [ "${MODE}" = "check" ]; then
  say "--check only. The database was NOT changed."
  say "To change it:  bash ${SELF} --apply"
  exit 0
fi

# The backup is taken in the same command that changes the table. A backup you
# have to remember to take separately is a backup that does not exist.
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="${BACKUP_DIR}/${TABLE}.${STAMP}.sql"
mkdir -p "${BACKUP_DIR}"
say "backing up to ${BACKUP} ..."
mysqldump --single-transaction --quick "${DB}" "${TABLE}" > "${BACKUP}"
BACKUP_BYTES="$(stat -c %s "${BACKUP}")"
if [ "${BACKUP_BYTES}" -lt 512 ]; then
  say "REFUSING: the backup is only ${BACKUP_BYTES} bytes, which is too small to"
  say "be a real dump of ${ROWS} rows. Nothing was altered."
  exit 4
fi
say "backup written: ${BACKUP_BYTES} bytes"

printf '%b\n' "${SQL}" | mysql

# Read it back from the database rather than trusting the exit code.
rule
AFTER_OUTCOME=no; has_column outcome     && AFTER_OUTCOME=yes
AFTER_STATUS=no;  has_column status_code && AFTER_STATUS=yes
AFTER_INDEX=no;   has_index company_audit_logs_company_outcome_time && AFTER_INDEX=yes
AFTER_ROWS="$(q "SELECT COUNT(*) FROM \`${DB}\`.\`${TABLE}\`;")"
say "outcome column      : ${AFTER_OUTCOME}"
say "status_code column  : ${AFTER_STATUS}"
say "outcome index       : ${AFTER_INDEX}"
say "rows in table       : ${AFTER_ROWS} (was ${ROWS})"

if [ "${AFTER_OUTCOME}" != "yes" ] || [ "${AFTER_STATUS}" != "yes" ] || [ "${AFTER_INDEX}" != "yes" ]; then
  say "FAILED - the table did not end up in the expected shape."
  say "Restore with:  mysql ${DB} < ${BACKUP}"
  exit 5
fi
if [ "${AFTER_ROWS}" != "${ROWS}" ]; then
  say "WARNING - the row count moved during the alter (${ROWS} -> ${AFTER_ROWS})."
  say "That is expected on a busy table; it is reported, not treated as failure."
fi

rule
say "APPLIED."
say "Rollback, if it is ever needed:"
say "  mysql ${DB} < ${BACKUP}"
say ""
say "Now, and only now, step 2:  bash apply-audit-outcome.sh --check"
