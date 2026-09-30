#!/usr/bin/env python3
"""tenant-api dist: bind the voicemail workflow routes (assign / resolve / note).
Surgical insert into /var/www/prod/tenant-api/dist/routers/api.js; every anchor
must occur exactly once; idempotent; backs up to .bak-vmactions-<stamp>."""
import sys, time, subprocess
PATH = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "/var/www/prod/tenant-api/dist/routers/api.js"
CHECK = "--check" in sys.argv
src = open(PATH).read()
MARK = "this.voicemail.upsertAction"
if MARK in src:
    print("already applied, no-op"); sys.exit(0)
A_REQ = 'const ReportController_1 = require("../controllers/ReportController");\n'
A_CTOR = '        this.report = new ReportController_1.ReportController();\n'
A_ROUTE = '        this.router.post(`${this.path}/webhook/send-voicemail`, this.report.sendVoicemail);\n'
for a in (A_REQ, A_CTOR, A_ROUTE):
    n = src.count(a)
    if n != 1:
        print(f"ABORT: anchor matched {n} times: {a.strip()[:70]}"); sys.exit(1)
out = src.replace(A_REQ, A_REQ + 'const VoicemailController_1 = require("../controllers/VoicemailController");\n')
out = out.replace(A_CTOR, A_CTOR + '        this.voicemail = new VoicemailController_1.VoicemailController();\n')
routes = (
 "        // Voicemail workflow: assign to a person, mark resolved, leave a note (voicemail_actions, created on first use).\n"
 "        this.router.post(`${this.path}/voicemail/action`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.upsertAction);\n"
 "        this.router.get(`${this.path}/voicemail/action/:call_uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.getAction);\n"
 "        this.router.post(`${this.path}/voicemail/actions`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.listActions);\n"
)
out = out.replace(A_ROUTE, routes + A_ROUTE)
if CHECK:
    print("check ok: 3 anchors matched once, patch would apply"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
open(PATH + f".bak-vmactions-{stamp}", "w").write(src)
open(PATH, "w").write(out)
r = subprocess.run(["node", "--check", PATH])
if r.returncode != 0:
    open(PATH, "w").write(src); print("node --check FAILED, restored"); sys.exit(1)
print(f"applied. backup: {PATH}.bak-vmactions-{stamp}")
