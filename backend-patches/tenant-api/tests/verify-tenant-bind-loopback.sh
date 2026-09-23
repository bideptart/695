#!/usr/bin/env bash
#
# Verification for SVC-BIND-1 (tenant-api loopback bind), with controls.
#
# Run this AFTER apply-tenant-bind-loopback.sh --apply --restart.
# It writes nothing and restarts nothing. Safe to run before the patch too -
# run it before AND after; the "before" run is the baseline that makes the
# "after" run mean something.
#
# THE MIDDLEWARE IN FRONT OF EVERYTHING TESTED HERE, in order, so a failure is
# read at the right layer (this is the Q-2 lesson: a test that dies at a
# validator reports a false failure at the gate):
#
#   process ->  cors()  ->  hpp()  ->  helmet()  ->  express.json({50mb})
#           ->  express.urlencoded  ->  express.static("public")
#           ->  Logger (writes logs/requests-YYYY-MM-DD.log)
#           ->  ApiRoute router:  RecordingAccessFilter  (router-wide, runs first)
#           ->  per route: TenantValidator (some routes)  ->  TenantAuthMiddleware
#                          or PrivateCallAuth (the 2 /internal/* routes)
#                          or NOTHING AT ALL (the 2 /webhook/* routes - see the report)
#
# What each status means on this service:
#   connection refused  the listener is not on that address        <- the thing being changed
#   400                 TenantAuthMiddleware: headers missing      <- reached the app
#   401                 PrivateCallAuth: wrong/absent shared secret
#   404                 no such route                              <- reached the router
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
P=3001

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo "patch marker in the file:"
ssh "$HOST" "grep -c MCM_TENANT_BIND_LOOPBACK_V1 /var/www/prod/tenant-api/dist/app.js || true"
echo "process must be NEWER than the file:"
ssh "$HOST" "stat -c '  file  mtime: %y' /var/www/prod/tenant-api/dist/app.js
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"tenant-api\"))')
  echo \"  proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\""

echo; echo "=== the listener itself ==="
ssh "$HOST" "ss -lntp | grep ':$P ' || echo '  NOTHING LISTENING ON $P'"
echo "  expected after the patch: 127.0.0.1:$P and [::1]:$P   -   NOT *:$P"

echo; echo "=== ATTACK: dial tenant-api on the box's PUBLIC address ==="
echo "    (this is the path the security sweep used; it must stop working)"
ssh "$HOST" "curl -s -o /dev/null -w '  public  104.194.8.181:$P/  -> %{http_code} (000 = refused/unreachable)\n' \
   --max-time 5 http://104.194.8.181:$P/ || echo '  public  104.194.8.181:$P/  -> connection refused'"

echo; echo "=== CONTROLS: the three addresses real callers use must all still answer ==="
echo "    A 404 here is a PASS: it means the request reached the router."
for addr in "localhost" "127.0.0.1" "[::1]"; do
  ssh "$HOST" "curl -s -o /dev/null -w '  %{http_code}  <- $addr:$P/api/v1/zzz-no-such-route (expect 404)\n' \
     --max-time 5 -X POST http://$addr:$P/api/v1/zzz-no-such-route || echo '  REFUSED <- $addr:$P  *** this is a FAILURE ***'"
done

echo; echo "=== CONTROL: TenantAuthMiddleware still reached, and still answers 400 ==="
echo "    400 'Tenant and User headers are required' proves the request got past"
echo "    cors/hpp/helmet/json/Logger/RecordingAccessFilter to the auth middleware."
ssh "$HOST" "curl -s -m 5 -o /tmp/mcm_v1.out -w '  %{http_code}  ' -X POST \
   -H 'Content-Type: application/json' -d '{}' \
   http://localhost:$P/api/v1/user/company-settings/list; head -c 120 /tmp/mcm_v1.out; echo; rm -f /tmp/mcm_v1.out"

echo; echo "=== CONTROL: PrivateCallAuth still reached, and still answers 401 ==="
echo "    401 'Unauthorized Access' proves campaign-api's gate is intact."
ssh "$HOST" "curl -s -m 5 -o /tmp/mcm_v2.out -w '  %{http_code}  ' -X POST \
   -H 'Content-Type: application/json' -H 'Authorization: Bearer not-the-secret' -d '{}' \
   http://localhost:$P/api/v1/internal/live-call-today-summary; head -c 120 /tmp/mcm_v2.out; echo; rm -f /tmp/mcm_v2.out"

echo; echo "=== THE CONTROL THAT ACTUALLY MATTERS: real traffic is still being served ==="
echo "    Synthetic 404s prove the socket is open. Only real requests with real"
echo "    200s prove default-api and campaign-api can still reach it."
ssh "$HOST" "f=/var/www/prod/tenant-api/logs/requests-\$(date -u +%Y-%m-%d).log
  echo \"  log: \$f\"
  echo -n '  requests in the last 5 minutes: '
  awk -v cut=\"\$(date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M)\" '\$0 ~ /Request:/ && substr(\$0,2,16) >= cut' \$f | wc -l
  echo '  most recent 3 request/response pairs:'
  grep -E 'Request:|Response:' \$f | tail -6 | cut -c1-150 | sed 's/^/    /'"

echo
echo "PASS requires ALL of:"
echo "  * listener shows 127.0.0.1:$P and [::1]:$P, and NOT *:$P"
echo "  * public 104.194.8.181:$P refused"
echo "  * all three loopback addresses answer 404 on the invented route"
echo "  * TenantAuthMiddleware answers 400, PrivateCallAuth answers 401"
echo "  * real traffic keeps flowing with 200s after the restart"
echo
echo "This script cannot mark anything CONFIRMED. The Auditor does that."
