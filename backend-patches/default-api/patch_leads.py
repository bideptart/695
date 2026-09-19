#!/usr/bin/env python3
"""default-api: sales-lead capture on /get-started sign-up.

Applies to the COMPILED dist on the API host (mcm-api-new):
    NEW  models/SignupLead.js, services/LeadsService.js,
         controllers/Admin/LeadsController.js, routers/Admin/leadsRoute.js
         (plain CommonJS, hand-written to match this repo's compiled-JS
         convention - not produced by tsc. The files ship beside this script
         in ./leads/ and are copied verbatim, one-to-one onto their dist path)
    EDIT routers/Admin/index.js     mount GET/PUT /api/admin/leads/*,
                                     right after the existing plansRoute mount
    EDIT controllers/AuthController.js
                                     3 small anchored inserts - see "What it
                                     does" below.

What it does
------------
1. verifyOtp(): right after it resolves whether the OTP's email already
   belongs to an existing company on this website, if it does NOT (the only
   way that happens is the sign-up flow's own send-otp-signup, since the
   login flow's send-otp refuses to run for an email with no existing
   company) an "open" row is upserted into signup_leads - email plus
   whatever name/plan/path is already known. No password, ever.
2. signup() and signupOnTrial(): right before each one's own final success
   response - after the User/Company rows are committed and any Stripe
   payment step has already run, never before - the matching lead (by email,
   falling back across plans if the plan was not yet known when hook #1 ran)
   is marked "converted" with a timestamp. Converted rows are kept, not
   deleted, and are excluded from the admin list by default.

Both hooks are wrapped in their own try/catch in LeadsService AND at the
call site inserted here (belt and suspenders) - a bug in lead capture must
never turn a real sign-in or a real signup into a 500 for a paying prospect.
See leads/README.md for the full design writeup and the two anchors' exact
text.

NOTE ON THE MIGRATION: migrations/20260918000000-sync-signup-leads-table.js
follows this repo's syncModelByTable convention for consistency with the
other ~50 sync-*-table migrations already recorded in SequelizeMeta on this
host - but as of 18 Sep 2026, scripts/migrations/syncModelByTable.js does
NOT exist anywhere on mcm-api-new (confirmed by a read-only find), so that
migration will fail to run as-is until that helper is restored from
whatever full source checkout originally produced the ~50 migrations that
already succeeded. This is why LeadsService.ensureTable() also creates the
table itself on first use, the same escape hatch AuditLogService.js already
relies on for company_audit_logs - see that file's own header.

Apply / check
-------------
    python3 patch_leads.py --check [DIST_DIR]
    python3 patch_leads.py [DIST_DIR]
Idempotent, asserts every anchor exactly once, backs up each edited file to
<file>.bak-leads-<stamp>, node --check's every written file, refuses on
drift. Then: pm2 restart default-api.
"""
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PAYLOAD = os.path.join(HERE, "leads")
DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_SIGNUP_LEADS_V1*/"

NEW_FILES = [
    "models/SignupLead.js",
    "services/LeadsService.js",
    "controllers/Admin/LeadsController.js",
    "routers/Admin/leadsRoute.js",
]

# --- routers/Admin/index.js: mount the new route right after plansRoute ---
ADMIN_INDEX_EDITS = [
    (
        'const plansRoute_1 = __importDefault(require("./plansRoute"));\n',
        'const plansRoute_1 = __importDefault(require("./plansRoute"));\n'
        + MARKER + 'const leadsRoute_1 = __importDefault(require("./leadsRoute"));\n',
    ),
    (
        'adminRoute.use("/plan", AdminMiddleware_1.default, plansRoute_1.default);\n',
        'adminRoute.use("/plan", AdminMiddleware_1.default, plansRoute_1.default);\n'
        'adminRoute.use("/leads", AdminMiddleware_1.default, leadsRoute_1.default);\n',
    ),
]

# --- controllers/AuthController.js: the 3 fail-open hooks ---
# Anchor text and indentation were read directly off the live compiled file
# on mcm-api-new on 18 Sep 2026 (see leads/README.md) - do not reformat.
_VERIFY_OTP_ANCHOR = (
    "                    const resolvedCompanyUuid = normalizedWebsiteUuid ? "
    "yield this.resolvePublicCompanyUuidByEmail(normalizedEmail, normalizedWebsiteUuid) : null;\n"
)
_VERIFY_OTP_HOOK = (
    # normalizedWebsiteUuid is tested too, not just the company: the line above
    # resolves to null WITHOUT looking anything up when the website did not
    # resolve, so on `!resolvedCompanyUuid` alone an existing customer signing
    # in during an org-resolution hiccup would be filed as a sales lead. Only
    # record when the lookup genuinely ran and found no company.
    "                    if (normalizedWebsiteUuid && !resolvedCompanyUuid) {\n"
    "                        try {\n"
    "                            const LeadsService_1 = require(\"../services/LeadsService\");\n"
    "                            yield LeadsService_1.default.recordOpenLead({ email: normalizedEmail });\n"
    "                        }\n"
    "                        catch (leadCaptureError) {\n"
    "                            console.error(\"[SIGNUP_LEAD] capture failed:\", leadCaptureError);\n"
    "                        }\n"
    "                    }\n"
)

_SIGNUP_ANCHOR = (
    "                return _super.sendSuccess.call(this, res, userResponse_1.default.INSERT, responsePayload);\n"
)
_SIGNUP_HOOK = (
    "                try {\n"
    "                    const LeadsService_1 = require(\"../services/LeadsService\");\n"
    "                    yield LeadsService_1.default.convertLead({ email, first_name, last_name, plan_uuid });\n"
    "                }\n"
    "                catch (leadConvertError) {\n"
    "                    console.error(\"[SIGNUP_LEAD] convert failed:\", leadConvertError);\n"
    "                }\n"
)

_SIGNUP_ON_TRIAL_ANCHOR = (
    "                return (0, responseHelper_1.sendSuccess)(res, userResponse_1.default.INSERT, responsePayload);\n"
)

AUTH_CONTROLLER_EDITS = [
    (
        _VERIFY_OTP_ANCHOR,
        _VERIFY_OTP_ANCHOR + MARKER + "\n" + _VERIFY_OTP_HOOK,
    ),
    (
        _SIGNUP_ANCHOR,
        _SIGNUP_HOOK + _SIGNUP_ANCHOR,
    ),
    (
        _SIGNUP_ON_TRIAL_ANCHOR,
        _SIGNUP_HOOK + _SIGNUP_ON_TRIAL_ANCHOR,
    ),
]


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
    edits = [
        ("routers/Admin/index.js", ADMIN_INDEX_EDITS),
        ("controllers/AuthController.js", AUTH_CONTROLLER_EDITS),
    ]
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
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, n, old[:90]))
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
            shutil.copy2(dst, "%s.bak-leads-%s" % (dst, stamp))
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
        tmp = os.path.join(dist, rel) + ".leads.tmp.js"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(text)
        if not node_check(tmp):
            for _r, t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel, "- edits not applied (new files stay, unused)")
            return 4
        staged.append((rel, tmp))
    for rel, tmp in staged:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-leads-%s" % (path, stamp))
        os.replace(tmp, path)
        print("edited:", path)
    print("backups: *.bak-leads-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
