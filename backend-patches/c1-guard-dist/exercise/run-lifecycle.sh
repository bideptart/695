#!/usr/bin/env bash
# Exercise every apply-*.sh through its whole life, on byte-identical replicas
# of the real live bytes in ../live-bytes.
#
#   1 dry run     the file must not move, and NOTHING may appear under the tree
#   2 apply       the file must move, carry the marker, and parse
#   3 re-apply    idempotent: the same md5 as after step 2, nothing written
#   4 rollback    two-phase, back to the ORIGINAL live md5, exactly
#   5 foreign     a deliberately altered tree must be REFUSED (exit 3) and
#                 must not move
#
# No exit code is read through a pipe. Every command redirects to a log and
# `$?` is taken from the command itself. Nothing here touches 104.194.8.181.
#
# Usage: bash run-lifecycle.sh [work-dir]

set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$(cd "$HERE/.." && pwd)"
LIVE="$PKG/live-bytes"
WORK="${1:-$HERE/.work}"
LOGS="$WORK/logs"

rm -rf "$WORK"
mkdir -p "$WORK" "$LOGS"

# The live API is CommonJS; this repository is "type":"module". Without this,
# every dist file loaded from under $WORK dies with "exports is not defined".
printf '{ "type": "commonjs" }\n' > "$WORK/package.json"

PASS=0
FAIL=0
note() { printf '%s\n' "$*"; }
check() {
    if [ "$2" = "$3" ]; then printf '    PASS  %-46s %s\n' "$1" "$3"; PASS=$((PASS + 1));
    else printf '    FAIL  %-46s expected %s, got %s\n' "$1" "$2" "$3"; FAIL=$((FAIL + 1)); fi
}
md5() { md5sum "$1" | cut -d' ' -f1; }
# A fingerprint of the WHOLE tree, so "the dry run wrote nothing" means the
# tree, not just the one file it edits.
treeprint() { ( cd "$1" && find . -type f | sort | xargs md5sum 2>/dev/null | md5sum | cut -d' ' -f1 ); }

