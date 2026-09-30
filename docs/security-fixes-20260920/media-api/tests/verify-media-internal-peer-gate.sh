#!/usr/bin/env bash
#
# P0-5 - attack-plus-control to run AFTER the media-api peer gate is deployed.
#
# Run it ON or FROM 215 against 181; every request is made on 181 itself, because
# the point of the test is which SOURCE ADDRESS the request arrives from, and that
# cannot be arranged from another machine while the firewall DROPs 3005.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
#
# WHAT SITS IN FRONT OF WHAT IS BEING TESTED - state it, do not assume it
# ----------------------------------------------------------------------
# From media-api's compiled src/app.ts, in order:
#     cors -> hpp -> helmet -> express.json -> express.urlencoded ->
#     express.static("public") -> Logger -> InternalServerCall -> the router
#
# The gate is installed with app.use(), i.e. BEFORE routing, so it runs ahead of
# every route and ahead of every Joi Validator. That is what makes the
# discriminator clean and it is the reason this script can assert on status alone
# for the gate itself:
#     403 with {"error":{"message":"Access forbidden: ..."}}  = THE GATE REFUSED
#     anything else                                           = the gate ADMITTED
# The 422 trap that broke the first Q-2 verification run cannot happen here: the
# only Validators in media-api are on POST /upload/url, DELETE /delete and
# POST /get-bucket-size, and all three sit BEHIND this gate. Every request below
# is a GET on /api/v1/:uuid/:type/:file_name, which has no validator at all.
#
# NO CUSTOMER AUDIO IS TOUCHED BY THE ATTACKS. They use a made-up company and a
# made-up file name. MediaRepository.getPresignedUrl never checks that the object
# exists - it just signs the key - so a made-up key still returns 200 when the
# gate admits. That makes it a perfect discriminator that leaks nothing.
#
set -uo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/media-api/dist/src/index.js
MARKER=MCM_MEDIA_PEER_GATE_V1
LOGDIR=/var/www/prod/media-api/logs

PASS=0; FAIL=0; SKIP=0
ok(){   echo "  PASS   $1"; PASS=$((PASS+1)); }
bad(){  echo "  FAIL   $1"; FAIL=$((FAIL+1)); }
skip(){ echo "  SKIP   $1"; SKIP=$((SKIP+1)); }

