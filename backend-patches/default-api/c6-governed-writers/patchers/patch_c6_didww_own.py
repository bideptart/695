#!/usr/bin/env python3
"""C6 — the two DidwwControllerOwn writers of a governed value stop being silent.

WHERE THIS SITS IN THE CHAIN

`dist/controllers/DID/DidwwControllerOwn.js`, md5 30cf31b36b60f7b6cc8db5d45154b6c6
on 181 (read 21 Sep 2026). C6 is FIRST in the chain on this file: no package in
the customer-account programme patches it.

It is not alone in the repository, though. `backend-patches/default-api/
patch_tenant_scope_did_and_card.py` documents the SAME original md5, so it has
not been applied either, and whichever of the two runs second will refuse. That
is stated rather than overridden: the operator picks the order and re-cuts the
loser's anchors. This patcher never accepts an md5 it was not written for.

WHAT IT CHANGES

    :1236  an included number is assigned  -> sets the displayed number
    :1454  a number is released            -> clears it, across EVERY tenant

Both write `users.caller_id` and neither writes
`call_forwarding.outgoing_calls.default_caller_id`, which the C5 feature table
declares as the second home of the same `display_number` rule. Neither reads the
policy. The release path is not scoped to a company even though the DID update
directly above it IS — so a number released in one tenant can clear the
displayed number of somebody in another.

Admin actions stay ALLOWED. They stop being silent, they write both homes, and
the release re-resolves instead of always writing null.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused. Nothing has been run on any host.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_GOVERNED_WRITE"
REL = "dist/controllers/DID/DidwwControllerOwn.js"
KNOWN_MD5 = "30cf31b36b60f7b6cc8db5d45154b6c6"

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedWriteGuard.js")

OLD_REQUIRE = '''const User_1 = __importDefault(require("../../models/User"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the guard requires nothing of its own. */
const governedWriteGuard_1 = require("../../services/governedWriteGuard");
const settingsResolver_1 = require("../../services/settingsResolver");
const CompanyPolicyService_1 = __importDefault(require("../../services/CompanyPolicyService"));
const AuditLogService_1 = __importDefault(require("../../services/AuditLogService"));
const c6Op = require("sequelize").Op;
const c6Deps = () => ({
    User: User_1.default,
    DIDNumber: DIDNumber_1.default,
    Company: Company_1.default,
    readPolicy: CompanyPolicyService_1.default.readPolicy,
    lockedFieldsIn: settingsResolver_1.lockedFieldsIn,
    record: AuditLogService_1.default.record,
    Op: c6Op,
});'''

OLD_ASSIGN = '''                    if (callerIdIsStale) {
                        yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: seat.uuid } });
                    }'''

NEW_ASSIGN = '''                    if (callerIdIsStale) {
                        /* ''' + MARKER + ''': both homes of display_number, and
                           an audit entry when the company has locked it. */
                        const c6Set = yield governedWriteGuard_1.applyCallerIdSet({
                            userUuid: seat.uuid,
                            next: createdDid.did_number,
                            action: "import",
                            auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                            why: "An included number was assigned.",
                        }, c6Deps());
                        if (!c6Set.handled)
                            yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: seat.uuid } });
                    }'''

OLD_RELEASE = '''                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
                return _super.sendSuccess.call(this, res, `Number released. It is kept for ${numberRelease_1.RELEASE_COOLING_OFF_DAYS} days in case you need it back, then given back to the carrier.`);'''

NEW_RELEASE = '''                /* ''' + MARKER + ''': the DID update above is scoped to the
                   caller's company and this write was not, so a released number
                   could clear somebody else's tenant. Scoped, re-resolved, both
                   homes, audited when locked. */
                const c6Released = yield governedWriteGuard_1.releaseCallerId({
                    didNumber: did_number,
                    companyUuid: scopeCompany || null,
                    action: "release",
                    auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                    why: "The number was released.",
                }, c6Deps());
                if (!c6Released.handled)
                    yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                    { where: { caller_id: did_number } } // Matching records
                    );
                return _super.sendSuccess.call(this, res, `Number released. It is kept for ${numberRelease_1.RELEASE_COOLING_OFF_DAYS} days in case you need it back, then given back to the carrier.`);'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("an included number writes both homes", OLD_ASSIGN, NEW_ASSIGN),
    ("release, scoped to the company and re-resolved", OLD_RELEASE, NEW_RELEASE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6-governed", guard_source=GUARD_SOURCE)


if __name__ == "__main__":
    raise SystemExit(main())
