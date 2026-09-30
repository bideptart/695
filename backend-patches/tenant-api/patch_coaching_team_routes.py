#!/usr/bin/env python3
"""tenant-api dist: bind the coaching-team routes (list / mine / get / save / delete).
Surgical insert into /var/www/prod/tenant-api/dist/routers/api.js; every anchor
must occur exactly once; idempotent; backs up to .bak-coaching-<stamp>.
The three controller/repository/model files come from a source build and are
installed beside it first (see README)."""
import sys, time, subprocess
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/var/www/prod/tenant-api/dist/routers/api.js")
CHECK = "--check" in sys.argv
src = open(PATH).read()
MARK = "this.coaching.list"
if MARK in src:
    print("already applied, no-op"); sys.exit(0)
A_REQ = 'const VoicemailController_1 = require("../controllers/VoicemailController");\n'
A_CTOR = '        this.voicemail = new VoicemailController_1.VoicemailController();\n'
A_ROUTE = '        this.router.post(`${this.path}/webhook/send-voicemail`, this.report.sendVoicemail);\n'
for a in (A_REQ, A_CTOR, A_ROUTE):
    n = src.count(a)
    if n != 1:
        print(f"ABORT: anchor matched {n} times: {a.strip()[:70]}"); sys.exit(1)
out = src.replace(A_REQ, A_REQ + 'const CoachingTeamController_1 = require("../controllers/CoachingTeamController");\n')
out = out.replace(A_CTOR, A_CTOR + '        this.coaching = new CoachingTeamController_1.CoachingTeamController();\n')
routes = (
 "        // Coaching teams: coaches, trainees and the trainees' recording rule (coaching_teams, created on first use).\n"
 "        this.router.post(`${this.path}/coaching-team/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.list);\n"
 "        this.router.get(`${this.path}/coaching-team/mine`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.mine);\n"
 "        this.router.get(`${this.path}/coaching-team/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.get);\n"
 "        this.router.post(`${this.path}/coaching-team/save`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.save);\n"
 "        this.router.delete(`${this.path}/coaching-team/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.remove);\n"
)
out = out.replace(A_ROUTE, routes + A_ROUTE)
if CHECK:
    print("check ok: 3 anchors matched once, patch would apply"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
open(PATH + f".bak-coaching-{stamp}", "w").write(src)
open(PATH, "w").write(out)
r = subprocess.run(["node", "--check", PATH])
if r.returncode != 0:
    open(PATH, "w").write(src); print("node --check FAILED, restored"); sys.exit(1)
print(f"applied. backup: {PATH}.bak-coaching-{stamp}")