echo "=== 0. preflight: is the patch actually in the RUNNING process? ==="
PRE=$(ssh "$HOST" "
  hostname
  echo -n 'marker in the live file: '; grep -c '$MARKER' $F || true
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"media-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  FT=\$(stat -c %Y $F); PT=\$(date -d \"\$(ps -o lstart= -p \$PID)\" +%s)
  if [ \"\$PT\" -gt \"\$FT\" ]; then echo 'PROCESS_NEWER: yes'; else echo 'PROCESS_NEWER: NO'; fi
")
echo "$PRE" | sed 's/^/  /'
if ! echo "$PRE" | grep -q 'marker in the live file: 1'; then
  echo
  echo "REFUSING TO RUN: the marker is not in the live bundle on 181."
  echo "Nothing below would be a test of this patch. Apply and reload first."
  exit 2
fi
if ! echo "$PRE" | grep -q 'PROCESS_NEWER: yes'; then
  echo
  echo "REFUSING TO RUN: the media-api process is OLDER than the file it runs."
  echo "A patch on disk is not a patch in the running process. Reload first."
  exit 2
fi

BOGUS=/api/v1/zzprobe-not-a-company/greeting/zzprobe-does-not-exist.wav

echo
echo "=== 1. ATTACK: a non-loopback peer must now be refused, whatever Host it claims ==="
echo "    (all four of these returned 200 and a presigned URL before the patch -"
echo "     that is the hole; the table test proves the old gate admits them)"
for spec in "104.194.8.181|localhost" "172.17.0.1|localhost" "172.18.0.1|10.0.20.7" "104.194.8.181|localhost:5173"; do
  IFACE="${spec%%|*}"; H="${spec##*|}"
  CODE=$(ssh "$HOST" "curl -s -o /dev/null -w '%{http_code}' --max-time 8 --interface $IFACE -H 'Host: $H' 'http://$IFACE:3005$BOGUS'" 2>/dev/null)
  BODY=$(ssh "$HOST" "curl -s --max-time 8 --interface $IFACE -H 'Host: $H' 'http://$IFACE:3005$BOGUS'" 2>/dev/null | head -c 120)
  # assert by SHAPE, not by status alone: a 403 from somewhere else is not a pass
  if [ "$CODE" = "403" ] && echo "$BODY" | grep -q 'Access forbidden'; then
    ok "peer $IFACE, Host: $H -> 403 from the gate"
  else
    bad "peer $IFACE, Host: $H -> $CODE  body: $BODY"
  fi
done

echo
echo "=== 2. CONTROL: the legitimate loopback caller must still be admitted ==="
for H in localhost localhost:3005 127.0.0.1:3005; do
  CODE=$(ssh "$HOST" "curl -s -o /dev/null -w '%{http_code}' --max-time 8 -H 'Host: $H' 'http://127.0.0.1:3005$BOGUS'" 2>/dev/null)
  if [ "$CODE" != "403" ]; then
    ok "loopback, Host: $H -> $CODE (admitted past the gate)"
  else
    bad "loopback, Host: $H -> 403 - THE GATE IS REFUSING THE REAL CALLER. ROLL BACK."
  fi
done

echo
echo "=== 3. THE CONTROL THAT MATTERS MOST: a REAL greeting must still be served ==="
echo "    Breaking call audio to close a gate nothing can currently reach would be"
echo "    a bad trade. This is the check that catches it."
REAL=$(ssh "$HOST" "grep -ho '/api/v1/[0-9a-f-]\{36\}/\(greeting\|prompt\)/[A-Za-z0-9._-]*' $LOGDIR/requests-*.log 2>/dev/null | tail -200 | sort -u | tail -1")
if [ -z "$REAL" ]; then
  skip "no real greeting or prompt fetch found in media-api's own request log."
  echo "         THIS IS NOT A PASS. Before anyone calls this CONFIRMED, somebody"
  echo "         must place a test IVR call on 181 and HEAR the menu greeting play."
else
  CODE=$(ssh "$HOST" "curl -s -o /tmp/mcm-greet.out -w '%{http_code}' --max-time 10 -H 'Host: localhost' 'http://127.0.0.1:3005$REAL'; head -c 200 /tmp/mcm-greet.out > /tmp/mcm-greet.head; rm -f /tmp/mcm-greet.out; cat /tmp/mcm-greet.head; rm -f /tmp/mcm-greet.head" 2>/dev/null | head -1)
  RESP=$(ssh "$HOST" "curl -s --max-time 10 -H 'Host: localhost' 'http://127.0.0.1:3005$REAL'" 2>/dev/null)
  # assert by shape: a 200 whose body has no signed url is not a served greeting
  if echo "$RESP" | grep -q '"success":true' && echo "$RESP" | grep -q 'X-Amz-Signature'; then
    ok "a real greeting/prompt key presigned over loopback: 200 with a signed URL"
    echo "         (the URL itself is deliberately not printed)"
  else
    bad "a real greeting/prompt key did NOT presign. ROLL BACK - this is call audio."
    echo "         path tried: $(echo "$REAL" | sed 's#/api/v1/[0-9a-f-]*/#/api/v1/<company>/#')"
  fi
fi

echo
echo "=== 4. CONTROL: real traffic is still flowing through the gate ==="
echo "    A zero here proves nothing on its own, so the count is compared against"
echo "    the same count for the day before."
TODAY=$(ssh "$HOST" "date -u +%F")
YDAY=$(ssh "$HOST" "date -u -d yesterday +%F")
T403=$(ssh "$HOST" "grep -c 'Access forbidden' $LOGDIR/requests-$TODAY.log 2>/dev/null || echo 0")
T200=$(ssh "$HOST" "grep -c 'Response: 200' $LOGDIR/requests-$TODAY.log 2>/dev/null || echo 0")
Y200=$(ssh "$HOST" "grep -c 'Response: 200' $LOGDIR/requests-$YDAY.log 2>/dev/null || echo 0")
echo "    200s today: $T200    200s yesterday: $Y200    refusals today: $T403"
if [ "$T200" -gt 0 ]; then
  ok "media-api is still answering real requests after the reload"
else
  bad "media-api has answered NOTHING today - check pm2 status before trusting anything above"
fi

echo
echo "=== 5. CONTROL: is the new gate refusing anybody it should not? ==="
echo "    The patch logs one line per distinct refused peer per 10 minutes."
ssh "$HOST" "pm2 logs media-api --nostream --lines 400 2>/dev/null | grep '$MARKER refused' | tail -20" | sed 's/^/    /' || true
echo "    Read those peers. 127.x or ::1 there means the gate is refusing the real"
echo "    caller and you roll back. A docker-bridge or public address means the"
echo "    patch is doing its job."

echo
echo "=== 6. CONTROL: default-api's own recording authorisation is UNCHANGED ==="
echo "    This patch must not have moved the layer that actually knows who the"
echo "    caller is. Re-run the P0-5 default-api attack-plus-control from"
echo "    docs/BUILD-SECURITY-FIXES.md unchanged: a token without"
echo "    reports.action.call_recording_listen must still get 403, and a token"
echo "    with it must still get 302. Not automated here because it needs"
echo "    disposable accounts minted and then deleted."
skip "default-api attack-plus-control - run it by hand, it is not covered above"

echo
echo "========================================================================"
echo "  PASS $PASS   FAIL $FAIL   SKIP $SKIP"
if [ "$FAIL" -gt 0 ]; then
  echo "  FAILED. Roll back now:"
  echo "    bash docs/security-fixes-20260920/media-api/rollback-media-internal-peer-gate.sh --reload"
  exit 1
fi
if [ "$SKIP" -gt 0 ]; then
  echo "  No failures, but $SKIP check(s) were SKIPPED and a skip is NOT a pass."
  echo "  This is not CONFIRMED until they are run."
  exit 0
fi
echo "  All checks passed. Still not CONFIRMED - that is the Auditor's word."
