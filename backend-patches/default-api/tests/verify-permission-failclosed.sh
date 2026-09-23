#!/usr/bin/env bash
#
# POST-DEPLOY attack-plus-control for B-NEW-4 (permission gate fails closed).
#
# *** RUN ONLY AFTER the patch is applied AND reloaded on 181. ***
# Host: 104.194.8.181. 142.93.121.121 is RETIRED - never target it.
#
# WHAT THIS CAN AND CANNOT PROVE LIVE
#   The change only alters behaviour when PERMISSION_ENFORCE is MISSING. Unsetting
#   it on production to prove that would be exactly the outage the patch exists to
#   prevent, so this script does NOT do that. Instead it proves three things:
#     1. Ordinary authorised traffic still succeeds  (the no-op-today control)
#     2. Unauthorised traffic is still refused 403   (enforcement still on)
#     3. The SHIPPED bytes return "enforce" for a missing value - by extracting
#        the strict reader out of the deployed file and calling it in a throwaway
#        node process. No env change, no restart, no effect on the service.
#
# MIDDLEWARE IN FRONT (the Q-2 lesson - a request that dies at a validator proves
# nothing): GET /api/media/:uuid/:type/:file_name has no body validator. The chain
# is AuditTrail -> AuthMiddleware -> RequirePermission. So 401 = auth, 403 with a
# `permission` field = the guard, 302 = admitted. Each is asserted by SHAPE below,
# not just by status code, so a refusal from the wrong layer cannot read as a pass.
#
set -euo pipefail
cd /var/www/prod/default-api
DBU=$(grep '^DB_USER=' .env | cut -d= -f2-); DBP=$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)
M(){ mysql -u"$DBU" -p"$DBP" --silent --skip-column-names -e "$1"; }

CO="${CO:-2e50ce23-4d76-4dba-a50f-d6de780fc8a3}"       # disposable TEST company
AGENT_ROLE=2ba376a2-57fd-11f0-a62f-9600043a34b1        # plan tree GRANTS call_recording_listen
API=https://api2.mycountrymobile.com
TS=$(date +%s); MARK="zzb4verify-$TS"
G=dist/middlewares/PermissionGuard.js

echo "HOST $(hostname)  $(date -u)  marker=$MARK"
echo -n "patch present in the RUNNING file (must be >=1): "
grep -c 'MCM_PERMISSION_FAILCLOSED_V1' $G || { echo "ABORT: patch not in the dist"; exit 1; }
echo -n "PERMISSION_ENFORCE in .env: "; grep '^PERMISSION_ENFORCE=' .env
echo -n "PLAN_ENFORCE must still be UNTOUCHED and unset: "; grep -c '^PLAN_ENFORCE=' .env || echo "0 (correct - this patch must not have added it)"
fail=0

echo
echo "=== 3. the SHIPPED bytes fail closed on a missing value (no env change, no restart) ==="
node -e '
const fs=require("fs");
const src=fs.readFileSync(process.argv[1],"utf8");
const m=src.match(/const mcmPermissionModeStrict = [^;]+;/);
if(!m){console.log("FAIL  strict reader not found in the deployed file");process.exit(1);}
const f=new Function(`${m[0]}; return mcmPermissionModeStrict;`)();
const cases=[[undefined,"enforce"],["","enforce"],["enforcee","enforce"],["enforce","enforce"],["report","report"],["  RePoRt ","report"]];
let bad=0;
for(const [inp,want] of cases){const got=f(inp);const ok=got===want;if(!ok)bad++;
  console.log(`${ok?"PASS":"FAIL"}  strict(${JSON.stringify(inp)===undefined?"undefined":JSON.stringify(inp)}) = ${got} (want ${want})`);}
process.exit(bad?1:0);
' "$G" || fail=1

echo
echo "=== setting up disposable accounts ==="
CR=$(cat /proc/sys/kernel/random/uuid)   # a role that REFUSES call_recording_listen
UA=$(cat /proc/sys/kernel/random/uuid); UC=$(cat /proc/sys/kernel/random/uuid)
DA=$(cat /proc/sys/kernel/random/uuid); DC=$(cat /proc/sys/kernel/random/uuid)
M "insert into mycountrymobile_db.custom_roles (uuid,role_uuid,company_uuid,name,permission,description)
   values ('$CR','$AGENT_ROLE','$CO','$MARK-norec','{\"plan_features\":{\"reports\":{\"action\":{\"call_recording_listen\":false}}}}','$MARK');"
M "insert into mycountrymobile_db.users (uuid,company_uuid,role,role_uuid,custom_role_uuid,first_name,last_name,email,extension,status,created_by)
   values ('$UA','$CO','AGENT','$AGENT_ROLE','$CR','$MARK','attack','$MARK-a@invalid.test','77801','ACTIVE','COMPANY');"
