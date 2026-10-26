"use strict";
/*
 * MCM_DUTY_STATE_V1 (24 Oct 2026) - one rule for every AUTOMATIC writer of a person's duty
 * (the queue-agent rows in Mongo `agents`: Available = on duty, On Break (+ break_reason) = on break,
 * Logged Out = off duty) and the duty history (`agent_status_history`, one row per change).
 *
 * Installed byte-identical in two services by two kits:
 *   campaign-api  dist/mcm-duty-auto-v1.cjs        (apply-campaign-duty-reports.sh) - presence connect /
 *                 disconnect (NATS callcampaign.queue.agent.status from socket-presence-api)
 *   default-api   dist/services/McmDutyAutoV1.js   (apply-gateway-duty-agents.sh)   - POST /api/user/update-status
 *                 (the presence menu) and sign-out of the last device (AuthController.logOutUser,
 *                 PersonStateService.endAllSessions)
 *
 * FAULT (Analytics fix package P6): those writers rewrote EVERY queue row of the person with no history
 * row and no last_status_change: closing the browser during "Lunch" turned the rows Logged Out ("Off duty"
 * while the history still said On Break), reopening it turned every row Available (a break or an ended
 * shift silently undone), picking "Away" turned an off-duty person On Break.
 *
 * RULE
 *  - The person's own and a supervisor's decisions (Start / Break <reason> / End shift, setDuty in
 *    campaign-api) are never undone by an automatic writer. An automatic writer only changes rows it may
 *    change, and only undoes what it did itself: every row it changes carries a mark
 *    `mcm_duty_auto` {kind, by, at, set_status, from_status, from_state}; a mark counts only while the row
 *    is still exactly as the writer left it (same status, last_status_change === mark.at, and for a presence
 *    break the same presence reason), so any later
 *    decision by anyone (which always moves last_status_change) retires it without touching this field.
 *  - "offline"  (presence: the last web tab closed): rows ON DUTY -> Logged Out (marked). A break stays a
 *                break; off duty stays off duty.
 *  - "online"   (presence: a web tab connected): rows this rule signed out (valid "off" mark) -> Available.
 *                Rows Logged Out WITHOUT a valid mark (written before this rule, or by an unrecorded
 *                writer) follow the person's last history row: none -> Available (as before); Available ->
 *                Available; an OPEN On Break row -> On Break with that reason (the break goes on, e.g. the
 *                Lunch that presence used to erase); Logged Out by the system (source "system": a sign-out,
 *                the idle sweep, a lost connection, this rule) -> Available, as before; Logged Out by the
 *                person or a supervisor (End shift) -> left off duty: only a person ends a shift for good.
 *                On duty / on break rows are never touched.
 *  - "signout"  (signed out of the last device): rows on duty or on break -> Logged Out (marked "off", so
 *                the next sign-in puts the person on duty, as before). Off duty stays off duty.
 *  - "presence" with status away / busy / dnd / holiday: rows ON DUTY -> On Break, reason "Away" / "Busy" /
 *                "Do not disturb" / "Holiday" (marked "break"). A real break and off duty are left alone.
 *    "presence" with status online: rows this rule put On Break (valid "break" mark) -> Available; legacy
 *                On Break rows with no reason at all (only the old presence writer made those: a break
 *                chosen by a person always has a reason) -> Available; rows this rule signed out -> Available.
 *                Logged Out rows without a valid mark (an ended shift) are left alone.
 *  - Suspended seats (suspended_member) are never touched.
 *  - A history row (source "system", reason naming the cause) is written whenever the person's duty after
 *    the change differs from their last history row (bucket, or break reason) - so every change the pages
 *    show has a row, and a restore that only re-asserts the recorded state (the open Lunch) adds none.
 *    The previous open row is closed first (same as campaign-api recordDuty). last_status_change is set.
 *  - Rows with a pending_duty (a change asked for during a queue call) are left to the picker.
 * Raw driver collections are used on purpose: the services' mongoose schemas do not all declare
 * break_reason / mcm_duty_auto (strict mode would drop them).
 */
