#!/bin/bash
# Prove the C1 migration against a REAL MySQL server configured like production.
#
# The container is MySQL 8.4 with 181's exact sql_mode, on a port docker picks at runtime.
# Nothing here hides a docker error, and no exit code is ever read through a pipe.
#
#   0  build the sandbox and prove it matches production
#   1  DRY RUN is the default and writes nothing
#   2  APPLY, and check every step landed
#   3  the same migration twice must change nothing
#   4  the REVERSE restores the original exactly
#   5  the reverse twice must also change nothing
#   6  two companies CAN hold different trees
#   7  the three live-database refusals, each proven to fire ON ITS OWN
#   8  D-6: the reverse must restore a value, never widen it
#   9  A-2: the new key shape is added beside the old one and moves nobody's permissions
#  10  a row that moved since the snapshot must be REFUSED, not overwritten
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
MIG="$HERE/../migrations"
IMAGE="${MCM_SANDBOX_IMAGE:-mysql:8.4}"
# 181 (reliablesite, 104.194.8.181) reports exactly this, read 21 Sep 2026.
SQL_MODE='REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,IGNORE_SPACE,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'
NAME="${MCM_SANDBOX_NAME:-mcm-c1-sandbox-$$}"
WORK="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
FAILED=0
RAN=0
OWNED=0
PORT=""

