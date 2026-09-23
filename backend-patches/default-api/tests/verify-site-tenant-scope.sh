#!/usr/bin/env bash
#
# POST-DEPLOY verification for TS-1 (and TS-1b if that was deployed too).
# Run only AFTER apply-site-tenant-scope.sh --apply --reload.
#
# HOST UNDER TEST: api2.mycountrymobile.com -> 104.194.8.181 ("181",
# hostname reliablesite). 142.93.121.121 is RETIRED and proves nothing.
#
# =========================================================================
# THE MIDDLEWARE IN FRONT OF WHAT THIS TESTS - name it, or misread the result
# =========================================================================
# POST /api/site/upsert/:uuid? passes through, in order:
#   1. AuditTrail(SITE_RULES)      router-level .use(), every request
#   2. AuthMiddleware              401 on a bad/expired token; ALSO enforces the
#                                  company idle timeout and the IP allowlist
#   3. RequireAdminRole            ONLY IF TS-1b was deployed. 403 for
#                                  AGENT/SUPERVISOR, 401 if auth has no company
#   4. RequirePermission(..., {mode:"report"})   report mode LOGS, NEVER REFUSES
#   5. catchErrors(upsert) -> SiteValidator      *** 422 HAPPENS HERE ***
#   6. the tenant scoping this patch added
#
# Step 5 is the trap. A Q-2 verification once reported three false failures
# because the requests died at a validator and never reached the gate. Joi
# requires name, address, state, city, country AND timezone, and REJECTS any
# key it does not know. A 422 in this test means the test body is wrong, NOT
# that the fix works. Every request below sends exactly the six required keys.
#
# DELETE /api/site/delete/:uuid has no validator: steps 1-4, then the scoping.
#
# =========================================================================
# WHAT THIS SCRIPT WILL AND WILL NOT DO
# =========================================================================
# It will NOT attempt a cross-tenant DELETE against a real customer. The
# auditor deliberately did not, and neither does this. A cross-tenant delete
# destroys live customer data; `sites` is paranoid so the row soft-deletes, but
# the office vanishes from its owner's account and every number pointing at it
# is orphaned until somebody clears deleted_at by hand.
#
# The destructive case runs ONLY against a throwaway tenant, and only when you
# pass --throwaway to say you have one.
#
set -uo pipefail

API="${API:-https://api2.mycountrymobile.com}"
THROWAWAY=0
for a in "$@"; do case "$a" in --throwaway) THROWAWAY=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

: "${TOKEN_A:?set TOKEN_A - an ADMIN of company A}"
: "${TOKEN_B:?set TOKEN_B - an ADMIN of a DIFFERENT company B}"
: "${SITE_A:?set SITE_A - the uuid of an office belonging to company A}"

pass=0; fail=0
hit() { # hit <method> <path> <token> [body]
  if [ "${4:-}" = "" ]; then
    curl -s -o /tmp/vst.body -w '%{http_code}' -X "$1" "$API$2" -H "Authorization: Bearer $3"
  else
    curl -s -o /tmp/vst.body -w '%{http_code}' -X "$1" "$API$2" -H "Authorization: Bearer $3" \
         -H 'Content-Type: application/json' -d "$4"
  fi
}
check() { # check <label> <want> <got>
  if [ "$2" = "$3" ]; then echo "PASS  $1  ($3)"; pass=$((pass+1));
  else echo "FAIL  $1  wanted $2, got $3"; sed -n '1,3p' /tmp/vst.body | sed 's/^/        /'; fail=$((fail+1)); fi
}
BODY_A='{"name":"TS1 control office","address":"1 Test Street","state":"Testshire","city":"Testville","country":"GB","timezone":"Europe/London"}'

echo "=== host under test ==="
echo "$API"; curl -s -o /dev/null -w '  reachable, unauthenticated probe returns %{http_code} (want 401)\n' "$API/api/site/list" -X POST

echo
echo "=== 0. THE TEST DISCRIMINATES (without this, every result below is worthless) ==="
check "no token is refused"                401 "$(hit POST /api/site/list '')"
check "CONTROL: token A lists its offices" 200 "$(hit POST /api/site/list "$TOKEN_A" '{}')"
check "CONTROL: a complete body is NOT a 422 (proves we get past SiteValidator)" \
      201 "$(hit POST /api/site/upsert "$TOKEN_A" "$BODY_A")"
