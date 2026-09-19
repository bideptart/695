#!/usr/bin/env bash
# Live verification for mcm:disposition-reads:v1. READ-ONLY: it calls reads only.
#
# THE POINT OF THE CONTROLS
# -------------------------
# On 19 Sep a verification run reported three failures that were not real: the
# test omitted a field a validator required, so the requests died at validation
# and never reached the thing being tested. So every check below is judged by
# the SHAPE of the reply, not by its status code alone, and every absence claim
# carries a positive control answered in the same run.
#
# Every middleware in front of what is tested, named:
#   /api/campaign/disposition/list                    AuthMiddleware -> campaign-api Auth + Joi DispositionPaginationSchema   [CONTROL]
#   /api/campaign/disposition/general-summary         AuthMiddleware + RequirePermission("campaign.action.summary",{mode:"report"}) -> campaign-api Auth, NO Joi
#   /api/campaign/disposition/general-single-summary  same as above
#   /api/call-queue/notes/list                        AuthMiddleware -> campaign-api Auth + Joi notesListValidation, which REQUIRES `phone`   [CONTROL]
#   /api/call-queue/notes-disposition/summary         AuthMiddleware -> campaign-api Auth, NO Joi
#   /api/campaign/call-script/answers-report          AuthMiddleware + RequirePermission -> campaign-api Auth
#                                                     + Joi scriptAnswersReportValidation, which REQUIRES
#                                                     scriptId (24 hex), from AND to, and is .unknown(false)
#   /api/campaign/call-script/list                    AuthMiddleware -> campaign-api Auth + Joi   [CC-14 CONTROL]
# The permission guard runs in shadow mode on this bundle ({mode:"report"}), so
# it reports and never refuses — the same as every other campaign route.
#
#   API=https://api2.mycountrymobile.com TOKEN='<a real bearer token>' ./verify-live.sh
#   QUEUE=<a 24-char queue id> ./verify-live.sh      # optional, exercises the per-queue narrowing
set -uo pipefail

API="${API:-https://api2.mycountrymobile.com}"
TOKEN="${TOKEN:-}"
QUEUE="${QUEUE:-}"
FAIL=0

if [[ -z "$TOKEN" ]]; then
  echo "TOKEN is required (a real signed-in bearer token). Nothing was called." >&2
  exit 2
fi

say() { printf '%-72s %s\n' "$1" "$2"; [[ "$2" == PASS* ]] || FAIL=$((FAIL+1)); }

call() { # method path json  ->  prints "HTTPSTATUS<newline>body"
  curl -sS -o /tmp/mcm-verify-body.$$ -w '%{http_code}' \
    -X "$1" "$API$2" \
    -H "Authorization: Bearer $TOKEN" \
    -H 'Content-Type: application/json' \
    -d "$3"
  echo
  cat /tmp/mcm-verify-body.$$
  rm -f /tmp/mcm-verify-body.$$
}