cleanup() {
  if [ "$OWNED" = "1" ]; then
    docker rm -f "$NAME" > "$WORK/rm.txt" 2>&1
    printf '\ncontainer  %s removed (exit %s)\n' "$NAME" "$?"
  fi
  if [ "$FAILED" -ne 0 ]; then printf 'evidence   kept in %s\n' "$WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

say() { printf '\n== %s\n' "$*"; }
check() { # check <label> <actual> <expected>
  RAN=$((RAN+1))
  if [ "$2" = "$3" ]; then printf '  ok    %-56s %s\n' "$1" "$2"
  else printf '  FAIL  %-56s got %s, wanted %s\n' "$1" "$2" "$3"; FAILED=$((FAILED+1)); fi
}
fatal() { printf '\n  FATAL %s\n' "$*"; FAILED=$((FAILED+1)); exit 1; }

sql() { docker exec -i -e MYSQL_PWD=sandbox "$NAME" mysql -uroot mcm_sandbox -N -B 2>>"$WORK/sql.err"; }

mig() {
  env -u MCM_I_AM_A_SANDBOX \
    MCM_DB_HOST=127.0.0.1 MCM_DB_PORT="$PORT" MCM_DB_USER=root \
    MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox \
    node "$MIG/migrate.cjs" --out="$WORK" "$@" > "$WORK/last.txt" 2>&1
  echo $?
}

reload() {
  docker exec -i -e MYSQL_PWD=sandbox "$NAME" mysql -uroot mcm_sandbox \
    -e "DROP TABLE IF EXISTS c1_migration_snapshot" > "$WORK/reload.txt" 2>&1
  local a=$?
  docker exec -i -e MYSQL_PWD=sandbox "$NAME" mysql -uroot mcm_sandbox < "$HERE/live-schema.sql" >> "$WORK/reload.txt" 2>&1
  local b=$?
  docker exec -i -e MYSQL_PWD=sandbox "$NAME" mysql -uroot mcm_sandbox < "$HERE/fixtures.sql" >> "$WORK/reload.txt" 2>&1
  local c=$?
  rm -f "$WORK/fingerprint-before.txt" "$WORK/fingerprint-after.txt"
  echo "$a$b$c"
}

# A missing file gets a digest unique to its NAME, so two absent files can never compare equal.
dg()    { if [ -s "$1" ]; then sha256sum < "$1" | cut -c1-16; else echo "NO-FILE-$(basename "$1")"; fi; }
effdg() { if [ -s "$1" ]; then cut -d'|' -f1,12 < "$1" | sha256sum | cut -c1-16; else echo "NO-EFF-$(basename "$1")"; fi; }
have()  { if [ -s "$1" ]; then echo present; else echo MISSING-OR-EMPTY; fi; }

# Every digest comparison is preceded by this, so nothing can pass by comparing two empty strings.
both_present() { # both_present <label> <fileA> <fileB>
  check "$1 (before file)" "$(have "$2")" "present"
  check "$1 (after file)"  "$(have "$3")" "present"
}

J='JSON_EXTRACT(permission,'
agent_leaf() { echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.$1') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql; }

say "0 · build a sandbox configured like production, on a port docker picks"
if docker inspect "$NAME" > "$WORK/inspect.txt" 2>&1; then
  fatal "a container named $NAME already exists. This script will not reuse one: an old container could be MySQL 8.0 with an empty sql_mode, which is the very thing being tested for."
fi
docker run -d --name "$NAME" -e MYSQL_ROOT_PASSWORD=sandbox -e MYSQL_DATABASE=mcm_sandbox \
  -p 127.0.0.1::3306 "$IMAGE" --sql-mode="$SQL_MODE" > "$WORK/docker-run.txt" 2>&1
RUN_RC=$?
if [ "$RUN_RC" -ne 0 ]; then
  printf '  docker run said:\n'; cat "$WORK/docker-run.txt"
  fatal "docker run failed with exit $RUN_RC. Nothing below this line would have meant anything."
fi
OWNED=1
check "docker run exit code" "$RUN_RC" "0"

STATE="$(docker inspect -f '{{.State.Status}}' "$NAME" 2>>"$WORK/docker-run.txt")"
if [ "$STATE" != "running" ]; then
  printf '  docker logs:\n'; docker logs "$NAME" 2>&1 | tail -20
  fatal "the container is in state '$STATE', not 'running'. It never started, so no check below is about the migration."
fi
check "container state" "$STATE" "running"

PORT="$(docker port "$NAME" 3306/tcp 2>>"$WORK/docker-run.txt" | head -1 | sed 's/.*://')"
case "$PORT" in
  ''|*[!0-9]*) fatal "could not read a port back from docker (got '$PORT'). Refusing to guess one." ;;
esac
printf '  ...   docker chose 127.0.0.1:%s\n' "$PORT"

READY=1
for _ in $(seq 1 60); do
  if docker exec -e MYSQL_PWD=sandbox "$NAME" mysqladmin -uroot status > "$WORK/ping.txt" 2>&1; then READY=0; break; fi
  sleep 2
done
if [ "$READY" -ne 0 ]; then
  printf '  last ping:\n'; cat "$WORK/ping.txt"; printf '  docker logs:\n'; docker logs "$NAME" 2>&1 | tail -20
  fatal "the sandbox server never answered."
fi
check "the sandbox server answers" "$READY" "0"

VER="$(echo "SELECT SUBSTRING_INDEX(VERSION(),'.',2)" | sql)"
check "MySQL major version matches 181" "$VER" "8.4"
MODE="$(echo "SELECT @@global.sql_mode" | sql)"
check "sql_mode matches 181 exactly" "$MODE" "$SQL_MODE"
case "$MODE" in *ANSI_QUOTES*) AQ=yes ;; *) AQ=no ;; esac
check "ANSI_QUOTES is on (double quotes are identifiers)" "$AQ" "yes"
case "$MODE" in *STRICT_ALL_TABLES*) ST=yes ;; *) ST=no ;; esac
check "STRICT_ALL_TABLES is on" "$ST" "yes"

check "schema and fixtures load under that mode" "$(reload)" "000"
check "people in the sandbox" "$(echo 'SELECT COUNT(*) FROM users' | sql)" "8"
check "copy-on-write trees in the sandbox" "$(echo 'SELECT COUNT(*) FROM custom_roles' | sql)" "2"

say "1 · DRY RUN is the default, and it writes nothing"
check "AGENT may listen to ALL_CALLS before" "$(agent_leaf listen)" "true"
check "dry run exit code" "$(mig)" "0"
grep -q "DRY RUN" "$WORK/last.txt"; check "it said DRY RUN" "$?" "0"
check "the dry run changed nothing" "$(agent_leaf listen)" "true"
IX="$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)"
check "no index yet" "$IX" "0"
check "a dry run still wrote a NON-EMPTY before file" "$(have "$WORK/fingerprint-before.txt")" "present"

