#!/usr/bin/env bash
#
# STEP 0.1b - widen the column the recordings audit rule actually writes into.
#
#   company_audit_logs.entity_uuid   VARCHAR(36) -> VARCHAR(255)
#
# WHY. `MEDIA_RULES` records a recording open with
# `entity: (r) => r.params?.file_name` - a FILE NAME, not a uuid - and the
# column is varchar(36). Every `recordings.play` insert throws "Data too long
# for column 'entity_uuid' at row 1". The insert is caught, so nothing 500s,
# but C9's headline outcome is false for recordings until this lands.
#
# NOT CLIPPED IN AuditLogService.js. `entity_uuid` is what an auditor follows
# back to the thing that was touched, it is a KEY column, and a clipped file
# name is a broken reference that also makes two recordings index as one.
#
# The same change as migrations/20260922093000-company-audit-logs-entity-uuid-width.js,
# in the shape this host can run. Read that file for the full reasoning.
#
# Host: 104.194.8.181 ("reliablesite"). Schema: mycountrymobile_db.
#
# DEFAULT MODE IS --check. It reads and changes nothing. You have to type
# --apply to change the database. Run it twice: the second run prints
# ALREADY APPLIED and does nothing.
#
# --reverse narrows the column back to 36, and REFUSES if any stored value
# would not fit. Truncating audit evidence is not a rollback.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

SELF="apply-entity-uuid-width.sh"
MODE="check"
DB="mycountrymobile_db"
TABLE="company_audit_logs"
COLUMN="entity_uuid"
WIDE=255
NARROW=36
BACKUP_DIR="/var/backups/mcm-audit-outcome"

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check" ;;
    --apply) MODE="apply" ;;
    --reverse) MODE="reverse" ;;
    --db) DB="${2:?--db needs a schema name}"; shift ;;
    -h|--help) sed -n '2,30p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
rule() { printf -- '---------------------------------------------------------------\n'; }
q() { mysql -N -B -e "$1"; }

say "host      : $(hostname)"
say "database  : ${DB}"
say "column    : ${TABLE}.${COLUMN}"
say "mode      : --${MODE}"
rule

if [ "$(q "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB}' AND table_name='${TABLE}';")" != "1" ]; then
  say "REFUSING: ${DB}.${TABLE} does not exist on this host."
  say "Nothing was changed."
  exit 3
fi

read_width()     { q "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='${TABLE}' AND column_name='${COLUMN}';"; }
read_nullable()  { q "SELECT IS_NULLABLE FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='${TABLE}' AND column_name='${COLUMN}';"; }
read_collation() { q "SELECT COLLATION_NAME FROM information_schema.columns WHERE table_schema='${DB}' AND table_name='${TABLE}' AND column_name='${COLUMN}';"; }

WIDTH="$(read_width)"
if [ -z "${WIDTH}" ]; then
  say "REFUSING: ${TABLE}.${COLUMN} does not exist. Nothing was changed."
  exit 3
