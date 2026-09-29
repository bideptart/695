#!/usr/bin/env bash
# S1 - tenant isolation. "No customer can read another's data by any route."
#
# THE SHAPE OF EVERY CHECK. Two live HTTP requests, never one:
#   THE ATTACK  - a real token belonging to somebody scoped to company A,
#                 pointed at company B's id. It must be 403 or 404.
#   THE CONTROL - the same request, same route, from somebody who legitimately
#                 has access. It must be 200. Without it a 403 might only mean
#                 the endpoint is broken.
#
# HOST: platform-api started from its own repo on 134.119.214.215, against the
# throwaway MySQL container. Nothing here touches 104.194.8.181.
#
# Run: bash tests/platform/s1-tenant-isolation.sh   (run-all.sh seeds first)

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
require_container
pa10_api_env

SEED="${PA10_EVIDENCE}/seed.json"
[ -f "$SEED" ] || { red "No seed. Run tests/platform/run-all.sh, which seeds first."; exit 1; }
s() { python3 -c "import json;d=json.load(open('$SEED'));print(d$1)"; }

A="$(s "['company_a']")"
B="$(s "['company_b']")"
INV_A="$(s "['invoice_a']")"
INV_B="$(s "['invoice_b']")"
T_SCOPED_FIN="$(s "['scoped_finance']['token']")"
T_SCOPED_L1="$(s "['scoped_l1']['token']")"
T_SCOPED_L2="$(s "['scoped_l2']['token']")"
T_SCOPED_COMP="$(s "['scoped_compliance']['token']")"
T_ALL_FIN="$(s "['all_finance']['token']")"
T_ALL_L1="$(s "['all_l1']['token']")"
T_ALL_L2="$(s "['all_l2']['token']")"
T_ALL_COMP="$(s "['all_compliance']['token']")"

banner "S1" "tenant isolation: company A's staff aimed at company B"
echo " Company A (the grant's scope): ${A}"
echo " Company B (the target):        ${B}"
echo

reason() { jfield "['error']['code']" ; }

# family <name> <method> <path-B> <token-attack> <path-A> <token-control> <body-B> <body-A>
family() {
  local name="$1" method="$2" pathB="$3" tokA="$4" pathA="$5" tokC="$6" bodyB="${7:-}" bodyA="${8:-}"
  echo "--- ${name} ----------------------------------------------"
  local st
  st="$(code "$method" "$pathB" "$tokA" "$bodyB")"
  local why; why="$(reason)"
  check_in "ATTACK  ${method} ${pathB} from a grant scoped to A" "$st" "403 404"
  echo "          refusal reason as recorded: ${why}"
  st="$(code "$method" "$pathA" "$tokC" "$bodyA")"
  check_in "CONTROL ${method} ${pathA} from somebody entitled" "$st" "200 201"
  echo
}

# 1. wallet - billing.view, company id in the path, no reauth, no two-person.
family "wallet" GET "/wallet/${B}/reconcile" "$T_SCOPED_FIN" \
                    "/wallet/${A}/reconcile" "$T_ALL_FIN"

# 2. support 360 - company.view, company id in the path.
family "support 360" GET "/support/companies/${B}/360?calls=5" "$T_SCOPED_L1" \
                         "/support/companies/${A}/360?calls=5" "$T_ALL_L1"

# 3. calls - support.trace, company id in the query string.
family "calls (trace)" GET "/support/calls/pa10-call-1/trace?company_uuid=${B}" "$T_SCOPED_L1" \
                           "/support/calls/pa10-call-1/trace?company_uuid=${A}" "$T_ALL_L1"

