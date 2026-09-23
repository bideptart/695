#!/usr/bin/env bash
# S7 - recording access control AND its audit trail.
#
# This one matters more than its number suggests. The owner's standing urgent
# item is that recording playback on the LIVE system is enforced in the browser
# only: any signed-in user can fetch any recording by calling the API directly.
# That hole is in default-api on 104.194.8.181 and is NOT what this section
# tests. This section tests the NEW platform-side access check, which is the
# thing being built to replace browser-only enforcement on the staff side.
# Passing here does not close the live hole. Said plainly in the report.
#
# Proof: a cross-tenant access-check is refused AND audited; an own-tenant one
# is allowed AND audited as a READ, per contract 3.4 ("reads of recordings and
# PII exports are audited as reads").
#
# HOST: 134.119.214.215, throwaway container. Never 181.
#
# Run: bash tests/platform/s7-recording-audit.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
require_container
pa10_api_env

SEED="${PA10_EVIDENCE}/seed.json"
s() { python3 -c "import json;d=json.load(open('$SEED'));print(d$1)"; }
A="$(s "['company_a']")"; B="$(s "['company_b']")"
T_SCOPED="$(s "['scoped_compliance']['token']")"
T_ALL="$(s "['all_compliance']['token']")"
U_SCOPED="$(s "['scoped_compliance']['uuid']")"
U_ALL="$(s "['all_compliance']['uuid']")"

banner "S7" "recording access: refused across tenants, allowed within, audited both ways"

echo "--- The repo's own compliance tests ----------------------------"
echo "  Source: ${PLATFORM_API}/tests/integration/pa8-compliance.test.ts"
OUT="$(cd "$PLATFORM_API" && PA_TEST_DB_PORT="$PA10_DB_PORT" \
        npx tsx --test --test-concurrency=1 tests/integration/pa8-compliance.test.ts 2>&1)"
P="$(printf '%s' "$OUT" | awk '/^# pass /{print $3}' | tail -1)"
F="$(printf '%s' "$OUT" | awk '/^# fail /{print $3}' | tail -1)"
check "the compliance suite: ${P:-0} passed" "${F:-1}" "0"
[ "${F:-1}" != "0" ] && printf '%s\n' "$OUT" | grep -A8 '^ *not ok' | head -40

echo
echo "--- End to end over HTTP: THE ATTACK ---------------------------"
echo "  Compliance staff scoped to company A, asking to play a recording"
echo "  that belongs to company B."
ST="$(code POST "/compliance/recordings/access-check" "$T_SCOPED" \
  "{\"recording_ref\":\"pa10-s7-rec-B\",\"company_uuid\":\"${B}\",\"owning_company_uuid\":\"${B}\",\"purpose\":\"PA-10 S7 attack\"}")"
WHY="$(jfield "['error']['code']")"
check "cross-tenant playback is refused" "$ST" "403"
check "and refused for the right reason" "$WHY" "TARGET_OUT_OF_SCOPE"

echo
echo "--- End to end over HTTP: THE SECOND ATTACK --------------------"
echo "  The subtler one: staff who ARE entitled over everything, asking for a"
echo "  recording whose owning company is not the company they named. A check"
echo "  that only compared the caller's scope would let this through."
ST2="$(code POST "/compliance/recordings/access-check" "$T_ALL" \
  "{\"recording_ref\":\"pa10-s7-rec-mismatch\",\"company_uuid\":\"${A}\",\"owning_company_uuid\":\"${B}\",\"purpose\":\"PA-10 S7 mismatch\"}")"
WHY2="$(jfield "['error']['code']")"
check_in "a recording owned by another company is refused" "$ST2" "403 404"
echo "          reason as recorded: ${WHY2}"

echo
echo "--- THE CONTROL: the same request, legitimately ----------------"
ST3="$(code POST "/compliance/recordings/access-check" "$T_ALL" \
  "{\"recording_ref\":\"pa10-s7-rec-A\",\"company_uuid\":\"${A}\",\"owning_company_uuid\":\"${A}\",\"purpose\":\"PA-10 S7 control\"}")"
