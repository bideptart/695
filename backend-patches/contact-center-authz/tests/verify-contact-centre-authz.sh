#!/usr/bin/env bash
# The paired attack-and-control proof for contact-centre authorisation.
#
# WRITTEN AND NOT FIRED. Lane L was read-only on 104.194.8.181 and every proof
# below needs two real tokens and, for some of them, a real write. Nothing here
# has been run. A 403 that nobody has seen is a claim, not a proof.
#
# WHY BOTH HALVES ARE COMPULSORY
# ------------------------------
#   The ATTACK is the request that should now fail, made with a real token
#   belonging to somebody who should not have access. It must show 403.
#   The CONTROL is the SAME request from somebody who legitimately should have
#   access. It must show 200.
#
# Without the control a 403 might just mean the endpoint is broken. This
# project has already shipped a "fix" that refused everybody and read as a
# success. Every probe below is therefore a pair, and the script fails if
# either half is missing.
#
# WHAT IS DELIBERATELY EXCLUDED, AND WHY
# --------------------------------------
#   1. MONITORING (listen / whisper / barge / intercept). Firing it makes the
#      switch answer a real handset and join a live customer call. That is a
#      real call action, it is billable, and a customer would hear it. It is
#      the BIGGEST finding in this lane and it is the one that must NOT be
#      proved this way. Prove it on a test tenant with two test handsets and
#      no customer on the line, or not at all.
#   2. DELETING a contact centre. Destructive. The read half (save with an
#      unchanged body) is included; the delete is not.
#   3. APPROVING somebody's time off. It changes a real person's leave record.
#
#   Each exclusion is a `skip` below rather than a silent omission, so the
#   summary says what was not proved.
#
# ACCOUNTS
# --------
# Use DISPOSABLE test accounts and delete them afterwards. Never change a real
# customer's role, PIN or queue membership to run a proof. The cleanup check at
# the end is part of the proof, not a courtesy.
#
# Usage:
#   ATTACK_TOKEN=...      an AGENT, or a SUPERVISOR of a different contact centre
#   CONTROL_TOKEN=...     a CONTACT-CENTER-ADMIN or SUPERVISOR of THIS one
#   OTHER_TENANT_TOKEN=... a signed-in person in a different company
#   QUEUE_UUID=...        the contact centre under test
#   API=https://api2.mycountrymobile.com
#     bash verify-contact-centre-authz.sh

set -uo pipefail

API="${API:-https://api2.mycountrymobile.com}"
PASS=0; FAIL=0; SKIP=0

need() {
  if [ -z "${!1:-}" ]; then
    echo "REFUSING TO RUN: \$$1 is not set. Both halves of every pair need a real token."
    exit 2
  fi
}

# probe <label> <token> <method> <path> <body> <expected-status>
probe() {
  local label="$1" token="$2" method="$3" path="$4" body="$5" want="$6"
  local got
  got=$(curl -sS -o /dev/null -w '%{http_code}' -X "$method" "$API$path" \
        -H "Authorization: Bearer $token" \
        -H 'Content-Type: application/json' \
        ${body:+--data "$body"} 2>/dev/null)
  if [ "$got" = "$want" ]; then
    echo "  PASS  $label -> $got"
    PASS=$((PASS+1))
  else
    echo "  FAIL  $label -> $got (wanted $want)"
    FAIL=$((FAIL+1))
  fi
}

pair() {
  # pair <name> <path> <body>
  local name="$1" path="$2" body="$3"
  echo "$name"
  probe "ATTACK  (no access, must be refused)" "$ATTACK_TOKEN"       POST "$path" "$body" 403
  probe "CONTROL (has access, must succeed)"   "$CONTROL_TOKEN"      POST "$path" "$body" 200
  probe "TENANT  (another company, refused)"   "$OTHER_TENANT_TOKEN" POST "$path" "$body" 403
  echo
}

skip() {
  echo "$1"
  echo "  SKIP  $2"
  echo
  SKIP=$((SKIP+1))
}

