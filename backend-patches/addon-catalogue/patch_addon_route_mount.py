#!/usr/bin/env python3
"""Mount the new admin add-on-catalogue route onto the live admin router.

The only edit to an already-deployed, actively-changing file this patch
makes (every other file it ships is brand new - see apply.sh). Anchored
against this repo's own tsc + tsc-alias build of
src/routers/Admin/index.ts, the same way patch_plan_status_default.py's
anchors were produced - not hand-typed.

Idempotent. Usage: <dist dir>
"""
import sys, os, shutil, time

d = sys.argv[1]
stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "routers/Admin/index.js")
s = open(p).read()

marker = 'require("./addonRoute")'
if marker in s:
    print("already patched:", p)
    sys.exit(0)

old_req = 'const companyRoute_1 = __importDefault(require("./companyRoute"));\n'
new_req = old_req + 'const addonRoute_1 = __importDefault(require("./addonRoute"));\n'
assert s.count(old_req) == 1, ("require anchor not found exactly once", s.count(old_req))

old_mount = 'adminRoute.use("/plan", AdminMiddleware_1.default, plansRoute_1.default);\n'
new_mount = old_mount + 'adminRoute.use("/addon", AdminMiddleware_1.default, addonRoute_1.default);\n'
assert s.count(old_mount) == 1, ("mount anchor not found exactly once", s.count(old_mount))

shutil.copy2(p, p + ".bak-addon-route-mount-" + stamp)
open(p, "w").write(s.replace(old_req, new_req, 1).replace(old_mount, new_mount, 1))
print("patched:", p)
