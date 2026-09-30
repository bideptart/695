#!/usr/bin/env python3
"""default-api: the configuration-change log, server half (audit row 9.10, Section 1 item 9).

Applies to the COMPILED dist on the API host (104.194.8.181):
    NEW  services/AuditLogService.js, controllers/AuditLogController.js,
         routers/auditRoute.js, helpers/auditDiff.js, models/CompanyAuditLog.js,
         models/request/ICompanyAuditLogAttributes.js, middlewares/AuditTrail.js
         (compiled from mcm-repos/default-api source with tsc + tsc-alias; the
         files ship beside this script in ./audit-trail/ and are copied verbatim)
    EDIT app.js                     mount GET /api/audit/log
    EDIT routers/{user,did,number,site,roles,sipDevice,media}Route.js
                                    `<router>.use(AuditTrail(<RULES>))` right after
                                    the router is created

What it does
------------
Every successful admin change on those routers (people add/edit/remove/restore/
role, roles, number buy/assign/forward/label/release, locations, desk phones)
and every recording play is written to `company_audit_logs` (created on first
use) with who, when, which entity, the request body as "after" (secrets hidden,
values clipped) and the client IP. GET /api/audit/log (admin-only) reads it;
the website's Company Rules > Change log shows it. A failed log write never
fails the request.

Apply / check
-------------
    python3 patch_audit_trail.py --check [DIST_DIR]
    python3 patch_audit_trail.py [DIST_DIR]
Idempotent, asserts every anchor exactly once, backs up each edited file to
<file>.bak-audittrail-<stamp>, node --check's every written file, refuses on
drift. Then: pm2 restart default-api.
"""
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PAYLOAD = os.path.join(HERE, "audit-trail")
DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_AUDIT_TRAIL_V1*/"

NEW_FILES = [
    "services/AuditLogService.js",
    "controllers/AuditLogController.js",
    "routers/auditRoute.js",
    "helpers/auditDiff.js",
    "models/CompanyAuditLog.js",
    "models/request/ICompanyAuditLogAttributes.js",
    "middlewares/AuditTrail.js",
]

APP_EDITS = [
    (
        'const sipDeviceRoute_1 = __importDefault(require("./routers/sipDeviceRoute"));\n',
        'const sipDeviceRoute_1 = __importDefault(require("./routers/sipDeviceRoute"));\n'
        + MARKER + 'const auditRoute_1 = __importDefault(require("./routers/auditRoute"));\n',
    ),
    (
        '    app.use("/api/desk-phones", sipDeviceRoute_1.default);\n',
        '    app.use("/api/desk-phones", sipDeviceRoute_1.default);\n'
        '    app.use("/api/audit", auditRoute_1.default);\n',
    ),
]

# (file, router variable, rules export)
ROUTERS = [
    ("routers/userRoute.js", "userRoute", "PEOPLE_RULES"),
    ("routers/didRoute.js", "didRoute", "NUMBER_RULES"),
    ("routers/numberRoute.js", "numberRoute", "NUMBER_RELEASE_RULES"),
    ("routers/siteRoute.js", "siteRoute", "SITE_RULES"),
    ("routers/rolesRoute.js", "roleRoute", "ROLE_RULES"),
    ("routers/sipDeviceRoute.js", "sipDeviceRoute", "DESK_PHONE_RULES"),
    ("routers/mediaRoute.js", "mediaRoute", "MEDIA_RULES"),
]


def router_edit(var, rules):
    old = "const %s = express_1.default.Router();\n" % var
    new = (
        old
        + MARKER
        + 'const AuditTrail_1 = require("../middlewares/AuditTrail");\n'
        + "%s.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.%s));\n" % (var, rules)
    )
    return old, new


def node_check(path):
    return subprocess.call(["node", "--check", path]) == 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    dist = args[0] if args else DEFAULT_DIST
    for rel in NEW_FILES:
        if not os.path.isfile(os.path.join(PAYLOAD, rel)):
            print("payload missing:", rel)
            return 2
    edits = [("app.js", APP_EDITS)] + [(f, [router_edit(v, r)]) for f, v, r in ROUTERS]
    texts = {}
    states = set()
    for rel, pairs in edits:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if MARKER in text:
            for _old, new in pairs:
                if new not in text:
                    print("DRIFT in %s: marker present but an edit is missing" % rel)
                    return 3
            states.add("applied")
        else:
            for old, _new in pairs:
                n = text.count(old)
                if n != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, n, old[:70]))
                    return 3
            states.add("fresh")
        texts[rel] = text
    new_present = all(os.path.isfile(os.path.join(dist, rel)) for rel in NEW_FILES)
    if states == {"applied"} and new_present:
        print("already applied:", dist)
        return 0
    if len(states) > 1:
        print("MIXED state: some files patched, some not - refusing")
        return 3
    if check:
        print("check ok: %d new files to add, %d files to edit; not applied" % (len(NEW_FILES), len(edits)))
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    # new files first (they have no anchors and are safe to leave if a later step aborts)
    for rel in NEW_FILES:
        dst = os.path.join(dist, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if os.path.isfile(dst):
            shutil.copy2(dst, "%s.bak-audittrail-%s" % (dst, stamp))
        shutil.copy2(os.path.join(PAYLOAD, rel), dst)
        if not node_check(dst):
            print("node --check failed on new file", rel)
            return 4
        print("added:", dst)
    staged = []
    for rel, pairs in edits:
        text = texts[rel]
        for old, new in pairs:
            text = text.replace(old, new, 1)
        tmp = os.path.join(dist, rel) + ".audittrail.tmp.js"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(text)
        if not node_check(tmp):
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel, "- edits not applied (new files stay, unused)")
            return 4
        staged.append((rel, tmp))
    for rel, tmp in staged:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-audittrail-%s" % (path, stamp))
        os.replace(tmp, path)
        print("edited:", path)
    print("backups: *.bak-audittrail-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
