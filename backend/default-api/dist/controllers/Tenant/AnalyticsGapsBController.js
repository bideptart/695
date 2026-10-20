"use strict";
/*MCM_GATEWAY_GAPS_B_V1 (20 Oct 2026) - three Analytics reports that had no server side
 * (server/analytics-kits/CONTRACT-backend-gaps.md, gaps 8, 9 and 10). Mounted by
 * routers/analyticsGapsBRoute.js; nothing else in default-api calls this file.
 *
 * Who sees what: the RESOLVED system role and its reach, exactly as the call reports
 * and the AI quality report (services/ai/AiAccessScope.resolveAiScope, MCM_GATEWAY_
 * ANALYTICS_V3): ADMIN the company; MANAGER their location(s); SUB-ADMIN the groups
 * they manage; SUPERVISOR the groups they are in; anyone else themselves. A non-ADMIN
 * whose call-log permission is not "all" is narrowed to themselves. Fails closed.
 *
 *   POST /api/video/report/meetings      {from,to,tz,user_uuids?}       key "meetings-report"
 *       Forwarded to video-api POST /api/v1/meeting/report with the hosts the caller may
 *       see (host_uuids; null = the whole company), decided here, never by the browser.
 *       Host names come from the users table.
 *   POST /api/ai/report/topics           {from,to,tz,user_uuids?}       key "ai-topics"
 *       What calls were about, from the stored AI recaps (ai_call_recaps: intent,
 *       keywords, recap sentiment) and AI quality evaluations (ai_quality_evaluations:
 *       tags, sentiment). Only calls that HAVE a recap or an evaluation are measured
 *       (measured_calls); everything else is unknown, not "no topic".
 *   POST /api/call-queue/monitor/sessions {from,to,tz,actor_uuids?,target_uuids?}  key "monitor-sessions"
 *       The monitoring log written by socket-api (kit apply-monitor-sessions.sh) into
 *       Mongo monitor_sessions: every listen / whisper / barge / intercept the call
 *       manager accepted and every hang-up asked from a board. ADMIN: the company;
 *       managers / sub-admins / supervisors: sessions they made or on calls of people in
 *       their reach; anyone else: sessions they made or on their own calls.
 *
 * Capabilities: the three keys are added to GET /api/analytics/capabilities without
 * touching that controller - getters on its exported GATEWAY_CAPABILITIES object (read
 * with Object.assign when the answer is built). Each is true only when its data source
 * is really there: meetings-report when video-api answers its report capability,
 * ai-topics when the AI tables exist, monitor-sessions when socket-api's log writer has
 * announced itself (monitor_sessions doc _id "__mcm_installed").
 *
 * Read-only: SELECTs and Mongo finds only. Values reach SQL as replacements or through
 * sequelize.escape().
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.capabilityState = exports.installCapabilities = exports.utcRange = exports.topicKey = exports.callSentiment = exports.monitorSessions = exports.aiTopics = exports.meetingsReport = exports.MARK = void 0;
const axios = require("axios");
const mongoose = require("mongoose");
const moment = require("moment-timezone");
const { QueryTypes } = require("sequelize");
const { sequelize, tenantDb } = require("../../config/database");
const AiAccessScope = require("../../services/ai/AiAccessScope");
const AiCallAgentResolver = require("../../services/ai/AiCallAgentResolver");

exports.MARK = "MCM_GATEWAY_GAPS_B_V1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CALL_ID = /^[A-Za-z0-9._@:-]{1,100}$/;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
const QUEUE_ID = /^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i; // queues are Mongo ids here
const MAX_DAYS = 366;
const MAX_ROWS = 5000;
const SESSIONS_COLLECTION = "monitor_sessions";
const INSTALLED_ID = "__mcm_installed";

/* ------------------------------------------------------------------ helpers */
const ok = (res, result) => res.status(200).json({ success: true, data: { message: "Success.", result } });
const fail = (res, status, message, code) => res.status(status).json({ success: false, message, error: { code } });
const q = (sql, replacements, db) => (db || sequelize).query(sql, { replacements, type: QueryTypes.SELECT });
const uuidList = (v) => {
    const items = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
    return Array.from(new Set(items.map((x) => String(x == null ? "" : x).trim()).filter((x) => UUID.test(x)))).slice(0, 2000);
};
const asArray = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch (_e) { return []; } }
    return [];
};
const nameOf = (u) => [u && u.first_name, u && u.last_name].map((x) => String(x || "").trim()).filter(Boolean).join(" ") || null;
const isoOrNull = (d) => { const t = d ? new Date(d) : null; return t && Number.isFinite(t.getTime()) ? t.toISOString() : null; };

