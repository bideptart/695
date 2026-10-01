{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignLiveState = exports.ENDED_ROW_LIMIT = exports.ENDED_RETENTION_MS = exports.RING_SILENCE_MS = exports.DIAL_SILENCE_MS = exports.UNBRIDGED = void 0;
/**
 * The live picture of one running campaign, kept in memory by the engine.
 *
 * It is fed two things: the dials the engine places, and the switch's own
 * call events (ringing, answered, bridged to an agent, ended) which the event
 * manager publishes on NATS with the campaign id stamped on each. From those
 * it keeps every call's current state, the run counters the pacing rules
 * need, and a short feed of what just happened for the supervisor's screen.
 */
const pacing_1 = __webpack_require__(/*! ./pacing */ "./src/services/dialer/pacing.ts");
exports.UNBRIDGED = ["dialing", "ringing", "answered", "offering"];
const EVENT_LIMIT = 40;
/** How long a placed call may sit with no word from the switch before it is given up on. */
exports.DIAL_SILENCE_MS = 75 * 1000;
/** A leg that rang, then went quiet with no word of how it ended, is given up as a no-answer. */
exports.RING_SILENCE_MS = 150 * 1000;
/** How long an ended call stays on the board so the supervisor sees it finish.
    20 s was shorter than the page's own refresh, so a row could vanish before
    its conclusion was ever drawn; 90 s always outlives a refresh. */
exports.ENDED_RETENTION_MS = 90 * 1000;
/** ... and never more than this many finished calls, however busy the run. */
exports.ENDED_ROW_LIMIT = 60;
const upper = (value) => String(value ?? "").trim().toUpperCase();
const clean = (value) => String(value ?? "").trim();
/**
 * The extension an event names for the agent, out of the shapes the switch
 * sends: "1000", "1000_web", "1000@domain". A display name is not one. The
 * first value that reads as an extension wins.
 */
const agentExtensionOf = (...values) => {
    for (const value of values) {
        const raw = clean(value);
        if (!raw)
            continue;
        const user = raw.split("@")[0].replace(/_(web|hw)$/i, "");
        if (/^\d{2,10}$/.test(user))
            return user;
    }
    return "";
};
/* B5 13 Sep: outcome truth + live board */
/** True for the switch's many spellings of yes. */
const isTrue = (value) => ["true", "1", "yes", "y", "t"].includes(String(value ?? "").trim().toLowerCase());
/**
 * Did THIS event really put an agent on the call?
 *
 * The event manager publishes `call-bridge` on the CHANNEL_ANSWER of any
 * outbound leg, with nobody named in `answered_by`: on an engine-placed
 * campaign call that is the customer picking up, before the call has even
 * reached an agent. Believing it made a call that no agent ever took look
 * like a finished conversation, with the hold music as talk time.
 *
 * A bridge on an engine-placed call is therefore believed only when:
 *   - somebody is named on the event, or is already known to be on the call; or
 *   - an agent was being rung (the call was offering) - a ring-all bridge
 *     names nobody at bridge time and is named later at wrap-up; or
 *   - the switch says in so many words that the bridge succeeded.
 * A call that has not been offered to anybody cannot have been bridged to
 * anybody. Calls the engine did not place (an agent's own preview dial, a
 * customer calling in) are unchanged: there the bridge event is the agent's
 * own leg answering.
 */
const bridgeNamesAnAgent = (call, payload) => agentExtensionOf(payload?.answered_by, payload?.agent_extension, payload?.cc_agent, payload?.dialed_user, payload?.agent_name) ||
    clean(payload?.answered_by) || clean(payload?.agent_extension) || clean(call?.agentExtension) || "";
const isRealAgentBridge = (call, payload) => call?.origin !== "engine" ||
    Boolean(bridgeNamesAnAgent(call, payload)) ||
    call?.status === "offering" ||
    isTrue(payload?.bridge_succeeded) || isTrue(payload?.cc_agent_bridged) || isTrue(payload?.agent_bridged);
/**
 * The call's own word for where it is right now, for the live board. Only
 * steps the system can really tell apart: a dial placed, the customer's phone
 * ringing, the customer answered and waiting, an agent being rung, an agent
 * talking, and then how it ended.
 */
const TERMINAL_STATE = {
    ANSWERED: "completed",
    ABANDONED: "abandoned",
    MACHINE: "machine",
    BUSY: "busy",
    NO_ANSWER: "no_answer",
    CANCEL: "skipped",
    NOT_DIALLED: "skipped",
    FAILED: "failed",
};
const callState = (call) => {
    if (call?.status === "ended")
        return TERMINAL_STATE[String(call?.outcome || "").toUpperCase()] || "failed";
    switch (call?.status) {
        case "dialing": return "dialling";
        case "ringing": return "ringing";
        case "answered": return "answered";
        case "offering": return "offering";
        case "talking": return "connected";
        default: return "dialling";
    }
};
/** A name worth showing: not an extension, a SIP address or a contact token. */
const agentDisplayNameOf = (...values) => {
    for (const value of values) {
        const raw = clean(value);
        if (raw && !/^[\w.-]+@[\w.-]+$/.test(raw) && !/^\d+(_web|_hw)?$/i.test(raw))
            return raw;
    }
    return "";
};
/* helpers/DialerGating (tsc output of campaign-api 4c714b7, inlined: the bundle has no module for it) */
const DialerGating_1 = (() => {
    const exports = {};
/**
 * The dialer's gating rules, in one place and pure, so the engine, the
 * campaign save and the join/leave handler agree on them and a test can prove
 * each one without a database or a switch.
 *
 * The rules (decisions of 10 Sep 2026):
 *
 *   NEW CAMPAIGN ROWS   a person added to a campaign's queue starts in the
 *                       duty they are in everywhere else (the latest of their
 *                       other queue rows), Logged Out when they have none.
 *                       Duty is never invented by a save.
 *
 *   JOINED              the engine counts a person as free for a campaign
 *                       only while their row is Available AND they have
 *                       joined that campaign (campaign_joined_at > 0). Join
 *                       stamps it, leave clears it, and the disconnect sweep
 *                       that signs a lost browser out clears it too.
 *
 *   WAIT AFTER A CALL   after a call an agent is in wrap-up for wrap_up_time
 *                       and then waits wait_after_call more seconds before
 *                       the next call is placed for them.
 *
 *   ABANDON CAP         when the campaign's windowed abandon rate is above
 *                       its target and enough live answers have been seen,
 *                       the dialer places one call per free agent and says
 *                       so on the board. It never stops the campaign.
 *
 *   OWN LEG             only the customer's leg (the one the engine placed)
 *                       may settle a lead. The agent's leg carries the same
 *                       campaign headers; its hang-up returns the call to
 *                       "answered, waiting", nothing more.
 *
 *   COMPLIANCE SECONDS  measured from the customer's answer to the agent
 *                       bridge, on engine-placed calls only.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.waitedForAgentSec = exports.answeredAtFrom = exports.isOwnLegEnd = exports.abandonCapReason = exports.overAbandonCap = exports.minAnswersForCap = exports.DEFAULT_MIN_ANSWERS_FOR_CAP = exports.waitAfterCallSeconds = exports.agentDuty = exports.rowsByUser = exports.campaignAgentRow = exports.LEAVE_SET = exports.joinSet = exports.isJoined = exports.currentDutyOf = exports.restingStateFor = exports.dutyWordOf = exports.ON_CALL_STATES = exports.LOGGED_OUT_STATUSES = exports.BREAK_STATUSES = exports.AVAILABLE_STATUSES = void 0;
exports.AVAILABLE_STATUSES = ["available", "available (on demand)", "available on demand"];
exports.BREAK_STATUSES = ["on break", "break", "do not disturb", "dnd"];
exports.LOGGED_OUT_STATUSES = ["logged out", "logged-out", "offline"];
exports.ON_CALL_STATES = ["in a queue call", "receiving", "busy", "on a call", "on-a-call"];
const lower = (value) => String(value ?? "").trim().toLowerCase();
const clean = (value) => String(value ?? "").trim();
const epochOf = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
/** The duty a queue-agent row expresses. Anything unknown is treated as off duty. */
function dutyWordOf(status) {
    const s = lower(status);
    if (exports.AVAILABLE_STATUSES.includes(s))
        return "on_duty";
    if (exports.BREAK_STATUSES.includes(s))
        return "on_break";
    return "off_duty";
}
exports.dutyWordOf = dutyWordOf;
/** The state a row rests in for a duty: Waiting is rung, Idle is not, Logged Out is off. */
function restingStateFor(status) {
    const duty = dutyWordOf(status);
    if (duty === "on_duty")
        return "Waiting";
    if (duty === "on_break")
        return "Idle";
    return "Logged Out";
}
exports.restingStateFor = restingStateFor;
/**
 * The duty a person is in right now, read off their other queue rows: the
 * most recently changed row wins. No rows = Logged Out. A row that is on a
 * call still tells us the duty (Available); the new row rests, it is not on
 * that call.
 */
function currentDutyOf(rows, nowSec) {
    const list = Array.isArray(rows) ? rows : [];
    let best = null;
    for (const row of list) {
        if (!row || !clean(row.status))
            continue;
        if (!best || epochOf(row.last_status_change) > epochOf(best.last_status_change))
            best = row;
    }
    if (!best) {
        return { status: "Logged Out", state: "Logged Out", last_status_change: nowSec, break_reason: null };
    }
    const duty = dutyWordOf(best.status);
    const status = duty === "on_duty" ? "Available" : duty === "on_break" ? "On Break" : "Logged Out";
    return {
        status,
        state: restingStateFor(status),
        last_status_change: epochOf(best.last_status_change) || nowSec,
        break_reason: duty === "on_break" ? (best.break_reason ?? null) : null,
    };
}
exports.currentDutyOf = currentDutyOf;
/** Has this person joined the campaign this row belongs to? */
function isJoined(row) {
    return epochOf(row?.campaign_joined_at) > 0;
}
exports.isJoined = isJoined;
function joinSet(nowSec) {
    return { campaign_joined_at: Math.max(1, epochOf(nowSec) || Math.floor(Date.now() / 1000)) };
}
exports.joinSet = joinSet;
exports.LEAVE_SET = { campaign_joined_at: 0 };
/**
 * The queue-agent row a campaign save inserts for one member: the member's
 * current duty (see currentDutyOf) and, when the row is being rebuilt by an
 * edit, the join the person already made to this campaign.
 */
function campaignAgentRow(input) {
    const { member, queueUuid, domain, rowsElsewhere, previousRowHere, nowSec } = input;
    const duty = currentDutyOf(rowsElsewhere, nowSec);
    const joinedAt = epochOf(previousRowHere?.campaign_joined_at);
    return {
        queue_uuid: queueUuid,
        user_detail: member,
        type: "callback",
        name: `${member?.extension}@${domain}`,
        contact: `user/${member?.extension}_web@${domain}`,
        status: duty.status,
        state: duty.state,
        last_status_change: duty.last_status_change,
        break_reason: duty.break_reason,
        campaign_joined_at: joinedAt,
    };
}
exports.campaignAgentRow = campaignAgentRow;
/** Rows grouped by the person they belong to (user_detail.user_uuid). */
function rowsByUser(rows) {
    const out = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
        const uuid = clean(row?.user_detail?.user_uuid);
        if (!uuid)
            continue;
        if (!out.has(uuid))
            out.set(uuid, []);
        out.get(uuid).push(row);
    }
    return out;
}
exports.rowsByUser = rowsByUser;
/**
 * Is this person free for the campaign right now? Available, not on a call,
 * past wrap-up AND the wait after it, with a live browser, and joined.
 */
function agentDuty(input) {
    const statusLower = lower(input.status);
    const stateLower = lower(input.state);
    const joined = Boolean(input.joined);
    const lastEnd = epochOf(input.lastBridgeEnd);
    const wrap = Math.max(0, Number(input.wrapUpSec) || 0);
    const wait = Math.max(0, Number(input.waitAfterCallSec) || 0);
    const now = Number(input.nowSec) || Math.floor(Date.now() / 1000);
    const result = (duty, freeInSec = null, phase = null) => ({ duty, freeInSec, phase, joined });
    if (exports.LOGGED_OUT_STATUSES.includes(statusLower) || exports.LOGGED_OUT_STATUSES.includes(stateLower))
        return result("offline");
    if (!input.online)
        return result("offline");
    if (input.requireJoin && !joined)
        return result("offline", null, "not_joined");
    if (input.busy || exports.ON_CALL_STATES.includes(stateLower) || exports.ON_CALL_STATES.includes(statusLower))
        return result("on_call");
    if (lastEnd && wrap && now < lastEnd + wrap)
        return result("wrap_up", Math.max(0, lastEnd + wrap + wait - now), "wrap_up");
    if (lastEnd && wait && now < lastEnd + wrap + wait)
        return result("wrap_up", Math.max(0, lastEnd + wrap + wait - now), "wait_after_call");
    if (exports.BREAK_STATUSES.includes(statusLower))
        return result("break");
    if (exports.AVAILABLE_STATUSES.includes(statusLower))
        return result("idle");
    return result("break");
}
exports.agentDuty = agentDuty;
/** The campaign's "wait after a call", seconds, 0-300. */
function waitAfterCallSeconds(dialerSetting) {
    const n = Number(dialerSetting?.wait_after_call);
    if (!Number.isFinite(n) || n <= 0)
        return 0;
    return Math.min(300, Math.floor(n));
}
exports.waitAfterCallSeconds = waitAfterCallSeconds;
/* ── the abandon cap as a pacing knob ─────────────────────────────────── */
exports.DEFAULT_MIN_ANSWERS_FOR_CAP = 5;
/** How many live answers the window must hold before the cap is judged: the campaign's own value, else the process value, else 5. */
function minAnswersForCap(dialerSetting, envValue) {
    for (const raw of [dialerSetting?.min_answers_for_abandon_cap, envValue]) {
        const n = Number(raw);
        if (Number.isFinite(n) && n >= 1)
            return Math.min(1000, Math.floor(n));
    }
    return exports.DEFAULT_MIN_ANSWERS_FOR_CAP;
}
exports.minAnswersForCap = minAnswersForCap;
/**
 * Is the windowed abandon rate above the campaign's target, with enough
 * answers behind it to mean something? While it is, the engine holds the
 * campaign to one call per free agent.
 */
function overAbandonCap(counters, targetAbandonRatePct, minAnswers) {
    const answers = Math.max(0, Number(counters?.answeredLive) || 0);
    const abandoned = Math.max(0, Number(counters?.abandoned) || 0);
    const ratePct = answers > 0 ? (abandoned / answers) * 100 : 0;
    const targetPct = Math.max(0, Number(targetAbandonRatePct) || 0);
    const floor = Math.max(1, Number(minAnswers) || exports.DEFAULT_MIN_ANSWERS_FOR_CAP);
    return { over: answers >= floor && ratePct > targetPct, ratePct: Number(ratePct.toFixed(1)), targetPct, answers, minAnswers: floor };
}
exports.overAbandonCap = overAbandonCap;
/** What the board says while the cap holds the pace. */
function abandonCapReason(verdict) {
    return `Over the abandon cap: ${verdict.ratePct}% of ${verdict.answers} live answers were abandoned against a ${verdict.targetPct}% target, so one call is placed per free agent until the rate is back under the cap.`;
}
exports.abandonCapReason = abandonCapReason;
/* ── which leg may settle a lead ──────────────────────────────────────── */
const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
/**
 * Does this call-end belong to the leg the engine placed (the customer's),
 * or to another leg of the same campaign call (the agent's, which inherits
 * the campaign headers)? By the SIP id the engine chose, then by the channel
 * uuid learned from the switch's call-start / answer / offer events (the
 * switch gives the customer's leg its own SIP Call-ID, so the uuid is the
 * usual decider). When no uuid was ever learned the leg is taken as the
 * engine's own unless it was clearly placed to a different phone number, so
 * a lead is never left hanging on a guess.
 */
function isOwnLegEnd(call, payload) {
    const sipCallId = clean(payload?.sip_call_id);
    const callUuid = clean(payload?.call_uuid);
    if (sipCallId && call?.sipCallId && sipCallId === clean(call.sipCallId))
        return true;
    if (callUuid && call?.callUuid && callUuid === clean(call.callUuid))
        return true;
    if (callUuid && call?.callUuid && callUuid !== clean(call.callUuid))
        return false;
    const called = clean(payload?.called_number);
    const phoneDigits = digitsOf(call?.phone);
    if (!called || phoneDigits.length < 7)
        return true;
    /* Only a plain phone number that is not the customer's says "another leg";
       a word (the dialplan's own destination) or a device token says nothing. */
    if (!/^\+?\d[\d\s().-]*$/.test(called))
        return true;
    const calledDigits = digitsOf(called);
    if (calledDigits.length < 7)
        return false;
    return calledDigits.endsWith(phoneDigits.slice(-7));
}
exports.isOwnLegEnd = isOwnLegEnd;
/** When the customer answered, from the switch's own clock when the event carries it, else now. */
function answeredAtFrom(payload, nowMs) {
    const raw = payload?.answered_time ?? payload?.answered_at ?? payload?.answer_epoch;
    if (raw === undefined || raw === null || raw === "")
        return nowMs;
    let at = NaN;
    if (typeof raw === "number")
        at = raw < 1e12 ? raw * 1000 : raw;
    else if (/^\d+$/.test(String(raw))) {
        const n = Number(raw);
        at = n < 1e12 ? n * 1000 : n;
    }
    else
        at = Date.parse(String(raw));
    /* A time in the future or more than five minutes back is a clock that cannot be trusted. */
    if (!Number.isFinite(at) || at > nowMs + 5000 || at < nowMs - 5 * 60 * 1000)
        return nowMs;
    return at;
}
exports.answeredAtFrom = answeredAtFrom;
/** Seconds the customer waited between answering and reaching an agent (or hanging up), on an engine call. */
function waitedForAgentSec(call) {
    if (call?.origin !== "engine" || !call?.answeredAt)
        return null;
    const until = call.bridgedAt || call.endedAt;
    if (!until)
        return null;
    return Math.max(0, Number(((until - call.answeredAt) / 1000).toFixed(1)));
}
exports.waitedForAgentSec = waitedForAgentSec;
//# sourceMappingURL=DialerGating.js.map
    return exports;
})();
/* helpers/OriginateResult (tsc output of campaign-api 73ce155, inlined: the bundle has no module for it) */
const OriginateResult_1 = (() => {
    const exports = {};
/**
 * What the dialer does when the event manager reports on an originate it was
 * asked to place (row #15 of the 9 Sep dialer tests, engine side).
 *
 * Until now "Call originated successfully" was answered before anything was
 * tried, so a dial that never left the event manager (no credit, no carrier,
 * a route the rate service refused, a busy tone from the switch's originate)
 * sat on the board as "dialling" for 75 s, was then given up as
 * NO_ROUTE_DESTINATION and burned one of the lead's attempts.
 *
 * The event manager now answers on the subject the request went out on
 * (campaign-system-events-response), as ONE object where a request is an
 * array, with `type`:
 *
 *   originate-sent    the command reached the switch
 *                     {sipCallId, campaignId, campaignNumberId, carrier}
 *   originate-failed  it never did
 *                     {…, stage: "esl-manager", reason: CODE, message: text}
 *                     reason is one word: LOW_BALANCE, NO_CARRIER,
 *                     ALL_CARRIERS_FAILED, RATE_LOOKUP_FAILED, INVALID_INPUT,
 *                     IN_ACTIVE_DESTINATION, NO_CALLER_ID, UNKNOWN_ERR, UNKNOWN
 *   originate-reply   the switch's own answer to the command
 *                     {…, stage: "switch", ok, cause, detail}
 *                     ok=false: cause is the switch's word (USER_BUSY,
 *                     NO_ROUTE_DESTINATION …); ok=true: detail is "+OK <uuid>"
 *
 * Every id is given in camelCase and snake_case; both are read, so the same
 * events on the switch-event channel (callcenter.*) would be understood too.
 *
 * A failure is one of four kinds, and each has one consequence:
 *
 *   lead      the number itself: busy, rejected, unallocated, no route to
 *             it. A real attempt was made on this lead: the call is ended
 *             with that cause and written back like any switch-reported
 *             busy (attempt consumed, retry by the campaign's wait rules).
 *   wallet    no credit. The campaign pauses (pausedBy SYSTEM, health cause
 *             "wallet"); the lead goes back to the list untouched.
 *   carrier   no active carrier / every carrier refused. The campaign
 *             pauses (cause "no_carrier"); the lead goes back untouched.
 *   platform  the rate service could not be reached, an unknown response,
 *             a temporary switch failure. The lead goes back to the list
 *             after the campaign's retry wait with no attempt consumed;
 *             after MAX_CONSECUTIVE_PLATFORM_FAILURES in a row the campaign
 *             pauses (cause "route") rather than churn through the list.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.originateFailureLine = exports.retryWaitMs = exports.systemPauseHealth = exports.systemPauseFor = exports.classifyOriginateFailure = exports.reasonCode = exports.originateEventKind = exports.originateEventFields = exports.isOriginateResult = exports.DEFAULT_PLATFORM_RETRY_MS = exports.MAX_CONSECUTIVE_PLATFORM_FAILURES = exports.SYSTEM_PAUSED_BY = exports.ORIGINATE_RESULT_SUBJECT = void 0;
/** The subject the event manager answers on: the one the originate request went out on. */
exports.ORIGINATE_RESULT_SUBJECT = "campaign-system-events-response";
/** The campaign's pausedBy value for a pause the engine made for a platform reason. */
exports.SYSTEM_PAUSED_BY = "SYSTEM";
/** Platform failures in a row before the campaign is paused instead of churning through its list. */
exports.MAX_CONSECUTIVE_PLATFORM_FAILURES = 5;
/** The wait before a lead returned for a platform failure is due again, when the campaign has no retry wait. */
exports.DEFAULT_PLATFORM_RETRY_MS = 60 * 1000;
const clean = (value) => String(value ?? "").trim();
const upper = (value) => clean(value).toUpperCase();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Is this message on the request subject one of the event manager's results (an object with an originate-* type), not a request (an array)? */
function isOriginateResult(payload) {
    return !!payload && !Array.isArray(payload) && typeof payload === "object" && typeof payload.type === "string" && payload.type.startsWith("originate-");
}
exports.isOriginateResult = isOriginateResult;
/** The fields of an originate result, whichever key style it was written in. */
function originateEventFields(payload) {
    const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    const detail = clean(p.detail);
    const uuidFromReply = detail.startsWith("+OK") ? clean(detail.slice(3)) : "";
    return {
        type: clean(p.type),
        campaignId: clean(p.campaignId ?? p.campaign_uuid ?? p.campaignUuid ?? p.campaign_id),
        campaignNumberId: clean(p.campaignNumberId ?? p.campaign_number_uuid ?? p.campaignNumberUuid ?? p.campaign_number_id),
        sipCallId: clean(p.sipCallId ?? p.sip_call_id ?? p.sipcallId ?? p.sipcallID),
        callUuid: clean(p.callUuid ?? p.call_uuid ?? p.uuid ?? p.channel_uuid) || (UUID.test(uuidFromReply) ? uuidFromReply : ""),
        reason: clean(p.reason ?? p.cause ?? p.hangup_cause ?? p.error),
        message: clean(p.message) || (clean(p.type) === "originate-reply" ? detail : ""),
        carrier: clean(p.carrier),
    };
}
exports.originateEventFields = originateEventFields;
/**
 * What the event says happened: "sent" (the leg exists on the switch),
 * "failed" (it never will), or null for anything else. The switch's own
 * reply counts as sent when it was +OK and as failed when it was -ERR.
 */
function originateEventKind(payload) {
    if (!isOriginateResult(payload))
        return null;
    const type = clean(payload.type);
    if (type === "originate-sent")
        return "sent";
    if (type === "originate-failed")
        return "failed";
    if (type === "originate-reply") {
        if (payload.ok === true || upper(payload.ok) === "TRUE")
            return "sent";
        if (payload.ok === false || upper(payload.ok) === "FALSE")
            return "failed";
        return upper(payload.detail).startsWith("-ERR") ? "failed" : "sent";
    }
    return null;
}
exports.originateEventKind = originateEventKind;
const LEAD_CAUSES = {
    USER_BUSY: "USER_BUSY",
    BUSY: "USER_BUSY",
    CALL_REJECTED: "CALL_REJECTED",
    NORMAL_CIRCUIT_CONGESTION: "NORMAL_CIRCUIT_CONGESTION",
    NO_ROUTE_DESTINATION: "NO_ROUTE_DESTINATION",
    NO_ROUTE_TRANSIT_NET: "NO_ROUTE_DESTINATION",
    UNALLOCATED_NUMBER: "UNALLOCATED_NUMBER",
    INVALID_NUMBER_FORMAT: "INVALID_NUMBER_FORMAT",
    INVALID_INPUT: "INVALID_NUMBER_FORMAT",
    NUMBER_CHANGED: "NUMBER_CHANGED",
    DESTINATION_OUT_OF_ORDER: "DESTINATION_OUT_OF_ORDER",
    INCOMPATIBLE_DESTINATION: "INCOMPATIBLE_DESTINATION",
    IN_ACTIVE_DESTINATION: "NO_ROUTE_DESTINATION",
    INACTIVE_DESTINATION: "NO_ROUTE_DESTINATION",
    NO_USER_RESPONSE: "NO_USER_RESPONSE",
    NO_ANSWER: "NO_ANSWER",
    ORIGINATOR_CANCEL: "ORIGINATOR_CANCEL",
    ALLOTTED_TIMEOUT: "ALLOTTED_TIMEOUT",
    SUBSCRIBER_ABSENT: "SUBSCRIBER_ABSENT",
    FACILITY_REJECTED: "CALL_REJECTED",
    OUTGOING_CALL_BARRED: "OUTGOING_CALL_BARRED",
};
const WALLET_WORDS = ["LOW_BALANCE", "INSUFFICIENT", "NO_CREDIT", "NO CREDIT", "BALANCE", "OUT OF CREDIT"];
const CARRIER_WORDS = ["NO ACTIVE CARRIER", "ALL CARRIERS FAILED", "ALL_CARRIERS_FAILED", "NO CARRIER", "NO_CARRIER", "GATEWAY_DOWN", "INVALID_GATEWAY", "NETWORK_OUT_OF_ORDER", "CARRIER"];
/** The code at the front of a reason: "LOW_BALANCE: ..." -> LOW_BALANCE, "-ERR USER_BUSY" -> USER_BUSY. */
function reasonCode(reason) {
    const text = upper(reason).replace(/^-ERR\s*/, "").replace(/^\[.*?\]\s*/, "");
    const m = text.match(/[A-Z][A-Z0-9_]{2,}/);
    return m ? m[0] : "";
}
exports.reasonCode = reasonCode;
/**
 * Classify the event manager's reason for a failed originate. `reason` is
 * its one word (or the switch's cause); `message` the longer text, read
 * too when the word says nothing (UNKNOWN, empty) and kept for the log.
 */
function classifyOriginateFailure(reason, message) {
    const word = clean(reason);
    const longer = clean(message);
    const text = longer || word || "originate failed";
    const basis = word && word.toUpperCase() !== "UNKNOWN" ? word : (longer || word);
    const up = `${basis} ${longer}`.toUpperCase();
    const code = reasonCode(basis);
    if (WALLET_WORDS.some((w) => up.includes(w))) {
        return { kind: "wallet", cause: "LOW_BALANCE", text, consumesAttempt: false };
    }
    if (CARRIER_WORDS.some((w) => up.includes(w))) {
        return { kind: "carrier", cause: code.includes("_") ? code : "NO_CARRIER", text, consumesAttempt: false };
    }
    if (code && LEAD_CAUSES[code]) {
        return { kind: "lead", cause: LEAD_CAUSES[code], text, consumesAttempt: true };
    }
    /* A code-shaped word (RATE_LOOKUP_FAILED, NORMAL_TEMPORARY_FAILURE) is kept
       for the record; prose ("Failed to fetch call routes") and a bare UNKNOWN
       are filed as ORIGINATE_FAILED. */
    return { kind: "platform", cause: code.includes("_") ? code : "ORIGINATE_FAILED", text, consumesAttempt: false };
}
exports.classifyOriginateFailure = classifyOriginateFailure;
/** The pause a failure kind calls for, or null when the lead just returns to the list. */
function systemPauseFor(kind, text, consecutivePlatformFailures = 0) {
    if (kind === "wallet") {
        return { cause: "wallet", pausedReason: "Paused: the wallet has no credit for outbound calls. Top up, then start the campaign again." };
    }
    if (kind === "carrier") {
        return { cause: "no_carrier", pausedReason: `Paused: no carrier will take the campaign's calls (${text}). Check the outbound route, then start the campaign again.` };
    }
    if (kind === "platform" && consecutivePlatformFailures >= exports.MAX_CONSECUTIVE_PLATFORM_FAILURES) {
        return { cause: "route", pausedReason: `Paused: ${consecutivePlatformFailures} dials in a row could not be placed (${text}). Check the call routing service, then start the campaign again.` };
    }
    return null;
}
exports.systemPauseFor = systemPauseFor;
/** What the board says while a system pause holds: the stored reason, never "by an administrator". */
function systemPauseHealth(campaign) {
    if (upper(campaign?.pausedBy) !== exports.SYSTEM_PAUSED_BY)
        return null;
    const reason = clean(campaign?.pausedReason) || "Paused by the dialer.";
    const cause = /wallet/i.test(reason) ? "wallet" : /carrier/i.test(reason) ? "no_carrier" : /placed|routing/i.test(reason) ? "route" : undefined;
    return cause ? { state: "paused", reason, cause } : { state: "paused", reason };
}
exports.systemPauseHealth = systemPauseHealth;
/** Milliseconds of a campaign retry delay ({period, unit} in the repository's words), else the fallback. */
function retryWaitMs(delay, fallbackMs = exports.DEFAULT_PLATFORM_RETRY_MS) {
    const period = Number(delay?.period);
    if (!Number.isFinite(period) || period <= 0)
        return fallbackMs;
    const unit = clean(delay?.unit).toLowerCase();
    const perUnit = unit.startsWith("sec") ? 1000
        : unit.startsWith("hour") ? 3600 * 1000
            : unit.startsWith("day") ? 24 * 3600 * 1000
                : unit.startsWith("week") ? 7 * 24 * 3600 * 1000
                    : 60 * 1000;
    return Math.min(30 * 24 * 3600 * 1000, Math.round(period * perUnit));
}
exports.retryWaitMs = retryWaitMs;
/** The one log line per failure. */
function originateFailureLine(input) {
    return `[dialer] campaign ${input.campaignId} lead ${input.campaignNumberId || "?"} originate failed (sip ${input.sipCallId || "?"}): ${input.failure.text} -> ${input.failure.kind}/${input.failure.cause}: ${input.action}`;
}
exports.originateFailureLine = originateFailureLine;
//# sourceMappingURL=OriginateResult.js.map
    return exports;
})();
class CampaignLiveState {
    campaignId;
    campaign;
    counters = (0, pacing_1.emptyCounters)();
    adjustment = pacing_1.INITIAL_ADJUSTMENT;
    callsPerAgent = 1;
    /* Running averages the forecast needs. Seeded with sensible starts and
       moved a fifth of the way toward each new sample, so one odd call does
       not swing the pace. Dial-to-bridge is how long a call placed now takes
       to need an agent; handle is how long an agent is then held. */
    avgAnswerSec = 12;
    avgHandleSec = 90;
    answerSamples = 0;
    handleSamples = 0;
    soonFreeAgents = 0;
    belowPredictiveFloor = false;
    /* The abandon cap as a pacing knob: true while the windowed rate is over
       the target (with enough answers behind it); the board says why. */
    overAbandonCap = false;
    abandonCapReason = "";
    observeAnswerLatency(seconds) {
        if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 180)
            return;
        this.answerSamples += 1;
        this.avgAnswerSec = this.answerSamples === 1 ? seconds : this.avgAnswerSec + (seconds - this.avgAnswerSec) * 0.2;
    }
    observeHandleTime(seconds) {
        if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600)
            return;
        this.handleSamples += 1;
        this.avgHandleSec = this.handleSamples === 1 ? seconds : this.avgHandleSec + (seconds - this.avgHandleSec) * 0.2;
    }
    linesOpenedLastTick = 0;
    startedAt = Date.now();
    lastTickAt = 0;
    lastPushAt = 0;
    dirty = true;
    health = { state: "not_started", reason: "" };
    window = { open: true, reason: "", timezone: "UTC" };
    agents = [];
    leads = { total: 0, due: 0, future: 0, inProgress: 0, completed: 0, exhausted: 0, callbacks: 0, dnc: 0, other: 0 };
    leadsRefreshedAt = 0;
    /** When the counters were last read from the 30-day call log. */
    countersSeededAt = 0;
    queueKey = null;
    /* Per-lead skills: each member's star ratings (by user uuid), the skills
       some idle member holds at the bar this tick, and the skills whose due
       leads are waiting because nobody free holds them (helpers/SkillRouting). */
    skillsByMember = new Map();
    coverableSkills = new Set();
    waitingForSkill = [];
    waitingForSkillAt = 0;
    notes = [];
    /* Platform originate failures in a row (row #15): a dial the event manager
       could not place for a reason that is not the lead's. Reset by any
       originate that reached the switch or failed for the lead's own reason. */
    consecutivePlatformFailures = 0;
    calls = new Map();
    events = [];
    constructor(campaign) {
        this.campaignId = String(campaign?._id);
        this.campaign = campaign;
    }
    /* ── feeding it ─────────────────────────────────────────────────────── */
    addDial(input) {
        const call = {
            key: input.sipCallId,
            origin: "engine",
            callUuid: null,
            sipCallId: input.sipCallId,
            campaignNumberId: input.campaignNumberId,
            contactId: input.contactId,
            contactName: input.contactName,
            phone: input.phone,
            callerId: input.callerId,
            status: "dialing",
            agentExtension: null,
            agentName: null,
            dialedAt: Date.now(),
            ringingAt: null,
            answeredAt: null,
            bridgedAt: null,
            endedAt: null,
            hangupCause: null,
            talkSec: 0,
            /* The seconds the customer's own leg was up: hold music while they
               waited counts here, never as talk time with an agent. */
            customerAudioSec: 0,
            offeredTo: null,
            offeredToName: null,
            answeredBy: null,
            wrappedBy: null,
            outcome: null,
            attempt: input.attempt ?? null,
            maxAttempts: input.maxAttempts ?? null,
            /* B7 13 Sep: hold an agent before the customer is called */
            /* The agent held for this call before it was placed: their queue
               login, their name, the id the hold was taken under (the engine's
               own SIP id, which never changes even when the switch renames the
               call), and when the hold lapses on its own. */
            reservedAgent: input.reservedAgent ?? null,
            reservedAgentName: input.reservedAgentName ?? null,
            reservedCallId: input.reservedCallId ?? null,
            reservedUntil: input.reservedUntil ?? null,
            reservationReleased: false,
            complianceAbandoned: false,
            writtenBack: false,
        };
        this.calls.set(call.key, call);
        this.counters.dialed += 1;
        this.recordCall("dial", call, `Dialling ${input.contactName || input.phone} (${input.phone})`);
        return call;
    }
    /** Find the call an event belongs to. Engine calls match on the SIP id the engine chose. */
    matchCall(payload) {
        /* The switch's events name things in snake_case; the event manager's
           originate-sent / originate-failed in camelCase. Both are read. */
        const sipCallId = clean(payload?.sip_call_id) || clean(payload?.sipCallId);
        if (sipCallId && this.calls.has(sipCallId))
            return this.calls.get(sipCallId);
        const callUuid = clean(payload?.call_uuid) || clean(payload?.callUuid);
        const numberId = clean(payload?.campaign_number_uuid) || clean(payload?.campaignNumberId);
        for (const call of this.calls.values()) {
            if (callUuid && (call.callUuid === callUuid || call.key === callUuid))
                return call;
        }
        if (numberId) {
            for (const call of this.calls.values()) {
                if (call.campaignNumberId === numberId && call.status !== "ended")
                    return call;
            }
        }
        return undefined;
    }
    /* ── the event manager's word on an originate (row #15) ─────────────── */
    /** The engine-placed dial for a lead that is still in flight, if any. */
    dialByLead(campaignNumberId) {
        const wanted = clean(campaignNumberId);
        if (!wanted)
            return undefined;
        for (const call of this.calls.values()) {
            if (call.origin === "engine" && call.campaignNumberId === wanted && call.status !== "ended")
                return call;
        }
        return undefined;
    }
    /**
     * The originate reached the switch (originate-sent): remember the SIP id
     * the leg carries, so the later call-end matches even when the event
     * manager chose an id of its own, and the channel uuid when it names one.
     */
    originateSent(payload) {
        const fields = (0, OriginateResult_1.originateEventFields)(payload);
        const call = this.matchCall(payload) || this.dialByLead(fields.campaignNumberId);
        if (!call || call.origin !== "engine" || call.status === "ended")
            return null;
        call.originateSentAt = Date.now();
        if (fields.sipCallId && fields.sipCallId !== call.sipCallId) {
            call.engineSipCallId = call.sipCallId;
            if (this.calls.get(call.key) === call)
                this.calls.delete(call.key);
            call.key = fields.sipCallId;
            call.sipCallId = fields.sipCallId;
            this.calls.set(call.key, call);
        }
        if (fields.callUuid && !call.callUuid)
            call.callUuid = fields.callUuid;
        this.consecutivePlatformFailures = 0;
        this.dirty = true;
        return call;
    }
    /** The originate never became a call (originate-failed): the failure, classified, and the dial it belongs to. */
    originateFailed(payload) {
        const fields = (0, OriginateResult_1.originateEventFields)(payload);
        const call = this.matchCall(payload) || this.dialByLead(fields.campaignNumberId);
        if (!call || call.origin !== "engine" || call.status === "ended")
            return null;
        return { call, fields, failure: (0, OriginateResult_1.classifyOriginateFailure)(fields.reason, fields.message) };
    }
    /**
     * A dial that never became a call leaves the board at once and is not
     * counted as dialled: nothing rang, so nothing is written back from here.
     */
    discardDial(call, text) {
        if (this.calls.get(call.key) === call)
            this.calls.delete(call.key);
        if (call.status !== "ended") {
            call.status = "ended";
            call.endedAt = Date.now();
            call.outcome = "NOT_DIALLED";
            call.writtenBack = true;
            this.counters.dialed = Math.max(0, this.counters.dialed - 1);
        }
        this.recordCall("end", call, `${call.contactName || call.phone}: not dialled (${text})`, { outcome: "NOT_DIALLED", detail: text });
        this.dirty = true;
    }
    /**
     * Apply one switch event. Returns the call if this event ended it, so the
     * engine can write the outcome back to the lead.
     */
    applyEvent(type, payload, complianceSeconds) {
        let call = this.matchCall(payload);
        const now = Date.now();
        const eventType = clean(type);
        if (!call) {
            // A campaign call the engine did not place: an agent's own preview
            // dial. Shown on the board, never written back from here.
            if (eventType === "call-end")
                return null;
            const callUuid = clean(payload?.call_uuid);
            if (!callUuid)
                return null;
            call = {
                key: callUuid,
                origin: "agent",
                callUuid,
                sipCallId: clean(payload?.sip_call_id) || null,
                campaignNumberId: clean(payload?.campaign_number_uuid) || null,
                contactId: clean(payload?.contact_uuid) || null,
                contactName: decodeURIComponent(clean(payload?.contact_name)),
                // A customer calling in: the number that matters is theirs, not
                // the line they dialled. An agent's own preview dial is the
                // other way round.
                phone: ["inbound", "queue"].includes(clean(payload?.direction) || clean(payload?.call_type))
                    ? clean(payload?.caller_number) || clean(payload?.called_number)
                    : clean(payload?.called_number) || clean(payload?.caller_number),
                callerId: clean(payload?.caller_number),
                status: "dialing",
                agentExtension: clean(payload?.agent_extension) || null,
                agentName: clean(payload?.agent_name) || null,
                dialedAt: now,
                ringingAt: null,
                answeredAt: null,
                bridgedAt: null,
                endedAt: null,
                hangupCause: null,
                talkSec: 0,
                customerAudioSec: 0,
                offeredTo: null,
                offeredToName: null,
                answeredBy: null,
                wrappedBy: null,
                outcome: null,
                complianceAbandoned: false,
                writtenBack: true,
            };
            this.calls.set(call.key, call);
        }
        /* The channel uuid is learned from the switch's start / answer / offer
           events, never from a hang-up: an agent leg's hang-up carries the
           same campaign headers and must not become "the call". */
        if (!call.callUuid && clean(payload?.call_uuid) && eventType !== "call-end")
            call.callUuid = clean(payload?.call_uuid);
        if (!call.sipCallId && clean(payload?.sip_call_id))
            call.sipCallId = clean(payload?.sip_call_id);
        switch (eventType) {
            case "call-start":
            case "call-ringing":
                if (call.status === "dialing") {
                    call.status = "ringing";
                    call.ringingAt = call.ringingAt || now;
                    this.recordCall("ring", call, `Ringing ${call.contactName || call.phone}`);
                }
                break;
            case "call-answered":
            case "call-waiting":
                if (exports.UNBRIDGED.includes(call.status) && call.status !== "offering") {
                    const firstAnswer = !call.answeredAt;
                    if (firstAnswer) {
                        /* The customer's answer on the switch's clock when the event carries it. */
                        call.answeredAt = call.origin === "engine" ? (0, DialerGating_1.answeredAtFrom)(payload, now) : now;
                        this.counters.answeredLive += 1;
                    }
                    call.status = "answered";
                    if (firstAnswer)
                        this.recordCall("answer", call, `${call.contactName || call.phone} answered, waiting for an agent`);
                }
                break;
            case "member-offered":
                if (call.status !== "talking" && call.status !== "ended") {
                    if (!call.answeredAt) {
                        call.answeredAt = now;
                        this.counters.answeredLive += 1;
                    }
                    call.status = "offering";
                    call.agentExtension = clean(payload?.agent_extension) || call.agentExtension;
                    call.agentName = clean(payload?.agent_name) || call.agentName;
                    call.offeredTo = call.agentExtension || call.offeredTo;
                    call.offeredToName = call.agentName || call.offeredToName;
                    this.recordCall("offer", call, `Offering ${call.contactName || call.phone} to ${call.agentName || call.agentExtension || "an agent"}`);
                }
                break;
            case "bridge-failed":
                if (call.status === "offering") {
                    call.status = "answered";
                    this.recordCall("offer", call, `${call.agentName || call.agentExtension || "Agent"} did not pick up ${call.contactName || call.phone}`);
                }
                break;
            case "call-bridge":
            case "queue-call-bridge":
                if (call.status !== "ended") {
                    if (!call.answeredAt) {
                        call.answeredAt = now;
                        this.counters.answeredLive += 1;
                    }
                    /* The customer picking up an engine-placed call is reported
                       as a bridge by the event manager, with nobody named on
                       it. That is not an agent: the call is answered and still
                       waiting, and stays that way until somebody is named. */
                    if (!isRealAgentBridge(call, payload)) {
                        /* A display name on the event still tells us who the
                           switch thinks is around; it just does not make this
                           a bridge. Everything the board learned before is
                           still learned. */
                        call.agentName = agentDisplayNameOf(payload?.agent_name, payload?.agentName) || call.agentName;
                        if (call.status !== "offering")
                            call.status = "answered";
                        this.recordCall("answer", call, `${call.contactName || call.phone} answered, waiting for an agent`);
                        break;
                    }
                    if (!call.bridgedAt) {
                        call.bridgedAt = now;
                        this.counters.bridged += 1;
                        if (call.origin === "engine")
                            this.observeAnswerLatency((now - call.dialedAt) / 1000);
                        /* Compliance is judged on the calls the dialer placed: from the
                           customer's answer to the agent bridge. A customer who called
                           in is not under the rule. */
                        const waited = (0, DialerGating_1.waitedForAgentSec)(call);
                        call.waitedForAgentSec = waited;
                        if (call.origin === "engine" && waited !== null && waited > complianceSeconds) {
                            call.complianceAbandoned = true;
                            this.counters.complianceAbandoned += 1;
                        }
                    }
                    call.status = "talking";
                    /* Every field the switch may name the agent in; a ring-all
                       bridge names nobody here, and is learned from the queue's
                       wrap-up event below. */
                    call.agentExtension =
                        agentExtensionOf(payload?.answered_by, payload?.agent_extension, payload?.cc_agent, payload?.dialed_user, payload?.agent_name) ||
                            clean(payload?.answered_by) || clean(payload?.agent_extension) || call.agentExtension;
                    call.agentName = agentDisplayNameOf(payload?.agent_name, payload?.agentName) || call.agentName;
                    call.answeredBy = call.agentExtension || call.answeredBy;
                    this.recordCall("bridge", call, `${call.contactName || call.phone} talking to ${call.agentName || call.agentExtension || "an agent"}`, {
                        outcome: "CONNECTED",
                        detail: `bridged to ${call.agentName || call.agentExtension || "an agent"}`,
                    });
                }
                break;
            case "bridge-agent-start":
            case "agent-wrapup-required":
                /* The queue names the answering agent here. A ring-all bridge
                   names nobody at bridge time, so this is where the agent of
                   such a call is learned - after the call has ended, too: the
                   engine then attributes the recorded call to them. */
                if (!call.agentExtension) {
                    const extension = agentExtensionOf(payload?.agent_extension, payload?.answered_by, payload?.cc_agent, payload?.agent_name, payload?.agentName);
                    if (extension) {
                        call.agentExtension = extension;
                        this.dirty = true;
                    }
                }
                if (!call.agentName) {
                    call.agentName = agentDisplayNameOf(payload?.agentName, payload?.agent_name) || null;
                }
                if (eventType === "agent-wrapup-required" && call.agentExtension)
                    call.wrappedBy = call.agentExtension;
                break;
            case "call-end":
                if (call.status === "ended")
                    return null;
                /* Only the customer's leg settles the lead. The agent's leg carries
                   the same campaign headers; its hang-up puts the call back to
                   "answered, waiting" and the customer's own hang-up (or the
                   switch's no-agent abandon) writes the outcome. */
                if (call.origin === "engine" && !(0, DialerGating_1.isOwnLegEnd)(call, payload)) {
                    call.agentLegEnds = (Number(call.agentLegEnds) || 0) + 1;
                    if (call.status === "offering")
                        call.status = "answered";
                    this.recordCall("offer", call, `${call.agentName || call.agentExtension || "Agent"} leg ended (${clean(payload?.hangup_cause) || "hangup"}); ${call.contactName || call.phone} still waiting`);
                    this.dirty = true;
                    return null;
                }
                if (payload?.amd_result)
                    call.amdResult = clean(payload.amd_result);
                if (payload?.amd_message === "left" || payload?.amd_message === true)
                    call.hangupCause = "VOICEMAIL_LEFT";
                return this.endCall(call, clean(payload?.hangup_cause) || "NORMAL_CLEARING", Number(payload?.talk_time_sec) || 0);
            default:
                break;
        }
        this.dirty = true;
        return null;
    }
    endCall(call, hangupCause, talkSec) {
        const now = Date.now();
        call.status = "ended";
        call.endedAt = now;
        call.hangupCause = hangupCause;
        call.talkSec = talkSec || (call.bridgedAt ? Math.round((now - call.bridgedAt) / 1000) : 0);
        /* The switch reports the customer leg's own seconds. On a call no
           agent ever took, those are the seconds they spent listening to the
           hold music: they belong on the record as the call's length, never as
           talk time with an agent. */
        call.customerAudioSec = Math.max(0, Number(call.talkSec) || 0, call.answeredAt ? Math.round((now - call.answeredAt) / 1000) : 0);
        if (call.origin === "engine" && !call.bridgedAt)
            call.talkSec = 0;
        call.outcome = (0, pacing_1.classifyOutcome)(call);
        /* MCM_CARRIER_UNREACHED_V1: the outcome string is left alone (too many readers), and
           the reason it failed is carried beside it. The board spreads the call
           row, so the page gets the flag with no further change. */
        call.carrierUnreached = (0, pacing_1.carrierUnreached)(call);
        call.waitedForAgentSec = (0, DialerGating_1.waitedForAgentSec)(call) ?? call.waitedForAgentSec ?? null;
        if (call.bridgedAt && call.origin === "engine")
            this.observeHandleTime(call.talkSec);
        const who = call.contactName || call.phone;
        const attempt = call.attempt && call.maxAttempts ? `attempt ${call.attempt}/${call.maxAttempts}` : call.attempt ? `attempt ${call.attempt}` : "";
        const meta = (outcome, detail) => ({ outcome, detail });
        switch (call.outcome) {
            case "ABANDONED":
                this.counters.abandoned += 1;
                this.recordCall("abandon", call, `${who} hung up before an agent was free`, meta("ABANDONED", `answered, no agent was free in time (${call.customerAudioSec}s waiting)`));
                break;
            case "MACHINE":
                this.counters.machine += 1;
                // It was counted as a live answer when the leg picked up; a
                // machine is not one, and must not shrink the abandon rate.
                if (call.answeredAt && this.counters.answeredLive > 0)
                    this.counters.answeredLive -= 1;
                this.recordCall("end", call, `${who}: answering machine${call.hangupCause === "VOICEMAIL_LEFT" ? ", message left" : ", hung up"}`, meta("MACHINE", call.hangupCause === "VOICEMAIL_LEFT" ? "message left" : "no message left"));
                break;
            case "NO_ANSWER":
                this.counters.noAnswer += 1;
                this.recordCall("end", call, `No answer from ${who}`, meta("NO_ANSWER", attempt));
                break;
            case "BUSY":
                this.counters.busy += 1;
                this.recordCall("end", call, `${who} was busy`, meta("BUSY", attempt));
                break;
            case "FAILED":
            case "CANCEL":
                this.counters.failed += 1;
                /* MCM_CARRIER_UNREACHED_V1 */
                if (call.carrierUnreached) {
                    this.counters.unreached += 1;
                    this.recordCall("end", call, `The carrier would not carry the call to ${call.phone} (${hangupCause}) - the number was never rung`, meta(call.outcome, `carrier refused · ${hangupCause}`));
                    break;
                }
                this.recordCall("end", call, `Call to ${call.phone} failed (${hangupCause})`, meta(call.outcome, `${hangupCause}${attempt ? " · " + attempt : ""}`));
                break;
            default:
                this.recordCall("end", call, `Finished with ${who} after ${call.talkSec}s`, meta("CONNECTED", `${call.agentName || call.agentExtension ? "with " + (call.agentName || call.agentExtension) + " · " : ""}${Math.floor(call.talkSec / 60)}:${String(call.talkSec % 60).padStart(2, "0")} talk`));
        }
        this.dirty = true;
        return call;
    }
    /** Calls the switch never reported on after a dial are given up as failed. */
    expireSilentDials(now = Date.now()) {
        const expired = [];
        for (const call of this.calls.values()) {
            if (call.origin !== "engine")
                continue;
            if (call.status === "dialing" && now - call.dialedAt > exports.DIAL_SILENCE_MS) {
                expired.push(this.endCall(call, "NO_ROUTE_DESTINATION", 0));
            }
            else if (call.status === "ringing" && now - (call.ringingAt || call.dialedAt) > exports.RING_SILENCE_MS) {
                // The switch gave up on the ring (NO_ANSWER) but the end event never
                // arrived; without this the lead stayed IN_PROCESS for good.
                expired.push(this.endCall(call, "NO_ANSWER", 0));
            }
        }
        return expired;
    }
    /** Drop finished calls after they have been on the board a little while. */
    pruneEnded(now = Date.now()) {
        for (const [key, call] of this.calls) {
            if (call.status === "ended" && call.endedAt && now - call.endedAt > exports.ENDED_RETENTION_MS && call.writtenBack) {
                this.calls.delete(key);
                this.dirty = true;
            }
        }
        /* A long run must not grow the board without limit: past the cap the
           oldest finished rows go, whatever their age. */
        const ended = [];
        for (const [key, call] of this.calls) {
            if (call.status === "ended" && call.writtenBack)
                ended.push([key, call]);
        }
        if (ended.length > exports.ENDED_ROW_LIMIT) {
            ended.sort((a, b) => (a[1].endedAt || 0) - (b[1].endedAt || 0));
            for (const [key] of ended.slice(0, ended.length - exports.ENDED_ROW_LIMIT)) {
                this.calls.delete(key);
                this.dirty = true;
            }
        }
    }
    /**
     * One line of the live feed for a call the board holds, carrying the id
     * every event of that call shares (the engine's own sip id) and the state
     * the call is in as the line is written, so the page can group a call's
     * events into one row and draw it moving.
     */
    recordCall(kind, call, text, meta) {
        this.record(kind, text, {
            callId: call?.key || call?.sipCallId || call?.callUuid || null,
            sipCallId: call?.sipCallId || null,
            callUuid: call?.callUuid || null,
            campaignNumberId: call?.campaignNumberId || null,
            state: callState(call),
            contactName: call?.contactName || "",
            phone: call?.phone || "",
            agentExtension: call?.agentExtension || "",
            agentName: call?.agentName || "",
            attempt: call?.attempt ?? null,
            maxAttempts: call?.maxAttempts ?? null,
            ...(meta || {}),
        });
    }
    record(kind, text, meta) {
        this.events.push({ ts: Date.now(), kind, text, ...(meta || {}) });
        if (this.events.length > EVENT_LIMIT)
            this.events.splice(0, this.events.length - EVENT_LIMIT);
        this.dirty = true;
    }
    /* ── reading it ─────────────────────────────────────────────────────── */
    liveCalls() {
        return Array.from(this.calls.values());
    }
    outstandingUnbridged() {
        let count = 0;
        for (const call of this.calls.values()) {
            if (call.origin === "engine" && exports.UNBRIDGED.includes(call.status))
                count += 1;
        }
        return count;
    }
