/* CC-1 source twin — the block that turns campaign-only talk time into all of it.
 *
 * WHERE THIS BELONGS
 *
 * `campaign-api/src/repositories/AgentDayRepository.ts`, inside
 * `loadInner(...)`, in the `if (uuids.length) { ... }` block: immediately AFTER
 * the campaign call-log try/catch and BEFORE the `if (Events)` preview-event
 * read. It must be before `calls.forEach((list) => list.sort(...))`, because
 * every window slice relies on that list being sorted.
 *
 * The canonical repository is Bitbucket `mycountry/campaign-api` on 215 at
 * `/home/ucaas/UCAAS/mcm-repos/campaign-api`. The newest branch that actually
 * carries the agent-day source is **feat/agent-reservation** (13 Sep); the
 * checked-out branch, `feat/outbound-dialer`, is another builder's in-flight
 * dialler work with 24 modified files and must not be touched. The live bundle
 * on 181 is newer than every branch — that is board P0-16, and folding this in
 * is part of closing it.
 *
 * SHIPPED AS A DIST PATCH, NOT A REBUILD:
 * backend-patches/campaign-api/patch_agent_day_queue_calls.py. Building from
 * the checked-out tree would ship the other builder's unfinished dialler code
 * to customers.
 *
 * ---------------------------------------------------------------------------
 * 1. Near the top of the module, alongside the other service imports:
 *
 *      import { DirectTenantApiService } from "@/services/DirectTenantApiService";
 *
 * 2. Beside `const calls = new Map<string, CallRow[]>();`:
 */

/* Every id the campaign call log has already accounted for. The same call is
   in call_history too, and must be counted once. */
const countedCallIds = new Set<string>();

/*
 * 3. Inside the existing `logs.forEach((log) => { ... })`, just before the
 *    `calls.get(uuid)` push:
 */

[log?.sipcallID, log?.callID].forEach((id) => {
  const text = String(id ?? "").trim().toLowerCase();
  if (text) countedCallIds.add(text);
});

/*
 * 4. After the campaign try/catch, the block itself:
 */

/* CC-1: the rest of this person's talk time — queue calls, direct calls,
   anything that is not a campaign — from this tenant's MySQL call_history,
   read through tenant-api over localhost because campaign-api has no MySQL
   client. Skipped for a campaign-filtered report, which must stay
   campaign-only. Never fatal: a report without queue time is what we have
   today; a report that fails is worse. */
if (!campaignFilter) {
  try {
    const tenantDbName = String(userData?.connectionTenant ?? "").trim();
    const extensions: string[] = [];
    extToUser.forEach((_who, ext) => {
      const text = String(ext ?? "").trim();
      if (text) extensions.push(text);
    });
    if (tenantDbName && extensions.length) {
      const answer = await DirectTenantApiService.callTenantApi("internal/agent-call-seconds", "POST", {
        tenantDbName,
        from: rangeStart.toISOString(),
        to: rangeEnd.toISOString(),
        extensions,
      });
      const result = answer?.data?.data?.result ?? answer?.data?.result ?? {};
      const historyRows = Array.isArray(result?.rows) ? result.rows : [];
      if (result?.truncated) {
        console.warn(
          "[agent-day] call_history read hit its row cap; queue and direct time may be short for",
          tenantDbName,
        );
      }
      historyRows.forEach((row: any) => {
        const ids = (Array.isArray(row?.ids) ? row.ids : [])
          .map((id: unknown) => String(id ?? "").trim().toLowerCase())
          .filter(Boolean);
        if (ids.some((id: string) => countedCallIds.has(id))) return; /* already counted from the campaign log */
        const uuid = extToUser.get(String(row?.extension ?? "").trim()) || "";
        if (!uuid || !people.has(uuid)) return;
        const start = Number(row?.started);
        if (!Number.isFinite(start) || start <= 0) return;
        ids.forEach((id: string) => countedCallIds.add(id));
        const list = calls.get(uuid) || [];
        list.push({
          start,
          seconds: Math.max(0, Number(row?.seconds) || 0),
          connected: row?.answered !== false,
          /* Not a campaign call: it takes no part in the per-campaign preview
             figures, which are already guarded by `c.campaign_id &&`. */
          campaign_id: "",
        });
        calls.set(uuid, list);
      });
    }
  } catch (error: any) {
    console.warn("[agent-day] queue and direct call time not read:", error?.message || error);
  }
}

/*
 * 5. And in `campaign-api/src/services/agentDay.ts`, the header sentence that
 *    is no longer true. The SAME sentence changes in the website twin
 *    `src/lib/agent-day.ts`, and the two files must stay identical:
 *
 *    was:
 *      - time on calls is the campaign call log's billsec, so it is exact for
 *        campaign calls and does not include queue or direct calls;
 *
 *    now:
 *      - time on calls is billsec: the campaign call log's for campaign calls,
 *        and the tenant's call_history for queue and direct calls, counted once
 *        each (the same call is in both stores) and only when the call actually
 *        bridged to somebody;
 *
 *    Nothing else in the pure module changes. `CallRow` is already
 *    `{start, seconds, connected}` and `summariseWindow` already clips every
 *    call to the window, so the arithmetic needed no help — the defect was
 *    always in who filled the array.
 */

export {};
