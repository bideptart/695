#!/usr/bin/env python3
"""tenant-api dist: bind the screen-recording routes (save / list). Surgical insert into
/var/www/prod/tenant-api/dist/routers/api.js after the coaching-team routes; every anchor
must occur exactly once; idempotent; backs up to .bak-screenrec-<stamp>."""
import sys, time, subprocess
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/var/www/prod/tenant-api/dist/routers/api.js")
CHECK = "--check" in sys.argv
src = open(PATH).read()
MARK = "this.screen.save"
if MARK in src:
    print("already applied, no-op"); sys.exit(0)
A_REQ = 'const CoachingTeamController_1 = require("../controllers/CoachingTeamController");\n'
A_CTOR = '        this.coaching = new CoachingTeamController_1.CoachingTeamController();\n'
A_ROUTE = '        this.router.delete(`${this.path}/coaching-team/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.remove);\n'
for a in (A_REQ, A_CTOR, A_ROUTE):
    n = src.count(a)
    if n != 1:
        print(f"ABORT: anchor matched {n} times: {a.strip()[:70]}"); sys.exit(1)
out = src.replace(A_REQ, A_REQ + 'const ScreenRecordingController_1 = require("../controllers/ScreenRecordingController");\n')
out = out.replace(A_CTOR, A_CTOR + '        this.screen = new ScreenRecordingController_1.ScreenRecordingController();\n')
routes = (
 "        // Agent screen recordings: linked after the browser uploads one; listed for a page of calls (screen_recordings, created on first use).\n"
 "        this.router.post(`${this.path}/screen-recording/save`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.screen.save);\n"
 "        this.router.post(`${this.path}/screen-recording/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.screen.list);\n"
)
out = out.replace(A_ROUTE, A_ROUTE + routes)
if CHECK:
    print("check ok: 3 anchors matched once, patch would apply"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
open(PATH + f".bak-screenrec-{stamp}", "w").write(src)
open(PATH, "w").write(out)
r = subprocess.run(["node", "--check", PATH])
if r.returncode != 0:
    open(PATH, "w").write(src); print("node --check FAILED, restored"); sys.exit(1)
print(f"applied. backup: {PATH}.bak-screenrec-{stamp}")
