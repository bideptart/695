#!/bin/bash
# Prove the C1 migration against a REAL MySQL server before anybody suggests
# running it anywhere else. Lane G's SQL had never met a MySQL server; this
# script is how that stops being true.
#
# It creates a throwaway container, loads the REAL DDL read from 181 (schema
# only, no customer rows) and synthesised fixtures, then runs, in order:
#
#   1. the forward migration                     -> must change exactly what it says
#   2. the forward migration A SECOND TIME        -> must change NOTHING (idempotent)
#   3. the reverse                                -> must restore the BEFORE digest
#   4. the reverse A SECOND TIME                  -> must change NOTHING
#   5. the live-database guard                    -> must REFUSE
#
# Exit 0 only if all five hold. Every step prints its own exit code; no exit
# code is ever read through a pipe.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
MIG="$HERE/../migrations"
NAME="${MCM_SANDBOX_NAME:-mcm-c1-sandbox}"
WORK="$(mktemp -d)"
FAILED=0

say() { printf '\n== %s\n' "$*"; }
check() { # check <label> <actual> <expected>
  if [ "$2" = "$3" ]; then printf '  ok    %-52s %s\n' "$1" "$2"
  else printf '  FAIL  %-52s got %s, wanted %s\n' "$1" "$2" "$3"; FAILED=$((FAILED+1)); fi
}

sql() { docker exec -i "$NAME" mysql -uroot -psandbox mcm_sandbox -N -B 2>/dev/null; }
mig() {
  MCM_DB_HOST=127.0.0.1 MCM_DB_PORT=33061 MCM_DB_USER=root \
  MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox \
  node "$MIG/migrate.cjs" --out="$WORK" "$@" > "$WORK/last.txt" 2>&1
  echo $?
}

say "0 · reload the sandbox from the real DDL and the fixtures"
if ! docker inspect "$NAME" >/dev/null 2>&1; then
  echo "  ...   no sandbox container; creating a throwaway one on 127.0.0.1:33061"
  docker run -d --name "$NAME" -e MYSQL_ROOT_PASSWORD=sandbox -e MYSQL_DATABASE=mcm_sandbox \
    -p 127.0.0.1:33061:3306 mysql:8.0 --sql-mode="" >/dev/null 2>&1
  for _ in $(seq 1 60); do
    docker exec "$NAME" mysqladmin -uroot -psandbox status >/dev/null 2>&1 && break
    sleep 2
  done
fi
docker exec "$NAME" mysqladmin -uroot -psandbox status >/dev/null 2>&1
check "the sandbox server answers" "$?" "0"
docker exec -i "$NAME" mysql -uroot -psandbox mcm_sandbox < "$HERE/live-schema.sql" >/dev/null 2>&1
check "schema loaded" "$?" "0"
docker exec -i "$NAME" mysql -uroot -psandbox mcm_sandbox < "$HERE/fixtures.sql" >/dev/null 2>&1
check "fixtures loaded" "$?" "0"
PEOPLE=$(echo "SELECT COUNT(*) FROM users" | sql)
check "people in the sandbox" "$PEOPLE" "7"

say "1 · DRY RUN is the default, and it writes nothing"
BEFORE_AGENT=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='AGENT'" | sql)
check "AGENT may listen to ALL_CALLS before" "$BEFORE_AGENT" "true"
RC=$(mig); check "dry run exit code" "$RC" "0"
grep -q "DRY RUN" "$WORK/last.txt"; check "it said DRY RUN" "$?" "0"
STILL=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='AGENT'" | sql)
check "the dry run changed nothing" "$STILL" "true"
IX=$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)
check "no index yet" "$IX" "0"

say "2 · APPLY, and check each of the three steps landed"
RC=$(mig --apply); check "apply exit code" "$RC" "0"
cp "$WORK/fingerprint-before.txt" "$WORK/fp-original.txt"
D0=$(sha256sum < "$WORK/fp-original.txt" | cut -c1-16)

IX=$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)
check "step 1: the unique index exists" "$IX" "2"
AFTER_AGENT=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='AGENT'" | sql)
check "step 3: AGENT may no longer listen" "$AFTER_AGENT" "false"
CTRL_MANAGER=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='MANAGER'" | sql)
check "CONTROL: MANAGER is untouched" "$CTRL_MANAGER" "true"
CTRL_ADMIN=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='ADMIN'" | sql)
check "CONTROL: ADMIN is untouched" "$CTRL_ADMIN" "true"
OFFICES=$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids')) FROM users WHERE first_name='delhi-admin'" | sql)
check "step 2: the office list was copied" "$OFFICES" '["11111111-1111-4111-8111-111111111111"]'
ALLCHOICE=$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids')) FROM users WHERE first_name='group-admin'" | sql)
check "step 2: level company became the explicit ALL" "$ALLCHOICE" "ALL"
KEPT=$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.theme')) FROM users WHERE first_name='mumbai-agent'" | sql)
check "CONTROL: an unrelated settings blob survived" "$KEPT" "dark"
LOC=$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.location_uuids')) FROM users WHERE first_name='delhi-admin'" | sql)
check "the old list is still there, only read" "$LOC" '["11111111-1111-4111-8111-111111111111"]'

