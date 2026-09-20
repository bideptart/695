#!/usr/bin/env bash
# Post-deploy proof for patch_people_access_holes.py  (parity sheet rows 29 and 33)
#
# Run this AFTER the patch is applied AND default-api has been restarted.
# A file on disk is not a file in the running process; this script is the only
# thing that settles whether the change is live.
#
# EVERY check here is a PAIR: the attack that must now fail, and the control
# that must still succeed. A 401 on its own proves nothing -- it could mean the
# endpoint was broken rather than protected.
#
# Usage:
#   ./verify-people-access-holes.sh                      # part 1 only (no token needed)
#   TOKEN=<a valid bearer token> ./verify-people-access-holes.sh
#   AGENT_TOKEN=<an AGENT's token> ADMIN_TOKEN=<that company's owner> ./verify-people-access-holes.sh
#
# Get a token the ordinary way, by signing in as a throwaway account. Never take
# a real customer's credentials to run a proof.

set -u
API="${API:-https://api2.mycountrymobile.com}"
pass=0; fail=0; skip=0

hit() { # hit <method> <path> <token-or-empty> <json-body>  -> prints status code
  local m="$1" p="$2" t="$3" b="$4"
  if [ -n "$t" ]; then
    curl -sS -o /tmp/vpah.out -w '%{http_code}' -X "$m" "$API$p" \
      -H 'Content-Type: application/json' -H "Authorization: Bearer $t" -d "$b"
  else
    curl -sS -o /tmp/vpah.out -w '%{http_code}' -X "$m" "$API$p" \
      -H 'Content-Type: application/json' -d "$b"
  fi
}

expect() { # expect <name> <got> <wanted...>
  local name="$1" got="$2"; shift 2
  for want in "$@"; do
    if [ "$got" = "$want" ]; then printf '  PASS  %-62s %s\n' "$name" "$got"; pass=$((pass+1)); return; fi
  done
  printf '  FAIL  %-62s got %s, wanted one of: %s\n' "$name" "$got" "$*"; fail=$((fail+1))
}

echo "Target: $API"
echo "Host check -- name the box this evidence came from before quoting it:"
echo "  ssh root@104.194.8.181 'hostname; ps -o pid,lstart,cmd -p \$(pgrep -f dist/app.js)'"
echo

echo "PART 1 -- the unauthenticated people lookup (no token needed)"
echo "-------------------------------------------------------------"

# THE ATTACK: no token at all. Before the patch this returned 422 (it reached
# the handler) for an unknown address and 200 with company_info for a real one.
# After the patch it must be refused before the handler.
code=$(hit POST /api/user/info/via/email "" '{"email":"not-a-user-lane-c@example.invalid"}')
expect "ATTACK  info/via/email, no token, unknown address" "$code" 401

# THE CONTROL that proves the wall is the thing answering, and that this is the
# same wall every other people route sits behind.
code=$(hit POST /api/user/list "" '{"page":1,"length":5}')
expect "CONTROL user/list, no token (the wall already existed here)" "$code" 401

# THE CONTROL that proves the route is not simply broken. With a real token it
# must get past the wall -- 422 for an address that is not a user is the
# handler's own answer and is a pass.
if [ -n "${TOKEN:-}" ]; then
  code=$(hit POST /api/user/info/via/email "$TOKEN" '{"email":"not-a-user-lane-c@example.invalid"}')
  expect "CONTROL info/via/email WITH a token reaches the handler" "$code" 422 200 400
else
  echo "  SKIP  CONTROL info/via/email with a token -- set TOKEN=... to run it"
  echo "        (without this, a 401 above could just mean the route was broken)"
  skip=$((skip+1))
fi
echo

echo "PART 2 -- the seat routes, still in REPORT mode (nobody is refused yet)"
echo "----------------------------------------------------------------------"
echo "These MUST all still succeed. The guards log and let through; a 403 here"
echo "means someone flipped them to enforce without doing part 3 first."

if [ -n "${AGENT_TOKEN:-}" ]; then
  code=$(hit POST /api/user/licenses "$AGENT_TOKEN" '{"page":1,"limit":5}')
  expect "REPORT  agent can still read /licenses (200 expected today)" "$code" 200
else
  echo "  SKIP  /licenses as an AGENT -- set AGENT_TOKEN=... to run it"; skip=$((skip+1))
fi

if [ -n "${ADMIN_TOKEN:-}" ]; then
  code=$(hit POST /api/user/licenses "$ADMIN_TOKEN" '{"page":1,"limit":5}')
  expect "CONTROL owner can read /licenses" "$code" 200
else
  echo "  SKIP  /licenses as the owner -- set ADMIN_TOKEN=... to run it"; skip=$((skip+1))
fi

echo
echo "  Then read what the guards actually said, on 104.194.8.181:"
echo "    grep 'report mode, would have refused' /root/.pm2/logs/default-api-error-23.log \\"
echo "      | grep -c 'account_setting.access.USER.action'"
echo "    CONTROL, same file, a guard family we know is busy:"
echo "    grep -c 'planGuard' /root/.pm2/logs/default-api-error-23.log"
echo "  A zero from the first line proves nothing until the second line is non-zero."
echo

echo "PART 3 -- NOT RUN HERE. The destructive and cross-tenant proofs."
echo "---------------------------------------------------------------"
cat <<'NOTES'
  These need a throwaway company with two throwaway people in it, because they
  change data. They are written down so they are not forgotten, and they are
  deliberately not fired by this script.

  3a. SEAT REVOKE, wrong role.
      As an AGENT:  POST /api/user/revoke-license
                    {"licenses":[{"company_license_uuid":"<a seat in their own company>"}]}
      Today: 200, the seat is revoked. That is the defect.
      After the guard is enforced: 403.
      CONTROL: the same call as that company's owner must still return 200,
      otherwise the guard broke the feature rather than protecting it.

  3b. SEAT RE-POINT, cross-tenant.
      As an admin of company A:  POST /api/user/revoke-license
                    {"licenses":[{"company_license_uuid":"<A's seat>",
                                  "user_uuid":"<a person in company B>"}]}
      The handler scopes the WHERE clause to company A but never checks that
      user_uuid belongs to company A, so A's seat ends up pointing at B's
      person. Must become a 422 or 403.
      CONTROL: the same call with a user_uuid from company A must still work.
      Run on throwaway tenants only, and say which two in the result.

  3c. SCOPE ON LISTS (parity row 32), once ADMIN_SCOPE_ENFORCE is on.
      As a MANAGER whose scope is site S:  POST /api/user/list
      Must return only people at site S. CONTROL: the owner's identical call
      must still return the whole company, and the two counts must differ --
      if they match, the filter is not running.
      As a SUB-ADMIN whose scope is group G: the same shape, groups not sites.
      The negative: a person in neither must be absent from the MANAGER's list
      and present in the owner's.
NOTES

echo
echo "-------------------------------------------------------------"
printf 'passed %d, failed %d, skipped %d\n' "$pass" "$fail" "$skip"
[ "$fail" -eq 0 ] || exit 1
[ "$skip" -eq 0 ] || echo "NOTE: skipped checks are not passes. Supply the tokens and run again."
