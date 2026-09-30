#!/usr/bin/env python3
"""CC-1 (part 2 of 3) - agent-day counts queue and direct calls, not campaign calls only.

THE DEFECT

`src/lib/agent-day.ts:15-17` on 215 says it in its own header:

    time on calls is the campaign call log's billsec, so it is exact for
    campaign calls and does not include queue or direct calls

The pure module is NOT at fault. It computes correctly from the `CallRow[]` it
is handed. The array is assembled upstream, in the LIVE campaign-api bundle on
181 (`/var/www/prod/campaign-api/dist/src/index.js`, webpack module
`./src/repositories/AgentDayRepository.ts`), and it has exactly one source:

    /* Campaign calls: the tenant call log, by the person who took them. */
    ...
    const CallLog = tenantDB.models.campaign_call_logs;

So an agent who spent the whole day on inbound queue calls gets an empty array,
`on_call_s` is 0, and occupancy reads near zero. Measured on 181: a real rollup
for a real person reads `on_duty_s: 50683, on_call_s: 470, occupancy_pct: 1.1`.

THE FIX

Queue and direct talk time lives in each tenant's MySQL `call_history`, written
by `/opt/cdr-ingest.py`, in the same shape - a `billsec` per call. campaign-api
is mongoose-only (`grep -c "mysql2\\|sequelize\\|knex"` on the live bundle = 0;
control: `mongoose` is found in the same file), so this reads it through
tenant-api's internal endpoint over localhost - the SAME channel
`LiveCallRepository` already uses in production for
`internal/live-call-today-summary`. No new credentials anywhere.

Requires backend-patches/tenant-api/patch_agent_call_seconds.py (part 1) to be
deployed first; without it this block logs one warning per request and the
report is exactly what it is today.

FOUR THINGS THIS HAS TO GET RIGHT

1. NO DOUBLE COUNTING. Campaign calls are in BOTH stores. Measured across every
   tenant for 15-19 Sep: 1,000 campaign_call_logs rows, 974 with a matching
   call_history row. `forward_type` is NOT a safe discriminator - 698 CAMPAIGN,
   but also 240 NULL, 32 QUEUE, 4 EXTENSION. So the ids of every campaign call
   already counted are collected and any call_history row carrying one of them
   is dropped.

2. A CAMPAIGN-FILTERED REPORT STAYS A CAMPAIGN REPORT. When `campaign_id` is in
   the request the campaign log read is filtered to it; adding non-campaign
   calls would silently widen the answer. The block is skipped entirely.

3. THE NEW ROWS MUST NOT INVENT A CAMPAIGN. `figuresFor` builds its per-campaign
   preview buckets with `dayCalls.forEach((c) => c.campaign_id && ...)`, so
   `campaign_id: ""` is already guarded and these rows take no part in them.

4. IT MUST NEVER FAIL THE REPORT. A report missing queue time is today's
   behaviour; a report that 500s is worse than today. Every failure path warns
   and continues.

WHAT IS DELIBERATELY NOT CHANGED

  * The pure arithmetic in `./src/services/agentDay.ts`. Its `CallRow` is
    already `{start, seconds, connected}` and needs nothing. Its twin is
    `src/lib/agent-day.ts` on 215 and the two stay identical: the ONLY edit
    this patch makes there is the header sentence that is now untrue, and the
    same sentence is changed in the twin in the same commit.
  * Wrap-up. It is still zero for a queue agent, and that is honest: nothing on
    this platform records when a queue wrap-up started or ended. Measured on
    181 - `agent_status_history` carries three statuses and only three
    (Available 529, Logged Out 432, On Break 203 since 15 Sep, so the
    aggregation demonstrably sees every value that is there and there is no
    wrap state among them); the picker derives WRAPPING_UP live from
    `last_bridge_end` and never writes it down; `call_history.wrap_up_start_time`
    exists as a column and is set on 0 of 14,867 rows since 1 Sep (control: the
    same scan counted all 14,867 and `billsec` is populated throughout); and
    `call_notes_with_dispositions` has it on 0 of 308 documents across 62
    tenant databases, 90 of which are source=QUEUE. Deriving it from the
    queue's configured wrap seconds would be a guess, not a measurement.

USAGE

    python3 patch_agent_day_queue_calls.py [--check] <path to campaign-api dist/src/index.js>

Idempotent: marker checked first, every anchor asserted to appear exactly once,
a second run prints ALREADY APPLIED with an unchanged md5. Backs up in the same
operation that rewrites.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_AGENTDAY_QUEUE_CALLS_V1"


def webpack_escape(text):
    """Plain JS -> the form it takes inside this bundle's eval("...") string.

    Verified against the live bundle: a newline is stored as backslash-n and a
    double quote as backslash-quote. Backslashes first, or the escapes get
    escaped twice.
    """
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


# ---------------------------------------------------------------- anchors ---
# All five are asserted to appear exactly once in the file, escaped form.

# Each webpack module has its own scope, so AgentDayRepository must require the
# tenant client itself - LiveCallRepository's copy is not visible here. Anchored
# on the workforceAdherence require, which appears once in the whole bundle and
# is inside this module.
ANCHOR_MODULE_REQUIRES = (
    'const workforceAdherence_1 = __webpack_require__(/*! @/services/workforceAdherence */ '
    '"./src/services/workforceAdherence.ts");\n'
)

ADD_TENANT_REQUIRE = (
    'const DirectTenantApiService_1 = __webpack_require__(/*! @/services/DirectTenantApiService */ '
    '"./src/services/DirectTenantApiService.ts");\n'
)

ANCHOR_CALLS_MAP = """            /* Campaign calls: the tenant call log, by the person who took them. */
            const calls = new Map();