one() { # one <apply-script> <live-subdir> <target-rel> <foreign-find> <foreign-replace> [prereqs] [label]
    local script="$1" svc="$2" target="$3" ffind="$4" frepl="$5" prereqs="${6:-}" label="${7:-}"
    local name; name="${label:-$(basename "$script" .sh)}"
    local root="$WORK/$name/root"
    local file="$root/$target"
    local log="$LOGS/$name"

    note ""
    note "==========================================================================="
    note "  $name"
    note "  target: $target   (replica of live-bytes/$svc)"
    [ -n "$prereqs" ] && note "  chained on: $prereqs"
    note "==========================================================================="

    mkdir -p "$root"
    cp -a "$LIVE/$svc/." "$root/"

    # An edit that stacks on another one is exercised on the stack, never on a
    # bare file. Its require_md5 pin refuses a bare file, and that refusal is
    # checked separately below.
    local p
    for p in $prereqs; do
        bash "$PKG/$p" --apply --root "$root" > "$log.0-prereq-$p.log" 2>&1
        check "prerequisite $p applied" "0" "$?"
    done

    local original="absent"; [ -f "$file" ] && original="$(md5 "$file")"
    local tree_before; tree_before="$(treeprint "$root")"
    note "    original live md5 : $original"

    bash "$script" --root "$root" > "$log.1-dryrun.log" 2>&1
    local rc1=$?
    local after_dry="absent"; [ -f "$file" ] && after_dry="$(md5 "$file")"
    note "  [1] dry run       exit $rc1"
    check "dry run exit code is 0" "0" "$rc1"
    check "dry run left the file alone" "$original" "$after_dry"
    check "dry run wrote nothing anywhere in the tree" "$tree_before" "$(treeprint "$root")"

    bash "$script" --apply --root "$root" > "$log.2-apply.log" 2>&1
    local rc2=$?
    local applied="absent"; [ -f "$file" ] && applied="$(md5 "$file")"
    note "  [2] apply         exit $rc2   md5 now $applied"
    check "apply exit code is 0" "0" "$rc2"
    if [ "$original" = "absent" ]; then
        check "the new file now exists" "present" "$([ -f "$file" ] && echo present || echo absent)"
    elif [ "$applied" = "$original" ]; then
        printf '    FAIL  %-46s the file did not change\n' "apply changed the bytes"; FAIL=$((FAIL + 1))
    else
        printf '    PASS  %-46s %s -> %s\n' "apply changed the bytes" "$original" "$applied"; PASS=$((PASS + 1))
    fi
    node --check "$file" > "$log.2-nodecheck.log" 2>&1
    check "node --check on the applied file" "0" "$?"
    grep -q "$(grep -m1 '^MARKER=' "$script" | cut -d'"' -f2)" "$file"
    check "the applied file carries the marker" "0" "$?"

    bash "$script" --apply --root "$root" > "$log.3-reapply.log" 2>&1
    local rc3=$?
    local again; again="$(md5 "$file")"
    note "  [3] re-apply      exit $rc3   md5 now $again"
    check "re-apply exit code is 0" "0" "$rc3"
    check "re-apply moved no bytes" "$applied" "$again"
    grep -q "ALREADY APPLIED" "$log.3-reapply.log"
    check "re-apply said ALREADY APPLIED" "0" "$?"

    bash "$script" --rollback --root "$root" > "$log.4-rollback.log" 2>&1
    local rc4=$?
    local back="absent"; [ -f "$file" ] && back="$(md5 "$file")"
    note "  [4] rollback      exit $rc4   md5 now $back"
    check "rollback exit code is 0" "0" "$rc4"
    check "rollback restored the original live md5" "$original" "$back"
    grep -q "PHASE 1" "$log.4-rollback.log"
    check "rollback verified before it touched anything" "0" "$?"

    # --- 5 foreign tree ----------------------------------------------------
    local froot="$WORK/$name/foreign"
    local ffile="$froot/$target"
    mkdir -p "$froot"
    cp -a "$LIVE/$svc/." "$froot/"
    for p in $prereqs; do
        bash "$PKG/$p" --apply --root "$froot" > "$log.5-prereq-$p.log" 2>&1
    done
    if [ "$original" = "absent" ]; then
        mkdir -p "$(dirname "$ffile")"
        printf '%s\n' "/* not ours */ module.exports = {};" > "$ffile"
    else
        python3 "$HERE/alter.py" "$ffile" "$ffind" "$frepl" > "$log.5-setup.log" 2>&1
        if [ $? -ne 0 ]; then
            printf '    FAIL  %-46s could not build the altered copy\n' "foreign-tree setup"; FAIL=$((FAIL + 1)); return
        fi
    fi
    local fbefore; fbefore="$(md5 "$ffile")"
    bash "$script" --apply --root "$froot" > "$log.5-foreign.log" 2>&1
    local rc5=$?
    note "  [5] foreign tree  exit $rc5"
    check "foreign tree refused with exit 3" "3" "$rc5"
    check "foreign tree untouched" "$fbefore" "$(md5 "$ffile")"
}

note "live-bytes, as read from 104.194.8.181 (mcm-api-new) on 21 Sep 2026:"
( cd "$LIVE" && find . -type f -name '*.js' | sort | xargs md5sum | sed 's/^/    /' )

D="default-api/dist"

one "$PKG/apply-workday-permission-keys.sh" "$D" "constants/workdayPermissions.js" \
    'exports.DUTY_POLICY_SECTION = "duty_policy";' 'exports.DUTY_POLICY_SECTION = "not_this_file";'

one "$PKG/apply-queue-duty-scope-service.sh" "$D" "services/QueueDutyScopeService.js" '' ''

one "$PKG/apply-workday-permission-guard.sh" "$D" "middlewares/WorkdayPermissionGuard.js" \
    'const RequireWorkdayPermission = (key, options = {}) => {' 'const RequireWorkdayPermission = (key) => {'

one "$PKG/apply-call-queue-duty-route.sh" "$D" "routers/callQueueRoute.js" \
    'othersKey: "duty.others" })' 'othersKey: "duty.elsewhere" })'

one "$PKG/apply-admin-office-scope.sh" "$D" "helpers/adminScope.js" \
    '    "person.reactivate",' '    "person.reanimate",'

one "$PKG/apply-audit-record-rejections.sh" "$D" "middlewares/AuditTrail.js" \
    'exports.NUMBER_RELEASE_RULES = [' 'exports.NUMBER_LETGO_RULES = ['

