#!/usr/bin/env python3
"""C6 — the provider release path stops clearing a governed value silently.

WHERE THIS SITS IN THE CHAIN

`dist/controllers/DID/DidwwController.js`, md5 506e597b5d089ebc1b642591aae657fa
on 181 (read 21 Sep 2026). C6 is the ONLY package in this repository that
patches this file - checked with `grep -rl DidwwController.js backend-patches
--include=*.py`, whose control is that the same grep lists ten packages for
`DidwwControllerOwn.js`.

WHAT IT CHANGES

    :506  a number is released -> `User.update({ caller_id: null },
                                   { where: { caller_id: did_number } })`

No company scope, no policy read, no audit entry, and no write to
`call_forwarding.outgoing_calls.default_caller_id` - the second home of the same
`display_number` rule. This file has no `req.auth` in scope at the call site
beyond `req` itself, so the company is taken from the people found rather than
assumed.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused. Nothing has been run on any host.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_GOVERNED_WRITE"
REL = "dist/controllers/DID/DidwwController.js"
KNOWN_MD5 = "506e597b5d089ebc1b642591aae657fa"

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

OLD_RELEASE = '''                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
                return _super.sendSuccess.call(this, res, "DID released successfully.");'''

NEW_RELEASE = '''                /* ''' + MARKER + ''': scoped to the caller's company when
                   there is one, the person's remaining number re-resolved
                   instead of always null, both homes written, and an audit
                   entry when display_number is locked. */
                const c6Released = yield governedWriteGuard_1.releaseCallerId({
                    didNumber: did_number,
                    companyUuid: ((req === null || req === void 0 ? void 0 : req.auth) || {}).company_uuid || null,
                    action: "release",
                    auth: (req === null || req === void 0 ? void 0 : req.auth) || null,
                    why: "The number was given back to the carrier.",
                }, c6Deps());
                if (!c6Released.handled)
                    yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                    { where: { caller_id: did_number } } // Matching records
                    );
                return _super.sendSuccess.call(this, res, "DID released successfully.");'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("release, scoped and re-resolved", OLD_RELEASE, NEW_RELEASE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6-governed", guard_source=GUARD_SOURCE)


if __name__ == "__main__":
    raise SystemExit(main())