"""

ADD_COUNTED_SET = """            /*""" + MARKER + """*/
            /* Every id the campaign call log has already accounted for. The
               same call is in call_history too, and must be counted once. */
            const countedCallIds = new Set();
"""

ANCHOR_PUSH_CAMPAIGN = """                            const list = calls.get(uuid) || [];
                            list.push({
                                start,
                                seconds: Math.max(0, Number(log?.billsec) || 0),
"""

ADD_COLLECT_IDS = """                            [log?.sipcallID, log?.callID].forEach((id) => {
                                const text = String(id ?? "").trim().toLowerCase();
                                if (text)
                                    countedCallIds.add(text);
                            });
"""

ANCHOR_CAMPAIGN_CATCH = """                catch (error) {
                    /* No tenant database means no campaign calls, not no report. */
                    console.warn("[agent-day] campaign call log not read:", error?.message || error);
                }
"""

ADD_HISTORY_READ = """                /* CC-1: the rest of this person's talk time - queue calls, direct
                   calls, anything that is not a campaign - from this tenant's
                   MySQL call_history, read through tenant-api over localhost
                   because campaign-api has no MySQL client. Skipped for a
                   campaign-filtered report, which must stay campaign-only.
                   Never fatal: a report without queue time is what we have
                   today; a report that fails is worse. */
                if (!campaignFilter) {
                    try {
                        const tenantDbName = String(userData?.connectionTenant ?? "").trim();
                        const extensions = [];
                        extToUser.forEach((_who, ext) => {
                            const text = String(ext ?? "").trim();
                            if (text)
                                extensions.push(text);
                        });
                        if (tenantDbName && extensions.length) {
                            const answer = await DirectTenantApiService_1.DirectTenantApiService.callTenantApi("internal/agent-call-seconds", "POST", {
                                tenantDbName,
                                from: rangeStart.toISOString(),
                                to: rangeEnd.toISOString(),
                                extensions,
                            });
                            const result = answer?.data?.data?.result ?? answer?.data?.result ?? {};
                            const historyRows = Array.isArray(result?.rows) ? result.rows : [];
                            if (result?.truncated) {
                                console.warn("[agent-day] call_history read hit its row cap; queue and direct time may be short for", tenantDbName);
                            }
                            historyRows.forEach((row) => {
                                const ids = (Array.isArray(row?.ids) ? row.ids : [])
                                    .map((id) => String(id ?? "").trim().toLowerCase())
                                    .filter(Boolean);
                                if (ids.some((id) => countedCallIds.has(id)))
                                    return; /* already counted from the campaign log */
                                const uuid = extToUser.get(String(row?.extension ?? "").trim()) || "";
                                if (!uuid || !people.has(uuid))
                                    return;
                                const start = Number(row?.started);
                                if (!Number.isFinite(start) || start <= 0)
                                    return;
                                ids.forEach((id) => countedCallIds.add(id));
                                const list = calls.get(uuid) || [];
                                list.push({
                                    start,
                                    seconds: Math.max(0, Number(row?.seconds) || 0),
                                    connected: row?.answered !== false,
                                    /* Not a campaign call: it takes no part in the
                                       per-campaign preview figures, which are
                                       already guarded by `c.campaign_id &&`. */
                                    campaign_id: "",
                                });
                                calls.set(uuid, list);
                            });
                        }
                    }
                    catch (error) {
                        console.warn("[agent-day] queue and direct call time not read:", error?.message || error);
                    }
                }
"""

# The header sentence that is no longer true, in ./src/services/agentDay.ts.
ANCHOR_HEADER = """ *  - time on calls is the campaign call log's billsec, so it is exact for
 *    campaign calls and does not include queue or direct calls;
"""

NEW_HEADER = """ *  - time on calls is billsec: the campaign call log's for campaign calls,
 *    and the tenant's call_history for queue and direct calls, counted once
 *    each (the same call is in both stores) and only when the call actually
 *    bridged to somebody;
"""

REQUIRED_SYMBOLS = {
    "./src/services/DirectTenantApiService.ts": (
        "the internal localhost channel this read travels on - the module must exist "
        "in the bundle (LiveCallRepository already uses it in production)"
    ),
    "const extToUser = new Map();": "the extension -> user_uuid map the new rows are attributed with",
    "queue/agent-day/summary": "the route whose numbers this changes",
}


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def once(source, needle, what):
    n = source.count(needle)
    if n != 1:
        raise SystemExit(
            "ABORT: expected %s exactly once, found %d - the compiled bundle has "
            "drifted; re-read it before patching" % (what, n)
        )


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    if not args:
        raise SystemExit("usage: patch_agent_day_queue_calls.py [--check] <dist/src/index.js>")

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    a_requires = webpack_escape(ANCHOR_MODULE_REQUIRES)
    a_calls = webpack_escape(ANCHOR_CALLS_MAP)
    a_push = webpack_escape(ANCHOR_PUSH_CAMPAIGN)
    a_catch = webpack_escape(ANCHOR_CAMPAIGN_CATCH)
    a_header = webpack_escape(ANCHOR_HEADER)

    once(source, a_requires, "the workforceAdherence require inside AgentDayRepository")
    once(source, a_calls, "the campaign-calls comment and `const calls = new Map();`")
    once(source, a_push, "the campaign call-row push")
    once(source, a_catch, "the campaign call-log catch block")
    once(source, a_header, "the agentDay header sentence about campaign billsec")

    # The agent-day campaign read, as distinct from the three other
    # campaign_call_logs readers elsewhere in the bundle.
    once(source, webpack_escape("const CallLog = tenantDB.models.campaign_call_logs;"),
         "the agent-day campaign_call_logs read")
    # LiveCallRepository's copy of the tenant-client require; there must be
    # exactly one before this patch and exactly two after.
    once(source, webpack_escape(ADD_TENANT_REQUIRE), "the DirectTenantApiService require")

    pushes_before = source.count(webpack_escape("calls.set(uuid, list);"))

    patched = source.replace(a_requires, a_requires + webpack_escape(ADD_TENANT_REQUIRE), 1)
    patched = patched.replace(a_calls, a_calls + webpack_escape(ADD_COUNTED_SET), 1)
    patched = patched.replace(a_push, webpack_escape(ADD_COLLECT_IDS) + a_push, 1)
    patched = patched.replace(a_catch, a_catch + webpack_escape(ADD_HISTORY_READ), 1)
    patched = patched.replace(a_header, webpack_escape(NEW_HEADER), 1)

    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    if patched.count(MARKER) != 1:
        raise SystemExit("ABORT: the marker must appear exactly once")
    if patched.count(webpack_escape("calls.set(uuid, list);")) != pushes_before + 1:
        raise SystemExit("ABORT: expected exactly one new place that writes a call row")
    if patched.count(webpack_escape(ADD_TENANT_REQUIRE)) != 2:
        raise SystemExit("ABORT: expected exactly two DirectTenantApiService requires after patching")
    # The set must be declared before both of its uses.
    decl = patched.index(webpack_escape("const countedCallIds = new Set();"))
    for use in ("countedCallIds.add(text);", "countedCallIds.has(id)"):
        if patched.index(webpack_escape(use)) < decl:
            raise SystemExit("ABORT: countedCallIds would be used before it is declared")
    # Nothing outside the agent-day path may have moved.
    for untouched in ("campaign_preview_events", "workforce/schedule/list", "queue/member/state"):
        if patched.count(webpack_escape(untouched)) != source.count(webpack_escape(untouched)):
            raise SystemExit("ABORT: this patch changed %r and it must not" % untouched)
    if webpack_escape(ANCHOR_HEADER) in patched:
        raise SystemExit("ABORT: the stale header sentence survived")

    if check_only:
        print("CHECK ONLY: all five anchors found exactly once; the patch fits.")
        print("  + countedCallIds set, + campaign id collection, + call_history read, header corrected")
        print("Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-agentdayqueuecalls-" + stamp)
    shutil.copy2(str(path), str(backup))
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then reload (deploy step, owner approval)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
