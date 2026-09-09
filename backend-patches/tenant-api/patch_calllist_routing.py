#!/usr/bin/env python3
"""tenant-api returns how each queue call was routed, and counts it per queue.

Step 6 of queue routing (reporting). /opt/cdr-ingest.py now writes the
picker's decision into call_history.call_flow (JSON). Two readers:

  * getLocalCallList (the call log): the SELECT gains `call_flow`, so each
    row carries its routing record for the screen.
  * callQueueList (the queue report): four new per-queue counts -
    routed_calls (rows with a record), answered_first_round (answered in
    round 1), skill_dropped (widened past the requirement), held_for_priority
    (at least one poll held for another caller) - aggregated the same way as
    the existing counts.

Two modes, same edits:
  python3 patch_calllist_routing.py dist /var/www/prod/tenant-api/dist/repositories/CallListRepository.js
  python3 patch_calllist_routing.py src  /root/UCAAS/mcm-repos/tenant-api/src/repositories/CallListRepository.ts
Idempotent.
"""
import re
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "dist"
PATH = sys.argv[2] if len(sys.argv) > 2 else (
    "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js" if mode == "dist"
    else "/root/UCAAS/mcm-repos/tenant-api/src/repositories/CallListRepository.ts")
src = open(PATH).read()
if "answered_first_round" in src:
    print("already applied")
    sys.exit(0)

LIT = "(0, sequelize_1.literal)" if mode == "dist" else "literal"


def replace_once(old, new, what, count=1):
    global src
    n = src.count(old)
    if n != count:
        raise SystemExit("anchor for %s matched %d times, expected %d" % (what, n, count))
    src = src.replace(old, new)


# 1. The call log SELECT returns the record.
replace_once("                        waitsec,\n", "                        waitsec,\n                        call_flow,\n", "call log select")

# 2. The queue report: four more aggregates on the per-agent grouped query.
#    Anchor: the avg_engage_time literal that is followed by the closing of the
#    attributes array (the callQueueList query, not the callQueue one which
#    ends with a comma).
old = ('AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != \'\' AND waitsec IS NOT NULL AND waitsec != \'\' THEN (duration - CAST(waitsec AS UNSIGNED)) END)"), "avg_engage_time"]\n'
       '            ],\n')
routed = ("CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow)")
new = ('AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != \'\' AND waitsec IS NOT NULL AND waitsec != \'\' THEN (duration - CAST(waitsec AS UNSIGNED)) END)"), "avg_engage_time"],\n'
       '                /* How the queue routed its calls (call_flow JSON, written by cdr-ingest from the picker\'s stamps). */\n'
       '                [' + LIT + '("COUNT(DISTINCT ' + routed + ' THEN sipcall_id END)"), "routed_calls"],\n'
       '                [' + LIT + '("COUNT(DISTINCT ' + routed + ' AND bridge_uuid IS NOT NULL AND bridge_uuid != \'\' AND CAST(JSON_EXTRACT(call_flow, \'$.round\') AS UNSIGNED) = 1 THEN sipcall_id END)"), "answered_first_round"],\n'
       '                [' + LIT + '("COUNT(DISTINCT ' + routed + ' AND JSON_EXTRACT(call_flow, \'$.dropped\') = true THEN sipcall_id END)"), "skill_dropped"],\n'
       '                [' + LIT + '("COUNT(DISTINCT ' + routed + ' AND CAST(JSON_EXTRACT(call_flow, \'$.held\') AS UNSIGNED) > 0 THEN sipcall_id END)"), "held_for_priority"]\n'
       '            ],\n')
if mode == "src":
    old = old.replace("            ],\n", "                ],\n")
    new = new.replace("            ],\n", "                ],\n").replace("\n                [", "\n                    [").replace("\n                /*", "\n                    /*")
replace_once(old, new, "queue report aggregates")

# 3. Carry them through the queue-level aggregation (indentation-agnostic).
def sub_once(pattern, repl, what):
    global src
    m = re.findall(pattern, src, re.M)
    if len(m) != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, len(m)))
    src = re.sub(pattern, repl, src, count=1, flags=re.M)

sub_once(r"^(\s*)avg_engage_time_sum: 0,\n",
         r"\1avg_engage_time_sum: 0,\n\1routed_calls: 0,\n\1answered_first_round: 0,\n\1skill_dropped: 0,\n\1held_for_priority: 0,\n", "queueMap init")
sub_once(r"^(\s*)avg_engage_time: Math\.round\(Number\(r\.avg_engage_time \|\| 0\)\)\n",
         r"\1avg_engage_time: Math.round(Number(r.avg_engage_time || 0)),\n\1routed_calls: Number(r.routed_calls || 0),\n\1answered_first_round: Number(r.answered_first_round || 0),\n\1skill_dropped: Number(r.skill_dropped || 0),\n\1held_for_priority: Number(r.held_for_priority || 0)\n", "agentData")
sub_once(r"^(\s*)queueMap\[r\.queue_uuid\]\.avg_engage_time_sum \+= Number\(r\.avg_engage_time \|\| 0\);\n",
         r"\1queueMap[r.queue_uuid].avg_engage_time_sum += Number(r.avg_engage_time || 0);\n\1queueMap[r.queue_uuid].routed_calls += agentData.routed_calls;\n\1queueMap[r.queue_uuid].answered_first_round += agentData.answered_first_round;\n\1queueMap[r.queue_uuid].skill_dropped += agentData.skill_dropped;\n\1queueMap[r.queue_uuid].held_for_priority += agentData.held_for_priority;\n", "queue sums")
sub_once(r"^(\s*)avg_engage_time: Math\.round\(q\.avg_engage_time_sum / q\.count\) \|\| 0,\n(\s*)destinations: q\.destinations\n",
         r"\1avg_engage_time: Math.round(q.avg_engage_time_sum / q.count) || 0,\n\1routed_calls: q.routed_calls,\n\1answered_first_round: q.answered_first_round,\n\1skill_dropped: q.skill_dropped,\n\1held_for_priority: q.held_for_priority,\n\2destinations: q.destinations\n", "result")

open(PATH, "w").write(src)
print("applied (%s)" % mode)