say "2 · APPLY, and check each step landed"
check "apply exit code" "$(mig --apply --i-am-a-sandbox)" "0"
check "fingerprint-before.txt is non-empty" "$(have "$WORK/fingerprint-before.txt")" "present"
check "fingerprint-after.txt is non-empty"  "$(have "$WORK/fingerprint-after.txt")"  "present"
cp "$WORK/fingerprint-before.txt" "$WORK/fp-original.txt"
D0="$(dg "$WORK/fp-original.txt")"
EMPTY_D="$(printf '' | sha256sum | cut -c1-16)"
check "the original digest is not the digest of nothing" "$([ "$D0" = "$EMPTY_D" ] && echo same || echo different)" "different"

IX="$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)"
check "step 1: the unique index exists" "$IX" "2"
check "step 3: AGENT may no longer listen" "$(agent_leaf listen)" "false"
check "CONTROL: MANAGER is untouched" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='MANAGER'" | sql)" "true"
check "CONTROL: ADMIN is untouched" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.monitoring.action.listen') FROM roles WHERE name='ADMIN'" | sql)" "true"
check "step 2: the office list was copied" "$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids')) FROM users WHERE first_name='delhi-admin'" | sql)" '["11111111-1111-4111-8111-111111111111"]'
check "step 2: level company became the explicit ALL" "$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids')) FROM users WHERE first_name='group-admin'" | sql)" "ALL"
check "CONTROL: an unrelated settings blob survived" "$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.theme')) FROM users WHERE first_name='mumbai-agent'" | sql)" "dark"
check "the old list is still there, only read" "$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.location_uuids')) FROM users WHERE first_name='delhi-admin'" | sql)" '["11111111-1111-4111-8111-111111111111"]'
check "step 003 reached the copy-on-write tree too" "$(echo "SELECT JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.action.buy') FROM custom_roles WHERE name='Copy Of Agent'" | sql)" "1"
check "a snapshot row exists for every row that moved" "$(echo "SELECT COUNT(*) > 0 FROM c1_migration_snapshot" | sql)" "1"

say "3 · the same migration a SECOND time must change NOTHING"
D_AFTER1="$(dg "$WORK/fingerprint-after.txt")"
check "second apply exit code" "$(mig --apply --i-am-a-sandbox)" "0"
D_AFTER2="$(dg "$WORK/fingerprint-after.txt")"
both_present "IDEMPOTENT files" "$WORK/fingerprint-before.txt" "$WORK/fingerprint-after.txt"
check "IDEMPOTENT: the fingerprint did not move" "$D_AFTER2" "$D_AFTER1"
grep -q "people whose stored role tree moved:    0 " "$WORK/last.txt"; check "and it said so: 0 people moved" "$?" "0"

say "4 · the REVERSE restores the original exactly"
check "reverse exit code" "$(mig --apply --i-am-a-sandbox --reverse)" "0"
both_present "REVERSE files" "$WORK/fp-original.txt" "$WORK/fingerprint-after.txt"
check "PROVEN REVERSE: back to the original digest" "$(dg "$WORK/fingerprint-after.txt")" "$D0"
check "AGENT's leaf came back" "$(agent_leaf listen)" "true"
check "the added office lists are gone" "$(echo "SELECT COUNT(*) FROM users WHERE JSON_EXTRACT(settings,'\$.admin_scope.admin_office_ids') IS NOT NULL" | sql)" "0"
IX="$(echo "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='mcm_sandbox' AND table_name='roles' AND index_name='ux_roles_company_name'" | sql)"
check "the index is gone" "$IX" "0"
check "CONTROL: the original list was never touched" "$(echo "SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'\$.admin_scope.location_uuids')) FROM users WHERE first_name='delhi-admin'" | sql)" '["11111111-1111-4111-8111-111111111111"]'
check "the snapshot was spent, not left lying around" "$(echo "SELECT COUNT(*) FROM c1_migration_snapshot" | sql)" "0"

