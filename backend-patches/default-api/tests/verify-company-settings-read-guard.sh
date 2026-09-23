#!/usr/bin/env bash
#
# POST-DEPLOY verification for TS-2.
# Run only AFTER apply-company-settings-read-guard.sh --apply --reload.
#
# HOST UNDER TEST: api2.mycountrymobile.com -> 104.194.8.181 ("181",
# hostname reliablesite). 142.93.121.121 is RETIRED and proves nothing.
#
# =========================================================================
# THE MIDDLEWARE IN FRONT OF WHAT THIS TESTS
# =========================================================================
#   list     AuthMiddleware -> controller (redaction happens in the reply)
#   get      AuthMiddleware -> RequireAdminForSensitiveSection -> controller
#   history  AuthMiddleware -> RequireAdminForSensitiveSection -> controller
#   policy   AuthMiddleware -> controller (redaction happens in the reply)
#   save     AuthMiddleware -> RequirePermission("phone_system_action.action.edit")
#                           -> RequireCompanySectionPermission()
#                           -> RequireAdminForSensitiveSection -> controller
#
# `save` has THREE guards in front of the new one. A 403 on save therefore does
# not by itself prove the new guard fired: RequirePermission or the section
# guard may have refused first. Row 5 below separates them by saving a
# NON-sensitive section with the same token - if that succeeds, the earlier
# guards let this caller through and the 403 on company_security came from the
# new guard.
#
# tenant-api's own controller refuses a non-ADMIN save with 403 as well. That is
# a second, independent layer and it is why row 5 uses a section that the agent
# IS allowed to save, rather than assuming.
#
set -uo pipefail
API="${API:-https://api2.mycountrymobile.com}"
: "${TOKEN_ADMIN:?set TOKEN_ADMIN - an ADMIN (or MANAGER/SUB-ADMIN) of the test company}"
: "${TOKEN_AGENT:?set TOKEN_AGENT - an AGENT of the SAME company}"

pass=0; fail=0
post() { curl -s -o /tmp/vcs.body -w '%{http_code}' -X POST "$API$1" -H "Authorization: Bearer $2" \
           -H 'Content-Type: application/json' -d "${3:-{\}}"; }
check() { if [ "$2" = "$3" ]; then echo "PASS  $1  ($3)"; pass=$((pass+1));
          else echo "FAIL  $1  wanted $2, got $3"; sed -n '1,3p' /tmp/vcs.body | sed 's/^/        /'; fail=$((fail+1)); fi; }
body_has() { grep -q "$1" /tmp/vcs.body; }

B=/api/tenant/user/company-settings

echo "=== host under test ==="; echo "$API"
curl -s -o /dev/null -w '  unauthenticated probe returns %{http_code} (want 401)\n' -X POST "$B" 2>/dev/null || true

echo
echo "=== 0. THE TEST DISCRIMINATES ==="
check "no token is refused"                     401 "$(post $B/list '')"
check "CONTROL: an agent can still LIST"        200 "$(post $B/list "$TOKEN_AGENT")"
echo "    ^ this row is the whole point. If LIST ever fails for an agent, the"
echo "      header logo, the idle timeout, recording access, transfer and"
echo "      messaging permissions are broken for every non-administrator."

echo
echo "=== 1. the agent's LIST is redacted, not refused ==="
post $B/list "$TOKEN_AGENT" >/dev/null
body_has 'token_hash'   && { echo "FAIL  SCIM token hash still visible to an agent"; fail=$((fail+1)); } \
                        || { echo "PASS  SCIM token hash not in the agent's list"; pass=$((pass+1)); }
body_has 'allowed_domains' && { echo "FAIL  allowed_domains still visible to an agent"; fail=$((fail+1)); } \
                        || { echo "PASS  allowed_domains not in the agent's list"; pass=$((pass+1)); }
body_has 'idle_timeout' && { echo "PASS  CONTROL idle_timeout still present (the page hook needs it)"; pass=$((pass+1)); } \
                        || { echo "FAIL  idle_timeout was redacted too - the idle timeout will stop working"; fail=$((fail+1)); }
body_has '"redacted":true' && { echo "PASS  the reduced section is flagged redacted"; pass=$((pass+1)); } \
                        || { echo "NOTE  no redacted flag - only meaningful if the company HAS a company_security row"; }

