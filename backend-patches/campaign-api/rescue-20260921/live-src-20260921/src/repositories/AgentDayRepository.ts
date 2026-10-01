{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentDayRepository = exports.ROLLUP_GRACE_MS = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const AgentDayRollupModel_1 = __webpack_require__(/*! @/models/AgentDayRollupModel */ "./src/models/AgentDayRollupModel.ts");
const BaseTenantRepository_1 = __webpack_require__(/*! @/repositories/BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const agentDay_1 = __webpack_require__(/*! @/services/agentDay */ "./src/services/agentDay.ts");
const workforceAdherence_1 = __webpack_require__(/*! @/services/workforceAdherence */ "./src/services/workforceAdherence.ts");
const DirectTenantApiService_1 = __webpack_require__(/*! @/services/DirectTenantApiService */ "./src/services/DirectTenantApiService.ts");
const SOURCES = {
    states: "exact: duty history rows",
    on_call: "campaign calls only (campaign call log); queue and direct calls are not included",
    wrapup: "browser preview events; zero when none were reported",
    adherence: agentDay_1.ADHERENCE_REASON,
};
const MAX_DAYS = 92;
/* Rows one reply may carry: 200 people over 92 days is 18,400 summary rows. */
const MAX_ROWS = 20000;
/* Half-hour buckets: 48 a person a day; 600 person-days is 28,800 rows at
   most (200 people for 3 days, or 6 people for 92). */
const MAX_INTERVAL_PERSON_DAYS = 600;
/* A day is rolled up once it has been over this long: a preview event may
   arrive up to 24 h late by clock skew (services/previewEventGuard.ts). */
exports.ROLLUP_GRACE_MS = 25 * 3600 * 1000;
/* Collects rows up to a cap and remembers that it stopped. */
class RowCollector {
    max;
    rows = [];
    truncated = false;
    constructor(max) {
        this.max = max;
    }
    get full() {
        return this.rows.length >= this.max;
    }
    push(row) {
        if (this.full) {
            this.truncated = true;
            return false;
        }
        this.rows.push(row);
        return true;
    }
}
/* First index whose key is >= value, on a list sorted by that key. */
const lowerBound = (list, key, value) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (key(list[mid]) < value)
            lo = mid + 1;
        else
            hi = mid;
    }
    return lo;
};
/* The intervals that overlap [start, end). chainIntervals hands back a chain
   sorted by start whose ends are sorted too, so the overlapping ones are one
   contiguous run: the first with end > start, on while start < end. */
const intervalsIn = (intervals, start, end) => {
    const from = lowerBound(intervals, (i) => i.end, start + 1);
    const out = [];
    for (let i = from; i < intervals.length && intervals[i].start < end; i += 1)
        out.push(intervals[i]);
    return out;
};
/* Calls sorted by start; a call that started up to `longest` ms before the
   window may still overlap it. */