one "$PKG/apply-auth-monitor-claims.sh" "$D" "controllers/AuthController.js" \
    'verifySocketToken(request, response) {' 'verifySocketTokenRenamed(request, response) {'

one "$PKG/apply-auth-logout-self-only.sh" "$D" "controllers/AuthController.js" \
    '/*MCM_LOGOUT_PRIVILEGE_GATE_V1*/' '/*SOMEBODY_ELSES_GATE*/'

one "$PKG/apply-socket-monitor-scope.sh" "socket-api/dist" "src/index.js" \
    'static async ensureVerifiedUser(socket) {' 'static async ensureVerifiedPerson(socket) {'

one "$PKG/apply-esl-monitor-reach.sh" "esl-manager/lib" "index.js" \
    'const varValue=function(raw){' 'const varVal=function(raw){'

# N-1: D-1's provenance and the admin-scope route's rules. The foreign-tree
# alteration has to break an anchor THIS edit reads, not one e05 reads.
one "$PKG/apply-admin-scope-provenance.sh" "$D" "helpers/adminScope.js" \
    'exports.decideScopeChange = decideScopeChange;' 'exports.decideScopeChanged = decideScopeChanged;'

one "$PKG/apply-admin-scope-route-rules.sh" "$D" "services/AdminScopeService.js" \
    'const decision = (0, adminScope_1.decideScopeChange)({' 'const decision = (0, adminScope_1.decideScopeChanged)({'

# The call-report routes. Altering the report-mode constant is the right
# foreign marker: an edit that added the guard without it would start refusing.
one "$PKG/apply-tenant-report-permission.sh" "$D" "routers/tenantRoute.js" \
    'const mcmShadow = { mode: "report" };' 'const mcmShadow = { mode: "enforce" };'

# --------------------------------------------------------------------------
# The hang-up pair. Socket-api's half runs against live-bytes/20260921-1403,
# the bytes that were actually running on 181 when this lane read them -
# another lane patched both bundles at 14:03 on 21 Sep - and each one is
# CHAINED on its predecessor, so the lifecycle exercises the stack the ORDER
# actually deploys. The foreign-tree alteration has to break an anchor THIS
# edit reads.
L="20260921-1403"

# esl-manager's half moved off that base on 23 Sep 2026, CA-Q6: e15 dropped
# its removeCallToConf edit (section 7's confMemberControl already gates it)
# and gained POSITIVE-CONTROL anchors that REFUSE unless section 7's gate is
# on the bundle. The 21 Sep 14:03 bytes predate that gate, so e15 (and e17,
# chained on it) can only be exercised for real against live-bytes/
# 20260923-0856, a copy of 3b77824f70499e575aaccdf566b028fd (181, 23 Sep
# 08:56:44, the codex/multileg-controls deploy). See
# backend-patches/c1-guard-dist/edits/e15_esl_hangup_tenant.py.
LESL="20260923-0856"

one "$PKG/apply-socket-hangup-identity.sh" "$L/socket-api/dist" "src/index.js" \
    'static async ensureVerifiedUser(socket) {' 'static async ensureVerifiedPerson(socket) {' \
    "apply-socket-monitor-scope.sh"

one "$PKG/apply-esl-hangup-tenant.sh" "$LESL/esl-manager/lib" "index.js" \
    'static async hangupUuid(e){' 'static async hangupUuidRenamed(e){' \
    "apply-esl-monitor-reach.sh"

# --------------------------------------------------------------------------
# The call-control pair. The same stack again, one link further on: e16 chains
# on e14 and e17 chains on e15, so the lifecycle exercises the four-deep stack
# the ORDER actually deploys. The foreign-tree alteration has to break an
# anchor THIS edit reads, not one its predecessor reads.

one "$PKG/apply-socket-callctl-identity.sh" "$L/socket-api/dist" "src/index.js" \
    'delete data.bLegUuid;' 'delete data.bLegUuidRenamed;' \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh"

one "$PKG/apply-esl-callctl-tenant.sh" "$LESL/esl-manager/lib" "index.js" \
    'static async seperateCall(e){' 'static async seperateCallRenamed(e){' \
    "apply-esl-monitor-reach.sh apply-esl-hangup-tenant.sh"

# --------------------------------------------------------------------------
# The transcript pair, one link further on again: e18 chains on e16 and e19 on
# e17, so this exercises the five-deep stack. And the internal-route pair,
# which is default-api's sender followed by socket-api's requirer.