/** {from,to,tz} -> UTC bounds [start, end) of whole local days, the zone actually used,
 *  and the list of local days. Unknown zone -> UTC. More than 366 days -> the last 366. */
const utcRange = (body) => {
    let tz = String((body && body.tz) || "UTC").trim();
    if (tz === "Asia/Calcutta") tz = "Asia/Kolkata";
    if (!moment.tz.zone(tz)) tz = "UTC";
    const today = moment.tz(tz).format("YYYY-MM-DD");
    let to = DAY.test(String(body && body.to || "")) ? String(body.to) : today;
    let from = DAY.test(String(body && body.from || "")) ? String(body.from) : to;
    if (from > to) [from, to] = [to, from];
    if (moment.tz(to, tz).diff(moment.tz(from, tz), "days") > MAX_DAYS) from = moment.tz(to, tz).subtract(MAX_DAYS, "days").format("YYYY-MM-DD");
    const start = moment.tz(from, "YYYY-MM-DD", tz).startOf("day");
    const end = moment.tz(to, "YYYY-MM-DD", tz).add(1, "day").startOf("day");
    const days = [];
    for (const d = start.clone(); d.isBefore(end) && days.length <= MAX_DAYS; d.add(1, "day")) days.push(d.format("YYYY-MM-DD"));
    return { from, to, tz, start: start.toDate(), end: end.toDate(), days };
};
exports.utcRange = utcRange;
/** MySQL DATETIME text for a UTC instant (the server and its sessions run in UTC). */
const sqlTime = (d) => moment.utc(d).format("YYYY-MM-DD HH:mm:ss");

const dbNameOf = async (auth) => {
    const direct = String((auth && auth.db_name) || "").trim();
    if (direct) return direct;
    const rows = await q("SELECT db_name FROM companies WHERE uuid = :uuid LIMIT 1", { uuid: auth && auth.company_uuid });
    return String((rows[0] && rows[0].db_name) || "").trim();
};
const withTenant = async (auth, fn) => {
    const name = await dbNameOf(auth);
    if (!/^[A-Za-z0-9_]{1,64}$/.test(name)) throw new Error("no company database");
    const conn = tenantDb(name);
    try { return await fn(conn); }
    finally { try { await conn.close(); } catch (_e) { /* best effort */ } }
};
const peopleOf = async (companyUuid, uuids) => {
    const map = new Map();
    const list = Array.from(new Set((uuids || []).filter((u) => UUID.test(String(u || "")))));
    for (let i = 0; i < list.length; i += 500) {
        const rows = await q("SELECT uuid, first_name, last_name, extension FROM users WHERE company_uuid = :co AND uuid IN (:uuids)", { co: companyUuid, uuids: list.slice(i, i + 500) });
        rows.forEach((r) => map.set(String(r.uuid), r));
    }
    return map;
};
/** The caller's reach (AiAccessScope) and the people they asked for, inside it.
 *  people = null means "everyone in the company" (an ADMIN who named nobody). */
const reachAndPick = async (auth, asked) => {
    const scope = await AiAccessScope.resolveAiScope(auth);
    const want = uuidList(asked);
    if (scope.level === "company") return { scope, people: want.length ? want : null };
    const inReach = new Set(scope.user_uuids || []);
    return { scope, people: want.length ? want.filter((u) => inReach.has(u)) : Array.from(inReach) };
};
const scopeEcho = (scope) => ({ role: scope.role, level: scope.level });

/* ------------------------------------------------------------- meetings */
const videoUrl = (path) => `http://localhost:${process.env.VIDEO_PORT}/api/v1/${path}`;

