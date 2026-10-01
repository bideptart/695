{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.ComplianceRepository = void 0;
const dayjs_1 = __importDefault(__webpack_require__(/*! dayjs */ "dayjs"));
const mongoose_1 = __importDefault(__webpack_require__(/*! mongoose */ "mongoose"));
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
/* How the log's `status` values group. The log is written by three hands
   (the switch's outcome poster, the dialer engine, the browser CDR) and they
   do not all use the same words. */
const ANSWERED = ["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"];
const ABANDONED = ["ABANDONED", "AGENT_ABANDONED"];
const MACHINE = ["ANSWERING_MACHINE", "VOICEMAIL_LEFT", "MACHINE"];
const BUSY = ["USER_BUSY", "BUSY", "USER BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"];
const NO_ANSWER = ["NO_ANSWER", "NO ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL", "PROGRESS_TIMEOUT", "NORMAL_CLEARING"];
/* MCM_COMPLIANCE_BUCKETS_V1: the words that were in no list at all, which is why the
   five buckets never added up to `calls`. The network would not carry the
   call and the number never rang. CALL_REJECTED is deliberately NOT here:
   it has always been counted as busy and moving it would change a number
   nobody asked to change. */
const CARRIER_REFUSED = ["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "NO_ROUTE_TRANSIT_NET", "INCOMPATIBLE_DESTINATION", "MANDATORY_IE_MISSING", "GATEWAY_DOWN", "INVALID_GATEWAY", "CHAN_NOT_IMPLEMENTED", "RECOVERY_ON_TIMER_EXPIRE"];
/* The number does not exist. Filed as "no answer" until now, which told a
   supervisor to retry a number that can never work. */
const BAD_NUMBER = ["UNALLOCATED_NUMBER", "INVALID_NUMBER_FORMAT"];
const ANSWERED_WORDS = ["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"];
/* Every word that already has a home. A row is only tested for the new
   buckets when it is in none of them, so the buckets cannot overlap. */
const ALREADY_BUCKETED = ANSWERED_WORDS.concat(ABANDONED, MACHINE, BUSY, NO_ANSWER, BAD_NUMBER);
const upperOf = (field) => ({ $toUpper: { $ifNull: [field, ""] } });
const flag = (field, values) => ({ $cond: [{ $in: [{ $toUpper: { $ifNull: [field, ""] } }, values] }, 1, 0] });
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
class ComplianceRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static async complianceReport(request, userData) {
        /* MCM_TZ_ALIAS: Mongo reads /usr/share/zoneinfo, and Ubuntu tzdata ships no backward links, so a browser that says "Asia/Calcutta" takes the whole report down. Map the 101 link names Mongo cannot resolve onto the canonical name it can; anything else passes through unchanged. */
        const timezone = (() => { const raw = String(request?.timezone || "UTC").trim() || "UTC"; const g = globalThis; if (!g.__mcmMongoTzAliases) { g.__mcmMongoTzAliases = Object.fromEntries("Africa/Asmera>Africa/Asmara|America/Argentina/ComodRivadavia>America/Argentina/Catamarca|America/Buenos_Aires>America/Argentina/Buenos_Aires|America/Catamarca>America/Argentina/Catamarca|America/Cordoba>America/Argentina/Cordoba|America/Fort_Wayne>America/Indiana/Indianapolis|America/Godthab>America/Nuuk|America/Indianapolis>America/Indiana/Indianapolis|America/Jujuy>America/Argentina/Jujuy|America/Knox_IN>America/Indiana/Knox|America/Louisville>America/Kentucky/Louisville|America/Mendoza>America/Argentina/Mendoza|America/Rosario>America/Argentina/Cordoba|Antarctica/South_Pole>Antarctica/McMurdo|Asia/Ashkhabad>Asia/Ashgabat|Asia/Calcutta>Asia/Kolkata|Asia/Chungking>Asia/Shanghai|Asia/Dacca>Asia/Dhaka|Asia/Katmandu>Asia/Kathmandu|Asia/Macao>Asia/Macau|Asia/Rangoon>Asia/Yangon|Asia/Saigon>Asia/Ho_Chi_Minh|Asia/Thimbu>Asia/Thimphu|Asia/Ujung_Pandang>Asia/Makassar|Asia/Ulan_Bator>Asia/Ulaanbaatar|Atlantic/Faeroe>Atlantic/Faroe|Australia/ACT>Australia/Sydney|Australia/LHI>Australia/Lord_Howe|Australia/NSW>Australia/Sydney|Australia/North>Australia/Darwin|Australia/Queensland>Australia/Brisbane|Australia/South>Australia/Adelaide|Australia/Tasmania>Australia/Hobart|Australia/Victoria>Australia/Melbourne|Australia/West>Australia/Perth|Brazil/Acre>America/Rio_Branco|Brazil/DeNoronha>America/Noronha|Brazil/East>America/Sao_Paulo|Brazil/West>America/Manaus|Canada/Atlantic>America/Halifax|Canada/Central>America/Winnipeg|Canada/Eastern>America/Toronto|Canada/Mountain>America/Edmonton|Canada/Newfoundland>America/St_Johns|Canada/Pacific>America/Vancouver|Canada/Saskatchewan>America/Regina|Canada/Yukon>America/Whitehorse|Chile/Continental>America/Santiago|Chile/EasterIsland>Pacific/Easter|Cuba>America/Havana|Egypt>Africa/Cairo|Eire>Europe/Dublin|Europe/Kiev>Europe/Kyiv|Europe/Uzhgorod>Europe/Kyiv|Europe/Zaporozhye>Europe/Kyiv|GB>Europe/London|GB-Eire>Europe/London|GMT+0>Etc/GMT|GMT-0>Etc/GMT|GMT0>Etc/GMT|Greenwich>Etc/GMT|Hongkong>Asia/Hong_Kong|Iceland>Atlantic/Reykjavik|Iran>Asia/Tehran|Israel>Asia/Jerusalem|Jamaica>America/Jamaica|Japan>Asia/Tokyo|Kwajalein>Pacific/Kwajalein|Libya>Africa/Tripoli|Mexico/BajaNorte>America/Tijuana|Mexico/BajaSur>America/Mazatlan|Mexico/General>America/Mexico_City|NZ>Pacific/Auckland|NZ-CHAT>Pacific/Chatham|Navajo>America/Denver|PRC>Asia/Shanghai|Pacific/Enderbury>Pacific/Kanton|Pacific/Ponape>Pacific/Pohnpei|Pacific/Truk>Pacific/Chuuk|Poland>Europe/Warsaw|Portugal>Europe/Lisbon|ROC>Asia/Taipei|ROK>Asia/Seoul|Singapore>Asia/Singapore|Turkey>Europe/Istanbul|UCT>Etc/UTC|US/Alaska>America/Anchorage|US/Aleutian>America/Adak|US/Arizona>America/Phoenix|US/Central>America/Chicago|US/East-Indiana>America/Indiana/Indianapolis|US/Eastern>America/New_York|US/Hawaii>Pacific/Honolulu|US/Indiana-Starke>America/Indiana/Knox|US/Michigan>America/Detroit|US/Mountain>America/Denver|US/Pacific>America/Los_Angeles|US/Samoa>Pacific/Pago_Pago|Universal>Etc/UTC|W-SU>Europe/Moscow|Zulu>Etc/UTC".split("|").map((p) => p.split(">"))); } return g.__mcmMongoTzAliases[raw] || raw; })();
        try {
            (0, dayjs_1.default)().tz?.(timezone);
        }
        catch {
            throw new HttpException_1.HttpException(422, `Unknown timezone ${timezone}`);
        }
        const to = request?.to ? (0, dayjs_1.default)(request.to) : (0, dayjs_1.default)();
        const from = request?.from ? (0, dayjs_1.default)(request.from) : to.subtract(29, "day");
        if (!from.isValid() || !to.isValid())
            throw new HttpException_1.HttpException(422, "from/to must be YYYY-MM-DD");
        if (to.diff(from, "day") > 92)
            throw new HttpException_1.HttpException(422, "The window cannot exceed 93 days");
        const cap = Number(request?.abandonCapPercent ?? 3) || 3;
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CallLogModel = tenantDB.models.campaign_call_logs;
        const CampaignModel = (await DatabaseManager_1.default.getInstance().getMainDB()).models.campaign;
        if (!CallLogModel)
            throw new HttpException_1.HttpException(500, "campaign_call_logs model is not registered");
        // The window in the company's own day boundaries. `time` is stored in UTC.
        const startUtc = new Date(from.format("YYYY-MM-DD") + "T00:00:00.000Z");
        const endUtc = new Date(to.add(1, "day").format("YYYY-MM-DD") + "T00:00:00.000Z");
        // Shift by the zone's offset so the match covers the local days. A day
        // is at most 14 h either side of UTC.
        const pad = 14 * 3600 * 1000;
        const match = {
            time: { $gte: new Date(startUtc.getTime() - pad), $lt: new Date(endUtc.getTime() + pad) },
            type: { $in: ["CAMPAIGN", null] },
        };
        if (request?.campaignId && mongoose_1.default.Types.ObjectId.isValid(request.campaignId)) {
            match.campaignId = String(request.campaignId);
        }
        const dayExpr = { $dateToString: { format: "%Y-%m-%d", date: "$time", timezone } };
        const perCall = {
            $project: {
                day: dayExpr,
                campaignId: { $ifNull: ["$campaignId", ""] },
                didNumber: { $ifNull: ["$didNumber", ""] },
                callback: { $cond: [{ $eq: [{ $toUpper: { $ifNull: ["$category", ""] } }, "CALLBACK"] }, 1, 0] },
                /* Answered = reached a person: talk time and no machine (helpers/LeadOutcome). */
                answered: { $cond: [(0, LeadOutcome_1.answeredCallLogExpr)(), 1, 0] },
                abandoned: flag("$status", ABANDONED),
                machine: flag("$status", MACHINE),
                busy: flag("$status", BUSY),
                noAnswer: flag("$status", NO_ANSWER),
                /* MCM_COMPLIANCE_BUCKETS_V1 */
                badNumber: flag("$status", BAD_NUMBER),
                /* The network refused it. `status` always wins; `hangupCause` is
                   only read when the status word belongs to no bucket at all.
                   campaign_call_logs carries no sip_hangup_disposition (0 of 955
                   rows on the busiest tenant), hangupCause is on every row. */
                carrierRefused: { $cond: [{ $and: [
                    { $not: [{ $in: [upperOf("$status"), ALREADY_BUCKETED] }] },
                    { $or: [
                        { $in: [upperOf("$status"), CARRIER_REFUSED] },
                        { $in: [upperOf("$hangupCause"), CARRIER_REFUSED] },
                    ] },
                ] }, 1, 0] },
                /* The word says a person picked up but there is no talk time, so
                   the answered rule refuses it and it fell through every bucket. */
                noTalkTime: { $cond: [{ $and: [
                    { $in: [upperOf("$status"), ANSWERED_WORDS] },
                    { $eq: [{ $cond: [(0, LeadOutcome_1.answeredCallLogExpr)(), 1, 0] }, 0] },
                ] }, 1, 0] },
                billsec: { $ifNull: ["$billsec", 0] },
            },
        };
        const sums = {
            calls: { $sum: 1 },
            answered: { $sum: "$answered" },
            abandoned: { $sum: "$abandoned" },
            machine: { $sum: "$machine" },
            busy: { $sum: "$busy" },
            noAnswer: { $sum: "$noAnswer" },
            /* MCM_COMPLIANCE_BUCKETS_V1 */
            badNumber: { $sum: "$badNumber" },
            carrierRefused: { $sum: "$carrierRefused" },
            noTalkTime: { $sum: "$noTalkTime" },
            callbacks: { $sum: "$callback" },
            talkSeconds: { $sum: "$billsec" },
        };
        const inWindow = { $match: { day: { $gte: from.format("YYYY-MM-DD"), $lte: to.format("YYYY-MM-DD") } } };
        const byDayPipeline = [
            { $match: match }, perCall, inWindow,
            { $group: { _id: { day: "$day", campaignId: "$campaignId" }, ...sums } },
            { $sort: { "_id.day": -1, "_id.campaignId": 1 } },
        ];
        const byNumberPipeline = [
            { $match: match }, perCall, inWindow,
            { $group: { _id: { day: "$day", didNumber: "$didNumber" }, ...sums } },
            { $sort: { "_id.day": -1, "_id.didNumber": 1 } },
        ];
        const [dayRows, numberRows] = await Promise.all([
            CallLogModel.aggregate(byDayPipeline),
            CallLogModel.aggregate(byNumberPipeline),
        ]);
        const campaignIds = Array.from(new Set(dayRows.map((r) => String(r._id.campaignId || "")).filter((id) => mongoose_1.default.Types.ObjectId.isValid(id))));
        const campaigns = campaignIds.length && CampaignModel
            ? await CampaignModel.find({ _id: { $in: campaignIds.map((id) => new mongoose_1.default.Types.ObjectId(id)) } }, { name: 1, dialMethod: 1 }).lean()
            : [];
        const nameOf = new Map(campaigns.map((c) => [String(c._id), c]));
        const shape = (r) => {
            // The abandon rate the rule measures: abandoned calls over calls a
            // person answered (answered + abandoned). Machines and no-answers
            // are outside it.
            const live = Number(r.answered) + Number(r.abandoned);
            const rate = live > 0 ? (Number(r.abandoned) / live) * 100 : 0;
            return {
                calls: Number(r.calls) || 0,
                answered: Number(r.answered) || 0,
                abandoned: Number(r.abandoned) || 0,
                machine: Number(r.machine) || 0,
                busy: Number(r.busy) || 0,
                noAnswer: Number(r.noAnswer) || 0,
                /* MCM_COMPLIANCE_BUCKETS_V1: with these three the buckets add up to `calls`,
                   and `unclassified` is what is left so they always will. It is
                   0 on today's data; anything above 0 is a status word nobody has
                   taught this report yet, and it is now visible instead of lost. */
                badNumber: Number(r.badNumber) || 0,
                carrierRefused: Number(r.carrierRefused) || 0,
                noTalkTime: Number(r.noTalkTime) || 0,
                unclassified: Math.max(0, (Number(r.calls) || 0)
                    - ((Number(r.answered) || 0) + (Number(r.abandoned) || 0)
                       + (Number(r.machine) || 0) + (Number(r.busy) || 0)
                       + (Number(r.noAnswer) || 0) + (Number(r.badNumber) || 0)
                       + (Number(r.carrierRefused) || 0) + (Number(r.noTalkTime) || 0))),
                callbacks: Number(r.callbacks) || 0,
                talkSeconds: Number(r.talkSeconds) || 0,
                answeredLive: live,
                abandonRatePercent: Math.round(rate * 100) / 100,
                overCap: live > 0 && rate > cap,
            };
        };
        const byDay = dayRows.map((r) => ({
            day: r._id.day,
            campaignId: r._id.campaignId || null,
            campaignName: nameOf.get(String(r._id.campaignId))?.name || null,
            dialMethod: nameOf.get(String(r._id.campaignId))?.dialMethod || null,
            ...shape(r),
        }));
        const byNumber = numberRows.map((r) => ({
            day: r._id.day,
            didNumber: r._id.didNumber || null,
            ...shape(r),
        }));
        const totals = shape(byDay.reduce((acc, r) => {
            for (const k of ["calls", "answered", "abandoned", "machine", "busy", "noAnswer", "badNumber", "carrierRefused", "noTalkTime", "callbacks", "talkSeconds"]) /* MCM_COMPLIANCE_BUCKETS_V1 */
                acc[k] = (acc[k] || 0) + r[k];
            return acc;
        }, {}));
        return {
            window: { from: from.format("YYYY-MM-DD"), to: to.format("YYYY-MM-DD"), timezone, abandonCapPercent: cap },
            totals,
            byDay,
            byNumber,
            daysOverCap: byDay.filter((r) => r.overCap).length,
        };
    }
}
exports.ComplianceRepository = ComplianceRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/ComplianceRepository.ts?
}