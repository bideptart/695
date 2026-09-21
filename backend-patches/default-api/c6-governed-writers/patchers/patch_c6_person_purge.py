#!/usr/bin/env python3
"""C6 — the 72-hour purge records that it cleared a locked displayed number.

WHERE THIS SITS IN THE CHAIN

`dist/services/DeletedUserService.js`, md5 5aa482d1d0080c5485ca901a376c6af1 on
181 (read 21 Sep 2026). One other package in this repository names this file -
`backend-patches/default-api/patch_people_stage1.py` - and the live md5 is
already past it, so C6 is FIRST in the chain here.

WHAT IT CHANGES

    :67  the nightly purge anonymises a removed person's row, `caller_id: null`
         among the columns it clears.

`caller_id` is a home of the governed `display_number` rule. The person is gone,
so nothing needs re-resolving and nothing may be refused - but a company that
locked the number its people show has no record that the lock was overridden.
The audit entry is the whole change. The write itself is untouched, and the
entry is best effort: `AuditLogService.record` never throws, and the guard
swallows a policy read that does.

WHY THE PURGE IS NOT LEFT ALONE. The C5 table declared this writer `unaudited`,
which is the defect category. "The person is gone" is a reason the write is
ALLOWED, not a reason it is invisible.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused. Nothing has been run on any host.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_GOVERNED_WRITE"
REL = "dist/services/DeletedUserService.js"
KNOWN_MD5 = "5aa482d1d0080c5485ca901a376c6af1"

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedWriteGuard.js")

OLD_REQUIRE = '''const removalRouting_1 = require("../helpers/removalRouting");'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the guard requires nothing of its own. There is no
   administrator on this job, so it reads the policy as a system actor built
   from the person's own company. */
const governedWriteGuard_1 = require("./governedWriteGuard");
const settingsResolver_1 = require("./settingsResolver");
const CompanyPolicyService_1 = __importDefault(require("./CompanyPolicyService"));
const AuditLogService_1 = __importDefault(require("./AuditLogService"));
const c6Deps = () => ({
    User: User_1.default,
    DIDNumber: { findOne: () => Promise.resolve(null) },
    Company: Company_1.default,
    readPolicy: CompanyPolicyService_1.default.readPolicy,
    lockedFieldsIn: settingsResolver_1.lockedFieldsIn,
    record: AuditLogService_1.default.record,
    Op: sequelize_1.Op,
});'''

OLD_PURGE = '''                const email = (0, removalRouting_1.tombstoneEmail)(String((_a = row.email) !== null && _a !== void 0 ? _a : ""), String(row.uuid));
                yield User_1.default.update({ email, phone: null, first_name: "Removed", last_name: "person", job_title: null, profile: null, caller_id: null }, { where: { uuid: row.uuid, company_uuid }, paranoid: false, hooks: false });'''

NEW_PURGE = '''                const email = (0, removalRouting_1.tombstoneEmail)(String((_a = row.email) !== null && _a !== void 0 ? _a : ""), String(row.uuid));
                /* ''' + MARKER + ''': clearing caller_id here clears a home of
                   the governed display_number rule. The person is gone, so this
                   is allowed and is never refused - but if the company locked
                   the number its people show, the override is recorded. Never
                   throws, and runs before the write, not instead of it. */
                yield governedWriteGuard_1.noteGovernedOverwrite({
                    action: "purge",
                    person: { uuid: row.uuid, company_uuid, caller_id: row.caller_id },
                    before: row.caller_id,
                    after: null,
                    why: "The person was removed and their record anonymised.",
                }, c6Deps());
                yield User_1.default.update({ email, phone: null, first_name: "Removed", last_name: "person", job_title: null, profile: null, caller_id: null }, { where: { uuid: row.uuid, company_uuid }, paranoid: false, hooks: false });'''

# `row` comes from a findAll whose attributes list decides whether caller_id is
# even readable. Widened here so the audit entry can name the value it cleared.
OLD_ATTRS = '''                attributes: ["uuid", "email", "phone", "deleted_at"],
                paranoid: false,
                raw: true,
            });
            let purged = 0;'''

NEW_ATTRS = '''                /* ''' + MARKER + ''': caller_id added so the audit entry can
                   name the value the purge cleared. */
                attributes: ["uuid", "email", "phone", "deleted_at", "caller_id"],
                paranoid: false,
                raw: true,
            });
            let purged = 0;'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("read the value the purge is about to clear", OLD_ATTRS, NEW_ATTRS),
    ("record the override before the row is anonymised", OLD_PURGE, NEW_PURGE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6-governed", guard_source=GUARD_SOURCE)


if __name__ == "__main__":
    raise SystemExit(main())
