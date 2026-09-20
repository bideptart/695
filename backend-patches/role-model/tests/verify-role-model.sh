#!/usr/bin/env bash
# The behavioural proof for the role-model migration. WRITTEN, NOT FIRED.
#
# This lane was read-only on 181, so neither half of this has been run. It is
# here so that whoever deploys the migration can prove it worked rather than
# assume it.
#
# THE RULE THIS SCRIPT EXISTS TO ENFORCE
# --------------------------------------
# A 403 on its own proves nothing. It might mean you broke the endpoint. Every
# attack below is paired with a control: the SAME request, from somebody who
# legitimately should be allowed, which must still answer 200. Without the
# control, a passing attack is not evidence.
#
# USE DISPOSABLE ACCOUNTS ON A NAMED STAGING TENANT, AND DELETE THEM AFTER.
# Never a real customer's credentials, PIN or role. Say in your write-up which
# tenant you used and why.
#
# Usage:
#   AGENT_TOKEN=... ADMIN_TOKEN=... TARGET_USER=... TARGET_SITE=... \
#     ./verify-role-model.sh
#
set -u

API="${API:-https://api2.mycountrymobile.com}"
PASS=0
FAIL=0

need() {
  if [ -z "${!1:-}" ]; then
    echo "MISSING: \$$1 — $2"
    exit 2
  fi
}

need AGENT_TOKEN "a token for a DISPOSABLE agent account on the staging tenant you named"
need ADMIN_TOKEN "a token for that same company's ADMIN — this is the control half"
need TARGET_USER "the uuid of another DISPOSABLE person in that same company"

status() {
  curl -s -o /dev/null -w '%{http_code}' -X "$1" "$API$2" \
    -H "Authorization: Bearer $3" -H 'Content-Type: application/json' \
    ${4:+--data "$4"}
}

check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    echo "PASS  $label  -> $actual"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $label  -> $actual (expected $expected)"
    FAIL=$((FAIL + 1))
  fi
}

echo "=== 0. The search discriminates ==============================="
# If an invented route does not 404, the whole script is measuring something
# other than what it thinks it is.
check "CONTROL invented route is 404" 404 \
  "$(status POST /api/zzqq-no-such-route "$ADMIN_TOKEN" '{}')"
check "CONTROL no token is 401" 401 \
  "$(status POST /api/user/list invalid-token-zzqq '{}')"

echo
echo "=== 1. People edit: the tree must now refuse an agent ========="
BODY="{\"first_name\":\"ZzqqProof\"}"
# BEFORE the migration this reaches the handler and is refused there by
# roleGuard's decidePersonEdit (NOT_ADMIN_EDIT), so it does NOT return 403 from
# the permission tree. AFTER, the tree itself refuses it first.
check "ATTACK  agent edits a colleague" 403 \
  "$(status POST "/api/user/update/$TARGET_USER" "$AGENT_TOKEN" "$BODY")"
check "CONTROL admin edits the same colleague" 200 \
  "$(status POST "/api/user/update/$TARGET_USER" "$ADMIN_TOKEN" "$BODY")"

echo
echo "=== 2. The staff list: an agent administers nobody ============"
check "ATTACK  agent lists people" 403 \
  "$(status POST /api/user/list "$AGENT_TOKEN" '{"page":1,"length":5}')"
check "CONTROL admin lists people" 200 \
  "$(status POST /api/user/list "$ADMIN_TOKEN" '{"page":1,"length":5}')"

echo
echo "=== 3. Supervisor is assignable at all ========================"
# Before the migration the server answers: "System role SUPERVISOR is not
# configured on this platform." After it, the role resolves.
SUP=$(curl -s -X POST "$API/api/user/role/list" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  --data '{}' | grep -c 'SUPERVISOR')
AGT=$(curl -s -X POST "$API/api/user/role/list" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  --data '{}' | grep -c 'AGENT')
echo "      SUPERVISOR in the role list: $SUP   AGENT (positive control): $AGT"
if [ "$AGT" -eq 0 ]; then
  echo "FAIL  the positive control found no AGENT either, so this measures nothing"
  FAIL=$((FAIL + 1))
else
  check "SUPERVISOR is offered as a role" 1 "$([ "$SUP" -ge 1 ] && echo 1 || echo 0)"
fi

echo
echo "=== 4. Nothing an agent legitimately does was broken =========="
# The migration must not cost an agent the job they were hired for. If any of
# these regress, the model withheld too much.
check "CONTROL agent reads their own profile" 200 \
  "$(status GET /api/user/me "$AGENT_TOKEN")"
check "CONTROL agent lists their contacts" 200 \
  "$(status POST /api/contact/list "$AGENT_TOKEN" '{"page":1,"length":5}')"

echo
echo "=============================================================="
echo "PASS $PASS   FAIL $FAIL"
echo
echo "NOT COVERED HERE, deliberately:"
echo "  DELETE /api/site/delete/:uuid — destructive, cross-tenant, and a"
echo "  SEPARATE open finding. See README.md. Do not fire it to test this"
echo "  migration; it is not what this migration fixes."
echo
echo "REMEMBER: delete the disposable accounts you created."
[ "$FAIL" -eq 0 ]
