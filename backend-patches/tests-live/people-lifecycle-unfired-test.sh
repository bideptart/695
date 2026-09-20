#!/usr/bin/env bash
# Lane M — the people-lifecycle proofs that CANNOT be run yet.
#
# ============================================================================
# THIS SCRIPT IS UNFIRED ON PURPOSE. IT REFUSES TO RUN WITHOUT BEING TOLD TO.
# ============================================================================
#
# Every check below suspends, removes, restores or transfers a real person.
# There are 149 live people on 104.194.8.181 across 82 tenants, and this lane
# was explicitly forbidden from touching any of them. So the proofs are
# WRITTEN, with the exact commands and the exact expected results, and left
# unfired until somebody creates the disposable account they need and says to
# go ahead.
#
# WHAT HAS TO EXIST FIRST
# -----------------------
#   A disposable person, in a disposable company, created for this and for
#   nothing else. Nothing here may point at a tenant with live numbers.
#
#     LANE_M_COMPANY_UUID   the throwaway tenant
#     LANE_M_VICTIM_UUID    the throwaway person, role AGENT, with an
#                           extension and one number assigned
#     LANE_M_ADMIN_TOKEN    a bearer token for an ADMIN of that same tenant
#     LANE_M_OTHER_TOKEN    a bearer token for an ADMIN of a DIFFERENT tenant,
#                           for the wrong-company checks
#     LANE_M_SITE_A         the office the victim starts at
#     LANE_M_SITE_B         a second office in the same tenant, same country
#
#   and, before any of it, the two patches this lane wrote must be deployed:
#     backend-patches/default-api/patch_person_state_audit.py
#
# WHY IT IS A SCRIPT AND NOT A CHECKLIST
# --------------------------------------
# A checklist gets read and agreed with. A script gets run and disagrees.
#
# Each check names what it expects BEFORE it runs, and every absence check
# carries a control in the same shape — because on this project four findings
# have already been withdrawn for a well-formed search aimed at the wrong
# shape.

set -u

if [ "${LANE_M_I_MEAN_IT:-}" != "yes-destructive" ]; then
    cat <<'WHY'
REFUSED. This script removes and suspends a person.

It runs only when LANE_M_I_MEAN_IT=yes-destructive is set AND every variable
listed at the top of this file names a DISPOSABLE account. Read the header
before you set it.

Nothing has been done.
WHY
    exit 3
fi

API="${LANE_M_API:-https://api2.mycountrymobile.com}"
PASS=0
FAIL=0
SKIP=0

say()  { printf '%s\n' "$*"; }
pass() { PASS=$((PASS + 1)); say "  PASS  $1"; }
fail() { FAIL=$((FAIL + 1)); say "  FAIL  $1"; }
skip() { SKIP=$((SKIP + 1)); say "  SKIP  $1"; }

need() {
    for v in "$@"; do
        if [ -z "${!v:-}" ]; then
            say "REFUSED: $v is not set. Read the header."
            exit 3
        fi
    done
}
need LANE_M_COMPANY_UUID LANE_M_VICTIM_UUID LANE_M_ADMIN_TOKEN \
     LANE_M_OTHER_TOKEN LANE_M_SITE_A LANE_M_SITE_B

post() { # post <token> <path> [json]
    curl -s -o /tmp/lane-m-body.$$ -w '%{http_code}' \
        -X POST "$API$2" \
        -H "Authorization: Bearer $1" \
        -H 'Content-Type: application/json' \
        ${3:+-d "$3"}
}

sqlv() { # one scalar out of the central database, on the box
    ssh -o BatchMode=yes root@104.194.8.181 "mysql -N -e \"$1\""
}

# ===========================================================================
say '--- 1. ALLOWED: suspend, then reactivate, and both leave a record'
# ===========================================================================
BEFORE=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.company_audit_logs WHERE action='people.suspend' AND company_uuid='$LANE_M_COMPANY_UUID';")
CODE=$(post "$LANE_M_ADMIN_TOKEN" "/api/person/suspend/$LANE_M_VICTIM_UUID")
[ "$CODE" = "200" ] && pass "suspend answered 200" || fail "suspend answered $CODE"