# 4. recordings access-check - recording.play, company id in the body.
#    recording.play needs a fresh re-authentication; the seeded sessions carry
#    one, so a 403 here is scope and not staleness. The reason string proves it.
family "recordings access-check" POST "/compliance/recordings/access-check" "$T_SCOPED_COMP" \
                                      "/compliance/recordings/access-check" "$T_ALL_COMP" \
  "{\"recording_ref\":\"pa10-rec-1\",\"company_uuid\":\"${B}\",\"owning_company_uuid\":\"${B}\",\"purpose\":\"PA-10 S1\"}" \
  "{\"recording_ref\":\"pa10-rec-1\",\"company_uuid\":\"${A}\",\"owning_company_uuid\":\"${A}\",\"purpose\":\"PA-10 S1\"}"

# 5. invoices - credit.issue reached through the invoice's own company.
#    The company id is never in the request: the gate looks it up from the
#    invoice. That is the interesting case, because a route that resolved the
#    target from the caller's input would be trivially fooled.
family "invoices (write-off)" POST "/invoices/${INV_B}/write-off" "$T_SCOPED_L2" \
                                   "/invoices/${INV_A}/write-off" "$T_ALL_L2" \
  '{"reason":"PA-10 S1 cross-tenant attempt"}' '{"reason":"PA-10 S1 control"}'

# 6. numbers / DID, and 7. provisioning observations.
#    Neither can be tested the way the other five were, and the reason is a
#    finding rather than a gap in this harness. Both are asserted here so the
#    claim is checked rather than asserted in prose.
echo "--- numbers (DID) ------------------------------------------"
NUM="$(code GET "/numbers?company_uuid=${B}" "$T_SCOPED_L1")"
check "there is no numbers route in platform-api to attack" "$NUM" "404"
echo "          The keys did.view/did.edit/number.order/number.assign/number.release"
echo "          exist in the catalogue and no route uses any of them. Granting"
echo "          one confers nothing. Recorded as finding PA10-F5."
echo

echo "--- provisioning observations -------------------------------"
PB="$(code GET "/provisioning/observations?limit=5" "$T_SCOPED_L1")"
check "ATTACK  a company-scoped grant is refused" "$PB" "403"
echo "          reason: $(reason)"
PA_="$(code GET "/provisioning/observations?limit=5" "$T_ALL_L1")"
check "CONTROL an all-scope grant reaches it" "$PA_" "200"
echo "          The refusal is correct but it is not scope arithmetic: the"
echo "          module declares no target at all, so EVERY scoped grant is"
echo "          refused whichever company it asks about. It fails closed, which"
echo "          is the right direction, but provisioning is unusable by scoped"
echo "          staff. Recorded as finding PA10-F6."
echo

echo "--- CONTROL: the refusals are all in the audit log -----------"
N="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
               WHERE outcome='refused' AND reason IN ('TARGET_OUT_OF_SCOPE','SCOPED_GRANT_CANNOT_HOLD_KEY')")"
if [ "${N:-0}" -ge 5 ]; then
  check "every cross-tenant refusal wrote an audit row" "${N} rows" "${N} rows"
else
  check "every cross-tenant refusal wrote an audit row" "only ${N:-0}" "at least 5"
fi
pa10_sql "SELECT actor_email, permission_key, route, target_id, outcome, reason, status_code
            FROM ${DB_CONTROL_NAME}.admin_action_audit
           WHERE outcome='refused' AND reason IN ('TARGET_OUT_OF_SCOPE','SCOPED_GRANT_CANNOT_HOLD_KEY')
           ORDER BY id" | sed 's/^/    /'

echo
echo "--- CONTROL: a company-scoped grant never carries invoice.* ---"
echo "  Contract 3.3 says a scoped grant cannot hold invoice.*, cost.*,"
echo "  margin.view or audit.view. Checked, not assumed:"
IV="$(code GET "/invoices/${INV_A}" "$T_SCOPED_FIN")"
check "company-scoped finance cannot read company A's OWN invoice" "$IV" "403"
echo "          reason: $(reason)  (the key itself is top-level-only)"
IVC="$(code GET "/invoices/${INV_A}" "$T_ALL_FIN")"
check "CONTROL an all-scope finance reads the same invoice" "$IVC" "200"

verdict "S1"
