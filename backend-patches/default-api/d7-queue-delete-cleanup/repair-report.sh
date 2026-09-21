#!/usr/bin/env bash
# WHAT STILL POINTS AT SOMETHING THAT IS GONE.
#
# Read-only. SELECT and find only. There is no --apply and no write path in
# this file at all -- grep it for UPDATE, INSERT, DELETE, drop, save or
# updateOne and the only hits are inside this comment.
#
# It creates no file on the host: every intermediate lives in a shell
# variable. It restarts nothing and it changes nothing.
#
#   ssh mcm-api-new 'bash -s' < repair-report.sh
#
# For each tenant it counts the references whose target does not resolve --
# a number, a menu key, a menu's timeout/failure action, a department's
# fallback or another contact centre's fallback pointing at a person, menu,
# department or queue that no longer exists.
#
# EVERY count is printed beside a POSITIVE CONTROL of the same shape: the
# identical query counting the references that DO resolve. A zero with a zero
# control means the query found nothing at all and proves nothing; a zero
# with a non-zero control is a real, meaningful zero.
#
# It prints COUNTS and ids, never a customer's phone number or name.
set -u

# Overridable only so the refusal below can be exercised on a throwaway pair
# of files. On 181 they are left alone.
MYSQL_ENV="${MYSQL_ENV:-/var/www/prod/tenant-api/.env}"
MONGO_ENV="${MONGO_ENV:-/var/www/prod/campaign-api/.env}"

say() { printf '%s\n' "$*"; }
rule() { say "------------------------------------------------------------"; }

say "WHAT STILL POINTS AT SOMETHING THAT IS GONE"
say "host   $(hostname) / $(hostname -I 2>/dev/null | awk '{print $1}')"
say "when   $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
say "mode   READ ONLY. SELECT and find only. Nothing is written anywhere."
rule

# N6: read one variable out of an env file WITHOUT letting that file touch this
# shell. It runs in a subshell and prints the value, so nothing here can be
# clobbered by a second .env sourced later, and no temporary file is needed.
env_value() {
  ( set -a; . "$1" >/dev/null 2>&1; set +a; eval "printf '%s' \"\${$2:-}\"" ) 2>/dev/null
}

[ -r "$MYSQL_ENV" ] || { say "cannot read $MYSQL_ENV -- stopping"; exit 2; }

# N6: every MySQL connection value is resolved ONCE, here, and sql() reads
# nothing but these. The previous version interpolated ${DB_HOST} and ${DB_USER}
# at CALL time and sourced a second .env half way down, so sections 2 and 3
# could silently have run as a different user against a different host than
# section 1 - and the report would not have said so.
DB_HOST_VALUE="$(env_value "$MYSQL_ENV" DB_HOST)"
DB_HOST_VALUE="${DB_HOST_VALUE:-127.0.0.1}"
DB_USER_VALUE="$(env_value "$MYSQL_ENV" DB_USER)"
DB_PASS_VALUE="$(env_value "$MYSQL_ENV" DB_PASS)"
[ -n "$DB_PASS_VALUE" ] || DB_PASS_VALUE="$(env_value "$MYSQL_ENV" DB_PASSWORD)"
CENTRAL="$(env_value "$MYSQL_ENV" DB_NAME)"
CENTRAL="${CENTRAL:-mycountrymobile_db}"

[ -n "$DB_USER_VALUE" ] || { say "no DB_USER in $MYSQL_ENV -- stopping"; exit 2; }
[ -n "$DB_PASS_VALUE" ] || { say "no DB_PASS/DB_PASSWORD in $MYSQL_ENV -- stopping"; exit 2; }

# N6: and if the OTHER env file names different MySQL credentials, stop rather
# than guess which set the numbers below were measured with. DB_NAME is
# deliberately not compared: the Mongo file's DB_NAME is a Mongo database and
# is expected to differ, which is exactly why it is read once above.
if [ -r "$MONGO_ENV" ]; then
  for key in DB_HOST DB_USER DB_PASS DB_PASSWORD; do
    other="$(env_value "$MONGO_ENV" "$key")"
    [ -n "$other" ] || continue
    case "$key" in
      DB_HOST) mine="$DB_HOST_VALUE" ;;
      DB_USER) mine="$DB_USER_VALUE" ;;
      *)       mine="$DB_PASS_VALUE" ;;
    esac
    if [ "$other" != "$mine" ]; then
      say "REFUSING: $key is set in BOTH $MYSQL_ENV and $MONGO_ENV, and they disagree."
      say "          Nothing was queried. Say which one this report should use."
      exit 2
    fi
  done