say "5 · the reverse a SECOND time must also change nothing"
check "second reverse exit code" "$(mig --apply --i-am-a-sandbox --reverse)" "0"
both_present "IDEMPOTENT reverse files" "$WORK/fp-original.txt" "$WORK/fingerprint-after.txt"
check "IDEMPOTENT reverse" "$(dg "$WORK/fingerprint-after.txt")" "$D0"

say "6 · two companies CAN now hold different trees (the C1 acceptance test)"
mig --apply --i-am-a-sandbox > /dev/null
echo "INSERT INTO roles (uuid, company_uuid, name, permission, display) SELECT 'f0000000-0000-4000-8000-00000000000a','c0000000-0000-4000-8000-00000000000a','AGENT',JSON_SET(permission,'\$.plan_features.contact.action.delete',CAST('false' AS JSON)),1 FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql > /dev/null
check "company A may hold its own AGENT row" "$?" "0"
check "TWO COMPANIES DIFFER: distinct AGENT trees" "$(echo "SELECT COUNT(DISTINCT MD5(permission)) FROM roles WHERE name='AGENT'" | sql)" "2"
check "company A's leaf" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.delete') FROM roles WHERE name='AGENT' AND company_uuid='c0000000-0000-4000-8000-00000000000a'" | sql)" "false"
check "CONTROL: the shared leaf is unchanged" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.delete') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "true"
echo "INSERT INTO roles (uuid, company_uuid, name, permission, display) VALUES ('f0000000-0000-4000-8000-00000000000b','c0000000-0000-4000-8000-00000000000a','AGENT','{}',1)" | sql > /dev/null
check "CONTROL: a DUPLICATE row for the same company is refused" "$?" "1"

say "7 · each live-database refusal must fire ON ITS OWN"
# Guard 1, with the schema and the token both satisfied, so only the host can be refusing.
OUT="$(MCM_DB_HOST=104.194.8.181 MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" --apply --i-am-a-sandbox 2>&1)"; RC=$?
check "guard 1 alone refuses the live host" "$RC" "2"
echo "$OUT" | grep -q "guard 1 of 3"; check "and named itself" "$?" "0"
# Guard 1 really resolves, rather than only string-matching: an unresolvable name fails closed.
OUT="$(MCM_DB_HOST=no-such-host-c1.invalid MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" --apply --i-am-a-sandbox 2>&1)"; RC=$?
check "guard 1 fails closed on a name it cannot resolve" "$RC" "2"
echo "$OUT" | grep -q "could not be resolved"; check "and said it tried to resolve it" "$?" "0"
# CONTROL for guard 1: a name that DOES resolve, to something that is not live, gets through it.
OUT="$(MCM_DB_HOST=localhost MCM_DB_PORT="$PORT" MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" 2>&1)"; RC=$?
check "CONTROL: guard 1 passes a resolvable non-live name" "$RC" "0"
echo "$OUT" | grep -q "resolved 127.0.0.1"; check "and printed what it resolved to" "$?" "0"
# Guard 2, on loopback with the token, so only the schema name can be refusing.
OUT="$(MCM_DB_HOST=127.0.0.1 MCM_DB_NAME=mycountrymobile_db node "$MIG/migrate.cjs" --apply --i-am-a-sandbox 2>&1)"; RC=$?
check "guard 2 alone refuses the live schema on loopback" "$RC" "2"
echo "$OUT" | grep -q "guard 2 of 3"; check "and named itself" "$?" "0"
# Guard 3, with the host and schema both fine, so only the missing token can be refusing.
OUT="$(MCM_DB_HOST=127.0.0.1 MCM_DB_PORT="$PORT" MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" --apply 2>&1)"; RC=$?
check "guard 3 alone refuses --apply with no token" "$RC" "2"
echo "$OUT" | grep -q "guard 3 of 3"; check "and named itself" "$?" "0"
# An environment variable must not be able to stand in for the token.
OUT="$(MCM_I_AM_A_SANDBOX=yes MCM_DB_HOST=127.0.0.1 MCM_DB_PORT="$PORT" MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" --apply 2>&1)"; RC=$?
check "an env var cannot stand in for the token" "$RC" "2"
OUT="$(MCM_I_AM_A_SANDBOX=yes MCM_DB_HOST=127.0.0.1 MCM_DB_PORT="$PORT" MCM_DB_PASS=sandbox MCM_DB_NAME=mcm_sandbox node "$MIG/migrate.cjs" --apply --i-am-a-sandbox 2>&1)"; RC=$?
check "and its mere presence is refused outright" "$RC" "2"