one "$PKG/apply-socket-transcript-identity.sh" "$L/socket-api/dist" "src/index.js" \
    'NatsController_1.NatsController.eslTranscriptEvents(data);' \
    'NatsController_1.NatsController.eslTranscriptEventsRenamed(data);' \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh"

# e19 is exercised as a full lifecycle again. CA-Q9, 23 Sep 2026, DECIDED:
# e19's Row 9 (OLD_CONFMEM, "our tenant proof in front of the other lane's
# member decision") is retired - the same rule CA-Q6 already applied to e15's
# removeCallToConf edit - because section 7's own confMemberControl gate
# genuinely refuses on today's bytes. e19 re-cut to prove that gate is present
# (three positive-control anchors) instead of duplicating it, so it applies
# cleanly on the SAME 20260923-0856 base e15/e17 already moved to. See the
# board (CA-Q9) and the edit's own docstring.
E19_APPLIED="yes"

one "$PKG/apply-esl-transcript-tenant.sh" "$LESL/esl-manager/lib" "index.js" \
    'static async stopTrans(e){' 'static async stopTransRenamed(e){' \
    "apply-esl-monitor-reach.sh apply-esl-hangup-tenant.sh apply-esl-callctl-tenant.sh"

one "$PKG/apply-default-socket-internal-sender.sh" "$L/default-api/dist" "services/SocketApiService.js" \
    'const response = yield breaker.fire(config);' \
    'const response = yield breakerRenamed.fire(config);' \
    ""

# e31 (24 Sep 2026): the in-call audit hop. Inserted between e18 and e21 -
# e21's own prereqs below now include it.
one "$PKG/apply-socket-incall-audit.sh" "$L/socket-api/dist" "src/index.js" \
    'NatsController_1.NatsController.eslPublishConfernceEvents(data);' \
    'NatsController_1.NatsController.eslPublishConfernceEventsRenamed(data);' \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh apply-socket-transcript-identity.sh"

one "$PKG/apply-socket-internal-call-auth.sh" "$L/socket-api/dist" "src/index.js" \
    'req === null || req === void 0 ? void 0 : req.hostname;' \
    'req === null || req === void 0 ? void 0 : req.hostnameRenamed;' \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh apply-socket-transcript-identity.sh apply-socket-incall-audit.sh"

# --------------------------------------------------------------------------
# The internal-secret pair, two links further on again: e22 deletes the secret
# literal compiled into socket-api's own bundle and e23 stops that same string
# being a bare socket login. The foreign-tree alteration has to break an anchor
# THIS edit reads, not one its predecessor reads.
#
# NOTE on the md5 pins. The replicas under live-bytes carry a 259-byte
# PLACEHOLDER where the live secret was - see
# docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md - so their md5s are not
# the live ones. The pins still name the REAL live bytes, which is what these
# patchers run against on 181; mcmsplice.py recognises a redacted replica and
# reports the pin instead of enforcing it. From e22 onwards the two trees
# CONVERGE, because the literal is gone from both, so e23's pin is enforced
# here exactly as it will be on 181.

SOCKET_CHAIN="apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh apply-socket-transcript-identity.sh apply-socket-incall-audit.sh apply-socket-internal-call-auth.sh"

one "$PKG/apply-socket-internal-secret-source.sh" "$L/socket-api/dist" "src/index.js" \
    'dotenv_1.default.config();' 'dotenv_1.default.configRenamed();' \
    "$SOCKET_CHAIN"

one "$PKG/apply-socket-transcribe-login.sh" "$L/socket-api/dist" "src/index.js" \
    'mcmSameInternalSecret: mcmSameInternalSecret,' 'mcmSameInternalSecretGone: mcmSameInternalSecret,' \
    "$SOCKET_CHAIN apply-socket-internal-secret-source.sh"

# --------------------------------------------------------------------------
# The final re-audit round, 22 Sep 2026. Three more links on the same chain -
# the relay allowlist (D-R3a, D-R4), the fail-closed credential test (D-R3b)
# and the removal of the socket login (D-R5) - and the two LOGGER patches,
# which are different services and chain on nothing.
SOCKET_CHAIN_23="$SOCKET_CHAIN apply-socket-internal-secret-source.sh apply-socket-transcribe-login.sh"