STATUS=$(sqlv "SELECT status FROM mycountrymobile_db.users WHERE uuid='$LANE_M_VICTIM_UUID';")
[ "$STATUS" = "SUSPENDED" ] && pass "the row says SUSPENDED" || fail "the row says '$STATUS'"

AFTER=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.company_audit_logs WHERE action='people.suspend' AND company_uuid='$LANE_M_COMPANY_UUID';")
if [ "$AFTER" -gt "$BEFORE" ]; then
    pass "an audit row was written (people.suspend went $BEFORE -> $AFTER)"
else
    # THE CONTROL. people.add has rows on this box today, written by the same
    # middleware from a router that mounts it. If this control is also zero,
    # the query is wrong and the finding above is worthless.
    CONTROL=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.company_audit_logs WHERE action='people.add';")
    if [ "$CONTROL" -gt 0 ]; then
        fail "no people.suspend row, and the control (people.add = $CONTROL) proves the query works"
    else
        skip "no people.suspend row AND the control is zero too - the query is wrong, prove nothing"
    fi
fi

CODE=$(post "$LANE_M_ADMIN_TOKEN" "/api/person/reactivate/$LANE_M_VICTIM_UUID")
[ "$CODE" = "200" ] && pass "reactivate answered 200" || fail "reactivate answered $CODE"
STATUS=$(sqlv "SELECT status FROM mycountrymobile_db.users WHERE uuid='$LANE_M_VICTIM_UUID';")
[ "$STATUS" = "ACTIVE" ] && pass "and they are ACTIVE again" || fail "the row says '$STATUS'"

# ===========================================================================
say '--- 2. DENIED: an administrator may not be suspended or removed'
# ===========================================================================
say '    (needs LANE_M_ADMIN_VICTIM_UUID, a second disposable ADMIN)'
if [ -n "${LANE_M_ADMIN_VICTIM_UUID:-}" ]; then
    CODE=$(post "$LANE_M_ADMIN_TOKEN" "/api/person/suspend/$LANE_M_ADMIN_VICTIM_UUID")
    [ "$CODE" = "403" ] && pass "suspending an owner is refused 403" || fail "answered $CODE, expected 403"
else
    skip "no disposable ADMIN account supplied"
fi

# ===========================================================================
say '--- 3. WRONG COMPANY: another tenant cannot touch this person'
# ===========================================================================
for VERB in suspend reactivate sign-out; do
    CODE=$(post "$LANE_M_OTHER_TOKEN" "/api/person/$VERB/$LANE_M_VICTIM_UUID")
    case "$CODE" in
        403|404) pass "$VERB from another tenant is refused ($CODE)" ;;
        *)       fail "$VERB from another tenant answered $CODE - CROSS-TENANT HOLE" ;;
    esac
done
# THE CONTROL, same shape: the SAME verb with the RIGHT tenant's token must
# succeed. Without it, three 403s could mean the route is simply broken.
CODE=$(post "$LANE_M_ADMIN_TOKEN" "/api/person/sign-out/$LANE_M_VICTIM_UUID")
[ "$CODE" = "200" ] && pass "control: the owning tenant's token still works (200)" \
                    || fail "control failed ($CODE) - the 403s above prove nothing"

# ===========================================================================
say '--- 4. TRANSFER: the whole point, and it does not exist yet'
# ===========================================================================
BEFORE_SITE=$(sqlv "SELECT site_uuid FROM mycountrymobile_db.users WHERE uuid='$LANE_M_VICTIM_UUID';")
post "$LANE_M_ADMIN_TOKEN" "/api/user/update/$LANE_M_VICTIM_UUID" \
     "{\"site_uuid\":\"$LANE_M_SITE_B\",\"first_name\":\"Lane\",\"last_name\":\"M\"}" >/dev/null