say "8 · D-6 · the reverse must restore a value, never widen it"
check "reload for the reproduction" "$(reload)" "000"
echo "UPDATE roles SET permission = JSON_SET(permission,'\$.plan_features.monitoring.action.barge',CAST('false' AS JSON)) WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql > /dev/null
check "SETUP: a customer has already turned barge off" "$(agent_leaf barge)" "false"
check "SETUP: listen is still on, so the forward step will fire" "$(agent_leaf listen)" "true"
AGENT_MD5_0="$(echo "SELECT MD5(permission) FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)"
MANAGER_MD5_0="$(echo "SELECT MD5(permission) FROM roles WHERE name='MANAGER'" | sql)"
check "forward exit code" "$(mig --apply --i-am-a-sandbox)" "0"
check "forward narrowed listen" "$(agent_leaf listen)" "false"
check "forward left barge off" "$(agent_leaf barge)" "false"
check "reverse exit code" "$(mig --apply --i-am-a-sandbox --reverse)" "0"
check "D-6: barge is STILL false after the reverse" "$(agent_leaf barge)" "false"
check "D-6: listen came back to true, as it was" "$(agent_leaf listen)" "true"
check "D-6: the whole AGENT blob round-tripped byte for byte" "$(echo "SELECT MD5(permission) FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "$AGENT_MD5_0"
check "CONTROL: a row nobody edited round-tripped unchanged too" "$(echo "SELECT MD5(permission) FROM roles WHERE name='MANAGER'" | sql)" "$MANAGER_MD5_0"

say "9 · A-2 · the new key shape is added, the old one is kept, nobody's permissions move"
check "reload for the key-shape evidence" "$(reload)" "000"
VNQ="SELECT JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action.buy'), JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.action.buy'), JSON_CONTAINS_PATH(permission,'one','\$.plan_features.phone_system_action.access.QUEUE.action.add'), JSON_CONTAINS_PATH(permission,'one','\$.plan_features.phone_system_action.action.add'), JSON_CONTAINS_PATH(permission,'one','\$.plan_features.zzqq_control.action.add'), JSON_CONTAINS_PATH(permission,'one','\$.plan_features.monitoring') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'"
check "BEFORE: old vn / new vn / old queue / new queue / neg ctrl / pos ctrl" "$(echo "$VNQ" | sql | tr '\t' ' ')" "1 0 1 0 0 1"
NEWSHAPE_MD5_0="$(echo "SELECT MD5(permission) FROM custom_roles WHERE name='Already New Shape'" | sql)"
check "apply 003 alone, exit code" "$(mig --apply --i-am-a-sandbox --only=003)" "0"
check "AFTER: old vn / new vn / old queue / new queue / neg ctrl / pos ctrl" "$(echo "$VNQ" | sql | tr '\t' ' ')" "1 1 1 1 0 1"
check "A-2: the new vn verbs equal the old ones exactly" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.virtual_numbers.action') = JSON_EXTRACT(permission,'\$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "1"
check "A-2: the new psa verbs equal the old IVR ones exactly" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.phone_system_action.action') = JSON_EXTRACT(permission,'\$.plan_features.phone_system_action.access.IVR.action') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "1"
check "A-2: all four predefined rows gained the new shape" "$(echo "SELECT COUNT(*) FROM roles WHERE JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.action.buy')" | sql)" "4"
check "A-2: it COPIED the value, it did not write true (buy=false stays false)" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.virtual_numbers.action.buy') FROM custom_roles WHERE name='Copy Of Agent'" | sql)" "false"
check "A-2: and delete=false was copied across too" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.phone_system_action.action.delete') FROM custom_roles WHERE name='Copy Of Agent'" | sql)" "false"
check "CONTROL: a tree already in the new shape was not touched" "$(echo "SELECT MD5(permission) FROM custom_roles WHERE name='Already New Shape'" | sql)" "$NEWSHAPE_MD5_0"
both_present "A-2 fingerprint files" "$WORK/fingerprint-before.txt" "$WORK/fingerprint-after.txt"
check "A-2: the STORED trees did move (so the test below is not vacuous)" "$([ "$(dg "$WORK/fingerprint-before.txt")" = "$(dg "$WORK/fingerprint-after.txt")" ] && echo same || echo different)" "different"
check "A-2: EFFECTIVE permissions did NOT move" "$(effdg "$WORK/fingerprint-after.txt")" "$(effdg "$WORK/fingerprint-before.txt")"
grep -q "people whose effective permissions moved: 0 " "$WORK/last.txt"; check "and it said so: 0 people moved" "$?" "0"
PRE004_MD5="$(echo "SELECT MD5(permission) FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)"
check "A-2 second apply is a no-op, exit code" "$(mig --apply --i-am-a-sandbox --only=003)" "0"
check "A-2: the second apply changed nothing" "$(echo "SELECT MD5(permission) FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "$PRE004_MD5"
check "A-2 reverse exit code" "$(mig --apply --i-am-a-sandbox --reverse --only=004)" "0"
check "A-2: the new keys are gone again" "$(echo "SELECT JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.action.buy') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "0"
check "A-2: the old keys never left" "$(echo "SELECT JSON_CONTAINS_PATH(permission,'one','\$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action.buy') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "1"
check "CONTROL: the already-new-shape tree survived the reverse too" "$(echo "SELECT MD5(permission) FROM custom_roles WHERE name='Already New Shape'" | sql)" "$NEWSHAPE_MD5_0"