one "$PKG/apply-socket-relay-field-allowlist.sh" "$L/socket-api/dist" "src/index.js" \
    'delete data.endpoint_override;' 'delete data.endpoint_overrideRenamed;' \
    "$SOCKET_CHAIN_23"

one "$PKG/apply-socket-internal-gate-fail-closed.sh" "$L/socket-api/dist" "src/index.js" \
    "const ok = peer.ok && cred.ok;" "const okRenamed = peer.ok && cred.ok;" \
    "$SOCKET_CHAIN_23 apply-socket-relay-field-allowlist.sh"

one "$PKG/apply-socket-transcribe-login-removed.sh" "$L/socket-api/dist" "src/index.js" \
    'const t = mcmInternalTokenOk(token);' 'const t = mcmInternalTokenOkGone(token);' \
    "$SOCKET_CHAIN_23 apply-socket-relay-field-allowlist.sh apply-socket-internal-gate-fail-closed.sh"

# The two D-R2 logger patches. Read off 181 at 00:00 on 22 Sep, md5s matching
# the live files exactly. Neither chains on anything.
G="20260922-0000"

one "$PKG/apply-chat-config-log-redaction.sh" "$G/chat-api/dist" "src/index.js" \
    'MainApiService.callMainApi = async (endpoint, method' \
    'MainApiService.callMainApiRenamed = async (endpoint, method' ''

one "$PKG/apply-default-alert-error-redaction.sh" "$G/default-api/dist" "services/SecurityAlertApiService.js" \
    'static extractResult(response) {' 'static extractResultRenamed(response) {' ''

# The two ACCEPTERS of that same credential, read off 181 at 21:00 on 21 Sep.
# Neither chains on anything: they are separate services and separate files.
A="20260921-2100"

one "$PKG/apply-default-private-call-dual-secret.sh" "$A/default-api/dist" "middlewares/PrivateCallAuth.js" \
    'const sameSecret = (expected, given) => {' 'const sameSecretGone = (expected, given) => {' ''

one "$PKG/apply-tenant-private-call-dual-secret.sh" "$A/tenant-api/dist" "middlewares/PrivateCallAuth.js" \
    'exports.PrivateCallAuth = void 0;' 'exports.PrivateCallAuthGone = void 0;' ''

note ""
note "==========================================================================="
note "  the chain pin: a well-anchored file on an UNTESTED base must REFUSE"
note "==========================================================================="
# A bare bundle - no e09/e10 - is already caught by the anchors. The pin exists
# for the harder case: every anchor matches, but a third patch nobody tested is
# also on the file. A trailing comment breaks no anchor and moves the md5.
chainpin() { # chainpin <script> <live-subdir> <target-rel> <prereq...>
    local script="$1" svc="$2" target="$3" prereq="$4" p
    local name; name="$(basename "$script" .sh)"
    local croot="$WORK/$name/chainpin"
    mkdir -p "$croot"
    cp -a "$LIVE/$svc/." "$croot/"
    for p in $prereq; do bash "$PKG/$p" --apply --root "$croot" > "$LOGS/$name.6-prereq-$p.log" 2>&1; done
    printf '/*a third patch nobody tested*/' >> "$croot/$target"
    local before; before="$(md5 "$croot/$target")"
    bash "$script" --apply --root "$croot" > "$LOGS/$name.6-chainpin.log" 2>&1
    check "$name refused an untested base" "3" "$?"
    grep -q "CHAIN\|expects the target to be on one of these md5s" "$LOGS/$name.6-chainpin.log"
    check "  and said so: the chain pin, not the anchors" "0" "$?"
    check "  and not one byte was written" "$before" "$(md5 "$croot/$target")"

    # CONTROL: the same tree WITHOUT the third patch must be accepted, or the
    # exit 3 above would only mean "this patcher refuses everything".
    local kroot="$WORK/$name/chainpin-control"
    mkdir -p "$kroot"
    cp -a "$LIVE/$svc/." "$kroot/"
    for p in $prereq; do bash "$PKG/$p" --apply --root "$kroot" > "$LOGS/$name.6-control-prereq-$p.log" 2>&1; done
    bash "$script" --apply --root "$kroot" > "$LOGS/$name.6-control.log" 2>&1
    check "  CONTROL: the same tree on the pinned base is accepted" "0" "$?"
}
chainpin "$PKG/apply-socket-hangup-identity.sh" "$L/socket-api/dist" "src/index.js" "apply-socket-monitor-scope.sh"
chainpin "$PKG/apply-esl-hangup-tenant.sh" "$LESL/esl-manager/lib" "index.js" "apply-esl-monitor-reach.sh"
chainpin "$PKG/apply-socket-callctl-identity.sh" "$L/socket-api/dist" "src/index.js" \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh"
chainpin "$PKG/apply-esl-callctl-tenant.sh" "$LESL/esl-manager/lib" "index.js" \
    "apply-esl-monitor-reach.sh apply-esl-hangup-tenant.sh"