const meetingsReport = async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    if (!UUID.test(companyUuid)) return fail(res, 401, "Sign in again.", "NO_COMPANY");
    const body = req.body || {};
    const range = utcRange(body);
    let pick;
    try { pick = await reachAndPick(auth, body.user_uuids); }
    catch (e) { return fail(res, 422, "The meetings report could not be loaded.", "MEETINGS_SCOPE_FAILED"); }
    let answer;
    try {
        const r = await axios.post(videoUrl("meeting/report"), {
            from: range.from, to: range.to, tz: range.tz,
            host_uuids: pick.people, /* null = the whole company; decided above, never the browser's */
        }, {
            headers: {
                "X-Tenant-company_uuid": companyUuid,
                "X-User-uuid": String(auth.uuid || ""),
                "X-User-role": pick.scope.role,
                "Content-Type": "application/json",
            },
            timeout: 20000,
            validateStatus: () => true,
        });
        if (r.status === 404) return fail(res, 503, "The meetings report is not installed on the video service yet.", "MEETINGS_REPORT_NOT_INSTALLED");
        if (r.status !== 200 || !r.data || !r.data.data || !r.data.data.result) return fail(res, 502, "The video service did not answer the meetings report.", "MEETINGS_REPORT_UPSTREAM");
        answer = r.data.data.result;
    }
    catch (e) {
        return fail(res, 503, "The video service did not answer.", "MEETINGS_REPORT_UNREACHABLE");
    }
    /* Host names from the people table (the meeting's own hostName is what the host
       was called when the meeting was made). */
    try {
        const hosts = (answer.by_host || []).map((h) => h.user_uuid);
        const people = await peopleOf(companyUuid, hosts);
        (answer.by_host || []).forEach((h) => { const p = people.get(String(h.user_uuid)); if (p && nameOf(p)) h.name = nameOf(p); });
        (answer.rows || []).forEach((r) => { const p = people.get(String(r.host_uuid)); if (p && nameOf(p)) r.host_name = nameOf(p); });
    }
    catch (_e) { /* names are a nicety; the figures stand */ }
    answer.scope = scopeEcho(pick.scope);
    return ok(res, answer);
};
exports.meetingsReport = meetingsReport;

/* --------------------------------------------------------------- topics */
const NO_TOPIC = new Set(["", "unknown", "none", "n/a", "na", "null", "undefined", "other", "unspecified"]);
/** The grouping key of a label: trimmed, lower case, inner spaces collapsed. "" = not a topic. */
const topicKey = (v) => {
    const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim().toLowerCase().slice(0, 120);
    return NO_TOPIC.has(s) ? "" : s;
};
exports.topicKey = topicKey;
/** One number per call in -1..1: the recap's positive minus negative share, else the
 *  evaluation's sentiment (positive 1, neutral / mixed 0, negative -1); null = none. */
const callSentiment = (recap, evaluation) => {
    if (recap && recap.sentiment_positive != null && recap.sentiment_negative != null) {
        const v = (Number(recap.sentiment_positive) - Number(recap.sentiment_negative)) / 100;
        if (Number.isFinite(v)) return Math.max(-1, Math.min(1, v));
    }
    const s = String((evaluation && evaluation.sentiment) || "").toLowerCase();
    if (s === "positive") return 1;
    if (s === "negative") return -1;
    if (s === "neutral" || s === "mixed") return 0;
    return null;
};
exports.callSentiment = callSentiment;

