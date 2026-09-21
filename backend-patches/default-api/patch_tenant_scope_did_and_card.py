"""K-1..K-6 - stop one company editing another company's phone numbers and cards.

Applied to the COMPILED dist on 181 (104.194.8.181, hostname `reliablesite`):

    dist/controllers/DID/DidController.js
    dist/controllers/Ai/AIController.js
    dist/controllers/DID/DidwwControllerOwn.js
    dist/controllers/Card/CardController.js

This is a tenant-isolation fix. It is NOT a permission change: nothing here
alters who may do what inside their own company. It only stops a caller
reaching rows that belong to a different company.

WHY THIS FILE EXISTS AND WHAT IT DOES **NOT** DUPLICATE
-------------------------------------------------------
Three branches already carry tenant-scoping work and none of them touches the
numbers surface:

  * `fix/tenant-scoping-site-and-company-settings` `7b1f8ba` - `sites` and
    company settings. `patch_site_tenant_scope.py` covers the site duplicate
    check, update AND delete. **Do not rebuild it here.** It is not deployed
    (proof in the lane K report), but it is built.
  * `security/service-hardening-20260920` `7bef619` - tenant-api's open bind
    and the default-api -> tenant-api header. Different service.
  * `security/lane-c-people-access-20260920` `ae29c53` - the unauthenticated
    `POST /api/user/info/via/email` and the custom-role ceiling.

What nobody had looked at is `did_numbers`: one central table, keyed by a uuid
that is global across all 82 tenants, mutated from four routes that carry no
company scope at all.

WHAT IS WRONG - READ FROM THE RUNNING BYTES ON 181, 20 Sep 2026
----------------------------------------------------------------
Process `default-api` pid 3205044 started Sun 20 Sep 07:46:18 UTC. Every file
below has an mtime EARLIER than that, so what is on disk is what is running.

dist/controllers/DID/DidController.js   md5 dc6853b4626485df58c47b2fa57bf53f

    :439  undoRelease   DIDNumber.update  where {uuid, company_uuid}   SCOPED
    :460  update        DIDNumber.update  where {uuid, company_uuid}   SCOPED
    :483  release       DIDNumber.update  where {uuid}                 NOT
    :871  callForwarding DIDNumber.update where {uuid}                 NOT
    :883  callForwarding User.update      where {caller_id IN [...]}   NOT
    :1063 removeForwardCallAction findOne where {uuid}                 NOT
    :1091 removeForwardCallAction User.update where {caller_id IN}     NOT
    :1124 setDefaultDid User.update       where {uuid} FROM req.auth   SAFE

The controls matter more than the defects. `undoRelease` and `update` are in
the SAME FILE, on the SAME MODEL, doing the SAME Sequelize operation, and both
carry `company_uuid`. `setDefaultDid` looks unscoped to a grep and is not - its
`uuid` comes from `req.auth`, not from the request body. So the absence at 483,
871, 883, 1063 and 1091 is a real difference in shape, not a search artefact,
and it was checked one handler at a time rather than counted.

dist/controllers/Ai/AIController.js     md5 a58e6e07ac48bb6885da80b7b0f92b0d
    :4996 addDidToReceptionist DIDNumber.update where {uuid: did_uuid} NOT
    The AI agent itself IS scoped - `AiMongoService.findAgent(userData, ...)`.
    The phone number is not. So the agent check passing tells you nothing about
    who owns the number being pointed at it.

dist/controllers/DID/DidwwControllerOwn.js md5 30cf31b36b60f7b6cc8db5d45154b6c6
    :1450 deleteDIDNumber DIDNumber.update  where {did_number, company_uuid}
          ALREADY SCOPED on 15 Sep 2026 - left alone.
    :1454 deleteDIDNumber User.update where {caller_id: did_number}    NOT
          The number half was fixed and the caller_id half was missed.

dist/controllers/Card/CardController.js md5 6a5ecd9560b6899ae59933a0059f5a36
    :185  setDefaultCard Card.update  where {card_id, company_uuid}    SCOPED
    :245  deleteCard     Card.destroy where {card_id}                  NOT
          There IS a scoped read above it, so this is defence in depth rather
          than an open door - see "severity" below. It is fixed because the
          scoped sibling two methods up proves the shape is available.

WHAT AN ATTACKER GETS TODAY
---------------------------
All five routes sit behind `AuthMiddleware` only, or behind a `RequirePermission`
in `{ mode: "report" }`, which records and does not refuse. So any signed-in
user of any of the 82 tenants can, with a number's uuid:

  GET  /api/numbers/release/:uuid          erase that number's inbound routing
  POST /api/did/call-forwarding            rewrite that number's inbound routing
  POST /api/did/remove-forward-call-actions erase that number's inbound routing
  POST /api/ai/receptionist/add-did        point that number at THEIR OWN AI agent

The last one is the sharpest: it does not merely break another company's
number, it redirects that company's incoming calls to the attacker's AI agent.

`did_numbers.uuid` is a v4 uuid and is not guessable by brute force. That
bounds the likelihood - it does not remove the hole. A uuid is not a secret:
it travels in URLs, in exports, in support tickets, in browser history, and in
this platform's own `forward_call_actions` payloads. Access control must not
rest on it.

The two `User.update({caller_id:null})` writes are a different and broader
shape. They match on the DIGITS OF A PHONE NUMBER across the whole `users`
table with no company scope, so they need no uuid at all. A number legitimately
released in company A nulls the caller ID of anybody in companies B..Z whose
stored caller_id is that digit string. That is a cross-tenant write reachable
without any attack, purely as a side effect of ordinary use.

WHAT THIS PATCH CHANGES
-----------------------
1. `release` - reads `company_uuid` from `req.auth`, carries it in the WHERE,
   and returns 404 "Number not found." when nothing matched. Previously it
   reported success having changed nothing, which hid both the attack and any
   genuine mistake.
2. `callForwarding` - the ownership pre-read and the write both carry
   `company_uuid`. The refusal is 404, not 403: a caller who does not own the
   number should not have its existence confirmed.
3. `removeForwardCallAction` - same, on its pre-read.
4. `addDidToReceptionist` - the DID update carries `company_uuid` and the
   handler refuses with 404 when no row matched, so a number in another company
   can no longer be attached to an AI agent.
5. The three `User.update({caller_id: null})` writes (callForwarding,
   removeForwardCallAction, deleteDIDNumber) each gain `company_uuid`.
6. `deleteCard` - the destroy carries `company_uuid`, matching the scoped read
   directly above it and the scoped `setDefaultCard` update above that.

WHAT THIS PATCH DOES NOT CHANGE
-------------------------------
- **No guard mode is touched.** The report-mode `RequirePermission` on these
  routes stays exactly as it is. Turning report mode into enforce mode changes
  who may do what and is the owner's decision, not this patch's.
- `RequireAdminRole` is not added anywhere.
- `deleteDIDNumber`'s number scope (15 Sep) is left alone; only its missed
  caller_id half is fixed.
- `setDefaultDid`, `undoRelease` and `update` are untouched - already correct.
- No schema change, no migration, no data is read or written by this script.
- Nothing about `sites`. That is the other branch's patch and applying both is
  expected; they touch different files.

PRECONDITION - CHECK BEFORE APPLYING
------------------------------------
`did_numbers.company_uuid` must be populated for every live row, or a number
whose company_uuid is NULL becomes unreachable to its own owner. Run on 181:

    SELECT COUNT(*) FROM did_numbers WHERE company_uuid IS NULL
      AND deleted_at IS NULL;                        -- expect 0
    SELECT COUNT(*) FROM did_numbers WHERE deleted_at IS NULL;  -- control, >0

A zero from the first query means nothing unless the second returns a non-zero
control. This check is recorded as OWED, not as done: it is a read against
customer data and was not run by the engineer who wrote this patch.

Usage
-----
    python3 patch_tenant_scope_did_and_card.py [DIST_ROOT]          # dry run. THE DEFAULT.
    python3 patch_tenant_scope_did_and_card.py --apply [DIST_ROOT]  # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

Idempotent: a second run finds the marker, prints ALREADY APPLIED, writes
nothing and leaves every md5 unchanged. Every edited file is backed up next to
itself as `<name>.bak-tenantscopedid-<timestamp>` before the first write.
"""