chainpin "$PKG/apply-socket-transcript-identity.sh" "$L/socket-api/dist" "src/index.js" \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh"
chainpin "$PKG/apply-esl-transcript-tenant.sh" "$LESL/esl-manager/lib" "index.js" \
    "apply-esl-monitor-reach.sh apply-esl-hangup-tenant.sh apply-esl-callctl-tenant.sh"
chainpin "$PKG/apply-socket-incall-audit.sh" "$L/socket-api/dist" "src/index.js" \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh apply-socket-transcript-identity.sh"
chainpin "$PKG/apply-socket-internal-call-auth.sh" "$L/socket-api/dist" "src/index.js" \
    "apply-socket-monitor-scope.sh apply-socket-hangup-identity.sh apply-socket-callctl-identity.sh apply-socket-transcript-identity.sh apply-socket-incall-audit.sh"
# e23's pin is enforced on the replica because the trees converge at e22. e22's
# own pin names the live bytes and is REPORTED here, not enforced, so it is not
# chainpin-tested against the redacted replica - that would be testing the
# relaxation, not the pin.
chainpin "$PKG/apply-socket-transcribe-login.sh" "$L/socket-api/dist" "src/index.js" \
    "$SOCKET_CHAIN apply-socket-internal-secret-source.sh"
chainpin "$PKG/apply-socket-relay-field-allowlist.sh" "$L/socket-api/dist" "src/index.js" \
    "$SOCKET_CHAIN_23"
chainpin "$PKG/apply-socket-internal-gate-fail-closed.sh" "$L/socket-api/dist" "src/index.js" \
    "$SOCKET_CHAIN_23 apply-socket-relay-field-allowlist.sh"
chainpin "$PKG/apply-socket-transcribe-login-removed.sh" "$L/socket-api/dist" "src/index.js" \
    "$SOCKET_CHAIN_23 apply-socket-relay-field-allowlist.sh apply-socket-internal-gate-fail-closed.sh"
chainpin "$PKG/apply-chat-config-log-redaction.sh" "$G/chat-api/dist" "src/index.js" ""
chainpin "$PKG/apply-default-alert-error-redaction.sh" "$G/default-api/dist" "services/SecurityAlertApiService.js" ""
chainpin "$PKG/apply-default-private-call-dual-secret.sh" "$A/default-api/dist" "middlewares/PrivateCallAuth.js" ""
chainpin "$PKG/apply-tenant-private-call-dual-secret.sh" "$A/tenant-api/dist" "middlewares/PrivateCallAuth.js" ""

note ""
note "==========================================================================="
note "  e09 and e10 on TODAY'S bytes, and on a base neither was written for"
note "==========================================================================="
# Both bundles were rewritten on 181 on 21 Sep at 14:03 by a session that is not
# this one. Until RC2 phase 3 these two edits were anchor-only, so they would
# have applied to those bytes without anyone having read them. They now name
# both bases in `require_md5`, and both are exercised through the whole
# lifecycle here rather than only as somebody else's prerequisite.
one "$PKG/apply-socket-monitor-scope.sh" "$L/socket-api/dist" "src/index.js" \
    'static async ensureVerifiedUser(socket) {' 'static async ensureVerifiedPerson(socket) {' \
    "" "apply-socket-monitor-scope-1403"

one "$PKG/apply-esl-monitor-reach.sh" "$L/esl-manager/lib" "index.js" \
    'const varValue=function(raw){' 'const varVal=function(raw){' \
    "" "apply-esl-monitor-reach-1403"