check "own-tenant playback is allowed" "$ST3" "200"
echo "          decision as returned: $(jfield "['data']")" | cut -c1-160

echo
echo "--- The audit rows: refusals AND reads -------------------------"
echo "  Contract 3.4: every outcome writes a row, refusals included, and a"
echo "  recording read is audited AS a read."
REF="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
        WHERE permission_key='recording.play' AND outcome='refused'")"
ALW="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
        WHERE permission_key='recording.play' AND outcome='allowed'")"
check "the refusal was audited" "$([ "${REF:-0}" -ge 1 ] && echo yes || echo no)" "yes"
check "the allow was audited too"  "$([ "${ALW:-0}" -ge 1 ] && echo yes || echo no)" "yes"
echo
echo "  The rows, as recorded [host: ${PA10_DB}]:"
pa10_sql "SELECT actor_email, ip, permission_key, target_type, target_id, company_uuid,
                 outcome, reason, status_code
            FROM ${DB_CONTROL_NAME}.admin_action_audit
           WHERE permission_key='recording.play' ORDER BY id" | sed 's/^/      /'

echo
echo "--- The dedicated recording log --------------------------------"
echo "  There is a second table, recording_access_log, and it records the"
echo "  cross-tenant refusal properly - both the company asked for and the"
echo "  company that owns the recording:"
pa10_sql "SELECT admin_email, company_uuid AS owning, requested_company_uuid AS asked_for,
                 recording_ref, decision, reason
            FROM ${DB_CONTROL_NAME}.recording_access_log ORDER BY id" | sed 's/^/      /'
DENY="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.recording_access_log
         WHERE decision='deny' AND reason='CROSS_TENANT'")"
check "recording_access_log records the cross-tenant denial" \
  "$([ "${DENY:-0}" -ge 1 ] && echo yes || echo no)" "yes"

echo
echo "--- A DEFECT THIS SECTION FOUND --------------------------------"
echo "  admin_action_audit is the table contract 3.4 names: append-only,"
echo "  hash-chained, seven-year retention. It is the one an investigator"
echo "  queries. For the cross-tenant attempt above it holds:"
echo "        outcome = allowed, reason = ALLOWED, status_code = 403"
echo "  because the GATE allowed the caller and the HANDLER refused. The"
echo "  handler's verdict never reaches the chained table, so"
echo "  \"WHERE outcome='refused'\" misses every refusal made below the gate."
echo "  The correct record exists only in recording_access_log, which is not"
echo "  hash-chained. Recorded as PA10-F1."
LIARS="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
          WHERE outcome='allowed' AND status_code >= 400")"
check "no audit row says 'allowed' while returning 4xx" "${LIARS:-x}" "0"

echo
echo "--- CONTROL: an audit row that should NOT be there -------------"
echo "  If every request wrote a row regardless, the two counts above would"
echo "  prove nothing. A permission nobody exercised must have none."
NONE="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
         WHERE permission_key='recording.export'")"
check "recording.export, never called, has no audit rows" "${NONE:-x}" "0"

echo
echo "--- CONTROL: the audit chain still verifies --------------------"
if CH="$(cd "$PLATFORM_API" && npx tsx src/cli/verify-chain.ts 2>&1)"; then
  check "the append-only hash chain verifies after these writes" "intact" "intact"
else
  check "the append-only hash chain verifies after these writes" "broken" "intact"
fi
printf '%s\n' "$CH" | tail -3 | sed 's/^/      /'

echo
amber "  SCOPE NOTE, and it belongs in the owner's summary:"
amber "  everything above is the NEW platform-api check on 215. The live"
amber "  recording-playback hole in default-api on 181 is untouched by it and"
amber "  is still open."

verdict "S7"
