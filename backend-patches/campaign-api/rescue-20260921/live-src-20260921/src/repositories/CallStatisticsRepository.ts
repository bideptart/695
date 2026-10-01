{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CallStatisticsRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const dayjs_1 = __importDefault(__webpack_require__(/*! dayjs */ "dayjs"));
const isBetween_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/isBetween */ "dayjs/plugin/isBetween"));
const timezone_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/timezone */ "dayjs/plugin/timezone"));
const utc_1 = __importDefault(__webpack_require__(/*! dayjs/plugin/utc */ "dayjs/plugin/utc"));
__webpack_require__(/*! moment-timezone */ "moment-timezone");
const mongoose_1 = __importDefault(__webpack_require__(/*! mongoose */ "mongoose"));
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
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
class CallStatisticsRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static async callStatisticsList(requestData, userData) {
        try {
            const page = Math.max(1, requestData.page || 1);
            const limit = Math.max(1, requestData.limit || 25);
            const skip = (page - 1) * limit;
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc === false ? 1 : -1;
            const sortObj = { [sortKey]: sortOrder };
            const matchQuery = {};
            const listMatchQuery = {};
            // Dynamic Filters
            if (requestData.filters && Array.isArray(requestData.filters)) {
                for (const filter of requestData.filters) {
                    if (filter.value === undefined || filter.value === null || filter.value === "")
                        continue;
                    if (filter.key === "campaignType") {
                        matchQuery["campaignDetail.campaignType"] = filter.value;
                    }
                    if (filter.key === "campaign_uuid") {
                        matchQuery["campaignId"] = new mongoose_1.default.Types.ObjectId(filter.value);
                    }
                    if (filter.key === "disposition_uuid") {
                        matchQuery["disposition.disposition"] = filter.value;
                    }
                    if (filter.key === "DialedCall") {
                        listMatchQuery["systemDisposition"] = { $ne: null };
                    }
                    if (filter.key === "PendingCall") {
                        Object.assign(listMatchQuery, (0, LeadOutcome_1.stillToCallLeadMatch)());
                    }
                    if (filter.key === "connected") {
                        Object.assign(listMatchQuery, (0, LeadOutcome_1.answeredLeadMatch)());
                    }
                    if (filter.key === "DialedButNotAnswered") {
                        Object.assign(listMatchQuery, (0, LeadOutcome_1.dialledNotAnsweredLeadMatch)());
                    }
                    if (filter.key === "dnc") {
                        listMatchQuery["isDnc"] = true;
                    }
                    /* MCM_COMPLIANCE_BUCKETS_V1: ask for leads by what the switch said.
                       Takes a bucket name (carrier_refused, no_talk_time,
                       bad_number, busy, no_answer) or a raw cause word, so the
                       Contacts tab can offer "the network refused these" without
                       the browser having to know the cause vocabulary. */
                    if (filter.key === "systemDisposition") {
                        const BUCKETS = {
                            carrier_refused: ["NORMAL_TEMPORARY_FAILURE", "SERVICE_UNAVAILABLE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER", "NO_ROUTE_DESTINATION", "NO_ROUTE_TRANSIT_NET", "INCOMPATIBLE_DESTINATION", "MANDATORY_IE_MISSING", "GATEWAY_DOWN", "INVALID_GATEWAY", "CHAN_NOT_IMPLEMENTED", "RECOVERY_ON_TIMER_EXPIRE"],
                            bad_number: ["UNALLOCATED_NUMBER", "INVALID_NUMBER_FORMAT"],
                            busy: ["USER_BUSY", "BUSY", "USER BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"],
                            no_answer: ["NO_ANSWER", "NO ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL", "PROGRESS_TIMEOUT", "NORMAL_CLEARING"],
                            no_talk_time: ["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"],
                        };
                        const asked = String(filter.value).trim();
                        const words = BUCKETS[asked.toLowerCase()];
                        if (words) {
                            listMatchQuery["systemDisposition"] = { $in: words };
                            if (asked.toLowerCase() === "no_talk_time") {
                                listMatchQuery["billSec"] = { $in: [0, null] };
                            }
                        }
                        else {
                            listMatchQuery["systemDisposition"] = asked.toUpperCase();
                        }
                    }
                    /* "Skill match": none = the lead names no skill; matched /
                       relaxed = the lead names one and the routing record of its
                       call said so (stamped on the lead by the outcome webhook). */
                    if (filter.key === "skill_match") {
                        Object.assign(listMatchQuery, (0, SkillRouting_1.skillMatchFilter)(filter.value));
                    }
                }
            }
            if (requestData.search?.trim()) {
                const searchValue = requestData.search.trim();
                listMatchQuery.$or = [
                    { contactName: { $regex: searchValue, $options: 'i' } },
                    { contactNumber: { $regex: searchValue, $options: 'i' } },
                    { "campaignDetail.campaignName": { $regex: searchValue, $options: "i" } },
                    { didNumber: { $regex: searchValue, $options: "i" } },
                    { systemDisposition: { $regex: searchValue, $options: "i" } },
                ];
            }
            const pipeline = [
                { $match: matchQuery },
                {
                    $facet: {
                        //The Paginated Data
                        rows: [
                            { $match: listMatchQuery },
                            { $sort: sortObj },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $project: {
                                    _id: 0,
                                    contactName: 1,
                                    contactNumber: 1,
                                    campaignDetail: 1,
                                    notes: 1,
                                    callHistory: 1,
                                    disposition: 1,
                                    systemDisposition: 1,
                                    totalCallAttempts: 1,
                                    sipcallDetail: 1,
                                    didNumber: 1,
                                    callEndTime: 1,
                                    duration: 1,
                                    billSec: 1,
                                    isDnc: 1,
                                    createdAt: 1,
                                    requestStatus: 1,
                                    callStatus: 1,
                                    isVoicemail: 1,
                                    recordfile: 1,
                                    transcriptedFile: 1
                                }
                            }
                        ],
                        // The Total Record Count
                        totalCount: [
                            { $match: listMatchQuery },
                            { $count: "count" }
                        ],
                        //  Summary Stats (States) for the entire match
                        states: [
                            {
                                $group: {
                                    _id: null,
                                    totalCall: { $sum: 1 },
                                    DialedCall: {
                                        $sum: { $cond: [{ $ne: ["$systemDisposition", null] }, 1, 0] }
                                    },
                                    PendingCall: {
                                        $sum: { $cond: [(0, LeadOutcome_1.stillToCallLeadExpr)(), 1, 0] }
                                    },
                                    connected: {
                                        $sum: { $cond: [(0, LeadOutcome_1.answeredLeadExpr)(), 1, 0] }
                                    },
                                    DialedButNotAnswered: {
                                        $sum: {
                                            $cond: [
                                                {
                                                    $and: [
                                                        { $ne: ["$systemDisposition", null] },
                                                        { $not: [(0, LeadOutcome_1.answeredLeadExpr)()] }
                                                    ]
                                                },
                                                1,
                                                0
                                            ]
                                        }
                                    },
                                    dnc: {
                                        $sum: { $cond: [{ $eq: ["$isDnc", true] }, 1, 0] }
                                    }
                                }
                            }
                        ]
                    }
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$totalCount.count", 0] }, 0] },
                        states: { $ifNull: [{ $arrayElemAt: ["$states", 0] }, { totalCall: 0, DialedCall: 0, PendingCall: 0 }] }
                    }
                }
            ];
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignNumberModel = tenantDB.models.campaign_number;
            const [result] = await CampaignNumberModel.aggregate(pipeline).allowDiskUse(true);
            const total = result?.total || 0;
            return {
                rows: result?.rows || [],
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
                states: {
                    totalCall: result?.states?.totalCall || 0,
                    DialedCall: result?.states?.DialedCall || 0,
                    PendingCall: result?.states?.PendingCall || 0,
                    connected: result?.states?.connected || 0,
                    DialedButNotAnswered: result?.states?.DialedButNotAnswered || 0,
                    dnc: result?.states?.dnc || 0
                }
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
    static async callStatisticsCampaignList(requestData, userData) {
        try {
            const page = Math.max(1, requestData.page || 1);
            const limit = Math.max(1, requestData.limit || 25);
            const skip = (page - 1) * limit;
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc === false ? 1 : -1;
            const sortObj = { [sortKey]: sortOrder };
            const matchQuery = { company_uuid: String(userData?.company_uuid) };
            if (requestData.search?.trim()) {
                matchQuery.dialMethod = {
                    $regex: requestData.search.trim(),
                    $options: "i",
                };
            }
            const pipeline = [
                { $match: matchQuery },
                {
                    $facet: {
                        //The Paginated Data
                        rows: [
                            { $sort: sortObj },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $project: {
                                    _id: 1,
                                    name: 1,
                                    systemDisposition: 1,
                                    dialMethod: 1,
                                    agentDisposition: 1,
                                }
                            }
                        ],
                        // The Total Record Count
                        totalCount: [{ $count: "count" }],
                    }
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$totalCount.count", 0] }, 0] },
                    }
                }
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const [result] = await CampaignModel.aggregate(pipeline).allowDiskUse(true);
            const total = result?.total || 0;
            return {
                rows: result?.rows || [],
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
    static async memberCallsReport(requestData, userData) {
        try {
            const page = Math.max(1, requestData.page || 1);
            const limit = Math.max(1, requestData.limit || 25);
            const skip = (page - 1) * limit;
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc === false ? 1 : -1;
            const sortObj = { [sortKey]: sortOrder };
            const matchQuery = { company_uuid: String(userData?.company_uuid) };
            if (requestData.search?.trim()) {
                matchQuery.dialMethod = {
                    $regex: requestData.search.trim(),
                    $options: "i",
                };
            }
            const pipeline = [
                { $match: matchQuery },
                {
                    $facet: {
                        //The Paginated Data
                        rows: [
                            { $sort: sortObj },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $project: {
                                    _id: 1,
                                    user_uuid: 1,
                                    extension: 1,
                                    totalCalls: 1,
                                    selfTotalCall: 1,
                                    selfCallTotalDuration: 1,
                                    selfTotalAnsweredCall: 1,
                                    totalCampaignCalls: 1,
                                    totalCampaignCallDurations: 1,
                                    totalCampaignAnsweredCalls: 1,
                                    totalInboundCallDurations: 1,
                                    totalVoicemails: 1,
                                    totalMissedCalls: 1
                                }
                            }
                        ],
                        // The Total Record Count
                        totalCount: [{ $count: "count" }],
                    }
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$totalCount.count", 0] }, 0] },
                    }
                }
            ];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const MemberCallAnalyticsSchemaModel = mainDB.models.member_call_analytics;
            const [result] = await MemberCallAnalyticsSchemaModel.aggregate(pipeline).allowDiskUse(true);
            const total = result?.total || 0;
            return {
                rows: result?.rows || [],
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
    static async retryCallLogList(requestData, userData) {
        try {
            const page = Math.max(1, requestData.page || 1);
            const limit = Math.max(1, requestData.limit || 25);
            const skip = (page - 1) * limit;
            const sortKey = requestData.sort?.key || "createdAt";
            const sortOrder = requestData.sort?.desc === false ? 1 : -1;
            const sortObj = { [sortKey]: sortOrder };
            const normalizedSipcallIds = Array.isArray(requestData?.sipcallIds)
                ? requestData.sipcallIds
                    .map((item) => typeof item === "string"
                    ? item
                    : item?.sipcallId || item?.sipcallID || "")
                    .map((sipcallId) => String(sipcallId || "").trim())
                    .filter((sipcallId) => Boolean(sipcallId))
                : [];
            const uniqueSipcallIds = Array.from(new Set(normalizedSipcallIds));
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CampaignCallLogModel = tenantDB.models.campaign_call_logs;
            if (!uniqueSipcallIds.length) {
                return {
                    rows: [],
                    total: 0,
                    page,
                    limit,
                    totalPages: 0,
                };
            }
            const matchQuery = { sipcallID: { $in: uniqueSipcallIds } };
            const [rows, total] = await Promise.all([
                CampaignCallLogModel.find(matchQuery)
                    .sort(sortObj)
                    .skip(skip)
                    .limit(limit)
                    .select({
                    _id: 0,
                    domain: 1,
                    type: 1,
                    value: 1,
                    name: 1,
                    member: 1,
                    phone: 1,
                    direction: 1,
                    didNumber: 1,
                    didName: 1,
                    time: 1,
                    status: 1,
                    duration: 1,
                    billsec: 1,
                    isVoicemail: 1,
                    recordfile: 1,
                    transcriptedFile: 1,
                    accountcode: 1,
                    extension: 1,
                    sipcallID: 1,
                    callID: 1,
                    campaignId: 1,
                    contactId: 1,
                    campaignNumberId: 1,
                    campaignType: 1,
                    source: 1,
                    agent: 1,
                    createdAt: 1,
                    updatedAt: 1,
                })
                    .lean(),
                CampaignCallLogModel.countDocuments(matchQuery),
            ]);
            return {
                rows: rows || [],
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit) || 0,
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
}
exports.CallStatisticsRepository = CallStatisticsRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/CallStatisticsRepository.ts?
}