const callsIn = (calls, start, end, longestMs) => {
    const from = lowerBound(calls, (c) => c.start, start - longestMs);
    const out = [];
    for (let i = from; i < calls.length && calls[i].start < end; i += 1)
        out.push(calls[i]);
    return out;
};
const eventsIn = (events, start, end) => {
    const from = lowerBound(events, (e) => e.at, start);
    const out = [];
    for (let i = from; i < events.length && events[i].at < end; i += 1)
        out.push(events[i]);
    return out;
};
const longestCallMs = (calls) => calls.reduce((top, c) => Math.max(top, c.seconds * 1000), 0);
const dayKey = (uuid, date) => `${uuid}|${date}`;
/* Thrown inside a load to say "somebody else is rolling these days up; wait". */
class WaitFor extends Error {
    pending;
    constructor(pending) {
        super("waiting for rollups");
        this.pending = pending;
    }
}
class AgentDayRepository extends BaseTenantRepository_1.BaseTenantRepository {
    /* Tests lower these to prove the caps without seeding twenty thousand rows. */
    static maxRows = MAX_ROWS;
    static maxIntervalPersonDays = MAX_INTERVAL_PERSON_DAYS;
    /* Rollups being written right now, by company, zone and dates. Ten people
       opening the same 92-day report together must not each add up the same
       360,000 rows: the first does, the rest wait for it and read the result. */
    static inflight = new Map();
    /* Replies of the last few seconds, by everything that shapes a reply.
       Performance › Agents asks for "today" once a minute from every open
       browser; two hundred agents online is two hundred identical adds of
       the same live day. Fifteen seconds of memory makes that one. */
    static replyTtlMs = 15000;
    static replies = new Map();
    static remembered(key, make) {
        const now = Date.now();
        const hit = this.replies.get(key);
        if (hit && now - hit.at < this.replyTtlMs)
            return hit.value;
        if (this.replies.size >= 500) {
            const oldest = this.replies.keys().next().value;
            if (oldest !== undefined)
                this.replies.delete(oldest);
        }
        const value = make();
        this.replies.set(key, { at: now, value });
        /* A failure is not worth remembering. */
        value.catch(() => this.replies.delete(key));
        return value;
    }
    static replyKey(kind, request, userData) {
        const role = String(userData?.role ?? "").toUpperCase();
        const who = role === "AGENT" ? String(userData?.user_uuid ?? "") : (request?.user_uuids || []).slice().sort().join(",");
        return JSON.stringify([
            kind, String(userData?.company_uuid ?? ""), String(userData?.domain ?? ""), role, who,
            request?.date_from, request?.date_to, request?.from_date, request?.to_date, request?.timezone,
            request?.queue_uuid, request?.campaign_id, request?.allowances, Boolean(request?.flat),
            this.maxRows, this.maxIntervalPersonDays,
        ]);
    }
    static dateOf(value) {
        const text = String(value ?? "").trim();
        return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
    }
    static todayIn(timezone, now = new Date()) {
        return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    }
    static addDays(date, days) {
        const [y, m, d] = date.split("-").map(Number);
        return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    }
    static domainOfAgentName(name) {
        const text = String(name ?? "").trim();
        const at = text.lastIndexOf("@");
        return at > 0 ? text.slice(at + 1) : "";
    }
    static rollupModel(mainDB) {
        return mainDB.models.agent_day_rollups || mainDB.model("agent_day_rollups", AgentDayRollupModel_1.AgentDayRollupSchema);
    }
    /* Everything one person did in one window, from raw rows. */
    static figuresFor(window, intervals, calls, events, now) {
        const longest = longestCallMs(calls);
        const dayIntervals = intervalsIn(intervals, window.start, window.end);
        const dayCalls = callsIn(calls, window.start, window.end, longest);
        const dayEvents = eventsIn(events, window.start, window.end);
        const summary = (0, agentDay_1.summariseWindow)(dayIntervals, window, dayCalls, dayEvents);
        const breaks = (0, agentDay_1.breaksInWindow)(dayIntervals, window, {}, now);
        const byCampaign = new Set();
        dayEvents.forEach((e) => e.campaign_id && byCampaign.add(e.campaign_id));
        dayCalls.forEach((c) => c.campaign_id && byCampaign.add(c.campaign_id));
        const preview = [];
        byCampaign.forEach((campaignId) => {
            const figures = (0, agentDay_1.previewFigures)(dayEvents.filter((e) => e.campaign_id === campaignId), dayCalls.filter((c) => c.campaign_id === campaignId), window);
            if (!figures.leads_previewed && !figures.connected_calls && !figures.wrapup_seconds)
                return;
            preview.push({ campaign_id: campaignId, ...figures });
        });
        return { summary, breaks, preview };
    }
    static dayHasSomething(day) {
        return Boolean(day.signed_in_s || day.on_call_s || day.off_duty_s || day.wrapup_s);
    }
    /* The people, the windows and every day's figures, loaded once. When
       another request is rolling up the same closed days for this company,
       wait for it and read what it wrote rather than doing the work again. */
    static async load(request, userData, kind) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const result = await this.loadOnce(request, userData, kind);
            if (!result.waitFor)
                return result.loaded;
            await result.waitFor;
        }
        return (await this.loadOnce(request, userData, kind, true)).loaded;
    }
    static async loadOnce(request, userData, kind, neverWait = false) {
        let release = null;
        let key = "";
        try {
            const loaded = await this.loadInner(request, userData, kind, (lockKey) => {
                if (neverWait)
                    return null;
                const pending = this.inflight.get(lockKey);
                if (pending)
                    return pending;
                key = lockKey;
                let done;
                const job = new Promise((resolve) => {
                    done = resolve;
                });
                release = done;
                this.inflight.set(lockKey, job);
                return null;
            });
            return { loaded };
        }
        catch (error) {
            if (error instanceof WaitFor)
                return { loaded: null, waitFor: error.pending };
            throw error;
        }
        finally {
            if (release) {
                this.inflight.delete(key);
                release();
            }
        }
    }
    static async loadInner(request, userData, kind, claim) {
        const wantRaw = kind === "raw";
        const companyId = String(userData?.company_uuid ?? "").trim();
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const timezone = (0, agentDay_1.isValidTimeZone)(String(request?.timezone ?? "")) ? String(request.timezone) : "UTC";
        const today = this.todayIn(timezone);
        const tomorrow = this.addDays(today, 1);
        const dateTo = this.dateOf(request?.date_to) || this.dateOf(request?.to_date) || today;
        const dateFrom = this.dateOf(request?.date_from) || this.dateOf(request?.from_date) || dateTo;
        if (dateFrom > tomorrow || dateTo > tomorrow) {
            throw new HttpException_1.HttpException(422, `Days after tomorrow (${tomorrow} in ${timezone}) have not happened yet.`);
        }
        const windows = (0, agentDay_1.dayWindows)(dateFrom, dateTo, timezone);
        if (!windows.length)
            throw new HttpException_1.HttpException(422, "date_from must be on or before date_to (YYYY-MM-DD).");
        if (windows.length > MAX_DAYS)
            throw new HttpException_1.HttpException(422, `Pick at most ${MAX_DAYS} days at a time.`);
        /* An agent reads their own day and nobody else's. */
        const role = String(userData?.role ?? "").toUpperCase();
        const isAgent = role === "AGENT";
        let wanted = Array.isArray(request?.user_uuids)
            ? request.user_uuids.map((u) => String(u ?? "").trim()).filter(Boolean)
            : [];
        if (isAgent)
            wanted = [String(userData?.user_uuid ?? "").trim()].filter(Boolean);
        const queueUuid = String(request?.queue_uuid ?? "").trim();
        const campaignFilter = String(request?.campaign_id ?? "").trim();
        /* A partial view (some people, one queue, one campaign) is never
           written as a rollup: a rollup is the whole company's day. */
        const partial = wanted.length > 0 || Boolean(queueUuid) || Boolean(campaignFilter);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const QueueModel = mainDB.models.queues;
        const AgentModel = mainDB.models.Agent;
        const History = mainDB.models.agent_status_history;
        const Events = mainDB.models.campaign_preview_events;
        const Rollups = this.rollupModel(mainDB);
        if (!History)
            throw new HttpException_1.HttpException(500, "agent_status_history model is not registered");
        /* The company's domains: the tenant key the history rows carry. */
        const domains = new Set();
        const ownDomain = String(userData?.domain ?? "").trim();
        if (ownDomain)
            domains.add(ownDomain);
        const queueFilter = { company_uuid: companyId };
        if (queueUuid)
            queueFilter._id = queueUuid;
        const queues = await QueueModel.find(queueFilter).select("_id domain").lean();
        const companyDomain = String(queues.find((q) => q?.domain)?.domain ?? "").trim() || String(userData?.domain ?? "").trim();
        queues.forEach((q) => {
            const domain = String(q?.domain ?? "").trim();
            if (domain)
                domains.add(domain);
        });
        const queueIds = queues.map((q) => q._id);
        const agentFilter = { queue_uuid: { $in: queueIds } };
        if (wanted.length)
            agentFilter["user_detail.user_uuid"] = { $in: wanted };
        const agentRows = queueIds.length
            ? await AgentModel.find(agentFilter).select("name user_detail").lean()
            : [];
        const people = new Map();
        const agentToUser = new Map();
        agentRows.forEach((row) => {
            const detail = row?.user_detail && typeof row.user_detail === "object" ? row.user_detail : {};
            const uuid = String(detail?.user_uuid ?? "").trim();
            if (!uuid)
                return;
            const person = people.get(uuid) || {
                user_uuid: uuid,
                name: String(detail?.name ?? "").trim()
                    || `${String(detail?.first_name ?? "").trim()} ${String(detail?.last_name ?? "").trim()}`.trim()
                    || String(detail?.extension ?? "").trim() || uuid,
                extension: String(detail?.extension ?? "").trim(),
                agents: new Set(),
            };
            if (row?.name) {
                person.agents.add(String(row.name));
                agentToUser.set(String(row.name), uuid);
                const domain = this.domainOfAgentName(row.name);
                if (domain)
                    domains.add(domain);
            }
            people.set(uuid, person);
        });
        const knowPerson = (uuid, name, extension, agent = "") => {
            const person = people.get(uuid) || { user_uuid: uuid, name: name || extension || uuid, extension, agents: new Set() };
            if (!person.extension && extension)
                person.extension = extension;
            if (person.name === uuid && name)
                person.name = name;
            if (agent) {
                person.agents.add(agent);
                if (!agentToUser.has(agent))
                    agentToUser.set(agent, uuid);
            }
            people.set(uuid, person);
        };
        const now = Date.now();
        const domainList = Array.from(domains);
        const days = new Map();
        /* Which windows are over (rolled up) and which are live. */
        const closed = windows.filter((w) => w.end + exports.ROLLUP_GRACE_MS <= now);
        const live = windows.filter((w) => w.end + exports.ROLLUP_GRACE_MS > now);
        /* Rollups already written for the closed days. */
        const covered = new Set();
        if (closed.length && !wantRaw) {
            const rollupFilter = { company_uuid: companyId, timezone, date: { $in: closed.map((w) => w.date) } };
            /* Only the part this route reads: a 92-day, 200-person report is
               18,000 documents, and three parts each is three times the bytes. */
            const rows = await Rollups.find(rollupFilter).select(`user_uuid date name extension ${kind}`).lean();
            rows.forEach((r) => {
                const uuid = String(r?.user_uuid ?? "");
                if (uuid === AgentDayRollupModel_1.ROLLUP_MARKER) {
                    covered.add(String(r.date));
                    return;
                }
                if (wanted.length && !wanted.includes(uuid))
                    return;
                knowPerson(uuid, String(r?.name ?? ""), String(r?.extension ?? ""));
                days.set(dayKey(uuid, String(r.date)), { summary: r.summary ?? null, breaks: r.breaks || [], preview: r.preview || [] });
            });
        }
        const uncovered = wantRaw ? closed : closed.filter((w) => !covered.has(w.date));
        if (uncovered.length && !partial && !wantRaw) {
            const pending = claim(`${companyId}|${timezone}|${uncovered[0].date}..${uncovered[uncovered.length - 1].date}`);
            if (pending)
                throw new WaitFor(pending);
        }
        /* The span that must be read from raw rows: every live day and every
           closed day nobody has rolled up yet. */
        const rawWindows = [...uncovered, ...live].sort((a, b) => a.start - b.start);
        let raw = null;
        if (rawWindows.length && domainList.length) {
            const rangeStart = new Date(rawWindows[0].start);
            const rangeEnd = new Date(rawWindows[rawWindows.length - 1].end);
            const inDomains = { domain: { $in: domainList } };
            /* People who have rows in the span but sit on no queue (any more):
               found through the company's domains, named by their extension. */
            const discoverMatch = { ...inDomains, at: { $gte: rangeStart, $lt: rangeEnd } };
            if (wanted.length)
                discoverMatch.user_uuid = { $in: wanted };
            const found = await History.aggregate([
                { $match: discoverMatch },
                { $group: { _id: { user_uuid: "$user_uuid", agent: "$agent" }, extension: { $first: "$extension" } } },
            ]);
            found.forEach((entry) => {
                const uuid = String(entry?._id?.user_uuid ?? "").trim();
                const agent = String(entry?._id?.agent ?? "").trim();
                if (!uuid)
                    return; /* a picker row of somebody not on a queue: nobody to hang it on */
                if (wanted.length && !wanted.includes(uuid))
                    return;
                const extension = String(entry?.extension ?? "").trim() || agent.split("@")[0] || "";
                knowPerson(uuid, "", extension, agent);
            });
            /* Half-hour intervals: refuse an oversized request here, before
               the raw rows are read, not after. */
            if (wantRaw) {
                const personDays = people.size * windows.length;
                if (personDays > this.maxIntervalPersonDays) {
                    throw new HttpException_1.HttpException(422, `Half-hour intervals cover at most ${this.maxIntervalPersonDays} person-days at a time; this asks for ${people.size} people over ${windows.length} days. Pick fewer days or fewer people.`);
                }
            }
            const uuids = Array.from(people.keys());
            const agentNames = Array.from(agentToUser.keys());
            const who = { ...inDomains, $or: [{ user_uuid: { $in: uuids } }, { agent: { $in: agentNames } }] };
            const rowsByUser = new Map();
            const push = (rawRow) => {
                const uuid = String(rawRow?.user_uuid ?? "").trim() || agentToUser.get(String(rawRow?.agent ?? "")) || "";
                if (!uuid || !people.has(uuid))
                    return;
                const at = rawRow?.at instanceof Date ? rawRow.at.getTime() : Number(rawRow?.at_epoch) * 1000;
                if (!Number.isFinite(at) || at <= 0)
                    return;
                const ended = rawRow?.ended_at instanceof Date ? rawRow.ended_at.getTime() : null;
                const list = rowsByUser.get(uuid) || [];
                list.push({
                    agent: String(rawRow?.agent ?? ""),
                    user_uuid: uuid,
                    status: String(rawRow?.status ?? ""),
                    reason: String(rawRow?.reason ?? ""),
                    reason_id: String(rawRow?.reason_id ?? ""),
                    source: String(rawRow?.source ?? ""),
                    at,
                    ended_at: ended,
                });
                rowsByUser.set(uuid, list);
            };
            if (uuids.length) {
                /* The state each person was in when the span began: their
                   latest row before it, one indexed lookup each (user_uuid+at,
                   agent+at), never a sort of every older row. */
                const peopleList = Array.from(people.values());
                for (let i = 0; i < peopleList.length; i += 25) {
                    const chunk = peopleList.slice(i, i + 25);
                    const prior = await Promise.all(chunk.map((p) => {
                        const or = [{ user_uuid: p.user_uuid }];
                        if (p.agents.size)
                            or.push({ agent: { $in: Array.from(p.agents) } });
                        return History.findOne({ ...inDomains, $or: or, at: { $lt: rangeStart } })
                            .sort({ at: -1 })
                            .select("agent user_uuid status reason reason_id source at ended_at")
                            .lean();
                    }));
                    prior.forEach((row, k) => {
                        if (row)
                            push({ ...row, user_uuid: row.user_uuid || chunk[k].user_uuid });
                    });
                }
                const inRange = await History.find({ ...who, at: { $gte: rangeStart, $lt: rangeEnd } })
                    .select("agent user_uuid status reason reason_id source at ended_at")
                    .lean();
                inRange.forEach(push);
            }
            const intervals = new Map();
            rowsByUser.forEach((rows, uuid) => intervals.set(uuid, (0, agentDay_1.chainIntervals)(rows, now)));
            /* Campaign calls: the tenant call log, by the person who took them. */
            const calls = new Map();
            /*MCM_AGENTDAY_QUEUE_CALLS_V1*/
            /* Every id the campaign call log has already accounted for. The
               same call is in call_history too, and must be counted once. */
            const countedCallIds = new Set();
            const events = new Map();
            const extToUser = new Map();
            people.forEach((p) => {
                if (p.extension)
                    extToUser.set(p.extension, p.user_uuid);
            });
            if (uuids.length) {
                try {
                    const tenantDB = await this.getTenantDBFromUser(userData);
                    const CallLog = tenantDB.models.campaign_call_logs;
                    if (CallLog) {
                        const callFilter = { time: { $gte: rangeStart, $lt: rangeEnd } };
                        if (campaignFilter)
                            callFilter.campaignId = campaignFilter;
                        const logs = await CallLog.find(callFilter)
                            .select("time billsec status agent extension campaignId")
                            .lean();
                        logs.forEach((log) => {
                            const first = Array.isArray(log?.agent) ? log.agent[0] : null;
                            const uuid = String(first?.user_uuid ?? "").trim() || extToUser.get(String(log?.extension ?? "").trim()) || "";
                            if (!uuid || !people.has(uuid))
                                return;
                            const start = log?.time instanceof Date ? log.time.getTime() : new Date(log?.time).getTime();
                            if (!Number.isFinite(start))
                                return;
                            [log?.sipcallID, log?.callID].forEach((id) => {
                                const text = String(id ?? "").trim().toLowerCase();
                                if (text)
                                    countedCallIds.add(text);
                            });
                            const list = calls.get(uuid) || [];
                            list.push({
                                start,
                                seconds: Math.max(0, Number(log?.billsec) || 0),
                                connected: String(log?.status ?? "").toUpperCase() === "ANSWERED",
                                campaign_id: String(log?.campaignId ?? ""),
                            });
                            calls.set(uuid, list);
                        });
                    }
                }
                catch (error) {
                    /* No tenant database means no campaign calls, not no report. */
                    console.warn("[agent-day] campaign call log not read:", error?.message || error);
                }
                /* CC-1: the rest of this person's talk time - queue calls, direct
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
                if (Events) {
                    const eventFilter = {
                        company_uuid: companyId,
                        user_uuid: { $in: uuids },
                        at: { $gte: rangeStart, $lt: rangeEnd },
                    };
                    if (campaignFilter)
                        eventFilter.campaign_id = campaignFilter;
                    const rows = await Events.find(eventFilter).select("user_uuid campaign_id event seconds at").lean();
                    rows.forEach((row) => {
                        const uuid = String(row?.user_uuid ?? "");
                        const list = events.get(uuid) || [];
                        list.push({
                            event: String(row?.event ?? ""),
                            seconds: Number(row?.seconds) || 0,
                            at: row?.at instanceof Date ? row.at.getTime() : new Date(row?.at).getTime(),
                            campaign_id: String(row?.campaign_id ?? ""),
                        });
                        events.set(uuid, list);
                    });
                }
            }
            /* Sorted once, so each window reads only its own slice. */
            calls.forEach((list) => list.sort((a, b) => a.start - b.start));
            events.forEach((list) => list.sort((a, b) => a.at - b.at));
            raw = { intervals, calls, events, start: rangeStart.getTime(), end: rangeEnd.getTime() };
            /* Every person's figures for every raw window; the closed ones are
               written back as rollups when this was the whole company. */
            const writes = [];
            people.forEach((person) => {
                const pi = intervals.get(person.user_uuid) || [];
                const pc = calls.get(person.user_uuid) || [];
                const pe = events.get(person.user_uuid) || [];
                rawWindows.forEach((window) => {
                    const figures = this.figuresFor(window, pi, pc, pe, now);
                    const isClosed = window.end + exports.ROLLUP_GRACE_MS <= now;
                    if (this.dayHasSomething(figures.summary) || figures.preview.length) {
                        days.set(dayKey(person.user_uuid, window.date), figures);
                        if (isClosed && !partial && !wantRaw) {
                            writes.push({
                                updateOne: {
                                    filter: { company_uuid: companyId, timezone, date: window.date, user_uuid: person.user_uuid },
                                    update: { $set: { name: person.name, extension: person.extension, day_end: new Date(window.end), summary: figures.summary, breaks: figures.breaks, preview: figures.preview, computed_at: new Date(now) } },
                                    upsert: true,
                                },
                            });
                        }
                    }
                });
            });
            if (!partial && !wantRaw) {
                uncovered.forEach((window) => writes.push({
                    updateOne: {
                        filter: { company_uuid: companyId, timezone, date: window.date, user_uuid: AgentDayRollupModel_1.ROLLUP_MARKER },
                        update: { $set: { name: "", extension: "", day_end: new Date(window.end), summary: null, breaks: [], preview: [], computed_at: new Date(now) } },
                        upsert: true,
                    },
                }));
            }
            if (writes.length) {
                for (let i = 0; i < writes.length; i += 500) {
                    await Rollups.bulkWrite(writes.slice(i, i + 500), { ordered: false });
                }
                console.log(`[agent-day] rolled up ${uncovered.length} day(s) for company ${companyId} in ${timezone}: ${writes.length} rows`);
            }
        }
        return { companyId, timezone, windows, now, people, days, raw, rolledUp: covered.size };
    }
    static sortedPeople(loaded) {
        return Array.from(loaded.people.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
    static range(loaded) {
        return {
            date_from: loaded.windows[0].date,
            date_to: loaded.windows[loaded.windows.length - 1].date,
            timezone: loaded.timezone,
            days: loaded.windows.length,
        };
    }
    static reply(loaded, out, extra = {}) {
        return {
            rows: out.rows,
            range: this.range(loaded),
            now: loaded.now,
            sources: SOURCES,
            truncated: out.truncated,
            max_rows: this.maxRows,
            ...extra,
        };
    }
    static flatten(row) {
        const summary = row;
        return {
            Agent: row.name,
            Extension: row.extension,
            Date: row.date,
            "Signed in": (0, agentDay_1.clockText)(summary.signed_in_s),
            "On duty": (0, agentDay_1.clockText)(summary.on_duty_s),
            "On calls": (0, agentDay_1.clockText)(summary.on_call_s),
            "Wrap-up": (0, agentDay_1.clockText)(summary.wrapup_s),
            "Free on duty": (0, agentDay_1.clockText)(summary.free_s),
            "Time on breaks": (0, agentDay_1.clockText)(summary.break_s),
            Breaks: (summary.breaks || []).map((b) => `${b.reason} x${b.count} ${(0, agentDay_1.clockText)(b.seconds)}`).join("; "),
            "Missed too many": (0, agentDay_1.clockText)(summary.missed_s),
            "Connected calls": summary.connected_calls,
            "Occupancy %": summary.occupancy_pct ?? "",
            "Productive %": summary.productive_pct ?? "",
            Adherence: summary.adherence ?? "Needs schedules",
            "First start": summary.first_start ? new Date(summary.first_start).toISOString() : "",
            "Last end": summary.last_end ? new Date(summary.last_end).toISOString() : "",
        };
    }
    /* One row per person per day. */
    static summary(request, userData) {
        return this.remembered(this.replyKey("summary", request, userData), () => this.summaryNow(request, userData));
    }
    static async summaryNow(request, userData) {
        const loaded = await this.load(request, userData, "summary");
        const out = new RowCollector(this.maxRows);
        for (const person of this.sortedPeople(loaded)) {
            for (const window of loaded.windows) {
                if (out.full)
                    break;
                const figures = loaded.days.get(dayKey(person.user_uuid, window.date));
                /* A day with nothing in it is left out so the report reads as activity, not a roster. */
                if (!figures || !this.dayHasSomething(figures.summary))
                    continue;
                out.push({ user_uuid: person.user_uuid, name: person.name, extension: person.extension, date: window.date, ...figures.summary });
            }
            if (out.full) {
                out.truncated = true;
                break;
            }
        }
        /* Adherence: only the rows with a published schedule get a number (services/workforceAdherence). */
        const adherence = await workforceAdherence_1.attachAdherence(await DatabaseManager_1.default.getInstance().getMainDB(), String(userData?.company_uuid ?? ""), loaded.timezone, out.rows, Number(loaded.now) || Date.now());
        const rows = request?.flat ? out.rows.map((r) => this.flatten(r)) : out.rows;
        return { ...this.reply(loaded, out, { sources: { ...SOURCES, adherence: adherence.source } }), rows };
    }
    /* Half-hour buckets, one row per person per bucket that has anything in
       it. Always from raw rows, so the request is bounded by person-days. */
    static intervals(request, userData) {
        return this.remembered(this.replyKey("intervals", request, userData), () => this.intervalsNow(request, userData));
    }
    static async intervalsNow(request, userData) {
        const loaded = await this.load(request, userData, "raw");
        const personDays = loaded.people.size * loaded.windows.length;
        if (personDays > this.maxIntervalPersonDays) {
            throw new HttpException_1.HttpException(422, `Half-hour intervals cover at most ${this.maxIntervalPersonDays} person-days at a time; this asks for ${loaded.people.size} people over ${loaded.windows.length} days. Pick fewer days or fewer people.`);
        }
        const raw = loaded.raw;
        const out = new RowCollector(this.maxRows);
        for (const person of this.sortedPeople(loaded)) {
            const intervals = raw?.intervals.get(person.user_uuid) || [];
            const calls = raw?.calls.get(person.user_uuid) || [];
            const events = raw?.events.get(person.user_uuid) || [];
            const longest = longestCallMs(calls);
            for (const window of loaded.windows) {
                if (out.full)
                    break;
                const dayIntervals = intervalsIn(intervals, window.start, window.end);
                const dayCalls = callsIn(calls, window.start, window.end, longest);
                const dayEvents = eventsIn(events, window.start, window.end);
                if (!dayIntervals.some((i) => i.bucket !== "off_duty") && !dayCalls.length && !dayEvents.length)
                    continue;
                for (const bucket of (0, agentDay_1.intervalWindows)(window)) {
                    if (out.full)
                        break;
                    const part = (0, agentDay_1.summariseWindow)(intervalsIn(dayIntervals, bucket.start, bucket.end), bucket, callsIn(dayCalls, bucket.start, bucket.end, longest), eventsIn(dayEvents, bucket.start, bucket.end));
                    if (!part.signed_in_s && !part.on_call_s && !part.wrapup_s)
                        continue;
                    out.push({
                        user_uuid: person.user_uuid,
                        name: person.name,
                        extension: person.extension,
                        date: window.date,
                        start: bucket.start,
                        end: bucket.end,
                        ...part,
                    });
                }
            }
            if (out.full) {
                out.truncated = true;
                break;
            }
        }
        return this.reply(loaded, out, { interval_minutes: 30, max_person_days: this.maxIntervalPersonDays });
    }
    /* Every break, one line each, with how far over the allowance it went. */
    static breaks(request, userData) {
        return this.remembered(this.replyKey("breaks", request, userData), () => this.breaksNow(request, userData));
    }
    static async breaksNow(request, userData) {
        const loaded = await this.load(request, userData, "breaks");
        const allowances = {};
        Object.entries(request?.allowances || {}).forEach(([key, minutes]) => {
            const n = Number(minutes);
            if (key && Number.isFinite(n) && n >= 0)
                allowances[key] = n;
        });
        const withAllowance = (b) => {
            const allowance = allowances[b.reason_id] ?? allowances[b.reason] ?? null;
            const limit = allowance !== null && Number.isFinite(Number(allowance)) ? Number(allowance) : null;
            return { ...b, allowance_minutes: limit, over_by_s: limit && limit > 0 ? Math.max(0, b.seconds - limit * 60) : 0 };
        };
        const all = [];
        const seen = new Set();
        this.sortedPeople(loaded).forEach((person) => {
            loaded.windows.forEach((window) => {
                const figures = loaded.days.get(dayKey(person.user_uuid, window.date));
                (figures?.breaks || []).forEach((detail) => {
                    /* A break across midnight sits in two days' figures; one line. */
                    const key = `${person.user_uuid}|${detail.started}`;
                    if (seen.has(key))
                        return;
                    seen.add(key);
                    all.push({ user_uuid: person.user_uuid, name: person.name, extension: person.extension, ...withAllowance(detail) });
                });
            });
        });
        all.sort((a, b) => a.started - b.started);
        const out = new RowCollector(this.maxRows);
        all.forEach((row) => out.push(row));
        const rows = request?.flat
            ? out.rows.map((r) => ({
                Agent: r.name,
                Extension: r.extension,
                Reason: r.reason,
                Started: new Date(r.started).toISOString(),
                Ended: r.ended ? new Date(r.ended).toISOString() : "still on break",
                Length: (0, agentDay_1.clockText)(r.seconds),
                Allowance: r.allowance_minutes === null ? "" : `${r.allowance_minutes} min`,
                "Over allowance": r.over_by_s ? (0, agentDay_1.clockText)(r.over_by_s) : "",
                "Set by": r.source,
            }))
            : out.rows;
        return { ...this.reply(loaded, out), rows };
    }
    /* Preview figures per campaign, person and day. */
    static preview(request, userData) {
        return this.remembered(this.replyKey("preview", request, userData), () => this.previewNow(request, userData));
    }
    static async previewNow(request, userData) {
        const loaded = await this.load(request, userData, "preview");
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const campaignFilter = String(request?.campaign_id ?? "").trim();
        const out = new RowCollector(this.maxRows);
        const campaignIds = new Set();
        for (const person of this.sortedPeople(loaded)) {
            for (const window of loaded.windows) {
                if (out.full)
                    break;
                const figures = loaded.days.get(dayKey(person.user_uuid, window.date));
                for (const entry of figures?.preview || []) {
                    if (out.full)
                        break;
                    if (campaignFilter && entry.campaign_id !== campaignFilter)
                        continue;
                    campaignIds.add(entry.campaign_id);
                    out.push({
                        campaign_id: entry.campaign_id,
                        campaign_name: "",
                        user_uuid: person.user_uuid,
                        name: person.name,
                        extension: person.extension,
                        date: window.date,
                        ...entry,
                    });
                }
            }
            if (out.full) {
                out.truncated = true;
                break;
            }
        }
        if (campaignIds.size && CampaignModel) {
            /* Names of the company's own campaigns only; an id from elsewhere stays an id. */
            const names = await CampaignModel.find({ _id: { $in: Array.from(campaignIds) }, company_uuid: loaded.companyId })
                .select("_id name")
                .lean();
            const byId = new Map(names.map((c) => [String(c._id), String(c?.name ?? "")]));
            out.rows.forEach((row) => {
                row.campaign_name = byId.get(row.campaign_id) || row.campaign_id;
            });
        }
        return this.reply(loaded, out, {
            sources: { ...SOURCES, preview: "browser preview events; a lead is counted when it was offered" },
        });
    }
}
exports.AgentDayRepository = AgentDayRepository;
//# sourceMappingURL=AgentDayRepository.js.map

//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/AgentDayRepository.ts?
}