const FIELD = "mcm_duty_auto";
const ON_CALL_STATUSES = ["on queue call", "in a queue call", "on call"];
const PRESENCE_LABELS = { away: "Away", busy: "Busy", dnd: "Do not disturb", holiday: "Holiday" };
const ON = { status: "Available", state: "Waiting" };
const OFF = { status: "Logged Out", state: "Logged Out" };
const BREAK = { status: "On Break", state: "Idle" };
const lower = (v) => String(v ?? "").trim().toLowerCase();

/* Same reading as campaign-api QueueRepository.dutyOfRow. */
function dutyOfRow(row) {
    const status = lower(row?.status);
    const state = lower(row?.state);
    if (["logged out", "loggedout", "logged off"].includes(status) || state === "logged out")
        return "off_duty";
    if (["on break", "onbreak", "break"].includes(status))
        return "on_break";
    if (["available", "available (on demand)", "available on demand"].includes(status) || ON_CALL_STATUSES.includes(status))
        return "on_duty";
    return "off_duty";
}
/* Same reading as campaign-api services/agentDay.bucketOf (the history readers). */
function bucketOfStatus(status) {
    const s = lower(status);
    if (s === "available") return "on_duty";
    if (s === "on break") return "on_break";
    if (s === "logged out" || s === "") return "off_duty";
    if (s.includes("missed")) return "missed";
    return "other";
}
function markOf(row) {
    const m = row?.[FIELD];
    if (!m || typeof m !== "object") return null;
    if (Number(row?.last_status_change) !== Number(m.at)) return null;
    if (lower(row?.status) !== lower(m.set_status)) return null;
    if (m.kind === "break" && String(row?.break_reason?.id ?? "") !== `presence_${m.status}`) return null;
    return m;
}
function hasReason(row) {
    const r = row?.break_reason;
    return Boolean(r && typeof r === "object" && (String(r.name ?? "").trim() || String(r.id ?? "").trim()));
}
function escapeRegex(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function userFilter(userUuid) {
    return { $or: [{ "user_detail.user_uuid": userUuid }, { user_detail: { $type: "string", $regex: escapeRegex(userUuid) } }] };
}
/* The person's duty across all rows: the rows normally agree; when they do not, the row changed most
   recently wins (campaign-api dutySummary). */
function summaryOf(rows) {
    if (!rows.length) return { duty: "off_duty", reason: "", reason_id: "" };
    const duties = rows.map(dutyOfRow);
    let pick = rows[0];
    if (new Set(duties).size > 1)
        pick = rows.reduce((top, r) => (Number(r?.last_status_change) || 0) > (Number(top?.last_status_change) || 0) ? r : top, rows[0]);
    const duty = dutyOfRow(pick);
    const withReason = duty === "on_break" ? (rows.find((r) => dutyOfRow(r) === "on_break" && hasReason(r)) || pick) : null;
    return {
        duty,
        reason: withReason ? String(withReason?.break_reason?.name ?? "") : "",
        reason_id: withReason ? String(withReason?.break_reason?.id ?? "") : "",
    };
}
function personOf(rows) {
    for (const r of rows) {
        const d = r?.user_detail && typeof r.user_detail === "object" ? r.user_detail : null;
        const name = String(r?.name ?? "");
        const at = name.lastIndexOf("@");
        const extension = String(d?.extension ?? "").trim() || (at > 0 ? name.slice(0, at) : "");
        const domain = at > 0 ? name.slice(at + 1) : "";
        if (extension && domain) return { extension, domain, agent: `${extension}@${domain}` };
    }
    return { extension: "", domain: "", agent: "" };
}
const DUTY_STATUS = { on_duty: "Available", on_break: "On Break", off_duty: "Logged Out" };

/* The target of one row for one event; null = leave the row as it is. */
function targetFor(row, ev, latest) {
    if (row?.suspended_member) return null;
    if (row?.pending_duty && typeof row.pending_duty === "object") return null;
    const duty = dutyOfRow(row);
    const mark = markOf(row);
    if (ev.kind === "offline") {
        return duty === "on_duty" ? { ...OFF, break_reason: null, mark: { kind: "off", by: "presence" } } : null;
    }
    if (ev.kind === "signout") {
        return duty === "on_duty" || duty === "on_break" ? { ...OFF, break_reason: null, mark: { kind: "off", by: "signout" } } : null;
    }
    if (ev.kind === "online") {
        if (duty !== "off_duty") return null;
        if (mark && mark.kind === "off") return { ...ON, break_reason: null, mark: null };
        if (!latest) return { ...ON, break_reason: null, mark: null, legacy: "no history" };
        const b = bucketOfStatus(latest.status);
        if (b === "on_duty") return { ...ON, break_reason: null, mark: null, legacy: "history on duty" };
        if (b === "off_duty" && lower(latest.source) === "system") return { ...ON, break_reason: null, mark: null, legacy: "signed out by the system" };
        if (b === "on_break" && (latest.ended_at === null || latest.ended_at === undefined)) {
            const at = latest.at instanceof Date ? Math.floor(latest.at.getTime() / 1000) : Number(latest.at_epoch) || 0;
            return { ...BREAK, break_reason: { id: String(latest.reason_id ?? ""), name: String(latest.reason ?? "") }, mark: null, lsc: at || undefined, legacy: "open break in history" };
        }
        return null;
    }
    if (ev.kind === "presence") {
        const s = lower(ev.socketStatus);
        if (s === "online") {
            if (duty === "on_break" && mark && mark.kind === "break") return { ...ON, break_reason: null, mark: null };
            if (duty === "on_break" && !mark && !hasReason(row)) return { ...ON, break_reason: null, mark: null, legacy: "break without a reason" };
            if (duty === "off_duty" && mark && mark.kind === "off") return { ...ON, break_reason: null, mark: null };
            return null;
        }
        const label = PRESENCE_LABELS[s];
        if (!label) return null;
        const reason = { id: `presence_${s}`, name: label };
        if (duty === "on_duty") return { ...BREAK, break_reason: reason, mark: { kind: "break", by: "presence", status: s } };
        if (duty === "on_break" && mark && mark.kind === "break" && mark.status !== s)
            return { ...BREAK, break_reason: reason, mark: { kind: "break", by: "presence", status: s } };
        return null;
    }
    return null;
}
function reasonFor(ev, after) {
    if (ev.kind === "offline") return { reason: "App closed", reasonId: "presence_offline" };
    if (ev.kind === "online") return after.duty === "on_break" ? { reason: after.reason, reasonId: after.reason_id } : { reason: "App opened", reasonId: "presence_online" };
    if (ev.kind === "signout") return { reason: "Signed out", reasonId: "signed_out" };
    if (after.duty === "on_break") return { reason: after.reason, reasonId: after.reason_id };
    return { reason: `Status: ${lower(ev.socketStatus) || "online"}`, reasonId: `presence_${lower(ev.socketStatus) || "online"}` };
}

/**
 * apply({ agents, history, userUuid, event: "online"|"offline"|"signout"|"presence", socketStatus?, now? })
 *   agents / history: native driver collections (Model.collection) of `agents` / `agent_status_history`.
 * Returns { handled, matched, modified, before, after, history_written, domain, extension, rows (after), changes }.
 * Throws only on a database error (the caller keeps its old behaviour then and logs it).
 */
async function apply(input) {
    const { agents, history } = input;
    const userUuid = String(input?.userUuid ?? "").trim();
    const ev = { kind: String(input?.event ?? ""), socketStatus: input?.socketStatus };
    if (!userUuid || !agents) return { handled: false, matched: 0, modified: 0 };
    if (!["online", "offline", "signout", "presence"].includes(ev.kind)) return { handled: false, matched: 0, modified: 0 };
    const now = input?.now instanceof Date ? input.now : new Date();
    const nowEpoch = Math.floor(now.getTime() / 1000);
    const rows = await agents.find(userFilter(userUuid), {
        projection: { name: 1, status: 1, state: 1, break_reason: 1, user_detail: 1, last_status_change: 1, pending_duty: 1, suspended_member: 1, [FIELD]: 1 },
    }).toArray();
    const before = summaryOf(rows);
    const person = personOf(rows);
    const base = { handled: true, matched: rows.length, modified: 0, before: before.duty, after: before.duty, history_written: false, domain: person.domain, extension: person.extension, rows, changes: [] };
    if (!rows.length) return base;
    const agentNames = Array.from(new Set(rows.map((r) => String(r?.name ?? "")).filter(Boolean)));
    const who = { $or: [{ user_uuid: userUuid }, ...(agentNames.length ? [{ agent: { $in: agentNames } }] : [])] };
    const latest = history ? await history.find(who, { projection: { status: 1, reason: 1, reason_id: 1, source: 1, at: 1, at_epoch: 1, ended_at: 1 } }).sort({ at: -1 }).limit(1).next() : null;
    /* One write per row, guarded by the row's status and last_status_change as read, so a decision made
       in between (setDuty, the picker) is never overwritten. */
    const changed = new Map();
    let modified = 0, forceHistory = false;
    const tally = new Map();
    for (const row of rows) {
        const t = targetFor(row, ev, latest);
        if (!t) continue;
        const lsc = Number.isFinite(t.lsc) ? t.lsc : nowEpoch;
        const set = { status: t.status, state: t.state, break_reason: t.break_reason, last_status_change: lsc, updated_at: now };
        let update;
        if (t.mark) {
            set[FIELD] = { ...t.mark, at: lsc, set_status: t.status, from_status: ON.status, from_state: ON.state };
            update = { $set: set };
        }
        else update = { $set: set, $unset: { [FIELD]: "" } };
        const guard = { _id: row._id, status: row.status ?? null, last_status_change: row.last_status_change ?? null };
        const res = await agents.updateOne(guard, update);
        if (!Number(res?.matchedCount ?? 0)) continue;
        modified += Number(res?.modifiedCount ?? 0);
        changed.set(String(row._id), set);
        if (t.legacy && t.status === "Available") forceHistory = true;
        const key = `${t.status}|${t.break_reason?.name || ""}|${t.legacy || ""}`;
        tally.set(key, (tally.get(key) || 0) + 1);
    }
    if (!changed.size) return base;
    tally.forEach((n, key) => { const [status, reason, legacy] = key.split("|"); base.changes.push({ rows: n, status, reason, legacy }); });
    const afterRows = rows.map((r) => {
        const s = changed.get(String(r._id));
        if (!s) return r;
        const out = { ...r, ...s };
        if (!s[FIELD]) delete out[FIELD];
        return out;
    });
    const after = summaryOf(afterRows);
    base.modified = modified;
    base.after = after.duty;
    base.rows = afterRows;
    const latestBucket = latest ? bucketOfStatus(latest.status) : null;
    const differs = latestBucket !== after.duty || (after.duty === "on_break" && String(latest?.reason_id ?? "") !== after.reason_id);
    if (history && (differs || forceHistory)) {
        const { reason, reasonId } = reasonFor(ev, after);
        const open = await history.find({ ...who, ended_at: null }, { projection: { _id: 1 } }).sort({ at: -1 }).limit(1).next();
        if (open?._id) await history.updateOne({ _id: open._id }, { $set: { ended_at: now } });
        const status = DUTY_STATUS[after.duty] || "Logged Out";
        await history.insertOne({
            agent: person.agent, extension: person.extension, domain: person.domain, queue_uuid: "",
            user_uuid: userUuid, previous_status: String(latest?.status ?? ""), status,
            state: status === "Available" ? ON.state : status === "On Break" ? BREAK.state : OFF.state,
            reason: String(reason ?? "").slice(0, 50), reason_id: String(reasonId ?? "").slice(0, 64),
            source: "system", by_user_uuid: "", at: now, at_epoch: nowEpoch, ended_at: null,
        });
        base.history_written = true;
    }
    return base;
}
function describe(r) {
    if (!r?.handled) return "not handled";
    const parts = (r.changes || []).map((c) => `${c.rows} row(s) -> ${c.status}${c.reason ? ` (${c.reason})` : ""}${c.legacy ? ` [${c.legacy}]` : ""}`);
    return `${r.matched} row(s), ${r.modified} changed${parts.length ? ": " + parts.join("; ") : ""}; ${r.before} -> ${r.after}${r.history_written ? "; history row written" : ""}`;
}
module.exports = { MARKER: "MCM_DUTY_STATE_V1", FIELD, apply, describe, dutyOfRow, bucketOfStatus, summaryOf, targetFor, markOf };
