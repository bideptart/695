#!/usr/bin/env python3
"""default-api: the number pool - 30-day cooling-off on Release with Undo, and a 30-number cap per person
(audit rows 1.2 / 1.12, Section 1 item 13).

Applies to the COMPILED dist on the API host (104.194.8.181):
    dist/controllers/DID/DidwwControllerOwn.js   deleteDIDNumber: no immediate carrier release
    dist/controllers/DID/DidController.js        MAX/COOLING constants, cap in assignDid,
                                                 new pendingRelease + undoRelease methods
    dist/routers/didRoute.js                     GET /api/did/pending-release, POST /api/did/undo-release/:uuid
Mirrors mcm-repos/default-api source of 14 Sep 2026.

What changes
------------
1. Release (DELETE /api/did/delete-did/:number) takes the number out of service
   at once - routing, owner and caller ID cleared, hidden from every list - but
   no longer calls the carrier. The row sits soft-deleted for 30 days; the
   existing nightly cleanupDeletedDIDNumbersCron releases it at the carrier and
   archives it after that, exactly as it already does for soft-deleted rows
   (before, the same row was released twice: here and a month later).
2. GET /api/did/pending-release lists a company's numbers inside their 30 days
   with release_on / days_left; POST /api/did/undo-release/:uuid brings one back
   (unassigned, unrouted).
3. assignDid refuses when the person already holds 30 numbers.

Apply / check
-------------
    python3 patch_number_pool.py --check [DIST_DIR]
    python3 patch_number_pool.py [DIST_DIR]
Idempotent, asserts every anchor once, backs up, node --check's. Then pm2 restart default-api.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_NUMBER_POOL_V1*/"

OWN = [
    (
        '                const fetchedId = yield (0, didHelper_1.findDidNumber)(did_number);\n'
        '                yield (0, didHelper_1.releaseDidNumber)(fetchedId);\n'
        '                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null }, { where: { did_number } });\n',
        '                ' + MARKER + '// Cooling-off: out of service now, given back to the carrier by the\n'
        '                // nightly cleanup cron after 30 days; Numbers > Released offers Undo until then.\n'
        '                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { did_number } });\n',
    ),
    (
        '                return _super.sendSuccess.call(this, res, "DID released successfully.");\n',
        '                return _super.sendSuccess.call(this, res, "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.");\n',
    ),
]

CTRL = [
    (
        'const findCountryInfo = (countryValue) => __awaiter(',
        MARKER + 'const MAX_NUMBERS_PER_PERSON = 30;\nconst RELEASE_COOLING_OFF_DAYS = 30;\n'
        'const findCountryInfo = (countryValue) => __awaiter(',
    ),
    (
        '            if (findUser) {\n                if (type == "re-assign") {',
        '            if (findUser) {\n'
        '                const heldCount = yield DIDNumber_1.default.count({ where: { user_uuid: uuid, company_uuid } });\n'
        '                if (heldCount >= MAX_NUMBERS_PER_PERSON) {\n'
        '                    return _super.sendError.call(this, res, `${findUser.first_name || "This person"} already has ${MAX_NUMBERS_PER_PERSON} numbers, which is the most one person can hold. Take one away first.`);\n'
        '                }\n'
        '                if (type == "re-assign") {',
    ),
    (
        '    update(req, res) {\n        const _super = Object.create(null, {\n            sendError: { get: () => super.sendError },\n            sendSuccess: { get: () => super.sendSuccess }\n        });',
        '    pendingRelease(req, res) {\n'
        '        const _super = Object.create(null, {\n'
        '            sendSuccess: { get: () => super.sendSuccess }\n'
        '        });\n'
        '        return __awaiter(this, void 0, void 0, function* () {\n'
        '            const { company_uuid } = req.auth;\n'
        '            const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);\n'
        '            const rows = yield DIDNumber_1.default.findAll({\n'
        '                where: { company_uuid, deleted_at: { [sequelize_1.Op.not]: null, [sequelize_1.Op.gt]: cutoff } },\n'
        '                attributes: ["uuid", "did_number", "did_name", "did_type", "did_country", "deleted_at"],\n'
        '                order: [["deleted_at", "DESC"]],\n'
        '                paranoid: false,\n'
        '            });\n'
        '            const result = rows.map((row) => {\n'
        '                const deletedAt = new Date(row.deleted_at);\n'
        '                const releaseOn = new Date(deletedAt.getTime() + RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);\n'
        '                return {\n'
        '                    uuid: row.uuid, did_number: row.did_number, did_name: row.did_name, did_type: row.did_type, did_country: row.did_country,\n'
        '                    released_at: deletedAt.toISOString(), release_on: releaseOn.toISOString(),\n'
        '                    days_left: Math.max(0, Math.ceil((releaseOn.getTime() - Date.now()) / (24 * 60 * 60 * 1000))),\n'
        '                };\n'
        '            });\n'
        '            return _super.sendSuccess.call(this, res, "Success", { rows: result, cooling_off_days: RELEASE_COOLING_OFF_DAYS });\n'
        '        });\n'
        '    }\n'
        '    undoRelease(req, res) {\n'
        '        const _super = Object.create(null, {\n'
        '            sendError: { get: () => super.sendError },\n'
        '            sendSuccess: { get: () => super.sendSuccess }\n'
        '        });\n'
        '        return __awaiter(this, void 0, void 0, function* () {\n'
        '            const { company_uuid } = req.auth;\n'
        '            const { uuid } = req.params;\n'
        '            const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);\n'
        '            const row = yield DIDNumber_1.default.findOne({\n'
        '                where: { uuid, company_uuid, deleted_at: { [sequelize_1.Op.not]: null, [sequelize_1.Op.gt]: cutoff } },\n'
        '                paranoid: false,\n'
        '            });\n'
        '            if (!row) {\n'
        '                return _super.sendError.call(this, res, "That number is not waiting to be released, or its 30 days are over and it has gone back to the carrier.", null, 404);\n'
        '            }\n'
        '            yield DIDNumber_1.default.update({ deleted_at: null }, { where: { uuid, company_uuid }, paranoid: false });\n'
        '            return _super.sendSuccess.call(this, res, `${row.did_number} is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.`);\n'
        '        });\n'
        '    }\n'
        '    update(req, res) {\n        const _super = Object.create(null, {\n            sendError: { get: () => super.sendError },\n            sendSuccess: { get: () => super.sendSuccess }\n        });',
    ),
]

ROUTE = [
    (
        'releasedNumberListing, update, } = new DidController_1.default();',
        'releasedNumberListing, update, pendingRelease, undoRelease, } = new DidController_1.default();' + MARKER,
    ),
    (
        'didRoute.get("/release-forwarding/:did_number", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(releaseDid));\n',
        'didRoute.get("/release-forwarding/:did_number", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(releaseDid));\n'
        'didRoute.get("/pending-release", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(pendingRelease));\n'
        'didRoute.post("/undo-release/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(undoRelease));\n',
    ),
]

FILES = [
    ("controllers/DID/DidwwControllerOwn.js", OWN),
    ("controllers/DID/DidController.js", CTRL),
    ("routers/didRoute.js", ROUTE),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    dist = args[0] if args else DEFAULT_DIST
    texts, states = {}, set()
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if MARKER in text:
            for _o, n in edits:
                if n not in text:
                    print("DRIFT in", rel)
                    return 3
            states.add("applied")
        else:
            for o, _n in edits:
                c = text.count(o)
                if c != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, c, o[:60]))
                    return 3
            states.add("fresh")
        texts[rel] = text
    if states == {"applied"}:
        print("already applied:", dist)
        return 0
    if len(states) > 1:
        print("MIXED state - refusing")
        return 3
    if check:
        print("check ok: every anchor found once in all 3 files; not applied")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for o, n in edits:
            text = text.replace(o, n, 1)
        tmp = os.path.join(dist, rel) + ".numberpool.tmp.js"
        open(tmp, "w", encoding="utf-8").write(text)
        if subprocess.call(["node", "--check", tmp]) != 0:
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel)
            return 4
        staged.append(tmp)
    for rel, _e in FILES:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-numberpool-%s" % (path, stamp))
        os.replace(path + ".numberpool.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-numberpool-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
