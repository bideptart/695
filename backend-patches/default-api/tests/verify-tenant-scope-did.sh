#!/usr/bin/env bash
#
# Lane K - the LIVE proof for the did_numbers tenant scope.
#
# ############################################################################
# ##  THIS SCRIPT HAS NOT BEEN RUN. IT IS WRITTEN UNFIRED, ON PURPOSE.       ##
# ############################################################################
#
# Every request below is a cross-tenant write. Running it needs two disposable
# accounts in two different companies, each holding a disposable phone number,
# approved in advance and named here. No such account has been approved, so the
# script exists as the test to run AFTER the patch is deployed, not as evidence
# that anything has been proven. Do not describe lane K as proven live until
# this has been run and its output pasted into the report with the host named.
#
# It follows the two-request rule this project uses for every access control:
#
#   THE ATTACK   the request that must now FAIL, with a real token belonging to
#                a user who should not have access.        Expect 404.
#   THE CONTROL  the same request from the user who legitimately SHOULD have
#                access.                                   Expect 200.
#
# Without the control, a 404 might only mean the endpoint is broken. Four
# findings on this project were withdrawn for exactly that.
#
# BEFORE RUNNING
# --------------
#  1. The patch must be applied AND default-api restarted. A file on disk is
#     not a file in the running process. Check:
#         ls -l --time-style=full-iso /var/www/prod/default-api/dist/controllers/DID/DidController.js
#         ps -o lstart= -p "$(pgrep -f 'dist/app.js' | head -1)"
#     The process must be NEWER than the file.
#  2. Both companies must be disposable and named in the run record.
#  3. VICTIM_DID_UUID must be a number in company B that nobody is using. The
#     attack rows WRITE to it - they null its inbound routing - so it must be a
#     number whose routing you are willing to lose. Restore it afterwards.
#
# Usage:
#   API=https://api2.mycountrymobile.com \
#   ATTACKER_TOKEN=...   # a signed-in user in company A
#   OWNER_TOKEN=...      # a signed-in user in company B
#   VICTIM_DID_UUID=...  # a disposable number belonging to company B
#   OWNER_DID_UUID=...   # a disposable number belonging to company A
#   ./verify-tenant-scope-did.sh

set -uo pipefail

API="${API:-https://api2.mycountrymobile.com}"
: "${ATTACKER_TOKEN:?set ATTACKER_TOKEN - a user in company A}"
: "${OWNER_TOKEN:?set OWNER_TOKEN - a user in company B}"
: "${VICTIM_DID_UUID:?set VICTIM_DID_UUID - a disposable number owned by company B}"
: "${OWNER_DID_UUID:?set OWNER_DID_UUID - a disposable number owned by company A}"

fails=0

hit() { # hit <label> <expected-status> <token> <method> <path> [body]
  local label="$1" want="$2" token="$3" method="$4" path="$5" body="${6:-}"
  local out code
  if [[ -n "$body" ]]; then
    out=$(curl -s -o /tmp/lanek.body -w '%{http_code}' -X "$method" "$API$path" \
      -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$body")
  else
    out=$(curl -s -o /tmp/lanek.body -w '%{http_code}' -X "$method" "$API$path" \
      -H "Authorization: Bearer $token")
  fi
  code="$out"
  if [[ "$code" == "$want" ]]; then
    printf '  PASS  %-58s %s\n' "$label" "$code"
  else
    printf '  FAIL  %-58s got %s, wanted %s\n' "$label" "$code" "$want"
    head -c 300 /tmp/lanek.body; echo
    fails=$((fails + 1))
  fi
}

echo "API: $API"
echo "Host the API runs on: 104.194.8.181 (reliablesite). Name it in the record."
echo

echo "== 0. sanity: an invented route must 404, so a 404 below is not just 'everything 404s'"
hit "invented route (negative control)" 404 "$ATTACKER_TOKEN" GET "/api/numbers/release/does-not-exist-at-all"
echo

echo "== 1. GET /api/numbers/release/:uuid"
hit "ATTACK  company A releases company B's number" 404 "$ATTACKER_TOKEN" GET "/api/numbers/release/$VICTIM_DID_UUID"
hit "CONTROL company A releases its OWN number"     200 "$ATTACKER_TOKEN" GET "/api/numbers/release/$OWNER_DID_UUID"
echo

echo "== 2. POST /api/did/call-forwarding"
FWD='{"call_handling":{"business_hours":{"type":"HANGUP","value":"HANGUP","label":"Hangup","name":"Hangup"}}}'
hit "ATTACK  company A rewrites company B's routing" 404 "$ATTACKER_TOKEN" POST "/api/did/call-forwarding" \
  "{\"uuid\":\"$VICTIM_DID_UUID\",\"forward_call_actions\":$FWD}"
hit "CONTROL company A rewrites its OWN routing"     200 "$ATTACKER_TOKEN" POST "/api/did/call-forwarding" \
  "{\"uuid\":\"$OWNER_DID_UUID\",\"forward_call_actions\":$FWD}"
echo

echo "== 3. POST /api/did/remove-forward-call-actions"
hit "ATTACK  company A clears company B's routing" 404 "$ATTACKER_TOKEN" POST "/api/did/remove-forward-call-actions" \
  "{\"uuid\":\"$VICTIM_DID_UUID\"}"
hit "CONTROL company A clears its OWN routing"     200 "$ATTACKER_TOKEN" POST "/api/did/remove-forward-call-actions" \
  "{\"uuid\":\"$OWNER_DID_UUID\"}"
echo

echo "== 4. POST /api/ai/receptionist/add-did  (needs an AI agent in company A)"
echo "   Set AGENT_ID to an AI agent belonging to company A, or this section is skipped."
if [[ -n "${AGENT_ID:-}" ]]; then
  hit "ATTACK  company A points company B's number at its agent" 404 "$ATTACKER_TOKEN" POST "/api/ai/receptionist/add-did" \
    "{\"agentId\":\"$AGENT_ID\",\"did_uuid\":\"$VICTIM_DID_UUID\",\"forward_call_actions\":{\"call_handling\":{}}}"
  hit "CONTROL company A points its OWN number at its agent"     200 "$ATTACKER_TOKEN" POST "/api/ai/receptionist/add-did" \
    "{\"agentId\":\"$AGENT_ID\",\"did_uuid\":\"$OWNER_DID_UUID\",\"forward_call_actions\":{\"call_handling\":{}}}"
else
  echo "  SKIPPED - AGENT_ID not set. A skipped row is not a passed row."
fi
echo

echo "== 5. the owner can still reach their own number after all of the above"
echo "   This is the row that catches 'the fix works because the endpoint is broken'."
hit "CONTROL company B still reads its own number list" 200 "$OWNER_TOKEN" POST "/api/did/list" '{"length":"5","page":"1"}'
echo

echo "== 6. the caller-id side effect, checked in the database, not in a response"
cat <<'SQL'
   Run on 181 against the central database, BEFORE and AFTER row 2 or row 3:

     SELECT company_uuid, COUNT(*) FROM users
       WHERE caller_id IN ('+1XXXXXXXXXX','1XXXXXXXXXX')
       GROUP BY company_uuid;

   Before the patch, releasing a number in company A emptied caller_id for
   matching users in EVERY company. After it, only company A's row may change.
   CONTROL: run the same query for a number nobody released; its counts must
   not move either.
SQL
echo

if (( fails )); then
  echo "FAILED: $fails row(s). Do not mark anything CONFIRMED."
  exit 1
fi
echo "All rows passed. This is still not CONFIRMED - an auditor says that, not this script."
