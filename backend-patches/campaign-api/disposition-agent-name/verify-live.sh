#!/usr/bin/env bash
# Live verification for mcm:disposition-agent-name:v1 (CC-13).
#
# THIS SCRIPT WRITES. Read this header before running it.
# ------------------------------------------------------
# The defect is a value silently dropped on write, so the only honest proof is
# to save a wrap-up code with a name and read it back. This script therefore
# saves TWO marked rows and reads them back.
#
# What it writes, and where it lands:
#   * two `call_notes_with_disposition` rows in the TENANT OF THE TOKEN YOU GIVE
#     IT, keyed on contactPhone + sipCallId. Both use +99900000013x — country
#     code 999 is unassigned, so no real call can ever produce these numbers and
#     no real row can be overwritten. Re-running upserts the same two rows
#     rather than making new ones.
#   * the save also publishes an `agent-wrapup-ended` NATS event and posts
#     `wrapup-end` to the queue picker on 127.0.0.1:9006, both carrying the
#     TOKEN HOLDER'S extension.
#
# SO: use a verification account that is NOT signed in to a queue and NOT on a
# call. Telling the picker a live agent's wrap-up has ended can make them
# available for a call they are not ready for.
#
# Cleanup (needs Mongo access, which this script deliberately does not have):
#   db.call_notes_with_disposition.deleteMany({ contactPhone: /^\+999000000131|^\+999000000132$/ })
#
# Every middleware in front of what is tested, named, so a refusal cannot be
# mistaken for a result:
#   POST /api/call-queue/notes-disposition/save
#        default-api : AuthMiddleware -> catchErrors -> saveCallNotesDisposition,
#                      which forwards the body verbatim. NO Joi at the gateway.
#        campaign-api: Auth (reads the x-user-* headers the gateway sets)
#                      -> Validator(notesDispositionSaveValidation,'body'), which
#                         REQUIRES disposition.{_id,disposition,name,extension,uuid,createdAt}
#                         and rejects unknown keys with 422
#                      -> asyncHandler(callNoteDispositionSave)      [under test]
#   POST /api/call-queue/notes/list
#        default-api : AuthMiddleware -> catchErrors -> listCallNotesDisposition
#        campaign-api: Auth -> Validator(notesListValidation,'body'), which
#                      REQUIRES `phone` -> callNoteList
#        NOTE: notes/list only returns rows that carry a note or script answers.
#        That is why each verification save carries a note — and the note is
#        itself the control, because NoteEntrySchema declares `name` and so the
#        note's name has ALWAYS survived. In one document you can therefore see
#        the control that always worked next to the field that did not.
#
#   API=https://api2.mycountrymobile.com TOKEN='<bearer for a verification account>' \
#     ./verify-live.sh --i-understand-this-writes
set -uo pipefail

API="${API:-https://api2.mycountrymobile.com}"
TOKEN="${TOKEN:-}"
FAIL=0
GO=0
for a in "$@"; do
  case "$a" in
    --i-understand-this-writes) GO=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

if [[ -z "$TOKEN" ]]; then
  echo "TOKEN is required (a bearer token for a verification account). Nothing was called." >&2
  exit 2
fi
if [[ "$GO" -ne 1 ]]; then
  echo "This script WRITES two marked rows into the token's tenant. Read the header."
  echo "Re-run with --i-understand-this-writes when you have."
  exit 2
fi

STAMP="$(date -u +%Y%m%d-%H%M%S)"
PHONE_A="+999000000131"
PHONE_B="+999000000132"
PHONE_NEVER="+999000000139"      # never written; the absence control
CALL_A="cc13-verify-a"
CALL_B="cc13-verify-b"
NAME_A="CC13 Verify Alpha"
NAME_B="CC13 Verify Bravo"
UUID_A="cc130000-0000-4000-8000-00000000000a"
UUID_B="cc130000-0000-4000-8000-00000000000b"
DID="66f0aa11bb22cc33dd44ee55"      # a 24-hex disposition id; the field is a plain string