import hashlib
import os
import shutil
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
MARKER = "MCM_TENANT_SCOPE_DID_V1"

# --------------------------------------------------------------------------
# Each edit is (relative file, description, exact old text, exact new text).
# The old text is quoted verbatim from the running bytes on 181. If it does not
# match byte for byte the script refuses to write anything at all, because a
# near-miss means the deployed build moved and a blind replace would corrupt it.
# --------------------------------------------------------------------------

DID = "controllers/DID/DidController.js"
AI = "controllers/Ai/AIController.js"
DIDWW = "controllers/DID/DidwwControllerOwn.js"
CARD = "controllers/Card/CardController.js"

EDITS = [
    (
        DID,
        "release: scope the routing wipe to the caller's company, and 404 when nothing matched",
        """            const { uuid } = req.params;
            let transaction = yield database_1.sequelize.transaction();
            try {
                yield DIDNumber_1.default.update({ forward_call_actions: null }, { where: { uuid } });
                yield transaction.commit();
""",
        """            const { uuid } = req.params;
            /* MCM_TENANT_SCOPE_DID_V1 - `uuid` is the primary key of
               `did_numbers` and is global across all 82 tenants, so this used
               to let any signed-in user of any company erase the inbound
               routing of any number on the platform. The route carries
               AuthMiddleware and nothing else.

               An explicit ownership pre-read is used rather than Sequelize's
               affected-row count, because MySQL reports CHANGED rows, not
               MATCHED rows, unless the connection sets `foundRows` - and
               `config/database.ts` does not. Releasing a number whose routing
               is already null would otherwise return 0 and be wrongly refused.
               The scoped WHERE on the write is what actually closes the hole;
               the pre-read is what makes a refusal visible instead of a silent
               success that changed nothing. */
            const { company_uuid } = (req.auth || {});
            const ownedDid = yield DIDNumber_1.default.findOne({
                where: { uuid, company_uuid },
                attributes: ["uuid"],
            });
            if (!ownedDid) {
                return _super.sendError.call(this, res, "Number not found.", null, 404);
            }
            let transaction = yield database_1.sequelize.transaction();
            try {
                yield DIDNumber_1.default.update({ forward_call_actions: null }, { where: { uuid, company_uuid } });
                yield transaction.commit();
""",
    ),
    (
        DID,
        "callForwarding: scope the ownership pre-read",
        """            const { uuid, forward_call_actions } = value;
            const oldRecord = yield DIDNumber_1.default.findOne({
                where: { uuid },
                raw: true, // optional (plain object)
            });
""",
        """            const { uuid, forward_call_actions } = value;
            /* MCM_TENANT_SCOPE_DID_V1 - this read used to find a number in ANY
               company, and everything below it trusted the row it returned, so
               one company could rewrite another company's inbound routing.
               Scoped to the caller's company; a number belonging to someone
               else now falls through to the same "not found" path as a uuid
               that does not exist, which is deliberate - a caller who does not
               own the number should not have its existence confirmed. */
            const oldRecord = yield DIDNumber_1.default.findOne({
                where: { uuid, company_uuid: (userData || {}).company_uuid },
                raw: true, // optional (plain object)
            });
""",
    ),
    (
        DID,
        "callForwarding: scope the write itself as well as the pre-read",
        """                }, {
                    where: { uuid }, // Condition to match the record
                });
                const oldDidNumber = String((_b = oldRecord === null || oldRecord === void 0 ? void 0 : oldRecord.did_number) !== null && _b !== void 0 ? _b : "").trim();
""",
        """                }, {
                    /* MCM_TENANT_SCOPE_DID_V1 - belt and braces. The pre-read
                       above already refuses another company's number; carrying
                       company_uuid here too means the hole stays shut even if a
                       later edit drops the pre-read. */
                    where: { uuid, company_uuid: (userData || {}).company_uuid }, // Condition to match the record
                });
                const oldDidNumber = String((_b = oldRecord === null || oldRecord === void 0 ? void 0 : oldRecord.did_number) !== null && _b !== void 0 ? _b : "").trim();
""",
    ),
    (
        DID,
        "callForwarding: the caller-id wipe matched every company, not just this one",
        """                const callerIdCandidates = Array.from(new Set([oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }
""",
        """                const callerIdCandidates = Array.from(new Set([oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /* MCM_TENANT_SCOPE_DID_V1 - this matched on the digits of a
                       phone number across the WHOLE users table. Nobody had to
                       attack it: routing a number in company A nulled the
                       caller ID of anyone in companies B..Z holding the same
                       digits. Scoped to the company that owns the number. */
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            company_uuid: (userData || {}).company_uuid,
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }
""",
    ),
    (
        DID,
        "removeForwardCallAction: scope the ownership pre-read",
        """                const { uuid } = req.body;
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        uuid: uuid,
                    },
                });
""",
        """                const { uuid } = req.body;
                /* MCM_TENANT_SCOPE_DID_V1 - unscoped, so any signed-in user
                   holding any number's uuid could erase that number's inbound
                   routing. The row this returns is saved a few lines below. */
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        uuid: uuid,
                        company_uuid: (userData || {}).company_uuid,
                    },
                });
""",
    ),
    (
        DID,
        "removeForwardCallAction: the caller-id wipe matched every company",
        """                const callerIdCandidates = Array.from(new Set([didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }
""",
        """                const callerIdCandidates = Array.from(new Set([didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /* MCM_TENANT_SCOPE_DID_V1 - see callForwarding above: this
                       matched phone-number digits across the whole users table
                       with no company scope. */
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            company_uuid: (userData || {}).company_uuid,
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }
""",
    ),
    (
        AI,
        "addDidToReceptionist: the AI agent was scoped and the phone number was not",
        """                    yield DIDNumber_1.default.update({
                        forward_call_actions: JSON.stringify(forward_call_actions),
                        site_uuid: (_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.did_info) === null || _a === void 0 ? void 0 : _a.site,
                    }, {
                        where: { uuid: did_uuid }, // Condition to match the record
                    });
""",
        """                    /* MCM_TENANT_SCOPE_DID_V1 - `findAgent` above is scoped
                       to the caller (it takes userData), but the NUMBER was
                       not. So a signed-in user of any company could point ANY
                       company's number at their own AI agent and receive that
                       company's incoming calls. This is the sharpest of the
                       numbers holes: it redirects live traffic rather than
                       merely breaking it. Scoped, and refused when no row
                       matched so the caller is not told it worked. The
                       ownership pre-read is used rather than an affected-row
                       count for the reason given in `release` above: MySQL
                       reports changed rows, not matched rows. */
                    const ownedDid = yield DIDNumber_1.default.findOne({
                        where: { uuid: did_uuid, company_uuid: (userData || {}).company_uuid },
                        attributes: ["uuid"],
                    });
                    if (!ownedDid) {
                        return response.status(404).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Number not found`,
                            },
                        }));
                    }
                    yield DIDNumber_1.default.update({
                        forward_call_actions: JSON.stringify(forward_call_actions),
                        site_uuid: (_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.did_info) === null || _a === void 0 ? void 0 : _a.site,
                    }, {
                        where: { uuid: did_uuid, company_uuid: (userData || {}).company_uuid }, // Condition to match the record
                    });
""",
    ),
    (
        DIDWW,
        "deleteDIDNumber: the number half was scoped on 15 Sep, the caller-id half was missed",
        """                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
""",
        """                /* MCM_TENANT_SCOPE_DID_V1 - the DIDNumber update above was
                   scoped on 15 Sep 2026; this second write was left matching
                   caller_id across every company. Same fix, same reason. */
                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: scopeCompany ? { caller_id: did_number, company_uuid: scopeCompany } : { caller_id: did_number } } // Matching records
                );
""",
    ),
    (
        CARD,
        "deleteCard: the read was scoped and the destroy was not",
        """                yield Card_1.default.destroy({ where: { card_id: card_id } });
""",
        """                /* MCM_TENANT_SCOPE_DID_V1 - the findOne above is scoped to
                   the caller's company and `setDefaultCard` scopes its update
                   the same way, so the shape was available and this one write
                   simply missed it. Defence in depth rather than an open door:
                   the scoped read already refuses a card the caller does not
                   own. It is fixed because a destroy keyed on a value that is
                   not unique across tenants must never be the last word. */
                yield Card_1.default.destroy({ where: { card_id: card_id, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid } });
""",
    ),
]


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def main(argv):
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in argv
    args = [a for a in argv if not a.startswith("--")]
    dist = args[0] if args else DIST_DEFAULT

    files = sorted({rel for rel, _, _, _ in EDITS})
    for rel in files:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("REFUSED: missing %s" % path)
            return 2

    # Idempotency: the marker in every target file means the work is done.
    marked = [rel for rel in files
              if MARKER in open(os.path.join(dist, rel), encoding="utf-8", errors="replace").read()]
    if len(marked) == len(files):
        print("ALREADY APPLIED - %s present in all %d files. Nothing written." % (MARKER, len(files)))
        for rel in files:
            print("  %s  %s" % (md5(os.path.join(dist, rel)), rel))
        return 0
    if marked:
        print("REFUSED: partially applied. %s is in %d of %d files: %s" % (MARKER, len(marked), len(files), ", ".join(marked)))
        print("Restore from the .bak-tenantscopedid-* copies and start again.")
        return 3

    # Dry run every edit against an in-memory copy first. Nothing is written
    # unless every single anchor matches exactly once.
    buffers = {rel: open(os.path.join(dist, rel), encoding="utf-8").read() for rel in files}
    for rel, desc, old, new in EDITS:
        count = buffers[rel].count(old)
        if count != 1:
            print("REFUSED: anchor matched %d times (expected 1) in %s" % (count, rel))
            print("         edit: %s" % desc)
            print("         The deployed build has moved. Re-read it before patching.")
            return 4
        buffers[rel] = buffers[rel].replace(old, new, 1)

    print("All %d anchors matched exactly once across %d files." % (len(EDITS), len(files)))
    for rel, desc, _, _ in EDITS:
        print("  %-38s %s" % (rel.split("/")[-1], desc))

    if check_only:
        print("--check: nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.bak-tenantscopedid-%s" % (path, stamp)
        shutil.copy2(path, backup)
        print("backup %s  ->  %s" % (md5(path), os.path.basename(backup)))
    for rel in files:
        path = os.path.join(dist, rel)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(buffers[rel])
        print("wrote  %s  %s" % (md5(path), rel))

    print("")
    print("APPLIED. The process has NOT been restarted - this patch changes files")
    print("on disk only. Until default-api restarts, the old bytes are still")
    print("serving traffic. The restart is the owner's developer's to perform.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
