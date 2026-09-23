#!/usr/bin/env bash
#
# POST-DEPLOY attack-plus-control for B-NEW-3 (the /api/media/direct/ secret scope).
#
# *** RUN ONLY AFTER the patch is applied AND reloaded on 181. ***
# Host: 104.194.8.181. 142.93.121.121 is RETIRED - never target it.
#
# MIDDLEWARE IN FRONT OF WHAT WE ARE TESTING (the Q-2 lesson: a request that dies
# at a validator proves nothing in either direction):
#   GET /api/media/direct/:uuid/:type/:file_name carries NO body validator - it is
#   a GET with everything in the path. The only thing in front of directTypeGuard
#   is AuditTrail(MEDIA_RULES), which does not reject. So a 401 here is the guard
#   speaking, and any other status means the guard ADMITTED the request.
#   That distinction is the whole test, so it is asserted explicitly below:
#   401 == refused by the guard; anything else == admitted.
#
# The secret is read from .env and NEVER printed.
#
set -euo pipefail
cd /var/www/prod/default-api

SEC=$(grep '^PRIVATE_CALL_SECRET=' .env | cut -d= -f2- | tr -d '"'"'"' \r')
[ -n "$SEC" ] || { echo "ABORT: PRIVATE_CALL_SECRET not readable"; exit 1; }
API=https://api2.mycountrymobile.com
CO="${CO:-2e50ce23-4d76-4dba-a50f-d6de780fc8a3}"   # a disposable TEST company
TS=$(date +%s)

echo "HOST $(hostname)  $(date -u)"
echo -n "gate present in the RUNNING file (must be >=1): "
grep -c 'MCM_DIRECT_SECRET_SCOPE_V1' dist/routers/mediaRoute.js \
  || { echo "ABORT: patch not in the dist - do not run this"; exit 1; }
echo "allowlist as shipped: $(grep -o 'const DIRECT_SECRET_TYPES = new Set(\[[^]]*\])' dist/routers/mediaRoute.js)"

fail=0
probe(){ # label type header expect_refused
  local code
  if [ -n "$3" ]; then
    code=$(curl -s -o /tmp/.b3 -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $3" "$API/api/media/direct/$CO/$2/zz-$TS.bin")
  else
    code=$(curl -s -o /tmp/.b3 -w '%{http_code}' --max-time 30 "$API/api/media/direct/$CO/$2/zz-$TS.bin")
  fi
  local refused="no"; [ "$code" = "401" ] && refused="yes"
  local want="$4"
  if [ "$refused" = "$want" ]; then echo "PASS  $1 -> $code ($([ "$refused" = yes ] && echo 'refused by the guard' || echo 'admitted past the guard'))"
  else echo "FAIL  $1 -> $code, wanted refused=$want"; echo "        body: $(head -c 120 /tmp/.b3)"; fail=1; fi
}

echo; echo "=== ATTACK: a valid switch secret must no longer open customer audio ==="
probe "secret + type=recording" recording "$SEC" yes
probe "secret + type=voicemail" voicemail "$SEC" yes
probe "secret + type=mms"       mms       "$SEC" yes
probe "secret + type=profile"   profile   "$SEC" yes

echo; echo "=== CONTROL: the switch's own legitimate use MUST keep working ==="
echo "    (these must NOT be 401. A 404 here is fine and expected - it means the"
echo "     guard admitted the request and storage had no object at that key.)"
probe "secret + type=greeting  <-- the switch's only /direct/ fetch" greeting "$SEC" no
probe "secret + type=prompt"    prompt    "$SEC" no

echo; echo "=== CONTROL: the two public-by-design types are untouched ==="
probe "no credential + type=fax"             fax             "" no
probe "no credential + type=video_recording" video_recording "" no

echo; echo "=== CONTROL: the guard still refuses a bad/absent credential ==="
probe "wrong secret + type=greeting" greeting "zzznotthesecret" yes
probe "no header    + type=greeting" greeting ""                yes
probe "wrong secret + type=recording" recording "zzznotthesecret" yes

echo; echo "=== STRONGEST CONTROL: a REAL greeting must still be served (200) ==="
echo "    Call audio is the thing this patch must not break. If a real greeting"
echo "    object exists for a test company, fetch it and require a 200."
DBU=$(grep '^DB_USER=' .env | cut -d= -f2-); DBP=$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)
DBN=$(mysql -u"$DBU" -p"$DBP" --silent --skip-column-names -e \
  "select db_name from mycountrymobile_db.companies where uuid='$CO';" 2>/dev/null || true)
GF=""
if [ -n "$DBN" ]; then
  GF=$(mysql -u"$DBU" -p"$DBP" --silent --skip-column-names -e \
    "select filename from ${DBN}.ivrfiles where type='greeting' and (is_default is null or is_default=0) limit 1;" 2>/dev/null || true)
fi
if [ -n "$GF" ]; then
  C=$(curl -s -o /tmp/.b3 -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $SEC" \
      "$API/api/media/direct/$CO/greeting/$(printf %s "$GF" | sed 's/ /%20/g')")
  if [ "$C" = "200" ]; then echo "PASS  real greeting served -> 200, $(wc -c < /tmp/.b3) bytes"
  else echo "FAIL  real greeting -> $C (call audio may be broken)"; fail=1; fi
else
  echo "SKIP  no real greeting row found for this test company."
  echo "      NOT a pass. Before calling this CONFIRMED, place a test IVR call and"
  echo "      hear the menu greeting play - that is the behavioural control."
fi
rm -f /tmp/.b3

echo
[ "$fail" = 0 ] && echo "ALL CHECKS PASSED - the secret no longer opens recordings, and greeting/prompt still work." \
                || { echo "SOME CHECKS FAILED - consider rollback-direct-media-secret-scope.sh --reload"; exit 1; }