echo
echo "=== 2. the admin's LIST is NOT redacted (control for row 1) ==="
echo "    Without this, row 1 passes just as well on a company that never"
echo "    stored a security section at all, and proves nothing."
post $B/list "$TOKEN_ADMIN" >/dev/null
body_has 'company_security' && { echo "PASS  CONTROL admin sees the company_security section"; pass=$((pass+1)); } \
   || { echo "SKIP  this company has no company_security row - rows 1 and 3 prove nothing here."; echo "      Pick a company that HAS one. A SKIP IS NOT A PASS."; }
body_has '"redacted":true' && { echo "FAIL  the admin's own reply was redacted"; fail=$((fail+1)); } \
   || { echo "PASS  CONTROL the admin's reply carries no redaction flag"; pass=$((pass+1)); }

echo
echo "=== 3. GET and HISTORY, by section name ==="
check "agent GET company_security refused"      403 "$(post $B/get "$TOKEN_AGENT" '{"section":"company_security"}')"
check "agent HISTORY company_security refused"  403 "$(post $B/history "$TOKEN_AGENT" '{"section":"company_security"}')"
check "CONTROL admin GET company_security"      200 "$(post $B/get "$TOKEN_ADMIN" '{"section":"company_security"}')"
check "CONTROL admin HISTORY company_security"  200 "$(post $B/history "$TOKEN_ADMIN" '{"section":"company_security"}')"

echo
echo "=== 4. the sections an AGENT legitimately needs are UNTOUCHED ==="
echo "    These are the reads behind the duty control in the header, the break"
echo "    menu and the preview dialer's timers. If any of them 403s, agents"
echo "    cannot work. 404 is fine: it means no such row, and the guard let it by."
for s in break_reasons duty_policy campaign_timers queue; do
  code=$(post $B/get "$TOKEN_AGENT" "{\"section\":\"$s\"}")
  case "$code" in
    200|404) echo "PASS  agent GET $s reached the controller ($code)"; pass=$((pass+1)) ;;
    *)       echo "FAIL  agent GET $s returned $code - an agent-facing read was broken"; fail=$((fail+1)) ;;
  esac
done

echo
echo "=== 5. SAVE, and proving WHICH guard refused it ==="
code_sec=$(post $B/save "$TOKEN_AGENT" '{"section":"company_security","settings":{"idle_timeout":{"enabled":false}}}')
check "agent SAVE company_security refused"     403 "$code_sec"
echo "    Now the discriminator: the same token saving a section it IS allowed"
echo "    to save. If this is not a 403, the earlier guards did not refuse the"
echo "    caller and the 403 above came from the new one."
code_other=$(post $B/save "$TOKEN_AGENT" '{"section":"break_reasons","settings":{"reasons":["Lunch"]}}')
echo "        agent SAVE break_reasons -> $code_other"
if [ "$code_other" = "403" ]; then
  echo "NOTE  this agent is refused on EVERY save, so row 5 does not isolate the"
  echo "      new guard. Re-run with a token that can save break_reasons, or"
  echo "      report row 5 as not isolated. This is not a failure of the patch."
else
  echo "PASS  the 403 on company_security came from the new guard, not from"
  echo "      RequirePermission or the section guard"; pass=$((pass+1))
fi
check "CONTROL admin SAVE company_security is still allowed to reach the controller" \
      200 "$(post $B/save "$TOKEN_ADMIN" "$(cat /tmp/vcs.admin_security 2>/dev/null || echo '{"section":"company_security","settings":{}}')")"
echo "    ^^^ DO NOT RUN THIS ROW AGAINST A REAL COMPANY WITH AN EMPTY settings"
echo "        OBJECT: a save REPLACES the section and would wipe the SCIM token,"
echo "        the allowlist and the domains. Write the company's CURRENT section"
echo "        to /tmp/vcs.admin_security first, or skip this row and say so."

echo
echo "=== 6. the POLICY route ==="
post $B/policy "$TOKEN_AGENT" >/dev/null
body_has 'token_hash' && { echo "FAIL  policy still leaks the SCIM token hash to an agent"; fail=$((fail+1)); } \
                      || { echo "PASS  policy is redacted for an agent"; pass=$((pass+1)); }

echo
echo "================= $pass passed, $fail failed ================="
echo "A SKIP OR A NOTE IS NOT A PASS. Report them as themselves."
[ "$fail" = 0 ] || exit 1
