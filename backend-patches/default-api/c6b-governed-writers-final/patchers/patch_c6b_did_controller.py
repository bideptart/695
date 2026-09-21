#!/usr/bin/env python3
"""C6b - the two DidController writers C6 left `unaudited`, closed.

WHERE THIS SITS IN THE CHAIN - THIRD, AND IT REFUSES ANYTHING ELSE

`dist/controllers/DID/DidController.js`. Three packages patch this file in
order and each pins the md5 the one before leaves:

    live on 181   dc6853b4626485df58c47b2fa57bf53f
    after C5      2e43cf0e816b67ae72f5c1293641e845   patch_c5_did_caller_id.py
    after C6      0e895ba5c57236e7a3a20cb92ccedb1f   patch_c6_did_controller.py
    after C6b     this patcher's output

0e895ba5... was not guessed: C5's and then C6's patcher were run over a copy of
the live bytes on 215 and the md5 read off the result. Handed the live bytes or
the post-C5 bytes, this patcher exits 3 and names the one to run first.

Nine other packages name this file and NONE of them pins an md5, so none can be
ordered against. They are upstream of the live bytes C5 pins, or they are not
applied.

WHAT IT CHANGES - AND ONE CORRECTION TO THE BRIEF

  :1124 setDefaultDid          POST /api/did/set-default-did
        The brief describes this as an ADMIN/system number action whose caller
        id is a side effect. THE LIVE BYTES SAY OTHERWISE: it takes the uuid
        from `req.auth`, it is behind AuthMiddleware alone with no role guard,
        and it already checks `DIDNumber.user_uuid = me`. It is a PERSON
        setting their OWN displayed number - the same class as
        update-caller-id, not the admin class - so the answer here is the lock
        decision and a 403, not an audit entry. It is classified and treated
        that way, and the difference is written down rather than smoothed over.

        It also wrote ONE home. `users.caller_id` moved and
        `call_forwarding.outgoing_calls.default_caller_id` did not, so the two
        declared homes of `display_number` drifted apart on every use. Both are
        written now.

  :1921 buyVirtualDid          POST /api/did/buy-virtual-did
        The sign-up purchase. `signupPurchaseAuth` binds the body's
        `company_uuid` and `uuid` to the token (SignupTokenAuth.js:94-107 on
        181), so it is self-only and company-bound - that was checked, not
        assumed. The `existingDid` refusal above confines it to a company that
        has never held a number, which makes it a FIRST-NUMBER path, and it
        overwrites `settings`, `call_forwarding` and `caller_id` with generated
        defaults.

        It is admin/system class, so it is not refused: a carrier order has
        already been placed and a 403 after the money has moved would be the
        wrong answer. Instead it does what `addMember` does one file away and
        this path never did - it runs the company's own rules over the
        generated blob (CompanyPolicyService.seedNewUserSettings) before it
        lands - and when the company has LOCKED the displayed number it keeps
        the stored value instead of overwriting it, and records that it did.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused with exit 3. Nothing has been run
on any host. A patch on disk is not a patch in the running process.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "c6-governed-writers", "patchers"))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6B_GOVERNED_FIELD"
REL = "dist/controllers/DID/DidController.js"
KNOWN_MD5 = "0e895ba5c57236e7a3a20cb92ccedb1f"

LIVE_MD5 = "dc6853b4626485df58c47b2fa57bf53f"
POST_C5_MD5 = "2e43cf0e816b67ae72f5c1293641e845"

GUARD_SOURCE = os.path.join(HERE, "..", "src", "governedFieldGuard.js")
GUARD_REL = "dist/services/governedFieldGuard.js"

OLD_REQUIRE = '''const governedWriteGuard_1 = require("../../services/governedWriteGuard");'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the field guard sits beside C6's write guard. The write
   guard answers the admin question; this one answers the question a PERSON
   changing their own governed value raises, which is a refusal. */
const governedFieldGuard_1 = require("../../services/governedFieldGuard");
const SitePolicyService_1 = __importDefault(require("../../services/SitePolicyService"));
const c6bDeps = () => ({
    companyLockedViolations: CompanyPolicyService_1.default.lockedViolations,
    siteLockedViolations: SitePolicyService_1.default.lockedViolations,
    DIDNumber: DIDNumber_1.default,
    Op: sequelize_1.Op,
    record: AuditLogService_1.default.record,
    env: process.env,
});'''

# ---- 1. set-default-did --------------------------------------------------

OLD_SET_DEFAULT = '''                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
                yield User_1.default.update({
                    caller_id: (0, utils_1.sanitizeNumber)(did_number),
                }, {
                    where: { uuid: uuid },
                });
                return _super.sendSuccess.call(this, res, "DID successfully set to default.");'''

NEW_SET_DEFAULT = '''                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
                /* ''' + MARKER + ''': this is a PERSON setting their OWN
                   displayed number - the uuid comes from the token and the DID
                   is already checked to be theirs - so a company lock refuses
                   it, exactly as the settings page would. */
                const c6bPerson = yield User_1.default.findOne({
                    where: { uuid: uuid },
                    attributes: ["uuid", "company_uuid", "site_uuid", "caller_id", "settings", "call_forwarding"],
                });
                if (!c6bPerson) {
                    return _super.sendError.call(this, res, "User does not exist");
                }
                const c6bNext = (0, utils_1.sanitizeNumber)(did_number);
                const c6bVerdict = yield governedFieldGuard_1.decideDisplayNumberWrite({ auth: req.auth, person: c6bPerson, next: c6bNext }, c6bDeps());
                if (c6bVerdict.refuse) {
                    return res.status(403).json(c6bVerdict.response);
                }
                /* ''' + MARKER + ''': BOTH homes. This wrote users.caller_id
                   alone, so the second declared home of display_number drifted
                   apart from the first on every use of this endpoint. */
                yield User_1.default.update({
                    caller_id: c6bNext,
                    call_forwarding: governedFieldGuard_1.withDefaultCallerId(c6bPerson.call_forwarding, c6bNext),
                }, {
                    where: { uuid: uuid, company_uuid: c6bPerson.company_uuid },
                });
                return _super.sendSuccess.call(this, res, "DID successfully set to default.");'''

# ---- 2. buy-virtual-did --------------------------------------------------

OLD_BUY = '''                const sanitizedCallerId = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);'''

NEW_BUY = '''                let sanitizedCallerId = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);
                /* ''' + MARKER + ''': a carrier order has already been placed,
                   so this is never refused. But a company that locked the
                   number its people show keeps that value: the purchase does
                   not overwrite it, and the override attempt is recorded. */
                const c6bLock = yield governedFieldGuard_1.lockDecisionFor({ feature: "display_number", settingsPath: "display_number", auth: { uuid, company_uuid, role: "SYSTEM" }, storedSettings: userDetail.settings, siteUuid: userDetail.site_uuid }, c6bDeps());
                if (c6bLock.enforced && governedFieldGuard_1.materialNumber(userDetail.caller_id) && governedFieldGuard_1.materialNumber(userDetail.caller_id) !== governedFieldGuard_1.materialNumber(sanitizedCallerId)) {
                    yield governedFieldGuard_1.recordGovernedField({
                        action: "buyVirtual",
                        companyUuid: company_uuid,
                        auth: { uuid, company_uuid, role: "SYSTEM" },
                        entityUuid: uuid,
                        summary: "A sign-up number purchase kept the Default Caller ID the company has locked.",
                        changes: { caller_id: { kept: userDetail.caller_id, requested: sanitizedCallerId }, lock: c6bLock.tiers },
                    }, c6bDeps());
                    sanitizedCallerId = userDetail.caller_id;
                }'''

OLD_BUY_WRITE = '''                    User_1.default.update({
                        caller_id: sanitizedCallerId,
                        settings,
                        call_forwarding: callForwarding,
                    }, { where: { uuid }, transaction }),'''

NEW_BUY_WRITE = '''                    /* ''' + MARKER + ''': `settings` here is a generated
                       default blob and it replaces whatever the person had. Run
                       the company's own rules over it first, which is what
                       addMember does at UserController.js:1331 and this path
                       never did, so a company policy is not skipped by anybody
                       who happens to buy their first number. */
                    User_1.default.update({
                        caller_id: sanitizedCallerId,
                        settings: c6bSeeded,
                        call_forwarding: governedFieldGuard_1.withDefaultCallerId(callForwarding, sanitizedCallerId),
                    }, { where: { uuid, company_uuid }, transaction }),'''

OLD_BUY_TXN = '''                transaction = yield database_1.sequelize.transaction();'''

NEW_BUY_TXN = '''                /* ''' + MARKER + ''': the company's rules over the generated
                   defaults, before the transaction opens. Fails OPEN to the
                   generated blob, which is what this path wrote before. */
                let c6bSeeded = settings;
                try {
                    const c6bSeedResult = yield CompanyPolicyService_1.default.seedNewUserSettings({ uuid, company_uuid, db_name: companyDetail.db_name, role: "ADMIN" }, settings, {}, userDetail.site_uuid);
                    if (c6bSeedResult && c6bSeedResult.settings)
                        c6bSeeded = c6bSeedResult.settings;
                }
                catch (c6bSeedError) {
                    console.error("[buyVirtualDid] ''' + MARKER + ''': the company policy could not be read; the generated defaults were used.", c6bSeedError);
                }
                transaction = yield database_1.sequelize.transaction();'''

EDITS = [
    ("require the field guard beside C6's write guard", OLD_REQUIRE, NEW_REQUIRE),
    ("set-default-did: judge the lock and write both homes", OLD_SET_DEFAULT, NEW_SET_DEFAULT),
    ("buy-virtual-did: keep a locked displayed number and record the attempt", OLD_BUY, NEW_BUY),
    ("buy-virtual-did: apply the company's rules to the generated settings", OLD_BUY_TXN, NEW_BUY_TXN),
    ("buy-virtual-did: write the seeded settings, both homes, company-scoped", OLD_BUY_WRITE, NEW_BUY_WRITE),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    target = os.path.join(args.root, REL)
    # A chain refusal names the patcher to run first. "Not my file" and "I broke"
    # must be tellable apart by a deploy script without reading English, so both
    # are exit 3 with the reason on stdout.
    if os.path.isfile(target) and not args.rollback and MARKER not in kit.read(target):
        current = kit.md5_of(target)
        if current == LIVE_MD5:
            print("REFUSING: these are the ORIGINAL live bytes (%s).\n"
                  "Run c5-settings-resolver/patch_c5_did_caller_id.py, then\n"
                  "c6-governed-writers/patchers/patch_c6_did_controller.py, then this one."
                  % LIVE_MD5)
            return 3
        if current == POST_C5_MD5:
            print("REFUSING: these are the post-C5 bytes (%s).\n"
                  "Run c6-governed-writers/patchers/patch_c6_did_controller.py first."
                  % POST_C5_MD5)
            return 3
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6b-governed", needs_guard=False,
                   extra_files=((GUARD_SOURCE, GUARD_REL),))


if __name__ == "__main__":
    raise SystemExit(main())
