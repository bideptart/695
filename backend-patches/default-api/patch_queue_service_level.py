#!/usr/bin/env python3
"""The gateway tells the report each queue's own answering target.

Half of the pair with backend-patches/tenant-api/patch_service_level_target.py.
The queue report is assembled here: the gateway reads the queues from Mongo,
asks tenant-api for the call figures, and merges them. The queue's target
lives in its own settings (after_call.service_level {enabled, seconds}), so
this reads it and sends {queue uuid: seconds} with the request. A queue with
the target switched off sends nothing and keeps the platform's 20 seconds.

Two modes, same edits:
  python3 patch_queue_service_level.py dist /var/www/prod/default-api/dist/controllers/Tenant/TenantController.js
  python3 patch_queue_service_level.py src  /root/UCAAS/mcm-repos/default-api/src/controllers/Tenant/TenantController.ts
Idempotent.
"""
import re
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "dist"
PATH = sys.argv[2] if len(sys.argv) > 2 else (
    "/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js" if mode == "dist"
    else "/root/UCAAS/mcm-repos/default-api/src/controllers/Tenant/TenantController.ts")
src = open(PATH).read()
if "service_levels" in src:
    print("already applied")
    sys.exit(0)


def sub_once(pattern, repl, what):
    global src
    found = re.findall(pattern, src, re.M)
    if len(found) != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, len(found)))
    src = re.sub(pattern, repl, src, count=1, flags=re.M)


# 1. The queue rows must carry their settings for the target to be read.
sub_once(r'\.select\("_id user_uuid name extension created_at"\)',
         '.select("_id user_uuid name extension created_at settings")', "queue select")

# 2. Build the map and send it with the request, in one replacement so the
#    statement is never left half-written.
ANY = "" if mode == "dist" else ": any"
RESULT = "(result)" if mode == "dist" else "result"
PREAMBLE = r"""\1/* Each queue's own answering target, for the service level in the report.
\1   Off, missing or nonsense means the queue is not sent and tenant-api keeps
\1   the platform's 20 seconds. */
\1const serviceLevels""" + ANY + r""" = {};
\1(""" + RESULT + r"""?.rows || []).forEach((row""" + ANY + r""") => {
\1    const plain = row?.get ? row.get({ plain: true }) : row;
\1    let settings = plain?.settings || {};
\1    if (typeof settings === "string") {
\1        /* One queue with malformed settings must not take the whole report
\1           down; it simply keeps the default target. */
\1        try { settings = JSON.parse(settings || "{}"); } catch (e) { settings = {}; }
\1    }
\1    const level = settings?.after_call?.service_level;
\1    const seconds = Number(level?.seconds);
\1    if (level?.enabled && plain?.uuid && Number.isFinite(seconds) && seconds > 0) {
\1        serviceLevels[String(plain.uuid)] = Math.min(600, Math.round(seconds));
\1    }
\1});
"""

if mode == "dist":
    sub_once(
        r"^(\s*)const callQueueRequest = Object\.assign\(Object\.assign\(\{\}, req\.body\), \{ queue_uuids: queueUuidsAr \}\);\n",
        PREAMBLE + r"\1const callQueueRequest = Object.assign(Object.assign({}, req.body), { queue_uuids: queueUuidsAr, service_levels: serviceLevels });" + "\n",
        "request build (dist)")
else:
    sub_once(
        r"^(\s*)const callQueueRequest: ICallQueueListRequest = \{\n\s*\.\.\.req\.body,\n\s*queue_uuids: queueUuidsAr\n\s*\};\n",
        PREAMBLE + r"\1const callQueueRequest: ICallQueueListRequest = {" + "\n" + r"\1    ...req.body," + "\n" + r"\1    queue_uuids: queueUuidsAr," + "\n" + r"\1    service_levels: serviceLevels," + "\n" + r"\1};" + "\n",
        "request build (src)")

open(PATH, "w").write(src)
print("applied (%s)" % mode)