say() { printf '%-74s %s\n' "$1" "$2"; [[ "$2" == PASS* ]] || FAIL=$((FAIL+1)); }

BODYFILE="$(mktemp)"; trap 'rm -f "$BODYFILE"' EXIT
call() { # path json -> prints status on line 1, body after
  curl -sS -o "$BODYFILE" -w '%{http_code}' -X POST "$API$1" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$2"
  echo
  cat "$BODYFILE"
}

py() { python3 -c "$1" 2>/dev/null; }

echo "API   : $API"
echo "host  : whatever answers this name. Confirm it is 104.194.8.181 before trusting a PASS."
echo "stamp : $STAMP"
echo

save_body() { # phone callid name uuid ext
cat <<JSON
{"contactPhone":"$1","sipCallId":"$2","source":"QUEUE","contactName":"",
 "wrap_time_sec":7,
 "disposition":{"_id":"$DID","disposition":"CC13 verification","name":"$3",
                "extension":"$5","uuid":"$4","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"},
 "note":{"note":"CC-13 verification $STAMP","name":"$3","extension":"$5",
         "source":"QUEUE","user_uuid":"$4","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"}}
JSON
}

# ------------------------------------------------------------------ CONTROL 0
echo "== CONTROL: the read works, and can report a genuine absence =="
OUT="$(call /api/call-queue/notes/list "{\"phone\":\"$PHONE_NEVER\",\"page\":1,\"limit\":5}")"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "200" ]]; then
  N="$(py "import json,sys;d=json.loads(open('$BODYFILE').read());print(len(d['data']['rows']))" || echo '?')"
  if [[ "$N" == "0" ]]; then
    say "a number never written returns 0 rows (so a row found later is real)" "PASS"
  else
    say "a number never written returns 0 rows" "FAIL  got $N rows — pick a different PHONE_NEVER"
  fi
else
  say "notes/list answers 200 (CONTROL)" "FAIL  code=$CODE body=$(head -c 300 <<<"$BODY")"
  echo
  echo "STOP. The control failed, so nothing below can be trusted — the token, the"
  echo "host or the gateway is the problem, not the patch."
  exit 1
fi

# ------------------------------------------------------------------ THE SAVE
echo
echo "== the case that matters: a wrap-up saved WITH a name =="
OUT="$(call /api/call-queue/notes-disposition/save "$(save_body "$PHONE_A" "$CALL_A" "$NAME_A" "$UUID_A" 1001)")"
CODE="$(head -1 <<<"$OUT")"; BODY="$(tail -n +2 <<<"$OUT")"
if [[ "$CODE" == "200" ]]; then
  say "the save answers 200" "PASS"
else
  say "the save answers 200" "FAIL  code=$CODE body=$(head -c 400 <<<"$BODY")"
  echo
  echo "A 422 here is the VALIDATOR, not the patch: it means the body shape is"
  echo "wrong, and the handler under test was never reached. Fix the body."
  exit 1
fi

# a second, different call, saved by a different agent name
call /api/call-queue/notes-disposition/save "$(save_body "$PHONE_B" "$CALL_B" "$NAME_B" "$UUID_B" 1002)" >/dev/null

# ------------------------------------------------------------------ READ BACK
echo
echo "== read it back =="
call /api/call-queue/notes/list "{\"phone\":\"$PHONE_A\",\"page\":1,\"limit\":5}" >/dev/null
ROW_A="$BODYFILE.a"; cp "$BODYFILE" "$ROW_A"

get() { py "import json;d=json.load(open('$1'));r=[x for x in d['data']['rows'] if x.get('sipCallId')=='$2'];print((r[0] if r else {}).get('disposition',{}).get('$3',''))"; }
getnote() { py "import json;d=json.load(open('$1'));r=[x for x in d['data']['rows'] if x.get('sipCallId')=='$2'];n=(r[0] if r else {}).get('notes') or [{}];print(n[-1].get('$3',''))"; }