NEW_A=$(python3 -c "import json,sys;d=json.load(open('/tmp/vst.body'));print((d.get('data') or {}).get('uuid') or (d.get('result') or {}).get('uuid') or '')" 2>/dev/null)
echo "        office created for the controls: ${NEW_A:-<uuid not parsed - read /tmp/vst.body>}"

echo
echo "=== 1. THE ATTACK - company B renames company A's office (non-destructive) ==="
check "B renaming A's office is refused"   404 "$(hit POST "/api/site/upsert/$SITE_A" "$TOKEN_B" '{"name":"PWNED by another tenant","address":"1 Test Street","state":"Testshire","city":"Testville","country":"GB","timezone":"Europe/London"}')"
echo "        (404, not 403, on purpose: a caller who does not own the office is not told it exists)"

echo
echo "=== 2. THE CONTROL THAT MATTERS MOST - A can still edit its own office ==="
echo "    A fix that scopes so tightly nobody can edit their own offices is a"
echo "    different outage. This is the row that catches it."
check "A renames A's own office"           201 "$(hit POST "/api/site/upsert/${NEW_A:-$SITE_A}" "$TOKEN_A" '{"name":"TS1 control office renamed","address":"1 Test Street","state":"Testshire","city":"Testville","country":"GB","timezone":"Europe/London"}')"
check "A still sees its office in the list" 200 "$(hit POST /api/site/list "$TOKEN_A" '{}')"
grep -q 'TS1 control office renamed' /tmp/vst.body \
  && { echo "PASS  the rename actually landed in A's list"; pass=$((pass+1)); } \
  || { echo "FAIL  the rename did not land - scoping may have silently matched 0 rows"; fail=$((fail+1)); }

echo
echo "=== 3. the cross-tenant duplicate check no longer leaks ==="
echo "    Before the patch, creating an office whose name+address+postcode match"
echo "    ANOTHER company's gave 422 - which confirmed that company's office exists."
echo "    SET DUP_NAME/DUP_ADDRESS/DUP_POSTCODE from a company-B office to test this."
if [ -n "${DUP_NAME:-}" ]; then
  check "A may now create an office matching B's" 201 \
    "$(hit POST /api/site/upsert "$TOKEN_A" "{\"name\":\"$DUP_NAME\",\"address\":\"$DUP_ADDRESS\",\"state\":\"Testshire\",\"city\":\"Testville\",\"country\":\"GB\",\"timezone\":\"Europe/London\"}")"
else
  echo "SKIP  no DUP_NAME given - NOT A PASS. State it as skipped in the report."
fi

echo
echo "=== 4. DELETE ==="
if [ "$THROWAWAY" = 1 ]; then
  : "${SITE_THROWAWAY:?--throwaway needs SITE_THROWAWAY - an office of a DISPOSABLE tenant}"
  check "B deleting the throwaway tenant's office is refused" 404 "$(hit DELETE "/api/site/delete/$SITE_THROWAWAY" "$TOKEN_B")"
  check "CONTROL: the throwaway tenant deletes its own office" 200 "$(hit DELETE "/api/site/delete/$SITE_THROWAWAY" "${TOKEN_THROWAWAY:?set TOKEN_THROWAWAY}")"
else
  echo "SKIP  cross-tenant DELETE not attempted. This is deliberate, and it is NOT A PASS."
  echo "      Re-run with --throwaway against a disposable tenant to close this row."
  check "CONTROL: A deletes the office this test created" 200 "$(hit DELETE "/api/site/delete/${NEW_A}" "$TOKEN_A")"
fi

echo
echo "=== 5. clean up ==="
echo "    Every office this script created must be gone. Any left behind is"
echo "    test litter in a real customer's account."
hit POST /api/site/list "$TOKEN_A" '{}' >/dev/null
grep -c 'TS1 control office' /tmp/vst.body | sed 's/^/  TS1 offices still in A.s list (want 0): /'

echo
echo "================= $pass passed, $fail failed ================="
echo "A SKIP IS NOT A PASS. Report skips as skips."
[ "$fail" = 0 ] || exit 1
