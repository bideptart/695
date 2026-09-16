#!/usr/bin/env python3
"""Mount /api/company-addon in the compiled app.js, next to /api/company-license.
Idempotent: does nothing when the mount is already there.
    python3 patch_addon_app.py <path-to-dist/app.js>
"""
import sys

path = sys.argv[1]
src = open(path, encoding="utf-8").read()
if "companyAddonRoute" in src:
    print("app.js: already mounted, nothing to do")
    sys.exit(0)

REQ_ANCHOR = 'const companyLicenseRoute_1 = __importDefault(require("./routers/companyLicenseRoute"));'
USE_ANCHOR = 'app.use("/api/company-license", companyLicenseRoute_1.default);'
for a in (REQ_ANCHOR, USE_ANCHOR):
    if src.count(a) != 1:
        print("app.js: anchor not found exactly once: " + a)
        sys.exit(2)

src = src.replace(REQ_ANCHOR, REQ_ANCHOR + '\nconst companyAddonRoute_1 = __importDefault(require("./routers/companyAddonRoute"));')
src = src.replace(USE_ANCHOR, USE_ANCHOR + '\n    app.use("/api/company-addon", companyAddonRoute_1.default);')
open(path, "w", encoding="utf-8").write(src)
print("app.js: mounted /api/company-addon")
