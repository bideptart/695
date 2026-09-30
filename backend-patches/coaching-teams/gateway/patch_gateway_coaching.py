#!/usr/bin/env python3
"""default-api dist: mount the coaching-team / screen-recording pass-through router.
Copy TenantCoachingController.js to dist/controllers/Tenant/ and tenantCoaching.js to
dist/routers/TenantRouter/ first. Anchored, idempotent, backs up, node --check."""
import sys, time, subprocess
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/var/www/prod/default-api/dist/routers/tenantRoute.js")
CHECK = "--check" in sys.argv
src = open(PATH).read()
if "tenantCoaching_1" in src:
    print("already applied, no-op"); sys.exit(0)
A_REQ = 'const tenantQueueAlerts_1 = __importDefault(require("./TenantRouter/tenantQueueAlerts"));\n'
A_USE = 'tenantRoute.use(tenantQueueAlerts_1.default);\n'
for a in (A_REQ, A_USE):
    n = src.count(a)
    if n != 1:
        print(f"ABORT: anchor matched {n} times: {a.strip()[:70]}"); sys.exit(1)
out = src.replace(A_REQ, A_REQ + 'const tenantCoaching_1 = __importDefault(require("./TenantRouter/tenantCoaching"));\n')
out = out.replace(A_USE, A_USE + 'tenantRoute.use(tenantCoaching_1.default);\n')
if CHECK:
    print("check ok: 2 anchors matched once, patch would apply"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
open(PATH + f".bak-coaching-{stamp}", "w").write(src)
open(PATH, "w").write(out)
r = subprocess.run(["node", "--check", PATH])
if r.returncode != 0:
    open(PATH, "w").write(src); print("node --check FAILED, restored"); sys.exit(1)
print(f"applied. backup: {PATH}.bak-coaching-{stamp}")