const aiTopics = async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    if (!UUID.test(companyUuid)) return fail(res, 401, "Sign in again.", "NO_COMPANY");
    const body = req.body || {};
    const range = utcRange(body);
    try {
        const pick = await reachAndPick(auth, body.user_uuids);
        const scope = pick.scope;
        const s = sqlTime(range.start), e = sqlTime(range.end);
        const evals = await q(`SELECT call_uuid, agent_uuid, agent_name, tags, sentiment, evaluated_at FROM ai_quality_evaluations
            WHERE company_uuid = :co AND evaluated_at >= :s AND evaluated_at < :e ORDER BY evaluated_at DESC LIMIT ${MAX_ROWS + 1}`, { co: companyUuid, s, e });
        const recaps = await q(`SELECT call_uuid, intent, keywords, sentiment_positive, sentiment_negative, created_at FROM ai_call_recaps
            WHERE company_uuid = :co AND created_at >= :s AND created_at < :e AND unavailable_reason IS NULL
              AND (COALESCE(intent, '') <> '' OR COALESCE(keywords, '[]') NOT IN ('', '[]') OR sentiment_positive IS NOT NULL)
            ORDER BY created_at DESC LIMIT ${MAX_ROWS + 1}`, { co: companyUuid, s, e });
        const truncated = evals.length > MAX_ROWS || recaps.length > MAX_ROWS;
        const calls = new Map();
        const callOf = (id) => { if (!calls.has(id)) calls.set(id, { id, evaluation: null, recap: null, agent: null, in_reach: false }); return calls.get(id); };
        evals.slice(0, MAX_ROWS).forEach((r) => { const c = callOf(String(r.call_uuid)); c.evaluation = r; if (UUID.test(String(r.agent_uuid || ""))) c.agent = String(r.agent_uuid); });
        recaps.slice(0, MAX_ROWS).forEach((r) => { callOf(String(r.call_uuid)).recap = r; });

        /* Recap-only calls name no agent: read it from the call's own record, in one pass
           (AiCallAgentResolver's rule: the call's own rows lead, answered legs first), and,
           for a reach below the company, whether a leg of the call is in reach (the call
           reports' rule, AiAccessScope.scopeSql). */
        const orphans = Array.from(calls.values()).filter((c) => !c.agent && CALL_ID.test(c.id)).map((c) => c.id);
        if (orphans.length) {
            await withTenant(auth, async (tenant) => {
                const reachSql = AiAccessScope.scopeSql(tenant, scope);
                const legs = [];
                for (let i = 0; i < orphans.length; i += 400) {
                    const ids = orphans.slice(i, i + 400);
                    legs.push(...await q(`SELECT xml_cdr_uuid, sipcall_id, bridge_uuid, b_leg_uuid, extension, members, destination_number, vm_target_extension, billsec,
                            (${reachSql}) AS in_reach
                        FROM call_history WHERE is_deleted = 'N' AND (xml_cdr_uuid IN (:ids) OR sipcall_id IN (:ids) OR bridge_uuid IN (:ids) OR b_leg_uuid IN (:ids))`, { ids }, tenant));
                }
                const byCall = new Map();
                for (const l of legs) for (const k of [l.xml_cdr_uuid, l.sipcall_id, l.bridge_uuid, l.b_leg_uuid]) {
                    const id = String(k || "");
                    if (!id || !calls.has(id)) continue;
                    if (!byCall.has(id)) byCall.set(id, []);
                    byCall.get(id).push(l);
                }
                const exts = new Set();
                const candidates = new Map();
                byCall.forEach((rows, id) => {
                    const own = rows.filter((r) => String(r.xml_cdr_uuid || "") === id);
                    const list = [...AiCallAgentResolver.candidateExtensions(own), ...AiCallAgentResolver.candidateExtensions(rows)].filter((v, i, a) => a.indexOf(v) === i);
                    candidates.set(id, list);
                    list.forEach((x) => exts.add(x));
                    if (rows.some((r) => Number(r.in_reach) === 1)) calls.get(id).in_reach = true;
                });
                if (exts.size) {
                    const people = await q("SELECT uuid, extension FROM users WHERE company_uuid = :co AND extension IN (:exts)", { co: companyUuid, exts: Array.from(exts) });
                    const byExt = new Map();
                    people.forEach((p) => { if (!byExt.has(String(p.extension))) byExt.set(String(p.extension), String(p.uuid)); });
                    candidates.forEach((list, id) => { const hit = list.find((x) => byExt.has(x)); if (hit) calls.get(id).agent = byExt.get(hit); });
                }
            });
        }

        /* Which calls count: the reach, then the people asked for. */
        const reachSet = scope.level === "company" ? null : new Set(scope.user_uuids || []);
        const pickSet = pick.people ? new Set(pick.people) : null;
        const kept = Array.from(calls.values()).filter((c) => {
            if (reachSet && !((c.agent && reachSet.has(c.agent)) || (!c.evaluation && c.in_reach))) return false;
            if (pickSet && !(c.agent && pickSet.has(c.agent))) return false;
            return true;
        });

        const topics = new Map(), keywords = new Map(), agents = new Map();
        let unlabelled = 0, unattributed = 0;
        for (const c of kept) {
            const labels = new Map();
            const add = (raw) => { const k = topicKey(raw); if (k && !labels.has(k)) labels.set(k, String(raw).replace(/\s+/g, " ").trim()); };
            if (c.recap) add(c.recap.intent);
            if (c.evaluation) asArray(c.evaluation.tags).forEach(add);
            if (c.recap) asArray(c.recap.keywords).forEach((k) => {
                const key = topicKey(k);
                if (!key) return;
                const t = keywords.get(key) || { keyword: String(k).trim(), calls: 0 };
                t.calls += 1; keywords.set(key, t);
            });
            const score = callSentiment(c.recap, c.evaluation);
            if (!labels.size) unlabelled += 1;
            labels.forEach((label, key) => {
                const t = topics.get(key) || { topic: label, calls: 0, _s: [] };
                t.calls += 1;
                if (score !== null) t._s.push(score);
                topics.set(key, t);
            });
            if (!c.agent) { unattributed += 1; continue; }
            const a = agents.get(c.agent) || { user_uuid: c.agent, name: null, calls: 0, _t: new Map() };
            a.calls += 1;
            labels.forEach((label, key) => a._t.set(key, { topic: (a._t.get(key) || { topic: label }).topic, calls: ((a._t.get(key) || {}).calls || 0) + 1 }));
            if (!a.name && c.evaluation && c.evaluation.agent_name) a.name = String(c.evaluation.agent_name);
            agents.set(c.agent, a);
        }
        const measured = kept.length;
        const names = await peopleOf(companyUuid, Array.from(agents.keys()));
        const result = {
            from: range.from, to: range.to, tz: range.tz,
            measured_calls: measured,
            unlabelled_calls: unlabelled,
            unattributed_calls: unattributed,
            rows: Array.from(topics.values())
                .map((t) => ({ topic: t.topic, calls: t.calls, share: measured ? Math.round((t.calls / measured) * 1000) / 1000 : null,
                    avg_sentiment: t._s.length ? Math.round((t._s.reduce((x, y) => x + y, 0) / t._s.length) * 100) / 100 : null,
                    sentiment_calls: t._s.length }))
                .sort((x, y) => y.calls - x.calls || x.topic.localeCompare(y.topic)),
            keywords: Array.from(keywords.values()).sort((x, y) => y.calls - x.calls || x.keyword.localeCompare(y.keyword)).slice(0, 100),
            by_agent: Array.from(agents.values())
                .map((a) => ({ user_uuid: a.user_uuid, name: nameOf(names.get(a.user_uuid)) || a.name, calls: a.calls,
                    top_topics: Array.from(a._t.values()).sort((x, y) => y.calls - x.calls || x.topic.localeCompare(y.topic)).slice(0, 5) }))
                .sort((x, y) => y.calls - x.calls),
            truncated,
            sources: {
                recaps: recaps.slice(0, MAX_ROWS).length,
                evaluations: evals.slice(0, MAX_ROWS).length,
                note: "Only calls with a stored AI recap (ai_call_recaps, intent / keywords / recap sentiment) or an AI quality evaluation (ai_quality_evaluations, tags / sentiment) are measured. A call can carry more than one topic, so shares can add up to more than 1. avg_sentiment is -1..1 (recap positive minus negative share; else the evaluation: positive 1, neutral or mixed 0, negative -1). Recaps are dated by when they were made, evaluations by when they were scored.",
            },
            scope: scopeEcho(scope),
        };
        return ok(res, result);
    }
    catch (e) {
        console.warn("[" + exports.MARK + "] topics failed:", (e && e.message) || e);
        return fail(res, 422, "The AI topics report could not be loaded.", "AI_TOPICS_FAILED");
    }
};
exports.aiTopics = aiTopics;