AFTER_SITE=$(sqlv "SELECT site_uuid FROM mycountrymobile_db.users WHERE uuid='$LANE_M_VICTIM_UUID';")
if [ "$AFTER_SITE" = "$LANE_M_SITE_B" ]; then
    pass "update now moves the office (the server was patched)"
    # And then the part that matters: the other two rows must agree.
    NSITE=$(sqlv "SELECT GROUP_CONCAT(DISTINCT site_uuid) FROM mycountrymobile_db.did_numbers WHERE user_uuid='$LANE_M_VICTIM_UUID' AND deleted_at IS NULL;")
    [ "$NSITE" = "$LANE_M_SITE_B" ] && pass "their number's office moved too" \
        || fail "HALF-MOVED: the person is at $LANE_M_SITE_B, the number is at '$NSITE'"
    DSITE=$(sqlv "SELECT GROUP_CONCAT(DISTINCT site_uuid) FROM mycountrymobile_db.sip_devices WHERE company_uuid='$LANE_M_COMPANY_UUID';")
    say "    desk phones are at '$DSITE' - a handset does not fly; confirm by hand"
else
    # The expected result TODAY, and the one this lane proved by reading the
    # controller: the field is dropped in silence.
    fail "site_uuid was ignored: still '$BEFORE_SITE'. update/:uuid does not read it."
    # THE CONTROL, same request, same shape: a field update DOES read makes it
    # through, so the zero above is about site_uuid and not about the request.
    NAME=$(sqlv "SELECT first_name FROM mycountrymobile_db.users WHERE uuid='$LANE_M_VICTIM_UUID';")
    [ "$NAME" = "Lane" ] && pass "control: first_name in the same body DID save" \
                         || skip "control failed - the whole request was rejected, prove nothing"
fi

# ===========================================================================
say '--- 5. REMOVE: the blanket update, and what it destroys'
# ===========================================================================
# THIS IS THE DESTRUCTIVE ONE. It proves the finding at UserController.js:818:
# the blanket DIDNumber.update nulls forward_call_actions on the person's own
# numbers BEFORE the removalRouting loop selects "forward_call_actions IS NOT
# NULL", so the loop that was written to protect routing cannot see them.
ROUTING_BEFORE=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.did_numbers WHERE user_uuid='$LANE_M_VICTIM_UUID' AND forward_call_actions IS NOT NULL;")
if [ "$ROUTING_BEFORE" -lt 1 ]; then
    skip "the disposable person holds no number with routing - this proves nothing; give them one"
else
    curl -s -o /dev/null -X DELETE "$API/api/user/delete/$LANE_M_VICTIM_UUID" \
        -H "Authorization: Bearer $LANE_M_ADMIN_TOKEN"
    KEPT=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.did_numbers WHERE did_number IN (SELECT did_number FROM mycountrymobile_db.did_numbers WHERE user_uuid IS NULL) AND forward_call_actions IS NOT NULL;")
    say "    numbers still holding routing after the removal: $KEPT (was $ROUTING_BEFORE on this person)"
    [ "$KEPT" -ge "$ROUTING_BEFORE" ] \
        && pass "their number kept its hours, greeting and destination" \
        || fail "CONFIRMED: removing them blanked their number's routing. 35 of 47 live numbers carry a user_uuid."
fi

# ===========================================================================
say '--- 6. RESTORE: inside the window, and after it'
# ===========================================================================
CODE=$(post "$LANE_M_ADMIN_TOKEN" "/api/user/restore/$LANE_M_VICTIM_UUID")
[ "$CODE" = "200" ] && pass "restored inside 72 hours" || fail "restore answered $CODE"
ROUTING_AFTER=$(sqlv "SELECT COUNT(*) FROM mycountrymobile_db.did_numbers WHERE user_uuid='$LANE_M_VICTIM_UUID' AND forward_call_actions IS NOT NULL;")
[ "${ROUTING_BEFORE:-0}" -gt 0 ] && [ "$ROUTING_AFTER" -eq 0 ] \
    && say "    NOTE, and it is by design: restore does NOT put routing back. DeletedUserService says so in its own comment. The admin has to rebuild it." \
    || true

say ''
say "people-lifecycle unfired suite: $PASS passed, $FAIL failed, $SKIP skipped"
[ "$FAIL" -eq 0 ] || exit 1