say "10 · a row that moved since the snapshot must be REFUSED, not overwritten"
check "reload for the drift reproduction" "$(reload)" "000"
check "forward exit code" "$(mig --apply --i-am-a-sandbox)" "0"
echo "UPDATE roles SET permission = JSON_SET(permission,'\$.plan_features.contact.action.add',CAST('false' AS JSON)) WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql > /dev/null
check "SETUP: somebody edited the row after the snapshot" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.add') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "false"
check "the reverse REFUSES" "$(mig --apply --i-am-a-sandbox --reverse)" "2"
grep -q "DRIFT roles" "$WORK/last.txt"; check "and it named the row that moved" "$?" "0"
check "and it restored NOTHING" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.contact.action.add') FROM roles WHERE name='AGENT' AND company_uuid='PREDEFINED'" | sql)" "false"
check "the snapshot was kept for a human to look at" "$(echo "SELECT COUNT(*) > 0 FROM c1_migration_snapshot" | sql)" "1"

check "reload for the conflict reproduction" "$(reload)" "000"
echo "UPDATE roles SET permission = JSON_SET(permission,'\$.plan_features.phone_system_action.access.IVR.action.delete',CAST('false' AS JSON)) WHERE name='ADMIN'" | sql > /dev/null
check "SETUP: IVR now disagrees with QUEUE on delete" "$(echo "SELECT JSON_EXTRACT(permission,'\$.plan_features.phone_system_action.access.IVR.action.delete') <> JSON_EXTRACT(permission,'\$.plan_features.phone_system_action.access.QUEUE.action.delete') FROM roles WHERE name='ADMIN'" | sql)" "1"
check "003 REFUSES rather than guess which verb wins" "$(mig --apply --i-am-a-sandbox --only=003)" "2"
grep -q "CONFLICT roles" "$WORK/last.txt"; check "and it named the row" "$?" "0"
check "and it added nothing to that row" "$(echo "SELECT JSON_CONTAINS_PATH(permission,'one','\$.plan_features.phone_system_action.action') FROM roles WHERE name='ADMIN'" | sql)" "0"

printf '\n%s\n' "-------------------------------------------------------------"
printf 'host       this machine (215, 134.119.214.215), container %s, %s\n' "$NAME" "$IMAGE"
if [ "$FAILED" -eq 0 ]; then echo "SANDBOX PROOF PASSED. $RAN checks ran, 0 failed."; exit 0; fi
echo "SANDBOX PROOF FAILED. $RAN checks ran, $FAILED failed."; exit 1