basepin() { # basepin <apply-script> <live-subdir> <target-rel>
    local script="$1" svc="$2" target="$3"
    local name; name="$(basename "$script" .sh)"
    local broot="$WORK/$name/basepin"
    mkdir -p "$broot"
    cp -a "$LIVE/$svc/." "$broot/"
    # A trailing comment breaks no anchor and moves the md5 - exactly the case
    # anchors alone cannot see.
    printf '\n/*a third patch nobody tested*/\n' >> "$broot/$target"
    local before; before="$(md5 "$broot/$target")"
    bash "$script" --apply --root "$broot" > "$LOGS/$name.7-basepin.log" 2>&1
    check "$name refused an unread base" "3" "$?"
    grep -q "expects the target to be on one of these md5s" "$LOGS/$name.7-basepin.log"
    check "  and said so: the base pin, not the anchors" "0" "$?"
    check "  and not one byte was written" "$before" "$(md5 "$broot/$target")"
}
basepin "$PKG/apply-socket-monitor-scope.sh" "$L/socket-api/dist" "src/index.js"
basepin "$PKG/apply-esl-monitor-reach.sh" "$L/esl-manager/lib" "index.js"

note ""
note "==========================================================================="
note "  the guard-key gate: an unknown key must REFUSE, not deploy an outage"
note "==========================================================================="
KROOT="$WORK/keygate/root"
mkdir -p "$KROOT"
cp -a "$LIVE/$D/." "$KROOT/"
python3 "$HERE/alter.py" "$KROOT/constants/workdayPermissions.js" '    "duty.others",' '    "duty.otherz",' \
    > "$LOGS/keygate.setup.log" 2>&1
check "removed duty.others from the replica's constants" "0" "$?"
bash "$PKG/apply-call-queue-duty-route.sh" --apply --root "$KROOT" > "$LOGS/keygate.log" 2>&1
check "the router patch REFUSED a box that does not know its key" "3" "$?"
grep -q "MODULE LOAD" "$LOGS/keygate.log"
check "  and said why: RequireWorkdayPermission throws at module load" "0" "$?"
check "  and the router was not edited" "e409dee03a3ed6bf5bbe3fd772c090f4" "$(md5 "$KROOT/routers/callQueueRoute.js")"

note ""
note "==========================================================================="
note "  modules load, require paths resolve, imported symbols exist"
note "==========================================================================="
node "$HERE/module-load-and-symbols.cjs" "$WORK" > "$LOGS/modules.log" 2>&1
MRC=$?
sed 's/^/  /' "$LOGS/modules.log"
check "module-load and symbol checks all passed" "0" "$MRC"

note ""
note "==========================================================================="
note "  behaviour of the patched bytes (not merely that they parse)"
note "==========================================================================="
node "$HERE/verify-patched-behaviour.cjs" "$WORK" > "$LOGS/behaviour.log" 2>&1
BRC=$?
sed 's/^/  /' "$LOGS/behaviour.log"
check "behaviour checks all passed" "0" "$BRC"

note ""
note "==========================================================================="
note "  the switch half: allowed/denied pairs through the real patched bytes,"
note "  the socket-api payload end to end, and a mutant that must be detected"
note "==========================================================================="
node "$HERE/verify-esl-monitor-reach.cjs" "$WORK" > "$LOGS/esl-reach.log" 2>&1
ERC=$?
sed 's/^/  /' "$LOGS/esl-reach.log"
check "esl-manager reach checks all passed" "0" "$ERC"

note ""
note "==========================================================================="
note "  the hang-up pair: who may end whose call, through the real patched bytes,"
note "  the socket-api payload end to end, and three mutants that must be caught"
note "==========================================================================="
node "$HERE/verify-hangup-tenant.cjs" "$WORK" > "$LOGS/hangup.log" 2>&1
HRC=$?
sed 's/^/  /' "$LOGS/hangup.log"
check "hang-up authorization checks all passed" "0" "$HRC"

note ""
note "==========================================================================="
note "  call control: who may transfer, separate, merge, park or conference whose"
note "  call - asserted on the COMMANDS ISSUED, with a generative sweep and six"
note "  mutants that must be caught"
note "==========================================================================="
node "$HERE/verify-callctl-tenant.cjs" "$WORK" > "$LOGS/callctl.log" 2>&1
CRC=$?
sed 's/^/  /' "$LOGS/callctl.log"
check "call-control authorization checks all passed" "0" "$CRC"