/* ----------------------------------------------------- monitoring sessions */
const sessionsDb = () => {
    const name = String(process.env.MONITOR_SESSIONS_DB || "").trim();
    const conn = mongoose.connection;
    if (!conn || conn.readyState !== 1) throw new Error("mongo not connected");
    return name ? conn.useDb(name, { useCache: true }).db : conn.db;
};
const ACTIONS = new Set(["listen", "whisper", "barge", "intercept", "hangup"]);

const monitorSessions = async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const me = String(auth.uuid || "").trim();
    if (!UUID.test(companyUuid)) return fail(res, 401, "Sign in again.", "NO_COMPANY");
    const body = req.body || {};
    const range = utcRange(body);
    try {
        const scope = await AiAccessScope.resolveAiScope(auth);
        const match = { kind: "session", company_uuid: companyUuid, started_at: { $gte: range.start, $lt: range.end } };
        const actors = uuidList(body.actor_uuids), targets = uuidList(body.target_uuids);
        if (actors.length) match.actor_uuid = { $in: actors };
        const docs = await sessionsDb().collection(SESSIONS_COLLECTION).find(match).sort({ started_at: -1 }).limit(MAX_ROWS + 1).toArray();
        const truncated = docs.length > MAX_ROWS;
        const list = docs.slice(0, MAX_ROWS);

        /* The agent on the call, from the extension the call manager acted on. */
        const exts = Array.from(new Set(list.map((d) => String(d.target_agent_extension || "")).filter((x) => EXT.test(x))));
        const byExt = new Map();
        if (exts.length) (await q("SELECT uuid, extension FROM users WHERE company_uuid = :co AND extension IN (:exts)", { co: companyUuid, exts })).forEach((p) => { if (!byExt.has(String(p.extension))) byExt.set(String(p.extension), String(p.uuid)); });
        list.forEach((d) => { if (!d.target_agent_uuid && byExt.has(String(d.target_agent_extension || ""))) d.target_agent_uuid = byExt.get(String(d.target_agent_extension)); });

        /* Reach: ADMIN all; others sessions they made, or on calls of people in reach. */
        let rows = list;
        if (scope.level !== "company") {
            const people = new Set(scope.user_uuids || [me]);
            const extsInReach = new Set((scope.extensions || []).map(String));
            rows = list.filter((d) => d.actor_uuid === me || people.has(String(d.target_agent_uuid || "")) || (d.target_agent_extension && extsInReach.has(String(d.target_agent_extension))));
        }
        if (targets.length) { const t = new Set(targets); rows = rows.filter((d) => t.has(String(d.target_agent_uuid || ""))); }

        /* ended_at: written as the action's own end for a hang-up; for a monitor session
           the call manager does not report when the supervisor's leg ends, but the session
           cannot outlast the call it listens to, so a session still open is closed at the
           end of that call (call_history.end_stamp), marked ended_at_source "call_end". */
        const open = rows.filter((d) => !d.ended_at).flatMap((d) => [d.call_id, d.target_uuid]).map((x) => String(x || "")).filter((x) => CALL_ID.test(x));
        const ends = new Map(), queues = new Map();
        const needQueue = rows.filter((d) => !d.queue_uuid).flatMap((d) => [d.call_id, d.target_uuid]).map((x) => String(x || "")).filter((x) => CALL_ID.test(x));
        const ids = Array.from(new Set([...open, ...needQueue]));
        if (ids.length) {
            await withTenant(auth, async (tenant) => {
                for (let i = 0; i < ids.length; i += 400) {
                    const part = ids.slice(i, i + 400);
                    const legs = await q(`SELECT xml_cdr_uuid, sipcall_id, bridge_uuid, b_leg_uuid, end_stamp, forward_type, forward_value FROM call_history
                        WHERE is_deleted = 'N' AND (xml_cdr_uuid IN (:ids) OR sipcall_id IN (:ids) OR bridge_uuid IN (:ids) OR b_leg_uuid IN (:ids))`, { ids: part }, tenant);
                    for (const l of legs) for (const k of [l.xml_cdr_uuid, l.sipcall_id, l.bridge_uuid, l.b_leg_uuid]) {
                        const id = String(k || "");
                        if (!id) continue;
                        if (l.end_stamp) { const t = new Date(l.end_stamp); if (!ends.has(id) || t > ends.get(id)) ends.set(id, t); }
                        if (l.forward_type === "QUEUE" && QUEUE_ID.test(String(l.forward_value || "")) && !queues.has(id)) queues.set(id, String(l.forward_value));
                    }
                }
            });
        }
        const names = await peopleOf(companyUuid, Array.from(new Set(rows.flatMap((d) => [d.actor_uuid]))));
        const out = rows.map((d) => {
            let ended = d.ended_at ? new Date(d.ended_at) : null, source = d.ended_at ? (d.action === "hangup" ? "action" : "monitor_leg") : null;
            if (!ended) {
                const t = ends.get(String(d.target_uuid || "")) || ends.get(String(d.call_id || ""));
                if (t && t >= new Date(d.started_at)) { ended = t; source = "call_end"; }
            }
            return {
                id: String(d._id),
                company_uuid: d.company_uuid,
                actor_uuid: d.actor_uuid || null,
                actor_name: nameOf(names.get(String(d.actor_uuid))) || d.actor_name || null,
                action: ACTIONS.has(d.action) ? d.action : String(d.action || ""),
                call_id: d.call_id || null,
                target_agent_uuid: d.target_agent_uuid || null,
                target_agent_extension: d.target_agent_extension || null,
                queue_uuid: d.queue_uuid || queues.get(String(d.target_uuid || "")) || queues.get(String(d.call_id || "")) || null,
                started_at: isoOrNull(d.started_at),
                ended_at: isoOrNull(ended),
                ended_at_source: source,
                seconds: ended ? Math.max(0, Math.round((ended - new Date(d.started_at)) / 1000)) : null,
            };
        });
        const totals = { sessions: out.length };
        ACTIONS.forEach((a) => { totals[a] = out.filter((r) => r.action === a).length; });
        totals.actors = new Set(out.map((r) => r.actor_uuid).filter(Boolean)).size;
        totals.agents = new Set(out.map((r) => r.target_agent_uuid).filter(Boolean)).size;
        const monitorSecs = out.filter((r) => r.action !== "hangup" && r.seconds !== null).map((r) => r.seconds);
        totals.monitor_seconds = monitorSecs.reduce((x, y) => x + y, 0);
        totals.open = out.filter((r) => r.action !== "hangup" && !r.ended_at).length;
        const installed = await sessionsDb().collection(SESSIONS_COLLECTION).findOne({ _id: INSTALLED_ID });
        return ok(res, { from: range.from, to: range.to, tz: range.tz, rows: out, totals, truncated,
            measured_since: installed ? isoOrNull(installed.at) : null, scope: scopeEcho(scope) });
    }
    catch (e) {
        console.warn("[" + exports.MARK + "] monitor sessions failed:", (e && e.message) || e);
        return fail(res, 422, "The monitoring log could not be loaded.", "MONITOR_SESSIONS_FAILED");
    }
};
exports.monitorSessions = monitorSessions;