json_has() { python3 -c "
import json,sys
try: d=json.loads(sys.stdin.read())
except Exception: sys.exit(1)
sys.exit(0 if eval(sys.argv[1], {'d': d, 'isinstance': isinstance, 'list': list, 'dict': dict, 'len': len}) else 1)
" "$1"; }

echo "API   : $API"
echo "host  : the gateway that answers this name; confirm it is 104.194.8.181 before trusting a PASS"
echo

# ---------------------------------------------------------------- CONTROL 1
echo "== CONTROL: a campaign disposition read that already worked =="
OUT="$(call POST /api/campaign/disposition/list '{"page":1,"limit":5}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "200" ]] && json_has "d.get('success') is True" <<<"$BODY"; then
  say "disposition/list answers 200 with success:true" "PASS"
else
  say "disposition/list (CONTROL) answers 200" "FAIL  code=$CODE body=$(head -c 200 <<<"$BODY")"
  echo
  echo "STOP. The control failed, so nothing below can be trusted — the token,"
  echo "the host or the gateway is the problem, not the patch."
  exit 1
fi

# ---------------------------------------------------------------- CC-2
echo
echo "== CC-2: the two reads Disposition Logs has always called =="

OUT="$(call POST /api/campaign/disposition/general-summary '{}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "200" ]] && json_has "isinstance(d['data']['result'], list)" <<<"$BODY"; then
  say "general-summary answers 200 and data.result is a list" "PASS"
else
  say "general-summary answers 200 with a list in data.result" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
fi
# Shape, not just status: the four keys the screen reads.
if json_has "len(d['data']['result'])==0 or all(k in d['data']['result'][0] for k in ('dispositionName','dispositionId','count','agentDisposition'))" <<<"$BODY"; then
  say "every row carries dispositionName/dispositionId/count/agentDisposition" "PASS"
else
  say "rows carry the four keys the screen reads" "FAIL  $(head -c 300 <<<"$BODY")"
fi

FIRST="$(python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
r=d['data']['result']
print(next((x['dispositionName'] for x in r if x.get('count',0)>0), r[0]['dispositionName'] if r else ''))
" <<<"$BODY" 2>/dev/null || true)"

if [[ -n "$FIRST" ]]; then
  OUT="$(call POST /api/campaign/disposition/general-single-summary "{\"page\":1,\"limit\":5,\"filters\":[{\"key\":\"dispositionName\",\"value\":\"$FIRST\"}]}")"
  CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
  if [[ "$CODE" == "200" ]] && json_has "all(k in d['data']['result'] for k in ('rows','totalItems','totalPages','currentPage','limit'))" <<<"$BODY"; then
    say "general-single-summary('$FIRST') returns the TableManager envelope" "PASS"
  else
    say "general-single-summary returns rows/totalItems/totalPages/currentPage/limit" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
  fi
  if json_has "len(d['data']['result']['rows'])==0 or all(k in d['data']['result']['rows'][0] for k in ('callStatus','totalAttempts','disposition','contactName'))" <<<"$BODY"; then
    say "rows carry callStatus and totalAttempts, the column names the table renders" "PASS"
  else
    say "rows carry callStatus/totalAttempts/disposition/contactName" "FAIL  $(head -c 300 <<<"$BODY")"
  fi
else
  say "general-single-summary (no code to drill into on this company)" "PASS  SKIPPED — and a SKIP is not a pass; try a company with campaign leads"
fi

# A refusal, asserted by shape — proves the handler is reached, not a 404 router miss.
OUT="$(call POST /api/campaign/disposition/general-single-summary '{"page":1,"limit":5}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "422" ]] && grep -qi "Name the disposition" <<<"$BODY"; then
  say "no code named -> 422 with the handler's OWN message (so it was reached)" "PASS"
else
  say "no code named -> 422 'Name the disposition to list.'" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
fi

# ---------------------------------------------------------------- CC-3
echo
echo "== CC-3: reading a queue's wrap-up codes back =="

# CONTROL: the read that already existed. Its validator REQUIRES `phone` —
# omitting it gives a 422 from Joi, NOT from the handler. Included deliberately,
# because this is the exact trap that produced three false failures on 19 Sep.
OUT="$(call POST /api/call-queue/notes/list '{"page":1,"limit":1}')"
CODE="$(head -1 <<<"$OUT")"
say "CONTROL notes/list WITHOUT phone -> refused by its Joi validator (code $CODE)" \
    "$([[ "$CODE" == "422" || "$CODE" == "400" ]] && echo PASS || echo "FAIL  expected 422/400, got $CODE")"
OUT="$(call POST /api/call-queue/notes/list '{"page":1,"limit":1,"phone":"+10000000000"}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
say "CONTROL notes/list WITH phone -> 200 (so the route and token work)" \
    "$([[ "$CODE" == "200" ]] && echo PASS || echo "FAIL  code=$CODE body=$(head -c 200 <<<"$BODY")")"

OUT="$(call POST /api/call-queue/notes-disposition/summary '{}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "200" ]] && json_has "all(k in d['data']['result'] for k in ('queues','totals','caveats'))" <<<"$BODY"; then
  say "notes-disposition/summary answers 200 with queues/totals/caveats" "PASS"
else
  say "notes-disposition/summary answers 200 with queues/totals/caveats" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
fi
if json_has "any('extension only' in c for c in d['data']['result']['caveats'])" <<<"$BODY"; then
  say "the reply admits the agent's name and id are not stored" "PASS"
else
  say "the reply carries the agent-identity caveat" "FAIL  $(head -c 300 <<<"$BODY")"
fi

# A queue id that cannot be one -> the handler's own 422, by shape.
OUT="$(call POST /api/call-queue/notes-disposition/summary '{"queueUuid":"queue-1"}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "422" ]] && grep -qi "24-character queue id" <<<"$BODY"; then
  say "a bad queue id -> 422 with the handler's OWN message (so it was reached)" "PASS"
else
  say "a bad queue id -> 422 'A queue id must be a 24-character queue id.'" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
fi

# THE control the brief asks for: one queue's figures must not be another's.
if [[ -n "$QUEUE" ]]; then
  OUT="$(call POST /api/call-queue/notes-disposition/summary "{\"queueUuid\":\"$QUEUE\"}")"
  CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
  if [[ "$CODE" == "200" ]] && json_has "all(q['queueUuid']=='$QUEUE' for q in d['data']['result']['queues'])" <<<"$BODY"; then
    say "narrowing to one queue returns ONLY that queue — no other queue leaks in" "PASS"
  else
    say "narrowing to one queue returns only that queue" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
  fi
else
  say "per-queue narrowing" "PASS  SKIPPED — set QUEUE=<24-char queue id>; a SKIP is not a pass"
fi

# ---------------------------------------------------------------- CC-14
echo
echo "== CC-14: Script Answers, dead for want of one gateway line =="

# CONTROL: a sibling call-script route that ALWAYS had its gateway line. This is
# what proves a call-script route reaches campaign-api perfectly well once it is
# written down — so answers-report was missing a line, not a feature.
OUT="$(call POST /api/campaign/call-script/list '{"page":1,"limit":5}')"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
say "CONTROL call-script/list answers 200 (the sibling line that always existed)" \
    "$([[ "$CODE" == "200" ]] && echo PASS || echo "FAIL  code=$CODE body=$(head -c 200 <<<"$BODY")")"

SCRIPT_ID="$(python3 -c "
import json,sys
try:
    d=json.loads(sys.stdin.read()); rows=d['data']['result']['rows']
    print(rows[0]['_id'] if rows else '')
except Exception: print('')
" <<<"$BODY" 2>/dev/null || true)"

if [[ -n "$SCRIPT_ID" ]]; then
  # scriptAnswersReportValidation REQUIRES scriptId, from AND to. Omitting any of
  # them is a 422 from Joi that never reaches the report — the Q-2 trap again.
  # So send all three, and prove the refusal path separately below.
  FROM="$(date -u -d '30 days ago' +%Y-%m-%d)"; TO="$(date -u +%Y-%m-%d)"
  OUT="$(call POST /api/campaign/call-script/answers-report "{\"scriptId\":\"$SCRIPT_ID\",\"from\":\"$FROM\",\"to\":\"$TO\"}")"
  CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
  if [[ "$CODE" == "200" ]] && json_has "all(k in d['data']['result'] for k in ('script','holders','from','to'))" <<<"$BODY"; then
    say "answers-report answers 200 with script/holders/from/to" "PASS"
  else
    say "answers-report answers 200 with script/holders/from/to" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
  fi

  # The refusal, named: this 422 is Joi's, NOT the handler's. Asserting it proves
  # the gateway line exists and reaches campaign-api's validator — a missing
  # gateway line would give 404, not 422.
  OUT="$(call POST /api/campaign/call-script/answers-report "{\"scriptId\":\"$SCRIPT_ID\"}")"
  CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
  if [[ "$CODE" == "422" || "$CODE" == "400" ]] && grep -qiE "date is required|from|to" <<<"$BODY"; then
    say "no from/to -> 422 from scriptAnswersReportValidation, NOT 404 (so the line lands)" "PASS"
  else
    say "no from/to -> 422 from Joi (a 404 would mean the gateway line is missing)" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
  fi
else
  say "answers-report (no call script exists on this company)" "PASS  SKIPPED — and a SKIP is not a pass; try a company with a call script"
fi

echo
echo "-------------------------------------------------------------------"
if [[ "$FAIL" -eq 0 ]]; then
  echo "All checks passed. This is TESTED, not CONFIRMED — the Auditor confirms,"
  echo "and any line above that says SKIPPED is still owed."
else
  echo "$FAIL check(s) FAILED. Before rolling back, read WHY each one failed:"
  echo "on 19 Sep three 'failures' were a test bug, not a defect."
fi
exit $(( FAIL > 0 ))
