#!/usr/bin/env bash
#
# CC-5 - regression guard and attack-plus-control for campaign-api's RequireAdmin.
#
# THIS IS NOT A POST-DEPLOY SCRIPT FOR A FIX. As of 2026-09-20 there is nothing to
# deploy: the live bundle on 181 has had no x-user-role fallback since 9 September
# 2026. What this script is for is catching the REGRESSION - the source on 215
# (feat/outbound-dialer) still carries the fallback, so the next rebuild of
# campaign-api would put it back. Run it after ANY campaign-api deploy.
#
# HOST: requests are made on 104.194.8.181 ("181", hostname reliablesite), because
# port 3008 is not reachable from anywhere else. The external-reachability check
# is deliberately run FROM 215, which is the whole point of it.
# 142.93.121.121 is RETIRED and is never contacted.
#
# WHAT SITS IN FRONT OF WHAT IS BEING TESTED - name it, do not assume it
# ----------------------------------------------------------------------
# All three routes that use RequireAdmin are chained:
#     Auth  ->  Validator(<Joi schema>, 'body')  ->  RequireAdmin  ->  handler
#
#   Auth               401 "Missing required headers" if x-db-name,
#                      x-user-company_uuid, x-user-user_uuid or x-user-role is absent.
#                      It also SETS req.user.role from x-user-role - which is why
#                      the fallback RequireAdmin used to have was dead code.
#   Validator          422 if the body fails the route's Joi schema. This is the
#                      trap that made the first Q-2 verification run report three
#                      failures that were not real, so every body below is chosen
#                      to PASS its schema:
#                        /api/v1/campaign/active/list
#                            activeCampaignListValidation = paginationSchema.append({})
#                            -> all keys optional, but .unknown(false): {} is valid,
#                               any unexpected key is 422.
#                        /api/v1/campaign/queue/member/state
#                            memberStateValidation -> user_uuid required (min 1),
#                            action required and one of suspend|restore|remove.
#                        /api/v1/campaign/queue/callbacks/cancel
#                            queueCallbackCancelValidation -> id required, 8..64 chars.
#   RequireAdmin       403 {"success":false,"error":{"message":"ADMIN role required"}}
#
# So every assertion below is on BODY SHAPE as well as status: a 403 that does not
# carry "ADMIN role required" is not this guard refusing, and a 401 that does not
# carry "Missing required headers" is not Auth refusing.
#
set -uo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/campaign-api/dist/src/index.js
BASE=http://127.0.0.1:3008/api/v1/campaign

PASS=0; FAIL=0; SKIP=0
ok(){   echo "  PASS   $1"; PASS=$((PASS+1)); }
bad(){  echo "  FAIL   $1"; FAIL=$((FAIL+1)); }
skip(){ echo "  SKIP   $1"; SKIP=$((SKIP+1)); }

echo "=== 0. what is running, and where ==="
ssh "$HOST" "hostname; date -u; stat -c 'file mtime=%y size=%s' $F; md5sum $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"campaign-api\"))')
  echo \"proc start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"" | sed 's/^/  /'

echo
echo "=== 1. REGRESSION GUARD: the fallback must not be back in the bundle ==="
N_HDR=$(ssh "$HOST" "grep -c 'x-user-role' $F" 2>/dev/null)
N_RA=$(ssh "$HOST" "grep -c 'RequireAdmin' $F" 2>/dev/null)
N_CTL=$(ssh "$HOST" "grep -c 'zzznotamarker' $F || true" 2>/dev/null)
N_FALLBACK=$(ssh "$HOST" "grep -c 'req.user?.role || req.headers' $F || true" 2>/dev/null)
echo "    x-user-role occurrences : $N_HDR   (must be 1 - Auth.ts, and only Auth.ts)"
echo "    RequireAdmin (control)  : $N_RA   (must be > 1, or the search is broken)"
echo "    zzznotamarker (control) : $N_CTL   (must be 0, or the search matches anything)"
echo "    the fallback expression : $N_FALLBACK   (must be 0)"
if [ "$N_RA" -gt 1 ] && [ "$N_CTL" = "0" ]; then
  ok "the search discriminates (positive control found, negative control absent)"