/* ------------------------------------------------------------ capabilities */
const state = { "meetings-report": false, "ai-topics": false, "monitor-sessions": false, checked_at: null };
exports.capabilityState = state;
const refresh = async () => {
    try {
        const r = await axios.get(videoUrl("meeting/report/capabilities"), { timeout: 1500, validateStatus: () => true });
        state["meetings-report"] = r.status === 200 && !!(r.data && r.data.data && r.data.data.result && r.data.data.result["meetings-report"] === true);
    }
    catch (_e) { state["meetings-report"] = false; }
    try {
        const t = await q("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('ai_call_recaps', 'ai_quality_evaluations')", {});
        state["ai-topics"] = Number(t[0] && t[0].n) > 0;
    }
    catch (_e) { state["ai-topics"] = false; }
    try { state["monitor-sessions"] = !!(await sessionsDb().collection(SESSIONS_COLLECTION).findOne({ _id: INSTALLED_ID }, { projection: { _id: 1 } })); }
    catch (_e) { state["monitor-sessions"] = false; }
    state.checked_at = new Date().toISOString();
};
/** Put the three keys on the gateway's own capability object as getters (no edit to
 *  AnalyticsGatewayController), and keep them fresh every 60 s. Returns false when that
 *  controller is not there or has another shape - the keys then simply read false. */
let installed = false;
const installCapabilities = () => {
    if (installed) return true;
    let caps;
    try { caps = require("./AnalyticsGatewayController").GATEWAY_CAPABILITIES; }
    catch (_e) { caps = null; }
    if (!caps || typeof caps !== "object") { console.warn("[" + exports.MARK + "] GATEWAY_CAPABILITIES not found - capability keys stay false"); return false; }
    ["meetings-report", "ai-topics", "monitor-sessions"].forEach((k) => {
        Object.defineProperty(caps, k, { enumerable: true, configurable: true, get: () => state[k] === true });
    });
    installed = true;
    setTimeout(() => { refresh().catch(() => undefined); }, 3000).unref();
    setInterval(() => { refresh().catch(() => undefined); }, 60 * 1000).unref();
    return true;
};
exports.installCapabilities = installCapabilities;
exports.refreshCapabilities = refresh;