need ATTACK_TOKEN
need CONTROL_TOKEN
need OTHER_TENANT_TOKEN
need QUEUE_UUID

echo "Contact-centre authorisation proof"
echo "API: $API"
echo "Queue under test: $QUEUE_UUID"
echo "Run at: $(date -u '+%Y-%m-%d %H:%M:%SZ')"
echo "Host the evidence belongs to: whatever \$API resolves to — NAME IT in the report."
echo

# ---------------------------------------------------------------------------
# 1. Reading a contact centre's configuration
# ---------------------------------------------------------------------------
pair "1. POST /api/call-queue/info — reading a contact centre" \
     "/api/call-queue/info" \
     "{\"uuid\":\"$QUEUE_UUID\"}"

# ---------------------------------------------------------------------------
# 2. Analytics over other people's working day
# ---------------------------------------------------------------------------
pair "2. POST /api/call-queue/agent-day/summary — the team's figures" \
     "/api/call-queue/agent-day/summary" \
     "{\"queue_uuid\":\"$QUEUE_UUID\"}"

pair "3. POST /api/call-queue/agent-day/breaks — when each agent took a break" \
     "/api/call-queue/agent-day/breaks" \
     "{\"queue_uuid\":\"$QUEUE_UUID\"}"

# ---------------------------------------------------------------------------
# 4. Agent availability — the one route that already enforces something
# ---------------------------------------------------------------------------
echo "4. POST /api/call-queue/agent/duty — changing somebody else's duty"
echo "   This route ALREADY enforces duty.others. The pair here is not testing"
echo "   whether a guard exists; it is testing whether the guard is narrowed to"
echo "   the contact centre. Today it is not, so the ATTACK half is expected to"
echo "   return 200 BEFORE the fix and 403 after. Record which you saw."
probe "ATTACK  (supervisor of ANOTHER contact centre)" "$ATTACK_TOKEN"  POST \
      "/api/call-queue/agent/duty" "{\"user_uuid\":\"$TARGET_USER_UUID\",\"duty\":\"off\"}" 403
probe "CONTROL (supervisor of THIS contact centre)"    "$CONTROL_TOKEN" POST \
      "/api/call-queue/agent/duty" "{\"user_uuid\":\"$TARGET_USER_UUID\",\"duty\":\"off\"}" 200
echo

# ---------------------------------------------------------------------------
# 5. Queue status, which carries no guard at all today
# ---------------------------------------------------------------------------
pair "5. POST /api/call-queue/agent/status — setting an agent's queue status" \
     "/api/call-queue/agent/status" \
     "{\"queue_uuid\":\"$QUEUE_UUID\",\"user_uuid\":\"$TARGET_USER_UUID\"}"

# ---------------------------------------------------------------------------
# The three that must not be fired here
# ---------------------------------------------------------------------------
skip "6. Live-call monitoring (listen / whisper / barge / intercept)" \
     "NOT FIRED. This joins a real customer call on a real handset. It is the \
biggest finding in this lane and the one that must be proved on a test tenant \
with two test handsets, never against production traffic."

skip "7. DELETE /api/call-queue/remove" \
     "NOT FIRED. Destructive. Prove it against a throwaway contact centre on a \
test tenant, not here."

skip "8. POST /api/call-queue/workforce/timeoff/decide" \
     "NOT FIRED. It approves or refuses a real person's leave."

# ---------------------------------------------------------------------------
# Cleanup is part of the proof
# ---------------------------------------------------------------------------
echo "CLEANUP — do this and record it:"
echo "  - delete every disposable account created for this run"
echo "  - re-check that they are gone, and say so; an uncleaned test account is"
echo "    a new door, not a finished proof"
echo "  - confirm no real person's role, queue membership or duty was changed"
echo

echo "----------------------------------------"
echo "pass $PASS   fail $FAIL   not fired $SKIP"
echo
echo "This script proves NOTHING until it has been run and its output pasted"
echo "into the report next to the host it ran against."
[ "$FAIL" -eq 0 ] || exit 1
