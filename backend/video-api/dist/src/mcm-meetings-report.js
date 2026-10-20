"use strict";
/*MCM_MEETINGS_REPORT_V1 (20 Oct 2026) - the meetings report for Analytics (CONTRACT-backend-gaps.md, gap 8).
 *
 *   POST /api/v1/meeting/report               (behind VideoAuth: x-tenant-company_uuid + x-user-uuid)
 *        body { from, to, tz, host_uuids }    host_uuids: null = every host of the company,
 *                                              [] = nobody, [..] = only meetings these people host.
 *        The gateway (default-api /api/video/report/meetings) decides host_uuids from the
 *        caller's resolved role and reach; this service only applies it.
 *   GET  /api/v1/meeting/report/capabilities  { "meetings-report": true }   (no data, no auth)
 *
 * What counts (read-only, Mongo of this service: meetings, meeting_invites,
 * meet_participant_logs, video_recordings):
 *   a meeting HELD in the range = companyId is the caller's company, status COMPLETED or START
 *     (START = still on), and its start (startUtc, else createdAt) falls in [from, to] in tz.
 *     PENDING meetings whose time has passed never started; they are counted apart as
 *     not_held and are not in the figures.
 *   minutes  = endUtc - startUtc for a COMPLETED meeting (video-api writes endUtc when the
 *              meeting ends), now - startUtc for one still on; capped at 24 h.
 *   participants = distinct people who joined: invitees marked meetJoined / joinStatus YES,
 *              plus anyone in meet_participant_logs for the meeting (user uuid, else jid),
 *              plus the host when isHostJoined.
 *   recorded = recordingFileName set, or a video_recordings row for the meeting.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MARK = "MCM_MEETINGS_REPORT_V1";
const mongoose = require("mongoose");
const moment = require("moment-timezone");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const MAX_MEETINGS = 20000;
const MAX_ROWS = 500;
const DAY_MINUTES = 24 * 60;

const range = (body) => {
    let tz = String((body && body.tz) || "UTC").trim();
    if (tz === "Asia/Calcutta") tz = "Asia/Kolkata";
    if (!moment.tz.zone(tz)) tz = "UTC";
    const today = moment.tz(tz).format("YYYY-MM-DD");
    let to = DAY.test(String((body && body.to) || "")) ? String(body.to) : today;
    let from = DAY.test(String((body && body.from) || "")) ? String(body.from) : to;
    if (from > to) [from, to] = [to, from];
    if (moment.tz(to, tz).diff(moment.tz(from, tz), "days") > MAX_DAYS) from = moment.tz(to, tz).subtract(MAX_DAYS, "days").format("YYYY-MM-DD");
    const start = moment.tz(from, "YYYY-MM-DD", tz).startOf("day");
    const end = moment.tz(to, "YYYY-MM-DD", tz).add(1, "day").startOf("day");
    const days = [];
    for (const d = start.clone(); d.isBefore(end) && days.length <= MAX_DAYS; d.add(1, "day")) days.push(d.format("YYYY-MM-DD"));
    return { from, to, tz, start: start.toDate(), end: end.toDate(), days };
};
exports.range = range;

const hostList = (v) => {
    if (v === null || v === undefined) return null;
    if (!Array.isArray(v)) return [];
    return Array.from(new Set(v.map((x) => String(x == null ? "" : x).trim()).filter((x) => UUID.test(x)))).slice(0, 5000);
};
const round1 = (n) => Math.round(n * 10) / 10;

/** The report, from the database handle (exported for the proof test). */
const buildReport = async (db, companyUuid, body, now = new Date()) => {
    const r = range(body);
    const hosts = hostList(body && body.host_uuids);
    const base = { companyId: companyUuid };
    if (hosts) base.createdById = { $in: hosts };
    const when = { $gte: r.start, $lt: r.end };
    const startedIn = { $or: [{ startUtc: when }, { startUtc: null, createdAt: when }] };
    const meetings = hosts && !hosts.length ? [] : await db.collection("meetings").find(
        { $and: [base, startedIn, { status: { $in: ["COMPLETED", "START"] } }] },
        { projection: { meetingId: 1, name: 1, createdById: 1, hostName: 1, status: 1, type: 1, startUtc: 1, endUtc: 1, createdAt: 1, isHostJoined: 1, recordingFileName: 1 } },
    ).sort({ startUtc: -1 }).limit(MAX_MEETINGS + 1).toArray();
    const notHeld = hosts && !hosts.length ? 0 : await db.collection("meetings").countDocuments(
        { $and: [base, startedIn, { status: "PENDING" }, { $or: [{ startUtc: { $lt: now } }, { startUtc: null, createdAt: { $lt: now } }] }] });
    const truncated = meetings.length > MAX_MEETINGS;
    const list = meetings.slice(0, MAX_MEETINGS);
    const ids = list.map((m) => String(m.meetingId || "")).filter(Boolean);

    const joined = new Map(); // meetingId -> Set of people
    const person = (id) => { if (!joined.has(id)) joined.set(id, new Set()); return joined.get(id); };
    const recordedIds = new Set();
    for (let i = 0; i < ids.length; i += 1000) {
        const part = ids.slice(i, i + 1000);
        const invites = await db.collection("meeting_invites").find({ companyId: companyUuid, meetingId: { $in: part } }, { projection: { meetingId: 1, user_detail: 1 } }).toArray();
        invites.forEach((inv) => (Array.isArray(inv.user_detail) ? inv.user_detail : []).forEach((u) => {
            if (!u || !(u.meetJoined === true || u.joinStatus === "YES")) return;
            const key = u.userId ? "u:" + u.userId : u.email ? "e:" + String(u.email).toLowerCase() : u.hash ? "h:" + u.hash : null;
            if (key) person(String(inv.meetingId)).add(key);
        }));
        const logs = await db.collection("meet_participant_logs").find({ chatId: { $in: part } }, { projection: { chatId: 1, userUuid: 1, jid: 1 } }).toArray();
        logs.forEach((l) => { const key = l.userUuid ? "u:" + l.userUuid : l.jid ? "j:" + l.jid : null; if (key) person(String(l.chatId)).add(key); });
        const recs = await db.collection("video_recordings").find({ companyId: companyUuid, meetingId: { $in: part } }, { projection: { meetingId: 1 } }).toArray();
        recs.forEach((x) => recordedIds.add(String(x.meetingId)));
    }

    const byDay = new Map(r.days.map((d) => [d, { day: d, meetings: 0, minutes: 0, participants: 0, count: 0 }]));
    const byHost = new Map();
    const rows = [];
    const totals = { meetings: 0, minutes: 0, participants: 0, recorded: 0, not_held: notHeld, ongoing: 0 };
    for (const m of list) {
        const id = String(m.meetingId || "");
        const start = m.startUtc ? new Date(m.startUtc) : new Date(m.createdAt);
        const ongoing = m.status === "START";
        const stop = ongoing ? now : (m.endUtc ? new Date(m.endUtc) : null);
        const minutes = stop && stop > start ? round1(Math.min((stop - start) / 60000, DAY_MINUTES)) : 0;
        const people = new Set(joined.get(id) || []);
        if (m.isHostJoined && m.createdById) people.add("u:" + m.createdById);
        const participants = people.size;
        const recorded = !!m.recordingFileName || recordedIds.has(id);
        totals.meetings += 1; totals.minutes += minutes; totals.participants += participants; if (recorded) totals.recorded += 1; if (ongoing) totals.ongoing += 1;
        const day = moment(start).tz(r.tz).format("YYYY-MM-DD");
        const d = byDay.get(day);
        if (d) { d.meetings += 1; d.count += 1; d.minutes += minutes; d.participants += participants; }
        const hostKey = String(m.createdById || "");
        const h = byHost.get(hostKey) || { user_uuid: m.createdById || null, name: m.hostName || null, meetings: 0, minutes: 0, participants: 0, recorded: 0 };
        h.meetings += 1; h.minutes += minutes; h.participants += participants; if (recorded) h.recorded += 1;
        byHost.set(hostKey, h);
        if (rows.length < MAX_ROWS) rows.push({
            id, title: m.name || null, host_uuid: m.createdById || null, host_name: m.hostName || null,
            type: m.type || null, status: m.status, start: start.toISOString(),
            end: ongoing ? null : (m.endUtc ? new Date(m.endUtc).toISOString() : null),
            minutes, participants, recorded,
        });
    }
    totals.minutes = round1(totals.minutes);
    byDay.forEach((d) => { d.minutes = round1(d.minutes); });
    byHost.forEach((h) => { h.minutes = round1(h.minutes); });
    return {
        from: r.from, to: r.to, tz: r.tz,
        totals,
        by_day: Array.from(byDay.values()),
        by_host: Array.from(byHost.values()).sort((a, b) => b.meetings - a.meetings || b.minutes - a.minutes),
        rows,
        rows_total: list.length,
        truncated,
        /* the names an earlier screen read, same figures */
        total: totals.meetings, minutes: totals.minutes, recorded: totals.recorded,
        avg_participants: totals.meetings ? round1(totals.participants / totals.meetings) : 0,
        hosts: hosts === null ? "company" : hosts.length,
    };
};
exports.buildReport = buildReport;

const handler = async (req, res) => {
    const user = req.user || {};
    const companyUuid = String(user.companyUuid || "").trim();
    if (!UUID.test(companyUuid)) return res.status(401).json({ success: false, message: "Missing required headers" });
    try {
        const db = mongoose.connection && mongoose.connection.readyState === 1 ? mongoose.connection.db : null;
        if (!db) return res.status(503).json({ success: false, message: "The meetings database is not connected." });
        const result = await buildReport(db, companyUuid, req.body || {});
        return res.status(200).json({ success: true, data: { message: "Success.", result } });
    }
    catch (e) {
        console.warn("[" + exports.MARK + "] report failed:", (e && e.message) || e);
        return res.status(422).json({ success: false, message: "The meetings report could not be loaded." });
    }
};
exports.handler = handler;
const capabilities = (_req, res) => res.status(200).json({ success: true, data: { message: "Success.", result: { "meetings-report": true } } });
exports.capabilities = capabilities;