else
  bad "the search does NOT discriminate - nothing below can be trusted"
fi
if [ "$N_HDR" = "1" ] && [ "$N_FALLBACK" = "0" ]; then
  ok "RequireAdmin does not read the header a second time"
else
  bad "THE FALLBACK IS BACK. A campaign-api rebuild has reintroduced CC-5."
  echo "         Fix: python3 backend-patches/campaign-api/patch_require_admin_header_fallback.py --check $F"
fi

echo
echo "=== 2. ATTACK from OUTSIDE: campaign-api must not be reachable at all ==="
echo "    run from this machine ($(hostname -I | awk '{print $1}')) against 104.194.8.181"
for p in 3008 443; do
  S=$(date +%s%N)
  timeout 8 bash -c "cat < /dev/null > /dev/tcp/104.194.8.181/$p" 2>/dev/null && R=CONNECTED || R=BLOCKED
  E=$(date +%s%N); MS=$(( (E-S)/1000000 ))
  if [ "$p" = 3008 ]; then
    if [ "$R" = BLOCKED ]; then ok "port 3008 from outside: $R (${MS} ms)"; else bad "port 3008 from outside: CONNECTED - campaign-api IS exposed, CC-5 becomes live"; fi
  else
    if [ "$R" = CONNECTED ]; then ok "port 443 control: $R (${MS} ms) - so the test can tell open from blocked"; else bad "port 443 control failed - this test proves nothing"; fi
  fi
done
NGX=$(ssh "$HOST" "nginx -T 2>/dev/null | grep -cE 'proxy_pass.*:3008'")
NGXC=$(ssh "$HOST" "nginx -T 2>/dev/null | grep -cE 'proxy_pass.*:3000'")
if [ "$NGX" = "0" ] && [ "$NGXC" -gt 0 ]; then
  ok "no loaded nginx server proxies :3008 (control: :3000 appears $NGXC times)"
else
  bad "nginx proxies :3008 ($NGX hits) - campaign-api is publicly routed"
fi

echo
echo "=== 3. ATTACK on the box: the header alone must be worth nothing ==="
echo "    Auth refuses before RequireAdmin is ever reached, which is exactly why"
echo "    CC-5 was never a live bypass on any route that exists."
for R in "active/list|{}" "queue/member/state|{\"user_uuid\":\"zz-not-a-member\",\"action\":\"restore\"}"; do
  P="${R%%|*}"; B="${R##*|}"
  OUT=$(ssh "$HOST" "curl -s -o /tmp/mcm-cc5.out -w '%{http_code}' --max-time 8 -X POST '$BASE/$P' -H 'content-type: application/json' -H 'x-user-role: ADMIN' -d '$B'; cat /tmp/mcm-cc5.out; rm -f /tmp/mcm-cc5.out" 2>/dev/null)
  CODE="${OUT:0:3}"; BODY="${OUT:3}"
  if [ "$CODE" = "401" ] && echo "$BODY" | grep -q 'Missing required headers'; then
    ok "$P with only x-user-role: ADMIN -> 401 from Auth"
  else
    bad "$P with only x-user-role: ADMIN -> $CODE  body: $(echo "$BODY" | head -c 120)"
  fi
done

echo
echo "=== 4. CONTROL: those 401s mean 'the route exists', not 'no such route' ==="
OUT=$(ssh "$HOST" "curl -s -o /tmp/mcm-cc5.out -w '%{http_code}' --max-time 8 -X POST '$BASE/zz-no-such-route' -H 'content-type: application/json' -d '{}'; cat /tmp/mcm-cc5.out; rm -f /tmp/mcm-cc5.out" 2>/dev/null)
if [ "${OUT:0:3}" = "404" ]; then
  ok "an invented route answers 404, so 401 above really does mean the route is live"
