#!/usr/bin/env python3
"""People module stage 2 (Authentication) — gateway dist patch. Idempotent.

  1. dist/services/scimMapping.js, dist/services/ScimService.js, dist/routers/scimRoute.js  (new files, copied from ./scim/)
  2. dist/app.js               require + mounts /scim/v2 and /api/scim/v2
  3. dist/middlewares/AuthMiddleware.js   server-side inactivity timeout from
                                          company_security.idle_timeout; sessions
                                          touched at most every 5 minutes
  4. dist/controllers/UserController.js   allowed e-mail domains on add person

Usage: python3 patch_people_stage2_auth.py [--check] [ROOT]
"""
import io, os, shutil, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
CHECK = "--check" in sys.argv
ROOT = ARGS[0] if ARGS else os.getcwd()

FILES = [("scim/scimMapping.js", "services/scimMapping.js"), ("scim/ScimService.js", "services/ScimService.js"), ("scim/scimRoute.js", "routers/scimRoute.js")]

EDITS = [
    ("app.js", "scim require",
     'const personStateRoute_1 = __importDefault(require("./routers/personStateRoute"));\n',
     'const personStateRoute_1 = __importDefault(require("./routers/personStateRoute"));\nconst scimRoute_1 = __importDefault(require("./routers/scimRoute"));\n',
     'require("./routers/scimRoute")'),
    ("app.js", "scim mounts",
     '    app.use("/api/invite", inviteRoute_1.default);\n',
     '    /* People module stage 2 (11 Sep 2026): SCIM 2.0 provisioning, bearer-token authenticated. */\n    app.use("/scim/v2", scimRoute_1.default);\n    app.use("/api/scim/v2", scimRoute_1.default);\n    app.use("/api/invite", inviteRoute_1.default);\n',
     'app.use("/scim/v2"'),
    ("middlewares/AuthMiddleware.js", "server-side idle timeout",
     '                !user.company) {\n                return res.status(401).json({ message: "Un-authenticate or deleted User" });\n            }\n',
     '                !user.company) {\n                return res.status(401).json({ message: "Un-authenticate or deleted User" });\n            }\n'
     '            /* People module stage 2 (11 Sep 2026): the company\'s inactivity timeout,\n'
     '               enforced here rather than only in the browser. A session row that was\n'
     '               never touched (updated_at = created_at) is treated as seen now, so\n'
     '               switching the rule on does not sign every existing session out at once. */\n'
     '            try {\n'
     '                const idleSeconds = yield require("../services/ScimService").idleSecondsFor(Object.assign({}, user, { db_name: user.company.db_name, company_uuid: user.company_uuid || user.company.uuid }));\n'
     '                const createdAt = new Date(deviceTokenExist.created_at || Date.now()).getTime();\n'
     '                const updatedAt = new Date(deviceTokenExist.updated_at || createdAt).getTime();\n'
     '                const touchedBefore = updatedAt - createdAt > 1000;\n'
     '                if (idleSeconds > 0 && touchedBefore && Date.now() - updatedAt > idleSeconds * 1000) {\n'
     '                    yield DeviceSecurityModel_1.default.destroy({ where: { uuid: deviceTokenExist.uuid } });\n'
     '                    return res.status(401).json({ message: "Signed out after inactivity. Please sign in again.", reason: "idle_timeout" });\n'
     '                }\n'
     '                if (!touchedBefore || Date.now() - updatedAt > 5 * 60 * 1000) {\n'
     '                    DeviceSecurityModel_1.default.update({ updated_at: new Date() }, { where: { uuid: deviceTokenExist.uuid } }).catch(() => undefined);\n'
     '                }\n'
     '            }\n'
     '            catch (idleError) { }\n',
     'reason: "idle_timeout"'),
    ("controllers/UserController.js", "allowed e-mail domains",
     '                    const emailCheck = yield User_1.default.findOne({ where: Object.assign(Object.assign({}, duplicateWhere), { company_uuid }) });\n',
     '                    /* People module stage 2 (11 Sep 2026): Company › Security › allowed e-mail domains. */\n'
     '                    const allowedDomains = yield require("../services/ScimService").allowedDomainsFor(req.auth);\n'
     '                    const emailDomain = String(value.email || "").includes("@") ? String(value.email).split("@")[1].toLowerCase() : "";\n'
     '                    if (allowedDomains.length && !allowedDomains.includes(emailDomain)) {\n'
     '                        errors.push({ index, error: `EMAIL: ${value.email} is not on an allowed domain (${allowedDomains.join(", ")}).` });\n'
     '                        index++;\n'
     '                        continue;\n'
     '                    }\n'
     '                    const emailCheck = yield User_1.default.findOne({ where: Object.assign(Object.assign({}, duplicateWhere), { company_uuid }) });\n',
     'is not on an allowed domain'),
]

def main():
    ok = True; stamp = time.strftime("%Y%m%d-%H%M%S")
    for src, dst in FILES:
        s = os.path.join(HERE, src); d = os.path.join(ROOT, "dist", dst)
        same = os.path.exists(d) and io.open(s, "rb").read() == io.open(d, "rb").read()
        if same: print(f"{dst}: already in place"); continue
        if CHECK: print(f"{dst}: would write"); continue
        os.makedirs(os.path.dirname(d), exist_ok=True)
        if os.path.exists(d): shutil.copy2(d, f"{d}.bak-people2-{stamp}")
        shutil.copy2(s, d); print(f"{dst}: written")
    for rel, what, anchor, replacement, marker in EDITS:
        path = os.path.join(ROOT, "dist", rel); s = io.open(path, encoding="utf-8").read()
        if marker in s: print(f"{rel}: {what}: already applied"); continue
        n = s.count(anchor)
        if n != 1: print(f"{rel}: {what}: anchor found {n} times, expected 1 - NOT written"); ok = False; continue
        if CHECK: print(f"{rel}: {what}: would apply"); continue
        bak = f"{path}.bak-people2-{stamp}"
        if not os.path.exists(bak): io.open(bak, "w", encoding="utf-8").write(s)
        io.open(path, "w", encoding="utf-8").write(s.replace(anchor, replacement)); print(f"{rel}: {what}: applied")
    return 0 if ok else 2
if __name__ == "__main__": sys.exit(main())
