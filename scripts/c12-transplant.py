#!/usr/bin/env python3
"""Transplant the C12 files into the deployed build.

Only new files are copied. The live dist carries 27 hand-patches from other
sessions, three of which exist nowhere else, so nothing existing is replaced.
app.js gains exactly two lines - the require and the mountC12 call - beside
/api/site, which is where the mount helper documents it must go.
"""
import io, os, shutil, sys

W = "/root/wt-c12-recover/dist"
D = sys.argv[1] if len(sys.argv) > 1 else "/var/www/prod/default-api/dist"

PATHS = [
    "middlewares/C12MembershipGuards.js", "controllers/C12StructureController.js",
    "services/C12CompanyService.js", "services/C12MembershipService.js",
    "services/C12ExtensionService.js", "services/C12ManagerService.js",
    "constants/c12Permissions.js", "routers/c12UserRoute.js", "routers/c12Route.js",
]

copied = skipped = 0
for rel in PATHS:
    src, dst = os.path.join(W, rel), os.path.join(D, rel)
    if os.path.exists(dst):
        print("    SKIP (already there, not overwriting): %s" % rel); skipped += 1; continue
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy2(src, dst); print("    copied %s" % rel); copied += 1

# the lib/c12 directory, whole
sl, dl = os.path.join(W, "lib/c12"), os.path.join(D, "lib/c12")
if os.path.isdir(dl):
    print("    SKIP lib/c12 (already there)")
else:
    shutil.copytree(sl, dl)
    print("    copied lib/c12/ (%d files)" % len(os.listdir(dl)))

# app.js: two lines, nothing replaced
app = os.path.join(D, "app.js")
s = io.open(app, encoding="utf-8", newline="").read()
if "mountC12" in s:
    print("    app.js already mounts C12")
else:
    req_anchor = 'const express_1 = '
    site_anchor = '    app.use("/api/site", siteRoute_1.default);\n'
    if s.count(site_anchor) != 1:
        print("    app.js: /api/site anchor appears %d times - REFUSING" % s.count(site_anchor)); sys.exit(1)
    if s.count(req_anchor) < 1:
        print("    app.js: could not find a require anchor - REFUSING"); sys.exit(1)
    s = s.replace(req_anchor, 'const c12mount_1 = require("./lib/c12/mount");\n' + req_anchor, 1)
    s = s.replace(site_anchor, site_anchor + '    (0, c12mount_1.mountC12)(app);\n', 1)
    bak = app + ".bak-c12-" + __import__("time").strftime("%Y%m%d-%H%M%S")
    shutil.copy2(app, bak); print("    backed up app.js -> " + os.path.basename(bak))
    io.open(app, "w", encoding="utf-8", newline="").write(s)
    print("    app.js: added the require and mountC12(app) beside /api/site")

print("\n    %d copied, %d skipped" % (copied, skipped))
