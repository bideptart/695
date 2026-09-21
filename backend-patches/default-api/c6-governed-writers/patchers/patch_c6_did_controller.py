#!/usr/bin/env python3
"""C6 — the five DidController writers of a governed value stop being silent.

WHERE THIS SITS IN THE CHAIN

`dist/controllers/DID/DidController.js` is patched by MORE THAN ONE package and
they all pin the ORIGINAL md5, so whichever runs second refuses. This one runs
SECOND, after `c5-settings-resolver/patch_c5_did_caller_id.py`, and therefore
pins that package's POST-patch md5 — not the original, and not a blanket
override.

    original (181, 21 Sep 2026)   dc6853b4626485df58c47b2fa57bf53f
    after c5 resolver + c5 did    2e43cf0e816b67ae72f5c1293641e845   <- what this pins

Reading the original md5 here is not "wrong file", it is "C5 has not been
applied yet", and the message says so.

WHAT IT CHANGES, AND WHY

C5 closed ONE writer of `users.caller_id` in this file (`assignPoolNumberToPerson`,
:258). The sweep found five more in the same file, all of them writing a home of
the governed `display_number` rule with no policy read and no audit entry:

    :109   unassignDidNumber   re-points or clears the displayed number
    :663   a number bought     sets it from the new number
    :805   a number assigned   sets it from the new number
    :883   release             clears it, across EVERY tenant
    :1091  release             clears it, across EVERY tenant

THESE ARE ADMIN ACTIONS AND THEY ARE STILL ALLOWED. The same answer C5 settled
for assignment: an admin may change a locked value, and must not do it silently.
Each site now records an audit entry when `display_number` is locked and the
value really moves.

THE THREE BUGS THIS ALSO FIXES, BECAUSE THE GUARD CANNOT DO ITS JOB AROUND THEM

  1. `caller_id` and `call_forwarding.outgoing_calls.default_caller_id` are TWO
     HOMES of one rule (the C5 feature table). Four of these five sites write
     only the first, so a person whose number is released keeps presenting it
     from the second. The guard writes both.
  2. The two release sites clear on `where: { caller_id: <number> }` with NO
     company scope, so a number released in one tenant clears the displayed
     number of anybody in ANY tenant who happens to show the same digits. The
     guard scopes to a company whenever the call site knows one.
  3. Clearing does not re-resolve. `unassignDidNumber` already looks for another
     number the person holds; the two release sites always write null. The guard
     re-resolves, so a person who still holds a number keeps showing one.

SAFETY: --check is the default, --apply backs up in the same operation,
--rollback is two-phase, a second --apply is a no-op, a foreign file is refused.

NOTHING HERE HAS BEEN RUN ON ANY HOST. Deploy is not approved.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_GOVERNED_WRITE"
REL = "dist/controllers/DID/DidController.js"

# The md5 this patcher is written for: the file AFTER c5-settings-resolver's two
# patchers. See the header for why it is not the original.
KNOWN_MD5 = "2e43cf0e816b67ae72f5c1293641e845"
ORIGINAL_MD5 = "dc6853b4626485df58c47b2fa57bf53f"

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedWriteGuard.js")

# ---- 1. the require, and the dependency bundle the guard is called with -----
# Anchored on the require block C5 adds, which is what makes the order explicit:
# if C5 has not run, this anchor is not there.
OLD_REQUIRE = '''const settingsResolver_1 = require("../../services/settingsResolver");
const CompanyPolicyService_1 = __importDefault(require("../../services/CompanyPolicyService"));
const AuditLogService_1 = __importDefault(require("../../services/AuditLogService"));'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the guard requires nothing of its own, so the models,
   the policy read and the audit writer are handed to it from here. */
const governedWriteGuard_1 = require("../../services/governedWriteGuard");
const c6Deps = () => ({
    User: User_1.default,
    DIDNumber: DIDNumber_1.default,
    Company: Company_1.default,
    readPolicy: CompanyPolicyService_1.default.readPolicy,
    lockedFieldsIn: settingsResolver_1.lockedFieldsIn,
    record: AuditLogService_1.default.record,
    Op: sequelize_1.Op,
});'''

# ---- 2. unassignDidNumber: it already re-resolves, it just never says so ----
OLD_UNASSIGN = '''        userCond.call_forwarding = updated_call_forwarding;
        yield User_1.default.update(userCond, {
            where: {
                uuid: findUser.uuid,
            },
        });'''

NEW_UNASSIGN = '''        userCond.call_forwarding = updated_call_forwarding;
        /* ''' + MARKER + ''': this path already re-resolves the default and
           writes both homes. What it never did was say so when the company had
           locked the number this person shows. Called before the write, never
           instead of it, and it never throws. */
        yield governedWriteGuard_1.noteGovernedOverwrite({
            action: "unassign",
            person: findUser,
            before: findUser === null || findUser === void 0 ? void 0 : findUser.caller_id,
            after: userCond.caller_id,
            why: "The number was unassigned.",
        }, c6Deps());
        yield User_1.default.update(userCond, {
            where: {
                uuid: findUser.uuid,
            },
        });'''

# ---- 3. a number bought becomes the displayed number (:663) ----------------
OLD_CREATE = '''                                yield User_1.default.update({ caller_id: (_d = createdDid.did_number) !== null && _d !== void 0 ? _d : "" }, { where: { uuid: currentDid.user_uuid }, transaction });'''

NEW_CREATE = '''                                /* ''' + MARKER + ''': both homes, and an audit
                                   entry when the rule is locked. `handled` false
                                   means nothing was written, so the original
                                   write still runs. */
                                const c6Created = yield governedWriteGuard_1.applyCallerIdSet({
                                    userUuid: currentDid.user_uuid,
                                    next: (_d = createdDid.did_number) !== null && _d !== void 0 ? _d : "",
                                    action: "create",
                                    auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                                    why: "A number was added to this account.",
                                }, c6Deps());
                                if (!c6Created.handled)
                                    yield User_1.default.update({ caller_id: (_d = createdDid.did_number) !== null && _d !== void 0 ? _d : "" }, { where: { uuid: currentDid.user_uuid }, transaction });'''

# ---- 4. a number assigned becomes the displayed number (:805) --------------
OLD_ASSIGN = '''                        /**  Update user caller ID */
                        yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: targetUser.uuid }, transaction });'''

NEW_ASSIGN = '''                        /**  Update user caller ID */
                        /* ''' + MARKER + ''' */
                        const c6Assigned = yield governedWriteGuard_1.applyCallerIdSet({
                            userUuid: targetUser.uuid,
                            next: createdDid.did_number,
                            action: "create",
                            auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                            why: "A number was ordered for this person.",
                        }, c6Deps());
                        if (!c6Assigned.handled)
                            yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: targetUser.uuid }, transaction });'''

# ---- 5 and 6. the two release paths ----------------------------------------
# They are byte-identical apart from the variable the number came from, so each
# anchor carries the line above it that names that variable. That is what makes
# them appear exactly once each.
OLD_RELEASE_A = '''                const callerIdCandidates = Array.from(new Set([oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }'''

NEW_RELEASE_A = '''                const callerIdCandidates = Array.from(new Set([oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /* ''' + MARKER + ''': scoped to this company, re-resolved
                       rather than always nulled, both homes written, and audited
                       when the rule is locked. The blind clear below is the
                       fallback for when the guard reached nobody. */
                    const c6Released = yield governedWriteGuard_1.releaseCallerId({
                        didNumber: oldDidNumber,
                        companyUuid: ((req === null || req === void 0 ? void 0 : req.auth) || {}).company_uuid || null,
                        action: "release",
                        auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                        why: "The number was released.",
                    }, c6Deps());
                    if (!c6Released.handled)
                        yield User_1.default.update({ caller_id: null }, {
                            where: {
                                caller_id: {
                                    [sequelize_1.Op.in]: callerIdCandidates,
                                },
                            },
                        });
                }'''

OLD_RELEASE_B = '''                const callerIdCandidates = Array.from(new Set([didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }'''

NEW_RELEASE_B = '''                const callerIdCandidates = Array.from(new Set([didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /* ''' + MARKER + ''' */
                    const c6Removed = yield governedWriteGuard_1.releaseCallerId({
                        didNumber: didNumber,
                        companyUuid: ((req === null || req === void 0 ? void 0 : req.auth) || {}).company_uuid || null,
                        action: "release",
                        auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                        why: "The routing for this number was removed.",
                    }, c6Deps());
                    if (!c6Removed.handled)
                        yield User_1.default.update({ caller_id: null }, {
                            where: {
                                caller_id: {
                                    [sequelize_1.Op.in]: callerIdCandidates,
                                },
                            },
                        });
                }'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("unassign says so when the rule is locked", OLD_UNASSIGN, NEW_UNASSIGN),
    ("a bought number writes both homes", OLD_CREATE, NEW_CREATE),
    ("an ordered number writes both homes", OLD_ASSIGN, NEW_ASSIGN),
    ("release, scoped and re-resolved (forwarding path)", OLD_RELEASE_A, NEW_RELEASE_A),
    ("release, scoped and re-resolved (routing path)", OLD_RELEASE_B, NEW_RELEASE_B),
]


def main():
    parser = kit.build_parser(__doc__)
    args = parser.parse_args()
    target = os.path.join(args.root, REL)
    if os.path.isfile(target) and kit.md5_of(target) == ORIGINAL_MD5:
        print(
            "REFUSING: this is the ORIGINAL %s.\n"
            "C6 runs AFTER c5-settings-resolver on this file. Apply\n"
            "  patch_c5_settings_resolver.py --apply\n"
            "  patch_c5_did_caller_id.py --apply\n"
            "first; the file then reads %s and this patcher will run."
            % (ORIGINAL_MD5, KNOWN_MD5)
        )
        return 3
    return kit.run(
        args,
        marker=MARKER,
        rel_path=REL,
        known_md5=KNOWN_MD5,
        edits=EDITS,
        backup_tag="c6-governed",
        guard_source=GUARD_SOURCE,
    )


if __name__ == "__main__":
    raise SystemExit(main())
