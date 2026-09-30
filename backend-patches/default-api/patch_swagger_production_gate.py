#!/usr/bin/env python3
"""Stop serving the interactive API docs to the open internet in production.

Applied to the COMPILED dist on api2:
    dist/app.js

Why (security)
--------------
`/api-docs/` (Swagger UI) and `/api-docs/swagger.json` are served with no
authentication: both returned HTTP 200 to an anonymous request on
api2.mycountrymobile.com on 10 Sep 2026. That hands anyone the full route map
of the gateway. The docs are useful to developers; they are not a customer
feature (the audit row for a published customer API is a separate, larger
item).

How
---
The mount is wrapped so it only registers when the deployment is NOT
production, or when SWAGGER_PUBLIC=true is set explicitly. In production the
path simply does not exist (404), which is the safe default. Nothing else on
the app changes. Same edit made in src/app.ts so source and dist match.

Usage
-----
    python3 patch_swagger_production_gate.py --check [DIST_ROOT]
    python3 patch_swagger_production_gate.py [DIST_ROOT]
Idempotent; asserts its anchor once; backs up; node --check's the result.
"""
import io
import os
import shutil
import subprocess
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "app.js"

OLD = '    app.use("/api-docs", swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(swaggerDocument));'
NEW = '''    // Interactive API docs are for developers, not the public internet. Serve
    // them outside production, or in production only when SWAGGER_PUBLIC=true
    // is set deliberately. Otherwise the path does not exist (404).
    if (String(process.env.ENVIRONMENT || "").toLowerCase() !== "production" || String(process.env.SWAGGER_PUBLIC || "").toLowerCase() === "true") {
        app.use("/api-docs", swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(swaggerDocument));
    }'''
APPLIED_MARKER = "SWAGGER_PUBLIC"


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    dist = args[0] if args else DIST_DEFAULT
    target = os.path.join(dist, TARGET_REL)
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    if src.count(OLD) != 1:
        raise SystemExit("ABORT: expected one /api-docs mount anchor, found %d" % src.count(OLD))
    out = src.replace(OLD, NEW, 1)
    if check_only:
        print("check ok: anchor matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-swaggergate-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    r = subprocess.run(["node", "--check", target], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: node --check failed, restored backup:\n%s" % r.stderr.decode("utf-8", "replace"))
    print("applied. backup: %s" % backup)
    print("pm2 reload default-api, then: curl -s -o /dev/null -w '%{http_code}' https://api2.mycountrymobile.com/api-docs/  -> expect 404")


if __name__ == "__main__":
    main()