else
  bad "an invented route answered ${OUT:0:3}, not 404 - the discriminator does not work"
fi

echo
echo "=== 5. CONTROL: a legitimate ADMIN must still succeed ==="
echo "    This needs a DISPOSABLE test account's identifiers. Nothing is hard-coded"
echo "    in this repo and no real customer's row is used. Supply them as"
echo "    environment variables, from an account you created for this and will"
echo "    delete afterwards:"
echo "        MCM_TEST_DB=<x-db-name> MCM_TEST_COMPANY=<uuid> MCM_TEST_USER=<uuid>"
if [ -n "${MCM_TEST_DB:-}" ] && [ -n "${MCM_TEST_COMPANY:-}" ] && [ -n "${MCM_TEST_USER:-}" ]; then
  H="-H 'x-db-name: $MCM_TEST_DB' -H 'x-user-company_uuid: $MCM_TEST_COMPANY' -H 'x-user-user_uuid: $MCM_TEST_USER'"
  OUT=$(ssh "$HOST" "curl -s -o /tmp/mcm-cc5.out -w '%{http_code}' --max-time 15 -X POST '$BASE/active/list' -H 'content-type: application/json' $H -H 'x-user-role: ADMIN' -d '{}'; cat /tmp/mcm-cc5.out; rm -f /tmp/mcm-cc5.out" 2>/dev/null)
  CODE="${OUT:0:3}"; BODY="${OUT:3}"
  case "$CODE" in
    200) ok "ADMIN -> active/list: 200. The admin path still works." ;;
    422) bad "ADMIN -> active/list: 422 - the request died at the Joi VALIDATOR, not at the guard. The body is wrong, not the gate. Fix the body and re-run." ;;
    403) bad "ADMIN -> active/list: 403 'ADMIN role required' - the guard is refusing a real admin. ROLL BACK." ;;
    *)   bad "ADMIN -> active/list: $CODE  body: $(echo "$BODY" | head -c 140)" ;;
  esac

  OUT=$(ssh "$HOST" "curl -s -o /tmp/mcm-cc5.out -w '%{http_code}' --max-time 15 -X POST '$BASE/active/list' -H 'content-type: application/json' $H -H 'x-user-role: AGENT' -d '{}'; cat /tmp/mcm-cc5.out; rm -f /tmp/mcm-cc5.out" 2>/dev/null)
  if [ "${OUT:0:3}" = "403" ] && echo "${OUT:3}" | grep -q 'ADMIN role required'; then
    ok "AGENT -> active/list: 403 'ADMIN role required' - the guard is doing its job"
  else
    bad "AGENT -> active/list: ${OUT:0:3} - expected 403 from RequireAdmin"
  fi
else
  skip "no disposable test account supplied, so the legitimate-ADMIN control did not run."
  echo "         THIS IS NOT A PASS. The behavioural table"
  echo "         (backend-patches/campaign-api/tests/require-admin.table.test.cjs)"
  echo "         exercises the admit path against the real compiled bytes, but a"
  echo "         live 200 through the real service is a stronger claim and is owed."
fi

echo
echo "=== 6. queue/member/state success control - deliberately NOT run ==="
skip "a successful call to queue/member/state SUSPENDS or RESTORES a real queue"
echo "         member. Running it as a 'control' would change a customer's call"
echo "         handling to prove a security check, which is not an acceptable"
echo "         trade. Its ATTACK path is covered in section 3, and its admit path"
echo "         is covered by the behavioural table against the real bytes."

echo
echo "========================================================================"
echo "  PASS $PASS   FAIL $FAIL   SKIP $SKIP"
if [ "$FAIL" -gt 0 ]; then echo "  FAILED - read section 1 first: a regression is the likeliest cause."; exit 1; fi
if [ "$SKIP" -gt 0 ]; then echo "  No failures, but $SKIP check(s) were SKIPPED and a skip is NOT a pass."; exit 0; fi
echo "  All checks passed. Still not CONFIRMED - that is the Auditor's word."
