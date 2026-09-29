{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.DialerEngine = exports.abandonWindowStart = void 0;
/**
 * The outbound dialer engine.
 *
 * One ticker, in this process, that owns every running CALL campaign:
 *
 *   - decides how many calls to place (pacing.ts) from the number of idle
 *     agents in the campaign's queue and the leads that are due,
 *   - places them through the event manager (the existing NATS contract
 *     "campaign-system-events-response" -> originate on the switch),
 *   - listens to the switch's call events to keep a live board per campaign
 *     (CampaignLiveState.ts) and to write each call's outcome back to its lead
 *     through the same write-back the CDR webhook uses,
 *   - pushes the live board to every browser in the tenant every few seconds
 *     on the socket event "campaign-live-stats".
 *
 * Preview campaigns are agent-driven: the engine only keeps their board and
 * housekeeping. Progressive and predictive campaigns are dialled from here.
 *
 * Why here and not the browser: the old flow asked for one lead per agent tab
 * every 30 seconds, so pacing depended on a tab staying open, nothing could
 * over-dial, and nothing measured abandons. A server loop sees every agent and
 * every call at once.
 *
 * Environment:
 *   DIALER_ENGINE_ENABLED=false  keeps the old browser-driven behaviour.
 *   DIALER_DRY_RUN=true          runs everything except the originate itself
 *                                (logs "would dial"), for safe soak tests.
 *   DIALER_TICK_MS               tick interval, default 2000.
 */
const crypto_1 = __webpack_require__(/*! crypto */ "crypto");
const mongoose_1 = __importDefault(__webpack_require__(/*! mongoose */ "mongoose"));
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const CommonHelper_1 = __importDefault(__webpack_require__(/*! @/helpers/CommonHelper */ "./src/helpers/CommonHelper.ts"));
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
const CampaignRepository_1 = __webpack_require__(/*! @/repositories/CampaignRepository */ "./src/repositories/CampaignRepository.ts");
const CampaignLiveState_1 = __webpack_require__(/*! ./CampaignLiveState */ "./src/services/dialer/CampaignLiveState.ts");
const pacing_1 = __webpack_require__(/*! ./pacing */ "./src/services/dialer/pacing.ts");
const moment_1 = __importDefault(__webpack_require__(/*! moment */ "moment"));
__webpack_require__(/*! moment-timezone */ "moment-timezone");
const jurisdictions_1 = __webpack_require__(/*! ./jurisdictions */ "./src/services/dialer/jurisdictions.ts");
const AVAILABLE_STATUSES = new Set(["available", "available (on demand)", "available on demand"]);
const ON_CALL_STATES = new Set(["in a queue call", "receiving", "busy", "on a call", "on-a-call"]);
const BREAK_STATUSES = new Set(["on break", "break", "do not disturb", "dnd"]);
const LOGGED_OUT = new Set(["logged out", "logged-out", "offline"]);
const LEAD_REFRESH_MS = 5000;
const PUSH_EVERY_MS = 5000;
/* B7 13 Sep: hold an agent before the customer is called */
/* A held agent lives in one small collection of the main database, keyed by
   the queue-agent login, because the queue picker is a separate service in
   another language and this is the only place both of them can see. Nothing
   else reads or writes it, so no existing record shape changes. */
const RESERVATION_COLLECTION = "agent_reservations";
/** Seconds a hold outlives the customer's ring before it lapses on its own. */
const RESERVATION_GRACE_SEC = Math.max(2, Number(process.env.DIALER_RESERVATION_GRACE_SEC) || 10);
/** How often a campaign checks for holds with no call behind them. */
const RESERVATION_SWEEP_MS = Math.max(2000, Number(process.env.DIALER_RESERVATION_SWEEP_MS) || 5000);
/** The abandon rate is judged per campaign over 30 days. */
/* Fallback only. The window a campaign is actually measured over comes from
   its jurisdiction: 30 days rolling in the US, one day (midnight to midnight)
   in the UK, and the conservative one-day rule everywhere unconfirmed. */
const ROLLING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** The start of the abandon-rate measurement window for this campaign. */
function abandonWindowStart(campaign, now) {
    const rule = (0, jurisdictions_1.jurisdictionFor)(campaign?.country).abandon;
    const hours = Number(rule?.windowHours) || ROLLING_WINDOW_MS / 3600e3;
    if (hours <= 24) {
        /* Ofcom-style: each calendar day stands alone, in the campaign's clock. */
        return moment_1.default.utc(now).tz(campaign?.timezone || "UTC").startOf("day").toDate();
    }
    return new Date(now - hours * 3600e3);
}
exports.abandonWindowStart = abandonWindowStart;
/** How often the counters are re-read from the call log. */
const COUNTER_RESEED_MS = 15 * 60 * 1000;
const STALE_IN_PROCESS_MS = 10 * 60 * 1000;
const FINISHED_RETENTION_MS = 60 * 1000;
const lower = (value) => String(value ?? "").trim().toLowerCase();
const clean = (value) => String(value ?? "").trim();
/** Modes that dial out. Only these are stopped and started by the calling hours. */
const isOutboundMode = (dialMethod) => ["PREVIEW", "PROGRESSIVE", "PREDICTIVE"].includes(clean(dialMethod).toUpperCase());
/** What the board says while a campaign is stopped for its hours. */
const hoursPausedReason = (campaign, window) => `Stopped by calling hours: ${clean(campaign?.pausedReason) || window.reason} (${window.timezone}). It starts again when the hours open.`;
/* helpers/LeadOutcome (tsc output of campaign-api dff6eed, inlined: the bundle has no module for it) */
const LeadOutcome_1 = (() => {
    const exports = {};
/**
 * One rule for what a campaign call meant, shared by everything that reads or
 * writes a lead's outcome: the switch's outcome webhook, the wrap-up screen's
 * disposition save, the stored analytics, the lead list and its buckets, the
 * live board counters and the per-day compliance figures.
 *
 * The rule, in plain words (decision of 9 Sep 2026):
 *
 *   ANSWERED     a call reached a person: the switch reported it completed
 *                with talk time (billsec > 0) and machine detection did not
 *                say it was a machine or a voicemail.
 *
 *   FINISHED     an answered call that the agent labelled with a final
 *                outcome (Interested, Not Interested, Sale Closed, Resolved,
 *                ...) finishes the lead: requestStatus COMPLETED, nothing
 *                scheduled.
 *
 *   TRY AGAIN    an answered call with no label, or with a "call back later"
 *                kind of label (call back, busy, no answer, voicemail, hung
 *                up, ...), keeps the lead SCHEDULED: one attempt is used and
 *                the campaign's retry wait applies. An unanswered call does
 *                the same. When the attempts run out the lead is
 *                ATTEMPT_LIMIT_EXHAUSTED.
 *
 *   BOOKED       a callback the agent booked for a time (CALLBACK_SCHEDULED
 *                with a future date) is the agent's own instruction and is
 *                never overwritten by a late outcome report.
 *
 *   STILL TO CALL / campaign done
 *                a lead is still to call while it is SCHEDULED, IN_PROCESS or
 *                CALLBACK_SCHEDULED, or reserved to an agent, and not DNC.
 *                A campaign completes by itself only when no such lead is
 *                left. A finished lead never carries a future
 *                startExecutionDate.
 *
 * Every function here is pure and covered by tests/lead-outcome.test.js.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.callLogEvent = exports.callLogBucket = exports.settleLabelledLead = exports.moreAnsweredReport = exports.consistentDateFor = exports.settleLead = exports.dispositionForCall = exports.retryOutcomeFor = exports.workLeftFilter = exports.stillToCallLeadExpr = exports.stillToCallLeadMatch = exports.dialledNotAnsweredLeadMatch = exports.answeredLeadMatch = exports.answeredCallLogExpr = exports.answeredLeadExpr = exports.isAnsweredCall = exports.dispositionKind = exports.dispositionName = exports.RETRY_DISPOSITION_PATTERN = exports.TERMINAL_LEAD_STATUSES = exports.OPEN_LEAD_STATUSES = exports.MACHINE_STATUSES = exports.ANSWERED_STATUSES = void 0;
/** Words the three writers (switch poster, dialer engine, browser CDR) use for "a person picked up". */
exports.ANSWERED_STATUSES = ["ANSWERED", "ANSWER", "SUCCESS", "COMPLETED", "COMPLETE"];
/** Words for "machine detection said machine". */
exports.MACHINE_STATUSES = ["ANSWERING_MACHINE", "VOICEMAIL_LEFT", "MACHINE"];
/** A lead in one of these is still work to do. */
exports.OPEN_LEAD_STATUSES = ["SCHEDULED", "IN_PROCESS", "CALLBACK_SCHEDULED"];
/** A lead in one of these is over. */
exports.TERMINAL_LEAD_STATUSES = ["COMPLETED", "ATTEMPT_LIMIT_EXHAUSTED"];
/**
 * Labels that mean "reach them again" rather than "we are done with them".
 * Dispositions are free text per tenant, so this reads the words; a tenant's
 * "Interested", "Not Interested", "Sale Closed", "Resolved", "Feedback
 * Received", "Happy Client" and "Invalid Number" are all final.
 */
exports.RETRY_DISPOSITION_PATTERN = /call\s*back|callback|try\s*again|retry|later|busy|no\s*answer|not\s*answered|unanswered|voice\s*mail|answering\s*machine|machine|hang\s*up|hung\s*up|abandon|disconnect|dropped|wrong\s*time|reschedul|follow\s*up/i;
const upper = (value) => String(value ?? "").trim().toUpperCase();
/** The label's name out of the shapes it is stored in (string, {disposition}, {name}). */
function dispositionName(value) {
    if (typeof value === "string")
        return value.trim();
    if (value && typeof value === "object") {
        const v = value;
        if (typeof v.disposition === "string")
            return v.disposition.trim();
        if (v.disposition && typeof v.disposition === "object" && typeof v.disposition.name === "string")
            return v.disposition.name.trim();
        if (typeof v.name === "string")
            return v.name.trim();
    }
    return "";
}
exports.dispositionName = dispositionName;
function dispositionKind(value) {
    const name = dispositionName(value);
    if (!name || /^no\s*disposition$/i.test(name))
        return "NONE";
    return exports.RETRY_DISPOSITION_PATTERN.test(name) ? "RETRY" : "FINAL";
}
exports.dispositionKind = dispositionKind;
/** Did this call reach a person? */
function isAnsweredCall(call) {
    const status = upper(call?.status);
    if (!exports.ANSWERED_STATUSES.includes(status))
        return false;
    if (!(Number(call?.billsec) > 0))
        return false;
    if (call?.isVoicemail === true)
        return false;
    if (upper(call?.amdResult) === "MACHINE")
        return false;
    return true;
}
exports.isAnsweredCall = isAnsweredCall;
/**
 * The same question as an aggregation expression over a campaign_numbers row
 * (systemDisposition, billSec, isVoicemail).
 */
function answeredLeadExpr() {
    return {
        $and: [
            { $in: [{ $toUpper: { $ifNull: ["$systemDisposition", ""] } }, exports.ANSWERED_STATUSES] },
            { $gt: [{ $ifNull: ["$billSec", 0] }, 0] },
            { $ne: ["$isVoicemail", true] },
        ],
    };
}
exports.answeredLeadExpr = answeredLeadExpr;
/** ... and over a campaign_call_logs row (status, billsec, isVoicemail). */
function answeredCallLogExpr() {
    return {
        $and: [
            { $in: [{ $toUpper: { $ifNull: ["$status", ""] } }, exports.ANSWERED_STATUSES] },
            { $gt: [{ $ifNull: ["$billsec", 0] }, 0] },
            { $ne: ["$isVoicemail", true] },
        ],
    };
}
exports.answeredCallLogExpr = answeredCallLogExpr;
/** $match filters for the lead list buckets. */
function answeredLeadMatch() {
    return { $expr: answeredLeadExpr() };
}
exports.answeredLeadMatch = answeredLeadMatch;
function dialledNotAnsweredLeadMatch() {
    return { systemDisposition: { $ne: null }, $expr: { $not: [answeredLeadExpr()] } };
}
exports.dialledNotAnsweredLeadMatch = dialledNotAnsweredLeadMatch;
/** A lead that still has to be called (the list's "still to call" bucket). */
function stillToCallLeadMatch() {
    return { requestStatus: { $in: exports.OPEN_LEAD_STATUSES }, isDnc: { $ne: true } };
}
exports.stillToCallLeadMatch = stillToCallLeadMatch;
function stillToCallLeadExpr() {
    return {
        $and: [
            { $in: ["$requestStatus", exports.OPEN_LEAD_STATUSES] },
            { $ne: ["$isDnc", true] },
        ],
    };
}
exports.stillToCallLeadExpr = stillToCallLeadExpr;
/**
 * The query that decides whether a campaign has anything left: a lead still
 * open, or one an agent is holding right now. Zero rows = the campaign is
 * finished.
 */
function workLeftFilter(campaignId, companyId) {
    const filter = {
        campaignId,
        isDnc: false,
        $or: [
            { requestStatus: { $in: exports.OPEN_LEAD_STATUSES } },
            { reservedTo: { $nin: [null, ""] } },
        ],
    };
    if (companyId)
        filter.company_uuid = companyId;
    return filter;
}
exports.workLeftFilter = workLeftFilter;
/** The dialer's word for the outcome, for the per-outcome retry waits. */
function retryOutcomeFor(status, hangupCause, answered) {
    if (answered)
        return "CONNECTED";
    const s = upper(status);
    const cause = upper(hangupCause);
    if (exports.MACHINE_STATUSES.includes(s))
        return "MACHINE";
    if (["USER_BUSY", "BUSY", "CALL_REJECTED"].includes(s) || /BUSY/.test(cause))
        return "BUSY";
    if (s === "ABANDONED")
        return "ABANDONED";
    if (["NO_ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL"].includes(s))
        return "NO_ANSWER";
    return null;
}
exports.retryOutcomeFor = retryOutcomeFor;
/**
 * The label that belongs to THIS call: the wrap-up screen saves it under the
 * call's sip id (that row wins); failing that the lead's own label counts if
 * it was written after the call started. A label from an earlier call says
 * nothing about this one.
 */
function dispositionForCall(input) {
    const fromNote = dispositionName(input?.noteDisposition);
    if (fromNote)
        return fromNote;
    const fromLead = dispositionName(input?.leadDisposition);
    if (!fromLead)
        return "";
    const lead = input?.leadDisposition;
    const labelledAt = lead && typeof lead === "object" && lead.createdAt ? new Date(lead.createdAt).getTime() : NaN;
    const startedAt = input?.callStartedAt ? new Date(input.callStartedAt).getTime() : NaN;
    if (!Number.isFinite(labelledAt) || !Number.isFinite(startedAt))
        return "";
    /* A minute of slack: the two clocks are the switch's and the API's. */
    return labelledAt >= startedAt - 60 * 1000 ? fromLead : "";
}
exports.dispositionForCall = dispositionForCall;
/** What happens to the lead after a call, by the rule above. */
function settleLead(input) {
    const now = input.now instanceof Date ? input.now : new Date();
    const current = upper(input.currentStatus);
    const bookedAt = input.currentStartExecutionDate ? new Date(input.currentStartExecutionDate).getTime() : NaN;
    if (current === "CALLBACK_SCHEDULED" && Number.isFinite(bookedAt) && bookedAt > now.getTime()) {
        return { requestStatus: "CALLBACK_SCHEDULED", retry: false, keepDate: true, reason: "a callback the agent booked stands" };
    }
    const kind = dispositionKind(input.disposition);
    if (input.answered && kind === "FINAL") {
        return { requestStatus: "COMPLETED", retry: false, keepDate: false, reason: `answered and labelled ${dispositionName(input.disposition)}` };
    }
    if (input.maxAttempts > 0 && Number(input.attemptsLeft) <= 0) {
        return { requestStatus: "ATTEMPT_LIMIT_EXHAUSTED", retry: false, keepDate: false, reason: "no attempts left" };
    }
    const why = input.answered
        ? kind === "RETRY"
            ? `answered, labelled ${dispositionName(input.disposition)}: try again`
            : "answered but not labelled: try again"
        : "not answered: try again";
    return { requestStatus: "SCHEDULED", retry: true, keepDate: false, reason: why };
}
exports.settleLead = settleLead;
/**
 * The lead row fields that must agree with the status: a finished lead has no
 * date, a scheduled one has the retry date.
 */
function consistentDateFor(settlement, retryAt, currentDate) {
    if (settlement.keepDate)
        return currentDate ? new Date(currentDate) : null;
    if (settlement.requestStatus === "SCHEDULED")
        return retryAt;
    return null;
}
exports.consistentDateFor = consistentDateFor;
/* ── a second report for the same call ──────────────────────────────────── */
/**
 * The same call can be reported more than once: the engine's own write-back
 * and the switch's outcome webhook, or one post retried. A later report may
 * only make the stored outcome MORE answered, never less: an ABANDONED call
 * the switch later describes with the queue's wait as "talk time" must not
 * turn into a conversation, and a conversation must not be turned back into
 * an abandon by a leg that never reached the person. True when the stored
 * outcome fields should be refreshed from the incoming report.
 */
function moreAnsweredReport(stored, incoming) {
    if (!stored)
        return true;
    const storedAnswered = isAnsweredCall(stored);
    const incomingAnswered = isAnsweredCall(incoming);
    if (!incomingAnswered)
        return false;
    if (!storedAnswered)
        return true;
    return Number(incoming?.billsec) > Number(stored?.billsec || 0);
}
exports.moreAnsweredReport = moreAnsweredReport;
/**
 * The wrap-up label can arrive after the switch has already settled the lead
 * (the panel was still open when the call report landed). The label then
 * re-settles it by the same words as settleLead:
 *
 *   - a callback the agent booked is their instruction: CALLBACK_SCHEDULED at
 *     that time, whatever the report decided;
 *   - a final label on an answered call finishes the lead (COMPLETED), even
 *     when the report had already spent the last attempt;
 *   - a call-back kind of label on an answered call books the retry:
 *     CALLBACK_SCHEDULED at the retry wait, attempts or no attempts - the
 *     person asked to be reached again;
 *   - no label, or a label on a call that reached nobody, changes nothing;
 *   - a finished lead (COMPLETED) stays finished, and a callback already
 *     booked for a future time stands.
 */
function settleLabelledLead(input) {
    const now = input.now instanceof Date ? input.now : new Date();
    const current = upper(input.currentStatus);
    const bookedAt = input.callbackAt ? new Date(input.callbackAt).getTime() : NaN;
    if (Number.isFinite(bookedAt)) {
        return { requestStatus: "CALLBACK_SCHEDULED", startExecutionDate: new Date(bookedAt), reason: "a callback the agent booked" };
    }
    if (current === "COMPLETED") {
        return { requestStatus: null, startExecutionDate: null, reason: "already over" };
    }
    const kind = dispositionKind(input.disposition);
    if (kind === "NONE") {
        return { requestStatus: null, startExecutionDate: null, reason: "no label" };
    }
    if (!input.answered) {
        return { requestStatus: null, startExecutionDate: null, reason: "the call reached nobody; the report stands" };
    }
    if (kind === "FINAL") {
        return { requestStatus: "COMPLETED", startExecutionDate: null, reason: `answered and labelled ${dispositionName(input.disposition)}` };
    }
    const standingAt = input.currentStartExecutionDate ? new Date(input.currentStartExecutionDate).getTime() : NaN;
    if (current === "CALLBACK_SCHEDULED" && Number.isFinite(standingAt) && standingAt > now.getTime()) {
        return { requestStatus: null, startExecutionDate: null, reason: "a callback the agent booked stands" };
    }
    return {
        requestStatus: "CALLBACK_SCHEDULED",
        startExecutionDate: input.retryAt instanceof Date ? input.retryAt : now,
        reason: `answered, labelled ${dispositionName(input.disposition)}: reach them again`,
    };
}
exports.settleLabelledLead = settleLabelledLead;
/**
 * Which counter a campaign_call_logs row belongs to on the live board. The
 * same words the engine's 30-day seed and its per-call accounting use, so a
 * call the browser placed and a call the engine placed land in the same
 * bucket.
 */
function callLogBucket(row) {
    if (isAnsweredCall(row))
        return "answered";
    const s = upper(row?.status);
    if (["ABANDONED", "AGENT_ABANDONED"].includes(s))
        return "abandoned";
    if (exports.MACHINE_STATUSES.includes(s) || row?.isVoicemail === true)
        return "machine";
    if (["USER_BUSY", "BUSY", "USER BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"].includes(s))
        return "busy";
    /* MCM_COMPLIANCE_BUCKETS_V1: NORMAL_CLEARING joins noAnswer so the board agrees with the
       compliance report, which has always called it that. */
    if (["NO_ANSWER", "NO ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL", "PROGRESS_TIMEOUT", "NORMAL_CLEARING"].includes(s))
        return "noAnswer";
    if (["UNALLOCATED_NUMBER", "INVALID_NUMBER_FORMAT"].includes(s))
        return "badNumber";
    if (["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "NO_ROUTE_TRANSIT_NET", "INCOMPATIBLE_DESTINATION", "MANDATORY_IE_MISSING", "GATEWAY_DOWN", "INVALID_GATEWAY", "CHAN_NOT_IMPLEMENTED", "RECOVERY_ON_TIMER_EXPIRE"].includes(s) || ["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "NO_ROUTE_TRANSIT_NET", "INCOMPATIBLE_DESTINATION", "MANDATORY_IE_MISSING", "GATEWAY_DOWN", "INVALID_GATEWAY", "CHAN_NOT_IMPLEMENTED", "RECOVERY_ON_TIMER_EXPIRE"].includes(upper(row?.hangupCause)))
        return "carrierRefused";
    if (["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"].includes(s))
        return "noTalkTime";   /* said answered, no talk time */
    return "failed";
}
exports.callLogBucket = callLogBucket;
const mmss = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
/** A campaign_call_logs row as one line of the live board's dial log. */
function callLogEvent(row) {
    const bucket = callLogBucket(row);
    const name = String(row?.name || row?.contactName || "").trim();
    const phone = String(row?.phone || "").trim();
    const who = name || phone || "unknown number";
    const agent = String(row?.extension || row?.agent?.[0]?.extension || "").trim();
    const talk = Math.max(0, Math.round(Number(row?.billsec) || 0));
    const at = row?.time ? new Date(row.time).getTime() : NaN;
    const status = upper(row?.status);
    const base = { ts: Number.isFinite(at) ? at : Date.now(), kind: "end", contactName: name, phone, agentExtension: agent, source: "call-log" };
    switch (bucket) {
        case "answered":
            return { ...base, outcome: "CONNECTED", text: `Finished with ${who} after ${talk}s`, detail: `${agent ? "with " + agent + " · " : ""}${mmss(talk)} talk` };
        case "abandoned":
            return { ...base, outcome: "ABANDONED", text: `${who} hung up before an agent was free`, detail: "answered, no agent was free in time" };
        case "machine":
            return { ...base, outcome: "MACHINE", text: `${who}: answering machine${status === "VOICEMAIL_LEFT" ? ", message left" : ""}`, detail: status === "VOICEMAIL_LEFT" ? "message left" : "no message left" };
        case "busy":
            return { ...base, outcome: "BUSY", text: `${who} was busy`, detail: status };
        case "noAnswer":
            return { ...base, outcome: "NO_ANSWER", text: `No answer from ${who}`, detail: status };
        /* MCM_COMPLIANCE_BUCKETS_V1: these three used to fall through to "failed", which told a
           supervisor the lead had failed when the lead had done nothing. */
        case "carrierRefused":
            return { ...base, outcome: "CARRIER_REFUSED", text: `The network would not carry the call to ${phone || who}`, detail: `carrier refused · ${status || upper(row?.hangupCause) || "unknown"}` };
        case "badNumber":
            return { ...base, outcome: "BAD_NUMBER", text: `${phone || who} is not a working number`, detail: status };
        case "noTalkTime":
            return { ...base, outcome: "NO_TALK_TIME", text: `Call to ${phone || who} ended with no talk time`, detail: `${status} · 0s` };
        default:
            return { ...base, outcome: "FAILED", text: `Call to ${phone || who} failed (${status || "unknown"})`, detail: status };
    }
}
exports.callLogEvent = callLogEvent;

    return exports;
})();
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
/* helpers/SkillRouting (tsc output of campaign-api 6171476, inlined: the bundle has no module for it) */
const SkillRouting_1 = (() => {
    const exports = {};
/**
 * Skill routing for outbound campaigns: the pure rules, with no database in
 * them, so they can be proven on their own and inlined into the production
 * bundle unchanged.
 *
 * Two layers, the way every reference product with skills works:
 *
 *   1. The TEAM layer. A campaign carries `settings.routing` in exactly the
 *      shape a queue does (one requirement row per category, a bar in stars,
 *      an order). The campaign save copies it onto the campaign's own queue,
 *      so the queue's agent service evaluates it with no change of its own.
 *
 *   2. The RECORD layer. A lead may name ONE skill (a `skill` column on the
 *      upload, a skill or language name, resolved to `required_skill_id` at
 *      import). In preview a person only sees leads they can take; in
 *      progressive and predictive the dialer only places a call when a free,
 *      on-duty member holds the skill, and the answered call carries the
 *      skill to the queue script so the picker requires it on top of the
 *      team rows. A lead with an owner always goes to its owner, skill or not.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.skillMatchFilter = exports.skillMatchFromWebhook = exports.SKILL_MATCH_VALUES = exports.skillCoverage = exports.waitingForSkill = exports.leadIsCovered = exports.dialableSkillClause = exports.coverableSkillIds = exports.unknownSkillMessage = exports.resolveSkillName = exports.skillCatalogueIndex = exports.uploadHeadersAccepted = exports.SKILL_COLUMN = exports.previewSkillClause = exports.skillAlternatives = exports.heldSkillIds = exports.barForSkill = exports.withCampaignRouting = exports.EMPTY_ROUTING = exports.normaliseRouting = exports.clampStars = exports.clean = void 0;
const RELAX_TO = ["never", "one_star", "drop", "one_star_then_drop", "ladder"];
const MAX_ROWS = 10;
const clean = (value) => String(value ?? "").trim();
exports.clean = clean;
const lower = (value) => (0, exports.clean)(value).toLowerCase();
const uniqueIds = (values) => {
    const out = [];
    for (const value of Array.isArray(values) ? values : []) {
        const id = (0, exports.clean)(value);
        if (id && !out.includes(id))
            out.push(id);
    }
    return out;
};
function clampStars(value, fallback = 1) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= 1 && n <= 5 ? n : fallback;
}
exports.clampStars = clampStars;
/* ------------------------------------------------------------------ */
/* Team layer: the campaign's requirement rows                          */
/* ------------------------------------------------------------------ */
function normaliseRow(input) {
    const skill_ids = uniqueIds(input?.skill_ids ?? input?.skills);
    if (!skill_ids.length)
        return null;
    const relaxTo = lower(input?.relax?.to);
    return {
        category_id: (0, exports.clean)(input?.category_id),
        category_name: (0, exports.clean)(input?.category_name).slice(0, 50),
        skill_ids,
        min_stars: clampStars(input?.min_stars, 1),
        match: upperMatch(input?.match, "ANY"),
        weight: clampStars(input?.weight, 1),
        relax: {
            after_seconds: Math.max(0, Math.min(3600, Math.round(Number(input?.relax?.after_seconds)) || 0)),
            to: RELAX_TO.includes(relaxTo) ? relaxTo : "never",
        },
    };
}
function upperMatch(value, fallback) {
    const v = (0, exports.clean)(value).toUpperCase();
    return v === "ALL" || v === "ANY" ? v : fallback;
}
/**
 * The routing block as stored: rows first, and the flat copy
 * (required_skills / min_stars / evaluation) an older picker reads, derived
 * from the rows when the caller did not send it. Null when nothing is asked.
 */
function normaliseRouting(input) {
    if (!input || typeof input !== "object")
        return null;
    const requirements = (Array.isArray(input.requirements) ? input.requirements : [])
        .map(normaliseRow)
        .filter((row) => Boolean(row))
        .slice(0, MAX_ROWS);
    const flat = uniqueIds(input.required_skills);
    const required_skills = flat.length ? flat : uniqueIds(requirements.flatMap((row) => row.skill_ids));
    if (!required_skills.length && !requirements.length)
        return null;
    const lowestRowBar = requirements.length ? Math.min(...requirements.map((row) => row.min_stars)) : 1;
    const order = lower(input.order) === "fair" ? "fair" : "best_first";
    return {
        required_skills,
        min_stars: clampStars(input.min_stars, lowestRowBar),
        evaluation: upperMatch(input.evaluation, "ALL"),
        requirements,
        order,
    };
}
exports.normaliseRouting = normaliseRouting;
/** What the campaign's queue stores when nothing is asked for. */
exports.EMPTY_ROUTING = {
    required_skills: [],
    min_stars: 1,
    evaluation: "ALL",
    requirements: [],
    order: "best_first",
};
/**
 * The campaign queue's settings with the campaign's routing mirrored onto
 * them. `routingInput` undefined means the caller did not send the block
 * (an older website): the queue keeps whatever it had. Anything else is the
 * new truth; keys the queue alone owns (priority) are kept.
 */
function withCampaignRouting(queueSettings, routingInput) {
    const base = queueSettings && typeof queueSettings === "object" ? queueSettings : {};
    if (routingInput === undefined)
        return base;
    const existing = base.routing && typeof base.routing === "object" ? base.routing : {};
    const routing = normaliseRouting(routingInput) || exports.EMPTY_ROUTING;
    return { ...base, routing: { ...existing, ...routing } };
}
exports.withCampaignRouting = withCampaignRouting;
/* ------------------------------------------------------------------ */
/* Record layer: the bar a lead's skill is held to                       */
/* ------------------------------------------------------------------ */
/**
 * The stars a person needs on one skill for this campaign: the bar of the
 * row that names the skill (the lowest, when several do), else the flat
 * minimum when the flat list names it, else one star.
 */
function barForSkill(routing, skillId) {
    const id = (0, exports.clean)(skillId);
    if (!id || !routing)
        return 1;
    const bars = (routing.requirements || []).filter((row) => row.skill_ids.includes(id)).map((row) => clampStars(row.min_stars, 1));
    if (bars.length)
        return Math.min(...bars);
    if ((routing.required_skills || []).includes(id))
        return clampStars(routing.min_stars, 1);
    return 1;
}
exports.barForSkill = barForSkill;
/** The skills, of those rated, this person holds at the campaign's bar. */
function heldSkillIds(rated, routing) {
    const out = [];
    for (const entry of Array.isArray(rated) ? rated : []) {
        const id = (0, exports.clean)(entry?.skill_id);
        if (!id)
            continue;
        if ((Number(entry?.stars) || 0) >= barForSkill(routing, id) && !out.includes(id))
            out.push(id);
    }
    return out;
}
exports.heldSkillIds = heldSkillIds;
/**
 * "Names no skill, or one of these": spelled out as three alternatives -
 * `null` (which also matches a lead made before the field existed), the
 * empty string, and the held set - rather than one `$in: [null, ...]`, so
 * the clause reads the same to the database and to a reviewer.
 */
function skillAlternatives(skillIds) {
    const ids = uniqueIds(skillIds);
    const out = [{ required_skill_id: null }, { required_skill_id: "" }];
    if (ids.length)
        out.push({ required_skill_id: { $in: ids } });
    return out;
}
exports.skillAlternatives = skillAlternatives;
/**
 * Preview: the leads this person may be handed. Leads that name no skill,
 * leads whose skill they hold at the bar, and - before any skill - leads
 * that are theirs already (assigned to them, or owned by their extension).
 */
function previewSkillClause(input) {
    const or = skillAlternatives(input.heldSkillIds);
    const userUuid = (0, exports.clean)(input.userUuid);
    if (userUuid)
        or.push({ assignedTo: userUuid });
    const extension = (0, exports.clean)(input.extension);
    if (extension)
        or.push({ ownerExtension: extension });
    return { $or: or };
}
exports.previewSkillClause = previewSkillClause;
/* ------------------------------------------------------------------ */
/* Import: the skill column                                              */
/* ------------------------------------------------------------------ */
exports.SKILL_COLUMN = "skill";
/** The upload's headers are the fixed list, with or without a trailing `skill`. */
function uploadHeadersAccepted(headers, allowed) {
    const list = Array.isArray(headers) ? headers.map((h) => String(h)) : [];
    const sameStart = list.length >= allowed.length && allowed.every((column, i) => list[i] === column);
    if (!sameStart)
        return false;
    if (list.length === allowed.length)
        return true;
    return list.length === allowed.length + 1 && list[allowed.length] === exports.SKILL_COLUMN;
}
exports.uploadHeadersAccepted = uploadHeadersAccepted;
/**
 * Name -> skill, case-insensitive. A language skill's code ("es") counts
 * too, so a list that says "es" and one that says "Spanish" both resolve.
 */
function skillCatalogueIndex(skills) {
    const index = new Map();
    for (const skill of Array.isArray(skills) ? skills : []) {
        const skill_id = (0, exports.clean)(skill?._id);
        const name = (0, exports.clean)(skill?.name);
        if (!skill_id || !name)
            continue;
        const ref = { skill_id, name };
        index.set(name.toLowerCase(), ref);
        const code = lower(skill?.code);
        if (code && !index.has(code))
            index.set(code, ref);
    }
    return index;
}
exports.skillCatalogueIndex = skillCatalogueIndex;
function resolveSkillName(index, raw) {
    const key = lower(raw);
    if (!key)
        return null;
    return index.get(key) || null;
}
exports.resolveSkillName = resolveSkillName;
function unknownSkillMessage(name, rowNumber) {
    return `Unknown skill "${(0, exports.clean)(name)}" in row ${rowNumber}`;
}
exports.unknownSkillMessage = unknownSkillMessage;
/** Skills some idle member holds at the bar right now. */
function coverableSkillIds(agents, skillsByMember, routing) {
    const out = new Set();
    for (const agent of Array.isArray(agents) ? agents : []) {
        if ((0, exports.clean)(agent?.duty) !== "idle")
            continue;
        const userUuid = (0, exports.clean)(agent?.userUuid);
        if (!userUuid)
            continue;
        for (const id of heldSkillIds(skillsByMember?.get(userUuid), routing))
            out.add(id);
    }
    return out;
}
exports.coverableSkillIds = coverableSkillIds;
/** The claim query's clause: leads naming no skill, or one somebody free holds. */
function dialableSkillClause(coverable) {
    return { $or: skillAlternatives(Array.from(coverable)) };
}
exports.dialableSkillClause = dialableSkillClause;
/** The same rule for one lead already in hand. */
function leadIsCovered(lead, coverable) {
    const id = (0, exports.clean)(lead?.required_skill_id);
    return !id || coverable.has(id);
}
exports.leadIsCovered = leadIsCovered;
/** For the board: the skills whose leads are waiting because nobody free holds them. */
function waitingForSkill(groups, coverable) {
    return (Array.isArray(groups) ? groups : [])
        .map((group) => ({ skill_id: (0, exports.clean)(group?.skill_id), name: (0, exports.clean)(group?.name), leads: Number(group?.leads) || 0 }))
        .filter((group) => group.skill_id && group.leads > 0 && !coverable.has(group.skill_id))
        .sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
}
exports.waitingForSkill = waitingForSkill;
/* ------------------------------------------------------------------ */
/* The coverage report                                                    */
/* ------------------------------------------------------------------ */
/**
 * Per skill named by an open lead: how many leads, how many team members
 * hold it at the bar; and the leads nobody on the team can take at all.
 */
function skillCoverage(groups, memberSkills, routing) {
    const holders = new Map();
    for (const rated of memberSkills ? memberSkills.values() : []) {
        for (const id of heldSkillIds(rated, routing))
            holders.set(id, (holders.get(id) || 0) + 1);
    }
    const leads_by_skill = [];
    let uncoverable = 0;
    for (const group of Array.isArray(groups) ? groups : []) {
        const skill_id = (0, exports.clean)(group?.skill_id);
        const leads = Number(group?.leads) || 0;
        if (!skill_id || leads <= 0)
            continue;
        const members_holding = holders.get(skill_id) || 0;
        if (!members_holding)
            uncoverable += leads;
        leads_by_skill.push({ skill_id, name: (0, exports.clean)(group?.name) || skill_id, leads, members_holding });
    }
    leads_by_skill.sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
    return { leads_by_skill, uncoverable };
}
exports.skillCoverage = skillCoverage;
exports.SKILL_MATCH_VALUES = ["matched", "relaxed", "none"];
const truthy = (value) => value === true || ["true", "1", "yes"].includes(lower(value));
/**
 * What the queue's routing record says about the lead's skill on this call:
 * "matched" when the caller's skill was held at the bar, "relaxed" when the
 * requirement had been set aside, waived or dropped before a person was
 * found, "none" when the record names no caller skill. Null when the
 * report carries no record at all (a call that never reached the queue, or
 * an event manager that does not forward the stamps yet), so an earlier
 * verdict is never overwritten by silence.
 *
 * Accepts the record as `routing` / `call_flow` (object or JSON text, the
 * shape cdr-ingest stores) or as the flat channel variables
 * (cc_route_caller_skill, cc_route_waived, cc_route_caller_waived,
 * cc_route_dropped).
 */
function skillMatchFromWebhook(payload) {
    if (!payload || typeof payload !== "object")
        return null;
    let record = payload.routing ?? payload.routing_record ?? payload.call_flow ?? null;
    if (typeof record === "string") {
        try {
            record = JSON.parse(record);
        }
        catch {
            record = null;
        }
    }
    if (record && typeof record === "object") {
        const caller = Array.isArray(record.caller) ? record.caller.filter((s) => (0, exports.clean)(s)) : [];
        if (!caller.length)
            return "none";
        return truthy(record.caller_waived) || truthy(record.waived) || truthy(record.dropped) ? "relaxed" : "matched";
    }
    if (payload.cc_route_caller_skill !== undefined || payload.cc_route_polls !== undefined) {
        const caller = String(payload.cc_route_caller_skill ?? "").split("|").filter((s) => (0, exports.clean)(s));
        if (!caller.length)
            return "none";
        return truthy(payload.cc_route_caller_waived) || truthy(payload.cc_route_waived) || truthy(payload.cc_route_dropped) ? "relaxed" : "matched";
    }
    return null;
}
exports.skillMatchFromWebhook = skillMatchFromWebhook;
/** The call log's filter clause for filters[{key: "skill_match", value}]. Empty for an unknown value. */
function skillMatchFilter(value) {
    const want = lower(value) === "no_skill" ? "none" : lower(value);
    if (want === "none")
        return { required_skill_id: { $in: [null, ""] } };
    if (want === "matched" || want === "relaxed")
        return { required_skill_id: { $nin: [null, ""] }, skillMatch: want };
    return {};
}
exports.skillMatchFilter = skillMatchFilter;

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
/* helpers/AmdSettings (tsc output of campaign-api 73ce155, inlined: the bundle has no module for it) */
const AmdSettings_1 = (() => {
    const exports = {};
/**
 * Answering-machine detection settings (row #25 of the 9 Sep dialer tests).
 *
 * The campaign's dialerSetting.answering_detection_machine block gains one
 * key, `mode`:
 *
 *   basic     (default) today's detector: the switch's energy/silence
 *             heuristic over a 3.5 s window. Nothing changes for a campaign
 *             that does not name a mode.
 *   improved  the energy heuristic plus a beep/tone detector, a window of up
 *             to 5 s with an early exit once a person has spoken and gone
 *             quiet, and "unsure" treated as a person.
 *
 * The mode travels with the rest of the block to the event manager, which
 * exports it as the channel variable mcm_amd_mode for campaign-amd.lua. A
 * screen that rebuilds the block from its own fields (the wizard does) would
 * drop a mode set through the API, so the save merges the stored mode back in
 * when the incoming block has none.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergeDialerSettingAmd = exports.mergeAmdSetting = exports.amdPayloadFor = exports.amdEnabled = exports.amdModeOf = exports.DEFAULT_AMD_MODE = exports.AMD_MODES = void 0;
exports.AMD_MODES = ["basic", "improved"];
exports.DEFAULT_AMD_MODE = "basic";
const clean = (value) => String(value ?? "").trim().toLowerCase();
/** The detector mode a block asks for; anything unknown or missing is basic. */
function amdModeOf(setting) {
    const raw = clean(setting?.mode);
    return exports.AMD_MODES.includes(raw) ? raw : exports.DEFAULT_AMD_MODE;
}
exports.amdModeOf = amdModeOf;
/** Is detection on? The screen writes `enabled`, an older save may carry `enable`. */
function amdEnabled(setting) {
    return setting?.enabled === true || setting?.enable === true;
}
exports.amdEnabled = amdEnabled;
/**
 * The block as the originate payload carries it: the stored block with the
 * mode always present, so the event manager never has to guess. null when
 * the campaign has no block at all (the event manager treats null as off).
 */
function amdPayloadFor(setting) {
    if (!setting || typeof setting !== "object")
        return null;
    return { ...setting, mode: amdModeOf(setting) };
}
exports.amdPayloadFor = amdPayloadFor;
/**
 * The block to store on a save: the incoming block, keeping the stored mode
 * when the incoming one names none. Never invents a block the save did not
 * send, never replaces a mode the save did send.
 */
function mergeAmdSetting(stored, incoming) {
    if (!incoming || typeof incoming !== "object")
        return incoming;
    if (clean(incoming.mode))
        return incoming;
    const storedMode = clean(stored?.mode);
    if (!storedMode)
        return incoming;
    return { ...incoming, mode: amdModeOf(stored) };
}
exports.mergeAmdSetting = mergeAmdSetting;
/** dialerSetting for a save, with the AMD block merged by the rule above. Leaves everything else as sent. */
function mergeDialerSettingAmd(storedDialerSetting, incomingDialerSetting) {
    if (!incomingDialerSetting || typeof incomingDialerSetting !== "object")
        return incomingDialerSetting;
    const incoming = incomingDialerSetting.answering_detection_machine;
    if (!incoming || typeof incoming !== "object")
        return incomingDialerSetting;
    const merged = mergeAmdSetting(storedDialerSetting?.answering_detection_machine, incoming);
    if (merged === incoming)
        return incomingDialerSetting;
    return { ...incomingDialerSetting, answering_detection_machine: merged };
}
exports.mergeDialerSettingAmd = mergeDialerSettingAmd;
//# sourceMappingURL=AmdSettings.js.map
    return exports;
})();
class DialerEngine {
    static states = new Map();
    static timer = null;
    static ticking = false;
    static wakeRequested = false;
    static started = false;
    static get enabled() {
        return lower(process.env.DIALER_ENGINE_ENABLED) !== "false";
    }
    static get dryRun() {
        return lower(process.env.DIALER_DRY_RUN) === "true";
    }
    /* ── lifecycle ───────────────────────────────────────────────────────── */
    /**
     * Only one copy of this process may tick. The live state is an in-memory
     * Map, so two instances (pm2 cluster mode, or a clone of the box that kept
     * the production .env) would each open lines for the same campaigns and
     * dial every lead twice. pm2 numbers cluster instances from 0 in
     * NODE_APP_INSTANCE; clones set it to 1 by convention to switch crons off.
     * Instance 0 - or an unset variable, which is plain fork mode - dials.
     */
    static get instanceMayDial() {
        const instance = String(process.env.NODE_APP_INSTANCE ?? "").trim();
        return { ok: instance === "" || instance === "0", instance: instance || "0" };
    }
    static async start() {
        if (this.started)
            return;
        if (!this.enabled) {
            console.log("[dialer] engine disabled by DIALER_ENGINE_ENABLED=false; browser-driven dialing stays in force");
            return;
        }
        const guard = this.instanceMayDial;
        if (!guard.ok) {
            console.log(`[dialer] engine not started on instance ${guard.instance}: only instance 0 dials, so a clustered or cloned process cannot dial the same leads twice`);
            return;
        }
        this.started = true;
        console.log(`[dialer] engine owner: instance ${guard.instance} (pid ${process.pid})`);
        const tickMs = Math.max(1000, Number(process.env.DIALER_TICK_MS) || 2000);
        await NatsController_1.NatsController.subscribe("callcenter.>", (subject, payload) => this.onSwitchEvent(subject, payload));
        /* The event manager answers an originate request on the subject the
           request went out on, as one object (a request is an array). */
        await NatsController_1.NatsController.subscribe(OriginateResult_1.ORIGINATE_RESULT_SUBJECT, (subject, payload) => this.onOriginateEvent(subject, payload));
        /* Warm the main connection and give the process a few seconds before
           the first tick: at start-up the app is still swapping its database
           client, and a tick that ran through the old one logged
           "Operation interrupted because client was closed" on every restart. */
        try {
            await DatabaseManager_1.default.getInstance().getMainDB();
        }
        catch (error) {
            console.warn("[dialer] main DB not ready at start:", error?.message || error);
        }
        const graceMs = Math.max(0, Number(process.env.DIALER_START_GRACE_MS) || 5000);
        setTimeout(() => {
            if (!this.started)
                return;
            this.timer = setInterval(() => void this.tick(), tickMs);
        }, graceMs);
        /* Reported calls (the outcome webhook) reach the board through this,
           whoever placed them; the browser's preview dials arrive no other way. */
        CampaignRepository_1.CampaignRepository.liveBoardSink = (campaignId, call) => { void this.noteReportedCall(campaignId, call); };
        console.log(`[dialer] engine started (tick ${tickMs} ms, first tick in ${graceMs} ms${this.dryRun ? ", DRY RUN" : ""})`);
    }
    static stop() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = null;
        this.started = false;
    }
    /** Ask for an immediate tick (after a start/pause/edit) instead of waiting for the next one. */
    static wake() {
        this.wakeRequested = true;
        setImmediate(() => void this.tick());
    }
    /* ── reading the board ───────────────────────────────────────────────── */
    static snapshot(campaignId) {
        const state = this.states.get(String(campaignId));
        return state ? state.snapshot() : null;
    }
    static snapshotsForCompany(companyUuid) {
        const out = [];
        for (const state of this.states.values()) {
            if (String(state.campaign?.company_uuid) === String(companyUuid))
                out.push(state.snapshot());
        }
        return out;
    }
    /* ── the tick ────────────────────────────────────────────────────────── */
    static async tick() {
        if (this.ticking)
            return;
        this.ticking = true;
        this.wakeRequested = false;
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const campaignModel = mainDB.models.campaign;
            const running = await campaignModel.find({
                campaignType: "CALL",
                campaignStatus: { $in: ["PROCESSING", "PAUSE"] },
            })
                .select({
                name: 1, domain: 1, company_uuid: 1, siteId: 1, campaignStatus: 1, dialMethod: 1,
                dialerSetting: 1, settings: 1, timezone: 1, startDate: 1, endDate: 1, callerId: 1,
                queue: 1, queue_extension: 1, queue_uuid: 1, members: 1, rotateCallerId: 1, resultsResetAt: 1,
                country: 1, pausedBy: 1, pausedReason: 1, pausedAt: 1,
            })
                .lean();
            /* MCM_PRIORITY: higher priority campaigns get the tick - and so the free agents - first. */
            running.sort((a, b) => ((Number(b?.dialerSetting?.priority) || 5) - (Number(a?.dialerSetting?.priority) || 5)) || (new Date(b?.startDate || 0).getTime() - new Date(a?.startDate || 0).getTime()));
            const seen = new Set();
            for (const campaign of running) {
                const id = String(campaign._id);
                let isProcessing = clean(campaign.campaignStatus).toUpperCase() === "PROCESSING";
                /* A campaign this engine stopped for its calling hours comes back on
                   its own when they open - a person's pause never does. */
                if (!isProcessing &&
                    clean(campaign.pausedBy).toUpperCase() === "HOURS" &&
                    isOutboundMode(campaign.dialMethod) &&
                    (0, pacing_1.operatingWindow)(campaign, new Date()).open) {
                    if (await this.resumeAfterHours(campaign)) {
                        campaign.campaignStatus = "PROCESSING";
                        campaign.pausedBy = null;
                        isProcessing = true;
                    }
                }
                // Paused campaigns stay on the board only while they still have calls up.
                if (!isProcessing && !this.states.has(id))
                    continue;
                seen.add(id);
                let state = this.states.get(id);
                if (!state) {
                    state = new CampaignLiveState_1.CampaignLiveState(campaign);
                    this.states.set(id, state);
                    state.record("engine", `Campaign started (${clean(campaign.dialMethod)})`);
                }
                state.campaign = campaign;
                if (Date.now() - state.countersSeededAt > COUNTER_RESEED_MS) {
                    try {
                        await this.seedCountersFromHistory(state);
                    }
                    catch (error) {
                        console.error(`[dialer] campaign ${id} could not read its 30-day history:`, error?.message || error);
                        state.countersSeededAt = Date.now();
                    }
                }
                try {
                    await this.runCampaign(state);
                }
                catch (error) {
                    console.error(`[dialer] campaign ${id} tick failed:`, error?.message || error);
                    state.notes = [`Engine error: ${error?.message || error}`];
                }
            }
            // Campaigns that finished or were removed: keep the last board a minute, then forget it.
            for (const [id, state] of this.states) {
                if (seen.has(id))
                    continue;
                if (!state.leadsRefreshedAt || Date.now() - state.lastTickAt > FINISHED_RETENTION_MS) {
                    this.states.delete(id);
                    continue;
                }
                if (state.health.state !== "completed" && state.health.state !== "paused") {
                    /* Completed elsewhere (the outcome webhook closes a campaign with
                       nothing left): the last board must not freeze a lead "being
                       dialled" that the write-back has since settled. */
                    await this.recountLeadsForBoard(state);
                    state.health = { state: "completed", reason: "Campaign is no longer running." };
                    state.record("engine", "Campaign stopped");
                    this.push(state, true);
                }
            }
        }
        catch (error) {
            console.error("[dialer] tick failed:", error?.message || error);
        }
        finally {
            this.ticking = false;
        }
    }
    static async runCampaign(state) {
        const campaign = state.campaign;
        const now = Date.now();
        state.lastTickAt = now;
        const mode = clean(campaign.dialMethod).toUpperCase();
        const isProcessing = clean(campaign.campaignStatus).toUpperCase() === "PROCESSING";
        const settings = (0, pacing_1.settingsFromDialerSetting)(campaign.dialerSetting, (0, jurisdictions_1.jurisdictionFor)(campaign?.country).abandon.capPercent);
        // Calls the switch went quiet on are given up, and their leads put back.
        for (const call of state.expireSilentDials(now)) {
            await this.writeBack(state, call);
        }
        state.pruneEnded(now);
        state.window = (0, pacing_1.operatingWindow)(campaign, new Date(now));
        /* The calling hours bind the campaign itself, not only the dials: at the
           end time an outbound campaign stops, so the board, the agents and the
           campaign list all say so, instead of a "running" campaign that
           quietly places nothing. It is started again by the tick above when
           the hours open. Inbound campaigns are left alone: customers call in. */
        if (isProcessing && isOutboundMode(mode) && !state.window.open) {
            if (await this.pauseForHours(state))
                return;
        }
        if (now - state.leadsRefreshedAt > LEAD_REFRESH_MS) {
            state.leads = await this.countLeads(campaign);
            state.leadsRefreshedAt = now;
            await this.recoverStaleLeads(campaign);
        }
        state.agents = await this.loadAgents(state);
        /* Per-lead skills: who holds what, and which skills somebody idle holds
           at the campaign's bar right now (the dialable set for this tick). */
        state.skillsByMember = await this.loadMemberSkills(state);
        state.coverableSkills = (0, SkillRouting_1.coverableSkillIds)(state.agents, state.skillsByMember, (0, SkillRouting_1.normaliseRouting)(campaign?.settings?.routing));
        if ((mode === "PROGRESSIVE" || mode === "PREDICTIVE") && now - state.waitingForSkillAt > LEAD_REFRESH_MS) {
            await this.refreshWaitingForSkill(state, now);
        }
/* B7 13 Sep: hold an agent before the customer is called */
        /* Holds with no call behind them (a crash, a restart, a pause) are
           given up here, so a hold can never strand somebody past its expiry. */
        if (now - (state.reservationSweptAt || 0) > RESERVATION_SWEEP_MS) {
            state.reservationSweptAt = now;
            await this.releaseOrphanReservations(state);
        }
        /* Somebody held for a call in flight is not an idle body to dial for:
           counting them again is how predictive dials the same person twice. */
        const reservedAgents = state.agents.filter((agent) => Boolean(agent.reserved)).length;
        const heldCallIds = new Set(state.agents.filter((agent) => agent.reserved && agent.reservedCallId).map((agent) => String(agent.reservedCallId)));
        const idleAgents = state.agents.filter((agent) => agent.duty === "idle" && !agent.reserved).length;
        const activeAgents = state.agents.filter((agent) => agent.duty !== "offline" && agent.duty !== "break").length;
        /* Who will be free by the time a call placed now reaches a person:
           the forecast that makes predictive predictive. */
        state.soonFreeAgents = state.agents.filter((agent) => agent.duty !== "idle" && agent.freeInSec !== null && agent.freeInSec !== undefined && agent.freeInSec <= state.avgAnswerSec).length;
        state.belowPredictiveFloor = (0, pacing_1.predictiveFloorReached)(mode, activeAgents, settings);
        const serverDials = mode === "PROGRESSIVE" || mode === "PREDICTIVE";
        let opened = 0;
        if (serverDials && isProcessing && state.window.open) {
            const pacing = (0, pacing_1.computeCallsPerAgent)(state.counters, settings, state.adjustment);
            state.adjustment = pacing.adjustment;
            /* The abandon cap is a pacing knob, never a stop: over it (with enough
               live answers to mean something) the campaign is held to one call per
               free agent, and the board says so, until the windowed rate is back under. */
            const cap = (0, DialerGating_1.overAbandonCap)(state.counters, settings.targetAbandonRate, (0, DialerGating_1.minAnswersForCap)(campaign?.dialerSetting, process.env.DIALER_ABANDON_CAP_MIN_ANSWERS));
            if (cap.over !== Boolean(state.overAbandonCap)) {
                state.record("engine", cap.over ? (0, DialerGating_1.abandonCapReason)(cap) : `Abandon rate back under the cap (${cap.ratePct}% of ${cap.answers} live answers); normal pacing again`);
                console.log(`[dialer] campaign ${state.campaignId} ${cap.over ? "over" : "back under"} the abandon cap: ${cap.ratePct}% of ${cap.answers} live answers, target ${cap.targetPct}%`);
            }
            state.overAbandonCap = cap.over;
            state.abandonCapReason = cap.over ? (0, DialerGating_1.abandonCapReason)(cap) : "";
            state.callsPerAgent = mode === "PREDICTIVE" && !cap.over ? pacing.callsPerAgent : 1;
            const toOpen = (0, pacing_1.computeLinesToOpen)({
                mode,
                holdToOneLine: cap.over,
                idleAgents,
                soonFreeAgents: state.soonFreeAgents,
                activeAgents,
                /* A call somebody is held for is already off the pace
                   through its held agent; taking it off again here would make
                   the campaign under-dial by exactly one line per hold. */
                outstandingUnbridged: Math.max(0, state.outstandingUnbridged() - state.reservedOutstanding(heldCallIds)),
                linesInUse: state.linesInUse(),
                leadsAvailable: state.leads.due + state.leads.callbacks,
                callsPerAgent: state.callsPerAgent,
                settings,
            });
            /* One line per pacing change, not per tick: what the dialer decided
               and the figures it decided from. */
            const pacingKey = `${idleAgents}|${state.soonFreeAgents}|${state.callsPerAgent}|${state.adjustment}|${toOpen}|${state.belowPredictiveFloor}`;
            if (state.lastPacingKey !== pacingKey && (toOpen > 0 || state.lastPacingKey !== undefined)) {
                const rates = (0, pacing_1.computeRates)(state.counters);
                console.log(`[dialer] campaign ${state.campaignId} pacing: open ${toOpen} line(s); idle ${idleAgents}, held ${reservedAgents}, active ${activeAgents}, soon free ${state.soonFreeAgents}, lines in use ${state.linesInUse()}, unbridged ${state.outstandingUnbridged()}, calls/agent ${state.callsPerAgent}, adjustment ${state.adjustment}, abandon ${(Number(rates.abandonRate) * 100).toFixed(1)}%, leads due ${state.leads.due + state.leads.callbacks}${state.belowPredictiveFloor ? ", below the agent floor" : ""}`);
            }
            state.lastPacingKey = pacingKey;
            /* Carrier back-off: after the carrier refused a call, no new dial
               for a few seconds, so a run of instant rejections does not burn
               an attempt on every lead in the list (14 Sep 2026). */
            const backoffLeftMs = Math.max(0, Number(state.carrierBackoffUntil || 0) - Date.now());
            if (toOpen > 0 && backoffLeftMs > 0 && !state.carrierBackoffLogged) {
                console.log(`[dialer] campaign ${state.campaignId} holding ${toOpen} line(s): the carrier refused the last call (${state.carrierBackoffCause || "temporary failure"}); dialling again in ${Math.ceil(backoffLeftMs / 1000)} s`);
                state.carrierBackoffLogged = true;
            }
            if (toOpen > 0 && backoffLeftMs <= 0) {
                const leads = await this.claimLeads(campaign, toOpen, state);
                for (const lead of leads) {
                    /* A lead that could not be dialled (nobody left to hold)
                       is back on the list already and is not an open line. */
                    if ((await this.originate(state, lead)) !== false)
                        opened += 1;
                }
                if (leads.length) {
                    state.leads.due = Math.max(0, state.leads.due - leads.length);
                    state.leads.inProgress += leads.length;
                }
            }
        }
        state.linesOpenedLastTick = opened;
        state.health = (0, pacing_1.classifyHealth)({
            campaignStatus: campaign.campaignStatus,
            mode,
            windowOpen: state.window.open,
            /* Health speaks about staffing, not about pacing: somebody held
               for a call in flight is neither busy nor wrapping up, so the
               words a supervisor reads stay exactly what they were. */
            idleAgents: idleAgents + reservedAgents,
            totalAgents: state.agents.filter((agent) => agent.duty !== "offline").length,
            leadsAvailable: state.leads.due + state.leads.callbacks,
            linesInUse: state.linesInUse(),
            maxLines: settings.maxLines,
            outstanding: state.linesInUse(),
            belowPredictiveFloor: state.belowPredictiveFloor,
            minAgentsForPredictive: settings.minAgentsForPredictive,
            overAbandonCap: Boolean(state.overAbandonCap),
            abandonCapReason: state.abandonCapReason || "",
        });
        // A pause the engine made for the hours says so, not "by an administrator".
        if (state.health.state === "paused" && clean(campaign.pausedBy).toUpperCase() === "HOURS") {
            state.health = { state: "paused", reason: hoursPausedReason(campaign, state.window) };
        }
        // A pause the engine made because dials could not be placed says why (wallet, carrier, route).
        const systemPause = (0, OriginateResult_1.systemPauseHealth)(campaign);
        if (state.health.state === "paused" && systemPause) {
            state.health = systemPause;
        }
        // Nothing left to work and nothing in flight: the campaign is finished.
        if (isProcessing &&
            serverDials &&
            state.leads.total > 0 &&
            state.leads.due + state.leads.future + state.leads.inProgress + state.leads.callbacks === 0 &&
            state.linesInUse() === 0 &&
            state.leadsRefreshedAt === now) {
            await this.completeCampaign(state);
        }
        this.push(state, false);
    }
/* B7 13 Sep: hold an agent before the customer is called */
    /* ── holding an agent before the customer is called ───────────────────
       The whole point: on progressive the engine picks a specific free person,
       holds them so nothing else can take them, and only then dials. Between
       the originate and the answer that person can otherwise be given an
       inbound queue call or another campaign's call, and ours lands on nobody. */
    /** The one small collection this engine and the queue picker share. */
    static async reservationStore() {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const db = mainDB?.db || (typeof mainDB?.getClient === "function" ? mainDB.getClient()?.db?.() : null);
        return db ? db.collection(RESERVATION_COLLECTION) : null;
    }
    /** The holds still in force, by queue login. Never throws: a dialer that
        cannot read holds must still dial. */
    static async liveReservations(logins) {
        try {
            const store = await this.reservationStore();
            if (!store)
                return new Map();
            const nowSec = Math.floor(Date.now() / 1000);
            const filter = { expires_at: { $gt: nowSec } };
            if (Array.isArray(logins) && logins.length)
                filter._id = { $in: logins };
            const rows = await store.find(filter).toArray();
            return new Map(rows.map((row) => [String(row._id), row]));
        }
        catch (error) {
            console.error("[dialer] could not read agent holds:", error?.message || error);
            return new Map();
        }
    }
    /**
     * Hold one named agent for one call.
     *
     * One atomic write, so two campaigns (or two copies of this process)
     * racing for the last free person cannot both win: the loser's insert
     * collides on the login and it moves on to the next person.
     */
    static async reserveAgent(state, agent, sipCallId, ringTimeoutSec) {
        const login = clean(agent?.login);
        if (!login)
            return null;
        const store = await this.reservationStore();
        if (!store)
            return null;
        const nowSec = Math.floor(Date.now() / 1000);
        const expiresAt = nowSec + Math.max(5, Math.floor(Number(ringTimeoutSec) || 30)) + RESERVATION_GRACE_SEC;
        const hold = {
            campaign_id: state.campaignId,
            campaign_name: clean(state.campaign?.name),
            company_uuid: clean(state.campaign?.company_uuid),
            /* The queue this hold belongs to. The picker lets this queue's own
               call through to the person it is holding - otherwise the hold
               would starve the very call it was taken for - and keeps every
               other queue and every other campaign off them. */
            queue_id: clean(state.queueKey),
            call_id: clean(sipCallId),
            extension: clean(agent?.extension),
            agent_name: clean(agent?.name),
            reserved_at: nowSec,
            expires_at: expiresAt,
            released_at: 0,
            released_reason: "",
        };
        try {
            const result = await store.updateOne({
                _id: login,
                $or: [{ expires_at: { $lte: nowSec } }, { expires_at: null }, { expires_at: { $exists: false } }],
            }, { $set: hold }, { upsert: true });
            if (!(result?.matchedCount || result?.modifiedCount || result?.upsertedCount))
                return null;
        }
        catch (error) {
            // Somebody took the seat between the read and the write: the
            // insert collides on the login. That is the race being won by
            // whoever asked first, which is exactly the point.
            if (Number(error?.code) === 11000)
                return null;
            console.error(`[dialer] campaign ${state.campaignId} could not hold agent ${login}:`, error?.message || error);
            return null;
        }
        agent.reserved = true;
        agent.reservedForCampaign = state.campaignId;
        agent.reservedCallId = hold.call_id;
        agent.reservedUntil = expiresAt;
        return { login, extension: hold.extension, name: hold.agent_name, expiresAt };
    }
    /** Hold whoever has been free longest; try the next when a seat is taken. */
    static async holdFreeAgent(state, sipCallId, ringTimeoutSec) {
        const free = state.agents
            .filter((agent) => agent.duty === "idle" && !agent.reserved && clean(agent.login))
            .sort((a, b) => (Number(a.since) || 0) - (Number(b.since) || 0));
        for (const agent of free) {
            const held = await this.reserveAgent(state, agent, sipCallId, ringTimeoutSec);
            if (held)
                return held;
        }
        return null;
    }
    /**
     * Let a held agent go. Only ever releases this call's own hold, so a
     * stale release can never free somebody another call is holding.
     */
    static async releaseReservation(state, call, why) {
        const login = clean(call?.reservedAgent);
        const callId = clean(call?.reservedCallId);
        if (!login || !callId || call?.reservationReleased)
            return false;
        call.reservationReleased = true;
        const agent = (state.agents || []).find((item) => clean(item.login) === login);
        if (agent) {
            agent.reserved = false;
            agent.reservedForCampaign = null;
            agent.reservedCallId = null;
            agent.reservedUntil = null;
        }
        state.dirty = true;
        try {
            const store = await this.reservationStore();
            if (!store)
                return false;
            const result = await store.updateOne({ _id: login, call_id: callId }, { $set: { expires_at: 0, released_at: Math.floor(Date.now() / 1000), released_reason: clean(why) } });
            return Boolean(result?.modifiedCount);
        }
        catch (error) {
            console.error(`[dialer] campaign ${state.campaignId} could not release agent ${login}:`, error?.message || error);
            return false;
        }
    }
    /**
     * Holds this campaign is still carrying for calls it no longer has.
     *
     * Releasing each hold as its call ends is the normal path; this is what
     * makes a crash, a restart, a pause or a stop safe, because nothing else
     * would let those people go before their expiry. A hold must never be
     * able to strand an agent.
     */
    static async releaseOrphanReservations(state) {
        try {
            const store = await this.reservationStore();
            if (!store)
                return 0;
            const nowSec = Math.floor(Date.now() / 1000);
            const live = new Set();
            for (const call of state.liveCalls()) {
                if (call.origin === "engine" && call.status !== "ended" && call.reservedCallId && !call.reservationReleased)
                    live.add(String(call.reservedCallId));
            }
            const rows = await store
                .find({ campaign_id: state.campaignId, expires_at: { $gt: nowSec } }, { projection: { _id: 1, call_id: 1 } })
                .toArray();
            const stale = rows.filter((row) => !live.has(String(row.call_id || "")));
            if (!stale.length)
                return 0;
            await store.updateMany({ _id: { $in: stale.map((row) => row._id) } }, { $set: { expires_at: 0, released_at: nowSec, released_reason: "no call is holding this seat" } });
            console.log(`[dialer] campaign ${state.campaignId} released ${stale.length} agent hold(s) with no call behind them`);
            state.dirty = true;
            return stale.length;
        }
        catch (error) {
            console.error(`[dialer] campaign ${state.campaignId} hold sweep failed:`, error?.message || error);
            return 0;
        }
    }
    /* ── agents ──────────────────────────────────────────────────────────── */
    /**
     * Who in this campaign's queue is free right now.
     *
     * The duty rule is the same one the queue's own agent service applies when
     * it picks who to ring, so the dialer and the queue agree on "idle":
     * status Available, not in a call state, past their wrap-up, and with a
     * live browser session so a crashed tab cannot leave a ghost "Available".
     */
    static async loadAgents(state) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const queueModel = mainDB.models.queues;
        const agentModel = mainDB.models.Agent;
        const userSessionModel = mainDB.models.user_session;
        const campaign = state.campaign;
        const queue = await queueModel.findOne({ campaign_uuid: state.campaignId }, { _id: 1, extension: 1, domain: 1, settings: 1 }).lean();
        if (!queue) {
            state.queueKey = null;
            // Preview campaigns have no queue: report the joined agents instead.
            return this.membersAsAgents(campaign, userSessionModel);
        }
        // The queue's record id: the dialplan's campaign route and the queue's
        // agent service both resolve a queue by this, and it cannot collide the
        // way an extension can.
        state.queueKey = String(queue._id);
        const rows = await agentModel.find({ queue_uuid: queue._id }).lean();
        const busy = state.busyAgentExtensions();
        const wrapDefault = Number(campaign?.dialerSetting?.wrapup_time) || 0;
        const waitAfter = (0, DialerGating_1.waitAfterCallSeconds)(campaign?.dialerSetting);
        /* Progressive and predictive dial for the people who joined; a preview board only lists them. */
        const requireJoin = ["PROGRESSIVE", "PREDICTIVE"].includes(clean(campaign?.dialMethod).toUpperCase());
        const nowSec = Math.floor(Date.now() / 1000);
        const userUuids = rows.map((row) => clean(row?.user_detail?.user_uuid)).filter(Boolean);
        const sessions = userUuids.length
            ? await userSessionModel.find({ userUuid: { $in: userUuids } }, { userUuid: 1, online: 1, status: 1 }).lean()
            : [];
        const onlineByUser = new Map();
        for (const session of sessions) {
            if (session?.online)
                onlineByUser.set(String(session.userUuid), true);
        }
        /* B7 13 Sep: hold an agent before the customer is called */
        /* Who is already being held for a call in flight - this campaign's or
           anybody else's. A held person is not free, whatever their row says. */
        const holds = await this.liveReservations(rows.map((row) => clean(row?.name)).filter(Boolean));
        return rows.map((row) => {
            const extension = clean(row?.user_detail?.extension) || clean(row?.name).split("@")[0];
            const status = clean(row?.status);
            const rowState = clean(row?.state);
            const userUuid = clean(row?.user_detail?.user_uuid) || null;
            const lastEnd = Number(row?.last_bridge_end) || 0;
            const wrap = Number(row?.wrap_up_time) || wrapDefault;
            const since = Number(row?.last_status_change) ? Number(row.last_status_change) * 1000 : null;
            /* Free = Available AND joined AND a live browser, not on a call, past
               wrap-up and the wait after it (helpers/DialerGating). */
            const verdict = (0, DialerGating_1.agentDuty)({
                status,
                state: rowState,
                online: !userUuid || Boolean(onlineByUser.get(userUuid)),
                busy: busy.has(extension),
                joined: (0, DialerGating_1.isJoined)(row),
                requireJoin,
                lastBridgeEnd: lastEnd,
                wrapUpSec: wrap,
                waitAfterCallSec: waitAfter,
                nowSec,
            });
            const duty = verdict.duty;
            const call = state.liveCalls().find((item) => item.status !== "ended" && item.agentExtension === extension);
            /* When this agent is expected to be free again. Wrap-up has a clock;
               a call is judged against the campaign's running average handle
               time plus the wrap-up that follows it. */
            let freeInSec = verdict.freeInSec;
            if (duty === "on_call" && call?.bridgedAt) {
                const onCallSec = (Date.now() - call.bridgedAt) / 1000;
                freeInSec = Math.max(0, state.avgHandleSec - onCallSec) + wrap + waitAfter;
            }
            const hold = holds.get(clean(row?.name));
            return {
                freeInSec,
                name: clean(row?.user_detail?.name) || extension,
                extension,
                /* The queue login (`1000@domain`), which is what a hold is
                   keyed by and what the queue picker calls this person. */
                login: clean(row?.name),
                /* Held for a call that has been placed and not yet taken. The
                   duty stays what it is - the person really is available - but
                   nothing may dial for them again while this is true. */
                reserved: Boolean(hold),
                reservedForCampaign: hold ? clean(hold.campaign_id) : null,
                reservedCallId: hold ? clean(hold.call_id) : null,
                reservedUntil: hold ? Number(hold.expires_at) || null : null,
                userUuid,
                status,
                state: rowState,
                duty,
                joined: verdict.joined,
                phase: verdict.phase,
                since,
                callPhone: call?.phone || null,
                callContact: call?.contactName || null,
            };
        });
    }
    static async membersAsAgents(campaign, userSessionModel) {
        const members = Array.isArray(campaign?.members) ? campaign.members : [];
        if (!members.length)
            return [];
        const userUuids = members.map((member) => clean(member?.user_uuid)).filter(Boolean);
        const sessions = await userSessionModel.find({ userUuid: { $in: userUuids } }, { userUuid: 1, online: 1, status: 1 }).lean();
        const byUser = new Map(sessions.map((session) => [String(session.userUuid), session]));
        return members.map((member) => {
            const session = byUser.get(clean(member?.user_uuid));
            const online = Boolean(session?.online);
            const status = lower(session?.status);
            return {
                name: `${clean(member?.first_name)} ${clean(member?.last_name)}`.trim() || clean(member?.extension),
                extension: clean(member?.extension),
                userUuid: clean(member?.user_uuid) || null,
                status: online ? clean(session?.status) || "online" : "offline",
                state: "",
                duty: !online ? "offline" : status === "busy" ? "on_call" : status === "dnd" ? "break" : "idle",
                since: null,
                callPhone: null,
                callContact: null,
            };
        });
    }
    /* ── leads ───────────────────────────────────────────────────────────── */
    static async tenantModels(campaign) {
        const tenantDbName = CommonHelper_1.default.deriveTenantDbNameFromDomain(campaign?.domain);
        if (!tenantDbName)
            throw new Error(`cannot derive tenant database from domain ${campaign?.domain}`);
        const tenantDB = await DatabaseManager_1.default.getInstance().getTenantConnection(tenantDbName);
        return {
            CampaignNumberModel: tenantDB.models.campaign_number,
            CampaignCallLogModel: tenantDB.models.campaign_call_logs,
            tenantDbName,
        };
    }
    /**
     * The abandon rate the law cares about is per campaign over 30 days, not
     * per engine run. Counters therefore start from what the call log already
     * holds for the last 30 days, and are re-read from it every so often, so a
     * restart cannot reset the rate to zero and let the dialer over-dial.
     */
    /**
     * A call the outcome webhook just recorded, whoever placed it. Calls the
     * board already knows (the engine's own, or an agent's that the switch
     * events reached) are left to their own accounting; anything else - a
     * preview call the browser dialled - is counted and logged here, so the
     * running view shows the same calls the stored figures count. True when
     * the board took it.
     */
    static noteReportedCall(campaignId, call) {
        const state = this.states.get(String(campaignId));
        if (!state)
            return false;
        const sipCallId = clean(call?.sipcallID);
        const callUuid = clean(call?.callID);
        for (const known of state.calls.values()) {
            if ((sipCallId && (known.key === sipCallId || known.sipCallId === sipCallId)) ||
                (callUuid && (known.key === callUuid || known.callUuid === callUuid)))
                return false;
        }
        if (sipCallId && state.events.some((event) => event?.source === "call-log" && event?.sipCallId === sipCallId))
            return false;
        const bucket = (0, LeadOutcome_1.callLogBucket)(call);
        state.counters.dialed += 1;
        if (bucket === "answered") {
            state.counters.answeredLive += 1;
            state.counters.bridged += 1;
        }
        else if (bucket === "abandoned") {
            state.counters.abandoned += 1;
            state.counters.answeredLive += 1;
        }
        else {
            state.counters[bucket] = (Number(state.counters[bucket]) || 0) + 1;
            /* MCM_COMPLIANCE_BUCKETS_V1: the seed raises `dialed` for every row it reads, so a
               carrier refusal has to raise `unreached` here too or the connect rate
               computed from the seed is the old, deflated one. Safe before or after
               patch_carrier_unreached: the key is created if it is missing. */
            if (bucket === "carrierRefused") {
                state.counters.unreached = (Number(state.counters.unreached) || 0) + 1;
            }
        }
        state.events.push(this.reportedEvent(call, (0, LeadOutcome_1.callLogEvent)(call), sipCallId || null));
        if (state.events.length > 40)
            state.events.splice(0, state.events.length - 40);
        state.dirty = true;
        this.push(state, true);
        return true;
    }
/* B5 13 Sep: outcome truth + live board */
    /** The board's state word for a call the log describes (the same vocabulary as a live row). */
    static REPORTED_STATE = { CONNECTED: "completed", ABANDONED: "abandoned", MACHINE: "machine", BUSY: "busy", NO_ANSWER: "no_answer", FAILED: "failed" };
    /** A dial-log line for a call the board did not watch, carrying the id its events share. */
    static reportedEvent(row, event, sipCallId) {
        return {
            ...event,
            callId: sipCallId || event?.sipCallId || null,
            sipCallId: sipCallId || null,
            callUuid: clean(row?.callID) || null,
            campaignNumberId: clean(row?.CampaignNumberUuid || row?.campaignNumberId) || null,
            state: this.REPORTED_STATE[String(event?.outcome || "").toUpperCase()] || "failed",
        };
    }
    static async seedCountersFromHistory(state) {
        const { CampaignCallLogModel: callLogModel } = await this.tenantModels(state.campaign);
        if (!callLogModel)
            return;
        const since = new Date(Math.max(new Date(abandonWindowStart(state.campaign, Date.now())).getTime(), state.campaign?.resultsResetAt ? new Date(state.campaign.resultsResetAt).getTime() : 0)); /* MCM_RESET_RESULTS: never read past a reset */
        const rows = await callLogModel.aggregate([
            { $match: { campaignId: state.campaignId, time: { $gte: since } } },
            { $group: { _id: { status: { $toUpper: { $ifNull: ["$status", ""] } }, answered: (0, LeadOutcome_1.answeredCallLogExpr)() }, n: { $sum: 1 } } },
        ]);
        /* Answered = reached a person (helpers/LeadOutcome); the other buckets
           read the status word of the calls that did not. */
        const by = new Map();
        let answered = 0;
        for (const row of rows) {
            const n = Number(row?.n) || 0;
            if (row?._id?.answered === true) {
                answered += n;
            }
            else {
                const key = String(row?._id?.status || "");
                by.set(key, (by.get(key) || 0) + n);
            }
        }
        const count = (...keys) => keys.reduce((sum, key) => sum + (by.get(key) || 0), 0);
        const abandoned = count("ABANDONED");
        const machine = count("MACHINE", "ANSWERING_MACHINE", "VOICEMAIL_LEFT");
        const busy = count("USER_BUSY", "BUSY", "CALL_REJECTED");
        const noAnswer = count("NO_ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL");
        const dialed = answered + Array.from(by.values()).reduce((sum, n) => sum + n, 0);
        state.counters = {
            ...(0, pacing_1.emptyCounters)(),
            dialed,
            answeredLive: answered + abandoned,
            bridged: answered,
            abandoned,
            machine,
            skipped: 0,
            complianceAbandoned: 0,
            noAnswer,
            busy,
            failed: Math.max(0, dialed - answered - abandoned - machine - noAnswer - busy),
        };
        state.countersSeededAt = Date.now();
        /* The dial log too, when the board has none: the newest calls in the
           window, so a running preview campaign shows what has been dialled
           rather than "nothing yet" until the next call. */
        if (!state.events.some((event) => event?.phone || event?.contactName)) {
            const recent = await callLogModel.find({ campaignId: state.campaignId, time: { $gte: since } }).sort({ time: -1 }).limit(30).lean();
            for (const row of recent.reverse()) {
                state.events.push(this.reportedEvent(row, (0, LeadOutcome_1.callLogEvent)(row), clean(row?.sipcallID) || null));
            }
            if (recent.length)
                state.dirty = true;
        }
    }
    static async countLeads(campaign) {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const campaignId = new mongoose_1.default.Types.ObjectId(String(campaign._id));
        const now = new Date();
        const rows = await campaignNumberModel.aggregate([
            { $match: { campaignId } },
            {
                $group: {
                    _id: null,
                    total: { $sum: 1 },
                    dnc: { $sum: { $cond: [{ $eq: ["$isDnc", true] }, 1, 0] } },
                    due: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "SCHEDULED"] },
                                        { $or: [{ $eq: ["$startExecutionDate", null] }, { $lte: ["$startExecutionDate", now] }] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    future: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "SCHEDULED"] },
                                        { $gt: ["$startExecutionDate", now] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    callbacks: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$isDnc", true] },
                                        { $eq: ["$requestStatus", "CALLBACK_SCHEDULED"] },
                                        { $or: [{ $eq: ["$startExecutionDate", null] }, { $lte: ["$startExecutionDate", now] }] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    inProgress: { $sum: { $cond: [{ $eq: ["$requestStatus", "IN_PROCESS"] }, 1, 0] } },
                    completed: { $sum: { $cond: [{ $eq: ["$requestStatus", "COMPLETED"] }, 1, 0] } },
                    exhausted: { $sum: { $cond: [{ $eq: ["$requestStatus", "ATTEMPT_LIMIT_EXHAUSTED"] }, 1, 0] } },
                },
            },
        ]);
        const row = rows[0] || {};
        const counts = {
            total: Number(row.total) || 0,
            due: Number(row.due) || 0,
            future: Number(row.future) || 0,
            inProgress: Number(row.inProgress) || 0,
            completed: Number(row.completed) || 0,
            exhausted: Number(row.exhausted) || 0,
            callbacks: Number(row.callbacks) || 0,
            dnc: Number(row.dnc) || 0,
            other: 0,
        };
        counts.other = Math.max(0, counts.total - counts.due - counts.future - counts.inProgress - counts.completed - counts.exhausted - counts.callbacks - counts.dnc);
        return counts;
    }
    /** Leads left IN_PROCESS by a crash or a restart go back to the list. */
    static async recoverStaleLeads(campaign) {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const cutoff = new Date(Date.now() - STALE_IN_PROCESS_MS);
        await campaignNumberModel.updateMany({
            campaignId: new mongoose_1.default.Types.ObjectId(String(campaign._id)),
            requestStatus: "IN_PROCESS",
            updatedAt: { $lte: cutoff },
        }, { $set: { requestStatus: "SCHEDULED", startExecutionDate: null } });
    }
    /**
     * Take the next N leads off the list, oldest due first, and mark them
     * IN_PROCESS so no other tick or agent takes the same one. Numbers on the
     * do-not-call list are skipped and flagged as they are met.
     */
    static async claimLeads(campaign, wanted, state) {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
        const campaignId = new mongoose_1.default.Types.ObjectId(String(campaign._id));
        const now = new Date();
        const candidates = await campaignNumberModel.find({
            campaignId,
            requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
            isDnc: { $ne: true },
            /* A contact marked preview-only is never rung by the server. It is
               shown to an agent to place by hand, even on a campaign where the
               system dials everything else. */
            previewOnly: { $ne: true },
            /* Only leads that name no skill, or one somebody free and on duty
               holds at the bar this tick (helpers/SkillRouting). Without this a
               window of unplaceable leads would starve the ones behind them. */
            ...(0, SkillRouting_1.dialableSkillClause)(state?.coverableSkills || new Set()),
            startExecutionDate: { $not: { $gt: now } },
            $and: [
                /* A lead an agent is holding on screen is theirs until the
                   reservation lapses. Without this the engine could ring that
                   same lead through the queue to a different agent, and the
                   person looking at the card would be handed somebody else. */
                { $or: [{ reservedTo: null }, { reservationExpiresAt: null }, { reservationExpiresAt: { $lte: now } }] },
            ],
        })
            .sort({ startExecutionDate: 1, createdAt: 1, _id: 1 })
            .limit(wanted * 3)
            .lean();
        const claimed = [];
        let heldForHours = 0;
        for (const candidate of candidates) {
            if (claimed.length >= wanted)
                break;
            const isDnc = await CampaignRepository_1.CampaignRepository.numberIsOnDncList(candidate?.contactNumber, String(campaign.company_uuid));
            if (isDnc) {
                await campaignNumberModel.updateOne({ _id: candidate._id }, { $set: { isDnc: true } });
                if (state) {
                    state.counters.skipped += 1;
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} skipped: on the do-not-call list`, { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "DNC_SKIP", detail: "number on the do-not-call list" });
                }
                continue;
            }
            // A campaign that requires consent never dials a lead without it
            // on file. The lead is parked as NO_CONSENT (not an attempt) and
            // comes back if consent is recorded on the contact later.
            if (campaign?.require_consent === true && String(candidate?.consent?.status || "UNKNOWN").toUpperCase() !== "GIVEN") {
                await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { requestStatus: "NO_CONSENT", dialerHeldReason: "No consent on file" } });
                if (state) {
                    state.counters.skipped += 1;
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} skipped: no consent on file`, { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "NO_CONSENT", detail: "no consent on file" });
                }
                continue;
            }
            // Per-lead skill guard (skillIsCovered, one line by design): the lead
            // is dialable only while a free, on-duty member holds its skill.
            if (!this.skillIsCovered(candidate, state))
                continue;
            // The hours of the country being called, where the person is,
            // whatever the campaign's own hours say. A checked country uses its
            // real rule; anything else takes the conservative default. The lead
            // is pushed to its next opening rather than dropped, so it is not
            // re-examined on every tick and not lost either.
            const window = (0, jurisdictions_1.leadCallingWindow)(candidate?.contactNumber, campaign?.country, now);
            if (!window.open) {
                // A window that will reopen is pushed to that moment. One that
                // never will - a number we cannot attribute to any country - is
                // held for a day, so a corrected list is picked up tomorrow
                // without re-examining dead numbers on every tick.
                const heldUntil = window.nextOpenAt || new Date(now.getTime() + 24 * 60 * 60 * 1000);
                await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { startExecutionDate: heldUntil, dialerHeldReason: window.reason } });
                heldForHours += 1;
                if (state && heldForHours <= 3) {
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} held: ${window.reason}`, { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "HELD", detail: window.reason });
                }
                continue;
            }
            const dayKey = new Date(now).toISOString().slice(0, 10);
            const result = await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { requestStatus: "IN_PROCESS", dialerClaimedAt: now, dialerHeldReason: null, attemptsDayKey: dayKey, attemptsToday: (String(candidate.attemptsDayKey || "") === dayKey ? Number(candidate.attemptsToday) || 0 : 0) + 1 } });
            if (result?.modifiedCount === 1) {
                claimed.push(candidate);
                const maxAttempts = Number(campaign?.dialerSetting?.max_attempt_per_record) || 0;
                console.log(`[dialer] campaign ${String(campaign._id)} claimed lead ${String(candidate._id)}: attempt ${(Number(candidate?.totalCallAttempts) || 0) + 1}${maxAttempts ? "/" + maxAttempts : ""}, ${clean(candidate?.requestStatus) === "CALLBACK_SCHEDULED" ? "a booked callback" : "due"}`);
            }
        }
        if (heldForHours > 0) {
            const state = this.states.get(String(campaign._id));
            state?.record("engine", `${heldForHours} contact(s) held until 8 am their time`);
        }
        return claimed;
    }
    /* ── per-lead skills ────────────────────────────────────────────────────── */
    /**
     * The guard: a lead naming a skill is dialable only while a free, on-duty
     * member holds that skill at the campaign's bar - the customer is already
     * on the line when the queue rings, so nobody suitable free means do not
     * dial. Kept apart from claimLeads so its one call site can be re-anchored
     * by another patch. Never throws.
     */
    static skillIsCovered(lead, state) {
        try {
            return (0, SkillRouting_1.leadIsCovered)(lead, state?.coverableSkills || new Set());
        }
        catch {
            return true;
        }
    }
    /** Each member's star ratings from the tenant's user_skills, keyed by user uuid. Never throws. */
    static async loadMemberSkills(state) {
        const out = new Map();
        try {
            const userUuids = (state?.agents || []).map((agent) => clean(agent?.userUuid)).filter(Boolean);
            if (!userUuids.length)
                return out;
            const tenantDbName = CommonHelper_1.default.deriveTenantDbNameFromDomain(state.campaign?.domain);
            if (!tenantDbName)
                return out;
            const tenantDB = await DatabaseManager_1.default.getInstance().getTenantConnection(tenantDbName);
            const UserSkillModel = tenantDB?.models?.UserSkill;
            if (!UserSkillModel)
                return out;
            const docs = await UserSkillModel.find({ company_uuid: String(state.campaign?.company_uuid), user_uuid: { $in: userUuids } }, { user_uuid: 1, skills: 1 }).lean();
            for (const doc of docs) {
                out.set(String(doc?.user_uuid), (Array.isArray(doc?.skills) ? doc.skills : []).map((entry) => ({ skill_id: String(entry?.skill_id ?? ""), stars: Number(entry?.stars) || 0 })));
            }
        }
        catch (error) {
            console.error(`[dialer] member skills not loaded for ${state?.campaignId}:`, error?.message || error);
        }
        return out;
    }
    /**
     * For the board: the skills whose due leads are waiting because nobody
     * free holds them. Read every LEAD_REFRESH_MS; a change is logged once.
     */
    static async refreshWaitingForSkill(state, now = Date.now()) {
        state.waitingForSkillAt = now;
        try {
            const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(state.campaign);
            const due = new Date(now);
            const groups = await campaignNumberModel.aggregate([
                {
                    $match: {
                        campaignId: new mongoose_1.default.Types.ObjectId(String(state.campaignId)),
                        required_skill_id: { $nin: [null, ""] },
                        requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
                        isDnc: { $ne: true },
                        previewOnly: { $ne: true },
                        $or: [{ startExecutionDate: null }, { startExecutionDate: { $lte: due } }],
                    },
                },
                { $group: { _id: "$required_skill_id", name: { $first: "$required_skill_name" }, leads: { $sum: 1 } } },
            ]);
            const waiting = (0, SkillRouting_1.waitingForSkill)(groups.map((group) => ({ skill_id: String(group?._id ?? ""), name: String(group?.name ?? ""), leads: Number(group?.leads) || 0 })), state.coverableSkills || new Set());
            const before = JSON.stringify(state.waitingForSkill || []);
            state.waitingForSkill = waiting;
            if (JSON.stringify(waiting) !== before) {
                state.dirty = true;
                if (waiting.length) {
                    const text = waiting.map((item) => `${item.leads} lead(s) for a person with ${item.name || item.skill_id}`).join(", ");
                    state.record("engine", `Waiting: ${text}`);
                    console.log(`[dialer] campaign ${state.campaignId} waiting for skill: ${text}`);
                }
                else if (before !== "[]") {
                    state.record("engine", "Every lead's skill is held by somebody free again");
                }
            }
        }
        catch (error) {
            console.error(`[dialer] waiting-for-skill not read for ${state?.campaignId}:`, error?.message || error);
        }
    }
    /* ── placing a call ──────────────────────────────────────────────────── */
    static async originate(state, lead) {
        const campaign = state.campaign;
        const callerIds = Array.isArray(campaign.callerId) ? campaign.callerId.filter(Boolean) : [];
        const sipCallId = (0, crypto_1.randomUUID)();
        const phone = clean(lead?.contactNumber);
        // One number unless the campaign rotates. When it does (a local presence
        // pool), the number sharing the lead's area code is preferred; a random
        // one only when none matches.
        const areaCodeOf = (value) => {
            const digits = String(value || "").replace(/\D/g, "");
            const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
            return national.length === 10 ? national.slice(0, 3) : "";
        };
        let callerId = "";
        if (callerIds.length) {
            if (campaign.rotateCallerId === false || callerIds.length === 1) {
                callerId = callerIds[0];
            }
            else {
                const wanted = areaCodeOf(phone);
                callerId =
                    (wanted && callerIds.find((candidate) => areaCodeOf(candidate) === wanted)) ||
                        callerIds[Math.floor(Math.random() * callerIds.length)];
            }
        }
        if (this.dryRun) {
            // Nothing is placed, so nothing may be counted or written back: the
            // lead goes straight back to the list for a minute and the board
            // only records what would have happened.
            console.log(`[dialer] DRY RUN would dial ${phone} for campaign ${campaign.name} as ${callerId || "(no caller ID)"}`);
            state.record("engine", `Dry run: would dial ${phone}`);
            const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(campaign);
            await campaignNumberModel.updateOne({ _id: lead._id, requestStatus: "IN_PROCESS" }, { $set: { requestStatus: "SCHEDULED", startExecutionDate: new Date(Date.now() + 60 * 1000) } });
            return;
        }
/* B7 13 Sep: hold an agent before the customer is called */
        /* Precise dialling: pick a specific free person, hold them so nothing
           else can take them, and only then call the customer. On progressive
           a call that cannot be held for is not placed at all - the lead goes
           straight back on the list with no attempt used. On predictive the
           hold is best effort, so dialling ahead is not slowed down. */
        const ringTimeoutSec = Number(campaign?.dialerSetting?.max_ring_time) || 30;
        const holdWanted = (0, pacing_1.reserveAgentsEnabled)(clean(campaign.dialMethod).toUpperCase(), campaign?.dialerSetting);
        const holdRequired = (0, pacing_1.reserveAgentsRequired)(clean(campaign.dialMethod).toUpperCase(), campaign?.dialerSetting);
        const held = holdWanted ? await this.holdFreeAgent(state, sipCallId, ringTimeoutSec) : null;
        if (held) {
            console.log(`[dialer] campaign ${state.campaignId} lead ${String(lead._id)} holding agent ${held.login} (ext ${held.extension}) for sip ${sipCallId}, hold lapses in ${ringTimeoutSec + RESERVATION_GRACE_SEC} s`);
        }
        if (holdRequired && !held) {
            console.log(`[dialer] campaign ${state.campaignId} lead ${String(lead._id)} not dialled: no free agent could be held for it`);
            state.record("engine", "A call was not placed: no free agent could be held for it");
            await this.returnLeadToList(state, { campaignNumberId: String(lead._id) }, 0);
            return false;
        }
        const call = state.addDial({
            sipCallId,
            reservedAgent: held?.login || null,
            reservedAgentName: held?.name || null,
            reservedCallId: held ? sipCallId : null,
            reservedUntil: held?.expiresAt || null,
            campaignNumberId: String(lead._id),
            contactId: lead?.contactId ? String(lead.contactId) : null,
            contactName: clean(lead?.contactName),
            phone,
            callerId,
            attempt: (Number(lead?.totalCallAttempts) || 0) + 1,
            maxAttempts: Number(campaign?.dialerSetting?.max_attempt_per_record) || null,
        });
        if (!callerId) {
            state.notes = ["The campaign has no caller ID, so nothing can be dialled."];
            console.log(`[dialer] campaign ${state.campaignId} lead ${String(lead._id)} not dialled: the campaign has no caller ID`);
            await this.writeBack(state, state.endCall(call, "NO_CALLER_ID", 0));
            return;
        }
        const payload = {
            companyId: String(campaign.company_uuid),
            siteId: campaign.siteId ?? null,
            campaignName: campaign.name,
            campaignId: state.campaignId,
            campaignNumberId: String(lead._id),
            domain: campaign.domain,
            // The queue the answered call is dropped into, by record id. The
            // dialplan's campaign route turns it into the same queue actions an
            // inbound number gets, and the queue script rings the campaign's agents.
            forwardValue: state.queueKey || campaign.queue_extension || "",
            campaignType: clean(campaign.dialMethod).toUpperCase(),
            /* The AMD block with its mode always named (basic unless the campaign says
               improved), exported by the event manager as mcm_amd_mode for the switch. */
            amd: (0, AmdSettings_1.amdPayloadFor)(campaign?.dialerSetting?.answering_detection_machine),
            autoAnswer: campaign?.dialerSetting?.auto_answering ?? null,
            /* How long the customer's phone rings. Sent to the switch as the
               originate timeout; without it the switch rang for 60 s. */
            ringTimeout: ringTimeoutSec,
            campaignStatus: campaign.campaignStatus,
            contactName: clean(lead?.contactName),
            contactId: lead?.contactId ? String(lead.contactId) : null,
            callerId,
            contactPhone: phone,
            /* The one skill the lead names; the event manager exports it on the
               leg (cc_selected_skill + sip_h_X-RequiredSkill) for the queue script. */
            requiredSkillId: clean(lead?.required_skill_id) || null,
            sipCallId,
        };
        NatsController_1.NatsController.publish("campaign-system-events-response", [payload]);
        /* The switch answers this on NATS, not in a reply: the result is the
           first event that names this sip call id, or the silence timeout. */
        console.log(`[dialer] campaign ${state.campaignId} lead ${String(lead._id)} originate sent: sip ${sipCallId}, to ***${phone.slice(-4)} as ${callerId}, ring ${payload.ringTimeout} s`);
        return true;
    }
    /* ── switch events ───────────────────────────────────────────────────── */
    static onSwitchEvent(subject, payload) {
        const campaignId = clean(payload?.campaign_uuid) || clean(payload?.campaignId);
        const type = clean(payload?.type) || subject.replace(/^callcenter\./, "");
        let state = campaignId ? this.states.get(campaignId) : undefined;
        if (!state) {
            // The campaign id is not always on every leg; fall back to the SIP id the engine chose.
            const sipCallId = clean(payload?.sip_call_id) || clean(payload?.sipCallId);
            if (sipCallId) {
                for (const candidate of this.states.values()) {
                    if (candidate.matchCall({ sip_call_id: sipCallId })) {
                        state = candidate;
                        break;
                    }
                }
            }
        }
        if (!state) {
            // A customer calling the campaign's number in: the queue events carry
            // the queue id, not the campaign's. That queue belongs to exactly one
            // campaign, so the call still lands on the right board.
            const queueId = clean(payload?.queue_uuid) || clean(payload?.queue) || clean(payload?.cc_queue_id);
            if (queueId) {
                for (const candidate of this.states.values()) {
                    const own = clean(candidate.campaign?.queue_uuid);
                    const ownName = clean(candidate.campaign?.queue);
                    if ((own && own === queueId) || (ownName && ownName === queueId)) {
                        state = candidate;
                        break;
                    }
                }
            }
        }
        if (!state)
            return;
        /* The event manager's word on an originate the engine asked for: it
           reached the switch, or it never became a call (row #15). */
        if (type === "originate-sent" || type === "originate-failed" || type === "originate-reply") {
            const kind = (0, OriginateResult_1.originateEventKind)({ ...payload, type });
            if (kind)
                void this.onOriginateResult(state, kind === "sent" ? "originate-sent" : "originate-failed", payload);
            return;
        }
        const settings = (0, pacing_1.settingsFromDialerSetting)(state.campaign?.dialerSetting);
        const known = state.matchCall(payload);
        const agentBefore = known ? known.agentExtension : null;
        const ended = state.applyEvent(type, payload, settings.complianceAbandonSeconds);
        /* B7 13 Sep: hold an agent before the customer is called */
        /* Bridged: the person held for this call is with the customer now, so
           the hold has done its job and is given up at once rather than at the
           end of the conversation. */
        const onCall = ended || known || state.matchCall(payload);
        if (onCall && onCall.origin === "engine" && onCall.bridgedAt && onCall.reservedAgent && !onCall.reservationReleased) {
            void this.releaseReservation(state, onCall, "bridged to the agent");
        }
        if (ended) {
            void this.writeBack(state, ended).then(() => this.wake());
        }
        else if (known && known.origin === "engine" && known.status === "ended" && known.writtenBack && known.agentExtension && known.agentExtension !== agentBefore) {
            /* The agent was named after the call had ended and been recorded
               (a ring-all bridge is named at wrap-up): put them on the record. */
            void this.attributeLate(state, known);
        }
        else if (["call-answered", "call-bridge", "queue-call-bridge", "member-offered"].includes(type)) {
            // An answer or a bridge changes how many lines to open; do not wait for the tick.
            this.wake();
        }
        else {
            this.push(state, false);
        }
    }
    /* ── the event manager's word on an originate (row #15) ─────────────── */
    /**
     * A message on the originate-request subject: our own requests (arrays)
     * and anything that is not an originate-* result are ignored; a result is
     * matched to its campaign by id, then by the SIP id or lead it names.
     */
    static onOriginateEvent(subject, payload) {
        if (!(0, OriginateResult_1.isOriginateResult)(payload))
            return;
        const kind = (0, OriginateResult_1.originateEventKind)(payload);
        if (!kind)
            return;
        const fields = (0, OriginateResult_1.originateEventFields)(payload);
        let state = fields.campaignId ? this.states.get(fields.campaignId) : undefined;
        if (!state) {
            for (const candidate of this.states.values()) {
                if ((fields.sipCallId && candidate.matchCall({ sip_call_id: fields.sipCallId })) || (fields.campaignNumberId && candidate.dialByLead(fields.campaignNumberId))) {
                    state = candidate;
                    break;
                }
            }
        }
        if (!state)
            return;
        void this.onOriginateResult(state, kind === "sent" ? "originate-sent" : "originate-failed", payload);
    }
    /**
     * originate-sent: the leg exists on the switch; remember its ids.
     * originate-failed: nothing was placed. A failure that is the lead's own
     * (busy, rejected, no route to that number) ends the call with that cause
     * and is written back like a switch-reported busy: the attempt is used and
     * the lead waits the campaign's retry time. A failure that is the
     * platform's (no credit, no carrier, the rate service down) puts the lead
     * back on the list with no attempt used; no credit or no carrier pauses
     * the campaign at once, a run of platform failures pauses it after five.
     * One [dialer] line per failure.
     */
    static async onOriginateResult(state, type, payload) {
        try {
            const fields = (0, OriginateResult_1.originateEventFields)(payload);
            if (type === "originate-sent") {
                const call = state.originateSent(payload);
                if (call) {
                    console.log(`[dialer] campaign ${state.campaignId} lead ${call.campaignNumberId} originate reached the switch: sip ${call.sipCallId}${call.engineSipCallId ? " (engine chose " + call.engineSipCallId + ")" : ""}${call.callUuid ? ", uuid " + call.callUuid : ""}`);
                    this.push(state, false);
                }
                return;
            }
            const hit = state.originateFailed(payload);
            if (!hit) {
                console.log(`[dialer] campaign ${state.campaignId} originate failed for a dial the board no longer holds (sip ${fields.sipCallId || "?"}, lead ${fields.campaignNumberId || "?"}): ${fields.reason || "no reason given"}`);
                return;
            }
            const { call, failure } = hit;
            const line = (action) => (0, OriginateResult_1.originateFailureLine)({ campaignId: state.campaignId, campaignNumberId: call.campaignNumberId, sipCallId: call.sipCallId, failure, action });
            if (failure.kind === "lead") {
                state.consecutivePlatformFailures = 0;
                const ended = state.endCall(call, failure.cause, 0);
                console.log(line(`written as ${ended.outcome} (attempt ${call.attempt || "?"}${call.maxAttempts ? "/" + call.maxAttempts : ""}), retry by the campaign's wait`));
                await this.writeBack(state, ended);
                this.wake();
                return;
            }
            if (call.reservedAgent)
                await this.releaseReservation(state, call, `originate failed (${failure.kind})`);
            state.discardDial(call, failure.text);
            const consecutive = failure.kind === "platform"
                ? (state.consecutivePlatformFailures = (Number(state.consecutivePlatformFailures) || 0) + 1)
                : 0;
            const pause = (0, OriginateResult_1.systemPauseFor)(failure.kind, failure.text, consecutive);
            /* Paused: the lead is due the moment somebody starts the campaign again.
               Not paused: it waits the campaign's own retry time, so a flapping
               route service is not hammered. */
            const waitMs = pause ? 0 : (0, OriginateResult_1.retryWaitMs)(CampaignRepository_1.CampaignRepository.retryDelayFor(state.campaign?.dialerSetting, Math.max(1, Number(call.attempt) || 1)));
            const returned = await this.returnLeadToList(state, call, waitMs);
            console.log(line(pause
                ? `campaign paused (${pause.cause}); lead ${returned ? "back on the list" : "left as it was"}, no attempt used`
                : `lead ${returned ? "back on the list, due in " + Math.round(waitMs / 1000) + " s" : "left as it was"}, no attempt used${consecutive ? " (" + consecutive + " platform failure" + (consecutive === 1 ? "" : "s") + " in a row)" : ""}`));
            if (pause) {
                await this.pauseForSystem(state, pause);
            }
            else {
                this.push(state, true);
            }
        }
        catch (error) {
            console.error(`[dialer] campaign ${state.campaignId} originate result (${type}) failed:`, error?.message || error);
        }
    }
    /** A lead whose dial never happened goes back to SCHEDULED, due after waitMs: no attempt used, no call log. */
    static async returnLeadToList(state, call, waitMs) {
        const { CampaignNumberModel: campaignNumberModel } = await this.tenantModels(state.campaign);
        const due = new Date(Date.now() + Math.max(0, Number(waitMs) || 0));
        const result = await campaignNumberModel.updateOne({ _id: call.campaignNumberId, requestStatus: "IN_PROCESS" }, { $set: { requestStatus: "SCHEDULED", startExecutionDate: due } });
        const done = Boolean(result?.modifiedCount);
        if (done) {
            state.leads.inProgress = Math.max(0, state.leads.inProgress - 1);
            if (waitMs > 0)
                state.leads.future += 1;
            else
                state.leads.due += 1;
            state.dirty = true;
        }
        return done;
    }
    /** Stop a running campaign because dials cannot be placed (wallet, carrier, route). True when this call did it. */
    static async pauseForSystem(state, pause) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const now = new Date();
        const result = await mainDB.models.campaign.updateOne({ _id: new mongoose_1.default.Types.ObjectId(state.campaignId), campaignStatus: "PROCESSING" }, { $set: { campaignStatus: "PAUSE", pausedBy: OriginateResult_1.SYSTEM_PAUSED_BY, pausedReason: pause.pausedReason, pausedAt: now } });
        if (!result?.modifiedCount)
            return false;
        state.campaign.campaignStatus = "PAUSE";
        state.campaign.pausedBy = OriginateResult_1.SYSTEM_PAUSED_BY;
        state.campaign.pausedReason = pause.pausedReason;
        state.campaign.pausedAt = now;
        state.health = { state: "paused", reason: pause.pausedReason, cause: pause.cause };
        state.record("engine", pause.pausedReason);
        console.log(`[dialer] campaign ${state.campaignId} paused by the dialer (${pause.cause}): ${pause.pausedReason}`);
        try {
            await CampaignRepository_1.CampaignRepository.refreshAnalyticsForCampaign(state.campaignId, state.campaign);
        }
        catch (error) {
            console.error(`[dialer] analytics refresh after a dialer pause failed:`, error?.message || error);
        }
        this.broadcastState(state.campaign, "PAUSE");
        this.push(state, true);
        return true;
    }
    /**
     * Record the outcome on the lead exactly the way the CDR webhook would,
     * so attempts, retries, call logs and analytics all follow the one rule.
     */
    static async writeBack(state, call) {
        if (call.origin !== "engine" || call.writtenBack)
            return;
        call.writtenBack = true;
        /* B7 13 Sep: hold an agent before the customer is called */
        /* However this call ended - the customer never answered, they hung up
           waiting, the wait for an agent ran out, the switch failed it - the
           person held for it is free again from here. */
        if (call.reservedAgent)
            await this.releaseReservation(state, call, `call ended (${call.outcome || call.hangupCause || "no outcome"})`);
        const campaign = state.campaign;
        const answered = call.outcome === "ANSWERED";
        /* The agent the board saw the call bridged to (or offered to): their
           user id and extension go on the record, so the per-agent figures,
           the lead's agentActivity and the call log all name them. */
        const agent = call.agentExtension ? this.agentFor(state, call.agentExtension) : null;
        call.writtenExtension = call.agentExtension || "";
        const [agentFirstName, ...agentRest] = clean(agent?.name || call.agentName).split(/\s+/);
        const hangupCause = call.outcome === "ANSWERED" ? "ANSWERED"
            : call.outcome === "ABANDONED" ? "ABANDONED"
                : call.outcome === "MACHINE" ? (call.hangupCause === "VOICEMAIL_LEFT" ? "VOICEMAIL_LEFT" : "ANSWERING_MACHINE")
                    : clean(call.hangupCause) || "NO_ANSWER";
        try {
            await CampaignRepository_1.CampaignRepository.contactActivityCallSave({
                type: "CAMPAIGN",
                value: state.campaignId,
                CampaignNumberUuid: call.campaignNumberId,
                ContactUUID: call.contactId,
                CampaignType: clean(campaign.dialMethod).toUpperCase(),
                sipcallID: call.sipCallId || call.callUuid,
                callID: call.callUuid,
                status: answered ? "COMPLETED" : call.outcome === "MACHINE" ? hangupCause : call.outcome,
                hangupCause,
                billsec: answered ? call.talkSec : 0,
                duration: Math.max(0, Math.round(((call.endedAt || Date.now()) - call.dialedAt) / 1000)),
                extension: call.agentExtension || "",
                user_uuid: agent?.userUuid || null,
                phone: call.phone,
                name: call.contactName,
                direction: "Outbound",
                didNumber: call.callerId,
                didName: "",
                time: new Date(call.dialedAt).toISOString(),
                domain: campaign.domain,
                accountcode: String(campaign.company_uuid),
                company_uuid: String(campaign.company_uuid),
                isVoicemail: hangupCause === "VOICEMAIL_LEFT",
                userDetail: {
                    company_uuid: String(campaign.company_uuid),
                    domain: campaign.domain,
                    extension: call.agentExtension || "",
                    user_uuid: agent?.userUuid || null,
                    first_name: agent?.name ? agentFirstName || null : null,
                    last_name: agent?.name ? agentRest.join(" ") || null : null,
                },
            });
            if (!answered && ["NORMAL_TEMPORARY_FAILURE", "NETWORK_OUT_OF_ORDER", "SERVICE_UNAVAILABLE", "BEARERCAPABILITY_NOTAVAIL", "NORMAL_CIRCUIT_CONGESTION"].includes(String(hangupCause || "").toUpperCase())) {
                state.carrierBackoffUntil = Date.now() + 10000;
                state.carrierBackoffCause = String(hangupCause);
                state.carrierBackoffLogged = false;
            }
            console.log(`[dialer] campaign ${state.campaignId} lead ${call.campaignNumberId} outcome ${call.outcome} written: sip ${call.sipCallId || call.callUuid || "?"}, cause ${hangupCause}, talk ${answered ? call.talkSec : 0} s, agent ${call.agentExtension || "-"}${agent?.userUuid ? " (" + agent.userUuid + ")" : ""}${call.complianceAbandoned ? ", compliance abandon" : ""}${["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "GATEWAY_DOWN"].includes(String(hangupCause || "").toUpperCase()) && !answered ? ", carrier refused - the number never rang" : ""}`); /* MCM_CARRIER_UNREACHED_V1 */
        }
        catch (error) {
            console.error(`[dialer] campaign ${state.campaignId} lead ${call.campaignNumberId} write-back failed (sip ${call.sipCallId || call.callUuid || "?"}):`, error?.message || error);
            state.notes = [`Could not record the last call outcome: ${error?.message || error}`];
        }
        call.writeBackDone = true;
        if (call.agentExtension && call.agentExtension !== call.writtenExtension) {
            await this.attributeLate(state, call);
        }
    }
    /** The agent row the board holds for an extension, if it has one. */
    static agentFor(state, extension) {
        const wanted = clean(extension);
        if (!wanted)
            return null;
        return (Array.isArray(state.agents) ? state.agents : []).find((row) => clean(row?.extension) === wanted) || null;
    }
    /**
     * The agent of a call became known after its outcome was recorded (a
     * ring-all bridge is named only at wrap-up): the call-log row, the lead's
     * agentActivity and the per-agent figures are brought up to date. Runs
     * once at a time per call and once more if the name changed meanwhile.
     */
    static async attributeLate(state, call) {
        if (call.attributing) {
            call.attributeAgain = true;
            return;
        }
        call.attributing = true;
        try {
            do {
                call.attributeAgain = false;
                if (!call.writeBackDone)
                    break;
                const extension = clean(call.agentExtension);
                if (!extension || extension === clean(call.writtenExtension))
                    break;
                const agent = this.agentFor(state, extension);
                const campaign = state.campaign;
                const userData = CommonHelper_1.default.callActivityUserObject({
                    domain: campaign?.domain,
                    company_uuid: String(campaign?.company_uuid),
                    extension,
                });
                const done = await CampaignRepository_1.CampaignRepository.attributeCallToAgent({
                    sipCallId: call.sipCallId || call.callUuid,
                    extension,
                    userUuid: agent?.userUuid || null,
                    name: agent?.name || call.agentName || "",
                }, userData);
                call.writtenExtension = extension;
                console.log(`[dialer] campaign ${state.campaignId} lead ${call.campaignNumberId} call ${call.sipCallId || call.callUuid || "?"} ${done ? "attributed late to" : "already attributed; agent"} ${extension}${agent?.userUuid ? " (" + agent.userUuid + ")" : ""}`);
            } while (call.attributeAgain);
        }
        catch (error) {
            console.error(`[dialer] campaign ${state.campaignId} lead ${call.campaignNumberId} late attribution failed:`, error?.message || error);
        }
        finally {
            call.attributing = false;
        }
    }
    /** Stop a running campaign because its calling hours ended. True when this tick did it. */
    static async pauseForHours(state) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const now = new Date();
        const reason = state.window.reason;
        const result = await mainDB.models.campaign.updateOne({ _id: new mongoose_1.default.Types.ObjectId(state.campaignId), campaignStatus: "PROCESSING" }, { $set: { campaignStatus: "PAUSE", pausedBy: "HOURS", pausedReason: reason, pausedAt: now } });
        if (!result?.modifiedCount)
            return false;
        state.campaign.campaignStatus = "PAUSE";
        state.campaign.pausedBy = "HOURS";
        state.campaign.pausedReason = reason;
        state.campaign.pausedAt = now;
        state.health = { state: "paused", reason: hoursPausedReason(state.campaign, state.window) };
        state.record("engine", `Campaign stopped by its calling hours: ${reason} (${state.window.timezone})`);
        try {
            await CampaignRepository_1.CampaignRepository.refreshAnalyticsForCampaign(state.campaignId, state.campaign);
        }
        catch (error) {
            console.error(`[dialer] analytics refresh after hours pause failed:`, error?.message || error);
        }
        this.broadcastState(state.campaign, "PAUSE");
        this.push(state, true);
        return true;
    }
    /** Start a campaign the engine paused for its hours, now that they are open. */
    static async resumeAfterHours(campaign) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const result = await mainDB.models.campaign.updateOne({ _id: new mongoose_1.default.Types.ObjectId(String(campaign._id)), campaignStatus: "PAUSE", pausedBy: "HOURS" }, { $set: { campaignStatus: "PROCESSING", pausedBy: null, pausedReason: "", pausedAt: null } });
        if (!result?.modifiedCount)
            return false;
        console.log(`[dialer] campaign ${String(campaign._id)} started again: calling hours open (${clean(campaign.timezone) || "UTC"})`);
        this.broadcastState({ ...campaign, pausedBy: null, pausedReason: "", pausedAt: null, resumedBy: "HOURS" }, "PROCESSING");
        return true;
    }
    static async completeCampaign(state) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        await mainDB.models.campaign.updateOne({ _id: new mongoose_1.default.Types.ObjectId(state.campaignId), campaignStatus: "PROCESSING" }, { $set: { campaignStatus: "COMPLETED", completedBy: "SYSTEM" } });
        console.log(`[dialer] campaign ${state.campaignId} completed: nothing left to call`);
        state.campaign.campaignStatus = "COMPLETED";
        /* The board's last picture must be true: recount after the final
           write-back, so a completed campaign shows nothing in flight. */
        await this.recountLeadsForBoard(state);
        state.health = { state: "completed", reason: "Every contact has been worked." };
        state.record("engine", "Campaign completed: no contacts left to dial");
        try {
            await CampaignRepository_1.CampaignRepository.refreshAnalyticsForCampaign(state.campaignId, state.campaign);
        }
        catch (error) {
            console.error(`[dialer] analytics refresh after completion failed:`, error?.message || error);
        }
        this.broadcastState(state.campaign, "COMPLETED");
        this.push(state, true);
    }
    /** Re-read the lead counts for a board about to show its last picture. Never throws. */
    static async recountLeadsForBoard(state) {
        try {
            state.leads = await this.countLeads(state.campaign);
            state.leadsRefreshedAt = Date.now();
            state.dirty = true;
        }
        catch (error) {
            console.error(`[dialer] final lead recount failed for ${state.campaignId}:`, error?.message || error);
        }
    }
    /* ── pushing the board ───────────────────────────────────────────────── */
    static push(state, force) {
        const now = Date.now();
        if (!force && !state.dirty && now - state.lastPushAt < PUSH_EVERY_MS)
            return;
        state.dirty = false;
        state.lastPushAt = now;
        /* 8.9: mirror the board into live_calls so the live dashboard sees
           campaign calls. Reader filter: status != hangup, no ended_at, no
           hangup_cause - so an ended call is stamped, never deleted. */
        try {
            const calls = Array.from((state.calls && state.calls.values && state.calls.values()) || []);
            if (calls.length) {
                const company = clean(state.campaign?.company_uuid);
                const dom = clean(state.campaign?.domain);
                const ops = calls.map((c) => {
                    const ended = c.status === "ended";
                    const live = (c.status === "answered" || c.status === "offering" || c.status === "talking") ? "answered" : "ringing";
                    const set = {
                        status: ended ? "hangup" : live,
                        call_type: "CAMPAIGN", direction: "outbound",
                        caller_number: String(c.callerId || ""), called_number: String(c.phone || ""),
                        contact_name: c.contactName || null, contact_uuid: c.contactId || null,
                        agent_extension: c.agentExtension || null, agent_name: c.agentName || null,
                        started_at: c.dialedAt ? new Date(c.dialedAt) : null,
                        ringing_at: c.ringingAt ? new Date(c.ringingAt) : null,
                        answered_at: c.answeredAt ? new Date(c.answeredAt) : null,
                        bridged_at: c.bridgedAt ? new Date(c.bridgedAt) : null,
                        talk_time_sec: Number(c.talkSec) || 0,
                        forward_type: "CAMPAIGN", forward_value: String(state.campaignId || ""), forward_name: String(state.campaign?.name || ""),
                        company_uuid: company, domain: dom, at_risk: false, ai_monitoring: false, updated_at: new Date(now),
                    };
                    if (ended) { set.ended_at = new Date(c.endedAt || now); set.hangup_cause = String(c.hangupCause || c.outcome || "NORMAL_CLEARING"); }
                    return { updateOne: { filter: { call_uuid: String(c.callUuid || c.sipCallId || c.key) }, update: { $set: set, $setOnInsert: { call_uuid: String(c.callUuid || c.sipCallId || c.key), created_at: new Date(c.dialedAt || now) } }, upsert: true } };
                });
                /* MCM_LIVE_CALLS_PLACEHOLDER_DROP (15 Sep 2026): the row upserted before the
                   switch accepted the dial is keyed by the engine's own sip id; once the switch
                   names the call (callUuid) the push writes a second row and the first is never
                   touched again - 307 "ringing" ghosts on the live board. Drop it here. */
                for (const c of calls) {
                    const named = String(c.callUuid || "");
                    if (!named) continue;
                    for (const old of [c.engineSipCallId, c.sipCallId, c.key]) {
                        const o = String(old || "");
                        if (o && o !== named) ops.push({ deleteOne: { filter: { call_uuid: o, forward_type: "CAMPAIGN", ringing_at: null } } });
                    }
                }
                void (async () => {
                    const mainDB = await __webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts").default.getInstance().getMainDB();
                    const M = mainDB && mainDB.models && mainDB.models.LiveCall;
                    if (M) await M.bulkWrite(ops, { ordered: false });
                })().catch((e) => console.warn("[live_calls] not written:", (e && e.message) || e));
            }
        }
        catch (e) {
            console.warn("[live_calls] not written:", (e && e.message) || e);
        }
        const domain = clean(state.campaign?.domain);
        if (!domain)
            return;
        NatsController_1.NatsController.publish("socket.emitRoom", {
            socketId: domain,
            emitter: "campaign-live-stats",
            payload: state.snapshot(),
        });
    }
    /** Tell every browser in the tenant that a campaign changed state (start, pause, complete). */
    static broadcastState(campaign, campaignStatus) {
        const domain = clean(campaign?.domain);
        if (!domain)
            return;
        NatsController_1.NatsController.publish("socket.emitRoom", {
            socketId: domain,
            emitter: "campaign-state-update",
            payload: { ...campaign, campaignStatus, _id: String(campaign?._id) },
        });
    }
}
exports.DialerEngine = DialerEngine;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/DialerEngine.ts?
}