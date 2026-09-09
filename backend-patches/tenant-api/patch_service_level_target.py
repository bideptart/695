#!/usr/bin/env python3
"""The queue report measures against each queue's own answering target.

"Set a target for answering" has been saved on the queue for weeks
(settings.after_call.service_level {enabled, percent, seconds}) and read by
nothing: the only service level on the platform is a company-wide figure
computed against a fixed 20 seconds. This makes the per-queue report honour
the queue's own target.

The gateway sends `service_levels` with the request - {queue uuid: seconds} -
built from each queue's settings (see backend-patches/default-api/
patch_queue_service_level.py). The grouped query turns it into a CASE on
forward_value, so every queue is measured against its own number in one pass;
a queue that never set one keeps 20 seconds, which is what the platform has
always used. Two new figures per queue and per agent:

    service_level_seconds   the target this row was measured against
    answered_within_target  answered calls whose wait was inside it

and at queue level service_level_percent, out of the calls that were answered.

Two modes, same edits:
  python3 patch_service_level_target.py dist /var/www/prod/tenant-api/dist/repositories/CallListRepository.js
  python3 patch_service_level_target.py src  /root/UCAAS/mcm-repos/tenant-api/src/repositories/CallListRepository.ts
Idempotent. Apply after patch_calllist_routing.py.
"""
import re
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "dist"
PATH = sys.argv[2] if len(sys.argv) > 2 else (
    "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js" if mode == "dist"
    else "/root/UCAAS/mcm-repos/tenant-api/src/repositories/CallListRepository.ts")
src = open(PATH).read()
if "answered_within_target" in src:
    print("already applied")
    sys.exit(0)
if "held_for_priority" not in src:
    raise SystemExit("apply patch_calllist_routing.py first")

LIT = "(0, sequelize_1.literal)" if mode == "dist" else "literal"
ANY = "any" if mode == "src" else ""


def sub_once(pattern, repl, what):
    global src
    found = re.findall(pattern, src, re.M)
    if len(found) != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, len(found)))
    src = re.sub(pattern, repl, src, count=1, flags=re.M)


# 1. Build the CASE from the request, just above the grouped query.
sub_once(
    r"^(\s*)// Step 1: Get rows grouped by queue \+ destination \(agent\)\n",
    r"""\1/* Each queue's own answering target, as the gateway sent it: a CASE on
\1   the queue id, so one grouped query measures every queue against its own
\1   number. Anything not sent, or out of range, keeps the platform's long
\1   standing 20 seconds. */
\1const serviceLevels = (request""" + ("" if mode == "dist" else " as any") + r""").service_levels || {};
\1const slPairs = Object.entries(serviceLevels)
\1    .map(([uuid, seconds]) => [String(uuid).replace(/[^A-Za-z0-9_-]/g, ""), Number(seconds) || 0])
\1    /* A target of zero means the queue never set one, and that must fall back
\1       to the platform's 20 seconds - not to one second, which would read as a
\1       collapsed service level. */
\1    .filter(([uuid, seconds]) => uuid && seconds > 0)
\1    .map(([uuid, seconds]) => [uuid, Math.max(1, Math.min(600, seconds))]);
\1const slCase = slPairs.length
\1    ? "CASE forward_value " + slPairs.map(([uuid, seconds]) => `WHEN '${uuid}' THEN ${seconds}`).join(" ") + " ELSE 20 END"
\1    : "20";
\1// Step 1: Get rows grouped by queue + destination (agent)
""", "service level case")

# 2. Two more aggregates on the grouped query.
sub_once(
    r"^(\s*)\[(?:\(0, sequelize_1\.literal\)|literal)\(\"COUNT\(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID\(call_flow\) AND CAST\(JSON_EXTRACT\(call_flow, '\$\.held'\) AS UNSIGNED\) > 0 THEN sipcall_id END\)\"\), \"held_for_priority\"\]\n",
    r"""\1[""" + LIT + r"""("COUNT(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow) AND CAST(JSON_EXTRACT(call_flow, '$.held') AS UNSIGNED) > 0 THEN sipcall_id END)"), "held_for_priority"],
\1/* Measured against the queue's own target rather than a fixed 20 seconds. */
\1[""" + LIT + r"""(`MAX(${slCase})`), "service_level_seconds"],
\1[""" + LIT + r"""(`COUNT(DISTINCT CASE WHEN COALESCE(billsec, 0) > 0 AND waitsec IS NOT NULL AND waitsec != '' AND CAST(waitsec AS UNSIGNED) <= (${slCase}) THEN sipcall_id END)`), "answered_within_target"]
""", "service level aggregates")

# 3. Carry them to queue level and turn them into a percentage.
sub_once(r"^(\s*)held_for_priority: 0,\n",
         r"\1held_for_priority: 0,\n\1answered_within_target: 0,\n\1service_level_seconds: 20,\n", "queueMap init")
sub_once(r"^(\s*)held_for_priority: Number\(r\.held_for_priority \|\| 0\)\n",
         r"\1held_for_priority: Number(r.held_for_priority || 0),\n\1answered_within_target: Number(r.answered_within_target || 0),\n\1service_level_seconds: Number(r.service_level_seconds || 20)\n", "agentData")
sub_once(r"^(\s*)queueMap\[r\.queue_uuid\]\.held_for_priority \+= agentData\.held_for_priority;\n",
         r"\1queueMap[r.queue_uuid].held_for_priority += agentData.held_for_priority;\n\1queueMap[r.queue_uuid].answered_within_target += agentData.answered_within_target;\n\1queueMap[r.queue_uuid].service_level_seconds = agentData.service_level_seconds;\n", "queue sums")
sub_once(r"^(\s*)held_for_priority: q\.held_for_priority,\n",
         r"""\1held_for_priority: q.held_for_priority,
\1answered_within_target: q.answered_within_target,
\1service_level_seconds: q.service_level_seconds,
\1/* Out of the calls that were answered: a queue that answered nothing has no
\1   service level, which is not the same as a service level of zero. */
\1service_level_percent: q.answered_calls
\1    ? Math.round((q.answered_within_target / q.answered_calls) * 1000) / 10
\1    : null,
""", "result")

open(PATH, "w").write(src)
print("applied (%s)" % mode)
