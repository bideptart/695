#!/usr/bin/env python3
"""C6b - the three UserController writers C6 left `unaudited`, closed.

WHERE THIS SITS IN THE CHAIN

`dist/controllers/UserController.js`, md5 b346ec0601c72e79bf94fdd17a98aa4d on
181 (read 21 Sep 2026, file mtime 2026-09-18 13:37:57Z, older than the 11:16:53Z
process start, so these are the bytes the running process holds).

EIGHT other packages in this repository name this file - account-people-truth,
c1-guard-dist, c1-settings-privilege, central-identity, central-office-policy,
c7-delete-keeps-routing, patch_info_via_email_tenant_scope, patch_people_stage1,
patch_people_stage2_auth, patch_user_update_preserve_profile and
person-office-transfer among them - and most of them PIN NO MD5, so they cannot
refuse and cannot be ordered against.

C7 IS THE EXCEPTION, AND IT GOES FIRST. RE-CUT 22 Sep 2026, deploy day. This
patcher used to pin the bytes BEFORE C7 while C7 pinned the bytes AFTER this
one, and no single ordering could satisfy both - which is what stopped Stage 1
at Step 5b. The proven order is C7 -> c6b/user -> c6b/routing: RC2 section 3
puts C7 at Step 5b and both c6b rungs at Step 7, and C7's anchor block and all
five anchors below still match exactly once at those positions, so nothing was
re-cut to make it fit. The two orders converge on the same bytes anyway - these
edits and C7's are disjoint regions of the file - so this is the RC2 order, not
a new one. c6b/routing stays LAST of the three; its anchor is C7's output.

WHAT IT CHANGES

  :2463 updateCallerId          POST /api/user/update-caller-id
        The widest of the five. An endpoint whose whole job is writing BOTH
        homes of the governed `display_number` rule - `users.caller_id` and
        `call_forwarding.outgoing_calls.default_caller_id` - behind
        AuthMiddleware alone, with no lock check and no ownership check. A
        person is exactly who a lock is against, so this one REFUSES with 403
        and `locked_fields: ["display_number"]` rather than auditing.
        It also asks the question `setDefaultDid` on this same platform already
        asks and this endpoint never did: is that number yours? Without it any
        signed-in person could present any number on every outbound call.

  :2423 updateUserStatus        POST /api/user/update-status
        Reads the whole `call_forwarding` column, sets `status`, writes the
        whole column back. Nothing in that intends to move a governed value and
        on a quiet system nothing does - but the read and the write are not one
        statement and there is no transaction, so a number release landing
        between them is silently undone. The governed sub-paths are re-imposed
        from a fresh read at write time, which is what makes this writer's
        `confinedTo: ["call_forwarding:status"]` row checkable rather than a
        claim about timing.

  :2320 assignBulkRoleToUser    POST /api/user/assign-role-bulk-users
        Writes the person's whole `settings` blob back with `settings.role`
        replaced. `role` is a governed home, but the deployed lock middleware
        filters `role` out of BOTH its enforce and report lists - twice in
        CompanyPolicyLock.js - so the platform's own answer is that a role
        change is never refused by a lock, and this patcher does not invent a
        different one. What it adds is the rule the WEBSITE half already
        applies (src/lib/role-templates.ts): every governed settings value the
        person holds is re-imposed from the stored blob, so a bulk role change
        cannot overwrite a value the person chose, and one audit entry per run
        carries the counts.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused with exit 3. Nothing has been run
on any host. A patch on disk is not a patch in the running process.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# The safety contract is C6's, imported rather than copied so it cannot drift.
sys.path.insert(0, os.path.join(HERE, "..", "..", "c6-governed-writers", "patchers"))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6B_GOVERNED_FIELD"
REL = "dist/controllers/UserController.js"
# One entry per POSITION IN THE CHAIN, re-cut on 22 Sep 2026 by replaying the
# consolidated deploy order on one replica of 181's bytes. Both positions have
# C7 in front of them, which is the correction: the old set named the bytes
# before C7 and so contradicted C7's own set.
KNOWN_MD5 = {
    "d30bd3c62170185e8edf1d673e73007d":
        "181's 21 Sep bytes plus c7-delete-keeps-routing alone"
        " - the lane's own base, and what this package's contract test drives",
    "739699b954badc5439c945acb7652d86":
        "after D-1 settings-privilege, account-people-truth and C7"
        " - RC2 section 3 Step 7, on top of Step 5b",
}

C7_MARKER = "MCM_C7_DELETE_KEEPS_ROUTING_V1"
# The positions this patcher used to accept, and now refuses BY NAME. A deploy
# script has to tell "you ran these in the wrong order" from "these are not my
# bytes", and an md5 refusal alone reads as the second.
PRE_C7_MD5S = {
    "b346ec0601c72e79bf94fdd17a98aa4d": "181 on 21 Sep 2026, nothing applied",
    "658852094e6598ad7a11d4bd7fc7d5d0": "after D-1 settings-privilege alone",
    "fbf01b0c2eedcf0c9ad5831efec05d1d": "after D-1 and account-people-truth",
}

GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedFieldGuard.js")
GUARD_REL = "dist/services/governedFieldGuard.js"

# Every governed home in the `settings` column, from src/lib/settings-features.ts.
# `role` is deliberately absent: it is the one key the bulk endpoint is FOR.
GOVERNED_SETTINGS_PATHS = (
    '"voicemail_pin", "recording", "transcription", "ai_call_monitoring", '
    '"display_number", "operational_hours", "international_calling", "voicemail_notify"'
)

OLD_REQUIRE = '''const outsideNumberRows_1 = require("../helpers/outsideNumberRows");'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the guard requires nothing of its own. It asks the two
   policy services the deployed CompanyPolicyLock middleware asks, so there is
   no second opinion about what a lock is. */
const governedFieldGuard_1 = require("../services/governedFieldGuard");
const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
const c6bDeps = () => ({
    companyLockedViolations: CompanyPolicyService_1.default.lockedViolations,
    siteLockedViolations: SitePolicyService_1.default.lockedViolations,
    DIDNumber: DIDNumber_1.default,
    Op: sequelize_1.Op,
    record: AuditLogService_1.default.record,
    env: process.env,
});
const C6B_GOVERNED_SETTINGS = [''' + GOVERNED_SETTINGS_PATHS + '''];'''

# ---- 1. update-caller-id -------------------------------------------------

OLD_CALLER_ID = '''                const { caller_id } = req.body;
                let sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);
                const getUser = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                    attributes: ["uuid", "call_forwarding"],
                });
                let updated_call_forwarding = getUser === null || getUser === void 0 ? void 0 : getUser.call_forwarding;
                updated_call_forwarding.outgoing_calls.default_caller_id =
                    sanitizeNumber;
                yield User_1.default.update({
                    caller_id: sanitizeNumber,
                    call_forwarding: updated_call_forwarding,
                }, {
                    where: {
                        uuid: getUser.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Caller ID updated successfully");'''

NEW_CALLER_ID = '''                const { caller_id } = req.body;
                let sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);
                /* ''' + MARKER + ''': SELF ONLY, and it always was - the uuid
                   comes from the token and never from the body or the URL. The
                   company scope on the read and the write is defence in depth
                   so a future body field cannot widen it silently. */
                const getUser = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                    attributes: ["uuid", "company_uuid", "site_uuid", "caller_id", "settings", "call_forwarding"],
                });
                if (!getUser) {
                    return _super.sendError.call(this, response, "User does not exist");
                }
                /* ''' + MARKER + ''': a person changing their OWN governed value
                   is exactly who a lock is against, so this refuses rather than
                   recording an override. A save that moves nothing is never
                   refused, which keeps a locked person's own page saveable. */
                const c6bVerdict = yield governedFieldGuard_1.decideDisplayNumberWrite({ auth: user, person: getUser, next: sanitizeNumber }, c6bDeps());
                if (c6bVerdict.refuse) {
                    return response.status(403).json(c6bVerdict.response);
                }
                /* ''' + MARKER + ''': and is that number yours? setDefaultDid
                   asks this already; this endpoint never did, so any signed-in
                   person could present any number on every outbound call. */
                const c6bOwned = yield governedFieldGuard_1.numberBelongsToPerson({ person: getUser, companyUuid: user === null || user === void 0 ? void 0 : user.company_uuid, next: sanitizeNumber, changes: c6bVerdict.changes }, c6bDeps());
                if (!c6bOwned.ok) {
                    return _super.sendError.call(this, response, c6bOwned.reason);
                }
                /* ''' + MARKER + ''': both homes, and the rest of the blob kept.
                   The live line assumed outgoing_calls existed and threw a 500
                   for every person whose blob predates it. */
                const updated_call_forwarding = governedFieldGuard_1.withDefaultCallerId(getUser.call_forwarding, sanitizeNumber);
                yield User_1.default.update({
                    caller_id: sanitizeNumber,
                    call_forwarding: updated_call_forwarding,
                }, {
                    where: {
                        uuid: getUser.uuid,
                        company_uuid: getUser.company_uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Caller ID updated successfully");'''

# ---- 2. update-status ----------------------------------------------------

OLD_STATUS = '''                yield User_1.default.update({
                    socket_status: socket_status,
                    call_forwarding: updated_call_forwarding,
                }, {
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "User status updated successfully");'''

NEW_STATUS = '''                /* ''' + MARKER + ''': this writer only means to move
                   call_forwarding.status, but it rewrites the WHOLE column from
                   a blob read before two Mongo round trips. A number release
                   landing in that window was silently undone. The governed
                   sub-paths are re-imposed from a fresh read, so the claim
                   "it only touches status" is true by construction. */
                const c6bFresh = yield User_1.default.findOne({
                    where: { uuid: user === null || user === void 0 ? void 0 : user.uuid },
                    attributes: ["uuid", "call_forwarding"],
                });
                const c6bForwarding = governedFieldGuard_1.preserveGovernedPaths(c6bFresh === null || c6bFresh === void 0 ? void 0 : c6bFresh.call_forwarding, updated_call_forwarding, ["outgoing_calls.default_caller_id", "incoming_calls.closed_hour_action"]);
                yield User_1.default.update({
                    socket_status: socket_status,
                    call_forwarding: c6bForwarding,
                }, {
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "User status updated successfully");'''

# ---- 3. assign-role-bulk-users -------------------------------------------

OLD_BULK = '''            for (const user of targets) {
                let parsedSettings = {};'''

NEW_BULK = '''            /* ''' + MARKER + ''': counted per person so one audit entry can
               say what the run did rather than that it happened. */
            const c6bCounts = { applied: 0, skipped_locked: 0, skipped_chosen: 0 };
            for (const user of targets) {
                let parsedSettings = {};'''

OLD_BULK_WRITE = '''                yield User_1.default.update({
                    role: systemRoleKey,
                    role_uuid: systemRoleUuid,
                    custom_role_uuid: customRoleUuid,
                    settings: parsedSettings,
                }, {
                    where: {
                        uuid: user.uuid,
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    },
                });
                yield CommonHelper_1.default.profileAndRoleUpdates(req, user.uuid);
            }
            return _super.sendSuccess.call(this, res, "Role assigned successfully");'''

NEW_BULK_WRITE = '''                /* ''' + MARKER + ''': the website half of this
                   (src/lib/role-templates.ts) never replaces a value the person
                   holds and never fills a locked one. This is that rule on the
                   server: every governed settings value the person already has
                   is re-imposed from their stored blob, so a bulk role change
                   can move `role` and nothing else. `role` itself is not
                   lock-checked because the deployed CompanyPolicyLock filters
                   `role` out of both its lists, twice - the platform's own
                   answer, not a new one. */
                const c6bSettings = governedFieldGuard_1.preserveGovernedPaths(user === null || user === void 0 ? void 0 : user.settings, parsedSettings, C6B_GOVERNED_SETTINGS);
                C6B_GOVERNED_SETTINGS.forEach((key) => {
                    if (JSON.stringify(c6bSettings[key]) !== JSON.stringify(parsedSettings[key]))
                        c6bCounts.skipped_chosen += 1;
                });
                c6bCounts.applied += 1;
                yield User_1.default.update({
                    role: systemRoleKey,
                    role_uuid: systemRoleUuid,
                    custom_role_uuid: customRoleUuid,
                    settings: c6bSettings,
                }, {
                    where: {
                        uuid: user.uuid,
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    },
                });
                yield CommonHelper_1.default.profileAndRoleUpdates(req, user.uuid);
            }
            /* ''' + MARKER + ''': one entry per RUN, with counts. */
            yield governedFieldGuard_1.recordGovernedField({
                action: "bulkRole",
                companyUuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                auth: userData,
                entityUuid: null,
                summary: `A bulk role change set ${c6bCounts.applied} people to ${roleLabel}.`,
                changes: { role: roleLabel, counts: c6bCounts, settings_keys_written: ["role"] },
            }, c6bDeps());
            return _super.sendSuccess.call(this, res, "Role assigned successfully");'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("update-caller-id: judge the lock, check the number is yours, write both homes",
     OLD_CALLER_ID, NEW_CALLER_ID),
    ("update-status: re-impose the governed sub-paths this writer does not mean to move",
     OLD_STATUS, NEW_STATUS),
    ("assign-role-bulk-users: count what the run did", OLD_BULK, NEW_BULK),
    ("assign-role-bulk-users: keep every value the person chose, and record the run",
     OLD_BULK_WRITE, NEW_BULK_WRITE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    target = os.path.join(args.root, REL)
    if os.path.isfile(target) and not args.rollback and MARKER not in kit.read(target):
        text = kit.read(target)
        current = kit.md5_of(target)
        # ORDERING FIRST, md5 second.
        if C7_MARKER not in text and current in PRE_C7_MD5S:
            print("REFUSING: %s is not in this file, so c7-delete-keeps-routing\n"
                  "has not been applied. These are the bytes %s.\n"
                  "C7 is RC2 section 3 Step 5b and this patcher is Step 7, so C7 goes\n"
                  "first. Its anchor block and this patcher's five anchors are disjoint\n"
                  "regions, so neither order re-cuts the other - but only one of them is\n"
                  "the order these pins were measured in.\n"
                  "ORDER: c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py, then\n"
                  "this one, then patch_c6b_person_delete_routing.py."
                  % (C7_MARKER, PRE_C7_MD5S[current]))
            return 3
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6b-governed", needs_guard=False,
                   extra_files=((GUARD_SOURCE, GUARD_REL),))


if __name__ == "__main__":
    raise SystemExit(main())