M "insert into mycountrymobile_db.users (uuid,company_uuid,role,role_uuid,custom_role_uuid,first_name,last_name,email,extension,status,created_by)
   values ('$UC','$CO','AGENT','$AGENT_ROLE',NULL,'$MARK','control','$MARK-c@invalid.test','77802','ACTIVE','COMPANY');"
mk(){ node -e 'const j=require("/var/www/prod/default-api/node_modules/jsonwebtoken");require("dotenv").config({path:"/var/www/prod/default-api/.env"});console.log(j.sign({uuid:process.argv[1]},process.env.JWT_SECRET,{expiresIn:"15m"}))' "$1"; }
TA=$(mk "$UA"); TC=$(mk "$UC")
M "insert into mycountrymobile_db.devices_securities (uuid,company_uuid,user_uuid,extension,token,device_type) values ('$DA','$CO','$UA','77801','$TA','W');"
M "insert into mycountrymobile_db.devices_securities (uuid,company_uuid,user_uuid,extension,token,device_type) values ('$DC','$CO','$UC','77802','$TC','W');"

URL="$API/api/media/$CO/recording/zz-$TS.mp3"

echo
echo "=== 2. ATTACK: role tree REFUSES call_recording_listen -> must be 403 FROM THE GUARD ==="
C=$(curl -s -o /tmp/.b4 -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $TA" "$URL")
B=$(cat /tmp/.b4)
if [ "$C" = "403" ] && printf '%s' "$B" | grep -q '"permission":"reports.action.call_recording_listen"'; then
  echo "PASS  403 carrying the permission key - the refusal came from RequirePermission, not another layer"
else
  echo "FAIL  got $C, body: $(printf '%s' "$B" | head -c 160)"; fail=1
fi

echo
echo "=== 1. CONTROL: role tree GRANTS it -> ordinary authorised traffic must still succeed ==="
C=$(curl -s -o /tmp/.b4 -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $TC" "$URL")
if [ "$C" = "302" ]; then echo "PASS  302 - admitted past the guard (this is the no-op-today control)"
else echo "FAIL  got $C, body: $(head -c 160 /tmp/.b4)"; fail=1; fi

echo
echo "=== CONTROL: no token -> 401 from AuthMiddleware, not 403 from the guard ==="
C=$(curl -s -o /tmp/.b4 -w '%{http_code}' --max-time 30 "$URL")
if [ "$C" = "401" ]; then echo "PASS  401 - refusal is coming from the right layer"
else echo "FAIL  got $C"; fail=1; fi

echo
echo "=== CONTROL: a non-recording type (guard's when() is false) is untouched ==="
C=$(curl -s -o /tmp/.b4 -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $TA" "$API/api/media/$CO/profile/zz-$TS.png")
if [ "$C" = "302" ]; then echo "PASS  302 - the refusing role still reaches non-recording media, as before"
else echo "FAIL  got $C"; fail=1; fi

echo
echo "=== CONTROL: plan entitlement was NOT flipped (the whole reason this patch is narrow) ==="
echo "    Every request above ran through PlanEntitlementGuard. If PLAN_ENFORCE had"
echo "    been flipped to enforce, the 302 controls would have become 403s instead."
echo -n "    planGuard refusals in the live log since this patch: "
grep -c 'planGuard: refused' /root/.pm2/logs/default-api-error-23.log 2>/dev/null || echo 0
echo "    (was 0 before the patch; a jump here means the plan guard started refusing - roll back)"

echo
echo "=== cleanup ==="
M "delete from mycountrymobile_db.devices_securities where uuid in ('$DA','$DC');"
M "delete from mycountrymobile_db.users where uuid in ('$UA','$UC');"
M "delete from mycountrymobile_db.custom_roles where uuid='$CR';"
echo -n "users left with marker (must be 0): "; M "select count(*) from mycountrymobile_db.users where first_name='$MARK';"
echo -n "roles left with marker (must be 0): "; M "select count(*) from mycountrymobile_db.custom_roles where name='$MARK-norec';"
echo -n "CONTROL cleanup query works, users still in the test company: "; M "select count(*) from mycountrymobile_db.users where company_uuid='$CO';"
rm -f /tmp/.b4

echo
[ "$fail" = 0 ] && echo "ALL CHECKS PASSED - enforcement still on, ordinary traffic unaffected, and the shipped bytes fail closed." \
                || { echo "SOME CHECKS FAILED - consider rollback-permission-failclosed.sh --reload"; exit 1; }
