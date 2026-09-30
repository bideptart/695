#!/usr/bin/env python3
"""The gateway tells the report each queue's short-abandon floor.

Pairs with backend-patches/tenant-api/patch_short_abandon.py. The floor lives
beside the answering target (settings.after_call.service_level
.short_abandon_seconds) and applies whether or not the target switch is on: a
misdial is a misdial. Sent as `short_abandons` {queue uuid: seconds}; a queue
that never set one is left out and keeps the platform's five seconds.

Two modes, same edit:
  python3 patch_short_abandon.py dist /var/www/prod/default-api/dist/controllers/Tenant/TenantController.js
  python3 patch_short_abandon.py src  <TenantController.ts>
Idempotent. Apply after patch_queue_service_level.py.
"""
import re
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "dist"
PATH = sys.argv[2] if len(sys.argv) > 2 else (
    "/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js" if mode == "dist"
    else "/root/UCAAS/mcm-repos/default-api/src/controllers/Tenant/TenantController.ts")
src = open(PATH).read()
if "short_abandons" in src:
    print("already applied")
    sys.exit(0)
if "service_levels" not in src:
    raise SystemExit("apply patch_queue_service_level.py first")
ANY = "" if mode == "dist" else ": any"


def sub_once(pattern, repl, what):
    global src
    found = re.findall(pattern, src, re.M)
    if len(found) != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, len(found)))
    src = re.sub(pattern, repl, src, count=1, flags=re.M)


sub_once(r"^(\s*)const serviceLevels" + re.escape(ANY) + r" = \{\};\n",
         r"\1const serviceLevels" + ANY + r" = {};\n\1/* The floor under which a hang-up is a misdial, not an abandon. Applies\n\1   whether or not the target is switched on. */\n\1const shortAbandons" + ANY + r" = {};\n", "declare")
sub_once(r"^(\s*)const level = settings\?\.after_call\?\.service_level;\n",
         r"""\1const level = settings?.after_call?.service_level;
\1const floor = Number(level?.short_abandon_seconds);
\1if (plain?.uuid && Number.isFinite(floor) && floor >= 0) {
\1    shortAbandons[String(plain.uuid)] = Math.min(60, Math.round(floor));
\1}
""", "collect")
if mode == "dist":
    sub_once(r"queue_uuids: queueUuidsAr, service_levels: serviceLevels \}\);",
             r"queue_uuids: queueUuidsAr, service_levels: serviceLevels, short_abandons: shortAbandons });", "send")
else:
    sub_once(r"^(\s*)service_levels: serviceLevels,\n", r"\1service_levels: serviceLevels,\n\1short_abandons: shortAbandons,\n", "send")
open(PATH, "w").write(src)
print("applied (%s)" % mode)