FULLNAME_A="$(get "$ROW_A" "$CALL_A" fullName)"
UUIDSTORED_A="$(get "$ROW_A" "$CALL_A" user_uuid)"
EXT_A="$(get "$ROW_A" "$CALL_A" extension)"
CODE_A="$(get "$ROW_A" "$CALL_A" disposition)"
NOTENAME_A="$(getnote "$ROW_A" "$CALL_A" name)"

# The in-document control FIRST: the note's name uses a key the schema declares
# and has always survived. If it is missing, the read is broken, not the patch.
if [[ "$NOTENAME_A" == "$NAME_A" ]]; then
  say "CONTROL: the note's name survived, as it always has" "PASS"
else
  say "CONTROL: the note's name survived" "FAIL  got '$NOTENAME_A'"
  echo
  echo "STOP. The control field is missing too, so this is a read/save problem,"
  echo "not evidence about the disposition."
  exit 1
fi
[[ "$EXT_A"  == "1001" ]]             && say "CONTROL: the extension survived, as it always has" "PASS" || say "CONTROL: the extension survived" "FAIL  got '$EXT_A'"
[[ "$CODE_A" == "CC13 verification" ]] && say "CONTROL: the wrap-up code itself is unchanged" "PASS"    || say "CONTROL: the wrap-up code is unchanged" "FAIL  got '$CODE_A'"

# THE ASSERTION
[[ "$FULLNAME_A"   == "$NAME_A" ]] && say "THE FIX: who chose the code survived — disposition.fullName" "PASS" || say "THE FIX: disposition.fullName == '$NAME_A'" "FAIL  got '$FULLNAME_A'"
[[ "$UUIDSTORED_A" == "$UUID_A" ]] && say "THE FIX: the agent's id survived — disposition.user_uuid"    "PASS" || say "THE FIX: disposition.user_uuid == '$UUID_A'" "FAIL  got '$UUIDSTORED_A'"

# ------------------------------------------------------- THE UNTOUCHED CONTROL
echo
echo "== CONTROL: a DIFFERENT call must carry its OWN agent, not this one's =="
call /api/call-queue/notes/list "{\"phone\":\"$PHONE_B\",\"page\":1,\"limit\":5}" >/dev/null
ROW_B="$BODYFILE.b"; cp "$BODYFILE" "$ROW_B"
FULLNAME_B="$(get "$ROW_B" "$CALL_B" fullName)"
EXT_B="$(get "$ROW_B" "$CALL_B" extension)"
[[ "$FULLNAME_B" == "$NAME_B" ]] && say "the second call shows '$NAME_B', not '$NAME_A'" "PASS" || say "the second call shows its own agent" "FAIL  got '$FULLNAME_B'"
[[ "$EXT_B" == "1002" ]]         && say "the second call keeps its own extension"        "PASS" || say "the second call keeps its own extension" "FAIL  got '$EXT_B'"

# re-read the first row: saving the second must not have changed it
call /api/call-queue/notes/list "{\"phone\":\"$PHONE_A\",\"page\":1,\"limit\":5}" >/dev/null
AGAIN="$(get "$BODYFILE" "$CALL_A" fullName)"
[[ "$AGAIN" == "$NAME_A" ]] && say "the first call is unchanged after the second was saved" "PASS" || say "the first call is unchanged" "FAIL  got '$AGAIN'"

rm -f "$ROW_A" "$ROW_B"
echo
if [[ "$FAIL" -eq 0 ]]; then
  echo "ALL CHECKS PASSED."
  echo "This is the BUILDER's evidence. It is not CONFIRMED until the Auditor"
  echo "repeats it independently. Remember to remove the two marked rows."
else
  echo "$FAIL CHECK(S) FAILED."
fi
exit $(( FAIL == 0 ? 0 : 1 ))
