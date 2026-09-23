#!/usr/bin/env bash
# Behavioural check for U-34: do /api/did/list and /api/did/owned-list refuse
# an anonymous caller, and does everything else still behave?
#
#   ./verify-did-list-auth.sh                       # public API from anywhere
#   BASE=http://127.0.0.1:3000 ./verify-did-list-auth.sh    # on 181 itself
#   TOKEN=eyJ... ./verify-did-list-auth.sh          # also prove a logged-in
#                                                   # caller still gets data
#
# Run it BEFORE the reload to record the defect, and AFTER the reload to prove
# the fix. Before the reload the two TARGET rows are expected to FAIL - that is
# the point of running it first.
#
# It only issues GETs. It writes nothing and changes nothing.
set -uo pipefail

BASE="${BASE:-https://api2.mycountrymobile.com}"
TOKEN="${TOKEN:-}"

pass=0; fail=0

hit() { # path -> http code, unauthenticated
  curl -s -o /dev/null -w '%{http_code}' --max-time 25 "${BASE}/api/$1" 2>/dev/null
}

row() { # label expected actual
  if [ "$2" = "$3" ]; then
    printf '  PASS  %-34s %s\n' "$1" "$3"; pass=$((pass+1))
  else
    printf '  FAIL  %-34s got %s, want %s\n' "$1" "$3" "$2"; fail=$((fail+1))
  fi
}

echo "base: $BASE"
echo "host: $(hostname)   $(date -u '+%Y-%m-%d %H:%M:%SZ')"
echo ""

echo "TARGETS - must refuse an anonymous caller after the fix"
row "did/list"            401 "$(hit did/list)"
row "did/owned-list"      401 "$(hit did/owned-list)"
echo ""

echo "CONTROLS - protected siblings, must still refuse (unchanged)"
row "did/numbers"         401 "$(hit did/numbers)"
row "did/pending-release" 401 "$(hit did/pending-release)"
echo ""

echo "CONTROLS - the sign-up catalogue, must STILL BE OPEN (not broken)"
row "did/country-list"          200 "$(hit did/country-list)"
row "did/city-list"             200 "$(hit did/city-list)"
row "did/inventory/available"   200 "$(hit did/inventory/available)"
echo ""

echo "CONTROL - a route that does not exist, proves the probe is meaningful"
row "did/definitely-not-a-route" 404 "$(hit did/definitely-not-a-route)"
echo ""

if [ -n "$TOKEN" ]; then
  echo "AUTHENTICATED - a real login must still receive the list"
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 \
        -H "Authorization: Bearer ${TOKEN}" "${BASE}/api/did/list" 2>/dev/null)
  row "did/list with a token" 200 "$c"
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 \
        -H "Authorization: Bearer ${TOKEN}" "${BASE}/api/did/owned-list" 2>/dev/null)
  row "did/owned-list with a token" 200 "$c"
  echo ""
else
  echo "NOTE: no TOKEN given, so the logged-in case was NOT tested."
  echo "      Neither handler reads req.auth, so the body cannot change for a"
  echo "      logged-in caller - but that is reasoning, not a measurement."
  echo "      Pass TOKEN=... to turn it into one."
  echo ""
fi

echo "passed $pass, failed $fail"
[ "$fail" -eq 0 ]
