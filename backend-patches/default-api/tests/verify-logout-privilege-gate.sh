#!/usr/bin/env bash
#
# POST-DEPLOY attack-plus-control for the Q-2 logout privilege gate.
#
# *** RUN THIS ONLY AFTER the gate is applied AND reloaded on 181. ***
# Before the gate is live the ATTACK cases genuinely end sessions - that is the
# hole. Do not run it against an unpatched service.
#
# Creates four disposable users in an existing TEST company, exercises the gate
# from the public edge with minted session tokens, and deletes everything it
# made, proving the deletion with a count. No real customer's credentials, PIN,
# role or data is touched.
#
# Host: 104.194.8.181 ("181"). 142.93.121.121 is RETIRED - never target it.
#
set -euo pipefail
cd /var/www/prod/default-api

DBU=$(grep '^DB_USER=' .env | cut -d= -f2-)
DBP=$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)
M(){ mysql -u"$DBU" -p"$DBP" --silent --skip-column-names -e "$1"; }

# An existing disposable TEST company. Override if it has been cleaned up.
CO_A="${CO_A:-2e50ce23-4d76-4dba-a50f-d6de780fc8a3}"   # "Unified Testing 76545"
CO_B="${CO_B:-95653f0d-130f-4dc5-a468-73f9c0ecb293}"   # a DIFFERENT test company
AGENT_ROLE=2ba376a2-57fd-11f0-a62f-9600043a34b1
ADMIN_ROLE=25b563ce-57fd-11f0-a62f-9600043a34b1
API=https://api2.mycountrymobile.com
TS=$(date +%s); MARK="zzq2verify-$TS"

echo "HOST $(hostname)  $(date -u)  marker=$MARK"
echo "gate present in the RUNNING file?"
grep -c 'MCM_LOGOUT_PRIVILEGE_GATE_V1' dist/controllers/AuthController.js \
  || { echo "ABORT: gate not in the dist - do not run this"; exit 1; }

mk(){ node -e 'const j=require("/var/www/prod/default-api/node_modules/jsonwebtoken");require("dotenv").config({path:"/var/www/prod/default-api/.env"});console.log(j.sign({uuid:process.argv[1]},process.env.JWT_SECRET,{expiresIn:"15m"}))' "$1"; }
mkuser(){ # uuid company role role_uuid ext label
  M "insert into mycountrymobile_db.users (uuid,company_uuid,role,role_uuid,first_name,last_name,email,extension,status,created_by)
     values ('$1','$2','$3','$4','$MARK','$6','$MARK-$6@invalid.test','$5','ACTIVE','COMPANY');"
}
mksession(){ M "insert into mycountrymobile_db.devices_securities (uuid,company_uuid,user_uuid,extension,token,device_type) values ('$1','$2','$3','$4','$5','W');"; }
sessions(){ M "select count(*) from mycountrymobile_db.devices_securities where user_uuid='$1';"; }
post(){ curl -s -o /tmp/.q2body -w '%{http_code}' --max-time 30 -X POST "$API/api/logout" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' -d "$2"; }

AG1=$(cat /proc/sys/kernel/random/uuid); AG2=$(cat /proc/sys/kernel/random/uuid)
ADM=$(cat /proc/sys/kernel/random/uuid); VIC=$(cat /proc/sys/kernel/random/uuid)
mkuser "$AG1" "$CO_A" AGENT "$AGENT_ROLE" 78901 attacker
mkuser "$AG2" "$CO_A" AGENT "$AGENT_ROLE" 78902 colleague
mkuser "$ADM" "$CO_A" ADMIN "$ADMIN_ROLE" 78903 admin
mkuser "$VIC" "$CO_B" AGENT "$AGENT_ROLE" 78904 othercompany
T1=$(mk "$AG1"); TADM=$(mk "$ADM")
S1=$(cat /proc/sys/kernel/random/uuid); mksession "$S1" "$CO_A" "$AG1" 78901 "$T1"
SA=$(cat /proc/sys/kernel/random/uuid); mksession "$SA" "$CO_A" "$ADM" 78903 "$TADM"
# the attacker also gets a SECOND session, so "except_himself" has something to drop
S1B=$(cat /proc/sys/kernel/random/uuid); mksession "$S1B" "$CO_A" "$AG1" 78901 "extra-$TS"
for u in "$AG2" "$VIC"; do mksession "$(cat /proc/sys/kernel/random/uuid)" "$CO_A" "$u" 78999 "tok-$u-$TS"; done

fail=0
check(){ # label expected_code actual_code extra
  if [ "$2" = "$3" ]; then echo "PASS  $1 -> $3"; else echo "FAIL  $1 -> got $3, want $2"; fail=1; fi
  [ -n "${4:-}" ] && echo "        $4" || true
}

echo; echo "=== ATTACK: ordinary AGENT tries to end a colleague's sessions ==="
B4=$(sessions "$AG2"); C=$(post "$T1" "{\"type\":\"except_himself\",\"user_uuid\":\"$AG2\"}"); AF=$(sessions "$AG2")
check "agent -> colleague" 403 "$C" "body: $(head -c 120 /tmp/.q2body)"
[ "$B4" = "$AF" ] && echo "PASS  colleague's sessions unchanged ($B4 -> $AF)" || { echo "FAIL  colleague's sessions changed ($B4 -> $AF)"; fail=1; }

echo; echo "=== ATTACK: company ADMIN tries to reach ANOTHER company ==="
B4=$(sessions "$VIC"); C=$(post "$TADM" "{\"type\":\"except_himself\",\"user_uuid\":\"$VIC\"}"); AF=$(sessions "$VIC")
check "admin -> other company" 403 "$C" "body: $(head -c 120 /tmp/.q2body)"
[ "$B4" = "$AF" ] && echo "PASS  other company's sessions unchanged ($B4 -> $AF)" || { echo "FAIL  changed ($B4 -> $AF)"; fail=1; }

echo; echo "=== CONTROL: admin ends a colleague's sessions in their OWN company ==="
C=$(post "$TADM" "{\"type\":\"except_himself\",\"user_uuid\":\"$AG2\"}"); AF=$(sessions "$AG2")
check "admin -> own company" 200 "$C" "colleague sessions now: $AF (expected 0)"

echo; echo "=== CONTROL: a person signs out their OWN other devices (the flow that must keep working) ==="
B4=$(sessions "$AG1")
C=$(post "$T1" "{\"type\":\"except_himself\",\"user_uuid\":\"$AG1\"}"); AF=$(sessions "$AG1")
check "self except_himself" 200 "$C" "own sessions $B4 -> $AF (expected 2 -> 1, current session kept)"
[ "$AF" = "1" ] && echo "PASS  current session survived" || { echo "FAIL  expected exactly 1 session left, got $AF"; fail=1; }

echo; echo "=== cleanup ==="
M "delete from mycountrymobile_db.devices_securities where user_uuid in ('$AG1','$AG2','$ADM','$VIC');"
M "delete from mycountrymobile_db.users where uuid in ('$AG1','$AG2','$ADM','$VIC');"
echo -n "users left with marker (must be 0): "; M "select count(*) from mycountrymobile_db.users where first_name='$MARK';"
echo -n "CONTROL cleanup query works, users still in test company A: "; M "select count(*) from mycountrymobile_db.users where company_uuid='$CO_A';"
rm -f /tmp/.q2body

echo
[ "$fail" = 0 ] && echo "ALL CHECKS PASSED - the gate holds and the self-service flow still works." \
                || { echo "SOME CHECKS FAILED - consider rollback-logout-privilege-gate.sh"; exit 1; }
