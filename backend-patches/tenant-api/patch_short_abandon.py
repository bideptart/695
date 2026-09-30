#!/usr/bin/env python3
"""The queue report sets short hang-ups aside, and measures the way Performance does.

A hang-up inside a few seconds is a misdial or a wrong number, not a customer
giving up. The Performance screens already set those aside (the queue's own
short_abandon_seconds, default 5) and measure the service level over the calls
that were genuinely offered: answered within target / (answered + abandoned).
The queue report measured over answered calls only and counted every quick
hang-up as abandoned, so the same queue read two different service levels on
two screens. Now:

  * the gateway sends `short_abandons` {queue uuid: seconds} beside
    `service_levels` (see backend-patches/default-api/patch_short_abandon.py);
  * a queue call that was not answered and whose wait was under the floor is a
    `short_abandon`, not a `missed_call`;
  * `counted_calls` = answered + abandoned after the floor, and
    `service_level_percent` and `abandon_rate_percent` are out of that, exactly
    as src/lib/queue-service-level.ts computes them on the client.

Two modes, same edits:
  python3 patch_short_abandon.py dist /var/www/prod/tenant-api/dist/repositories/CallListRepository.js
  python3 patch_short_abandon.py src  <CallListRepository.ts>
Idempotent. Apply after patch_service_level_target.py.
"""
import re
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "dist"
PATH = sys.argv[2] if len(sys.argv) > 2 else (
    "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js" if mode == "dist"
    else "/root/UCAAS/mcm-repos/tenant-api/src/repositories/CallListRepository.ts")
src = open(PATH).read()
if "short_abandons" in src:
    print("already applied")
    sys.exit(0)
if "answered_within_target" not in src:
    raise SystemExit("apply patch_service_level_target.py first")

LIT = "(0, sequelize_1.literal)" if mode == "dist" else "literal"
ANY = "" if mode == "dist" else " as any"


def sub_once(pattern, repl, what):
    global src
    found = re.findall(pattern, src, re.M)
    if len(found) != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, len(found)))
    src = re.sub(pattern, repl, src, count=1, flags=re.M)


# 1. The floor per queue, built the same way as the target.
sub_once(
    r"^(\s*)// Step 1: Get rows grouped by queue \+ destination \(agent\)\n",
    r"""\1/* The seconds under which a hang-up is a misdial rather than an abandon,
\1   per queue, from the gateway. Zero is a real choice ("count everything") and
\1   is kept; anything missing keeps the platform's five seconds. */
\1const shortAbandons = (request""" + ANY + r""").short_abandons || {};
\1const saPairs = Object.entries(shortAbandons)
\1    .map(([uuid, seconds]) => [String(uuid).replace(/[^A-Za-z0-9_-]/g, ""), Number(seconds)])
\1    .filter(([uuid, seconds]) => uuid && Number.isFinite(seconds) && seconds >= 0)
\1    .map(([uuid, seconds]) => [uuid, Math.min(60, Math.round(seconds))]);
\1const saCase = saPairs.length
\1    ? "CASE forward_value " + saPairs.map(([uuid, seconds]) => `WHEN '${uuid}' THEN ${seconds}`).join(" ") + " ELSE 5 END"
\1    : "5";
\1// A queue call nobody answered, hung up inside the floor.
\1const shortAbandonSql = `direction = 'Inbound' AND is_voicemail = 0 AND COALESCE(billsec, 0) = 0 AND CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED) < (${saCase})`;
\1// Step 1: Get rows grouped by queue + destination (agent)
""", "floor case")

# 2. missed_calls excludes short hang-ups; short_abandons is its own count.
old_missed = (r"^(\s*)\[(?:\(0, sequelize_1\.literal\)|literal)\(\"COUNT\(DISTINCT CASE WHEN billsec = 0 AND direction = 'Inbound' AND is_voicemail = 0 THEN sipcall_id END\)\"\), \"missed_calls\"\],\n")
sub_once(old_missed,
         r"""\1[""" + LIT + r"""(`COUNT(DISTINCT CASE WHEN billsec = 0 AND direction = 'Inbound' AND is_voicemail = 0 AND NOT (${shortAbandonSql}) THEN sipcall_id END)`), "missed_calls"],
\1/* A hang-up inside the queue's own floor is a misdial, not an abandon. */
\1[""" + LIT + r"""(`COUNT(DISTINCT CASE WHEN ${shortAbandonSql} THEN sipcall_id END)`), "short_abandons"],
""", "missed and short")

# 3. Carry it through, and measure the way the client does.
sub_once(r"^(\s*)service_level_seconds: 20,\n",
         r"\1service_level_seconds: 20,\n\1short_abandons: 0,\n", "queueMap init")
sub_once(r"^(\s*)service_level_seconds: Number\(r\.service_level_seconds \|\| 20\)\n",
         r"\1service_level_seconds: Number(r.service_level_seconds || 20),\n\1short_abandons: Number(r.short_abandons || 0)\n", "agentData")
sub_once(r"^(\s*)queueMap\[r\.queue_uuid\]\.service_level_seconds = agentData\.service_level_seconds;\n",
         r"\1queueMap[r.queue_uuid].service_level_seconds = agentData.service_level_seconds;\n\1queueMap[r.queue_uuid].short_abandons += agentData.short_abandons;\n", "queue sums")
sub_once(
    r"^(\s*)service_level_percent: q\.answered_calls\n\s*\? Math\.round\(\(q\.answered_within_target / q\.answered_calls\) \* 1000\) / 10\n\s*: null,\n",
    r"""\1short_abandons: q.short_abandons,
\1/* Out of the calls genuinely offered - answered plus abandoned after the
\1   floor - which is how Performance measures it, so one queue reads one number
\1   on every screen. A queue with nothing to measure has no service level,
\1   which is not the same as zero. */
\1counted_calls: q.answered_calls + q.missed_calls,
\1service_level_percent: q.answered_calls + q.missed_calls
\1    ? Math.round((q.answered_within_target / (q.answered_calls + q.missed_calls)) * 1000) / 10
\1    : null,
\1abandon_rate_percent: q.answered_calls + q.missed_calls
\1    ? Math.round((q.missed_calls / (q.answered_calls + q.missed_calls)) * 1000) / 10
\1    : null,
""", "result")

open(PATH, "w").write(src)
print("applied (%s)" % mode)
