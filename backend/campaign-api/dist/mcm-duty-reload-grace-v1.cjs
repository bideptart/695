"use strict";
/*
 * MCM_DUTY_RELOAD_GRACE_V1 (26 Oct 2026) - a page reload is not "App closed".
 *
 * Installed by apply-duty-reload-grace.sh as campaign-api dist/mcm-duty-reload-grace-v1.cjs, next to the duty
 * rule dist/mcm-duty-auto-v1.cjs (MCM_DUTY_STATE_V1, apply-campaign-duty-reports.sh). The rule file itself is NOT
 * changed: it stays byte-identical with default-api's services/McmDutyAutoCoreV1.js (apply-gateway-duty-agents.sh).
 * default-api needs nothing: it never handles a socket connect / disconnect (only the presence menu and sign-out).
 *
 * FAULT (26 Oct retest): socket-presence-api publishes callcampaign.queue.agent.status webOnline:false the moment
 * the last browser socket goes (also on every full page load) and webOnline:true when the new page connects, its
 * queue loop running every 10 s. campaign-api's QueueRepository.queueAgentStatus applied each at once: every
 * reload wrote "App closed" + "App opened" history rows and showed the person Off duty / Offline for ~10 s
 * (Aakash, 26 Oct 14:09-14:16 UTC: 24 rows in 7 minutes).
 *
 * NOW (hold / fire / recoverSoon, called from two marked inserts in QueueRepository.ts):
 *  - webOnline:false for a person who has an app session (user_sessions row): nothing is written yet; the
 *    disconnect waits GRACE seconds. A later disconnect while it waits keeps the first one (and its time).
 *  - webOnline:true while one waits: the wait is dropped - no history row, rows untouched (a reload). The
 *    online event then goes on as before (a no-op for rows that never left duty).
 *  - after GRACE seconds with no reconnect: user_sessions is read again; webOnline:true there (a reconnect whose
 *    event was not seen) -> nothing; otherwise the offline event runs through the normal path (the duty rule,
 *    its broadcast, or the old write when the rule is not installed), exactly as before, but TIMED AT THE
 *    DISCONNECT: the rule is given now = the moment the disconnect arrived (never before the person's newest
 *    history row or queue-row change, never in the future), so "App closed" and the Duty timer are exact.
 *  - no user_sessions row (no app session to come back to, e.g. a smoke test's made-up person), grace 0, or any
 *    error: handled at once, as before.
 *  - sign-out (default-api) while a disconnect waits: the sign-out is applied at once there; when the wait ends
 *    the rows are already off duty, so the rule writes nothing more.
 *  - a break across a reload: the rule never takes a break off on a disconnect, so nothing changes either way.
 *  - restart: waits live in this process. recoverSoon() (20 s after start) reads the disconnects of the last
 *    GRACE + 120 s from user_activities (socket-presence-api's own session record, closed in the same step that
 *    publishes the event); a person still web-offline whose newest history row is older than that disconnect
 *    waits again for what is left of GRACE (at least 0 s), so a restart neither loses a real close nor writes a
 *    reload that it interrupted.
 *
 * GRACE = 45 s. Measured on 695, 12-26 Oct 2026 (user_activities, 2014 disconnects followed by a reconnect):
 * reconnects come in steps of socket-presence-api's 10 s queue loop - 583 within 1 s, 186 by 10 s, 381 by 15 s,
 * 180 by 25 s, 56 by 45 s (1450 = 72% within 45 s); after 45 s they spread out evenly (15 by 60 s, 44 by 90 s,
 * then minutes and hours: people who really left). 45 s covers a reload plus three queue cycles; the price is
 * that after a REAL close the person still shows on duty for up to 45 s (+ the 10 s loop) - the history row
 * itself is timed at the disconnect, so reports lose nothing.
 */
const path = require("path");
const MARKER = "MCM_DUTY_RELOAD_GRACE_V1";
const FLAG = "mcm_reload_grace_closed_at";
const GRACE_S = 45;
const RECOVER_EXTRA_MS = 120e3;
const RECOVER_DELAY_MS = 20e3;
const REPLAY_TTL_MS = 60e3;
let graceMs = GRACE_S * 1000;
let corePath = path.join(__dirname, "mcm-duty-auto-v1.cjs");
const pending = new Map(); /* user uuid -> { at, request, ctx, timer } */
const replayAt = new Map(); /* user uuid -> { at, set } - read once by the wrapped rule */
let recoverStarted = false;
const secs = (ms) => Math.round(ms / 100) / 10;
const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Tests only (and a rehearsal on a copy): another grace / rule path. */
function configure(o) {
    if (o && Number.isFinite(o.graceMs) && o.graceMs >= 0) graceMs = o.graceMs;
    if (o && typeof o.corePath === "string" && o.corePath) corePath = o.corePath;
    return { graceMs, corePath, pending: pending.size };
}