/* B7 13 Sep: hold an agent before the customer is called */
    /**
     * Engine calls in flight that somebody is already being held for.
     *
     * Pacing subtracts a call in flight from the lines it may open. When an
     * agent is held for that call the hold ALREADY keeps them out of the idle
     * count, so subtracting the call as well would take the same call off the
     * pace twice and the campaign would quietly under-dial. This is what
     * pacing takes back off `outstandingUnbridged()`.
     */
    reservedOutstanding(heldCallIds) {
        if (!heldCallIds || !heldCallIds.size)
            return 0;
        let count = 0;
        for (const call of this.calls.values()) {
            if (call.origin !== "engine" || !exports.UNBRIDGED.includes(call.status))
                continue;
            if (call.reservedCallId && heldCallIds.has(String(call.reservedCallId)))
                count += 1;
        }
        return count;
    }
    linesInUse() {
        let count = 0;
        for (const call of this.calls.values()) {
            if (call.origin === "engine" && call.status !== "ended")
                count += 1;
        }
        return count;
    }
    busyAgentExtensions() {
        const set = new Set();
        for (const call of this.calls.values()) {
            if (call.status !== "ended" && call.agentExtension)
                set.add(call.agentExtension);
        }
        return set;
    }
    snapshot() {
        const rates = (0, pacing_1.computeRates)(this.counters);
        const calls = this.liveCalls().sort((a, b) => a.dialedAt - b.dialedAt);
        const count = (status) => calls.filter((call) => call.status === status).length;
        /* Somebody held for a call that has been placed is not idle. An
           agent who looks free on the board but is already spoken for is what
           has confused every supervisor who has ever watched a dialer. */
        const agentsBy = (duty) => this.agents.filter((agent) => agent.duty === duty && !(duty === "idle" && agent.reserved)).length;
        const workable = this.leads.due + this.leads.future + this.leads.inProgress + this.leads.callbacks;
        const done = this.leads.total - workable - this.leads.dnc;
        const progressPct = this.leads.total > 0 ? Math.round((Math.max(0, done) / this.leads.total) * 100) : 0;
        return {
            campaignId: this.campaignId,
            name: this.campaign?.name || "",
            dialMethod: upper(this.campaign?.dialMethod),
            status: upper(this.campaign?.campaignStatus),
            health: this.health,
            window: this.window,
            startedAt: this.startedAt,
            updatedAt: Date.now(),
            agents: {
                total: this.agents.length,
                idle: agentsBy("idle"),
                onCall: agentsBy("on_call"),
                wrapUp: agentsBy("wrap_up"),
                onBreak: agentsBy("break"),
                offline: agentsBy("offline"),
                notJoined: this.agents.filter((agent) => agent.phase === "not_joined").length,
                /* Held for a call the engine has placed that nobody has taken
                   yet. Counted apart from `idle`, never inside it. */
                reserved: this.agents.filter((agent) => Boolean(agent.reserved)).length,
                rows: this.agents,
            },
            /* The board's own clock, so the page can say how long ago
               something happened instead of showing a bare time. */
            serverTime: new Date().toISOString(),
            serverEpoch: Date.now(),
            timezone: this.campaign?.timezone || "UTC",
            calls: {
                dialing: count("dialing"),
                ringing: count("ringing"),
                waiting: count("answered") + count("offering"),
                talking: count("talking"),
                outstanding: this.outstandingUnbridged(),
                linesInUse: this.linesInUse(),
                /* Every row keeps the fields it always had and gains the id
                   its events share, the state it is in, and the agent. */
                rows: calls.map((call) => ({
                    ...call,
                    callId: call.key || call.sipCallId || call.callUuid || null,
                    state: callState(call),
                    stateReason: call.status === "ended" ? (call.hangupCause || "") : "",
                    customerAudioSec: Number(call.customerAudioSec) || 0,
                    offeredTo: call.offeredTo || null,
                    offeredToName: call.offeredToName || null,
                    answeredBy: call.answeredBy || null,
                    wrappedBy: call.wrappedBy || null,
                })),
            },
            run: {
                ...this.counters,
                connectRate: rates.connectRate,
                abandonRate: rates.abandonRate,
                complianceAbandonRate: rates.complianceAbandonRate,
                callsPerAgent: this.callsPerAgent,
                linesOpenedLastTick: this.linesOpenedLastTick,
                /* The forecast, so a supervisor can see why the dialer is
                   ahead or behind rather than guessing. */
                soonFreeAgents: this.soonFreeAgents,
                avgAnswerSec: Number(this.avgAnswerSec.toFixed(1)),
                avgHandleSec: Number(this.avgHandleSec.toFixed(0)),
                belowPredictiveFloor: this.belowPredictiveFloor,
                overAbandonCap: Boolean(this.overAbandonCap),
                abandonCapReason: this.abandonCapReason || "",
            },
            leads: { ...this.leads, pending: workable, progressPct },
            waiting_for_skill: this.waitingForSkill,
            events: this.events.slice().reverse(),
            notes: this.notes,
        };
    }
}
exports.CampaignLiveState = CampaignLiveState;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/CampaignLiveState.ts?
}