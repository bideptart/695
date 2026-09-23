{
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const CampaignPreviewEventModel_1 = __webpack_require__(/*! @/models/CampaignPreviewEventModel */ "./src/models/CampaignPreviewEventModel.ts");
const previewEventGuard_1 = __webpack_require__(/*! @/services/previewEventGuard */ "./src/services/previewEventGuard.ts");
const redis_1 = __webpack_require__(/*! @/config/redis */ "./src/config/redis.ts");
const CommonHelper_1 = __importDefault(__webpack_require__(/*! @/helpers/CommonHelper */ "./src/helpers/CommonHelper.ts"));
const ICampaign_1 = __webpack_require__(/*! @/models/interfaces/ICampaign */ "./src/models/interfaces/ICampaign.ts");
const ICampaignNumber_1 = __webpack_require__(/*! @/models/interfaces/ICampaignNumber */ "./src/models/interfaces/ICampaignNumber.ts");
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
const queues_1 = __webpack_require__(/*! @/queues */ "./src/queues/index.ts");
const jobOptions_1 = __webpack_require__(/*! @/queues/jobOptions */ "./src/queues/jobOptions.ts");
const jurisdictions_1 = __webpack_require__(/*! @/services/dialer/jurisdictions */ "./src/services/dialer/jurisdictions.ts");
/** Disposition ids off the wire, kept only if they look like ids. */
function normaliseDispositionIds(value) {
    if (!Array.isArray(value))
        return [];
    return Array.from(new Set(value.map((v) => String(typeof v === "object" && v !== null ? v._id ?? "" : v ?? "").trim())
        .filter((v) => /^[0-9a-fA-F]{24}$/.test(v))));
}
const pacing_1 = __webpack_require__(/*! @/services/dialer/pacing */ "./src/services/dialer/pacing.ts");
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const dayjs_1 = __importDefault(__webpack_require__(/*! dayjs */ "dayjs"));
const isBetween_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/isBetween */ "dayjs/plugin/isBetween"));
const timezone_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/timezone */ "dayjs/plugin/timezone"));
const utc_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/utc */ "dayjs/plugin/utc"));
const moment_1 = __importDefault(__webpack_require__(/*! moment */ "moment"));
__webpack_require__(/*! moment-timezone */ "moment-timezone");
const mongoose_1 = __importStar(__webpack_require__(/*! mongoose */ "mongoose"));
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const DialerEngine_1 = __webpack_require__(/*! @/services/dialer/DialerEngine */ "./src/services/dialer/DialerEngine.ts");
dayjs_1.default.extend(utc_1.default);
dayjs_1.default.extend(timezone_1.default);
dayjs_1.default.extend(isBetween_1.default);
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
/* The call-log fields that say how a call ended. A second report for the
   same call may only refresh them when it is more answered than the stored
   row (helpers/LeadOutcome.moreAnsweredReport). */
const OUTCOME_LOG_FIELDS = ["status", "billsec", "duration", "isVoicemail", "time"];
/* The call-log row's agent, whichever shape the row holds it in (the schema
   says [Object]; a row written before the cast, or read by a test, may hold
   the object itself). */
const firstAgentOf = (agent) => (Array.isArray(agent) ? agent[0] ?? null : agent && typeof agent === "object" ? agent : null);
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
/* One word for "answered", whoever is reporting (engine, switch, browser).
   Every count downstream tests systemDisposition for exactly ANSWERED; the
   other spellings (SUCCESS from the switch, COMPLETED from the browser) were
   invisible - "Answered 0" over a campaign that had answered calls.
   Source: services/dialer/outcomeWords.ts (inlined here for the bundle). */