/* The disconnect's time for the rule: never before the newest history row or queue-row change (a decision made
   while the disconnect waited stays first in the chain), never in the future. */
async function closeTime(input, uuid, at) {
    let t = at.getTime();
    try {
        const rows = input.agents ? await input.agents.find({ $or: [{ "user_detail.user_uuid": uuid }, { user_detail: { $type: "string", $regex: esc(uuid) } }] }, { projection: { name: 1, last_status_change: 1 } }).toArray() : [];
        const lsc = rows.reduce((m, r) => Math.max(m, Number(r?.last_status_change) || 0), 0);
        if (lsc * 1000 > t) t = lsc * 1000;
        const names = Array.from(new Set(rows.map((r) => String(r?.name ?? "")).filter(Boolean)));
        if (input.history) {
            const latest = await input.history.find({ $or: [{ user_uuid: uuid }, ...(names.length ? [{ agent: { $in: names } }] : [])] }, { projection: { at: 1 } }).sort({ at: -1 }).limit(1).next();
            if (latest?.at instanceof Date && latest.at.getTime() >= t) t = latest.at.getTime() + 1;
        }
    }
    catch (_e) {
        t = Date.now();
    }
    return new Date(Math.min(t, Date.now()));
}

/* The rule's apply() is given the disconnect's time for the one replayed offline event; every other call passes
   through untouched. The rule file is not changed (it stays byte-identical with default-api's copy). */
function wrapCore() {
    let core;
    try { core = require(corePath); } catch (_e) { return false; }
    if (!core || typeof core.apply !== "function") return false;
    if (core.apply.__mcmReloadGrace) return true;
    const orig = core.apply;
    const graced = async function (input) {
        const uuid = String(input?.userUuid ?? "").trim();
        const r = uuid && input?.event === "offline" && !(input?.now instanceof Date) ? replayAt.get(uuid) : null;
        if (!r) return orig.call(this, input);
        replayAt.delete(uuid);
        if (Date.now() - r.set > REPLAY_TTL_MS) return orig.call(this, input);
        return orig.call(this, { ...input, now: await closeTime(input, uuid, r.at) });
    };
    graced.__mcmReloadGrace = true;
    core.apply = graced;
    return true;
}

async function sessionOf(ctx, uuid) {
    const db = await ctx.getDb();
    return db.collection("user_sessions").findOne({ userUuid: uuid }, { projection: { webOnline: 1, mobileOnline: 1, desktopOnline: 1 } });
}

function schedule(uuid, at, request, ctx, delay) {
    const p = { at, request: { ...request }, ctx, timer: null };
    p.timer = setTimeout(() => { fire(uuid, p).catch((e) => console.error(`[duty] ${MARKER} offline ${uuid}: the held close failed:`, e?.message || e)); }, Math.max(0, delay));
    pending.set(uuid, p);
    return p;
}

async function fire(uuid, p) {
    if (pending.get(uuid) !== p) return;
    pending.delete(uuid);
    let s = null;
    try { s = await sessionOf(p.ctx, uuid); }
    catch (e) { console.error(`[duty] ${MARKER} offline ${uuid}: user_sessions not read (${e?.message || e}) - closing, as before`); }
    if (s && s.webOnline === true) {
        console.log(`[duty] ${MARKER} offline ${uuid}: the app session is back (user_sessions) - no App closed`);
        return;
    }
    console.log(`[duty] ${MARKER} offline ${uuid}: no reconnect within ${secs(graceMs)} s - closing as of ${p.at.toISOString()}`);
    await p.ctx.replay({ ...p.request, webOnline: false, [FLAG]: p.at.toISOString() });
}

/*
 * hold({ userUuid, request, getDb, replay }) - called first thing in queueAgentStatus.
 *   getDb: async () => native Db of the main database; replay: (request) => queueAgentStatus(request).
 * Returns the answer for a held disconnect, or null: go on as before (the replay, an online event, no session,
 * grace 0).
 */