fi

say "MySQL host/user/password/database read from  $MYSQL_ENV"
say "  host $DB_HOST_VALUE   user $DB_USER_VALUE   database $CENTRAL"
say "Mongo connection string read from            $MONGO_ENV"
rule

sql() { MYSQL_PWD="$DB_PASS_VALUE" mysql -h"$DB_HOST_VALUE" -u"$DB_USER_VALUE" -N -B -e "$1" 2>/dev/null; }

say "1. NUMBERS  ($CENTRAL.did_numbers, live rows only)"
say ""
say "   Every live number's daytime destination, by kind. The kinds that can"
say "   dangle are EXTENSION, IVR, DEPARTMENT and QUEUE."
sql "
SELECT CONCAT('   ', LPAD(kind, 12, ' '), '  ', n) FROM (
  SELECT COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.business_hours.type')),''),'(none)') AS kind,
         COUNT(*) AS n
  FROM \`$CENTRAL\`.did_numbers
  WHERE deleted_at IS NULL AND forward_call_actions IS NOT NULL
  GROUP BY kind
) t ORDER BY kind;"
say ""

# The live people of each company, by extension, and the live menus and
# departments of each tenant, are the things a number can point at.
say "   Numbers whose destination does not resolve:"
say ""
say "     kind        dangling   resolves (the control)"
sql "
SELECT CONCAT('     EXTENSION   ',
  LPAD(SUM(CASE WHEN u.uuid IS NULL THEN 1 ELSE 0 END), 8, ' '), '   ',
  LPAD(SUM(CASE WHEN u.uuid IS NOT NULL THEN 1 ELSE 0 END), 8, ' '))
FROM \`$CENTRAL\`.did_numbers d
LEFT JOIN \`$CENTRAL\`.users u
  ON u.company_uuid = d.company_uuid
 AND u.deleted_at IS NULL
 AND u.extension = JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.value'))
WHERE d.deleted_at IS NULL
  AND JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.type')) = 'EXTENSION';"

# Menus and departments live per tenant, so the check is built per tenant and
# unioned. A company with no tenant schema simply contributes no rows.
TENANT_UNION_IVR=$(sql "
SET SESSION group_concat_max_len = 10000000;
SELECT GROUP_CONCAT(CONCAT('SELECT uuid FROM \`', table_schema, '\`.ivrs') SEPARATOR ' UNION ALL ')
FROM information_schema.tables WHERE table_name = 'ivrs' AND table_schema LIKE 'mcm%';" | tail -1)
TENANT_UNION_RG=$(sql "
SET SESSION group_concat_max_len = 10000000;
SELECT GROUP_CONCAT(CONCAT('SELECT uuid FROM \`', table_schema, '\`.ring_groups') SEPARATOR ' UNION ALL ')
FROM information_schema.tables WHERE table_name = 'ring_groups' AND table_schema LIKE 'mcm%';" | tail -1)

if [ -n "$TENANT_UNION_IVR" ]; then
sql "
SELECT CONCAT('     IVR         ',
  LPAD(SUM(CASE WHEN m.uuid IS NULL THEN 1 ELSE 0 END), 8, ' '), '   ',
  LPAD(SUM(CASE WHEN m.uuid IS NOT NULL THEN 1 ELSE 0 END), 8, ' '))
FROM \`$CENTRAL\`.did_numbers d
LEFT JOIN ($TENANT_UNION_IVR) m
  ON m.uuid = JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.value'))
WHERE d.deleted_at IS NULL
  AND JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.type')) = 'IVR';"
fi
if [ -n "$TENANT_UNION_RG" ]; then
sql "
SELECT CONCAT('     DEPARTMENT  ',
  LPAD(SUM(CASE WHEN g.uuid IS NULL THEN 1 ELSE 0 END), 8, ' '), '   ',
  LPAD(SUM(CASE WHEN g.uuid IS NOT NULL THEN 1 ELSE 0 END), 8, ' '))
FROM \`$CENTRAL\`.did_numbers d
LEFT JOIN ($TENANT_UNION_RG) g
  ON g.uuid = JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.value'))
WHERE d.deleted_at IS NULL
  AND JSON_UNQUOTE(JSON_EXTRACT(d.forward_call_actions,'\$.call_handling.business_hours.type')) = 'DEPARTMENT';"
fi

# Queues are in Mongo, so their ids have to be fetched before the join can be
# expressed. They are carried in a shell variable, never a file.
QUEUE_IDS=""
# N6: the Mongo file is read through env_value, in a subshell, so it cannot
# redefine the MySQL host or user that sections 1 to 3 have already used.
MONGO_URI=""
[ -r "$MONGO_ENV" ] && MONGO_URI="$(env_value "$MONGO_ENV" DB_CONNECTION_STR)"
if [ -n "$MONGO_URI" ]; then
  if command -v mongosh >/dev/null 2>&1; then
    QUEUE_IDS=$(mongosh "$MONGO_URI" --quiet --eval \
      'db.queues.find({}, {_id:1}).toArray().map(q => "\x27" + String(q._id) + "\x27").join(",")' 2>/dev/null | tail -1)
  fi
fi

if [ -n "$QUEUE_IDS" ]; then
sql "
SELECT CONCAT('     QUEUE       ',
  LPAD(SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 0 ELSE 1 END), 8, ' '), '   ',
  LPAD(SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 1 ELSE 0 END), 8, ' '))
FROM (
  SELECT JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.business_hours.value')) AS v
  FROM \`$CENTRAL\`.did_numbers
  WHERE deleted_at IS NULL
    AND JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.business_hours.type')) = 'QUEUE'
) q;"
else
  say "     QUEUE       (skipped: could not read the queue ids from Mongo)"
fi

rule
say "2. MENU KEYS  (<tenant>.ivrs.ivr_option[])"
say ""
say "   A key's value may be '<id>~<skill>'; the id is everything before the"
say "   first '~', which is how the switch reads it."
say ""
say "   No deleted_at filter here, and that is not an oversight: NONE of the"
say "   tenant schemas on this host has a deleted_at column on ivrs or on"
say "   ring_groups. Menus and departments are hard-deleted."
if [ -n "$QUEUE_IDS" ]; then
  TOTAL_Q=0; DANGLE_Q=0; TENANTS_HIT=0
  for schema in $(sql "SELECT table_schema FROM information_schema.tables WHERE table_name='ivrs' AND table_schema LIKE 'mcm%' ORDER BY table_schema;"); do
    rows=$(sql "
      SELECT CONCAT(
        SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 1 ELSE 0 END), ' ',
        SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 0 ELSE 1 END))
      FROM (
        SELECT SUBSTRING_INDEX(JSON_UNQUOTE(JSON_EXTRACT(o.value, '\$.value')), '~', 1) AS v
        FROM \`$schema\`.ivrs i,
             JSON_TABLE(i.ivr_option, '\$[*]' COLUMNS (value JSON PATH '\$')) AS o
        WHERE JSON_UNQUOTE(JSON_EXTRACT(o.value, '\$.type')) = 'QUEUE'
      ) k;")
    ok=$(echo "$rows" | awk '{print $1}'); bad=$(echo "$rows" | awk '{print $2}')
    [ -n "${ok:-}" ] || continue
    [ "$ok" = "NULL" ] && continue
    TOTAL_Q=$((TOTAL_Q + ok)); DANGLE_Q=$((DANGLE_Q + bad)); TENANTS_HIT=$((TENANTS_HIT + 1))
    if [ "$bad" -gt 0 ]; then say "     $schema   $bad dangling, $ok resolve"; fi
  done
  say ""
  say "     queue keys dangling  $DANGLE_Q"
  say "     queue keys resolving $TOTAL_Q   <- the control; 0 here means the query found nothing"
  say "     tenants examined     $TENANTS_HIT"
else
  say "     (skipped: could not read the queue ids from Mongo)"
fi

rule
say "3. DEPARTMENT FALLBACKS  (<tenant>.ring_groups.forward_call_actions)"
if [ -n "$QUEUE_IDS" ]; then
  D_BAD=0; D_OK=0
  for schema in $(sql "SELECT table_schema FROM information_schema.tables WHERE table_name='ring_groups' AND table_schema LIKE 'mcm%' ORDER BY table_schema;"); do
    rows=$(sql "
      SELECT CONCAT(
        SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 1 ELSE 0 END), ' ',
        SUM(CASE WHEN v IN ($QUEUE_IDS) THEN 0 ELSE 1 END))
      FROM (
        SELECT SUBSTRING_INDEX(JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.failover.value')), '~', 1) AS v
        FROM \`$schema\`.ring_groups
        WHERE JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.failover.type')) = 'QUEUE'
      ) f;")
    ok=$(echo "$rows" | awk '{print $1}'); bad=$(echo "$rows" | awk '{print $2}')
    [ -n "${ok:-}" ] || continue
    [ "$ok" = "NULL" ] && continue
    D_OK=$((D_OK + ok)); D_BAD=$((D_BAD + bad))
  done
  say "     department fallbacks on a queue, dangling  $D_BAD"
  say "     ... resolving                              $D_OK   <- the control"
  say ""
  say "     CONTROL OF THE SAME SHAPE, on a kind known to be present:"
  for schema in $(sql "SELECT table_schema FROM information_schema.tables WHERE table_name='ring_groups' AND table_schema LIKE 'mcm%' ORDER BY table_schema;"); do
    n=$(sql "SELECT COUNT(*) FROM \`$schema\`.ring_groups WHERE JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions,'\$.call_handling.failover.type')) = 'EXTENSION';")
    [ -n "${n:-}" ] && [ "$n" != "0" ] && say "     $schema   $n department fallbacks name an EXTENSION"
  done
else
  say "     (skipped: could not read the queue ids from Mongo)"
fi

rule
say "4. CONTACT CENTRES  (Mongo)"
if [ -n "$MONGO_URI" ] && command -v mongosh >/dev/null 2>&1; then
  mongosh "$MONGO_URI" --quiet --eval '
    const live = new Set(db.queues.find({}, {_id:1}).toArray().map(q => String(q._id)));
    const head = (v) => String(v == null ? "" : v).split("~")[0].trim();
    let qBad = 0, qOk = 0;
    db.queues.find({}, {settings:1}).forEach((q) => {
      const s = q.settings || {};
      const slots = [
        s.operational_hours && s.operational_hours.closed_hour_action,
        s.operational_hours && s.operational_hours.holidays_action,
        s.ring_strategy && s.ring_strategy.max_wait_time && s.ring_strategy.max_wait_time.after_max_wait_time,
      ];
      for (const slot of slots) {
        if (!slot || String(slot.type || "") !== "QUEUE") continue;
        const id = head(slot.value);
        if (!id) continue;
        if (live.has(id)) qOk++; else qBad++;
      }
    });
    print("     queue-to-queue fallbacks dangling  " + qBad);
    print("     ... resolving                      " + qOk + "   <- the control");
    const agents = db.agents.countDocuments({});
    let aBad = 0;
    db.agents.find({}, {queue_uuid:1}).forEach((a) => {
      const id = String(a.queue_uuid || "");
      if (id && !live.has(id)) aBad++;
    });
    print("");
    print("     MEMBERSHIP, not routing -- counted here so it is not forgotten,");
    print("     and deliberately NOT cleaned up by the queue-delete fix:");
    print("     agent rows on a queue that is gone  " + aBad + " of " + agents);
    print("     live queues                         " + live.size + "   <- the control");
  ' 2>/dev/null || say "     (mongosh failed)"
else
  say "     (skipped: no mongosh or no DB_CONNECTION_STR)"
fi

rule
say "HOW TO READ THIS"
say ""
say "   A dangling reference is a caller hearing 'your call cannot be"
say "   completed as dialed' where somebody meant them to reach a person, a"
say "   menu, a department or a contact centre."
say ""
say "   Every dangling count above has a resolving count beside it. If BOTH"
say "   are zero the query found nothing at all and the zero proves nothing."
say "   If the resolving count is non-zero, a zero dangling count is real."
say ""
say "   This report FIXES NOTHING. It has no --apply. Repairing a row means"
say "   an administrator choosing a new destination on the screen that owns"
say "   it, which is the only place that knows what the destination should"
say "   be."
rule
