#!/bin/bash
# S-1 -- the LIVE allowed/denied pair for POST /api/user/info/via/email.
#
# ============================================================================
# THIS SCRIPT HAS NOT BEEN FIRED. Read why before you run it.
# ============================================================================
#
# It needs two signed-in accounts in TWO DIFFERENT companies. Creating them is
# a WRITE to production, and this correction was authorised read-only on
# 104.194.8.181. So the pair is written out, exactly, and left unfired -- the
# same way lane C left part 3 of verify-people-access-holes.sh.
#
# What HAS been proved, without touching 181, is the behaviour of the real
# handler against a two-company fixture:
#     node tests/tenant-scope-info-via-email-test.cjs      (in the default-api repo)
# 19 assertions, including a control that runs the PRE-FIX method through the
# same harness and confirms the cross-tenant read used to succeed. That is a
# code-level proof. It is NOT a live proof, and one does not substitute for the
# other.
#
# ----------------------------------------------------------------------------
# WHY THE PAIR, AND NOT JUST THE ATTACK
# ----------------------------------------------------------------------------
# A 403 on its own proves nothing: it is equally consistent with "the fix works"
# and with "the endpoint is broken for everybody". The allow control is what
# tells those two apart. Never report the denial without it.
#
# ----------------------------------------------------------------------------
# WHAT YOU MUST SET UP FIRST -- needs the owner's approval, it is a live write
# ----------------------------------------------------------------------------
#   * Two DISPOSABLE accounts, in two different companies. Not a real
#     customer's. Never change a real person's credentials, PIN or role to run
#     a proof.
#   * Delete both afterwards.
#   * Never reuse a real customer's e-mail as the TARGET either -- a successful
#     attack would print that tenant's db_name into this terminal.
#
#   export A_TOKEN='...'      # Authorization for a user in company A
#   export A_EMAIL='...'      # an address that belongs to company A
#   export B_EMAIL='...'      # an address that belongs to company B
#   export B_TOKEN='...'      # Authorization for a user in company B (optional,
#                             #   enables the reverse-direction check)
#
# The patch must be applied AND the service restarted first. A file on disk is
# not a file in the running process: compare the file's mtime against the
# process start time; the process must be the newer of the two.
#
#   bash verify-info-via-email-scope.sh
#
# Exit 0 = every check passed. Exit 1 = a check failed. Exit 2 = not configured.

set -u
API="${API:-https://api2.mycountrymobile.com}"
ROUTE="$API/api/user/info/via/email"
pass=0; fail=0

need() {
  for v in A_TOKEN A_EMAIL B_EMAIL; do
    if [ -z "${!v:-}" ]; then
      echo "NOT CONFIGURED: \$$v is unset."
      echo "This script is deliberately unfired. Read the header."
      exit 2
    fi
  done
}

# Prints "<http_code>|<body>"
post() { # $1 = token or empty, $2 = email
  local auth=()
  [ -n "$1" ] && auth=(-H "Authorization: $1")
  curl -s -w '|%{http_code}' -o /tmp/mcm_ivs_body.$$ -X POST "$ROUTE" \
       -H 'Content-Type: application/json' "${auth[@]}" \
       -d "{\"email\":\"$2\"}" >/tmp/mcm_ivs_code.$$ 2>/dev/null
  local code; code=$(cut -d'|' -f2 /tmp/mcm_ivs_code.$$)
  printf '%s|%s' "$code" "$(cat /tmp/mcm_ivs_body.$$)"
  rm -f /tmp/mcm_ivs_body.$$ /tmp/mcm_ivs_code.$$
}

check() {
  if [ "$2" = "$3" ]; then echo "  ok   $1  ($3)"; pass=$((pass+1))
  else echo "  FAIL $1  expected $3, got $2"; fail=$((fail+1)); fi
}

need
echo "S-1 live tenant-isolation pair -- $ROUTE"
echo "host: whatever $API resolves to. NAME IT in any report you write."
echo ""

echo "--- 0. the wall itself (regression on f01817c) ---"
r=$(post "" "$A_EMAIL"); code=${r%%|*}
check "no token at all is refused" "$code" "401"
echo "    CONTROL, same client, same moment: a route known to be behind the wall"
r=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/api/user/list" -H 'Content-Type: application/json' -d '{}')
check "  /api/user/list with no token" "$r" "401"

echo ""
echo "--- 1. ALLOWED: company A reading company A ---"
r=$(post "$A_TOKEN" "$A_EMAIL"); code=${r%%|*}; body=${r#*|}
check "own-company lookup succeeds" "$code" "200"
if echo "$body" | grep -q '"db_name"'; then
  echo "  ok   and it answers with a company record (db_name present)"; pass=$((pass+1))
else
  echo "  FAIL the 200 carries no company record -- the endpoint may be broken"; fail=$((fail+1))
fi

echo ""
echo "--- 2. DENIED: company A reading company B  <- THE DEFECT ---"
r=$(post "$A_TOKEN" "$B_EMAIL"); code=${r%%|*}; body=${r#*|}
check "cross-tenant lookup is refused" "$code" "403"
if echo "$body" | grep -q '"db_name"'; then
  echo "  FAIL the refusal STILL LEAKED a db_name: $body"; fail=$((fail+1))
else
  echo "  ok   and no db_name appears in the body"; pass=$((pass+1))
fi
if echo "$body" | grep -q 'company_info'; then
  echo "  FAIL company_info present in a refusal"; fail=$((fail+1))
else
  echo "  ok   and no company_info"; pass=$((pass+1))
fi

echo ""
echo "--- 3. no enumeration oracle ---"
r=$(post "$A_TOKEN" "definitely-not-a-user-$$@example.invalid"); unknown=$r
check "an address with no account is refused" "${unknown%%|*}" "403"
if [ "${unknown#*|}" = "$body" ]; then
  echo "  ok   byte-identical to the cross-tenant refusal"; pass=$((pass+1))
else
  echo "  FAIL refusals differ, so the route tells an attacker which addresses exist"
  echo "       unknown : ${unknown#*|}"
  echo "       other-co: $body"
  fail=$((fail+1))
fi

echo ""
echo "--- 4. the refusal body is what sendError would have produced ---"
# The dist patch calls res.status(403).json(...) directly because the compiled
# method has no _super binding. BaseController.sendError with data = null emits
# exactly {"success":false,"message":...} -- asserted, not assumed.
if [ "${body}" = '{"success":false,"message":"Not permitted."}' ]; then
  echo "  ok   exact sendError-equivalent body"; pass=$((pass+1))
else
  echo "  FAIL body is $body"; fail=$((fail+1))
fi

if [ -n "${B_TOKEN:-}" ]; then
  echo ""
  echo "--- 5. the other direction ---"
  r=$(post "$B_TOKEN" "$A_EMAIL"); code=${r%%|*}
  check "company B reading company A is refused" "$code" "403"
  r=$(post "$B_TOKEN" "$B_EMAIL"); code=${r%%|*}
  check "  and B reading its own still succeeds (allow control)" "$code" "200"
else
  echo ""
  echo "--- 5. SKIPPED: \$B_TOKEN unset, reverse direction not checked ---"
fi

echo ""
echo "passed $pass, failed $fail"
echo "Now DELETE the two disposable accounts."
[ "$fail" -eq 0 ] || exit 1