async function hold(ctx) {
    const uuid = String(ctx?.userUuid ?? "").trim();
    const req = ctx?.request;
    if (!uuid || !req || typeof req.webOnline !== "boolean") return null;
    if (req[FLAG]) {
        const at = new Date(req[FLAG]);
        if (!Number.isNaN(at.getTime()) && wrapCore()) replayAt.set(uuid, { at, set: Date.now() });
        return null;
    }
    if (req.webOnline === true) {
        const p = pending.get(uuid);
        if (p) {
            clearTimeout(p.timer);
            pending.delete(uuid);
            console.log(`[duty] ${MARKER} online ${uuid}: back after ${secs(Date.now() - p.at.getTime())} s - a reload, no App closed / App opened`);
        }
        return null;
    }
    if (!(graceMs > 0)) return null;
    if (pending.has(uuid)) {
        console.log(`[duty] ${MARKER} offline ${uuid}: still waiting for a reconnect (since ${pending.get(uuid).at.toISOString()})`);
        return { success: true, message: "Queue agent status: the disconnect waits for a reconnect", matchedCount: 0, modifiedCount: 0, held: true, grace_s: graceMs / 1000, rule: MARKER };
    }
    const at = new Date();
    let s;
    try { s = await sessionOf(ctx, uuid); }
    catch (e) { console.error(`[duty] ${MARKER} offline ${uuid}: user_sessions not read (${e?.message || e}) - not held`); return null; }
    if (!s) {
        console.log(`[duty] ${MARKER} offline ${uuid}: no app session - not held`);
        return null;
    }
    if (pending.has(uuid)) return { success: true, message: "Queue agent status: the disconnect waits for a reconnect", matchedCount: 0, modifiedCount: 0, held: true, grace_s: graceMs / 1000, rule: MARKER };
    schedule(uuid, at, req, ctx, graceMs);
    console.log(`[duty] ${MARKER} offline ${uuid}: held ${secs(graceMs)} s for a reconnect`);
    return { success: true, message: "Queue agent status: the disconnect waits for a reconnect", matchedCount: 0, modifiedCount: 0, held: true, grace_s: graceMs / 1000, rule: MARKER };
}

/* After a restart: the disconnects that may have been waiting in the old process. */
async function recover(ctx) {
    if (!(graceMs > 0)) return { closes: 0, held: 0 };
    const db = await ctx.getDb();
    const windowMs = graceMs + RECOVER_EXTRA_MS;
    const since = new Date(Date.now() - windowMs);
    const closes = await db.collection("user_activities").find({ type: "session", closureType: { $in: ["offline", "device_offline"] }, leaveTimestamp: { $gte: since } }, { projection: { userUuid: 1, leaveTimestamp: 1 } }).toArray();
    const last = new Map();
    for (const c of closes) {
        const u = String(c?.userUuid ?? "").trim();
        if (!u || !(c.leaveTimestamp instanceof Date)) continue;
        if (!last.has(u) || last.get(u) < c.leaveTimestamp) last.set(u, c.leaveTimestamp);
    }
    let held = 0;
    for (const [u, at] of last) {
        if (pending.has(u)) continue;
        const s = await db.collection("user_sessions").findOne({ userUuid: u }, { projection: { webOnline: 1, mobileOnline: 1, desktopOnline: 1 } });
        if (!s || s.webOnline !== false) continue;
        const latest = await db.collection("agent_status_history").find({ user_uuid: u }, { projection: { at: 1 } }).sort({ at: -1 }).limit(1).next();
        if (latest?.at instanceof Date && latest.at.getTime() >= at.getTime() - 1000) continue; /* handled already, or decided since */
        schedule(u, at, { user_uuid: u, webOnline: false, mobileOnline: Boolean(s.mobileOnline), desktopOnline: Boolean(s.desktopOnline) }, ctx, at.getTime() + graceMs - Date.now());
        held++;
    }
    console.log(`[duty] ${MARKER} restart check: ${last.size} person(s) disconnected in the last ${secs(windowMs)} s, ${held} waiting again`);
    return { closes: last.size, held };
}

function recoverSoon(ctx, delayMs = RECOVER_DELAY_MS) {
    if (recoverStarted) return false;
    recoverStarted = true;
    console.log(`[duty] ${MARKER} loaded: a disconnect waits ${secs(graceMs)} s for a reconnect; restart check in ${secs(delayMs)} s`);
    setTimeout(() => { recover(ctx).catch((e) => console.error(`[duty] ${MARKER} restart check failed:`, e?.message || e)); }, Math.max(0, delayMs));
    return true;
}

module.exports = { MARKER, FLAG, GRACE_S, hold, recover, recoverSoon, configure, pendingCount: () => pending.size, _wrapCore: wrapCore };