say "3 · the same migration a SECOND time must change NOTHING"
D_AFTER1=$(sha256sum < "$WORK/fingerprint-after.txt" | cut -c1-16)
RC=$(mig --apply); check "second apply exit code" "$RC" "0"
D_AFTER2=$(sha256sum < "$WORK/fingerprint-after.txt" | cut -c1-16)
check "IDEMPOTENT: the fingerprint did not move" "$D_AFTER2" "$D_AFTER1"
grep -q "people whose effective role moved: 0 " "$WORK/last.txt"; check "and it said so: 0 people moved" "$?" "0"

say "4 · the REVERSE restores the original exactly"
RC=$(mig --apply --reverse); check "reverse exit code" "$RC" "0"
D_REV=$(sha256sum < "$WORK/fingerprint-after.txt" | cut -c1-16)
check "PROVEN REVERSE: back to the original digest" "$D_REV" "$D0"
BACK_AGENT=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='AGENT'" | sql)
check "AGENT's leaf came back" "$BACK_AGENT" "true"
GONE=$(echo "SELECT COUNT(*) FROM users WHERE JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids') IS NOT NULL" | sql)
check "the added office lists are gone" "$GONE" "0"
IX=$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)
check "the index is gone" "$IX" "0"
LOC=$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.location_uuids')) FROM users WHERE first_name='delhi-admin'" | sql)
check "CONTROL: the original list was never touched" "$LOC" '["11111111-1111-4111-8111-111111111111"]'

say "5 · the reverse a SECOND time must also change nothing"
RC=$(mig --apply --reverse); check "second reverse exit code" "$RC" "0"
D_REV2=$(sha256sum < "$WORK/fingerprint-after.txt" | cut -c1-16)
check "IDEMPOTENT reverse" "$D_REV2" "$D0"

say "6 · two companies CAN now hold different trees (the C1 acceptance test)"
mig --apply >/dev/null 2>&1
echo "INSERT INTO roles (uuid, company_uuid, name, permission, display) SELECT 'f0000000-0000-4000-8000-00000000000a','c0000000-0000-4000-8000-00000000000a','AGENT',JSON_SET(permission,'\$.plan_features.contact.action.delete',CAST('false' AS JSON)),1 FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql >/dev/null 2>&1
check "company A may hold its own AGENT row" "$?" "0"
DIFFER=$(echo "SELECT COUNT(DISTINCT MD5(permission)) FROM roles WHERE name='AGENT'" | sql)
check "TWO COMPANIES DIFFER: distinct AGENT trees" "$DIFFER" "2"
LEAF_A=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.delete') FROM roles WHERE name='AGENT' AND company_uuid='c0000000-0000-4000-8000-00000000000a'" | sql)
LEAF_P=$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.delete') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)
check "company A's leaf" "$LEAF_A" "false"
check "CONTROL: the shared leaf is unchanged" "$LEAF_P" "true"
echo "INSERT INTO roles (uuid, company_uuid, name, permission, display) VALUES ('f0000000-0000-4000-8000-00000000000b','c0000000-0000-4000-8000-00000000000a','AGENT','{}',1)" | sql >/dev/null 2>&1
check "CONTROL: a DUPLICATE row for the same company is refused" "$?" "1"

say "7 · the tool refuses the live database"
OUT=$(MCM_DB_HOST=104.194.8.181 MCM_DB_NAME=mycountrymobile_db node "$MIG/migrate.cjs" --apply 2>&1); RC=$?
check "refused by host" "$RC" "2"
echo "$OUT" | grep -q "sandbox-only"; check "and said why" "$?" "0"
OUT=$(MCM_DB_HOST=127.0.0.1 MCM_DB_NAME=mycountrymobile_db node "$MIG/migrate.cjs" --apply 2>&1); RC=$?
check "refused by schema name" "$RC" "2"
OUT=$(MCM_DB_HOST=10.0.0.9 MCM_DB_NAME=mycountrymobile_db MCM_I_AM_A_SANDBOX=yes node "$MIG/migrate.cjs" --apply 2>&1); RC=$?
check "the override is refused off loopback" "$RC" "2"

rm -rf "$WORK"
printf '\n%s\n' "-------------------------------------------------------------"
if [ "$FAILED" -eq 0 ]; then echo "SANDBOX PROOF PASSED. 0 failed."; exit 0; fi
echo "SANDBOX PROOF FAILED. $FAILED checks failed."; exit 1