const ANSWERED_SPELLINGS = new Set(["ANSWERED", "ANSWER", "SUCCESS", "COMPLETED", "COMPLETE", "NORMAL_CLEARING_ANSWERED"]);
function normalizeOutcomeWord(word) {
    const text = String(word ?? "").trim();
    if (!text) return text;
    return ANSWERED_SPELLINGS.has(text.toUpperCase()) ? "ANSWERED" : text;
}
class CampaignRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static REALTIME_RESERVATION_BATCH_SIZE = 3;
    static CAMPAIGN_LEAD_ASSIGNMENT_EMITTER = "campaign-leads-uploaded";
    static CAMPAIGN_ANALYTICS_UPDATED_EMITTER = "campaign-analytics-updated";
    static ANALYTICS_FRESHNESS_WINDOW_MS = 15000;
    /* Most candidates a single reservation request may examine. A held lead is
       pushed out of the candidate pool, so a nationwide list dialled at 6 am ET
       can present thousands of out-of-window rows at once; without a ceiling one
       agent poll would walk the whole list. Held rows stay out, so the next poll
       resumes where this one stopped. */
    static MAX_RESERVATION_SCAN = 200;
    static ACTIVE_RESERVATION_AGENT_STATUSES = new Set([
        "online",
        "busy",
    ]);
    static async getDncModel() {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        return mainDB.models.dnc_number;
    }
    /** Used by the dialer engine, which has a campaign but no request user. */
    static async numberIsOnDncList(phone, companyUuid) {
        const DncNumberModel = await this.getDncModel();
        return this.isNumberInDnc(DncNumberModel, phone, companyUuid);
    }
    /** Recompute the stored outcome counters for a campaign the engine just finished. */
    static async refreshAnalyticsForCampaign(campaignId, campaign) {
        const userData = CommonHelper_1.default.callActivityUserObject({
            domain: campaign?.domain,
            company_uuid: String(campaign?.company_uuid),
        });
        await this.queueOrRunCampaignAnalyticsSync(campaignId, userData, { refreshDncStatus: true });
    }
    /** Every campaign gets a queue and agent rows: server-dialled modes deliver
     *  the answered customer through it, and a customer who calls the campaign
     *  number back is routed to it whatever the mode (6 Sep 2026). */
    static usesCampaignQueue(dialMethod) {
        return ["PREDICTIVE", "PROGRESSIVE", "PREVIEW", "INBOUND"].includes(String(dialMethod || "").toUpperCase());
    }
    static escapeRegex(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    static isRealtimeReservationDialMethod(dialMethod) {
        const normalizedDialMethod = String(dialMethod || "").toUpperCase();
        return ["PREVIEW", "PROGRESSIVE"].includes(normalizedDialMethod);
    }
    static reservationWindowSeconds(dialerSetting) {
        /* At least two minutes, and always longer than the campaign's preview time: a fixed 120 s lapsed under a 300 s preview and the lead could be taken off the agent's screen. */
        const previewTime = Number(dialerSetting?.preview_time);
        const wanted = Number.isFinite(previewTime) && previewTime > 0 ? Math.round(previewTime) + 30 : 0;
        return Math.max(120, wanted);
    }
    /* How long a lead stays locked to the agent while their call is up. The
       outcome report winds this back to the ordinary preview window the moment
       the call ends (endLeadCallHold), so the full hour only ever applies when
       no report arrives at all: a bound, never a permanent lock. */
    static CALL_IN_FLIGHT_LOCK_SECONDS = 3600;
    /* Causes that mean the call never got to the number: the carrier, the
       router or our own switch refused it and the customer's phone never rang.
       These must not spend one of the lead's attempts (forensics 6.6). */
    static FAR_END_NEVER_REACHED_CAUSES = new Set([
        "NORMAL_TEMPORARY_FAILURE",
        "SERVICE_UNAVAILABLE",
        "NETWORK_OUT_OF_ORDER",
        "DESTINATION_OUT_OF_ORDER",
        "NO_ROUTE_DESTINATION",
        "NO_ROUTE_TRANSIT_NET",
        "CALL_REJECTED",
        "INCOMPATIBLE_DESTINATION",
        "MANDATORY_IE_MISSING",
        "GATEWAY_DOWN",
        "INVALID_GATEWAY",
        "CHAN_NOT_IMPLEMENTED",
        "RECOVERY_ON_TIMER_EXPIRE",
    ]);
    /* The agent hung up before anyone answered. That counts as an attempt only
       if the far end had started ringing; the report carries no 180/183 flag
       today, so a leg that lived a few seconds is taken as ringing. */
    static REACHED_ONLY_IF_RANG_CAUSES = new Set([
        "ORIGINATOR_CANCEL",
        "ORIGINATOR_CANCELLED",
    ]);
    static RING_EVIDENCE_SECONDS = 3;
    /* Unreached failures retry on their own, longer ladder so a broken route
       is not hammered, and stop after ten so nothing loops for ever. */
    static UNREACHED_RETRY_LADDER_MINUTES = [5, 15, 60];
    static MAX_UNREACHED_RETRIES = 10;
    /** Did this call actually reach the number? Talk time, an answered status
     *  or any ringing evidence says yes; only the causes above say no. A cause
     *  nobody listed is treated as reached, so the attempt is spent exactly as
     *  it is today. */
    static callReachedFarEnd(report) {
        const billsec = Number(report?.billsec) || 0;
        if (billsec > 0) {
            return true;
        }
        const status = String(report?.status || "").toUpperCase();
        if (["ANSWERED", "ANSWER", "SUCCESS", "COMPLETED", "COMPLETE"].includes(status)) {
            return true;
        }
        /* Honoured when a report ever carries one of these; none does today. */
        const hints = report?.hints || {};
        const rang = Boolean(hints.progressSeen || hints.ringing || hints.earlyMedia)
            || Number(hints.progressMs) > 0
            || Number(hints.progresssec) > 0
            || Number(hints.progress_media_epoch) > 0;
        if (rang) {
            return true;
        }
        const cause = String(report?.hangupCause || "").trim().toUpperCase();
        if (this.REACHED_ONLY_IF_RANG_CAUSES.has(cause)) {
            return Number(report?.duration) >= this.RING_EVIDENCE_SECONDS;
        }
        return !this.FAR_END_NEVER_REACHED_CAUSES.has(cause);
    }
    /** When to try again after a call that never reached the number. */
    static unreachedRetryAt(tries, now = new Date()) {
        const ladder = this.UNREACHED_RETRY_LADDER_MINUTES;
        const index = Math.min(Math.max(1, Number(tries) || 1), ladder.length) - 1;
        return new Date(now.getTime() + ladder[index] * 60 * 1000);
    }
    /** Put this lead in this agent's hands for `seconds`, and keep it there.
     *  A lead another agent is still holding is never taken. Returns whether
     *  the agent now holds it. */
    static async holdLeadForAgent(CampaignNumberModel, campaignNumberId, userUuid, seconds) {
        const owner = String(userUuid || "").trim();
        if (!owner || !campaignNumberId || !mongoose_1.default.Types.ObjectId.isValid(campaignNumberId)) {
            return false;
        }
        const now = new Date();
        const until = new Date(now.getTime() + Math.max(1, Number(seconds) || 0) * 1000);
        const _id = new mongoose_1.default.Types.ObjectId(campaignNumberId);
        const matched = (result) => Number(result?.matchedCount ?? result?.n ?? 0) > 0;
        /* Already theirs and still live: push the expiry out, never pull it in. */
        const extended = await CampaignNumberModel.updateOne({ _id, reservedTo: owner, reservationExpiresAt: { $gt: now } }, { $max: { reservationExpiresAt: until } });
        if (matched(extended)) {
            return true;
        }
        /* Free, or the previous hold has run out: take it. */
        const claimed = await CampaignNumberModel.updateOne({
            _id,
            $or: [
                { reservedTo: null },
                { reservedTo: owner },
                { reservationExpiresAt: null },
                { reservationExpiresAt: { $lte: now } },
            ],
        }, { $set: { reservedTo: owner, reservedAt: now, reservationExpiresAt: until } });
        return matched(claimed);
    }
    /** The call is over: the long in-flight hold goes back to the ordinary
     *  preview window, so the agent keeps the lead through wrap-up and nothing
     *  longer. $min never lengthens a reservation. */
    static async endLeadCallHold(CampaignNumberModel, campaignNumberId, dialerSetting) {
        if (!campaignNumberId || !mongoose_1.default.Types.ObjectId.isValid(campaignNumberId)) {
            return;
        }
        await CampaignNumberModel.updateOne({
            _id: new mongoose_1.default.Types.ObjectId(campaignNumberId),
            reservedTo: { $ne: null },
            reservationExpiresAt: { $ne: null },
        }, { $min: { reservationExpiresAt: this.getReservationExpiryDate(dialerSetting) } });
    }
    static getReservationExpiryDate(dialerSetting) {
        return new Date(Date.now() + this.reservationWindowSeconds(dialerSetting) * 1000);
    }
    static async isAgentEligibleForRealtimeReservations(campaignId, user_uuid, extension) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const UserSessionModel = mainDB.models.user_session;
        const CampaignEventLogModel = mainDB.models.campaign_event_logs;
        const userSession = await UserSessionModel.findOne({
            userUuid: String(user_uuid),
            ...(extension ? { extension: String(extension) } : {}),
        }, { online: 1, status: 1 }).lean();
        if (!userSession?.online) {
            return false;
        }
        const normalizedStatus = String(userSession?.status || "").toLowerCase();
        if (!this.ACTIVE_RESERVATION_AGENT_STATUSES.has(normalizedStatus)) {
            return false;
        }
        /* Duty gates the campaign as well as the queues. A person on break or
           off duty (their queue-agent rows are 'On Break' / 'Logged Out') is
           handed no leads, whatever their presence says; the header chip is
           what tells them why. Somebody with no queue rows at all is judged on
           presence alone, as before. */
        const ON_DUTY_AGENT_STATUSES = new Set(["available", "available (on demand)", "available on demand", "on queue call", "in a queue call", "on call"]);
        const AgentModel = mainDB.models.Agent;
        if (AgentModel) {
            const rows = await AgentModel.find({ "user_detail.user_uuid": String(user_uuid) }, { status: 1 }).lean();
            if (rows.length && !rows.some((r) => ON_DUTY_AGENT_STATUSES.has(String(r?.status || "").toLowerCase()))) {
                return false;
            }
        }
        if (!mongoose_1.default.Types.ObjectId.isValid(campaignId)) {
            return false;
        }
        /* Member + online + on duty = available (owner rule). The roster row the
           browser writes is kept only as the fallback for a non-member who
           joined by hand; a break used to remove the roster row and coming
           back on duty never wrote it again (14 Sep 2026). */
        const CampaignModel = mainDB.models.campaign;
        if (CampaignModel) {
            const member = await CampaignModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(String(campaignId)), "members.user_uuid": String(user_uuid) }, { _id: 1 }).lean();
            if (member?._id)
                return true;
        }
        const campaignEventLog = await CampaignEventLogModel.findOne({
            "campaignDetail.campaignId": String(campaignId),
            userDetail: {
                $elemMatch: {
                    user_uuid: String(user_uuid),
                },
            },
        }, { _id: 1 }).lean();
        return Boolean(campaignEventLog?._id);
    }
    static async getActiveRealtimeReservationAgentCount(campaignId, companyUuid) {
        if (!mongoose_1.default.Types.ObjectId.isValid(campaignId)) {
            return 0;
        }
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignEventLogModel = mainDB.models.campaign_event_logs;
        const UserSessionModel = mainDB.models.user_session;
        const campaignEventLog = await CampaignEventLogModel.findOne({
            "campaignDetail.campaignId": String(campaignId),
        }, { userDetail: 1 }).lean();
        const activeCampaignUserIds = Array.from(new Set((Array.isArray(campaignEventLog?.userDetail)
            ? campaignEventLog.userDetail
            : [])
            .map((user) => String(user?.user_uuid || "").trim())
            .filter(Boolean)));
        if (!activeCampaignUserIds.length) {
            return 0;
        }
        return await UserSessionModel.countDocuments({
            companyUuid: String(companyUuid),
            userUuid: { $in: activeCampaignUserIds },
            online: true,
            status: { $in: Array.from(this.ACTIVE_RESERVATION_AGENT_STATUSES) },
        });
    }
    static getExpiredReservationMatch(now) {
        return [
            { reservedTo: null },
            { reservationExpiresAt: null },
            { reservationExpiresAt: { $lte: now } },
        ];
    }
    static async releaseLeadReservation(CampaignNumberModel, campaignNumberId) {
        if (!campaignNumberId || !mongoose_1.default.Types.ObjectId.isValid(campaignNumberId)) {
            return;
        }
        await CampaignNumberModel.updateOne({ _id: new mongoose_1.default.Types.ObjectId(campaignNumberId) }, {
            $set: {
                reservedTo: null,
                reservedAt: null,
                reservationExpiresAt: null,
            },
        });
    }
    static async reserveRealtimeLeadBuffer(requestData, userData, campaignDetail, desiredReservationCount = this.REALTIME_RESERVATION_BATCH_SIZE) {
        /* Returns null when leads were (or already are) in the agent's hands,
           otherwise one plain sentence saying why nothing could be offered.
           The agent card shows it; "Waiting for another contact." with a
           spinner that never ends was the old answer to every one of these. */
        if (!this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod)) {
            return null;
        }
        const isAgentEligible = await this.isAgentEligibleForRealtimeReservations(requestData?.campaignId, String(userData?.user_uuid), userData?.extension);
        if (!isAgentEligible) {
            return "You are not on duty for this campaign right now, so no contacts are handed to you.";
        }
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const DncNumberModel = await this.getDncModel();
        const now = new Date();
        const campaignObjectId = new mongoose_1.default.Types.ObjectId(requestData.campaignId);
        /* Due now as ONE interval (null or not after now) so the ordered index provides the sort; an $or here read and sorted every due lead on every poll. */
        const dueNow = { $not: { $gt: now } };
        const desiredCount = Math.max(Number(desiredReservationCount) || 0, this.REALTIME_RESERVATION_BATCH_SIZE);
        // Expired reservations should be released before we count or claim new rows.
        await CampaignNumberModel.updateMany({
            campaignId: campaignObjectId,
            reservedTo: { $ne: null },
            /* Expired, or the lead was pushed to a later time after a call or a
               skip while still reserved: either way it is no longer in this
               agent's hands (14 Sep 2026: a retried lead was handed back on
               every poll while due leads waited). */
            $or: [{ reservationExpiresAt: { $lte: now } }, { startExecutionDate: { $gt: now } }],
        }, {
            $set: {
                reservedTo: null,
                reservedAt: null,
                reservationExpiresAt: null,
            },
        });
        const activeReservationCount = await CampaignNumberModel.countDocuments({
            campaignId: campaignObjectId,
            company_uuid: String(userData?.company_uuid),
            reservedTo: String(userData?.user_uuid),
            reservationExpiresAt: { $gt: now },
        });
        const previewCampaign = await (await DatabaseManager_1.default.getInstance().getMainDB()).models.campaign
            .findOne({ _id: campaignObjectId }, {
            require_consent: 1,
            agentOwnedRecords: 1,
            country: 1,
            timezone: 1,
            startDate: 1,
            endDate: 1,
            "settings.operational_hours": 1,
            "settings.routing": 1,
        })
            .lean();
        /* Calling hours bind every mode, not just the server-dialled ones.
           The engine gates PROGRESSIVE and PREDICTIVE on operatingWindow()
           before it originates; preview is fed from here instead, so without
           this check an agent is handed records and dials them outside the
           campaign's own hours — while the supervisor board, which does read
           the window, displays "Outside calling hours". Same rule, one place. */
        const window = (0, pacing_1.operatingWindow)(previewCampaign, now);
        if (!window.open) {
            return window.reason || "Outside the campaign's calling hours.";
        }
        /* Per-lead skills: this person is handed only leads that name no
           skill, name one they hold at the campaign's bar, or are theirs
           already (assigned to them, or owned by their extension). */
        const skillGate = await this.previewSkillGate(tenantDB, previewCampaign, userData);
        const candidateMatch = {
            campaignId: campaignObjectId,
            company_uuid: String(userData?.company_uuid),
            requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
            isDnc: false,
            // A campaign that requires consent shows agents only leads with it on file.
            ...(previewCampaign?.require_consent === true ? { "consent.status": "GIVEN" } : {}),
            /* Agent-owned records: a lead that names an owner goes only to that
               owner; a lead with no owner goes to whoever is free. Matched on
               the agent's extension, which is what a contact record carries. */
            /* Two things give a lead an owner: the campaign's agent-owned-records
               rule (every lead's owner is honoured) and a callback an agent
               booked as "call me back" (honoured whatever the campaign rule).
               A lead with no owner goes to whoever is free. On a campaign
               without the rule, an owner an import happened to stamp on an
               ordinary lead is ignored, as before. */
            $or: [
                { ownerExtension: null },
                { ownerExtension: "" },
                { ownerExtension: { $exists: false } },
                { ownerExtension: String(userData?.extension || "").trim() || "__none__" },
                ...(previewCampaign?.agentOwnedRecords === true ? [] : [{ requestStatus: { $ne: "CALLBACK_SCHEDULED" } }]),
            ],
            startExecutionDate: dueNow,
            $and: [
                { $or: this.getExpiredReservationMatch(now) },
                skillGate,
            ],
        };
        const [eligibleLeadCount, activeAgentCount] = await Promise.all([
            /* Only none / a handful / more is asked of this count, so it stops at the batch size + 1 instead of reading every due lead on every poll. */
            CampaignNumberModel.countDocuments(candidateMatch, { limit: this.REALTIME_RESERVATION_BATCH_SIZE + 1 }),
            this.getActiveRealtimeReservationAgentCount(requestData?.campaignId, String(userData?.company_uuid)),
        ]);
        const effectiveDesiredCount = eligibleLeadCount > 0 &&
            eligibleLeadCount <= this.REALTIME_RESERVATION_BATCH_SIZE &&
            activeAgentCount > 1
            ? 1
            : desiredCount;
        const effectiveDeficit = effectiveDesiredCount - activeReservationCount;
        if (effectiveDeficit <= 0) {
            return null;
        }
        let claimedCount = 0;
        let examinedCount = 0;
        /* ONE ATOMIC FIND-AND-CLAIM PER LEAD, IN QUEUE ORDER.

           Every agent polling a fresh list sees the same head of the queue.
           This used to read a window of 30 candidates, check each against the
           do-not-call list (a regex query plus a number parse) and the calling
           window, and only then try to reserve it - so all 100 agents joining
           a 5,000-lead campaign paid for every candidate and only one of them
           won each: the 100th request queued for 27 s (10 Sep 2026).

           findOneAndUpdate with the sort lets Mongo hand each caller the first
           lead nobody holds, so a claim never loses and costs one round trip;
           the ordered index keeps that read cheap. The checks then run once,
           by the agent who holds the lead, and a lead that fails one is
           released again carrying the flag or hold it would have carried
           before, so the next claim skips it. MAX_RESERVATION_SCAN still
           bounds one poll's walk through a list of dead numbers. */
        const released = {
            assignedTo: null,
            reservedTo: null,
            reservedAt: null,
            reservationExpiresAt: null,
        };
        while (claimedCount < effectiveDeficit && examinedCount < this.MAX_RESERVATION_SCAN) {
            const reservationExpiresAt = this.getReservationExpiryDate(campaignDetail?.dialerSetting);
            const lead = await CampaignNumberModel.findOneAndUpdate(candidateMatch, {
                $set: {
                    assignedTo: String(userData?.user_uuid),
                    reservedTo: String(userData?.user_uuid),
                    reservedAt: now,
                    reservationExpiresAt,
                    /* The lead is callable now, so whatever once held it is
                       history. Left behind, "It is 6:12 am for this number"
                       would sit on a record being dialled at 2 pm. */
                    dialerHeldReason: null,
                },
            }, {
                sort: { startExecutionDate: 1, createdAt: 1, _id: 1 },
                projection: { _id: 1, contactNumber: 1 },
                returnDocument: "after",
            }).lean();
            if (!lead) {
                break;
            }
            examinedCount += 1;
            // DNC validation is intentionally per-lead here so we avoid
            // bulk-refreshing the whole pool on every request.
            const isDnc = await this.isNumberInDnc(DncNumberModel, lead?.contactNumber, userData?.company_uuid);
            if (isDnc) {
                // Persist the DNC flag for future reads and let go of this lead.
                await CampaignNumberModel.updateOne({ _id: lead._id }, { $set: { isDnc: true, ...released } });
                continue;
            }
            /* The hours of the country being called, where the PERSON is,
               whatever the campaign's own hours allow. A country we have
               checked uses its real rule; anything else takes the
               conservative default, so an unreviewed market is never
               called more widely than a reviewed one. The engine applies
               the same rule to every server-dialled call; a preview agent
               was the one path that could still be handed a lead at 6 am
               local. The lead is pushed to its next opening rather than
               dropped, so it is neither re-examined by this scan nor lost,
               and the reason is recorded for the agent's screen. */
            const contactWindow = (0, jurisdictions_1.leadCallingWindow)(lead?.contactNumber, previewCampaign?.country, now);
            if (!contactWindow.open) {
                /* A window that will reopen is pushed to that moment. One
                   that never will - a number we cannot attribute to any
                   country - is held for a day instead, so a corrected list
                   is picked up tomorrow without this scan churning through
                   the same dead numbers on every pass. */
                const heldUntil = contactWindow.nextOpenAt
                    || new Date(now.getTime() + 24 * 60 * 60 * 1000);
                await CampaignNumberModel.updateOne({ _id: lead._id }, {
                    $set: {
                        startExecutionDate: heldUntil,
                        dialerHeldReason: contactWindow.reason,
                        ...released,
                    },
                });
                continue;
            }
            claimedCount += 1;
        }
        if (claimedCount > 0 || activeReservationCount > 0) {
            return null;
        }
        return this.explainEmptyPreviewPool(CampaignNumberModel, campaignObjectId, userData, previewCampaign, now);
    }
    /**
     * Why an agent on duty, inside calling hours, was handed nothing. A few
     * cheap counts over the same pool the reservation query reads, answered in
     * the order a supervisor would ask: is there anything left at all, is
     * consent in the way, is everything due later, is everything with somebody
     * else. One sentence, never a spinner.
     */
    static async explainEmptyPreviewPool(CampaignNumberModel, campaignObjectId, userData, previewCampaign, now) {
        try {
            const open = {
                campaignId: campaignObjectId,
                company_uuid: String(userData?.company_uuid),
                requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
                isDnc: false,
            };
            const openCount = await CampaignNumberModel.countDocuments(open);
            if (openCount === 0) {
                return "Every contact on this campaign has been worked.";
            }
            if (previewCampaign?.require_consent === true) {
                const consented = await CampaignNumberModel.countDocuments({ ...open, "consent.status": "GIVEN" });
                if (consented === 0) {
                    return `${openCount} contact(s) are waiting for consent to be recorded; this campaign only offers contacts with consent on file.`;
                }
            }
            const dueLater = await CampaignNumberModel.countDocuments({ ...open, startExecutionDate: { $gt: now } });
            if (dueLater >= openCount) {
                const next = await CampaignNumberModel.findOne({ ...open, startExecutionDate: { $gt: now } }, { startExecutionDate: 1 })
                    .sort({ startExecutionDate: 1 })
                    .lean();
                const timezone = previewCampaign?.timezone || "UTC";
                const when = next?.startExecutionDate ? moment_1.default.utc(next.startExecutionDate).tz(timezone).format("D MMM, HH:mm") : null;
                return when
                    ? `Every remaining contact is due later; the next one is due at ${when} (${timezone}).`
                    : "Every remaining contact is due later.";
            }
            const heldByOthers = await CampaignNumberModel.countDocuments({
                ...open,
                reservedTo: { $nin: [null, "", String(userData?.user_uuid)] },
                reservationExpiresAt: { $gt: now },
            });
            if (heldByOthers > 0 && heldByOthers + dueLater >= openCount) {
                return `${heldByOthers} contact(s) are with other agents right now.`;
            }
            const myExtension = String(userData?.extension || "").trim();
            const ownedByOthers = await CampaignNumberModel.countDocuments({
                ...open,
                ownerExtension: { $nin: [null, "", myExtension] },
                ...(previewCampaign?.agentOwnedRecords === true ? {} : { requestStatus: "CALLBACK_SCHEDULED" }),
            });
            if (ownedByOthers > 0 && ownedByOthers + heldByOthers + dueLater >= openCount) {
                return `${ownedByOthers} contact(s) belong to other agents.`;
            }
            return "No contact is ready to be offered right now.";
        }
        catch (error) {
            console.warn("[preview] could not explain the empty pool:", error?.message || error);
            return "No contact is ready to be offered right now.";
        }
    }
    static async getReservedCampaignNumbersForUser(requestData, userData, limit, dialerSetting) {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const DncNumberModel = await this.getDncModel();
        const now = new Date();
        const campaignObjectId = new mongoose_1.default.Types.ObjectId(requestData.campaignId);
        await CampaignNumberModel.updateMany({
            campaignId: campaignObjectId,
            reservedTo: { $ne: null },
            /* Expired, or the lead was pushed to a later time after a call or a
               skip while still reserved: either way it is no longer in this
               agent's hands (14 Sep 2026: a retried lead was handed back on
               every poll while due leads waited). */
            $or: [{ reservationExpiresAt: { $lte: now } }, { startExecutionDate: { $gt: now } }],
        }, {
            $set: {
                reservedTo: null,
                reservedAt: null,
                reservationExpiresAt: null,
            },
        });
        const reservedRowsMatch = {
            campaignId: campaignObjectId,
            company_uuid: String(userData?.company_uuid),
            reservedTo: String(userData?.user_uuid),
            reservationExpiresAt: { $gt: now },
        };
        const reservedRows = await this.getNextNonDncReservedCampaignRows(CampaignNumberModel, DncNumberModel, userData?.company_uuid, reservedRowsMatch, limit);
        /* The lead is in this agent's hands right now, so its reservation is
           pushed out on every poll: a long preview, a long call or a slow
           screen must not hand the same person to somebody else while this
           agent is still looking at them (forensics 6.3). $max never shortens
           a hold, so the in-flight lock of a live call survives this. */
        const holdIds = (reservedRows || [])
            .map((row) => row?._id)
            .filter((id) => id && mongoose_1.default.Types.ObjectId.isValid(id));
        if (holdIds.length) {
            await CampaignNumberModel.updateMany({ _id: { $in: holdIds }, reservedTo: String(userData?.user_uuid) }, { $max: { reservationExpiresAt: this.getReservationExpiryDate(dialerSetting) } });
        }
        return reservedRows;
    }
    /** The moment unit for a campaign's default_retry_period_type.
     *
     *  One definition, shared by every path that schedules the next attempt.
     *  It used to be written out twice and the call-completion path had it
     *  hard-coded to minutes, so a campaign set to "retry in 4 hours" retried
     *  in 4 minutes. Keep this the only place the unit is decided.
     */
    /** Turn a disposition id list from the wire into clean 24-hex ids. */
    static normaliseDispositionIdsStatic(value) {
        return normaliseDispositionIds(value);
    }
    /**
     * How long to wait before the next attempt, given how many have been made.
     * The ladder gives a different wait per attempt - entry 0 after the first,
     * entry 1 after the second - and anything past its end, or no ladder at all,
     * uses the campaign's default period. A ladder step that is not a positive
     * number is ignored rather than trusted.
     */
    static retryDelayFor(dialerSetting, attemptsMade, outcome) {
        /* A wait set for this particular outcome wins: a busy line is worth
           trying again soon, a machine is not. Then the per-attempt ladder,
           then the campaign default. */
        const byOutcome = dialerSetting?.retry_by_outcome && typeof dialerSetting.retry_by_outcome === "object"
            ? dialerSetting.retry_by_outcome[String(outcome || "").toUpperCase()]
            : null;
        const byOutcomePeriod = Number(byOutcome?.period);
        if (byOutcome && Number.isFinite(byOutcomePeriod) && byOutcomePeriod > 0) {
            return { period: byOutcomePeriod, unit: this.retryPeriodUnit({ default_retry_period_type: byOutcome.unit }) };
        }
        const ladder = Array.isArray(dialerSetting?.retry_ladder) ? dialerSetting.retry_ladder : [];
        const index = Math.max(0, Math.floor(Number(attemptsMade) || 0) - 1);
        const step = ladder[index];
        const stepPeriod = Number(step?.period);
        if (step && Number.isFinite(stepPeriod) && stepPeriod > 0) {
            return { period: stepPeriod, unit: this.retryPeriodUnit({ default_retry_period_type: step.unit }) };
        }
        const base = Number(dialerSetting?.default_retry_period || 0);
        return {
            period: Number.isFinite(base) && base > 0 ? base : 0,
            unit: this.retryPeriodUnit(dialerSetting),
        };
    }
    static retryPeriodUnit(dialerSetting) {
        const raw = dialerSetting?.default_retry_period_type;
        /* The screen sends the option's value, and older saves sometimes carry
           the whole {label, value} object, so read both shapes. */
        const retryPeriodType = String((typeof raw === "object" && raw !== null ? raw.value : raw) || "min").trim().toLowerCase();
        /* These are the exact values the campaign form sends: min, hr, day.
           This used to test for "hour" and "sec", which the form never sends,
           so EVERY hour-based and day-based campaign silently fell through to
           minutes -- a campaign set to retry in 4 hours retried in 4 minutes,
           and one set to 3 days retried in 3 minutes. Longer spellings are
           accepted too so a direct API caller is not caught by the same trap. */
        if (["day", "days", "d"].includes(retryPeriodType))
            return "days";
        if (["hr", "hrs", "hour", "hours", "h"].includes(retryPeriodType))
            return "hours";
        if (["sec", "secs", "second", "seconds", "s"].includes(retryPeriodType))
            return "seconds";
        return "minutes";
    }
    static getNextStartExecutionDate(dialerSetting, currentStartExecutionDate, attemptsMade = 0) {
        const delay = this.retryDelayFor(dialerSetting, attemptsMade);
        const retryPeriodValue = delay.period;
        const currentDate = currentStartExecutionDate
            ? new Date(currentStartExecutionDate)
            : null;
        const now = new Date();
        const shouldUpdate = !currentDate ||
            Number.isNaN(currentDate.getTime()) ||
            currentDate <= now;
        if (!shouldUpdate) {
            return {
                shouldUpdate,
                nextStartExecutionDate: currentDate,
            };
        }
        const nextStartExecutionDate = (0, moment_1.default)().add(retryPeriodValue, delay.unit);
        return {
            shouldUpdate,
            nextStartExecutionDate: nextStartExecutionDate.toDate(),
        };
    }
    static getDefaultRuntimeAnalytics() {
        return {
            assignedLeads: 0,
            dialedLeads: 0,
            answeredLeads: 0,
            pendingLeads: 0,
            totalCallRescheduled: 0,
            totalCallNotAnswered: 0,
            totalRetries: 0,
            retriedLeads: 0,
            totalDnc: 0,
            answeredPercentage: 0,
            pendingPercentage: 0,
            rescheduledPercentage: 0,
            notAnsweredPercentage: 0,
            retriesPercentage: 0,
            dncPercentage: 0,
        };
    }
    static async enqueueCampaignLeadAssignment(members, campaignId, isNewCampaign, userData) {
        if (!redis_1.isRedisEnabled || !queues_1.Queues.CAMPAIGN_LEAD_ASSIGNMENT) {
            return false;
        }
        await queues_1.Queues.CAMPAIGN_LEAD_ASSIGNMENT.add("process", {
            members,
            campaignId: campaignId.toString(),
            isNewCampaign,
            userData,
        }, jobOptions_1.defaultJobOptions);
        return true;
    }
    static async notifyCampaignLeadAssignmentCompletion(campaignId, userData, success, errorMessage) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const UserSessionModel = mainDB.models.user_session;
            const userSession = await UserSessionModel.findOne({
                userUuid: userData?.user_uuid,
                extension: userData?.extension,
            }).lean();
            const socketIds = Array.isArray(userSession?.socketId)
                ? userSession.socketId
                : userSession?.socketId
                    ? [userSession.socketId]
                    : [];
            if (!socketIds.length) {
                return;
            }
            await NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                socketId: socketIds,
                emitter: this.CAMPAIGN_LEAD_ASSIGNMENT_EMITTER,
                payload: {
                    campaignId,
                    success,
                    message: success
                        ? "Campaign leads uploaded successfully"
                        : "Campaign lead upload failed",
                    error: success ? null : errorMessage || "Lead assignment failed",
                },
            });
        }
        catch (error) {
            console.error("Campaign lead assignment notification failed:", error?.message || error);
        }
    }
    static async getOnlineCompanySocketIds(companyUuid) {
        if (!companyUuid) {
            return [];
        }
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const UserSessionModel = mainDB.models.user_session;
        const userSessions = await UserSessionModel.find({
            companyUuid: String(companyUuid),
            online: true,
        })
            .select("socketId -_id")
            .lean();
        return [...new Set(userSessions.flatMap((session) => Array.isArray(session?.socketId)
                ? session.socketId
                : session?.socketId
                    ? [session.socketId]
                    : []))];
    }
    static async notifyCampaignAnalyticsSyncCompletion(campaignId, userData) {
        try {
            const socketIds = await this.getOnlineCompanySocketIds(userData?.company_uuid);
            if (!socketIds.length) {
                return;
            }
            await NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                socketId: socketIds,
                emitter: this.CAMPAIGN_ANALYTICS_UPDATED_EMITTER,
                payload: {
                    campaignId,
                },
            });
        }
        catch (error) {
            console.error("Campaign analytics sync notification failed:", error?.message || error);
        }
    }
    static buildCampaignAnalyticsSyncJobId(campaignId) {
        return `campaign-analytics-sync-${campaignId}`;
    }
    static buildCampaignDeleteCleanupJobId(campaignId) {
        return `campaign-delete-cleanup-${campaignId}`;
    }
    static async enqueueCampaignAnalyticsSync(campaignId, userData, options) {
        if (!redis_1.isRedisEnabled || !queues_1.Queues.CAMPAIGN_ANALYTICS_SYNC) {
            return false;
        }
        await queues_1.Queues.CAMPAIGN_ANALYTICS_SYNC.add("process", {
            campaignId,
            userData,
            options: {
                refreshDncStatus: options?.refreshDncStatus !== false,
            },
        }, {
            ...jobOptions_1.defaultJobOptions,
            jobId: this.buildCampaignAnalyticsSyncJobId(campaignId),
        });
        return true;
    }
    static async enqueueCampaignDeleteCleanup(campaignId, companyUuid, userData) {
        if (!redis_1.isRedisEnabled || !queues_1.Queues.CAMPAIGN_DELETE_CLEANUP) {
            return false;
        }
        await queues_1.Queues.CAMPAIGN_DELETE_CLEANUP.add("process", {
            campaignId,
            companyUuid,
            userData,
        }, {
            ...jobOptions_1.defaultJobOptions,
            jobId: this.buildCampaignDeleteCleanupJobId(campaignId),
        });
        return true;
    }
    static async reconcileCampaignDncStatus(campaignId, userData) {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const DncNumberModel = await this.getDncModel();
        await this.refreshDncStatusForCampaignNumbers(tenantDB.models.campaign_number, DncNumberModel, userData?.company_uuid, {
            campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
            company_uuid: String(userData?.company_uuid),
        });
    }
    static async queueOrRunCampaignAnalyticsSync(campaignId, userData, options) {
        const queued = await this.enqueueCampaignAnalyticsSync(campaignId, userData, options);
        if (!queued) {
            await this.syncCampaignAnalyticsAndMembers(campaignId, userData, options);
            await this.notifyCampaignAnalyticsSyncCompletion(campaignId, userData);
        }
    }
    static async cleanupDeletedCampaignData(campaignId, companyUuid, userData) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignAnalyticsModel = mainDB.models.campaign_analytics;
        const CampaignMemberAnalyticsModel = mainDB.models.campaign_member_analytics;
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const campaignObjectId = new mongoose_1.Types.ObjectId(String(campaignId));
        const normalizedCompanyUuid = String(companyUuid);
        await CampaignNumberModel.deleteMany({
            campaignId: campaignObjectId,
            company_uuid: normalizedCompanyUuid,
        });
        await CampaignAnalyticsModel.findOneAndDelete({
            campaignId: campaignObjectId,
            company_uuid: normalizedCompanyUuid,
        });
        await CampaignMemberAnalyticsModel.deleteMany({
            campaignId: campaignObjectId,
            company_uuid: normalizedCompanyUuid,
        });
        /* The campaign's queue goes with it (owner rule, 14 Sep 2026). Mirrors
           what the campaign save creates: the queue, agent rows by queue_uuid,
           tiers by extension@domain. */
        const QueueModel = mainDB.models.queues;
        const QueueAgentModel = mainDB.models.Agent;
        const QueueTierModel = mainDB.models.Tier;
        const queues = await QueueModel.find({ campaign_uuid: String(campaignId), company_uuid: normalizedCompanyUuid }, { _id: 1, extension: 1, domain: 1 }).lean();
        for (const queue of queues) {
            const queueName = `${String(queue?.extension ?? "")}@${String(queue?.domain ?? "")}`;
            await QueueAgentModel.deleteMany({ queue_uuid: queue._id });
            if (queue?.extension && queue?.domain) {
                await QueueTierModel.deleteMany({ queue: queueName });
            }
            await QueueModel.deleteOne({ _id: queue._id });
            console.log(`[campaign] deleted queue ${queueName} of campaign ${campaignId}`);
        }
    }
    static async queueOrRunCampaignDeleteCleanup(campaignId, companyUuid, userData) {
        try {
            const queued = await this.enqueueCampaignDeleteCleanup(campaignId, companyUuid, userData);
            if (queued) {
                return true;
            }
        }
        catch (error) {
            console.error("Campaign delete cleanup queue enqueue failed, falling back inline:", error?.message || error);
        }
        await this.cleanupDeletedCampaignData(campaignId, companyUuid, userData);
        return false;
    }
    static async getStoredCampaignRuntimeAnalytics(campaignId, userData) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const CampaignAnalyticsModel = mainDB.models.campaign_analytics;
        const campaign = await CampaignModel.findOne({
            _id: new mongoose_1.default.Types.ObjectId(campaignId),
            company_uuid: String(userData?.company_uuid),
        }).select({ _id: 1 }).lean();
        if (!campaign) {
            throw new HttpException_1.HttpException(422, "Campaign does not exist.");
        }
        const analytics = await CampaignAnalyticsModel.findOne({
            campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
            company_uuid: String(userData?.company_uuid),
        }).lean();
        if (!analytics) {
            return await this.syncCampaignAnalyticsAndMembers(campaignId, userData, { refreshDncStatus: true });
        }
        const analyticsUpdatedAt = analytics?.updatedAt
            ? new Date(analytics.updatedAt)
            : null;
        const analyticsAgeMs = analyticsUpdatedAt?.getTime?.()
            ? Date.now() - analyticsUpdatedAt.getTime()
            : Number.POSITIVE_INFINITY;
        const isAnalyticsFresh = Number.isFinite(analyticsAgeMs) &&
            analyticsAgeMs <= this.ANALYTICS_FRESHNESS_WINDOW_MS;
        if (!isAnalyticsFresh) {
            return await this.syncCampaignAnalyticsAndMembers(campaignId, userData, { refreshDncStatus: true });
        }
        return {
            assignedLeads: analytics?.assignedLeads || 0,
            dialedLeads: analytics?.dialedLeads || 0,
            answeredLeads: analytics?.answeredLeads || 0,
            pendingLeads: analytics?.pendingLeads || 0,
            totalCallRescheduled: analytics?.totalCallRescheduled || 0,
            totalCallNotAnswered: analytics?.totalCallNotAnswered || 0,
            totalCallDuration: analytics?.totalCallDuration || 0,
            totalRetries: analytics?.totalRetries || 0,
            retriedLeads: analytics?.retriedLeads || 0,
            totalDnc: analytics?.totalDnc || 0,
            answeredPercentage: analytics?.answeredPercentage || 0,
            pendingPercentage: analytics?.pendingPercentage || 0,
            rescheduledPercentage: analytics?.rescheduledPercentage || 0,
            notAnsweredPercentage: analytics?.notAnsweredPercentage || 0,
            retriesPercentage: analytics?.retriesPercentage || 0,
            dncPercentage: analytics?.dncPercentage || 0,
        };
    }
    static async validateAssignedLead(requestData, userData) {
        const { campaignId, campaignNumberId } = requestData;
        if (!mongoose_1.default.Types.ObjectId.isValid(campaignId) ||
            !mongoose_1.default.Types.ObjectId.isValid(campaignNumberId)) {
            throw new HttpException_1.HttpException(422, "Invalid campaignId or campaignNumberId");
        }
        const tenantDB = await this.getTenantDBFromUser(userData);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const CampaignModel = mainDB.models.campaign;
        const now = new Date();
        const [campaignDetailResult, leadResult] = await Promise.all([
            CampaignModel.findById(new mongoose_1.default.Types.ObjectId(campaignId), { dialMethod: 1, dialerSetting: 1 }).lean(),
            CampaignNumberModel.findOne({
                _id: new mongoose_1.default.Types.ObjectId(campaignNumberId),
                campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
                company_uuid: String(userData?.company_uuid),
            }, {
                assignedTo: 1,
                reservedTo: 1,
                reservationExpiresAt: 1,
                requestStatus: 1,
                isDnc: 1,
            }).lean(),
        ]);
        const campaignDetail = campaignDetailResult;
        const lead = leadResult;
        if (!campaignDetail) {
            return {
                valid: false,
                code: "CAMPAIGN_NOT_FOUND",
                message: "This campaign is no longer available. Please refresh and try again.",
                shouldRefresh: true,
            };
        }
        if (!lead) {
            return {
                valid: false,
                code: "LEAD_NOT_FOUND",
                message: "This lead is no longer available. Please refresh to get the latest lead.",
                shouldRefresh: true,
            };
        }
        if (lead?.isDnc) {
            return {
                valid: false,
                code: "LEAD_DNC",
                message: "This lead is marked as DNC and cannot be called. Please refresh to continue.",
                shouldRefresh: true,
            };
        }
        const currentUserId = String(userData?.user_uuid || "");
        const assignedTo = String(lead?.assignedTo || "");
        const reservedTo = String(lead?.reservedTo || "");
        const requestStatus = String(lead?.requestStatus || "").toUpperCase();
        const terminalStatuses = new Set([
            "COMPLETED",
            "ATTEMPT_LIMIT_EXHAUSTED",
            "CANCELLED",
            "ERROR",
        ]);
        if (terminalStatuses.has(requestStatus)) {
            return {
                valid: false,
                code: "LEAD_UNAVAILABLE",
                message: "This lead is no longer available for calling. Please refresh to continue.",
                shouldRefresh: true,
            };
        }
        if (assignedTo && assignedTo !== currentUserId) {
            return {
                valid: false,
                code: "LEAD_ASSIGNED_TO_ANOTHER_AGENT",
                message: "This lead has already been assigned to another agent. Please refresh to get the latest lead.",
                shouldRefresh: true,
            };
        }
        const isRealtimeReservationLead = this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod);
        if (isRealtimeReservationLead) {
            if (reservedTo && reservedTo !== currentUserId) {
                return {
                    valid: false,
                    code: "LEAD_RESERVED_TO_ANOTHER_AGENT",
                    message: "This lead is currently reserved by another agent. Please refresh to continue.",
                    shouldRefresh: true,
                };
            }
            /* This is the dial request: take the lock, or push it out if it is
               already ours. A lead whose reservation has lapsed but which
               nobody else holds is taken back here, so pressing Dial again on
               the card re-locks it instead of being refused (forensics 6.3).
               holdLeadForAgent never takes a lead from an agent whose own
               reservation is still live. */
            const held = await this.holdLeadForAgent(CampaignNumberModel, campaignNumberId, currentUserId, this.reservationWindowSeconds(campaignDetail?.dialerSetting));
            if (!held) {
                return {
                    valid: false,
                    code: "LEAD_RESERVATION_EXPIRED",
                    message: "This lead is no longer active on your screen. Please refresh to get the latest lead.",
                    shouldRefresh: true,
                };
            }
        }
        return {
            valid: true,
            code: "LEAD_VALID",
            message: "Lead assignment is valid.",
            shouldRefresh: false,
        };
    }
    static getDefaultMemberRuntimeAnalytics() {
        return {
            assignedLeads: 0,
            dialedLeads: 0,
            answeredLeads: 0,
            pendingLeads: 0,
            totalCallRescheduled: 0,
            totalCallNotAnswered: 0,
            totalRetries: 0,
            retriedLeads: 0,
            totalDnc: 0,
            dialedPercentage: 0,
            answeredPercentage: 0,
            pendingPercentage: 0,
            rescheduledPercentage: 0,
            notAnsweredPercentage: 0,
            retriesPercentage: 0,
            dncPercentage: 0,
        };
    }
    static async computeMemberCampaignRuntimeAnalytics(campaignIds, userData) {
        const validCampaignIds = campaignIds
            .map((campaignId) => String(campaignId))
            .filter((campaignId) => mongoose_1.default.Types.ObjectId.isValid(campaignId))
            .map((campaignId) => new mongoose_1.default.Types.ObjectId(campaignId));
        if (!validCampaignIds.length) {
            return new Map();
        }
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const companyId = String(userData.company_uuid);
        const userId = String(userData.user_uuid);
        const memberAnalytics = await CampaignNumberModel.aggregate([
            {
                $match: {
                    campaignId: { $in: validCampaignIds },
                    company_uuid: companyId,
                    assignedTo: userId,
                },
            },
            {
                $group: {
                    _id: {
                        campaignId: "$campaignId",
                        contactId: "$contactId",
                    },
                    totalCallAttempts: { $max: { $ifNull: ["$totalCallAttempts", 0] } },
                    isAnswered: {
                        $max: {
                            $cond: [(0, LeadOutcome_1.answeredLeadExpr)(), 1, 0],
                        },
                    },
                    isRescheduled: {
                        $max: {
                            $cond: [{ $eq: ["$requestStatus", "CALLBACK_SCHEDULED"] }, 1, 0],
                        },
                    },
                    isDnc: {
                        $max: {
                            $cond: [{ $eq: ["$isDnc", true] }, 1, 0],
                        },
                    },
                    isPending: {
                        $max: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: [{ $ifNull: ["$totalCallAttempts", 0] }, 0] },
                                        { $eq: ["$isDnc", false] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
            {
                $addFields: {
                    isDialed: {
                        $cond: [{ $gt: ["$totalCallAttempts", 0] }, 1, 0],
                    },
                    retriedLead: {
                        $cond: [{ $gt: ["$totalCallAttempts", 1] }, 1, 0],
                    },
                    retryAttempts: {
                        $cond: [
                            { $gt: ["$totalCallAttempts", 1] },
                            { $subtract: ["$totalCallAttempts", 1] },
                            0,
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: "$_id.campaignId",
                    assignedLeads: { $sum: 1 },
                    dialedLeads: { $sum: "$isDialed" },
                    answeredLeads: { $sum: "$isAnswered" },
                    pendingLeads: { $sum: "$isPending" },
                    totalCallRescheduled: { $sum: "$isRescheduled" },
                    totalDnc: { $sum: "$isDnc" },
                    totalRetries: { $sum: "$retryAttempts" },
                    retriedLeads: { $sum: "$retriedLead" },
                },
            },
            {
                $addFields: {
                    totalCallNotAnswered: {
                        $max: [
                            {
                                $subtract: [
                                    "$assignedLeads",
                                    { $add: ["$answeredLeads", "$pendingLeads", "$totalDnc"] },
                                ],
                            },
                            0,
                        ],
                    },
                    dialedPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$dialedLeads", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    answeredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$answeredLeads", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    pendingPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$pendingLeads", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    rescheduledPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$totalCallRescheduled", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    notAnsweredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$totalCallNotAnswered", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    retriesPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$retriedLeads", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                    dncPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            { $round: [{ $multiply: [{ $divide: ["$totalDnc", "$assignedLeads"] }, 100] }, 2] },
                            0,
                        ],
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    campaignId: "$_id",
                    assignedLeads: 1,
                    dialedLeads: 1,
                    answeredLeads: 1,
                    pendingLeads: 1,
                    totalCallRescheduled: 1,
                    totalCallNotAnswered: 1,
                    totalRetries: 1,
                    retriedLeads: 1,
                    totalDnc: 1,
                    dialedPercentage: 1,
                    answeredPercentage: 1,
                    pendingPercentage: 1,
                    rescheduledPercentage: 1,
                    notAnsweredPercentage: 1,
                    retriesPercentage: 1,
                    dncPercentage: 1,
                },
            },
        ]);
        return new Map(memberAnalytics.map((item) => [
            item.campaignId.toString(),
            {
                assignedLeads: item.assignedLeads || 0,
                dialedLeads: item.dialedLeads || 0,
                answeredLeads: item.answeredLeads || 0,
                pendingLeads: item.pendingLeads || 0,
                totalCallRescheduled: item.totalCallRescheduled || 0,
                totalCallNotAnswered: item.totalCallNotAnswered || 0,
                totalRetries: item.totalRetries || 0,
                retriedLeads: item.retriedLeads || 0,
                totalDnc: item.totalDnc || 0,
                dialedPercentage: item.dialedPercentage || 0,
                answeredPercentage: item.answeredPercentage || 0,
                pendingPercentage: item.pendingPercentage || 0,
                rescheduledPercentage: item.rescheduledPercentage || 0,
                notAnsweredPercentage: item.notAnsweredPercentage || 0,
                retriesPercentage: item.retriesPercentage || 0,
                dncPercentage: item.dncPercentage || 0,
            },
        ]));
    }
    static async computeCampaignRuntimeAnalytics(campaignId, userData) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const campaignObjectId = new mongoose_1.default.Types.ObjectId(campaignId);
        const companyId = String(userData.company_uuid);
        const campaignExists = await CampaignModel.findOne({
            _id: campaignObjectId,
            company_uuid: companyId,
        }, { _id: 1, dialMethod: 1, company_uuid: 1, members: 1 }).lean();
        if (!campaignExists) {
            throw new HttpException_1.HttpException(404, "Campaign does not exist.");
        }
        const [analytics] = await CampaignNumberModel.aggregate([
            {
                $match: {
                    campaignId: campaignObjectId,
                    company_uuid: companyId,
                },
            },
            {
                $group: {
                    _id: "$contactId",
                    totalCallAttempts: { $max: { $ifNull: ["$totalCallAttempts", 0] } },
                    isAnswered: {
                        $max: {
                            $cond: [(0, LeadOutcome_1.answeredLeadExpr)(), 1, 0],
                        },
                    },
                    isRescheduled: {
                        $max: {
                            $cond: [{ $eq: ["$requestStatus", "CALLBACK_SCHEDULED"] }, 1, 0],
                        },
                    },
                    isDnc: {
                        $max: {
                            $cond: [{ $eq: ["$isDnc", true] }, 1, 0],
                        },
                    },
                    isPending: {
                        $max: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: [{ $ifNull: ["$totalCallAttempts", 0] }, 0] },
                                        { $eq: ["$isDnc", false] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
            {
                $addFields: {
                    isDialed: {
                        $cond: [{ $gt: ["$totalCallAttempts", 0] }, 1, 0],
                    },
                    retriedLead: {
                        $cond: [{ $gt: ["$totalCallAttempts", 1] }, 1, 0],
                    },
                    retryAttempts: {
                        $cond: [
                            { $gt: ["$totalCallAttempts", 1] },
                            { $subtract: ["$totalCallAttempts", 1] },
                            0,
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: null,
                    assignedLeads: { $sum: 1 },
                    dialedLeads: { $sum: "$isDialed" },
                    answeredLeads: { $sum: "$isAnswered" },
                    pendingLeads: { $sum: "$isPending" },
                    totalCallRescheduled: { $sum: "$isRescheduled" },
                    totalDnc: { $sum: "$isDnc" },
                    totalRetries: { $sum: "$retryAttempts" },
                    retriedLeads: { $sum: "$retriedLead" },
                },
            },
            {
                $addFields: {
                    totalCallNotAnswered: {
                        $max: [
                            {
                                $subtract: [
                                    "$assignedLeads",
                                    { $add: ["$answeredLeads", "$pendingLeads", "$totalDnc"] },
                                ],
                            },
                            0,
                        ],
                    },
                },
            },
            {
                $addFields: {
                    answeredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$answeredLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    pendingPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$pendingLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    rescheduledPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            {
                                                $divide: ["$totalCallRescheduled", "$assignedLeads"],
                                            },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    notAnsweredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            {
                                                $divide: ["$totalCallNotAnswered", "$assignedLeads"],
                                            },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    retriesPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$retriedLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    dncPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$totalDnc", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    assignedLeads: 1,
                    dialedLeads: 1,
                    answeredLeads: 1,
                    pendingLeads: 1,
                    totalCallRescheduled: 1,
                    totalCallNotAnswered: 1,
                    totalRetries: 1,
                    retriedLeads: 1,
                    totalDnc: 1,
                    answeredPercentage: 1,
                    pendingPercentage: 1,
                    rescheduledPercentage: 1,
                    notAnsweredPercentage: 1,
                    retriesPercentage: 1,
                    dncPercentage: 1,
                },
            },
        ]);
        return {
            analytics: analytics || this.getDefaultRuntimeAnalytics(),
            campaign: campaignExists,
        };
    }
    static async syncCampaignAnalyticsModel(campaignId, userData) {
        const { analytics, campaign } = await this.computeCampaignRuntimeAnalytics(campaignId, userData);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignAnalyticsModel = mainDB.models.campaign_analytics;
        await CampaignAnalyticsModel.updateOne({
            campaignId: campaign._id,
            company_uuid: campaign.company_uuid,
        }, {
            $set: {
                type: campaign.dialMethod,
                assignedLeads: analytics.assignedLeads,
                dialedLeads: analytics.dialedLeads,
                answeredLeads: analytics.answeredLeads,
                pendingLeads: analytics.pendingLeads,
                totalCallRescheduled: analytics.totalCallRescheduled,
                totalCallNotAnswered: analytics.totalCallNotAnswered,
                totalCallDuration: 0,
                totalRetries: analytics.totalRetries,
                retriedLeads: analytics.retriedLeads,
                totalDnc: analytics.totalDnc,
                answeredPercentage: analytics.answeredPercentage,
                pendingPercentage: analytics.pendingPercentage,
                rescheduledPercentage: analytics.rescheduledPercentage,
                notAnsweredPercentage: analytics.notAnsweredPercentage,
                retriesPercentage: analytics.retriesPercentage,
                dncPercentage: analytics.dncPercentage,
            },
        }, { upsert: true });
        return analytics;
    }
    static async syncCampaignMemberAnalyticsModel(campaignId, userData) {
        const { campaign } = await this.computeCampaignRuntimeAnalytics(campaignId, userData);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignMemberAnalyticsModel = mainDB.models.campaign_member_analytics;
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const campaignObjectId = new mongoose_1.default.Types.ObjectId(campaignId);
        const companyId = String(userData.company_uuid);
        const memberIds = Array.isArray(campaign?.members)
            ? campaign.members
                .map((member) => typeof member === "string" ? member : member?.user_uuid)
                .map((memberId) => memberId?.toString?.().trim())
                .filter((memberId) => Boolean(memberId))
            : [];
        const memberAnalytics = await CampaignNumberModel.aggregate([
            {
                $match: {
                    campaignId: campaignObjectId,
                    company_uuid: companyId,
                    assignedTo: { $ne: null },
                },
            },
            {
                $group: {
                    _id: {
                        user_uuid: "$assignedTo",
                        contactId: "$contactId",
                    },
                    totalCallAttempts: { $max: { $ifNull: ["$totalCallAttempts", 0] } },
                    isAnswered: {
                        $max: {
                            $cond: [(0, LeadOutcome_1.answeredLeadExpr)(), 1, 0],
                        },
                    },
                    isRescheduled: {
                        $max: {
                            $cond: [{ $eq: ["$requestStatus", "CALLBACK_SCHEDULED"] }, 1, 0],
                        },
                    },
                    isDnc: {
                        $max: {
                            $cond: [{ $eq: ["$isDnc", true] }, 1, 0],
                        },
                    },
                    isPending: {
                        $max: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: [{ $ifNull: ["$totalCallAttempts", 0] }, 0] },
                                        { $eq: ["$isDnc", false] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
            {
                $addFields: {
                    isDialed: {
                        $cond: [{ $gt: ["$totalCallAttempts", 0] }, 1, 0],
                    },
                    retriedLead: {
                        $cond: [{ $gt: ["$totalCallAttempts", 1] }, 1, 0],
                    },
                    retryAttempts: {
                        $cond: [
                            { $gt: ["$totalCallAttempts", 1] },
                            { $subtract: ["$totalCallAttempts", 1] },
                            0,
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: "$_id.user_uuid",
                    assignedLeads: { $sum: 1 },
                    dialedLeads: { $sum: "$isDialed" },
                    answeredLeads: { $sum: "$isAnswered" },
                    pendingLeads: { $sum: "$isPending" },
                    totalCallRescheduled: { $sum: "$isRescheduled" },
                    totalDnc: { $sum: "$isDnc" },
                    totalRetries: { $sum: "$retryAttempts" },
                    retriedLeads: { $sum: "$retriedLead" },
                },
            },
            {
                $addFields: {
                    totalCallNotAnswered: {
                        $max: [
                            {
                                $subtract: [
                                    "$assignedLeads",
                                    { $add: ["$answeredLeads", "$pendingLeads", "$totalDnc"] },
                                ],
                            },
                            0,
                        ],
                    },
                    dialedPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$dialedLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    answeredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$answeredLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    pendingPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$pendingLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    rescheduledPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            {
                                                $divide: ["$totalCallRescheduled", "$assignedLeads"],
                                            },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    notAnsweredPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            {
                                                $divide: ["$totalCallNotAnswered", "$assignedLeads"],
                                            },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    retriesPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$retriedLeads", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                    dncPercentage: {
                        $cond: [
                            { $gt: ["$assignedLeads", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            { $divide: ["$totalDnc", "$assignedLeads"] },
                                            100,
                                        ],
                                    },
                                    2,
                                ],
                            },
                            0,
                        ],
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    user_uuid: "$_id",
                    assignedLeads: 1,
                    dialedLeads: 1,
                    answeredLeads: 1,
                    pendingLeads: 1,
                    totalCallRescheduled: 1,
                    totalCallNotAnswered: 1,
                    totalCallDuration: { $literal: 0 },
                    totalRetries: 1,
                    retriedLeads: 1,
                    totalDnc: 1,
                    dialedPercentage: 1,
                    answeredPercentage: 1,
                    pendingPercentage: 1,
                    rescheduledPercentage: 1,
                    notAnsweredPercentage: 1,
                    retriesPercentage: 1,
                    dncPercentage: 1,
                },
            },
        ]);
        const analyticsMap = new Map(memberAnalytics.map((item) => [item.user_uuid?.toString(), item]));
        const activeReservations = this.isRealtimeReservationDialMethod(campaign?.dialMethod)
            ? await CampaignNumberModel.aggregate([
                {
                    $match: {
                        campaignId: campaignObjectId,
                        company_uuid: companyId,
                        reservedTo: { $ne: null },
                        reservationExpiresAt: { $gt: new Date() },
                    },
                },
                {
                    $group: {
                        _id: "$reservedTo",
                        assignedLeads: { $sum: 1 },
                    },
                },
            ])
            : [];
        const reservationCountMap = new Map(activeReservations.map((item) => [
            String(item?._id),
            Number(item?.assignedLeads || 0),
        ]));
        /* The member's own calls, from the call log: a call is the member's when
           it was bridged to their user or their extension. A lead the engine
           dialled is assigned to nobody, so the lead-based figures above cannot
           see it; these can. */
        const callFigures = await this.memberCallFigures(tenantDB, campaignObjectId, campaign?.members, memberIds);
        const bulkOps = memberIds.map((memberId) => {
            const item = analyticsMap.get(memberId);
            const figures = callFigures.get(memberId);
            const assignedLeads = this.isRealtimeReservationDialMethod(campaign?.dialMethod)
                ? reservationCountMap.get(memberId) || 0
                : item?.assignedLeads || 0;
            return {
                updateOne: {
                    filter: {
                        campaignId: campaignObjectId,
                        company_uuid: companyId,
                        user_uuid: String(memberId),
                    },
                    update: {
                        $set: {
                            type: campaign.dialMethod,
                            assignedLeads,
                            dialedLeads: item?.dialedLeads || 0,
                            answeredLeads: item?.answeredLeads || 0,
                            pendingLeads: item?.pendingLeads || 0,
                            totalCallRescheduled: item?.totalCallRescheduled || 0,
                            totalCallNotAnswered: item?.totalCallNotAnswered || 0,
                            totalCallDuration: figures?.talkTimeSec || 0,
                            callsHandled: figures?.callsHandled || 0,
                            callsAnswered: figures?.callsAnswered || 0,
                            talkTimeSec: figures?.talkTimeSec || 0,
                            totalRetries: item?.totalRetries || 0,
                            retriedLeads: item?.retriedLeads || 0,
                            totalDnc: item?.totalDnc || 0,
                            dialedPercentage: item?.dialedPercentage || 0,
                            answeredPercentage: item?.answeredPercentage || 0,
                            pendingPercentage: item?.pendingPercentage || 0,
                            rescheduledPercentage: item?.rescheduledPercentage || 0,
                            notAnsweredPercentage: item?.notAnsweredPercentage || 0,
                            retriesPercentage: item?.retriesPercentage || 0,
                            dncPercentage: item?.dncPercentage || 0,
                        },
                    },
                    upsert: true,
                },
            };
        });
        if (bulkOps.length) {
            await CampaignMemberAnalyticsModel.bulkWrite(bulkOps);
        }
        await CampaignMemberAnalyticsModel.deleteMany({
            campaignId: campaignObjectId,
            company_uuid: companyId,
            user_uuid: {
                $nin: memberIds,
            },
        });
    }
    /**
     * Calls, answered calls and talk time per member on one campaign, read from
     * campaign_call_logs by the agent each call was bridged to (their user id
     * on the row's agent, else their extension). One rule for "answered":
     * helpers/LeadOutcome.
     */
    static async memberCallFigures(tenantDB, campaignObjectId, members, memberIds) {
        const figures = new Map();
        const CampaignCallLogModel = tenantDB?.models?.campaign_call_logs;
        if (!CampaignCallLogModel || !memberIds.length) {
            return figures;
        }
        const memberByExtension = new Map();
        for (const member of Array.isArray(members) ? members : []) {
            const memberId = String((typeof member === "string" ? member : member?.user_uuid) || "").trim();
            const extension = String(member?.extension || "").trim();
            if (memberId && extension) {
                memberByExtension.set(extension, memberId);
            }
        }
        const rows = await CampaignCallLogModel.aggregate([
            { $match: { campaignId: String(campaignObjectId) } },
            {
                $project: {
                    userUuid: { $ifNull: [{ $arrayElemAt: ["$agent.user_uuid", 0] }, ""] },
                    extension: { $ifNull: ["$extension", ""] },
                    answered: { $cond: [(0, LeadOutcome_1.answeredCallLogExpr)(), 1, 0] },
                    billsec: { $ifNull: ["$billsec", 0] },
                },
            },
            { $match: { $or: [{ userUuid: { $in: memberIds } }, { extension: { $in: Array.from(memberByExtension.keys()) } }] } },
            {
                $group: {
                    _id: { userUuid: "$userUuid", extension: "$extension" },
                    callsHandled: { $sum: 1 },
                    callsAnswered: { $sum: "$answered" },
                    talkTimeSec: { $sum: { $cond: [{ $eq: ["$answered", 1] }, "$billsec", 0] } },
                },
            },
        ]);
        for (const row of rows) {
            const byUser = String(row?._id?.userUuid || "").trim();
            const memberId = memberIds.includes(byUser) ? byUser : memberByExtension.get(String(row?._id?.extension || "").trim()) || "";
            if (!memberId) {
                continue;
            }
            const current = figures.get(memberId) || { callsHandled: 0, callsAnswered: 0, talkTimeSec: 0 };
            current.callsHandled += Number(row?.callsHandled) || 0;
            current.callsAnswered += Number(row?.callsAnswered) || 0;
            current.talkTimeSec += Number(row?.talkTimeSec) || 0;
            figures.set(memberId, current);
        }
        return figures;
    }
    static async syncCampaignAnalyticsAndMembers(campaignId, userData, options) {
        const shouldRefreshDncStatus = options?.refreshDncStatus !== false;
        if (shouldRefreshDncStatus) {
            await this.reconcileCampaignDncStatus(campaignId, userData);
        }
        const analytics = await this.syncCampaignAnalyticsModel(campaignId, userData);
        await this.syncCampaignMemberAnalyticsModel(campaignId, userData);
        return analytics;
    }
    static buildDncCompanyScope(companyUuid) {
        const companyScope = [{ company_uuid: null }];
        if (!companyUuid) {
            return companyScope;
        }
        companyScope.push({ company_uuid: String(companyUuid) });
        return companyScope;
    }
    static async isNumberInDnc(DncNumberModel, phone, companyUuid) {
        const normalizedPhone = await CommonHelper_1.default.normalizePhone(phone || "");
        if (!normalizedPhone) {
            return false;
        }
        const separatorTolerantSuffix = normalizedPhone.split("").join("\\D*");
        const dncEntry = await DncNumberModel.findOne({
            phone: { $regex: new RegExp(`${separatorTolerantSuffix}$`) },
            $or: this.buildDncCompanyScope(companyUuid),
            $and: [{ $or: [{ expires_at: null }, { expires_at: { $exists: false } }, { expires_at: { $gt: new Date() } }] }],
        }).lean();
        return Boolean(dncEntry);
    }
    static async getScopedDncNormalizedPhoneSet(DncNumberModel, companyUuid) {
        const dncEntries = await DncNumberModel.find({
            $or: this.buildDncCompanyScope(companyUuid),
        }, {
            phone: 1,
        }).lean();
        const normalizedPhoneSet = new Set();
        for (const entry of dncEntries) {
            const normalizedPhone = CommonHelper_1.default.normalizePhoneForDuplicateCheck(entry?.phone || "");
            if (normalizedPhone) {
                normalizedPhoneSet.add(normalizedPhone);
            }
        }
        return normalizedPhoneSet;
    }
    static async getNextNonDncAssignedCampaignRows(CampaignNumberModel, DncNumberModel, companyUuid, assignmentMatch, assignmentSortObj, page, limit) {
        const rows = [];
        const batchSize = Math.max(limit * 10, 20);
        const validOffset = Math.max((page - 1) * limit, 0);
        let scannedCount = 0;
        let validRowCount = 0;
        while (true) {
            const candidateBatch = await CampaignNumberModel.aggregate([
                {
                    $match: assignmentMatch,
                },
                {
                    $addFields: {
                        startExecutionDateNullFirst: {
                            $cond: [{ $eq: ["$startExecutionDate", null] }, 0, 1],
                        },
                    },
                },
                { $sort: assignmentSortObj },
                { $skip: scannedCount },
                { $limit: batchSize },
                { $project: { startExecutionDateNullFirst: 0 } },
            ]);
            if (!candidateBatch.length) {
                break;
            }
            for (const candidateRow of candidateBatch) {
                const isDnc = await this.isNumberInDnc(DncNumberModel, candidateRow?.contactNumber, companyUuid);
                if (isDnc) {
                    await CampaignNumberModel.updateOne({ _id: candidateRow?._id }, { $set: { isDnc: true } });
                    continue;
                }
                if (validRowCount >= validOffset && rows.length < limit) {
                    rows.push(candidateRow);
                }
                validRowCount += 1;
            }
            scannedCount += candidateBatch.length;
            if (candidateBatch.length < batchSize) {
                break;
            }
        }
        return {
            rows,
            total: validRowCount,
        };
    }
    static async getNextNonDncReservedCampaignRows(CampaignNumberModel, DncNumberModel, companyUuid, reservedRowsMatch, limit) {
        const rows = [];
        const batchSize = Math.max(limit * 10, 20);
        let scannedCount = 0;
        while (rows.length < limit) {
            const candidateBatch = await CampaignNumberModel.find(reservedRowsMatch)
                .sort({ reservedAt: 1, _id: 1 })
                .skip(scannedCount)
                .limit(batchSize)
                .lean();
            if (!candidateBatch.length) {
                break;
            }
            for (const candidateRow of candidateBatch) {
                const isDnc = await this.isNumberInDnc(DncNumberModel, candidateRow?.contactNumber, companyUuid);
                if (isDnc) {
                    await CampaignNumberModel.updateOne({ _id: candidateRow?._id }, {
                        $set: {
                            isDnc: true,
                            reservedTo: null,
                            reservedAt: null,
                            reservationExpiresAt: null,
                        },
                    });
                    continue;
                }
                rows.push(candidateRow);
                if (rows.length >= limit) {
                    break;
                }
            }
            scannedCount += candidateBatch.length;
            if (candidateBatch.length < batchSize) {
                break;
            }
        }
        return rows;
    }
    static async refreshDncStatusForCampaignNumbers(CampaignNumberModel, DncNumberModel, companyUuid, matchFilter) {
        const assignedNumbers = await CampaignNumberModel.find(matchFilter, {
            _id: 1,
            contactNumber: 1,
        }).lean();
        const dncNormalizedPhoneSet = await this.getScopedDncNormalizedPhoneSet(DncNumberModel, companyUuid);
        const dncCampaignNumberIds = [];
        const nonDncCampaignNumberIds = [];
        let assignmentIndex = 0;
        for (const assignment of assignedNumbers) {
            assignmentIndex += 1;
            const normalizedAssignmentPhone = CommonHelper_1.default.normalizePhoneForDuplicateCheck(assignment?.contactNumber || "");
            const isDnc = normalizedAssignmentPhone &&
                dncNormalizedPhoneSet.has(normalizedAssignmentPhone);
            const assignmentId = assignment?._id?.toString?.();
            if (assignmentId && mongoose_1.default.Types.ObjectId.isValid(assignmentId)) {
                const normalizedAssignmentId = new mongoose_1.default.Types.ObjectId(assignmentId);
                if (isDnc) {
                    dncCampaignNumberIds.push(normalizedAssignmentId);
                }
                else {
                    nonDncCampaignNumberIds.push(normalizedAssignmentId);
                }
            }
        }
        if (dncCampaignNumberIds.length) {
            await CampaignNumberModel.updateMany({ _id: { $in: dncCampaignNumberIds } }, { $set: { isDnc: true } });
        }
        if (nonDncCampaignNumberIds.length) {
            await CampaignNumberModel.updateMany({ _id: { $in: nonDncCampaignNumberIds } }, { $set: { isDnc: false } });
        }
        return dncCampaignNumberIds;
    }
    static async campaignList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const filterDateFrom = String(requestData?.filter_date?.from || "").trim();
            const filterDateTo = String(requestData?.filter_date?.to || "").trim();
            const filterTimezone = String(requestData?.timezone || "").trim();
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc ? -1 : 1;
            const skip = (page - 1) * limit;
            const andConditions = [];
            // 1. Precise Match Stage
            const matchStage = {
                company_uuid: String(userData?.company_uuid),
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { name: { $regex: search, $options: "i" } },
                    { dialMethod: { $regex: search, $options: "i" } },
                    { campaignStatus: { $regex: search, $options: "i" } },
                ];
            }
            // filter
            for (let filter of filters) {
                if (filter.key === "dialMethod") {
                    matchStage["dialMethod"] = { $regex: filter.value, $options: "i" };
                }
                if (filter.key === "campaignStatus") {
                    matchStage["campaignStatus"] = {
                        $regex: filter.value,
                        $options: "i",
                    };
                }
                if (filter.key === "createdById") {
                    matchStage["createdById"] = String(filter.value);
                }
                if (filter.key === "createdByName") {
                    matchStage["createdByName"] = { $regex: String(filter.value), $options: "i" };
                }
            }
            if (filterDateFrom || filterDateTo || filterTimezone) {
                const rangeStart = moment_1.default.tz(filterDateFrom, filterTimezone);
                const rangeEnd = moment_1.default.tz(filterDateTo, filterTimezone);
                if (!filterDateFrom ||
                    !filterDateTo ||
                    !filterTimezone ||
                    !moment_1.default.tz.zone(filterTimezone) ||
                    !rangeStart.isValid() ||
                    !rangeEnd.isValid()) {
                    throw new HttpException_1.HttpException(422, "filter_date and timezone should contain valid from, to and timezone values.");
                }
                if (rangeStart.isAfter(rangeEnd)) {
                    throw new HttpException_1.HttpException(422, "filter_date.from cannot be later than filter_date.to.");
                }
                andConditions.push({
                    startDate: { $lte: rangeEnd.clone().endOf("day").toDate() },
                });
                andConditions.push({
                    $or: [
                        { endDate: null },
                        { endDate: { $gte: rangeStart.clone().startOf("day").toDate() } },
                    ],
                });
            }
            if (andConditions.length) {
                matchStage.$and = [...(Array.isArray(matchStage.$and) ? matchStage.$and : []), ...andConditions];
            }
            const pipeline = [
                { $match: matchStage },
                { $sort: { [sortKey]: sortOrder } },
                { $skip: skip },
                { $limit: limit },
                {
                    $lookup: {
                        from: "campaign_analytics",
                        localField: "_id",
                        foreignField: "campaignId",
                        as: "campaignAnalytics",
                    },
                },
                {
                    $addFields: {
                        campaignAnalytics: { $arrayElemAt: ["$campaignAnalytics", 0] },
                        campaignAnalyticsStatus: {
                            $cond: [
                                { $gt: [{ $size: "$campaignAnalytics" }, 0] },
                                "READY",
                                "PENDING",
                            ],
                        },
                    },
                },
                {
                    $project: {
                        _id: 1,
                        name: 1,
                        queue: 1,
                        campaignType: 1,
                        campaignStatus: 1,
                        siteId: 1,
                        createdById: 1,
                        createdByName: 1,
                        members: 1,
                        timezone: 1,
                        script: 1,
                        groupId: 1,
                        callerId: 1,
                        startDate: 1,
                        endDate: 1,
                        dialMethod: 1,
                        settings: 1,
                        createdAt: 1,
                        campaignAnalyticsStatus: 1,
                        "campaignAnalytics.assignedLeads": 1,
                        "campaignAnalytics.dialedLeads": 1,
                        "campaignAnalytics.answeredLeads": 1,
                        "campaignAnalytics.pendingLeads": 1,
                        "campaignAnalytics.totalCallRescheduled": 1,
                        "campaignAnalytics.totalCallNotAnswered": 1,
                        "campaignAnalytics.totalRetries": 1,
                        "campaignAnalytics.retriedLeads": 1,
                        "campaignAnalytics.totalDnc": 1,
                        "campaignAnalytics.answeredPercentage": 1,
                        "campaignAnalytics.pendingPercentage": 1,
                        "campaignAnalytics.rescheduledPercentage": 1,
                        "campaignAnalytics.notAnsweredPercentage": 1,
                        "campaignAnalytics.retriesPercentage": 1,
                        "campaignAnalytics.dncPercentage": 1,
                    },
                },
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const CampaignAnalyticsModel = mainDB.models.campaign_analytics;
            const [rows, total] = await Promise.all([
                CampaignModel.aggregate(pipeline),
                CampaignModel.countDocuments(matchStage),
            ]);
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async campaignGlobalSearch(requestData, userData) {
        try {
            const limit = Number(requestData?.limit) || 2;
            const searchText = requestData?.searchText?.toString().trim() || "";
            const matchStage = {
                company_uuid: new mongoose_1.default.Types.ObjectId(userData.company_uuid),
            };
            if (searchText) {
                const search = this.escapeRegex(searchText);
                matchStage.$or = [
                    { name: { $regex: search, $options: "i" } },
                    { campaignStatus: { $regex: search, $options: "i" } },
                    { campaignType: { $regex: search, $options: "i" } },
                    { createdByName: { $regex: search, $options: "i" } },
                    { dialMethod: { $regex: search, $options: "i" } },
                ];
            }
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const rows = await CampaignModel.find(matchStage)
                .sort({ createdAt: -1 })
                .limit(limit)
                .select({
                _id: 1,
                name: 1,
                campaignStatus: 1,
                campaignType: 1,
                createdByName: 1,
                members: 1,
                dialMethod: 1,
                dialerSetting: 1,
            })
                .lean();
            return { rows };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, error.message);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async campaignUpsert(requestData, userData) {
        try {
            const { campaignId, campaignType, name, siteId, timezone, startDate, endDate, contactId, groupId, members, rotateCallerId, allowSkipping, agentScripting, dialMethod, callerId, agentDisposition, script, description, dialerSetting, settings, country, require_consent, declineDispositions, agentOwnedRecords, } = requestData;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const tenantDB = await this.getTenantDBFromUser(userData);
            /* The lead collection is registered on the tenant connection as
               campaign_number; "campaign" only exists on the main connection.
               With the wrong name this was undefined, so the rollback that runs
               when lead assignment fails crashed on .deleteMany, hid the real
               error behind "reading 'deleteMany'", and left the half-made
               campaign in place instead of removing it. */
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const ContactModel = tenantDB.models.contact;
            const CampaignModel = mainDB.models.campaign;
            const CampaignAnalyticsModel = mainDB.models.campaign_analytics;
            const CampaignMemberAnalyticsModel = mainDB.models.campaign_member_analytics;
            const QueueModel = mainDB.models.queues;
            const QueueAgentModel = mainDB.models.Agent;
            const QueueTierModel = mainDB.models.Tier;
            const { company_uuid } = userData;
            let queueUuid;
            let queue_extension;
            let queue_name;
            let domain = userData?.domain;
            const campaignMembers = members;
            let extension = await CommonHelper_1.default.generateRandomExtension(userData?.company_uuid, campaignId);
            /* The campaign's queue is what rings the agents, so the dialer's
               own timings go onto it. Before this the queue carried none, and
               the switch fell back to its script defaults: no per-agent ring
               timeout at all, and an answered customer held for 60 s before
               being told no agent was free. */
            const agentRingSeconds = Math.min(120, Math.max(5, Number(dialerSetting?.ringing_agent_time) || 30));
            const abandonSeconds = Math.min(60, Math.max(1, Number(dialerSetting?.compliance_abandon_seconds) || 2));
            /* Only a campaign the SERVER dials gets the dialer's timings on its
               queue: there the customer answered our call, so a two-second wait
               for a free agent is the rule. An inbound line or a preview campaign
               is a queue the customer chose to call, and keeps the queue's own
               wait settings rather than being cut off after two seconds. */
            const serverDialsThisQueue = ["PROGRESSIVE", "PREDICTIVE"].includes(String(dialMethod || "").toUpperCase());
            const queueSettingsBase = !serverDialsThisQueue ? (settings && typeof settings === "object" ? settings : {}) : {
                ...(settings && typeof settings === "object" ? settings : {}),
                member_ring_timeout: agentRingSeconds,
                no_agent_timeout: abandonSeconds,
                ring_strategy: {
                    ...(settings?.ring_strategy && typeof settings.ring_strategy === "object" ? settings.ring_strategy : {}),
                    max_wait_time: {
                        ...(settings?.ring_strategy?.max_wait_time || {}),
                        /* Total time an answered customer may wait: one full ring of
                           an agent plus the abandon allowance, and no longer. */
                        queue_timeout: String(agentRingSeconds + abandonSeconds + 3),
                    },
                },
            };
            /* The campaign's queue mirrors the campaign's skill routing (the
               team rows), so the queue's agent service evaluates them with no
               change of its own. A save without the block leaves the queue's
               routing as it was. Written on both the create and the update. */
            const queueSettings = (0, SkillRouting_1.withCampaignRouting)(queueSettingsBase, settings?.routing);
            if (this.usesCampaignQueue(dialMethod)) {
                if (!Array.isArray(campaignMembers)) {
                    throw new HttpException_1.HttpException(422, "members must be an array for predictive campaign.");
                }
                const memberWithoutExtension = campaignMembers.find((member) => !member?.extension);
                if (memberWithoutExtension) {
                    throw new HttpException_1.HttpException(422, "Each predictive campaign member must have an extension.");
                }
                let queue;
                if (campaignId) {
                    // Update existing queue
                    await QueueModel.updateOne({ campaign_uuid: String(campaignId) }, {
                        $set: {
                            name: name,
                            members: campaignMembers,
                            agentDisposition: agentDisposition,
                            settings: queueSettings,
                            domain: domain,
                        },
                    });
                    queue = await QueueModel.findOne({
                        campaign_uuid: String(campaignId),
                    });
                }
                else {
                    // Create new queue
                    queue = await QueueModel.create({
                        user_uuid: userData?.user_uuid,
                        company_uuid: userData?.company_uuid,
                        type: 'CAMPAIGN',
                        name: name,
                        extension: extension,
                        members: campaignMembers,
                        agentDisposition: agentDisposition,
                        settings: queueSettings,
                        domain: domain,
                    });
                }
                queueUuid = queue?._id ?? null;
                if (!queueUuid) {
                    throw new HttpException_1.HttpException(404, "Predictive campaign queue does not exist.");
                }
                if (campaignMembers?.length) {
                    /* The rows are rebuilt on every save: read what they say
                       first, so a person's duty and their join survive an edit. */
                    const agentPayloads = await this.campaignQueueAgentRows(QueueAgentModel, queueUuid, campaignMembers, domain);
                    // Remove existing agents + tiers
                    await QueueAgentModel.deleteMany({ queue_uuid: queueUuid });
                    await QueueTierModel.deleteMany({ queue: `${extension}@${domain}` });
                    // Prepare Tiers
                    const tiers = campaignMembers.map((member, index) => ({
                        queue: `${extension}@${domain}`,
                        agent: `${member.extension}@${domain}`,
                        level: index,
                    }));
                    // Insert in bulk
                    await Promise.all([
                        QueueAgentModel.insertMany(agentPayloads),
                        QueueTierModel.insertMany(tiers, { ordered: false }), // ignores duplicates
                    ]);
                }
                const queueName = `${extension}@${domain}`;
                queue_name = queueName;
                queue_extension = extension;
            }
            const normalizedCallerIds = Array.from(new Set((Array.isArray(callerId) ? callerId : [callerId]).filter(Boolean)));
            const effectiveCallerIds = normalizedCallerIds;
            const createdByName = [userData?.first_name, userData?.last_name]
                .map((value) => String(value ?? "").trim())
                .filter(Boolean)
                .join(" ")
                || String(userData?.username ?? "").trim()
                || null;
            const isUpdate = !!campaignId;
            let createdCampaignObjId = null;
            let existingCampaign = null;
            let removedMembers = [];
            // Validate ObjectId if update
            if (isUpdate && !mongoose_1.default.Types.ObjectId.isValid(campaignId)) {
                throw new HttpException_1.HttpException(422, "The provided campaign ID is invalid.");
            }
            if (isUpdate) {
                existingCampaign = await CampaignModel.findOne({ _id: campaignId, company_uuid }).lean(); /* MCM_CHANGE_HISTORY: whole record, for the diff */
                if (!existingCampaign) {
                    throw new HttpException_1.HttpException(404, "Campaign does not exist.");
                }
                const existingGroupIds = (existingCampaign?.groupId || []).map((id) => id?.toString());
                const incomingGroupIds = (groupId || []).map((id) => id?.toString());
                const incomingGroupSet = new Set(incomingGroupIds);
                const incomingMemberIds = new Set((Array.isArray(campaignMembers) ? campaignMembers : [])
                    .map((member) => member?.user_uuid?.toString?.())
                    .filter(Boolean));
                removedMembers = (existingCampaign?.members || []).filter((member) => !incomingMemberIds.has(member?.user_uuid?.toString?.()));
                const removedGroupIds = existingGroupIds.filter((id) => !incomingGroupSet.has(id));
                if (existingCampaign?.campaignStatus !== "NEW" &&
                    removedGroupIds.length > 0) {
                    throw new HttpException_1.HttpException(422, "You cannot remove existing contact groups after campaign start. You can only add new contact groups.");
                }
            }
            // Check duplicate campaign name within the same company
            const nameExists = await CampaignModel.findOne({
                name,
                company_uuid,
                ...(isUpdate && { _id: { $ne: campaignId } }),
            });
            if (nameExists) {
                throw new HttpException_1.HttpException(422, "Campaign name already taken for this Company.");
            }
            const normalizedGroupIds = Array.from(new Set((Array.isArray(groupId) ? groupId : [groupId])
                .map((id) => String(id))
                .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id)))).map((id) => new mongoose_1.default.Types.ObjectId(id));
            /* An inbound campaign is a number, a team and what callers hear:
               it dials nobody, so it needs no lead list. */
            const isInboundOnly = String(dialMethod || "").toUpperCase() === "INBOUND";
            const contactExists = isInboundOnly
                ? true
                : await ContactModel.findOne({
                    companyId: String(userData?.company_uuid),
                    deletedAt: null,
                    groupMeta: { $in: normalizedGroupIds },
                    "contact.phone": { $nin: [null, ""] },
                })
                    .select({ _id: 1 })
                    .lean();
            if (!contactExists) {
                throw new HttpException_1.HttpException(422, "Please add contacts in the contact group.");
            }
            /* A campaign saved without dates used to get TODAY as both, because
               dayjs(undefined) is "now": the end date landed at midnight this
               morning and the campaign read as "after the campaign end date"
               for the rest of the day. The form always sends dates, so only a
               direct API caller saw it; the template path already guards this. */
            const startDateUtc = startDate
                ? await CommonHelper_1.default.toUtcConversion(`${(0, dayjs_1.default)(startDate).format("YYYY-MM-DD")} 00:00:00`, timezone)
                : null;
            const endDateUtc = endDate
                ? await CommonHelper_1.default.toUtcConversion(`${(0, dayjs_1.default)(endDate).format("YYYY-MM-DD")} 00:00:00`, timezone)
                : null;
            const campaignData = {
                company_uuid: userData?.company_uuid,
                createdById: userData?.user_uuid,
                createdByName,
                name,
                domain: domain,
                // An inbound line has nothing to start: it is live from the
                // moment it exists, so its board and callbacks work at once.
                ...(isInboundOnly && !isUpdate ? { campaignStatus: "PROCESSING" } : {}),
                timezone,
                startDate: startDateUtc,
                endDate: endDateUtc,
                contactId,
                groupId,
                members: campaignMembers,
                campaignType,
                callerId: effectiveCallerIds,
                agentDisposition,
                systemDisposition: {},
                script,
                description,
                rotateCallerId,
                allowSkipping,
                agentScripting,
                dialMethod,
                /* The AMD block as sent, keeping a stored `mode` when the save's block
                   names none: the wizard rebuilds the block from its own fields and
                   would otherwise drop a mode set through the API (helpers/AmdSettings). */
                dialerSetting: (0, AmdSettings_1.mergeDialerSettingAmd)(existingCampaign?.dialerSetting, dialerSetting),
                settings,
                queue: queue_name,
                queue_extension,
                queue_uuid: queueUuid ? String(queueUuid) : null,
            };
            if (siteId !== undefined) {
                campaignData.siteId = siteId || null;
            }
            // Only written when the caller sent it, so an older client saving a
            // campaign cannot blank a country somebody already chose. Blank
            // stores as null, which the dialer reads as "use the safe default".
            if (country !== undefined) {
                campaignData.country = (0, jurisdictions_1.normaliseCountry)(country);
            }
            /* The consent switch was declared on the model, validated, and read
               by both dial paths, but never written here -- so it always stayed
               at its default of false and the screen's answer was discarded.
               Guarded the same way as country so an older client cannot turn a
               customer's consent requirement off by omitting the field. */
            if (require_consent !== undefined) {
                campaignData.require_consent = Boolean(require_consent);
            }
            if (declineDispositions !== undefined) {
                campaignData.declineDispositions = normaliseDispositionIds(declineDispositions);
            }
            if (agentOwnedRecords !== undefined) {
                campaignData.agentOwnedRecords = Boolean(agentOwnedRecords);
            }
            let campaignResult;
            if (isUpdate) {
                campaignResult = await CampaignModel.findOneAndUpdate({ _id: campaignId, company_uuid }, { $set: campaignData }, { returnDocument: "after" });
                /* MCM_CHANGE_HISTORY: who changed what. Arrays are summarised by length so a
                   member list does not become a wall; anything else is the value before/after. */
                try {
                    const summarise = (v) => Array.isArray(v) ? `${v.length} item(s)` : (v && typeof v === "object" ? JSON.stringify(v).slice(0, 300) : (v === undefined || v === null ? "" : String(v).slice(0, 300)));
                    const changes = [];
                    for (const key of Object.keys(campaignData || {})) {
                        if (["updatedAt", "updatedById", "updatedByName", "__v"].includes(key)) continue;
                        const before = existingCampaign ? existingCampaign[key] : undefined;
                        const after = campaignData[key];
                        if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) continue;
                        changes.push({ field: key, from: summarise(before), to: summarise(after) });
                        if (changes.length >= 40) break;
                    }
                    if (changes.length) {
                        await mainDB.models.campaign_event_logs.create({
                            campaignDetail: { campaignId: String(campaignId), campaignName: String(campaignData?.name || existingCampaign?.name || ""), companyId: String(company_uuid), eventType: "CHANGE", changes, at: new Date() },
                            userDetail: [{ user_uuid: userData?.user_uuid || userData?.uuid || "", first_name: userData?.first_name || "", last_name: userData?.last_name || "", extension: userData?.extension || "" }],
                        });
                    }
                }
                catch (e) { console.warn("[campaign] change history not written:", (e && e.message) || e); }
                if (!campaignResult) {
                    throw new HttpException_1.HttpException(404, "Campaign does not exist.");
                }
            }
            else {
                campaignData.queue = queue_name;
                campaignData.queue_extension = queue_extension;
                campaignResult = await CampaignModel.create(campaignData);
                createdCampaignObjId = new mongoose_1.default.Types.ObjectId(campaignResult._id);
            }
            const campaignObjId = new mongoose_1.default.Types.ObjectId(campaignResult._id);
            const isNewCampaign = !isUpdate || existingCampaign?.campaignStatus === "NEW";
            if (isNewCampaign && this.usesCampaignQueue(dialMethod)) {
                await QueueModel.updateOne({ _id: new mongoose_1.default.Types.ObjectId(queueUuid) }, {
                    $set: {
                        campaign_uuid: String(campaignResult._id),
                    },
                });
            }
            let leadAssignmentQueued = false;
            if (isInboundOnly) {
                // Nothing to assign; the queue and its agents are already in place.
            }
            else
                try {
                    leadAssignmentQueued = await this.enqueueCampaignLeadAssignment(campaignMembers, campaignObjId, isNewCampaign, userData);
                    if (!leadAssignmentQueued) {
                        await this.LeadAssignmentHandler(campaignMembers, campaignObjId, isNewCampaign, userData);
                    }
                }
                catch (assignmentError) {
                    if (createdCampaignObjId) {
                        await Promise.allSettled([
                            CampaignModel.deleteOne({
                                _id: createdCampaignObjId,
                                company_uuid: userData?.company_uuid,
                            }),
                            CampaignAnalyticsModel.deleteOne({
                                campaignId: createdCampaignObjId,
                                company_uuid: userData?.company_uuid,
                            }),
                            CampaignMemberAnalyticsModel.deleteMany({
                                campaignId: createdCampaignObjId,
                                company_uuid: userData?.company_uuid,
                            }),
                            CampaignNumberModel.deleteMany({
                                campaignId: createdCampaignObjId,
                                company_uuid: userData?.company_uuid,
                            }),
                        ]);
                    }
                    throw assignmentError;
                }
            return {
                campaignObjId,
                members: removedMembers,
                leadAssignmentQueued,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException) {
                throw error;
            }
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, error.message);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async deleteCampaign(requestData, userData) {
        try {
            const { campaignId } = requestData;
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (!mongoose_1.Types.ObjectId.isValid(campaignId) && campaignId) {
                throw new HttpException_1.HttpException(422, `The provided Campaign ID is invalid.`);
            }
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const companyId = String(userData.company_uuid);
            if (campaignId && campaignId !== "") {
                const contactExists = await CampaignModel.exists({ _id: campaignId });
                if (!contactExists) {
                    throw new HttpException_1.HttpException(404, `Campaign does not exist.`);
                }
            }
            const deletedCampaign = await CampaignModel.findOneAndDelete({
                _id: new mongoose_1.Types.ObjectId(String(campaignId)),
                company_uuid: String(userData.company_uuid),
            });
            if (deletedCampaign) {
                const cleanupQueued = await this.queueOrRunCampaignDeleteCleanup(String(campaignId), companyId, userData);
                return {
                    messages: "Campaign deleted successfully.",
                    cleanupQueued,
                };
            }
            else {
                throw new HttpException_1.HttpException(404, "Campaign not found");
            }
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async campaignTemplateList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc ? -1 : 1;
            const skip = (page - 1) * limit;
            // 1. Precise Match Stage
            const matchStage = {
                company_uuid: String(userData?.company_uuid),
                $or: [
                    {
                        $expr: {
                            $anyElementTrue: {
                                $map: {
                                    input: "$members",
                                    as: "m",
                                    in: {
                                        $and: [
                                            { $eq: ["$$m.user_uuid", userData?.user_uuid] },
                                            { $eq: ["$$m.extension", userData?.extension] },
                                        ],
                                    },
                                },
                            },
                        },
                    },
                    {
                        createdById: String(userData?.user_uuid),
                    },
                ],
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { name: { $regex: search, $options: "i" } },
                    { dialMethod: { $regex: search, $options: "i" } },
                    { campaignStatus: { $regex: search, $options: "i" } },
                ];
            }
            // filter
            for (let filter of filters) {
                if (filter.key === "dialMethod") {
                    matchStage["dialMethod"] = { $regex: filter.value, $options: "i" };
                }
                if (filter.key === "campaignStatus") {
                    matchStage["campaignStatus"] = {
                        $regex: filter.value,
                        $options: "i",
                    };
                }
            }
            const pipeline = [
                { $match: matchStage },
                { $sort: { [sortKey]: sortOrder } },
                { $skip: skip },
                { $limit: limit },
                {
                    $project: {
                        _id: 1,
                        name: 1,
                        queue: 1,
                        campaignType: 1,
                        campaignStatus: 1,
                        siteId: 1,
                        createdById: 1,
                        createdByName: 1,
                        updatedById: 1,
                        updatedByName: 1,
                        members: 1,
                        timezone: 1,
                        script: 1,
                        groupId: 1,
                        callerId: 1,
                        startDate: 1,
                        endDate: 1,
                        dialMethod: 1,
                        createdAt: 1,
                        updatedAt: 1,
                        created_at: "$createdAt",
                        updated_at: "$updatedAt",
                    },
                },
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignTemplateModel = mainDB.models.campaign_template;
            const [rows, total] = await Promise.all([
                CampaignTemplateModel.aggregate(pipeline),
                CampaignTemplateModel.countDocuments(matchStage),
            ]);
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async campaignTemplateUpsert(requestData, userData) {
        try {
            const { campaignId, campaignType, queue, queue_extension, name, siteId, timezone, startDate, endDate, contactId, groupId, members, rotateCallerId, allowSkipping, agentScripting, dialMethod, callerId, agentDisposition, script, description, dialerSetting, settings, campaignStatus, country, require_consent, declineDispositions, agentOwnedRecords, } = requestData;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignTemplateModel = mainDB.models.campaign_template;
            const { company_uuid } = userData;
            const isUpdate = !!campaignId;
            if (isUpdate && !mongoose_1.default.Types.ObjectId.isValid(campaignId)) {
                throw new HttpException_1.HttpException(422, "The provided campaign template ID is invalid.");
            }
            const createdByName = [userData?.first_name, userData?.last_name]
                .map((value) => String(value ?? "").trim())
                .filter(Boolean)
                .join(" ")
                || String(userData?.username ?? "").trim()
                || null;
            const nameExists = await CampaignTemplateModel.findOne({
                name,
                company_uuid,
                ...(isUpdate && { _id: { $ne: campaignId } }),
            });
            if (nameExists) {
                throw new HttpException_1.HttpException(422, "Campaign template already taken for this Company.");
            }
            const startDateUtc = startDate
                ? await CommonHelper_1.default.toUtcConversion(`${(0, dayjs_1.default)(startDate).format("YYYY-MM-DD")} 00:00:00`, timezone)
                : null;
            const endDateUtc = endDate
                ? await CommonHelper_1.default.toUtcConversion(`${(0, dayjs_1.default)(endDate).format("YYYY-MM-DD")} 00:00:00`, timezone)
                : null;
            const campaignTemplateData = {
                company_uuid: userData?.company_uuid,
                name,
                domain: userData?.domain,
                timezone,
                startDate: startDateUtc,
                endDate: endDateUtc,
                contactId,
                groupId,
                members,
                campaignType,
                campaignStatus,
                callerId,
                agentDisposition,
                systemDisposition: {},
                script,
                description,
                rotateCallerId,
                allowSkipping,
                agentScripting,
                dialMethod,
                updatedById: userData?.user_uuid,
                updatedByName: createdByName,
                dialerSetting,
                settings,
            };
            if (siteId !== undefined) {
                campaignTemplateData.siteId = siteId || null;
            }
            if (country !== undefined) {
                campaignTemplateData.country = (0, jurisdictions_1.normaliseCountry)(country);
            }
            if (require_consent !== undefined) {
                campaignTemplateData.require_consent = Boolean(require_consent);
            }
            if (declineDispositions !== undefined) {
                campaignTemplateData.declineDispositions = normaliseDispositionIds(declineDispositions);
            }
            if (agentOwnedRecords !== undefined) {
                campaignTemplateData.agentOwnedRecords = Boolean(agentOwnedRecords);
            }
            let campaignTemplateResult;
            if (isUpdate) {
                campaignTemplateResult = await CampaignTemplateModel.findOneAndUpdate({ _id: campaignId, company_uuid }, { $set: campaignTemplateData }, { returnDocument: "after" });
                if (!campaignTemplateResult) {
                    throw new HttpException_1.HttpException(404, "Campaign template does not exist.");
                }
            }
            else {
                campaignTemplateData.createdById = userData?.user_uuid;
                campaignTemplateData.createdByName = createdByName;
                campaignTemplateData.queue = queue;
                campaignTemplateData.queue_extension = queue_extension;
                campaignTemplateResult =
                    await CampaignTemplateModel.create(campaignTemplateData);
            }
            const campaignTemplateObjId = new mongoose_1.default.Types.ObjectId(campaignTemplateResult._id);
            return { campaignTemplateObjId };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, error.message);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async deleteCampaignTemplate(requestData, userData) {
        try {
            const { campaignId } = requestData;
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (!mongoose_1.Types.ObjectId.isValid(campaignId) && campaignId) {
                throw new HttpException_1.HttpException(422, `The provided Campaign Template ID is invalid.`);
            }
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignTemplateModel = mainDB.models.campaign_template;
            if (campaignId && campaignId !== "") {
                const templateExists = await CampaignTemplateModel.exists({
                    _id: campaignId,
                });
                if (!templateExists) {
                    throw new HttpException_1.HttpException(404, `Campaign template does not exist.`);
                }
            }
            const deletedTemplate = await CampaignTemplateModel.findOneAndDelete({
                _id: new mongoose_1.Types.ObjectId(String(campaignId)),
                company_uuid: String(userData.company_uuid),
            });
            if (!deletedTemplate) {
                throw new HttpException_1.HttpException(404, "Campaign template not found");
            }
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
        return { messages: "Campaign template deleted successfully." };
    }
    static async campaignDetailByIdTemplate(requestData, userData) {
        const { campaignId } = requestData;
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignTemplateModel = mainDB.models.campaign_template;
        if (!campaignId || !mongoose_1.Types.ObjectId.isValid(campaignId)) {
            throw new HttpException_1.HttpException(400, "Invalid template campaign id");
        }
        const checkCampaignExist = await CampaignTemplateModel.findOne({
            _id: new mongoose_1.default.Types.ObjectId(campaignId),
        });
        if (!checkCampaignExist) {
            throw new HttpException_1.HttpException(422, `Campaign template does not exist.`);
        }
        const campaignDetail = await CampaignTemplateModel.aggregate([
            {
                $match: {
                    _id: new mongoose_1.default.Types.ObjectId(campaignId),
                },
            },
            { $limit: 1 },
        ]);
        return campaignDetail[0];
    }
    static async campaignDetailById(requestData, userData) {
        const { campaignId } = requestData;
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        if (!campaignId || !mongoose_1.Types.ObjectId.isValid(campaignId)) {
            throw new HttpException_1.HttpException(400, "Invalid campaign id");
        }
        const checkCampaignExist = await CampaignModel.findOne({
            _id: new mongoose_1.default.Types.ObjectId(campaignId),
        });
        if (!checkCampaignExist) {
            throw new HttpException_1.HttpException(422, `Campaign does not exist.`);
        }
        const campaignDetail = await CampaignModel.aggregate([
            {
                $match: {
                    _id: new mongoose_1.default.Types.ObjectId(campaignId),
                },
            },
            { $limit: 1 },
        ]);
        return campaignDetail[0];
    }
    static async campaignRuntimeAnalytics(requestData, userData) {
        const { campaignId } = requestData;
        if (!campaignId || !mongoose_1.Types.ObjectId.isValid(campaignId)) {
            throw new HttpException_1.HttpException(400, "Invalid campaign id");
        }
        return await this.getStoredCampaignRuntimeAnalytics(campaignId, userData);
    }
    /* MCM_CHANGE_HISTORY: the CHANGE rows for one campaign, newest first. */
    static async campaignChangeHistory(requestData, userData) {
        const campaignId = String(requestData?.campaignId || "").trim();
        if (!campaignId) throw new HttpException_1.HttpException(422, "campaignId is required");
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const rows = await mainDB.models.campaign_event_logs.find({ "campaignDetail.campaignId": campaignId, "campaignDetail.companyId": String(userData?.company_uuid || ""), "campaignDetail.eventType": "CHANGE" }).sort({ createdAt: -1 }).limit(200).lean();
        return rows.map((r) => ({ at: r?.campaignDetail?.at || r?.createdAt, who: [r?.userDetail?.[0]?.first_name, r?.userDetail?.[0]?.last_name].filter(Boolean).join(" ") || r?.userDetail?.[0]?.extension || "", changes: r?.campaignDetail?.changes || [] }));
    }
    /* MCM_RESET_RESULTS: re-arm every lead, wipe the analytics snapshots, KEEP the call logs
       (billing, legal). Only on a campaign that is not running. Roles: admin, manager, supervisor. */
    static async resetCampaignResults(requestData, userData) {
        const role = String(userData?.role || "").trim().toUpperCase();
        if (!["ADMIN", "MANAGER", "SUPERVISOR"].includes(role)) throw new HttpException_1.HttpException(403, "A supervisor, manager or administrator role is required");
        const campaignId = String(requestData?.campaignId || "").trim();
        if (!mongoose_1.default.Types.ObjectId.isValid(campaignId)) throw new HttpException_1.HttpException(422, "campaignId is required");
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const campaign = await CampaignModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(campaignId), company_uuid: String(userData?.company_uuid || "") }).lean();
        if (!campaign) throw new HttpException_1.HttpException(404, "Campaign does not exist.");
        if (String(campaign.campaignStatus).toUpperCase() === "PROCESSING") throw new HttpException_1.HttpException(422, "Pause the campaign before resetting its results.");
        const tenantDB = await this.getTenantDBFromUser(userData);
        const leads = await tenantDB.models.campaign_number.updateMany({ campaignId: campaign._id }, { $set: {
            requestStatus: "SCHEDULED", startExecutionDate: null, totalCallAttempts: 0,
            remainingCallAttempts: campaign?.dialerSetting?.max_attempt_per_record ?? null,
            attemptsToday: 0, attemptsDayKey: null, dialerHeldReason: null, dialerClaimedAt: null,
            reservedTo: null, reservedAt: null, reservationExpiresAt: null, assignedTo: null, systemDisposition: null,
        } });
        let analyticsRemoved = 0;
        for (const name of ["campaign_analytics", "campaign_member_analytics"]) {
            const M = mainDB.models[name];
            if (!M) continue;
            const r = await M.deleteMany({ campaignId: { $in: [campaign._id, String(campaign._id)] } });
            analyticsRemoved += Number(r?.deletedCount) || 0;
        }
        const resultsResetAt = new Date();
        await CampaignModel.updateOne({ _id: campaign._id }, { $set: { resultsResetAt } });
        try {
            await mainDB.models.campaign_event_logs.create({
                campaignDetail: { campaignId: String(campaign._id), campaignName: String(campaign?.name || ""), companyId: String(userData?.company_uuid || ""), eventType: "CHANGE", at: resultsResetAt,
                    changes: [{ field: "results", from: `${Number(leads?.modifiedCount) || 0} lead(s) with outcomes`, to: "reset: every lead re-armed, figures cleared, call logs kept" }] },
                userDetail: [{ user_uuid: userData?.user_uuid || "", first_name: userData?.first_name || "", last_name: userData?.last_name || "", extension: userData?.extension || "" }],
            });
        }
        catch (e) { console.warn("[campaign] reset history not written:", e?.message || e); }
        console.log(JSON.stringify({ kind: "rescue-action", action: "reset-results", participant_type: "supervisor", campaign_id: campaignId, leads_reset: Number(leads?.modifiedCount) || 0, analytics_removed: analyticsRemoved, requested_by: userData?.user_uuid || "", at: resultsResetAt.toISOString() }));
        return { campaignId, leadsReset: Number(leads?.modifiedCount) || 0, analyticsRemoved, resultsResetAt };
    }
    /* MCM_FORCE_WRAP: a supervisor ends an agent's wrap-up from the board. The picker owns
       wrapup_ended_at; the same event the agent's own "done" sends goes out too. */
    static async forceWrapAgent(requestData, userData) {
        const role = String(userData?.role || "").trim().toUpperCase();
        if (!["ADMIN", "MANAGER", "SUPERVISOR"].includes(role)) throw new HttpException_1.HttpException(403, "A supervisor, manager or administrator role is required");
        const campaignId = String(requestData?.campaignId || "").trim();
        const extension = String(requestData?.extension || "").trim().slice(0, 32);
        if (!mongoose_1.default.Types.ObjectId.isValid(campaignId) || !extension) throw new HttpException_1.HttpException(422, "campaignId and extension are required");
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const campaign = await mainDB.models.campaign.findOne({ _id: new mongoose_1.default.Types.ObjectId(campaignId), company_uuid: String(userData?.company_uuid || "") }, { name: 1, domain: 1, queue_uuid: 1 }).lean();
        if (!campaign) throw new HttpException_1.HttpException(404, "Campaign does not exist.");
        const domain = String(campaign.domain || userData?.domain || "").trim();
        if (!domain) throw new HttpException_1.HttpException(422, "The campaign has no domain.");
        const queueId = String(campaign.queue_uuid || "");
        let pickerTold = false;
        try {
            const res = await fetch("http://127.0.0.1:9006/api/callcenter/agents/wrapup-end", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ extension, domain, queue_id: queueId }), signal: AbortSignal.timeout(3000) });
            pickerTold = res.ok;
            if (!res.ok) console.warn(`[force-wrap] picker answered ${res.status}`);
        }
        catch (e) { console.warn("[force-wrap] picker not told:", e?.message || e); }
        try {
            void Promise.resolve(NatsController_1.NatsController.publishEvent("callcenter.events", { type: "agent-wrapup-ended", source: "supervisor", call_uuid: "", sip_call_id: "", agent_name: `${extension}@${domain}`, agent_extension: extension, domain, queue: queueId, wrapUpEndDate: new Date().toISOString(), requested_by: userData?.user_uuid || "", supervisor_extension: userData?.extension || "" })).catch((e) => console.warn("[force-wrap] event not published:", e?.message || e));
        }
        catch (e) { console.warn("[force-wrap] event not published:", e?.message || e); }
        console.log(JSON.stringify({ kind: "rescue-action", action: "force-wrap", participant_type: "supervisor", supervisor_extension: userData?.extension || "", target_extension: extension, campaign_id: campaignId, domain, picker_told: pickerTold, requested_by: userData?.user_uuid || "", at: new Date().toISOString() }));
        return { campaignId, extension, pickerTold };
    }
    static async changeCampaignState(requestData, userData) {
        try {
            const { campaignId, campaignStatus: requestedCampaignStatus } = requestData;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const UserSessionModel = mainDB.models.user_session;
            const checkCampaignExist = await CampaignModel.findOne({
                _id: new mongoose_1.default.Types.ObjectId(campaignId),
            });
            if (!checkCampaignExist) {
                throw new HttpException_1.HttpException(422, `Campaign does not exist.`);
            }
            const isRescheduled = requestedCampaignStatus === "RESCHEDULED";
            const updatePayload = {
                campaignStatus: isRescheduled ? ICampaign_1.campaignStatus.PROCESSING : requestedCampaignStatus,
                /* A person's closure is theirs; the system re-opens only its own. */
                completedBy: requestedCampaignStatus === ICampaign_1.campaignStatus.COMPLETED ? "USER" : null,
                /* A pause a person asked for stays until a person ends it; only
                   a pause the engine made for calling hours is lifted by the
                   engine. Starting clears either. */
                pausedBy: requestedCampaignStatus === ICampaign_1.campaignStatus.PAUSE ? "USER" : null,
                pausedReason: "",
                pausedAt: requestedCampaignStatus === ICampaign_1.campaignStatus.PAUSE ? new Date() : null,
            };
            if (isRescheduled) {
                const startDate = (0, dayjs_1.default)().startOf("day").toDate();
                const endDate = (0, dayjs_1.default)(startDate).add(1, "month").toDate();
                updatePayload.startDate = startDate;
                updatePayload.endDate = endDate;
            }
            const updatedCampaign = await CampaignModel.findByIdAndUpdate(campaignId, { $set: updatePayload }, { returnDocument: "after" });
            if (updatedCampaign && ["PAUSE", "COMPLETED"].includes(requestedCampaignStatus)) {
                await this.queueOrRunCampaignAnalyticsSync(campaignId, userData, { refreshDncStatus: true });
            }
            /* Every browser in the tenant hears about the change: the agents on the
               campaign (so their dialer stops or starts) and the supervisors watching
               the list. The old per-socket lookup matched on a member field that does
               not exist, so the event reached nobody. */
            void UserSessionModel;
            DialerEngine_1.DialerEngine.broadcastState(updatedCampaign?.toObject ? updatedCampaign.toObject() : updatedCampaign, updatePayload.campaignStatus);
            DialerEngine_1.DialerEngine.wake();
            return true;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    static async campaignRandomLead(requestData, userData, contactNumberLimit = null, campaignType = null) {
        try {
            let { campaignId, contactLimit } = requestData;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const campaignDetail = await CampaignModel.findById(new mongoose_1.default.Types.ObjectId(campaignId), {
                dialMethod: 1,
                dialerSetting: 1,
                campaignStatus: 1,
                callerId: 1,
                name: 1,
                siteId: 1,
                domain: 1,
                queue_extension: 1,
            }).lean();
            let contactLimitRevised = contactLimit ?? contactNumberLimit ?? 5;
            if (this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod)) {
                const reason = await this.reserveRealtimeLeadBuffer(requestData, userData, campaignDetail, contactLimitRevised);
                const rows = await this.getReservedCampaignNumbersForUser(requestData, userData, contactLimitRevised, campaignDetail?.dialerSetting);
                return { rows, campaignDetail, ...(rows.length === 0 && reason ? { reason } : {}) };
            }
            const { randomContacts, campaignDetail: fallbackCampaignDetail } = await this.campaignRandomContacts(userData, contactLimitRevised, campaignId, campaignType);
            const rows = randomContacts || [];
            return { rows, campaignDetail: fallbackCampaignDetail };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    static async companyActiveCampaignList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc ? -1 : 1;
            const skip = (page - 1) * limit;
            const { openCampaignIds } = await this.openCampaignList(userData?.company_uuid);
            if (!openCampaignIds?.length) {
                return { rows: [], total: 0, page, limit, totalPages: 0 };
            }
            const matchStage = {
                _id: { $in: openCampaignIds },
                company_uuid: String(userData?.company_uuid),
                campaignStatus: ICampaign_1.campaignStatus.PROCESSING,
            };
            if (search) {
                matchStage.$or = [
                    { name: { $regex: search, $options: "i" } },
                    { dialMethod: { $regex: search, $options: "i" } },
                    { campaignStatus: { $regex: search, $options: "i" } },
                ];
            }
            for (let filter of filters) {
                if (filter.key === "dialMethod") {
                    matchStage["dialMethod"] = { $regex: filter.value, $options: "i" };
                }
                if (filter.key === "campaignStatus") {
                    matchStage["campaignStatus"] = {
                        $regex: filter.value,
                        $options: "i",
                    };
                }
            }
            const pipeline = [
                { $match: matchStage },
                { $sort: { [sortKey]: sortOrder } },
                { $skip: skip },
                { $limit: limit },
                {
                    $lookup: {
                        from: "campaign_analytics",
                        localField: "_id",
                        foreignField: "campaignId",
                        as: "campaignAnalytics",
                    },
                },
                {
                    $addFields: {
                        campaignAnalytics: { $arrayElemAt: ["$campaignAnalytics", 0] },
                        campaignAnalyticsStatus: {
                            $cond: [
                                { $gt: [{ $size: "$campaignAnalytics" }, 0] },
                                "READY",
                                "PENDING",
                            ],
                        },
                    },
                },
                {
                    $project: {
                        _id: 1,
                        name: 1,
                        queue: 1,
                        campaignType: 1,
                        campaignStatus: 1,
                        siteId: 1,
                        createdByName: 1,
                        members: 1,
                        timezone: 1,
                        script: 1,
                        groupId: 1,
                        callerId: 1,
                        startDate: 1,
                        endDate: 1,
                        dialMethod: 1,
                        createdAt: 1,
                        campaignAnalyticsStatus: 1,
                        "campaignAnalytics.assignedLeads": 1,
                        "campaignAnalytics.dialedLeads": 1,
                        "campaignAnalytics.answeredLeads": 1,
                        "campaignAnalytics.pendingLeads": 1,
                        "campaignAnalytics.totalCallRescheduled": 1,
                        "campaignAnalytics.totalCallNotAnswered": 1,
                        "campaignAnalytics.totalRetries": 1,
                        "campaignAnalytics.retriedLeads": 1,
                        "campaignAnalytics.totalDnc": 1,
                        "campaignAnalytics.answeredPercentage": 1,
                        "campaignAnalytics.pendingPercentage": 1,
                        "campaignAnalytics.rescheduledPercentage": 1,
                        "campaignAnalytics.notAnsweredPercentage": 1,
                        "campaignAnalytics.retriesPercentage": 1,
                        "campaignAnalytics.dncPercentage": 1,
                    },
                },
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const [rows, total] = await Promise.all([
                CampaignModel.aggregate(pipeline),
                CampaignModel.countDocuments(matchStage),
            ]);
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async memberCampaign(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const skip = (page - 1) * limit;
            const { openCampaignList, openCampaignIds } = await this.openCampaignList(userData?.company_uuid);
            const matchStage = {
                _id: { $in: openCampaignIds },
                company_uuid: String(userData?.company_uuid),
                campaignStatus: ICampaign_1.campaignStatus.PROCESSING,
                $expr: {
                    $anyElementTrue: {
                        $map: {
                            input: { $ifNull: ["$members", []] },
                            as: "m",
                            in: { $eq: ["$$m.user_uuid", String(userData.user_uuid)] },
                        },
                    },
                },
            };
            if (search) {
                matchStage.$or = [{ name: { $regex: search, $options: "i" } }];
            }
            // filter
            for (let filter of filters) {
                if (filter.key === "dialMethod") {
                    matchStage["dialMethod"] = { $regex: filter.value, $options: "i" };
                }
            }
            const pipeline = [
                { $match: matchStage },
                { $sort: { createdAt: -1 } },
                { $skip: skip },
                { $limit: limit },
                {
                    $project: {
                        _id: 1,
                        companyId: 1,
                        name: 1,
                        queue: 1,
                        campaignType: 1,
                        campaignStatus: 1,
                        siteId: 1,
                        createdByName: 1,
                        members: 1,
                        timezone: 1,
                        script: 1,
                        groupId: 1,
                        callerId: 1,
                        startDate: 1,
                        endDate: 1,
                        dialMethod: 1,
                        dialerSetting: 1,
                        agentDisposition: 1,
                        agentScripting: 1,
                        allowSkipping: 1,
                        settings: 1,
                        createdAt: 1,
                    },
                },
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const [rows, total] = await Promise.all([
                CampaignModel.aggregate(pipeline),
                CampaignModel.countDocuments(matchStage),
            ]);
            const memberAnalyticsMap = await this.computeMemberCampaignRuntimeAnalytics(rows.map((row) => row._id), userData);
            const rowsWithRuntimeAnalytics = rows.map((row) => ({
                ...row,
                campaignMemberAnalytics: memberAnalyticsMap.get(row._id.toString()) ||
                    this.getDefaultMemberRuntimeAnalytics(),
            }));
            return {
                rows: rowsWithRuntimeAnalytics,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async memberCampaignLeadList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const skip = (page - 1) * limit;
            const matchStage = {
                company_uuid: String(userData?.company_uuid),
                assignedTo: String(userData?.user_uuid),
            };
            if (search) {
                matchStage.$or = [{ name: { $regex: search, $options: "i" } }];
            }
            // filter
            for (let filter of filters) {
                // if (filter.key === "dialMethod") {
                //   matchStage["dialMethod"] = { $regex: filter.value, $options: "i" };
                // }
            }
            const pipeline = [
                { $match: matchStage },
                { $sort: { created_at: -1 } },
                { $skip: skip },
                { $limit: limit },
                {
                    $project: {
                        _id: 1,
                        contactName: 1,
                        contactEmail: 1,
                        contactNumber: 1,
                        requestStatus: 1,
                        leadStatus: 1,
                        sipcallDetail: 1,
                        systemDisposition: 1,
                        remainingCallAttempts: 1,
                        totalCallAttempts: 1,
                        isDnc: 1,
                        cost: 1,
                        createdAt: 1,
                    },
                },
            ];
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const [rows, total] = await Promise.all([
                CampaignNumberModel.aggregate(pipeline),
                CampaignNumberModel.countDocuments(matchStage),
            ]);
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async campaignContactDetails(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const UserSessionModel = mainDB.models.user_session;
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const ContactModel = tenantDB.models.contact;
            const contactCollectionName = ContactModel.collection.name;
            const result = await CampaignNumberModel.aggregate([
                {
                    $match: {
                        _id: new mongoose_1.default.Types.ObjectId(requestData.campaignNumberUuid),
                    },
                },
                {
                    $lookup: {
                        from: contactCollectionName,
                        localField: "contactId",
                        foreignField: "_id",
                        as: "contacts",
                        pipeline: [
                            {
                                $project: {
                                    _id: 0,
                                    companyId: 0,
                                    siteId: 0,
                                    deletedAt: 0,
                                    meta: 0,
                                    groupMeta: 0,
                                    __v: 0,
                                },
                            },
                        ],
                    },
                },
                // {
                //   $project: {
                //     contactName: 0,
                //     contactEmail: 0,
                //     contactNumber: 0,
                //     requestStatus: 0,
                //     contactNumberType: 0,
                //     callStatus: 0,
                //     agentActivity: 0,
                //     errorResponse: 0,
                //     disposition: 0,
                //     cost: 0,
                //     createdById: 0,
                //   },
                // }
            ]);
            let socketIdArr = [];
            const userSession = await UserSessionModel.findOne({
                userUuid: userData?.user_uuid,
                extension: userData?.extension,
            });
            socketIdArr = socketIdArr.concat(userSession?.socketId || []);
            NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                socketId: socketIdArr,
                emitter: "contact-detail-response",
                payload: {
                    success: true,
                    data: result,
                },
            });
            return result;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    static async getCampaignAssignmentsForUsers(requestData, userData) {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const DncNumberModel = await this.getDncModel();
        try {
            const page = requestData.page || 1;
            // const limit = requestData.limit || 1;
            const limit = 1;
            const sort = requestData?.sort
                ? requestData?.sort
                : { key: "createdAt", desc: true };
            const sortBy = sort?.key
                ? sort?.key == "created_at"
                    ? "createdAt"
                    : sort?.key
                : "createdAt";
            const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
            const sortObj = {
                [sortBy]: sortOrder === "ASC" ? 1 : -1,
            };
            const assignmentSortObj = {
                startExecutionDateNullFirst: 1,
                ...sortObj,
            };
            const { openCampaignList, openCampaignIds } = await this.openCampaignList(requestData?.company_uuid);
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            // Filter current campaign from all running campaigns
            const currentCampaign = openCampaignIds.filter((campaignId) => campaignId.toString() === requestData?.campaignId.toString());
            const currentCampaignDetail = await CampaignModel.findById(new mongoose_1.default.Types.ObjectId(requestData?.campaignId), { campaignStatus: 1, dialMethod: 1, dialerSetting: 1 }).lean();
            const currentCampaignStatus = currentCampaignDetail?.campaignStatus ?? null;
            if (this.isRealtimeReservationDialMethod(currentCampaignDetail?.dialMethod)) {
                const reason = await this.reserveRealtimeLeadBuffer(requestData, userData, currentCampaignDetail, this.REALTIME_RESERVATION_BATCH_SIZE);
                const rows = await this.getReservedCampaignNumbersForUser(requestData, userData, 1, currentCampaignDetail?.dialerSetting);
                return {
                    limit: 1,
                    currentPage: requestData.page || 1,
                    total: rows.length,
                    totalPages: rows.length ? 1 : 0,
                    campaignStatus: currentCampaignStatus,
                    rows,
                    ...(rows.length === 0 && reason ? { reason } : {}),
                };
            }
            const nowUTC = new Date();
            const baseAssignmentMatch = {
                campaignId: { $in: currentCampaign },
                requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
                assignedTo: String(requestData?.user_uuid),
                $or: [{ startExecutionDate: { $lte: nowUTC } }, { startExecutionDate: null }],
            };
            const assignmentMatch = {
                ...baseAssignmentMatch,
                isDnc: false,
            };
            const { rows, total: totalItems } = await this.getNextNonDncAssignedCampaignRows(CampaignNumberModel, DncNumberModel, userData?.company_uuid, assignmentMatch, assignmentSortObj, page, limit);
            const totalPages = Math.ceil(totalItems / limit);
            const response = {
                limit,
                currentPage: page,
                total: totalItems,
                totalPages,
                campaignStatus: currentCampaignStatus,
                rows,
            };
            /* MCM_HELD_REASON: nothing due for this agent. The held rows carry
               the reason the engine wrote and the moment it lifts; hand the soonest one
               back so the dialer can say why instead of "scheduled for later". */
            if (!rows.length) {
                try {
                    const held = await CampaignNumberModel.findOne({ ...baseAssignmentMatch, startExecutionDate: { $gt: nowUTC } }, { dialerHeldReason: 1, startExecutionDate: 1 }).sort({ startExecutionDate: 1 }).lean();
                    if (held) {
                        const why = String(held.dialerHeldReason || "").trim();
                        if (why) response.reason = why;
                        if (held.startExecutionDate) response.heldUntil = held.startExecutionDate;
                    }
                }
                catch (heldLookupError) {
                    console.warn("MCM_HELD_REASON: could not read the held lead:", heldLookupError?.message || heldLookupError);
                }
            }
            return response;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    static async systemPredictiveLeadRequest(requestData, userData) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignModel = mainDB.models.campaign;
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const getCampaignDetail = await CampaignModel.findOne(mongoose_1.default.Types.ObjectId.isValid(requestData?.campaignId)
                ? { _id: new mongoose_1.default.Types.ObjectId(requestData.campaignId) }
                : { queue: requestData?.queue });
            let campaignId = getCampaignDetail?._id;
            requestData.campaignId = campaignId;
            /* When the dialer engine owns dialing, the browser's request is only a
               "the agent is here and free" nudge plus a status check. Handing out a
               lead here as well would dial the same agent twice. */
            if (DialerEngine_1.DialerEngine.enabled) {
                DialerEngine_1.DialerEngine.wake();
                return [
                    {
                        hasData: false,
                        engineDriven: true,
                        companyId: userData?.company_uuid || null,
                        siteId: getCampaignDetail?.siteId ?? null,
                        campaignName: getCampaignDetail?.name ?? null,
                        campaignId: campaignId ? String(campaignId) : null,
                        campaignNumberId: null,
                        domain: getCampaignDetail?.domain ?? null,
                        forwardValue: getCampaignDetail?.queue_extension ?? null,
                        campaignType: getCampaignDetail?.dialMethod ?? "PREDICTIVE",
                        campaignStatus: getCampaignDetail?.campaignStatus ?? null,
                        contactName: null,
                        contactId: null,
                        callerId: null,
                        contactPhone: null,
                    },
                ];
            }
            const { rows, campaignDetail } = await CampaignRepository.campaignRandomLead(requestData, userData, 1, "PREDICTIVE");
            const resolvedCampaignStatus = campaignDetail?.campaignStatus ?? getCampaignDetail?.campaignStatus ?? null;
            const legacyFormattedResponse = rows.map((record) => ({
                companyId: record?.company_uuid,
                siteId: campaignDetail?.siteId ?? null,
                campaignName: campaignDetail?.name,
                campaignId: record?.campaignId,
                campaignNumberId: record?._id,
                domain: campaignDetail?.domain,
                forwardValue: campaignDetail?.queue_extension,
                campaignType: campaignDetail?.dialMethod,
                amd: (0, AmdSettings_1.amdPayloadFor)(campaignDetail?.dialerSetting?.answering_detection_machine),
                autoAnswer: campaignDetail?.dialerSetting?.auto_answering,
                campaignStatus: resolvedCampaignStatus,
                contactName: record?.contactName,
                contactId: record?.contactId,
                callerId: campaignDetail?.callerId[Math.floor(Math.random() * campaignDetail?.callerId?.length)],
                contactPhone: record?.contactNumber,
            }));
            let formattedResponse = rows.map((record) => ({
                hasData: true,
                companyId: record?.company_uuid,
                siteId: campaignDetail?.siteId ?? null,
                campaignName: campaignDetail?.name,
                campaignId: record?.campaignId,
                campaignNumberId: record?._id,
                domain: campaignDetail?.domain,
                forwardValue: campaignDetail?.queue_extension,
                campaignType: campaignDetail?.dialMethod,
                amd: (0, AmdSettings_1.amdPayloadFor)(campaignDetail?.dialerSetting?.answering_detection_machine),
                autoAnswer: campaignDetail?.dialerSetting?.auto_answering,
                campaignStatus: resolvedCampaignStatus,
                contactName: record?.contactName,
                contactId: record?.contactId,
                callerId: campaignDetail?.callerId[Math.floor(Math.random() * campaignDetail?.callerId?.length)],
                contactPhone: record?.contactNumber,
            }));
            if (!formattedResponse.length) {
                formattedResponse = [
                    {
                        hasData: false,
                        companyId: userData?.company_uuid || null,
                        siteId: campaignDetail?.siteId ?? getCampaignDetail?.siteId ?? null,
                        campaignName: campaignDetail?.name ?? getCampaignDetail?.name ?? null,
                        campaignId: requestData?.campaignId || getCampaignDetail?._id || null,
                        campaignNumberId: null,
                        domain: campaignDetail?.domain ?? null,
                        forwardValue: campaignDetail?.queue_extension ?? null,
                        campaignType: campaignDetail?.dialMethod ?? "PREDICTIVE",
                        amd: (0, AmdSettings_1.amdPayloadFor)(campaignDetail?.dialerSetting?.answering_detection_machine),
                        autoAnswer: campaignDetail?.dialerSetting?.auto_answering ?? null,
                        campaignStatus: resolvedCampaignStatus,
                        contactName: null,
                        contactId: null,
                        callerId: null,
                        contactPhone: null,
                    },
                ];
            }
            NatsController_1.NatsController.publishEvent("campaign-system-events-response", legacyFormattedResponse);
            // Updating number intent after successful broadcast
            if (legacyFormattedResponse.length) {
                for (let number of legacyFormattedResponse) {
                    if (!number?.campaignNumberId)
                        continue;
                    await CampaignNumberModel.findOneAndUpdate({ _id: new mongoose_1.default.Types.ObjectId(number?.campaignNumberId) }, { $set: { requestStatus: "IN_PROCESS" } });
                }
            }
            return formattedResponse;
        }
        catch (error) {
            console.error("[systemPredictiveLeadRequest] Failed", {
                queue: requestData?.queue || null,
                message: error?.message || String(error),
            });
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    static async saveCampaignAgentActivity(requestData, userData) {
        try {
            const campaignData = {
                userDetail: requestData?.userDetail,
                companyId: requestData?.companyId,
                campaignId: requestData?.campaignId,
                campaignNumberId: requestData?.campaignNumberId,
                siteId: requestData?.siteId,
                contactId: requestData?.contactId,
                contactName: requestData?.contactName,
                contactNumber: requestData?.contactNumber,
                contactEmail: requestData?.contactEmail,
                didNumber: requestData?.didNumber,
                skippingContact: requestData?.skippingContact,
                doNothing: requestData?.doNothing,
                callDate: requestData?.callDate,
                callDuration: requestData?.callDuration,
                callStatus: requestData?.callStatus,
                isDisposition: requestData?.isDisposition,
                disposition: requestData?.disposition,
                isCallSchedule: requestData?.isCallSchedule,
                callScheduleDate: requestData?.callScheduleDate,
                sipCallId: requestData?.sipCallId,
            };
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignAgentActivityModel = mainDB.models.campaign_agent_activity;
            const UserSessionModel = mainDB.models.user_session;
            await CampaignAgentActivityModel.create(campaignData);
            let socketIdArr = [];
            const userSession = await UserSessionModel.findOne({
                userUuid: userData?.user_uuid,
                extension: userData?.extension,
            });
            socketIdArr = socketIdArr.concat(userSession?.socketId || []);
            return true;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    /* ---------------------------------------------------------------- */
    /* Skill routing (helpers/SkillRouting)                               */
    /* ---------------------------------------------------------------- */
    /** The campaign's team rows, normalised; null when it asks for none. */
    static campaignRoutingOf(campaign) {
        return (0, SkillRouting_1.normaliseRouting)(campaign?.settings?.routing);
    }
    /**
     * Star ratings for these people from the tenant's user_skills, keyed by
     * user uuid: the same rows the queue's agent service reads.
     */
    static async ratedSkillsByUser(tenantDB, companyUuid, userUuids) {
        const out = new Map();
        const wanted = Array.from(new Set((userUuids || []).map((u) => String(u ?? "").trim()).filter(Boolean)));
        const UserSkillModel = tenantDB?.models?.UserSkill;
        if (!wanted.length || !UserSkillModel)
            return out;
        const docs = await UserSkillModel.find({ company_uuid: String(companyUuid), user_uuid: { $in: wanted } }, { user_uuid: 1, skills: 1 }).lean();
        for (const doc of docs) {
            out.set(String(doc?.user_uuid), (Array.isArray(doc?.skills) ? doc.skills : []).map((entry) => ({
                skill_id: String(entry?.skill_id ?? ""),
                stars: Number(entry?.stars) || 0,
            })));
        }
        return out;
    }
    /**
     * Preview: the clause that keeps a person to the leads they can take -
     * leads naming no skill, leads naming one they hold at the campaign's
     * bar, and leads that are theirs already. Loaded once per request.
     */
    static async previewSkillGate(tenantDB, campaign, userData) {
        const userUuid = String(userData?.user_uuid ?? "");
        const rated = await this.ratedSkillsByUser(tenantDB, String(userData?.company_uuid), [userUuid]);
        return (0, SkillRouting_1.previewSkillClause)({
            heldSkillIds: (0, SkillRouting_1.heldSkillIds)(rated.get(userUuid), this.campaignRoutingOf(campaign)),
            userUuid,
            extension: campaign?.agentOwnedRecords === true ? String(userData?.extension ?? "") : "",
        });
    }
    /** The members of a campaign's team who hold this skill at the campaign's bar. */
    static async memberUuidsHoldingSkill(tenantDB, campaign, skillId) {
        const members = Array.isArray(campaign?.members) ? campaign.members : [];
        const uuids = members.map((member) => String(member?.user_uuid ?? "").trim()).filter(Boolean);
        const rated = await this.ratedSkillsByUser(tenantDB, String(campaign?.company_uuid), uuids);
        const routing = this.campaignRoutingOf(campaign);
        return uuids.filter((uuid) => (0, SkillRouting_1.heldSkillIds)(rated.get(uuid), routing).includes(String(skillId)));
    }
    /**
     * GET /campaign/:id/skill-coverage - per skill named by an open lead, how
     * many leads there are and how many team members hold it at the bar; and
     * the leads nobody on the team can take. Company-scoped: another
     * company's campaign id is "not found".
     */
    static async skillCoverage(campaignId, userData) {
        if (!mongoose_1.default.Types.ObjectId.isValid(String(campaignId ?? ""))) {
            throw new HttpException_1.HttpException(422, "The provided campaign ID is invalid.");
        }
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const tenantDB = await this.getTenantDBFromUser(userData);
        const campaignObjectId = new mongoose_1.default.Types.ObjectId(String(campaignId));
        const companyUuid = String(userData?.company_uuid ?? "");
        const campaign = await mainDB.models.campaign
            .findOne({ _id: campaignObjectId, company_uuid: companyUuid }, { members: 1, company_uuid: 1, "settings.routing": 1 })
            .lean();
        if (!campaign) {
            throw new HttpException_1.HttpException(404, "Campaign does not exist.");
        }
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const groups = await CampaignNumberModel.aggregate([
            {
                $match: {
                    campaignId: campaignObjectId,
                    company_uuid: companyUuid,
                    required_skill_id: { $nin: [null, ""] },
                    requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED", "IN_PROCESS", "PAUSED"] },
                    isDnc: { $ne: true },
                },
            },
            { $group: { _id: "$required_skill_id", name: { $first: "$required_skill_name" }, leads: { $sum: 1 } } },
        ]);
        const members = (Array.isArray(campaign?.members) ? campaign.members : [])
            .map((member) => String(member?.user_uuid ?? "").trim())
            .filter(Boolean);
        const rated = await this.ratedSkillsByUser(tenantDB, companyUuid, members);
        return (0, SkillRouting_1.skillCoverage)(groups.map((group) => ({ skill_id: String(group?._id ?? ""), name: String(group?.name ?? ""), leads: Number(group?.leads) || 0 })), rated, this.campaignRoutingOf(campaign));
    }
    static async campaignSkipLead(requestData, userData) {
        try {
            const { campaignId, campaignNumberId, next_action } = requestData;
            const skipStatus = ["SKIPPED", "NOT_DIALED"].includes(String(next_action?.status || "").toUpperCase()) ? String(next_action?.status).toUpperCase() : null;
            const skipDwell = Number.isFinite(Number(next_action?.duration))
                ? Math.max(0, Math.round(Number(next_action?.duration)))
                : null;
            const requestedDispositionId = /^[0-9a-fA-F]{24}$/.test(String(next_action?.dispositionId || ""))
                ? String(next_action?.dispositionId)
                : null;
            const tenantDB = await this.getTenantDBFromUser(userData);
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const CampaignModel = mainDB.models.campaign;
            const CampaignMemberAnalyticsModel = mainDB.models.campaign_member_analytics;
            const existingLead = await CampaignNumberModel.findById(campaignNumberId, { assignedTo: 1, startExecutionDate: 1, requestStatus: 1, remainingCallAttempts: 1, required_skill_id: 1, required_skill_name: 1 });
            if (!existingLead) {
                console.error("[campaignSkipLead] Lead not found", campaignNumberId);
                throw new HttpException_1.HttpException(404, "Campaign lead not found.");
            }
            const previousAssignedTo = existingLead.assignedTo;
            /* declineDispositions and agentDisposition are needed to accept and
               name a skip reason; without them in this projection every reason
               was silently dropped, which the end-to-end test caught. */
            const campaignDetail = await CampaignModel.findById(campaignId, { dialerSetting: 1, dialMethod: 1, declineDispositions: 1, agentDisposition: 1, members: 1, company_uuid: 1, "settings.routing": 1 }).lean();
            const { shouldUpdate: shouldUpdateStartExecutionDate, nextStartExecutionDate } = this.getNextStartExecutionDate(campaignDetail?.dialerSetting, existingLead?.startExecutionDate, Math.max(0, Number(campaignDetail?.dialerSetting?.max_attempt_per_record || 0) - Number(existingLead?.remainingCallAttempts ?? campaignDetail?.dialerSetting?.max_attempt_per_record ?? 0)));
            await this.releaseLeadReservation(CampaignNumberModel, campaignNumberId);
            if (this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod)) {
                const setPayload = {
                    assignedTo: null,
                    requestStatus: existingLead?.requestStatus === "IN_PROCESS"
                        ? "SCHEDULED"
                        : existingLead?.requestStatus,
                };
                if (shouldUpdateStartExecutionDate) {
                    setPayload.startExecutionDate = nextStartExecutionDate;
                }
                if (skipStatus)
                    setPayload.lastSkipStatus = skipStatus;
                if (skipDwell !== null)
                    setPayload.lastSkipDwellSeconds = skipDwell;
                /* A skip reason is only accepted if the campaign offers it. The
                   name is taken from the campaign's own disposition list, not
                   from the client, so a report cannot be fed a made-up label. */
                const offered = Array.isArray(campaignDetail?.declineDispositions)
                    ? campaignDetail.declineDispositions.map(String)
                    : [];
                if (requestedDispositionId && offered.includes(requestedDispositionId)) {
                    const match = (Array.isArray(campaignDetail?.agentDisposition) ? campaignDetail.agentDisposition : [])
                        .find((d) => String(d?._id || "") === requestedDispositionId);
                    setPayload.lastSkipDispositionId = requestedDispositionId;
                    setPayload.lastSkipDispositionName = String(match?.disposition?.name || "").trim() || null;
                }
                await CampaignNumberModel.updateOne({ _id: campaignNumberId }, { $set: setPayload });
                await this.syncCampaignMemberAnalyticsModel(campaignId.toString(), userData);
                return true;
            }
            console.log("[campaignSkipLead] Previous assigned user", previousAssignedTo);
            const memberFilter = {
                campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
            };
            if (previousAssignedTo) {
                memberFilter.user_uuid = { $ne: previousAssignedTo };
            }
            /* A lead that names a skill goes to a member who holds it at the
               campaign's bar. With nobody on the team holding it, it is left
               unassigned (its date bumped below) rather than handed to
               somebody who cannot take it. */
            const requiredSkillId = String(existingLead?.required_skill_id || "").trim();
            if (requiredSkillId) {
                const holders = await this.memberUuidsHoldingSkill(tenantDB, campaignDetail, requiredSkillId);
                memberFilter.user_uuid = { ...(memberFilter.user_uuid || {}), $in: holders };
            }
            const leastLoadedMember = await CampaignMemberAnalyticsModel.findOne(memberFilter, { user_uuid: 1, assignedLeads: 1 }).sort({ assignedLeads: 1 });
            if (!leastLoadedMember) {
                console.error("[campaignSkipLead] No eligible member found", memberFilter);
                if (shouldUpdateStartExecutionDate) {
                    await CampaignNumberModel.updateOne({ _id: campaignNumberId }, { $set: { startExecutionDate: nextStartExecutionDate } });
                }
                // throw new HttpException(
                //   404,
                //   "No eligible campaign member found for reassignment."
                // );
                return true;
            }
            const setPayload = {
                assignedTo: leastLoadedMember.user_uuid,
            };
            if (shouldUpdateStartExecutionDate) {
                setPayload.startExecutionDate = nextStartExecutionDate;
            }
            await CampaignNumberModel.updateOne({ _id: campaignNumberId }, { $set: setPayload });
            await this.syncCampaignMemberAnalyticsModel(campaignId.toString(), userData);
            return true;
        }
        catch (error) {
            console.error("[campaignSkipLead] Error occurred", {
                message: error.message,
                stack: error.stack,
            });
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static previewOwnerCache = new Map();
    static async previewCampaignOwner(campaignId, mainDB, nowMs) {
        const cached = this.previewOwnerCache.get(campaignId);
        if (cached && cached.until > nowMs)
            return cached.company_uuid;
        const CampaignModel = mainDB.models.campaign;
        const campaign = CampaignModel ? await CampaignModel.findById(campaignId).select("company_uuid").lean() : null;
        if (!campaign)
            return null;
        if (this.previewOwnerCache.size > 5000)
            this.previewOwnerCache.clear();
        const owner = String(campaign?.company_uuid ?? "");
        this.previewOwnerCache.set(campaignId, { company_uuid: owner, until: nowMs + 60000 });
        return owner;
    }
    /* One preview-event row from the browser. What is checked, and why, is
       in services/previewEventGuard.ts: shape and bounds, then the campaign
       must belong to the sender's company, then the sender's rate. */
    static async recordPreviewEvent(req, userDetail) {
        const nowMs = Date.now();
        const checked = (0, previewEventGuard_1.validatePreviewEvent)(req, nowMs);
        if (!checked.ok)
            return { ok: false, message: checked.message };
        const value = checked.value;
        const rateKey = `${userDetail.company_uuid}:${userDetail.user_uuid}`;
        if (!previewEventGuard_1.previewEventLimiter.allow(rateKey, nowMs)) {
            const refused = previewEventGuard_1.previewEventLimiter.refusedToLog(rateKey, nowMs);
            if (refused)
                console.warn(`[preview-events] ${refused} events from ${rateKey} refused in the last minute: over the rate`);
            return { ok: false, message: "too many preview events; slow down" };
        }
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const Events = mainDB.models.campaign_preview_events;
        if (!Events)
            return { ok: false, message: "campaign_preview_events model is not registered" };
        const owner = await this.previewCampaignOwner(value.campaign_id, mainDB, nowMs);
        if (owner === null)
            return { ok: false, message: "campaign not found" };
        if (!(0, previewEventGuard_1.campaignBelongsTo)({ company_uuid: owner }, userDetail.company_uuid)) {
            console.warn(`[preview-events] ${rateKey} sent an event for campaign ${value.campaign_id}, which is not theirs`);
            return { ok: false, message: "campaign not found" };
        }
        await Events.create({
            company_uuid: userDetail.company_uuid,
            campaign_id: value.campaign_id,
            user_uuid: userDetail.user_uuid,
            extension: String(userDetail.extension ?? ""),
            domain: String(userDetail.domain ?? ""),
            event: value.event,
            seconds: value.seconds,
            contact_id: value.contact_id,
            campaign_number_id: value.campaign_number_id,
            reason: value.reason || "", /* MCM_PREVIEW_REASON_V1 */
            at: value.at,
        });
        return { ok: true, event: value.event, seconds: value.seconds, reason: value.reason || "" };
    }
    /**
     * The queue-agent rows a campaign save inserts for its members. Each row
     * starts in the duty the person is in on their other queues (Logged Out
     * when they have none) and keeps the join they already made to this
     * campaign; a save never invents "Available" (helpers/DialerGating).
     */
    static async campaignQueueAgentRows(QueueAgentModel, queueUuid, members, domain) {
        const nowSec = Math.floor(Date.now() / 1000);
        const userUuids = (Array.isArray(members) ? members : [])
            .map((member) => String(member?.user_uuid ?? "").trim())
            .filter(Boolean);
        const rows = userUuids.length
            ? await QueueAgentModel.find({ "user_detail.user_uuid": { $in: userUuids } })
                .select("queue_uuid status state last_status_change break_reason campaign_joined_at user_detail.user_uuid")
                .lean()
            : [];
        const byUser = (0, DialerGating_1.rowsByUser)(rows);
        const here = (row) => String(row?.queue_uuid ?? "") === String(queueUuid ?? "");
        return (Array.isArray(members) ? members : []).map((member) => {
            const mine = byUser.get(String(member?.user_uuid ?? "").trim()) || [];
            return (0, DialerGating_1.campaignAgentRow)({
                member,
                queueUuid,
                domain,
                rowsElsewhere: mine.filter((row) => !here(row)),
                previousRowHere: mine.find((row) => here(row)),
                nowSec,
            });
        });
    }
    /**
     * Join and leave stamp the person's row on the campaign's queue, so the
     * dialer knows who is actually on the campaign. Nothing about duty is
     * touched. Campaigns without a queue (preview) have no row to stamp.
     */
    static async markCampaignJoin(campaignId, userUuid, joined) {
        const campaign = String(campaignId ?? "").trim();
        const user = String(userUuid ?? "").trim();
        if (!campaign || !user)
            return 0;
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const QueueModel = mainDB.models.queues;
        const QueueAgentModel = mainDB.models.Agent;
        const queue = await QueueModel.findOne({ campaign_uuid: campaign }, { _id: 1 }).lean();
        if (!queue?._id)
            return 0;
        const result = await QueueAgentModel.updateMany({ queue_uuid: queue._id, "user_detail.user_uuid": user }, { $set: joined ? (0, DialerGating_1.joinSet)(Math.floor(Date.now() / 1000)) : DialerGating_1.LEAVE_SET });
        return Number(result?.modifiedCount) || 0;
    }
    static async campaignEventLogs(req) {
        try {
            let { campaignDetail, eventType } = req;
            const userDetail = CommonHelper_1.default.createUserObject(req);
            /* A preview event from the browser (lead offered / skipped / dialled,
               wrap-up ended) rides the same socket event as the join roster but
               is its own row in campaign_preview_events; see that model. */
            if (eventType === "PREVIEW_EVENT") {
                return this.recordPreviewEvent(req, userDetail);
            }
            campaignDetail = {
                ...campaignDetail,
                companyId: userDetail.company_uuid,
            };
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignEventLogModel = mainDB.models.campaign_event_logs;
            const UserSessionModel = mainDB.models.user_session;
            if (eventType === "INSERT") {
                await CampaignEventLogModel.findOneAndUpdate({
                    "campaignDetail.campaignId": campaignDetail?.campaignId,
                    userDetail: {
                        $not: {
                            $elemMatch: { user_uuid: userDetail.user_uuid },
                        },
                    },
                }, {
                    $setOnInsert: {
                        campaignDetail: campaignDetail,
                    },
                    $push: {
                        userDetail: userDetail,
                    },
                }, {
                    upsert: true,
                    returnDocument: "after",
                });
            }
            if (eventType === "DELETE") {
                await CampaignEventLogModel.updateOne({ "campaignDetail.campaignId": campaignDetail?.campaignId }, {
                    $pull: {
                        userDetail: { user_uuid: userDetail.user_uuid },
                    },
                });
            }
            /* The join is what the dialer gates on (helpers/DialerGating):
               stamp or clear it on the person's row of the campaign's queue. */
            if (eventType === "INSERT" || eventType === "DELETE") {
                try {
                    await this.markCampaignJoin(campaignDetail?.campaignId, userDetail?.user_uuid, eventType === "INSERT");
                }
                catch (error) {
                    console.error("CampaignRepository ~ markCampaignJoin ~ error:", error?.message || error);
                }
            }
            const getfetchDetail = await CampaignEventLogModel.find({
                "campaignDetail.companyId": userDetail.company_uuid,
            }).lean();
            // If no campaign found, return early
            if (!getfetchDetail?.length) {
                return [];
            }
            // Fetch all user sessions for this company
            const userSessions = await UserSessionModel.find({
                companyUuid: userDetail.company_uuid,
                online: true,
            })
                .select("socketId -_id")
                .lean();
            const allSocketIds = userSessions.flatMap((s) => Array.isArray(s.socketId) ? s.socketId : s.socketId ? [s.socketId] : []);
            //  Remove duplicates
            const uniqueSocketIds = [...new Set(allSocketIds)];
            // Emit to all socket IDs
            if (uniqueSocketIds.length > 0) {
                await NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                    socketId: uniqueSocketIds,
                    emitter: "campaign-global-event-logs",
                    payload: getfetchDetail,
                });
            }
            // Return the fetched campaign details
            return getfetchDetail;
        }
        catch (error) {
            console.error("CampaignRepository ~ campaignEventLogs ~ error:", error);
            return {
                message: error.message,
            };
        }
    }
    static async campaignLeadWrap(req, userData) {
        try {
            const type = String(req?.type || "").toUpperCase();
            const campaignId = req?.campaignId;
            const campaignNumberId = req?.campaignNumberId;
            if (!["CONNECTING", "RINGING", "ANSWERED"].includes(type)) {
                return {
                    success: false,
                    message: "type must be CONNECTING, RINGING or ANSWERED",
                };
            }
            if (!campaignId || !campaignNumberId) {
                return {
                    success: false,
                    message: "campaignId and campaignNumberId are required",
                };
            }
            if (!mongoose_1.default.Types.ObjectId.isValid(campaignId) ||
                !mongoose_1.default.Types.ObjectId.isValid(campaignNumberId)) {
                return {
                    success: false,
                    message: "Invalid campaignId or campaignNumberId",
                };
            }
            const campaignObjectId = new mongoose_1.default.Types.ObjectId(campaignId);
            const campaignNumberObjectId = new mongoose_1.default.Types.ObjectId(campaignNumberId);
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const campaignDetail = await CampaignModel.findById(campaignObjectId, { dialerSetting: 1 }).lean();
            if (!campaignDetail) {
                return {
                    success: false,
                    message: "Campaign not found",
                };
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignNumberModel = tenantDB.models.campaign_number;
            if (type === "ANSWERED") {
                const updateResult = await CampaignNumberModel.updateOne({
                    _id: campaignNumberObjectId,
                    campaignId: campaignObjectId,
                }, {
                    $set: {
                        requestStatus: "COMPLETED",
                        startExecutionDate: null,
                    },
                });
                if (!updateResult?.matchedCount) {
                    return {
                        success: false,
                        message: "Campaign number not found",
                    };
                }
                await this.releaseLeadReservation(CampaignNumberModel, campaignNumberObjectId);
                return {
                    success: true,
                    message: "Campaign number marked as COMPLETED",
                };
            }
            const campaignNumber = await CampaignNumberModel.findOne({
                _id: campaignNumberObjectId,
                campaignId: campaignObjectId,
            }, { startExecutionDate: 1, requestStatus: 1, sipcallDetail: 1 }).lean();
            if (!campaignNumber) {
                return {
                    success: false,
                    message: "Campaign number not found",
                };
            }
            const terminalStatuses = new Set([
                "COMPLETED",
                "ATTEMPT_LIMIT_EXHAUSTED",
            ]);
            const currentRequestStatus = String(campaignNumber?.requestStatus || "");
            const existingSipcallDetail = Array.isArray(campaignNumber?.sipcallDetail)
                ? campaignNumber.sipcallDetail
                : [];
            const sameCallLegAlreadyRecorded = Boolean(req?.sipcallID) &&
                existingSipcallDetail.some((entry) => entry?.sipcallId === req?.sipcallID);
            // Don't let CONNECTING/RINGING override terminal state
            // or regress same call leg after terminal webhook processing.
            if (type !== "ANSWERED" &&
                (terminalStatuses.has(currentRequestStatus) || sameCallLegAlreadyRecorded)) {
                return {
                    success: true,
                    message: `${type} ignored for terminal/already-processed call leg`,
                    startExecutionDate: campaignNumber?.startExecutionDate || null,
                    requestStatus: currentRequestStatus || null,
                };
            }
            const { shouldUpdate: shouldIncreaseStartExecutionDate, nextStartExecutionDate, } = this.getNextStartExecutionDate(campaignDetail?.dialerSetting, campaignNumber?.startExecutionDate);
            const setPayload = {};
            if (shouldIncreaseStartExecutionDate) {
                setPayload.startExecutionDate = nextStartExecutionDate;
            }
            if (type === "RINGING") {
                setPayload.requestStatus = "IN_PROCESS";
            }
            const updateResult = await CampaignNumberModel.updateOne({
                _id: campaignNumberObjectId,
                campaignId: campaignObjectId,
            }, {
                ...(Object.keys(setPayload).length ? { $set: setPayload } : {}),
            });
            if (!updateResult?.matchedCount) {
                return {
                    success: false,
                    message: "Campaign number not found",
                };
            }
            /* A call for this lead is in flight. Hold it for the agent until the
               outcome is reported (contactActivityCallSave winds the hold back
               to the preview window) or the hour runs out, so a five-minute
               conversation can no longer outlive the reservation and have the
               same customer offered to the next idle agent (forensics 6.3). */
            await this.holdLeadForAgent(CampaignNumberModel, campaignNumberObjectId, userData?.user_uuid, this.CALL_IN_FLIGHT_LOCK_SECONDS);
            return {
                success: true,
                message: type === "RINGING"
                    ? "RINGING handled and number set to IN_PROCESS"
                    : "CONNECTING handled",
                startExecutionDate: nextStartExecutionDate,
            };
        }
        catch (error) {
            console.error("CampaignRepository ~ campaignLeadWrap ~ error:", error);
            return {
                message: error.message,
            };
        }
    }
    static async contactActivityCallSave(request) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const { campaign: CampaignModel } = mainDB.models;
            /* One word for "answered", whoever is reporting (engine, switch,
               browser). Every count downstream tests systemDisposition for
               exactly ANSWERED; see services/dialer/outcomeWords.ts. */
            request.hangupCause = normalizeOutcomeWord(request?.hangupCause);
            const existingUserDetail = request?.userDetail && typeof request.userDetail === "object" ? request.userDetail : {};
            request.userDetail = {
                ...existingUserDetail,
                company_uuid: existingUserDetail?.company_uuid ?? request?.company_uuid ?? request?.accountcode ?? null,
                user_uuid: existingUserDetail?.user_uuid ?? request?.user_uuid ?? request?.user?.user_uuid ?? null,
                first_name: existingUserDetail?.first_name ?? request?.user?.first_name ?? request?.user?.firstName ?? null,
                last_name: existingUserDetail?.last_name ?? request?.user?.last_name ?? request?.user?.lastName ?? null,
                email: existingUserDetail?.email ?? request?.user?.email ?? null,
            };
            /* The switch's own outcome report names the campaign and the lead
               but carries no company or domain (esl-manager's call-end payload
               has neither). Those reports used to die here as "Missing
               company_uuid or domain" and the call was simply never stored.
               The campaign record knows both, so it answers for the caller. */
            const tenantDomainKnown = Boolean(request.userDetail?.domain || request?.domain);
            if ((!request.userDetail.company_uuid || !tenantDomainKnown) && request?.value && mongoose_1.default.Types.ObjectId.isValid(String(request.value))) {
                const owningCampaign = await CampaignModel.findById(request.value, { company_uuid: 1, domain: 1 }).lean();
                if (owningCampaign) {
                    request.userDetail.company_uuid = request.userDetail.company_uuid || owningCampaign.company_uuid || null;
                    if (!tenantDomainKnown && owningCampaign.domain) {
                        request.userDetail.domain = owningCampaign.domain;
                        request.domain = owningCampaign.domain;
                    }
                    console.warn(`[contactActivityCallSave] company/domain filled from campaign ${String(request.value)} (reporter sent none; sipcallID ${String(request?.sipcallID || "")})`);
                }
            }
            request.company_uuid = request.userDetail.company_uuid;
            request.user_uuid = request.userDetail.user_uuid;
            const userData = CommonHelper_1.default.callActivityUserObject(request);
            const companyId = userData?.company_uuid ? String(userData.company_uuid) : null;
            let userId = userData?.user_uuid ? String(userData.user_uuid) : null;
            const isCampaignType = String(request?.type || "").toUpperCase() === "CAMPAIGN";
            let campaignId = isCampaignType && request?.value && mongoose_1.default.Types.ObjectId.isValid(request.value)
                ? new mongoose_1.default.Types.ObjectId(request.value)
                : null;
            const campaignNumberId = request?.CampaignNumberUuid ? new mongoose_1.default.Types.ObjectId(request.CampaignNumberUuid) : null;
            const callReceivers = [];
            const agentDetail = CommonHelper_1.default.createAgentDetail(request, userData);
            if (userId) {
                callReceivers.push(agentDetail);
            }
            if (userData?.connectionTenant) {
                /* The agent the call-log row already named before this report, so a
                   person is credited for a call once, not once per report. */
                let previousLogAgentUserId = null;
                let totalRetries = 0;
                const tenantDB = await this.getTenantDBFromUser(userData);
                const { campaign_number: CampaignNumberModel, campaign_call_logs: CampaignCallLogModel } = tenantDB.models;
                const normalizedSipcallId = String(request?.sipcallID || "").trim();
                const normalizedTranscriptedFile = String(request?.transcriptedFile || "").trim();
                const normalizedRecordfile = String(request?.recordfile || "").trim();
                /** For add/update transcript, record file (Start) **/
                if (normalizedSipcallId) {
                    const sipCallAssetUpdatePayload = {};
                    if (normalizedTranscriptedFile) {
                        sipCallAssetUpdatePayload.transcriptedFile = normalizedTranscriptedFile;
                    }
                    if (normalizedRecordfile) {
                        sipCallAssetUpdatePayload.recordfile = normalizedRecordfile;
                    }
                    if (Object.keys(sipCallAssetUpdatePayload).length) {
                        await Promise.all([
                            CampaignNumberModel.updateMany({ "sipcallDetail.sipcallId": normalizedSipcallId }, { $set: sipCallAssetUpdatePayload }),
                            CampaignCallLogModel.updateMany({ sipcallID: normalizedSipcallId }, { $set: sipCallAssetUpdatePayload }),
                        ]);
                    }
                }
                /** For add/update transcript, record file (End) **/
                // Some predictive webhooks send extension in `value` (not campaign ObjectId).
                // In that case, recover campaignId from CampaignNumberUuid so downstream status updates still run.
                if (!campaignId && campaignNumberId) {
                    const campaignNumberMeta = await CampaignNumberModel.findById(campaignNumberId, { campaignId: 1 }).lean();
                    campaignId = campaignNumberMeta?.campaignId
                        ? new mongoose_1.default.Types.ObjectId(campaignNumberMeta.campaignId)
                        : null;
                }
                /* A report that names the agent by extension only (the switch's
                   outcome webhook does): the campaign member with that extension
                   is the person, so the call log, the lead's agentActivity and
                   the per-agent figures can name them. */
                const reportedExtension = String(request?.extension || "").trim();
                if (!userId && campaignId && reportedExtension) {
                    const memberCampaign = await CampaignModel.findOne({ _id: campaignId }, { members: 1 }).lean();
                    const member = (Array.isArray(memberCampaign?.members) ? memberCampaign.members : [])
                        .find((item) => item && typeof item === "object" && String(item?.extension || "").trim() === reportedExtension);
                    if (member?.user_uuid) {
                        userId = String(member.user_uuid);
                        callReceivers.push({
                            ...agentDetail,
                            user_uuid: userId,
                            first_name: member?.first_name ?? agentDetail.first_name,
                            last_name: member?.last_name ?? agentDetail.last_name,
                            extension: reportedExtension,
                        });
                    }
                }
                const billedDuration = Number(request?.duration ?? request?.duration ?? request?.duration ?? 0);
                const billedSecond = Number(request?.billsec ?? request?.billsec ?? request?.billsec ?? 0);
                const answered = billedSecond > 0;
                const normalizedRequestStatus = request?.status ? String(request.status).toUpperCase() : "";
                const getStatus = ["COMPLETED", "COMPLETE"].includes(normalizedRequestStatus) ? "COMPLETED" : normalizedRequestStatus;
                const agentDisconnectCallStatus = answered && !request?.extension?.trim() && ["ANSWERED", "ANSWER"].includes(normalizedRequestStatus);
                let shouldUpdateAnalytics = false;
                const normalizedCallId = String(request?.callID || "").trim();
                const contactActivityData = {
                    domain: request?.domain,
                    type: request?.type,
                    value: request?.value,
                    name: request?.name,
                    phone: request?.phone,
                    direction: request?.direction,
                    didNumber: request?.didNumber,
                    didName: request?.didName,
                    time: request?.time,
                    status: (agentDisconnectCallStatus) ? "AGENT_ABANDONED" : request?.hangupCause,
                    duration: billedDuration,
                    billsec: (agentDisconnectCallStatus) ? 0 : billedSecond,
                    accountcode: request?.accountcode,
                    extension: request?.extension,
                    sipcallID: normalizedSipcallId || null,
                    callID: normalizedCallId || null,
                    campaignId: campaignId ? campaignId.toString() : request?.value || null,
                    category: request?.category,
                    contactType: request?.contactType,
                    campaignType: request?.CampaignType,
                    contactId: request?.ContactUUID,
                    campaignNumberId: request?.CampaignNumberUuid,
                    isVoicemail: request?.isVoicemail,
                    recordfile: request?.recordfile,
                    transcriptedFile: request?.transcriptedFile,
                    source: "Contact",
                    agent: callReceivers[0],
                    agentDetail,
                };
                if (campaignId && campaignNumberId) {
                    if (normalizedSipcallId) {
                        /* A second report for the same call (its other leg, the switch after
                           the engine, a retried post) may only make the stored row MORE
                           answered, never less (helpers/LeadOutcome.moreAnsweredReport).
                           The agent and the media a report names are kept whichever way;
                           an agent already on the row is not blanked by a report that
                           names nobody. */
                        const priorLog = await CampaignCallLogModel.findOne({ sipcallID: normalizedSipcallId }, { status: 1, billsec: 1, isVoicemail: 1, extension: 1, agent: 1 }).lean();
                        const refreshLogOutcome = (0, LeadOutcome_1.moreAnsweredReport)(priorLog, {
                            status: contactActivityData.status,
                            billsec: contactActivityData.billsec,
                            isVoicemail: contactActivityData.isVoicemail,
                            amdResult: request?.amdResult,
                        });
                        const priorAgent = firstAgentOf(priorLog?.agent);
                        const priorHadAgent = Boolean(String(priorLog?.extension || priorAgent?.extension || "").trim());
                        const namesAgent = Boolean(String(request?.extension || "").trim()) || Boolean(userId);
                        const logSet = refreshLogOutcome
                            ? { ...contactActivityData }
                            : Object.fromEntries(Object.entries(contactActivityData).filter(([key]) => !OUTCOME_LOG_FIELDS.includes(key)));
                        if (priorHadAgent && !namesAgent) {
                            delete logSet.extension;
                            delete logSet.agent;
                            delete logSet.agentDetail;
                        }
                        if (priorLog && !refreshLogOutcome) {
                            console.log(`[campaign] call ${normalizedSipcallId} reported again as ${contactActivityData.status}/${contactActivityData.billsec}s: the stored ${priorLog.status}/${Number(priorLog.billsec) || 0}s stands`);
                        }
                        previousLogAgentUserId = String(priorAgent?.user_uuid || "").trim() || null;
                        await CampaignCallLogModel.findOneAndUpdate({ sipcallID: normalizedSipcallId }, { $set: logSet }, {
                            upsert: true,
                            returnDocument: "after",
                            runValidators: true,
                            setDefaultsOnInsert: true,
                        });
                    }
                    /* ------------------ CAMPAIGN NUMBER LOGIC ------------------ */
                    if (isCampaignType) {
                        const campaignDetail = await CampaignModel.findOne({ _id: campaignId }, { dialMethod: 1, dialerSetting: 1 }).lean();
                        const campaignNumber = await CampaignNumberModel.findOne({ _id: campaignNumberId }, {
                            remainingCallAttempts: 1,
                            totalCallAttempts: 1,
                            startExecutionDate: 1,
                            requestStatus: 1,
                            agentActivity: 1,
                            sipcallDetail: 1,
                            disposition: 1,
                            systemDisposition: 1,
                            billSec: 1,
                            isVoicemail: 1,
                        }).lean();
                        if (campaignDetail && campaignNumber) {
                            totalRetries = (campaignNumber.totalCallAttempts || 0) >= 1 ? 1 : 0;
                            /* The live board hears about every reported call, whoever placed
                               it: a preview call the browser dialled never reaches the engine
                               through the switch events, so its counters and dial log stayed
                               at zero while the Outcomes tab counted the call. */
                            this.reportCallToLiveBoard(campaignId, contactActivityData);
                            const { dialMethod, dialerSetting } = campaignDetail;
                            const maxAttempts = ["PREVIEW", "PROGRESSIVE", "PREDICTIVE"].includes(dialMethod)
                                ? Number(dialerSetting?.max_attempt_per_record || 0) : 0;
                            const retryPeriod = dialerSetting?.default_retry_period || 0;
                            const existingSipcallDetail = Array.isArray(campaignNumber.sipcallDetail) ? campaignNumber.sipcallDetail : [];
                            /* Answered = a person picked up: the switch says the call completed
                               with talk time and detection did not say machine. One rule for
                               every reader and writer of a lead's outcome: helpers/LeadOutcome. */
                            const answeredCall = (0, LeadOutcome_1.isAnsweredCall)({
                                status: getStatus,
                                billsec: agentDisconnectCallStatus ? 0 : billedSecond,
                                isVoicemail: request?.isVoicemail,
                                amdResult: request?.amdResult,
                            });
                            // Guard retry counters so each sipcallID consumes at most one attempt.
                            const sipcallAlreadyProcessed = normalizedSipcallId
                                ? existingSipcallDetail.some((entry) => entry?.sipcallId === normalizedSipcallId)
                                : false;
                            /* An attempt is spent only when the number was actually
                               reached. A carrier 503, a router refusal or a cancel
                               before the far end rang leaves the three attempts
                               where they were (forensics 6.6). */
                            const farEndReached = this.callReachedFarEnd({
                                status: getStatus,
                                billsec: agentDisconnectCallStatus ? 0 : billedSecond,
                                duration: billedDuration,
                                hangupCause: request?.hangupCause,
                                hints: request,
                            });
                            const canConsumeAttempt = maxAttempts > 0 && Number(campaignNumber.remainingCallAttempts) > 0 && !sipcallAlreadyProcessed && farEndReached;
                            /* On a second report the stored outcome is the truth unless this
                               report is more answered than it: an abandon must never turn a
                               conversation back, and a leg's queue wait must never turn an
                               abandon into a conversation. */
                            const storedOutcome = { status: campaignNumber.systemDisposition, billsec: campaignNumber.billSec, isVoicemail: campaignNumber.isVoicemail };
                            const storedLeadAnswered = sipcallAlreadyProcessed && (0, LeadOutcome_1.isAnsweredCall)(storedOutcome);
                            const refreshLeadOutcome = !sipcallAlreadyProcessed || (0, LeadOutcome_1.moreAnsweredReport)(storedOutcome, {
                                status: getStatus,
                                billsec: agentDisconnectCallStatus ? 0 : billedSecond,
                                isVoicemail: request?.isVoicemail,
                                amdResult: request?.amdResult,
                            });
                            const answeredForSettlement = answeredCall || storedLeadAnswered;
                            const agentActivityArray = Array.isArray(campaignNumber.agentActivity) ? campaignNumber.agentActivity : [];
                            if (callReceivers[0]) {
                                callReceivers[0].agentCallStatus = answeredCall ? "ANSWERED" : request?.hangupCause;
                                callReceivers[0].executionDate = new Date();
                            }
                            /* The label the agent gave THIS call, if any. The wrap-up screen
                               saves it under the call's sip id and may have done so before this
                               report arrived; a label from an earlier call says nothing about
                               this one. */
                            const CallNotesWithDispositionModel = tenantDB.models.call_notes_with_disposition;
                            const noteRow = normalizedSipcallId && CallNotesWithDispositionModel
                                ? await CallNotesWithDispositionModel.findOne({ sipCallId: normalizedSipcallId }, { disposition: 1 }).lean()
                                : null;
                            const callEndedAt = request?.time ? new Date(request.time).getTime() : Date.now();
                            const callStartedAt = Number.isFinite(callEndedAt) ? new Date(callEndedAt - Math.max(0, billedDuration) * 1000) : null;
                            const label = (0, LeadOutcome_1.dispositionForCall)({
                                noteDisposition: noteRow?.disposition,
                                leadDisposition: campaignNumber.disposition,
                                callStartedAt,
                            });
                            const remainingAttempts = canConsumeAttempt
                                ? Number(campaignNumber.remainingCallAttempts) - 1
                                : Number(campaignNumber.remainingCallAttempts || 0);
                            const attemptsMade = Number(campaignNumber.totalCallAttempts || 0) + (canConsumeAttempt ? 1 : 0);
                            /* Finished, try again, or out of attempts - by the one rule. */
                            const settlement = (0, LeadOutcome_1.settleLead)({
                                answered: answeredForSettlement,
                                disposition: label,
                                attemptsLeft: remainingAttempts,
                                maxAttempts,
                                currentStatus: campaignNumber.requestStatus,
                                currentStartExecutionDate: campaignNumber.startExecutionDate,
                            });
                            /* The wait before the next try: by outcome, then the ladder, then
                               the campaign default. */
                            const delay = this.retryDelayFor(dialerSetting, Math.max(1, attemptsMade), (0, LeadOutcome_1.retryOutcomeFor)(getStatus, request?.hangupCause, answeredCall));
                            /* A call that never reached the number gets its own, longer
                               ladder (5, 15, 60 minutes) and is parked with a reason
                               after ten of them, so a broken route neither burns the
                               lead's attempts nor loops for ever. */
                            const unreachedTries = farEndReached || sipcallAlreadyProcessed || answeredForSettlement
                                ? 0
                                : Number(campaignNumber.unreachedAttempts || 0) + 1;
                            const unreachedPark = unreachedTries > this.MAX_UNREACHED_RETRIES;
                            const unreachedRetry = unreachedTries > 0 && !unreachedPark && settlement.retry;
                            const retryAt = unreachedRetry
                                ? this.unreachedRetryAt(unreachedTries)
                                : settlement.retry
                                    ? (0, moment_1.default)().add(delay.period > 0 ? delay.period : Number(retryPeriod), delay.unit).toDate()
                                    : null;
                            const unreachedReason = unreachedPark
                                ? `${this.MAX_UNREACHED_RETRIES} calls in a row did not reach this number (last: ${String(request?.hangupCause || "unknown")}). Nothing more is tried until somebody looks at it.`
                                : unreachedTries > 0
                                    ? `The call did not reach this number (${String(request?.hangupCause || "unknown")}), so it did not count as an attempt. Try ${unreachedTries} of ${this.MAX_UNREACHED_RETRIES}.`
                                    : null;
                            const unreachedFields = unreachedTries > 0
                                ? { unreachedAttempts: unreachedTries, dialerUnreachedReason: unreachedReason }
                                : { unreachedAttempts: 0, dialerUnreachedReason: null };
                            /* A finished lead carries no date; a scheduled one carries the retry. */
                            const nextStartExecutionDate = (0, LeadOutcome_1.consistentDateFor)(settlement, retryAt, campaignNumber.startExecutionDate);
                            const updatedAgentActivity = [
                                ...new Map([...agentActivityArray, ...callReceivers].map((item) => [item.user_uuid, item])).values(),
                            ];
                            const outcomeFields = {
                                systemDisposition: (agentDisconnectCallStatus) ? "AGENT_ABANDONED" : request?.hangupCause,
                                billSec: (agentDisconnectCallStatus) ? 0 : billedSecond,
                                didNumber: request?.didNumber || null,
                                duration: billedDuration,
                                callEndTime: request?.time || null,
                                isVoicemail: request?.isVoicemail || null,
                                recordfile: request?.recordfile || null,
                                transcriptedFile: request?.transcriptedFile || null,
                                hangupCause: request?.hangupCause || null,
                                callStatus: answeredCall ? "ANSWERED" : "NO ANSWER",
                                agentActivity: updatedAgentActivity,
                                /* What the call's routing record says about the lead's skill, when
                                   the report carries one; a report without one leaves the earlier
                                   verdict alone (helpers/SkillRouting.skillMatchFromWebhook). */
                                skillMatch: (0, SkillRouting_1.skillMatchFromWebhook)(request) ?? campaignNumber?.skillMatch ?? null,
                            };
                            const isTerminal = (status) => LeadOutcome_1.TERMINAL_LEAD_STATUSES.includes(String(status || ""));
                            if (sipcallAlreadyProcessed) {
                                /* The same call reported again (its other leg, the switch after
                                   the engine, or a retried post): never spend a second attempt,
                                   and refresh what the call was only when this report is more
                                   answered than what is stored. A lead already over stays over;
                                   one still open may be finished by a label that arrived in
                                   between. */
                                const finishNow = settlement.requestStatus === "COMPLETED" && !isTerminal(campaignNumber.requestStatus);
                                const replaySet = refreshLeadOutcome
                                    ? { ...outcomeFields }
                                    : {
                                        agentActivity: updatedAgentActivity,
                                        ...(request?.recordfile ? { recordfile: request.recordfile } : {}),
                                        ...(request?.transcriptedFile ? { transcriptedFile: request.transcriptedFile } : {}),
                                    };
                                await CampaignNumberModel.updateOne({ _id: campaignNumberId }, {
                                    $set: {
                                        ...replaySet,
                                        ...(finishNow ? { requestStatus: "COMPLETED", startExecutionDate: null } : {}),
                                    },
                                });
                                if (finishNow) {
                                    await this.releaseLeadReservation(CampaignNumberModel, campaignNumberId);
                                }
                                console.log(`[campaign] lead ${campaignNumberId} call ${normalizedSipcallId} reported again: ${refreshLeadOutcome ? "outcome refreshed" : "stored outcome kept"} (on file ${storedLeadAnswered ? "answered" : "not answered"}, this report ${answeredCall ? "answered" : "not answered"} ${agentDisconnectCallStatus ? 0 : billedSecond}s); attempts unchanged${finishNow ? "; finished by the label" : ""}`);
                            }
                            else {
                                await CampaignNumberModel.updateOne({ _id: campaignNumberId }, {
                                    $set: {
                                        ...outcomeFields,
                                        sipcallDetail: [
                                            ...existingSipcallDetail,
                                            {
                                                sipcallId: normalizedSipcallId || null,
                                                callId: normalizedCallId || null,
                                                retryDate: settlement.retry ? nextStartExecutionDate : null,
                                            },
                                        ],
                                        requestStatus: settlement.requestStatus,
                                        remainingCallAttempts: remainingAttempts,
                                        totalCallAttempts: attemptsMade,
                                        startExecutionDate: nextStartExecutionDate,
                                        ...unreachedFields,
                                        ...(unreachedPark ? { requestStatus: "ERROR", startExecutionDate: null } : {}),
                                    },
                                });
                                if (isTerminal(settlement.requestStatus) || unreachedPark) {
                                    await this.releaseLeadReservation(CampaignNumberModel, campaignNumberId);
                                }
                                else {
                                    /* The call is over: wind the in-flight hold back to the
                                       ordinary preview window. The agent keeps the lead for
                                       their wrap-up and nothing else takes it meanwhile. */
                                    await this.endLeadCallHold(CampaignNumberModel, campaignNumberId, dialerSetting);
                                }
                                console.log(`[campaign] lead ${campaignNumberId} after call ${normalizedSipcallId || normalizedCallId || "?"}: ${unreachedPark ? "ERROR" : settlement.requestStatus} (${unreachedPark ? unreachedReason : settlement.reason}; attempts ${attemptsMade}${maxAttempts ? "/" + maxAttempts : ""}${unreachedTries > 0 ? "; the number was not reached, attempt not counted" : ""})`);
                            }
                            /* Per-agent figures for this call, once per call and agent, by the
                               one rule for "answered": the engine's own report names the agent
                               the board saw bridged; a later report naming an agent the first
                               did not is credited then. */
                            if (userId && previousLogAgentUserId !== userId) {
                                await this.creditAgentForCall(request, userId, answeredCall, agentDisconnectCallStatus ? 0 : billedSecond);
                            }
                            shouldUpdateAnalytics = true;
                            if (shouldUpdateAnalytics) {
                                /* The campaign is over only when no lead is still to call and
                                   none is in an agent's hands. */
                                await this.completeCampaignIfNothingLeft(CampaignModel, CampaignNumberModel, campaignId, companyId);
                                if (campaignId) {
                                    await this.queueOrRunCampaignAnalyticsSync(campaignId.toString(), userData, { refreshDncStatus: false });
                                }
                            }
                        }
                    }
                }
                /* ------------------ SOCKET EVENT ------------------ */
                // if (typeof request?.balance !== "undefined") {
                //     await NatsController.publishEvent("socket.emitSocketId", {
                //         socketId: request?.domain,
                //         emitter: "wallet-updated",
                //         payload: { amount: request?.balance },
                //     });
                // }
                return request;
            }
            return {};
        }
        catch (error) {
            console.error("[contactActivityCallSave] ERROR:", error);
            throw new HttpException_1.HttpException(422, error?.message);
        }
    }
    static async walletUpdateWebhook(request) {
        try {
            /* ------------------ SOCKET EVENT ------------------ */
            if (typeof request?.balance !== "undefined") {
                // Do not block webhook response on socket publish.
                void NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                    socketId: request?.domain,
                    emitter: "wallet-updated",
                    payload: { amount: request?.balance },
                }, 1500).catch((error) => {
                    console.error("🚀 ~ CampaignRepository ~ walletUpdateWebhook ~ socket ~ error:", error?.message || error);
                });
            }
            // Do not block webhook response on CRM sync.
            // void axios.post(
            //     `${secret.MAIN_API_URL}/crm/create-call-log`,
            //     request,
            //     {
            //         headers: { "Content-Type": "application/json" },
            //         timeout: 5000,
            //     },
            // ).catch((error: any) => {
            //     console.error("🚀 ~ CampaignRepository ~ walletUpdateWebhook ~ CRM ~ error:", error?.message || error)
            // });
            return request;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message);
        }
    }
    /**
     * Where a reported campaign call is handed to the live board. The dialer
     * engine registers itself here when it starts; without an engine (or a
     * board for the campaign) the call is simply not shown live - the stored
     * figures still count it. Never throws into the webhook.
     */
    static liveBoardSink = null;
    static reportCallToLiveBoard(campaignId, call) {
        const sink = this.liveBoardSink;
        if (typeof sink !== "function" || !campaignId) {
            return false;
        }
        try {
            sink(String(campaignId), call);
            return true;
        }
        catch (error) {
            console.error("[campaign] live board did not take the call:", error?.message || error);
            return false;
        }
    }
    /**
     * A campaign is over when no lead is still to call and none is in an
     * agent's hands (helpers/LeadOutcome.workLeftFilter). True when this call
     * closed the campaign.
     */
    static async completeCampaignIfNothingLeft(CampaignModel, CampaignNumberModel, campaignId, companyId) {
        if (!campaignId || !CampaignModel || !CampaignNumberModel) {
            return false;
        }
        const workLeft = await CampaignNumberModel.countDocuments((0, LeadOutcome_1.workLeftFilter)(campaignId, companyId));
        if (workLeft > 0) {
            return false;
        }
        const filter = { _id: campaignId, campaignStatus: { $ne: "COMPLETED" } };
        if (companyId) {
            filter.company_uuid = companyId;
        }
        const result = await CampaignModel.updateOne(filter, { $set: { campaignStatus: "COMPLETED", completedBy: "SYSTEM" } });
        const closed = Number(result?.modifiedCount ?? result?.nModified ?? 0) > 0;
        if (closed) {
            console.log(`[campaign] ${String(campaignId)} completed: nothing left to call`);
        }
        return closed;
    }
    /**
     * The opposite check: a label re-opened a lead (a callback the agent
     * booked, a "reach them again" label) on a campaign the SYSTEM had closed
     * because nothing was left. That closure is now wrong, so the campaign is
     * started again and the engine's next tick picks the lead up when it is
     * due. A campaign a person closed stays closed: their word, not the
     * system's. True when this call re-opened the campaign.
     */
    static async reopenCampaignIfWorkLeft(CampaignModel, CampaignNumberModel, campaignId, companyId) {
        if (!campaignId || !CampaignModel || !CampaignNumberModel) {
            return false;
        }
        const workLeft = await CampaignNumberModel.countDocuments((0, LeadOutcome_1.workLeftFilter)(campaignId, companyId));
        if (workLeft <= 0) {
            return false;
        }
        const filter = { _id: campaignId, campaignStatus: "COMPLETED", completedBy: "SYSTEM" };
        if (companyId) {
            filter.company_uuid = companyId;
        }
        const result = await CampaignModel.updateOne(filter, { $set: { campaignStatus: "PROCESSING", completedBy: null } });
        const reopened = Number(result?.modifiedCount ?? result?.nModified ?? 0) > 0;
        if (reopened) {
            console.log(`[campaign] ${String(campaignId)} started again: a label re-opened a lead after the campaign had closed`);
            const campaign = await CampaignModel.findOne({ _id: campaignId }, { name: 1, domain: 1, campaignStatus: 1, dialMethod: 1 }).lean();
            if (campaign?.domain) {
                void NatsController_1.NatsController.publishEvent("socket.emitRoom", {
                    socketId: String(campaign.domain),
                    emitter: "campaign-state-update",
                    payload: { ...campaign, campaignStatus: "PROCESSING", _id: String(campaignId) },
                }, 1500).catch((error) => {
                    console.error("[campaign] campaign-state-update after re-open not sent:", error?.message || error);
                });
            }
        }
        return reopened;
    }
    /**
     * The wrap-up label arrived (notes-disposition/save or activity-note/save),
     * possibly after the switch's report had already settled the lead - the
     * panel was still open when the report landed. By the words of
     * helpers/LeadOutcome.settleLabelledLead: a booked callback is the agent's
     * instruction; a final label on an answered call finishes the lead, even
     * when the report had spent the last attempt; a call-back kind of label on
     * an answered call books the retry; anything else leaves what the report
     * decided. When the report has not arrived yet it reads the label itself.
     * The campaign is re-checked both ways: closed when nothing is left, and
     * started again when the label re-opened a lead on a campaign the system
     * had closed. Never throws: the note is saved whatever happens here.
     */
    static async settleLeadAfterDisposition(input, userData) {
        try {
            const id = String(input?.campaignNumberId || "").trim();
            const sipCallId = String(input?.sipCallId || "").trim();
            if (!mongoose_1.default.Types.ObjectId.isValid(id)) {
                return { settled: false, requestStatus: null, reason: "no lead" };
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            if (input?.callbackScheduledDate) {
                /* The save that called us has already written CALLBACK_SCHEDULED
                   and the booked time; what is left is the campaign: a booking on
                   a campaign the system had closed re-opens it. */
                const booked = await CampaignNumberModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(id) }, { campaignId: 1, company_uuid: 1 }).lean();
                if (booked?.campaignId) {
                    const bookedCompany = booked.company_uuid ? String(booked.company_uuid) : (userData?.company_uuid ? String(userData.company_uuid) : null);
                    await this.reopenCampaignIfWorkLeft(CampaignModel, CampaignNumberModel, booked.campaignId, bookedCompany);
                }
                return { settled: false, requestStatus: "CALLBACK_SCHEDULED", reason: "a callback was booked" };
            }
            if (!sipCallId || /^skip-/i.test(sipCallId)) {
                return { settled: false, requestStatus: null, reason: "not a call" };
            }
            if ((0, LeadOutcome_1.dispositionKind)(input?.disposition) === "NONE") {
                return { settled: false, requestStatus: null, reason: "no label" };
            }
            const lead = await CampaignNumberModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(id) }, {
                campaignId: 1,
                company_uuid: 1,
                requestStatus: 1,
                startExecutionDate: 1,
                sipcallDetail: 1,
                systemDisposition: 1,
                billSec: 1,
                isVoicemail: 1,
                remainingCallAttempts: 1,
                totalCallAttempts: 1,
            }).lean();
            if (!lead) {
                return { settled: false, requestStatus: null, reason: "no lead" };
            }
            const status = String(lead.requestStatus || "");
            if (status === "COMPLETED") {
                return { settled: false, requestStatus: status, reason: "already over" };
            }
            const reported = (Array.isArray(lead.sipcallDetail) ? lead.sipcallDetail : [])
                .some((entry) => String(entry?.sipcallId || "") === sipCallId);
            if (!reported) {
                return { settled: false, requestStatus: status, reason: "call not reported yet; the report reads the label" };
            }
            const companyId = lead.company_uuid ? String(lead.company_uuid) : (userData?.company_uuid ? String(userData.company_uuid) : null);
            const answered = (0, LeadOutcome_1.isAnsweredCall)({ status: lead.systemDisposition, billsec: lead.billSec, isVoicemail: lead.isVoicemail });
            /* When a call-back kind of label is tried again: by the label's own
               words (busy, no answer...), then the ladder, then the default. */
            const campaign = await CampaignModel.findOne({ _id: lead.campaignId }, { dialerSetting: 1 }).lean();
            const labelName = (0, LeadOutcome_1.dispositionName)(input?.disposition);
            const delay = this.retryDelayFor(campaign?.dialerSetting, Math.max(1, Number(lead.totalCallAttempts) || 1), (0, LeadOutcome_1.retryOutcomeFor)(labelName, labelName, false));
            const retryPeriod = Number(campaign?.dialerSetting?.default_retry_period || 0);
            const retryAt = (0, moment_1.default)().add(delay.period > 0 ? delay.period : retryPeriod, delay.unit).toDate();
            const verdict = (0, LeadOutcome_1.settleLabelledLead)({
                answered,
                disposition: input?.disposition,
                currentStatus: status,
                currentStartExecutionDate: lead.startExecutionDate,
                retryAt,
            });
            if (!verdict.requestStatus) {
                return { settled: false, requestStatus: status, reason: verdict.reason };
            }
            const finished = verdict.requestStatus === "COMPLETED";
            const update = await CampaignNumberModel.updateOne({ _id: lead._id, requestStatus: status }, {
                $set: {
                    requestStatus: verdict.requestStatus,
                    startExecutionDate: verdict.startExecutionDate,
                    ...(finished ? { reservedTo: null, reservedAt: null, reservationExpiresAt: null } : {}),
                },
            });
            if (!Number(update?.matchedCount ?? update?.n ?? 1)) {
                return { settled: false, requestStatus: status, reason: "the lead changed underneath the label" };
            }
            if (finished) {
                await this.completeCampaignIfNothingLeft(CampaignModel, CampaignNumberModel, lead.campaignId, companyId);
            }
            else {
                await this.reopenCampaignIfWorkLeft(CampaignModel, CampaignNumberModel, lead.campaignId, companyId);
            }
            if (lead.campaignId) {
                await this.queueOrRunCampaignAnalyticsSync(String(lead.campaignId), userData, { refreshDncStatus: false });
            }
            console.log(`[campaign] lead ${id} ${finished ? "finished" : "booked again"} by label after call ${sipCallId}: ${verdict.reason} (was ${status})`);
            return { settled: true, requestStatus: verdict.requestStatus, reason: verdict.reason };
        }
        catch (error) {
            console.error("[campaign] settleLeadAfterDisposition:", error?.message || error);
            return { settled: false, requestStatus: null, reason: String(error?.message || error) };
        }
    }
    static async contactActivityNoteSave(request, userData) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const CallNoteModel = tenantDB.models.call_note;
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const UserSessionModel = mainDB.models.user_session;
            let setContactId = request?.contact_uuid
                ? request?.contact_uuid
                : request?.contact_uuid;
            let setSipcallId = request?.sipcallID
                ? request?.sipcallID
                : request?.sipcall_id;
            const getContact = await ContactModel.findOne({
                _id: new mongoose_1.default.Types.ObjectId(setContactId),
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            });
            if (setContactId || getContact || setSipcallId) {
                let response = {};
                let campaignNumberId = request?.campaign_detail?.campaignNumberId;
                let source = "Contact";
                let findNote = setContactId
                    ? { contactId: setContactId }
                    : { sipcallId: setSipcallId };
                const checkNoteExit = await CallNoteModel.findOne(findNote);
                let callNotePayload = {
                    companyId: userData?.company_uuid,
                    campaignNumberId: request?.campaign_detail?.campaignNumberId,
                    campaignDetail: request?.campaign_detail,
                    contactId: setContactId,
                    sipcallId: setSipcallId,
                    source: source,
                    notes: [
                        ...(checkNoteExit?.notes || []),
                        ...(Array.isArray(request?.note)
                            ? request.note
                            : request?.note
                                ? [request.note]
                                : []),
                    ],
                };
                let callNoteUpdatePayload = {};
                if (setContactId) {
                    callNoteUpdatePayload.contactId = request.contact_uuid;
                }
                else if (request?.sipcall_id) {
                    callNoteUpdatePayload.sipcallId = request.sipcall_id;
                }
                if (checkNoteExit) {
                    await CallNoteModel.updateOne(callNoteUpdatePayload, {
                        $set: callNotePayload,
                    });
                }
                else {
                    await CallNoteModel.create(callNotePayload);
                }
                if (campaignNumberId) {
                    const campaignNumber = await CampaignNumberModel.findOne({
                        _id: new mongoose_1.default.Types.ObjectId(campaignNumberId),
                    });
                    if (campaignNumber) {
                        const notesAdded = Array.isArray(request?.note)
                            ? request.note.length
                            : request?.note
                                ? 1
                                : 0;
                        const rawDisposition = request?.disposition;
                        const dispositionValue = typeof rawDisposition === "string"
                            ? rawDisposition
                            : rawDisposition?.disposition || rawDisposition?.name || null;
                        campaignNumber.disposition = request?.disposition;
                        // campaignNumber.disposition =
                        //     [
                        //         ...(Array.isArray(campaignNumber.disposition) ? campaignNumber.disposition : []),
                        //         request?.disposition
                        //     ];
                        if (request?.callback_scheduled_date) {
                            campaignNumber.startExecutionDate =
                                request?.callback_scheduled_date;
                            campaignNumber.requestStatus = "CALLBACK_SCHEDULED";
                            /* "Call me back" belongs to this agent; "anyone on
                               the team" belongs to nobody. Only a booking says
                               so - a plain note leaves the owner as it was. */
                            const callbackOwner = String(request?.callback_owner || "").toUpperCase();
                            if (callbackOwner === "ME") {
                                campaignNumber.ownerExtension = String(userData?.extension || "").trim() || null;
                            }
                            else if (callbackOwner === "ANYONE") {
                                campaignNumber.ownerExtension = null;
                            }
                        }
                        response = {
                            ...response,
                            campaignNumber: await campaignNumber.save(),
                        };
                        await this.releaseLeadReservation(CampaignNumberModel, campaignNumberId);
                        /* A final label on a call that reached a person finishes the
                           lead (helpers/LeadOutcome); anything else leaves what the call
                           report decided. */
                        await this.settleLeadAfterDisposition({
                            campaignNumberId,
                            sipCallId: setSipcallId,
                            disposition: request?.disposition,
                            callbackScheduledDate: request?.callback_scheduled_date,
                        }, userData);
                    }
                    else {
                        throw new HttpException_1.HttpException(422, `Campaign number not found`);
                    }
                }
                return response;
            }
            else {
                throw new HttpException_1.HttpException(422, `Contact not found`);
            }
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    /* -----------------> INTERNAL USAGE FUNCTIONS <----------------- */
    static async campaignContactAssignment(leads, members) {
        let recordIndex = 0;
        const memberAssignments = new Map();
        members.forEach((member, i) => {
            const memberId = typeof member === "string" ? member : member?.user_uuid;
            const assignCount = Math.floor(leads.length / members.length) +
                (i < leads.length % members.length ? 1 : 0);
            memberAssignments.set(String(memberId), 0);
            for (let j = 0; j < assignCount; j++) {
                if (leads[recordIndex]) {
                    leads[recordIndex].assignedTo = memberId;
                    memberAssignments.set(String(memberId), memberAssignments.get(String(memberId)) + 1);
                    recordIndex++;
                }
            }
        });
        return {
            leads,
            memberAssignments,
        };
    }
    static async campaignRandomContacts(userData, contactLimit, campaignId, campaignType = null) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignModel = mainDB.models.campaign;
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const DncNumberModel = await this.getDncModel();
        const checkCampaignExist = await CampaignModel.findById(new mongoose_1.default.Types.ObjectId(campaignId))
            .select(`_id name campaignStatus company_uuid callerId agentDisposition systemDisposition queue_extension domain
        siteId script description allowSkipping rotateCallerId agentScripting dialMethod dialerSetting settings created_at`)
            .lean();
        if (!checkCampaignExist) {
            throw new HttpException_1.HttpException(422, `Campaign does not exist.`);
        }
        const scheduledExists = await CampaignNumberModel.exists({
            campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
            requestStatus: { $in: ["SCHEDULED"] },
        });
        if (!scheduledExists) {
            const staleInProcessCutoff = new Date(Date.now() - 300 * 1000);
            const res = await CampaignNumberModel.updateMany({
                campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
                requestStatus: "IN_PROCESS",
                updatedAt: { $lte: staleInProcessCutoff },
            }, {
                $set: {
                    requestStatus: "SCHEDULED",
                    startExecutionDate: null,
                    systemDisposition: null
                },
            });
        }
        const now = new Date();
        const dailyCap = Number(campaignResult?.dialerSetting?.max_attempts_per_day) || 0;
        const todayKey = new Date(now).toISOString().slice(0, 10);
        const randomContactEligibilityMatch = {
            campaignId: new mongoose_1.default.Types.ObjectId(campaignId),
            requestStatus: { $in: ["SCHEDULED", "CALLBACK_SCHEDULED"] },
            $or: [{ startExecutionDate: { $lt: now } }, { startExecutionDate: null }],
            ...(dailyCap > 0 ? { $and: [{ $or: [{ attemptsDayKey: { $ne: todayKey } }, { attemptsToday: { $lt: dailyCap } }, { attemptsToday: null }] }] } : {}),
        };
        const randomContactMatch = {
            ...randomContactEligibilityMatch,
            isDnc: false,
        };
        const randomBatchSize = Math.max(contactLimit * 10, 20);
        const candidateContacts = await CampaignNumberModel.aggregate([
            {
                $match: randomContactMatch,
            },
            {
                $facet: {
                    nullStartExecutionDateRows: [
                        { $match: { startExecutionDate: null } },
                        { $sample: { size: randomBatchSize } },
                    ],
                    dueStartExecutionDateRows: [
                        { $match: { startExecutionDate: { $lt: now } } },
                        { $sample: { size: randomBatchSize } },
                    ],
                },
            },
            {
                $project: {
                    mergedRows: {
                        $concatArrays: [
                            "$nullStartExecutionDateRows",
                            "$dueStartExecutionDateRows",
                        ],
                    },
                },
            },
            { $unwind: "$mergedRows" },
            { $replaceRoot: { newRoot: "$mergedRows" } },
            {
                $project: {
                    requestStatus: 0,
                    contactNumberType: 0,
                    agentActivity: 0,
                    errorResponse: 0,
                    disposition: 0,
                    cost: 0,
                    createdById: 0,
                },
            },
        ]);
        const result = [];
        for (const candidateContact of candidateContacts) {
            if (result.length >= contactLimit) {
                break;
            }
            const isDnc = await this.isNumberInDnc(DncNumberModel, candidateContact?.contactNumber, userData?.company_uuid);
            if (isDnc) {
                await CampaignNumberModel.updateOne({ _id: candidateContact?._id }, { $set: { isDnc: true } });
                continue;
            }
            result.push(candidateContact);
        }
        return {
            randomContacts: result,
            campaignDetail: checkCampaignExist,
        };
    }
    static async openCampaignList(companyId) {
        const nowUTC = new Date();
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const campaigns = await CampaignModel.find({
            campaignStatus: ICampaign_1.campaignStatus.PROCESSING,
            dialMethod: { $in: ["PROGRESSIVE", "PREVIEW", "PREDICTIVE"] },
            company_uuid: String(companyId),
        }).sort({ createdAt: -1 });
        const openCampaignList = [];
        for (const campaign of campaigns) {
            const campaignTz = campaign.timezone || "UTC";
            const localMoment = moment_1.default.utc(nowUTC).tz(campaignTz);
            const localDateString = localMoment.format("YYYY-MM-DD");
            const campaignStart = campaign?.startDate
                ? moment_1.default.utc(campaign.startDate).tz(campaignTz)
                : null;
            const campaignEnd = campaign?.endDate
                ? moment_1.default.utc(campaign.endDate).tz(campaignTz)
                : null;
            if (campaignStart && localMoment.isBefore(campaignStart)) {
                continue;
            }
            if (campaignEnd && localMoment.isAfter(campaignEnd)) {
                continue;
            }
            const holidays = campaign?.settings?.operational_hours?.holidays || [];
            if (holidays.includes(localDateString)) {
                continue;
            }
            const dayName = localMoment.format("dddd").toLowerCase(); // e.g., 'monday'
            const dayConfig = campaign.settings?.operational_hours?.value?.[dayName];
            if (dayConfig?.open && dayConfig?.start && dayConfig?.end) {
                const startTime = moment_1.default.tz(dayConfig.start, "HH:mm", campaignTz);
                const endTime = moment_1.default.tz(dayConfig.end, "HH:mm", campaignTz);
                startTime
                    .year(localMoment.year())
                    .month(localMoment.month())
                    .date(localMoment.date());
                endTime
                    .year(localMoment.year())
                    .month(localMoment.month())
                    .date(localMoment.date());
                if (localMoment.isBetween(startTime, endTime, null, "[]")) {
                    openCampaignList.push(campaign);
                }
            }
        }
        const openCampaignIds = openCampaignList.map((openCampaign) => openCampaign?._id);
        return { openCampaignList, openCampaignIds };
    }
    static async LeadAssignmentHandler(members, campaignId, isNewCampaign = false, userData, options) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CampaignModel = mainDB.models.campaign;
        const ContactModel = tenantDB.models.contact;
        const CampaignNumberModel = tenantDB.models.campaign_number;
        const DncNumberModel = await this.getDncModel();
        const campaignResult = await CampaignModel.findOne({
            _id: new mongoose_1.Types.ObjectId(campaignId),
        });
        let groupId = campaignResult?.groupId;
        let dialerSetting = campaignResult?.dialerSetting;
        let dialMethod = campaignResult?.dialMethod;
        let totalDnc = 0;
        const normalizedGroupIds = Array.from(new Set((Array.isArray(groupId) ? groupId : [groupId])
            .map((id) => String(id))
            .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id)))).map((id) => new mongoose_1.default.Types.ObjectId(id));
        // ======= CLEANUP OLD ENTRIES =======
        await CampaignNumberModel.deleteMany({
            campaignId: campaignId,
            startExecutionDate: { $lte: new Date() },
            systemDisposition: null, // Remove inactive records
        });
        // ======= FETCH CONTACTS =======
        const contactGroupFilter = {
            companyId: String(campaignResult.company_uuid),
            deletedAt: null,
            groupMeta: { $in: normalizedGroupIds },
            "contact.phone": { $nin: [null, ""] },
        };
        const distinctContactIds = await ContactModel.distinct("_id", contactGroupFilter);
        const contactGroupCount = await tenantDB.models.contact_group.countDocuments({
            _id: { $in: normalizedGroupIds },
            companyId: String(campaignResult.company_uuid),
            isActive: true,
        });
        if (!contactGroupCount) {
            throw new HttpException_1.HttpException(422, "Contact group does not exist.");
        }
        if (!distinctContactIds.length) {
            throw new HttpException_1.HttpException(422, "Please add contacts in the contact group.");
        }
        // Exclude contacts that are already assigned to this campaign to avoid duplicates.
        const existingCampaignContacts = await CampaignNumberModel.find({
            campaignId: campaignId,
            contactId: { $in: distinctContactIds },
        }, { contactId: 1 }).lean();
        const existingContactIdSet = new Set(existingCampaignContacts
            .map((item) => item?.contactId?.toString())
            .filter((id) => Boolean(id)));
        const filteredContactIds = distinctContactIds.filter((id) => !existingContactIdSet.has(id.toString()));
        if (!filteredContactIds.length) {
            await this.syncCampaignAnalyticsAndMembers(campaignId.toString(), userData);
            return true;
        }
        const getContacts = await ContactModel.find({
            _id: { $in: filteredContactIds },
            type: "LEAD"
        }).lean();
        // ======= BUILD NEW CONTACT LIST =======
        let finalCampaignListArr = await Promise.all(getContacts.map(async (element) => {
            const contactNumber = element?.contact?.phone || null;
            const isDnc = await this.isNumberInDnc(DncNumberModel, contactNumber, userData?.company_uuid);
            totalDnc += isDnc ? 1 : 0;
            const contactName = [
                element?.name?.first,
                element?.name?.middle,
                element?.name?.last,
            ].map((part) => (typeof part === "string" ? part.trim() : "")).filter(Boolean).join(" ");
            const hasUsableContactName = Boolean(contactName && !/^\+?[\d\s().-]+$/.test(contactName));
            if (!hasUsableContactName) {
                console.warn("[LeadAssignmentHandler] Contact has no usable name", {
                    contactId: element?._id?.toString?.() || null,
                    campaignId: campaignId.toString(),
                });
            }
            return {
                contactName: hasUsableContactName ? contactName : "Unknown",
                contactEmail: element?.contact?.email || null,
                contactNumber,
                contactNumberType: null,
                fields: element?.fields && typeof element.fields === "object" ? element.fields : {},
                contactId: element._id,
                remainingCallAttempts: dialerSetting?.max_attempt_per_record,
                campaignId: campaignId,
                company_uuid: campaignResult.company_uuid,
                createdById: campaignResult.createdById,
                campaignDetail: {
                    campaignName: campaignResult?.name,
                    campaignType: dialMethod,
                    siteId: campaignResult?.siteId ?? null
                },
                isDnc,
                // Consent travels with the lead so the dialer and the
                // preview list can filter on it without a second lookup.
                consent: {
                    status: String(element?.consent?.status || "UNKNOWN").toUpperCase(),
                    date: element?.consent?.date || null,
                    source: element?.consent?.source || null,
                },
                /* Also copied from the contact, for the same reason as
                   consent: the dialer and the preview feed filter on them. */
                previewOnly: String(element?.dialPreference || "ANY").toUpperCase() === "PREVIEW",
                ownerExtension: String(element?.system?.extension || "").trim() || null,
                /* The one skill this lead names, resolved at import; the
                   preview feed and the dialer filter on it. */
                required_skill_id: element?.required_skill_id ? String(element.required_skill_id) : null,
                required_skill_name: element?.required_skill_name ? String(element.required_skill_name) : null,
            };
        }));
        async function insertInChunks(Model, data, label, batchSize = 500) {
            const chunks = CommonHelper_1.default.chunkArray(data, batchSize);
            for (const [index, chunk] of chunks.entries()) {
                try {
                    await Model.insertMany(chunk, { ordered: false });
                }
                catch (err) {
                    const message = err instanceof Error ? err.message : String(err);
                    console.warn(`${label} chunk ${index + 1} partially failed: ${message}`);
                }
            }
        }
        // ======= INSERT CAMPAIGN NUMBERS SAFELY =======
        // ======= ASSIGNMENT LOGIC =======
        const BATCH_SIZE = 500;
        // if (dialMethod !== 'PREDICTIVE') {
        if (!isNewCampaign) {
            // Remove pending numbers before reassignment
            const freeAssignments = await CampaignNumberModel.find({
                /* Without the campaign id this deleted every PENDING row in
                   the COMPANY - one campaign's edit would take away another
                   campaign's queued leads. It matches nothing today (the
                   `status` field is commented out of the live schema, so every
                   row carries status null and uses requestStatus), which is
                   the only reason this was never an incident. */
                campaignId,
                company_uuid: campaignResult.company_uuid,
                status: ICampaignNumber_1.statusEnum.PENDING,
            }, { campaignNumberId: 1 });
            const campaignNumberIds = freeAssignments.map((a) => a.campaignNumberId);
            for (let i = 0; i < campaignNumberIds.length; i += BATCH_SIZE) {
                await CampaignNumberModel.deleteMany({
                    campaignNumberId: { $in: campaignNumberIds.slice(i, i + BATCH_SIZE) },
                });
            }
        }
        // Assign contacts
        if (dialMethod !== "PREDICTIVE" && !this.isRealtimeReservationDialMethod(dialMethod)) {
            let { leads } = await this.campaignContactAssignment(finalCampaignListArr, members);
            finalCampaignListArr = leads;
        }
        await insertInChunks(CampaignNumberModel, finalCampaignListArr, isNewCampaign ? "CampaignNumber" : "New Assignment", BATCH_SIZE);
        if (options?.syncAnalyticsAfterAssignment !== false) {
            await this.syncCampaignAnalyticsAndMembers(campaignId.toString(), userData, { refreshDncStatus: true });
            await this.notifyCampaignAnalyticsSyncCompletion(campaignId.toString(), userData);
        }
        return true;
    }
    static async processCampaignLeadAssignmentJob({ members, campaignId, isNewCampaign = false, userData, }) {
        try {
            await this.LeadAssignmentHandler(members, new mongoose_1.default.Types.ObjectId(campaignId), isNewCampaign, userData, { syncAnalyticsAfterAssignment: true });
            await this.notifyCampaignLeadAssignmentCompletion(campaignId, userData, true);
        }
        catch (error) {
            await this.notifyCampaignLeadAssignmentCompletion(campaignId, userData, false, error?.message);
            throw error;
        }
    }
    static async processCampaignAnalyticsSyncJob({ campaignId, userData, options, }) {
        await this.syncCampaignAnalyticsAndMembers(campaignId, userData, options);
        await this.notifyCampaignAnalyticsSyncCompletion(campaignId, userData);
    }
    static async processCampaignDeleteCleanupJob({ campaignId, companyUuid, userData, }) {
        await this.cleanupDeletedCampaignData(campaignId, companyUuid, userData);
    }
    /**
     * The agent a call was bridged to became known after the call was
     * recorded: a ring-all bridge names nobody at bridge time, and the queue
     * names the answering agent only when the bridge ends. Puts the agent on
     * the call-log row and the lead's agentActivity where they are missing and
     * credits the per-agent figures once. Never throws. True when the row was
     * attributed by this call.
     */
    static async attributeCallToAgent(input, userData) {
        try {
            const sipCallId = String(input?.sipCallId || "").trim();
            const extension = String(input?.extension || "").trim();
            if (!sipCallId || !extension) {
                return false;
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const { campaign_number: CampaignNumberModel, campaign_call_logs: CampaignCallLogModel } = tenantDB.models;
            const row = await CampaignCallLogModel.findOne({ sipcallID: sipCallId }, { extension: 1, agent: 1, status: 1, billsec: 1, isVoicemail: 1, campaignNumberId: 1, duration: 1, direction: 1, campaignType: 1, accountcode: 1, time: 1, sipcallID: 1 }).lean();
            if (!row) {
                return false;
            }
            const priorAgent = firstAgentOf(row.agent);
            if (String(row.extension || "").trim() || String(priorAgent?.extension || "").trim()) {
                return false;
            }
            const userUuid = String(input?.userUuid || "").trim();
            const answered = (0, LeadOutcome_1.isAnsweredCall)(row);
            const [firstName, ...rest] = String(input?.name || "").trim().split(/\s+/);
            const agent = {
                user_uuid: userUuid,
                company_uuid: String(userData?.company_uuid || row.accountcode || ""),
                first_name: firstName || null,
                last_name: rest.join(" ") || null,
                username: null,
                email: null,
                extension,
                role: null,
                domain: userData?.domain ?? null,
                agentCallStatus: answered ? "ANSWERED" : row.status,
                executionDate: new Date(),
            };
            await CampaignCallLogModel.updateOne({ _id: row._id }, { $set: { extension, agent: [agent], agentDetail: agent } });
            if (userUuid && row.campaignNumberId && mongoose_1.default.Types.ObjectId.isValid(String(row.campaignNumberId))) {
                const lead = await CampaignNumberModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(String(row.campaignNumberId)) }, { agentActivity: 1 }).lean();
                if (lead) {
                    const activity = Array.isArray(lead.agentActivity) ? lead.agentActivity : [];
                    const merged = [...new Map([...activity, agent].map((item) => [item.user_uuid, item])).values()];
                    await CampaignNumberModel.updateOne({ _id: lead._id }, { $set: { agentActivity: merged } });
                }
            }
            if (userUuid) {
                await this.creditAgentForCall({ ...row, extension, CampaignType: row.campaignType, accountcode: row.accountcode || userData?.company_uuid }, userUuid, answered, Number(row.billsec) || 0);
            }
            console.log(`[campaign] call ${sipCallId} attributed to agent ${extension}${userUuid ? " (" + userUuid + ")" : ""} after the fact`);
            return true;
        }
        catch (error) {
            console.error(`[campaign] attributeCallToAgent ${String(input?.sipCallId || "?")}:`, error?.message || error);
            return false;
        }
    }
    /** Per-agent figures for one call; a failure here must never fail a call report. */
    static async creditAgentForCall(requestData, memberUserId, answered, talkSec) {
        try {
            await this.saveMemberCallAnalytics(requestData, memberUserId, answered, talkSec);
        }
        catch (error) {
            console.error(`[campaign] per-agent figures for call ${requestData?.sipcallID || "?"} not saved:`, error?.message || error);
        }
    }
    /**
     * One call's worth of per-agent figures (main DB member_call_analytics,
     * one row per company, person and extension). "Answered" is the one rule
     * of helpers/LeadOutcome, and the durations are TALK time (billsec), not
     * dial-to-end, so a 45 s ring that reached nobody adds nothing.
     */
    static async saveMemberCallAnalytics(requestData, memberUserId, answered, talkSec) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const MemberCallAnalyticsModel = mainDB.models.member_call_analytics;
        const { direction, status, billsec, isVoicemail, CampaignType, extension, accountcode, time, } = requestData;
        const company_uuid = accountcode;
        const answeredCall = typeof answered === "boolean"
            ? answered
            : (0, LeadOutcome_1.isAnsweredCall)({ status: requestData?.hangupCause ?? status, billsec, isVoicemail, amdResult: requestData?.amdResult });
        const talk = Math.max(0, Math.round(Number(talkSec ?? (answeredCall ? billsec : 0)) || 0));
        const inc = {
            totalCalls: 1,
        };
        if (String(direction || "").toLowerCase() === "outbound") {
            inc.selfTotalCall = 1;
            inc.selfCallTotalDuration = talk;
            if (answeredCall) {
                inc.selfTotalAnsweredCall = 1;
            }
        }
        if (CampaignType) {
            inc.totalCampaignCalls = 1;
            inc.totalCampaignCallDurations = talk;
            if (answeredCall) {
                inc.totalCampaignAnsweredCalls = 1;
            }
        }
        if (String(direction || "").toLowerCase() === "inbound") {
            inc.totalInboundCalls = 1;
            inc.totalInboundCallDurations = talk;
            if (answeredCall) {
                inc.selfTotalAnsweredCall = 1;
            }
        }
        if (isVoicemail === 1 || isVoicemail === true) {
            inc.totalVoicemails = 1;
        }
        if (!answeredCall) {
            inc.totalMissedCalls = 1;
        }
        await MemberCallAnalyticsModel.updateOne({
            company_uuid: String(company_uuid),
            user_uuid: String(memberUserId),
            extension: String(extension || ""),
        }, {
            $inc: inc,
            $set: {
                updatedAt: new Date(time || Date.now()),
            },
            $setOnInsert: {
                createdAt: new Date(time || Date.now()),
            },
        }, { upsert: true });
    }
}
exports.CampaignRepository = CampaignRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/CampaignRepository.ts?
}