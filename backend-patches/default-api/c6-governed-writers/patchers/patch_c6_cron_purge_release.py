#!/usr/bin/env python3
"""C6/R-1 - the nightly purge records that it cleared a locked displayed number.

RE-AUDIT R-1. The C5 sweep and the C6 re-run of it both missed this door. Found
by the re-auditor's own wide sweep on 181 and re-read by this lane on
2026-09-21 16:41 UTC from 104.194.8.181 (hostname reliablesite), read-only.

WHERE THIS SITS IN THE CHAIN

`dist/controllers/CronController.js`, md5 1b62a0ce82c0f72fe50ab5a6b1a9e497 on
181. Five other packages in this repository name this file -
patch_did_renewal_never_deletes_included.py, patch_auto_recharge_hardening.py,
plans-billing/addons/patch_addon_cron.py,
own-plan-visibility/patch_default_api_storage_cron_own_plan.py and
signup-v2/patch_default_api_renewal_price_lock.py. None of them pins an md5, so
none can refuse and none can be ordered against. This patcher pins the bytes
that are LIVE TODAY, already past whatever of those has been applied: C6/R-1 is
LAST in the chain on this file. Anything applied after it re-cuts its anchors.

WHAT IT CHANGES

    :926  `CronController.releaseDidForwardingForPurge` clears BOTH declared
          homes of the governed `display_number` rule in one write -
          `caller_id: null` and
          `call_forwarding.outgoing_calls.default_caller_id = ""`.

Reached only from `CronController.js:1060`. This is the hardest of the three
R-1 doors: there is no request, no session and no administrator, so there is
nothing to audit AGAINST unless the guard builds a system actor - which is
exactly what `systemActorFor` is for, and what the person-purge patcher already
does for the same reason.

The number is being purged, so the write is ALLOWED and is never refused. The
audit entry is the whole change: it runs before the write, never throws, and
records nothing when the value is not actually changing.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused. Nothing has been run on any host.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_GOVERNED_WRITE"
REL = "dist/controllers/CronController.js"
KNOWN_MD5 = "1b62a0ce82c0f72fe50ab5a6b1a9e497"

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedWriteGuard.js")

OLD_REQUIRE = '''const QueueAlertService_1 = require("../services/alerts/QueueAlertService");'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': a cron has no actor, so the guard reads the policy as a
   system actor built from the person's own company. */
const governedWriteGuard_1 = require("../services/governedWriteGuard");
const settingsResolver_1 = require("../services/settingsResolver");
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
const c6Deps = () => ({
    User: User_1.default,
    DIDNumber: { findOne: () => Promise.resolve(null) },
    Company: Company_1.default,
    readPolicy: CompanyPolicyService_1.default.readPolicy,
    lockedFieldsIn: settingsResolver_1.lockedFieldsIn,
    record: AuditLogService_1.default.record,
    Op: sequelize_1.Op,
});'''

OLD_WRITE = '''                    if (user) {
                        const callForwarding = (_c = user.call_forwarding) !== null && _c !== void 0 ? _c : {};
                        callForwarding.outgoing_calls = Object.assign(Object.assign({}, ((_d = callForwarding.outgoing_calls) !== null && _d !== void 0 ? _d : {})), { default_caller_id: "" });
                        yield User_1.default.update({
                            caller_id: null,
                            call_forwarding: callForwarding,
                        }, {'''

NEW_WRITE = '''                    if (user) {
                        const callForwarding = (_c = user.call_forwarding) !== null && _c !== void 0 ? _c : {};
                        callForwarding.outgoing_calls = Object.assign(Object.assign({}, ((_d = callForwarding.outgoing_calls) !== null && _d !== void 0 ? _d : {})), { default_caller_id: "" });
                        /* ''' + MARKER + ''': this clears both homes of the
                           governed display_number rule from a job with no actor.
                           The purge stands and is never refused - but if the
                           company locked the number its people show, the
                           override is recorded against a system actor. */
                        yield governedWriteGuard_1.noteGovernedOverwrite({
                            action: "release",
                            person: { uuid: user.uuid, company_uuid: user.company_uuid, caller_id: user.caller_id },
                            before: user.caller_id,
                            after: null,
                            why: "The nightly purge released this number, so the person no longer shows it.",
                        }, c6Deps());
                        yield User_1.default.update({
                            caller_id: null,
                            call_forwarding: callForwarding,
                        }, {'''

EDITS = [
    ("require the guard and bundle its dependencies", OLD_REQUIRE, NEW_REQUIRE),
    ("record the override before the purge clears both homes", OLD_WRITE, NEW_WRITE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6-governed", guard_source=GUARD_SOURCE)


if __name__ == "__main__":
    raise SystemExit(main())