fi
NULLABLE="$(read_nullable)"
COLLATION="$(read_collation)"
ROWS="$(q "SELECT COUNT(*) FROM \`${DB}\`.\`${TABLE}\`;")"
OVER="$(q "SELECT COUNT(*) FROM \`${DB}\`.\`${TABLE}\` WHERE CHAR_LENGTH(\`${COLUMN}\`) > ${NARROW};")"
LONGEST="$(q "SELECT COALESCE(MAX(CHAR_LENGTH(\`${COLUMN}\`)),0) FROM \`${DB}\`.\`${TABLE}\`;")"

say "current width       : varchar(${WIDTH})"
say "nullable            : ${NULLABLE}"
say "collation           : ${COLLATION}"
say "rows in table       : ${ROWS}"
say "longest stored value: ${LONGEST} characters"
say "rows over ${NARROW} chars  : ${OVER}"
rule

NULLSQL="NULL"; [ "${NULLABLE}" = "NO" ] && NULLSQL="NOT NULL"
alter_to() {
  printf 'ALTER TABLE `%s`.`%s`\n  MODIFY COLUMN `%s` VARCHAR(%s) CHARACTER SET utf8mb4 COLLATE %s %s;\n' \
    "${DB}" "${TABLE}" "${COLUMN}" "$1" "${COLLATION}" "${NULLSQL}"
}

# ---- reverse -------------------------------------------------------------
if [ "${MODE}" = "reverse" ]; then
  if [ "${WIDTH}" -le "${NARROW}" ]; then
    say "ALREADY REVERSED - the column is varchar(${WIDTH}). Nothing to do."
    exit 0
  fi
  if [ "${OVER}" != "0" ]; then
    say "REFUSING to narrow to varchar(${NARROW}): ${OVER} row(s) hold a longer"
    say "value, the longest being ${LONGEST} characters. MySQL would truncate"
    say "them and those audit entries would point at a file name that does not"
    say "exist. Nothing was changed."
    say ""
    say "If the column really must come back, restore a dump from ${BACKUP_DIR}"
    say "taken before the widening, which loses no evidence."
    exit 3
  fi
  say "The statement that would run:"
  say ""
  alter_to "${NARROW}"
  say ""
  say "Every stored value fits in ${NARROW} characters, so nothing is truncated."
  rule
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  BACKUP="${BACKUP_DIR}/${TABLE}.entity-uuid-reverse.${STAMP}.sql"
  mkdir -p "${BACKUP_DIR}"
  say "backing up to ${BACKUP} ..."
  mysqldump --single-transaction --quick "${DB}" "${TABLE}" > "${BACKUP}"
  say "backup written: $(stat -c %s "${BACKUP}") bytes"
  alter_to "${NARROW}" | mysql
  say "reversed. width is now varchar($(read_width))."
  exit 0
fi

# ---- forward -------------------------------------------------------------
if [ "${WIDTH}" -ge "${WIDE}" ]; then
  say "ALREADY APPLIED - ${COLUMN} is varchar(${WIDTH}), which is >= ${WIDE}."
  say "Nothing to do."
  exit 0
fi

say "The statement that would run:"
say ""
alter_to "${WIDE}"
say ""
say "ALGORITHM=COPY, LOCK=SHARED, and MySQL has no choice: a varchar whose"
say "maximum byte length crosses 256 needs a longer length prefix. utf8mb4"
say "makes ${WIDTH} chars ${WIDTH}*4 bytes and ${WIDE} chars ${WIDE}*4, so the row format"
say "changes. On ${ROWS} rows the copy is sub-second. Writes to this table wait"
say "for it; reads do not."
say ""
say "No stored value changes. The column keeps its collation (${COLLATION}) and"
say "its nullability (${NULLABLE}), both read from the database above rather"
say "than assumed, and the index company_audit_logs_entity keeps it."
rule

if [ "${MODE}" = "check" ]; then
  say "--check only. The database was NOT changed."
  say "To change it:  bash ${SELF} --apply"
  exit 0
fi

# The backup is taken in the same command that changes the table.
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="${BACKUP_DIR}/${TABLE}.entity-uuid.${STAMP}.sql"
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

alter_to "${WIDE}" | mysql

# Read it back from the database rather than trusting the exit code.
rule
AFTER_WIDTH="$(read_width)"
AFTER_ROWS="$(q "SELECT COUNT(*) FROM \`${DB}\`.\`${TABLE}\`;")"
AFTER_INDEX="$(q "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='${DB}' AND table_name='${TABLE}' AND index_name='company_audit_logs_entity' AND column_name='${COLUMN}';")"
say "width               : varchar(${AFTER_WIDTH}) (was ${WIDTH})"
say "rows in table       : ${AFTER_ROWS} (was ${ROWS})"
say "still in the index  : ${AFTER_INDEX} (must be 1)"

if [ "${AFTER_WIDTH}" != "${WIDE}" ] || [ "${AFTER_INDEX}" != "1" ]; then
  say "FAILED - the column did not end up in the expected shape."
  say "Restore with:  mysql ${DB} < ${BACKUP}"
  exit 5
fi
if [ "${AFTER_ROWS}" != "${ROWS}" ]; then
  say "WARNING - the row count moved during the alter (${ROWS} -> ${AFTER_ROWS})."
  say "That is expected on a busy table; it is reported, not treated as failure."
fi

rule
say "APPLIED."
say "Reverse:  bash ${SELF} --reverse   (refuses if any value would not fit)"
say "Or:       mysql ${DB} < ${BACKUP}"
say ""
say "PROVE IT WORKED, on the live process, with a control:"
say "  mysql -e \"SELECT action, entity_uuid, CHAR_LENGTH(entity_uuid) FROM ${DB}.${TABLE} WHERE action='recordings.play' ORDER BY created_at DESC LIMIT 5\""
say "  grep -c 'failed to record recordings.play' /root/.pm2/logs/default-api-error-23.log"
say "The count must stop rising and the SELECT must start returning rows. The"
say "CONTROL is that SELECT on an action that was always recorded, e.g."
say "action='people.add', which must keep returning rows either way."