note ""
note "==========================================================================="
note "  the transcript loop, the queue cache and the internal HTTP routes -"
note "  asserted on the COMMANDS ISSUED, with a generative sweep over every"
note "  payload key and six mutants that must be caught"
note "==========================================================================="
if [ "$E19_APPLIED" != "yes" ]; then
    note "  FAIL: e19 was not applied above, so there is no patched bundle to run"
    note "  these checks against."
    FAIL=$((FAIL + 1))
else
    node "$HERE/verify-transcript-tenant.cjs" "$WORK" > "$LOGS/transcript.log" 2>&1
    TRC=$?
    sed 's/^/  /' "$LOGS/transcript.log"
    check "transcript / queue / internal-route checks all passed" "0" "$TRC"
fi

note ""
note "==========================================================================="
note "  e31 in-call audit: the action-name map lifted from the real patched"
note "  bytes, and record-control's shape checks and S3a pause-first ordering"
note "  driven with a stubbed SocketController/NatsController - built fresh"
note "  from live-bytes/20260921-1403 through the chain up to and including e31,"
note "  independent of \$WORK above."
note "==========================================================================="
node "$HERE/verify-incall-audit.cjs" "$WORK/.incall-audit" > "$LOGS/incall-audit.log" 2>&1
IAC=$?
sed 's/^/  /' "$LOGS/incall-audit.log"
check "in-call audit checks all passed" "0" "$IAC"

note ""
note "==========================================================================="
note "  the internal service secret: the compiled-in literal is gone, the"
note "  credential is no longer a bare socket login, and two values are accepted"
note "  so it can be rotated one holder at a time. A DUMMY secret throughout."
note "==========================================================================="
node "$HERE/verify-internal-secret.cjs" "$WORK" > "$LOGS/internal-secret.log" 2>&1
SRC=$?
sed 's/^/  /' "$LOGS/internal-secret.log"
check "internal-secret checks all passed" "0" "$SRC"

note ""
note "==========================================================================="
note "  D-R3(a) and D-R4: the two internal relay routes build their NATS payload"
note "  from an ALLOWLIST. A forged {tenant_proof, domain} reaches nothing, the"
note "  one real caller's shape still works, and three mutants must be caught"
note "==========================================================================="
node "$HERE/verify-relay-allowlist.cjs" \
    "$WORK/apply-socket-transcribe-login-removed/chainpin-control/src/index.js" > "$LOGS/relay-allowlist.log" 2>&1
RLC=$?
sed 's/^/  /' "$LOGS/relay-allowlist.log"
check "relay allowlist checks all passed" "0" "$RLC"

note ""
note "==========================================================================="
note "  D-R3(b): the internal HTTP gate fails CLOSED with no secret, the peer"
note "  address alone never grants, the rotation's second value is accepted,"
note "  and three mutants must be caught"
note "==========================================================================="
node "$HERE/verify-internal-gate-fail-closed.cjs" \
    "$WORK/apply-socket-transcribe-login-removed/chainpin-control/src/index.js" > "$LOGS/gate-fail-closed.log" 2>&1
GFC=$?
sed 's/^/  /' "$LOGS/gate-fail-closed.log"
check "fail-closed gate checks all passed" "0" "$GFC"

note ""
note "==========================================================================="
note "  D-R2: the two statements that printed the internal credential into"
note "  world-readable pm2 logs. A PLANTED test value, and the control is the"
note "  same harness finding it in the UNPATCHED bytes"
note "==========================================================================="
node "$HERE/verify-credential-not-logged.cjs" \
    "$WORK/apply-chat-config-log-redaction/chainpin-control/src/index.js" \
    "$LIVE/$G/chat-api/dist/src/index.js" \
    "$WORK/apply-default-alert-error-redaction/chainpin-control/services/SecurityAlertApiService.js" \
    "$LIVE/$G/default-api/dist/services/SecurityAlertApiService.js" > "$LOGS/not-logged.log" 2>&1
NLC=$?
sed 's/^/  /' "$LOGS/not-logged.log"
check "credential-not-logged checks all passed" "0" "$NLC"

note ""
note "==========================================================================="
note "  checks passed: $PASS    checks failed: $FAIL"
note "  logs: $LOGS"
note "==========================================================================="
[ "$FAIL" -eq 0 ]
exit $?
