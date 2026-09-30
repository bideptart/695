#!/usr/bin/env python3
"""default-api: per-operation permissions on the numbers, sites, contacts and call-queue routers,
in SHADOW mode (audit row 9.4, Section 1 item 15).

Applies to the COMPILED dist on the API host (104.194.8.181):
    dist/middlewares/PermissionGuard.js   RequirePermission gains `options.mode` (per-guard override)
    dist/routers/didRoute.js              11 number routes guarded with virtual_numbers.access.VIRTUAL_NUMBER.action.*
    dist/routers/siteRoute.js             upsert (add/edit) + delete with account_setting.access.SITE.action.*
    dist/routers/contactRoute.js          group upsert/delete, bulk upsert, upsert (add/edit), delete with contact.action.*
    dist/routers/callQueueRoute.js        save (add/edit) + remove with phone_system_action.access.QUEUE.action.*
Mirrors mcm-repos/default-api source of 14 Sep 2026.

Why shadow mode
---------------
PERMISSION_ENFORCE=enforce is already set on this box, and a key the role tree
does not hold is refused ("missing"). Every new guard therefore carries
{ mode: "report" }: it logs `permissionGuard: report mode, would have refused`
with the key, role and route, and lets the call through. After a week of
quiet logs, a follow-up patch drops the override and the guards enforce.
Administrators (system role ADMIN) always pass.

Apply / check
-------------
    python3 patch_permissions_shadow.py --check [DIST_DIR]
    python3 patch_permissions_shadow.py [DIST_DIR]
Idempotent, asserts every anchor once, backs up, node --check's. Then pm2 restart default-api.
Watch:  grep "would have refused" /root/.pm2/logs/default-api-out.log | tail
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_PERM_SHADOW_V1*/"
AUTH = "AuthMiddleware_1.default"
CE = "(0, responseHelper_1.catchErrors)"
RP = "(0, PermissionGuard_1.RequirePermission)"
REQ = MARKER + 'const PermissionGuard_1 = require("../middlewares/PermissionGuard");\n'

GUARD = [
    (
        "const RequirePermission = (key, options = {}) => {",
        MARKER + "const RequirePermission = (key, options = {}) => {",
    ),
]
# the FIRST `const mode = ...` after the RequirePermission head is the one to change (see main)
MODE_OLD = "        const mode = (0, permissionTree_1.permissionMode)(process.env.PERMISSION_ENFORCE);\n"
MODE_NEW = "        const mode = options.mode || (0, permissionTree_1.permissionMode)(process.env.PERMISSION_ENFORCE);\n"

NUM = "virtual_numbers.access.VIRTUAL_NUMBER.action"
def did(path_line, key):
    old = 'didRoute.%s' % path_line
    return old, old.replace(", %s, %s" % (AUTH, CE), ', %s, %s("%s.%s", { mode: "report" }), %s' % (AUTH, RP, NUM, key, CE), 1)

DID = [
    ('const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n',
     'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n' + REQ),
    did('post("/create-order", %s, %s(createOrder));' % (AUTH, CE), "buy"),
    did('delete("/delete-did/:did_number", %s, %s(deleteDIDNumber));' % (AUTH, CE), "release"),
    did('post("/assign-number", %s, %s(assignNumbers));' % (AUTH, CE), "assign_number"),
    did('post("/assign-did/:uuid", %s, %s(assignDid));' % (AUTH, CE), "assign_number"),
    did('post("/remove-assign-did", %s, %s(removeAssignedDid));' % (AUTH, CE), "assign_number"),
    did('post("/remove-forward-call-actions", %s, %s(removeForwardCallAction));' % (AUTH, CE), "remove_forwarding"),
    did('post("/assign-to-ivr", %s, %s(assignToIvr));' % (AUTH, CE), "set_forwarding"),
    did('post("/call-forwarding", %s, %s(callForwarding));' % (AUTH, CE), "set_forwarding"),
    did('get("/release-forwarding/:did_number", %s, %s(releaseDid));' % (AUTH, CE), "remove_forwarding"),
    did('post("/undo-release/:uuid", %s, %s(undoRelease));' % (AUTH, CE), "release"),
    did('patch("/:uuid", %s, %s(update));' % (AUTH, CE), "update_forwarding"),
]
SITES = "account_setting.access.SITE.action"
SITE = [
    ('const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n',
     'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n' + REQ),
    ('siteRoute.post("/upsert/:uuid?", %s, %s(upsert));' % (AUTH, CE),
     'siteRoute.post("/upsert/:uuid?", %s, (req, res, next) => %s(req && req.params && req.params.uuid ? "%s.edit" : "%s.add", { mode: "report" })(req, res, next), %s(upsert));' % (AUTH, RP, SITES, SITES, CE)),
    ('siteRoute.delete("/delete/:uuid", %s, %s(rDelete));' % (AUTH, CE),
     'siteRoute.delete("/delete/:uuid", %s, %s("%s.delete", { mode: "report" }), %s(rDelete));' % (AUTH, RP, SITES, CE)),
]
CON = "contact.action"
CONTACT = [
    ('const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n',
     'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n' + REQ),
    ('contactRoute.post("/group/upsert", %s, %s(groupUpsert));' % (AUTH, CE), 'contactRoute.post("/group/upsert", %s, %s("%s.edit", { mode: "report" }), %s(groupUpsert));' % (AUTH, RP, CON, CE)),
    ('contactRoute.post("/group/delete", %s, %s(groupDelete));' % (AUTH, CE), 'contactRoute.post("/group/delete", %s, %s("%s.delete", { mode: "report" }), %s(groupDelete));' % (AUTH, RP, CON, CE)),
    ('contactRoute.post("/bulk/upsert", %s, %s(bulkUpsert));' % (AUTH, CE), 'contactRoute.post("/bulk/upsert", %s, %s("%s.add", { mode: "report" }), %s(bulkUpsert));' % (AUTH, RP, CON, CE)),
    ('contactRoute.post("/upsert", %s, %s(upsert));' % (AUTH, CE), 'contactRoute.post("/upsert", %s, (req, res, next) => %s(req && req.body && req.body.uuid ? "%s.edit" : "%s.add", { mode: "report" })(req, res, next), %s(upsert));' % (AUTH, RP, CON, CON, CE)),
    ('contactRoute.delete("/delete", %s, %s(deleteContact));' % (AUTH, CE), 'contactRoute.delete("/delete", %s, %s("%s.delete", { mode: "report" }), %s(deleteContact));' % (AUTH, RP, CON, CE)),
]
Q = "phone_system_action.access.QUEUE.action"
QUEUE = [
    ('const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n',
     'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n' + REQ),
    ('callQueueRoute.post("/save", validate(saveCallQueue), auth, catchErrors(Main.callQueueSave));',
     'callQueueRoute.post("/save", validate(saveCallQueue), auth, (req, res, next) => %s(req && req.body && req.body.uuid ? "%s.edit" : "%s.add", { mode: "report" })(req, res, next), catchErrors(Main.callQueueSave));' % (RP, Q, Q)),
    ('callQueueRoute.delete("/remove", validate(RemoveCallQueue), auth, catchErrors(Main.removeCallQueue));',
     'callQueueRoute.delete("/remove", validate(RemoveCallQueue), auth, %s("%s.delete", { mode: "report" }), catchErrors(Main.removeCallQueue));' % (RP, Q)),
]
FILES = [
    ("middlewares/PermissionGuard.js", GUARD),
    ("routers/didRoute.js", DID),
    ("routers/siteRoute.js", SITE),
    ("routers/contactRoute.js", CONTACT),
    ("routers/callQueueRoute.js", QUEUE),
]


def patch_guard(text):
    head = text.index("const RequirePermission = (key, options = {}) => {")
    first = text.index(MODE_OLD, head)
    return text[:first] + MODE_NEW + text[first + len(MODE_OLD):]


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
        if rel.endswith("didRoute.js") and "MCM_NUMBER_POOL_V1" not in text:
            # Both patches edit the release-forwarding line; the pool patch anchors on the
            # original text, so it must go first. Refusing here keeps that order honest.
            print("apply patch_number_pool.py FIRST (its anchor in didRoute.js would be lost) - refusing")
            return 3
        if MARKER in text:
            # Already applied - but the undo-release guard may still be missing if the
            # pool patch came later. That one edit is applied on its own in that case.
            late = [(o, n) for o, n in edits if "/undo-release/" in o and text.count(o) == 1]
            if late:
                text = text.replace(late[0][0], late[0][1], 1)
                tmp = path + ".permshadow.tmp.js"
                open(tmp, "w", encoding="utf-8").write(text)
                if subprocess.call(["node", "--check", tmp]) == 0 and not check:
                    shutil.copy2(path, "%s.bak-permshadow-late-%s" % (path, time.strftime("%Y%m%d-%H%M%S")))
                    os.replace(tmp, path)
                    print("applied the late undo-release guard:", path)
                else:
                    os.remove(tmp)
                    print(("would apply" if check else "FAILED node --check for") + " the late undo-release guard:", path)
            states.add("applied")
        else:
            for o, _n in edits:
                c = text.count(o)
                if c != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, c, o[:70]))
                    return 3
            if rel.endswith("PermissionGuard.js"):
                if text.count(MODE_OLD) != 2:
                    print("PermissionGuard.js: expected two mode lines, found", text.count(MODE_OLD))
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
        print("check ok: every anchor found once in all 5 files; not applied")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for o, n in edits:
            text = text.replace(o, n, 1)
        if rel.endswith("PermissionGuard.js"):
            text = patch_guard(text)
        tmp = os.path.join(dist, rel) + ".permshadow.tmp.js"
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
        shutil.copy2(path, "%s.bak-permshadow-%s" % (path, stamp))
        os.replace(path + ".permshadow.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-permshadow-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
