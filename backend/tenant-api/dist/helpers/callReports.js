"use strict";
/* MCM_TENANT_REPORTS_V1 - exact call reports for Analytics.
 *
 * Every figure here is counted by the database over every call in the range
 * (no page, no cap), inside the caller's scope (helpers/reportScope.js). The
 * pages used to count the newest 1,000 calls in the browser.
 *
 * WHAT A CALL IS. call_history holds legs; a call is its sipcall_id, as on the
 * call list. The same legs are left out as on the call list: deleted rows,
 * transfer legs (context 'xfer') and switch-internal legs (a destination with
 * letters in it). Internal calls (direction 'Local') are counted, as their own
 * direction, because the Analytics pages show them; the call list's own totals
 * leave them out. A call's direction, status and routing are its first leg's;
 * talk time and charge are summed over its legs; the quality figure is its
 * worst leg's (the call list's own rule).
 *
 * OUTCOMES, one per call, in this order:
 *   blocked              status BLOCKED or SPAM
 *   voicemail            incoming, left a voicemail
 *   abandoned            incoming queue call no agent took (is_missed, or no
 *                        talk at all) - the queue answers to play hold music,
 *                        so talk time alone cannot settle it
 *   flowed_out           ...the same, but the queue sent the caller on
 *                        (call_flow.flow_out): not a caller giving up
 *   missed               any other incoming call with no talk time - the call
 *                        list's "Missed" direction rewrite
 *   answered             any other incoming call
 *   out_answered / out_unanswered            outgoing, talk time or none
 *   internal_answered / internal_unanswered  internal, talk time or none
 *
 * Times: start_stamp is UTC. Days and hours are the caller's, in `tz`, worked
 * out per quarter-hour so a zone with a :30 or :45 offset lands right, and so
 * a day that changes clocks is still exact.
 *
 * MCM_TENANT_REPORTS_V2 (19 Oct 2026): report/calls/list, the paged list of
 * exactly the calls summary counts (same CTE, same scope, same grouping), one
 * row per call. See `list` below and CONTRACT-calls-list.md.
 *
 * MCM_TENANT_REPORTS_V3 (19 Oct 2026): outgoing rows name the person called.
 * On an outgoing CDR contact_name is either the caller's own name (the switch
 * stamps the dialler) or the party called (a campaign lead, a contact). It is
 * now to.name when it is not the caller's own name; from.name is only ever the
 * calling person's. Nothing else changes; the other reports are untouched.
 *
 * MCM_TENANT_REPORTS_V4 (20 Oct 2026, CONTRACT-backend-gaps.md 1, 2, 5):
 *   report/calls/rings     rings offered to a person vs answered / not answered,
 *                          per queue / ring group / direct route (see `rings`).
 *   report/calls/quality   the good / poor MOS lines are the company's own when
 *                          Targets & settings saved them (company_settings
 *                          section analytics_targets: mosGood / mosPoor), else
 *                          4.0 / 3.6; result.thresholds says which (source).
 *                          MCM_TENANT_MOS_GOOD_AT_V1 (26 Oct 2026, AN-PH-3): good is
 *                          from the good line (at or above: 4.0 is good), as the
 *                          website's bandForMos; poor stays below the poor line.
 *   coaching notes         helpers/coachingNotes.js (capability "coaching-notes").
 *
 * MCM_TENANT_REPORTS_V5 (20 Oct 2026): an incoming call is credited to the
 * person who RECEIVED it. report/calls/users credited every call to the
 * `extension` of its first leg, and on an incoming call that column is the
 * caller's number whenever the call came straight in to a person (a call to
 * a number that rings / forwards to EXTENSION 1000 is stored as extension
 * <caller>, destination 1000, forward EXTENSION:1000) - so every person read
 * in: 0. The receiver of an incoming call is now, in this order, the first
 * of these that is a person of the company:
 *     forward_value (when forward_type is EXTENSION)  the person it was sent to
 *     extension                                       a queue agent / the leg's own person
 *     destination_number                              the person dialled
 *     vm_target_extension                             whose voicemail took it
 * (one leg per call is all call_history holds for an incoming call on this
 * platform today; when a call has several legs the first leg decides, as in
 * every other report). report/calls/rings uses the same receiver for an
 * incoming call routed some other way (IVR, number, voicemail) instead of
 * `extension` alone. Outgoing and internal calls are credited as before.
 * A queue call no agent took stays on the agent it was ringing (as v4):
 * outcome abandoned, so it is neither in nor missed for them.
 * capabilities + "calls-users-received".
 *
 * MCM_TENANT_REPORTS_V5_1 (24 Oct 2026, Analytics fix program P15 / P20 / P21):
 *   callsCte   an incoming call answered by a recorded message (context
 *              'message', destination '<uuid>.mp3', 7-43 s from a real caller:
 *              UCaaS 3 21 Sep rows 466-486) was dropped with the switch's own
 *              legs by "destination has letters". Inbound + context message
 *              legs are now kept; every other leg with letters still goes.
 *              calls/list shows the dialled number (caller_destination) in
 *              To for such a call, never the file name.
 *   prepare    a person's calls (user_uuids) include a voicemail left for
 *              them (vm_target_extension: UCaaS 3 row 3681, voicemail for
 *              3232, caller's number in `extension`). participantSql is the
 *              reach rule and is NOT changed: this only narrows the company
 *              (or reach) the caller may already read to one person.
 *   dids       an incoming call with no caller_destination is filed under
 *              its destination_number when that is a phone number (7+ digits,
 *              no letters) - UCaaS 3 rows 505 / 508 / 511 / 3681 were left
 *              out; a number row is kept only when it is a company number or
 *              took incoming calls, so a caller ID that is not the company's
 *              (an on-net A-leg, a campaign lead's leg) is no longer listed
 *              as a company number "Not named".
 *   queues     an extension calling a queue is stored direction Local
 *              (MCM_CDR_CALL_ROWS_V1: forward QUEUE, `extension` = the agent
 *              only when one picked up, billsec = talk after the pick-up).
 *              k.qoutcome is the queue's verdict for incoming AND internal
 *              queue calls (answered / abandoned / flowed_out / voicemail);
 *              k.outcome keeps the direction's own buckets, so the Internal
 *              and Missed figures of Calls & numbers do not move. rings
 *              counts a queue ring answered by qoutcome; users credits an
 *              internal queue call to its caller (caller_id_number) and, as
 *              the person it rang, to the agent who took it; calls/list
 *              shows it from the caller to the queue, agent = who picked up;
 *              a person's calls (user_uuids) include the queue calls they
 *              placed. Rows stored before that kit (Outbound + QUEUE) are
 *              read exactly as before (outgoing, no queue verdict): nothing
 *              is counted twice before or after its backfill.
 *   capabilities + "calls-person-voicemail".
 *
 * MCM_TENANT_CAMPAIGN_VM_V1 (26 Oct 2026, AN-PT-3 / AN-PT-4, owner decision):
 *   a call no person placed - stored Outbound with no `extension` (a campaign
 *   leg the dialler handed to a queue: UCaaS 3 row 608, "Test Progressive",
 *   queue flowed out to voicemail) - that ended in a person's voicemail
 *   (is_voicemail 1 on its first leg, vm_target_extension set) is that
 *   person's VOICEMAIL, not an outgoing call: k.dir 'in', so k.outcome
 *   'voicemail' (summary, calls/list, users, quality by direction); users
 *   credits it to vm_target_extension. k.cvm = 1 marks it. Numbers (dids) and
 *   cost read it exactly as before (the outgoing carrier leg: out_calls,
 *   outgoing minutes, the caller ID it used); rings, repeat callers and the
 *   queue verdict (qoutcome) leave it out, as before - nobody was rung, the
 *   lead did not call us. A row with a person on `extension` (an internal
 *   call to a colleague's voicemail) is not touched.
 *   capabilities + "calls-campaign-voicemail".
 *
 * MCM_TENANT_CAMPAIGN_VM_V2 (27 Oct 2026, owner decision 27 Oct): "no person
 *   on `extension`" also reads a phone number stored there - digits (a leading
 *   + allowed), 7 or more; a person's extension is 3 to 6 digits, and a device
 *   id such as 1000_web has letters, so an internal voicemail is not touched.
 *   Rows today: Sushil Company 2634 (the caller's number in `extension`) and
 *   2709 / 2755 / 2762 (a conference leg, 0000000000), voicemails left for
 *   1000 and 7242 that were read as outgoing calls nobody made. Transfer legs
 *   (context 'xfer') stay out of these reports as before.
 *   capabilities + "calls-campaign-voicemail-number-ext".
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPORTS = exports.CAPABILITIES = exports.ReportInputError = exports.planRange = exports.OUTCOME_LABEL = void 0;
const database_1 = __importDefault(require("../config/database"));
const sequelize_1 = require("sequelize");
const moment_timezone_1 = __importDefault(require("moment-timezone"));
const reportScope_1 = require("./reportScope");
const queueSeries_1 = require("./queueSeries");
/** What this kit installs. GET report/capabilities answers exactly this. */
exports.CAPABILITIES = {
    "calls-summary": true,
    "calls-repeat": true,
    "calls-dids": true,
    "calls-quality": true,
    "calls-cost": true,
    "calls-users": true,
    "calls-users-sms": true, /*MCM_TENANT_SMS_PER_PERSON_V1 calls/users carries sms_sent / sms_received (result.sms_counted)*/
    "calls-list": true, /*MCM_TENANT_REPORTS_V2*/
    "calls-rings": true, /*MCM_TENANT_REPORTS_V4*/
    "calls-quality-targets": true, /*MCM_TENANT_REPORTS_V4*/
    "coaching-notes": true, /*MCM_TENANT_REPORTS_V4*/
    "calls-users-received": true, /*MCM_TENANT_REPORTS_V5*/
    "calls-quality-good-at-line": true, /*MCM_TENANT_MOS_GOOD_AT_V1*/
    "calls-person-voicemail": true, /*MCM_TENANT_REPORTS_V5_1*/
    "calls-campaign-voicemail": true, /*MCM_TENANT_CAMPAIGN_VM_V1*/
    "calls-campaign-voicemail-number-ext": true, /*MCM_TENANT_CAMPAIGN_VM_V2*/
};
exports.OUTCOME_LABEL = {
    answered: "Answered",
    missed: "Missed",
    abandoned: "Abandoned in queue",
    flowed_out: "Sent on by the queue",
    voicemail: "Voicemail",
    blocked: "Blocked",
    out_answered: "Outgoing, answered",
    out_unanswered: "Outgoing, not answered",
    internal_answered: "Internal, answered",
    internal_unanswered: "Internal, not answered",
    other: "Other",
};
const GOOD_MOS = 4.0; // lib/call-quality.ts on the website: good from 4.0 (at or above) /*MCM_TENANT_MOS_GOOD_AT_V1*/
const FAIR_MOS = 3.6; // fair from 3.6 up to (not including) 4.0, poor below 3.6
/* Answered calls the network ended rather than a person. */
const DROPPED_CAUSES = [
    "MEDIA_TIMEOUT", "NORMAL_TEMPORARY_FAILURE", "NETWORK_OUT_OF_ORDER", "DESTINATION_OUT_OF_ORDER",
    "RECOVERY_ON_TIMER_EXPIRE", "SWITCH_CONGESTION", "BEARERCAPABILITY_NOTAVAIL", "SERVICE_UNAVAILABLE",
    "INTERWORKING", "PROTOCOL_ERROR", "NORMAL_CIRCUIT_CONGESTION",
];
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = { hour: 31, day: 400 };
class ReportInputError extends Error {
    constructor(message) {
        super(message);
        this.status = 422;
    }
}
exports.ReportInputError = ReportInputError;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const money = (v) => Math.round(num(v) * 1000) / 1000;
const round2 = (v) => Math.round(v * 100) / 100;
const pctOf = (part, whole) => (whole > 0 ? round2((part / whole) * 100) : null);
const digits = (v) => String(v !== null && v !== void 0 ? v : "").replace(/\D/g, "");
const showNumber = (d) => (d ? (d.length >= 10 ? `+${d}` : d) : "");
const clampInt = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
const cleanId = (v) => String(v !== null && v !== void 0 ? v : "").replace(/[^A-Za-z0-9_-]/g, "");
/** The range, zone and interval of a report request. */
const planRange = (request) => {
    const body = request || {};
    let tz = String(body.tz || body.timezone || "UTC").trim();
    if (tz === "Asia/Calcutta")
        tz = "Asia/Kolkata";
    if (!moment_timezone_1.default.tz.zone(tz))
        throw new ReportInputError("tz must be a known IANA zone");
    const from = String(body.from || "").slice(0, 10);
    const to = String(body.to || "").slice(0, 10);
    if (!DATE_ONLY.test(from) || !DATE_ONLY.test(to))
        throw new ReportInputError("from and to are required as YYYY-MM-DD");
    const start = moment_timezone_1.default.tz(from, "YYYY-MM-DD", tz).startOf("day");
    const end = moment_timezone_1.default.tz(to, "YYYY-MM-DD", tz).endOf("day");
    if (!start.isValid() || !end.isValid() || end.isBefore(start))
        throw new ReportInputError("to must not be before from");
    const days = end.diff(start, "days") + 1;
    if (days > MAX_DAYS.day)
        throw new ReportInputError(`a report covers at most ${MAX_DAYS.day} days`);
    let interval = String(body.interval || "").toLowerCase();
    if (interval !== "hour" && interval !== "day")
        interval = days <= 2 ? "hour" : "day";
    if (interval === "hour" && days > MAX_DAYS.hour)
        interval = "day";
    return {
        from, to, tz, interval, days,
        utcFrom: start.clone().utc().format("YYYY-MM-DD HH:mm:ss"),
        utcTo: end.clone().utc().format("YYYY-MM-DD HH:mm:ss"),
    };
};
exports.planRange = planRange;
/** The people, offices and numbers of the company (main database), for names and offices. */
const directoryOf = async (companyUuid) => {
    const mainDb = (0, database_1.default)(process.env.DB_NAME);
    const [users, sites, dids] = await Promise.all([
        mainDb.query("SELECT uuid, extension, first_name, last_name, site_uuid, deleted_at FROM users WHERE company_uuid = :c AND extension IS NOT NULL AND extension <> '' ORDER BY (deleted_at IS NULL) ASC, id ASC", { replacements: { c: companyUuid }, type: sequelize_1.QueryTypes.SELECT }),
        mainDb.query("SELECT uuid, name FROM sites WHERE company_uuid = :c", { replacements: { c: companyUuid }, type: sequelize_1.QueryTypes.SELECT }),
        mainDb.query("SELECT did_number, did_name, site_uuid, forward_call_actions, deleted_at FROM did_numbers WHERE company_uuid = :c ORDER BY (deleted_at IS NULL) ASC, id ASC", { replacements: { c: companyUuid }, type: sequelize_1.QueryTypes.SELECT }),
    ]);
    /* Later rows win, and the query puts current people/numbers last. */
    const byExt = new Map();
    const byUuid = new Map();
    users.forEach((u) => {
        const person = {
            uuid: String(u.uuid || ""),
            extension: String(u.extension || ""),
            name: `${u.first_name || ""} ${u.last_name || ""}`.trim(),
            site_uuid: u.site_uuid ? String(u.site_uuid) : null,
            current: !u.deleted_at,
        };
        byExt.set(person.extension, person);
        byUuid.set(person.uuid, person);
    });
    const siteName = new Map(sites.map((s) => [String(s.uuid), String(s.name || "").trim() || "Unnamed office"]));
    const didInfo = new Map();
    dids.forEach((d) => {
        let actions = d.forward_call_actions;
        if (typeof actions === "string") {
            try {
                actions = JSON.parse(actions);
            }
            catch (_e) {
                actions = null;
            }
        }
        const bh = (actions && actions.call_handling && actions.call_handling.business_hours) || {};
        const route = String(bh.type || "").trim();
        const routeLabel = String(bh.label || "").trim();
        didInfo.set(digits(d.did_number), {
            number: String(d.did_number || "").trim(),
            label: String(d.did_name || "").trim(),
            routes_to: routeLabel ? (route ? `${routeLabel} (${route.toLowerCase()})` : routeLabel) : route ? route.toLowerCase() : "",
            site_uuid: d.site_uuid ? String(d.site_uuid) : null,
        });
    });
    return { byExt, byUuid, siteName, didInfo };
};
/** Extensions of the named people (company only), for the user_uuids filter. */
const extensionsOfUsers = async (companyUuid, userUuids) => {
    const uuids = Array.from(new Set((userUuids || []).map(cleanId).filter(Boolean))).slice(0, 2000);
    if (!uuids.length)
        return [];
    const rows = await (0, database_1.default)(process.env.DB_NAME).query("SELECT extension FROM users WHERE company_uuid = :c AND uuid IN (:u) AND extension IS NOT NULL AND extension <> ''", { replacements: { c: companyUuid, u: uuids }, type: sequelize_1.QueryTypes.SELECT });
    return rows.map((r) => String(r.extension));
};
/*MCM_TENANT_CAMPAIGN_VM_V1 a voicemail no person placed (see the header), over the first leg f */
/*MCM_TENANT_CAMPAIGN_VM_V2 no person: `extension` empty, or a phone number (7+ digits) on a leg that is not a transfer leg */
const CAMPAIGN_VM_SQL = "(f.direction = 'Outbound' AND COALESCE(f.is_voicemail, 0) = 1 AND (COALESCE(f.extension, '') = '' OR (CHAR_LENGTH(f.extension) >= 7 AND f.extension REGEXP '^[+]{0,1}[0-9]{7,}' AND f.extension NOT REGEXP '[^0-9+]' AND COALESCE(f.context, '') <> 'xfer')) AND COALESCE(f.vm_target_extension, '') <> '')";
/**
 * The calls of a report, one row per call, as three CTEs: g (legs grouped by
 * call), c (with the first leg's fields) and k (with the outcome). `where` is
 * extra SQL over the legs (already escaped).
 */
const callsCte = (sequelize, range, scope, where, list) => `
WITH g AS (
    SELECT COALESCE(NULLIF(ch.sipcall_id, ''), CONCAT('row-', ch.id)) AS call_id,
           MIN(ch.id) AS first_id,
           SUM(COALESCE(ch.billsec, 0)) AS talk,
           SUM(COALESCE(ch.charge, 0)) AS charge,
           MAX(COALESCE(ch.is_voicemail, 0)) AS vm,
           MAX(COALESCE(ch.is_missed, 0)) AS qmiss,
           MAX(CASE WHEN ch.waitsec REGEXP '^[0-9]+$' THEN CAST(ch.waitsec AS UNSIGNED) END) AS waitsec,
           MIN(ch.mos) AS mos,
           MAX(ch.jitter_ms) AS jitter,
           MAX(CASE WHEN ch.recording_file IS NOT NULL AND ch.recording_file <> '' THEN 1 ELSE 0 END) AS has_rec,
           MAX(CASE WHEN ${queueSeries_1.FLOW_OUT_MARK.replace(/call_flow/g, "ch.call_flow")} THEN 1 ELSE 0 END) AS flow_out${list ? `,
           COUNT(*) AS legs,
           MAX(ch.end_stamp) AS last_end,
           MAX(CASE WHEN ${list.hit || "1 = 1"} THEN 1 ELSE 0 END) AS hit` : ""}
    FROM call_history ch
    WHERE ch.is_deleted = 'N'
      AND ch.start_stamp BETWEEN ${sequelize.escape(range.utcFrom)} AND ${sequelize.escape(range.utcTo)}
      AND ch.context <> 'xfer'
      AND (ch.destination_number IS NULL OR ch.destination_number NOT REGEXP '[a-zA-Z]'
           OR (ch.direction = 'Inbound' AND ch.context = 'message') /*MCM_TENANT_REPORTS_V5_1 answered by a recorded message*/)
      AND ${(0, reportScope_1.scopeSql)(sequelize, scope, "ch.")}
      ${where ? `AND ${where}` : ""}
    GROUP BY call_id
),
c AS (
    SELECT g.*, f.sipcall_id, f.start_stamp,
           CASE WHEN ${CAMPAIGN_VM_SQL} THEN 'in' /*MCM_TENANT_CAMPAIGN_VM_V1 a voicemail left for a person*/
                ELSE CASE LOWER(f.direction) WHEN 'inbound' THEN 'in' WHEN 'outbound' THEN 'out' WHEN 'local' THEN 'internal' ELSE 'other' END END AS dir,
           CASE WHEN ${CAMPAIGN_VM_SQL} THEN 1 ELSE 0 END AS cvm, /*MCM_TENANT_CAMPAIGN_VM_V1*/
           UPPER(COALESCE(f.status, '')) AS status,
           UPPER(COALESCE(f.forward_type, '')) AS ftype,
           f.forward_value, f.forward_name, f.extension, f.destination_number,
           f.caller_id_number, f.caller_destination, f.contact_name, f.site_uuid,
           UPPER(COALESCE(f.hangup_cause, '')) AS hangup_cause${list ? ", f.display_caller_number, f.did_name, f.vm_target_extension" : ""}
    FROM g JOIN call_history f ON f.id = g.first_id
),
k AS (
    SELECT c.*,
           CASE
             WHEN c.status IN ('BLOCKED', 'SPAM') THEN 'blocked'
             WHEN c.dir = 'in' AND c.vm = 1 THEN 'voicemail'
             WHEN c.dir = 'in' AND c.ftype = 'QUEUE' AND (c.qmiss = 1 OR c.talk = 0) THEN IF(c.flow_out = 1, 'flowed_out', 'abandoned')
             WHEN c.dir = 'in' AND c.talk = 0 THEN 'missed'
             WHEN c.dir = 'in' THEN 'answered'
             WHEN c.dir = 'out' THEN IF(c.talk > 0, 'out_answered', 'out_unanswered')
             WHEN c.dir = 'internal' THEN IF(c.talk > 0, 'internal_answered', 'internal_unanswered')
             ELSE 'other'
           END AS outcome,
           CASE /*MCM_TENANT_REPORTS_V5_1 the queue's verdict, incoming or internal (an extension calling a queue is stored Local)*/
             WHEN c.ftype <> 'QUEUE' OR c.dir NOT IN ('in', 'internal') OR c.status IN ('BLOCKED', 'SPAM') OR c.cvm = 1 /*MCM_TENANT_CAMPAIGN_VM_V1*/ THEN NULL
             WHEN c.vm = 1 THEN 'voicemail'
             WHEN c.qmiss = 1 OR c.talk = 0 THEN IF(c.flow_out = 1, 'flowed_out', 'abandoned')
             ELSE 'answered'
           END AS qoutcome
    FROM c
)`;
/** Everything a report needs before it runs: range, scope, filters. */
const prepare = async (tenantDbName, request, authUser) => {
    const range = (0, exports.planRange)(request);
    const sequelize = (0, database_1.default)(tenantDbName);
    const scope = await (0, reportScope_1.resolveReportScope)(tenantDbName, authUser, request);
    const extra = [];
    const queues = Array.from(new Set((Array.isArray(request === null || request === void 0 ? void 0 : request.queue_uuids) ? request.queue_uuids : []).map(cleanId).filter(Boolean)));
    if (queues.length)
        extra.push(`(ch.forward_type = 'QUEUE' AND ch.forward_value IN (${queues.map((q) => sequelize.escape(q)).join(", ")}))`);
    if (Array.isArray(request === null || request === void 0 ? void 0 : request.user_uuids) && request.user_uuids.length) {
        const exts = await extensionsOfUsers(scope.company_uuid, request.user_uuids);
        /*MCM_TENANT_REPORTS_V5_1 a voicemail left for the person is one of their calls; participantSql
          (also the reach rule) does not read vm_target_extension and stays as it is. */
        extra.push(exts.length
            ? `(${(0, reportScope_1.participantSql)(sequelize, exts, "ch.")} OR ch.vm_target_extension IN (${exts.map((e) => sequelize.escape(String(e))).join(", ")})`
                + ` OR (ch.direction = 'Local' AND ch.forward_type = 'QUEUE' AND ch.caller_id_number IN (${exts.map((e) => sequelize.escape(String(e))).join(", ")})))`
            : (0, reportScope_1.participantSql)(sequelize, exts, "ch."));
    }
    return { range, sequelize, scope, where: extra.join(" AND ") };
};
const run = (sequelize, sql) => sequelize.query(sql, { type: sequelize_1.QueryTypes.SELECT });
const scopeOut = (scope) => ({ level: scope.level, role: scope.role });
const rangeOut = (range) => ({ from: range.from, to: range.to, tz: range.tz, interval: range.interval });
/** Local time of a UTC quarter-hour slot ('YYYY-MM-DD HH' + quarter). */
const localOf = (hourUtc, quarter, tz) => moment_timezone_1.default.utc(`${hourUtc}:${String(num(quarter) * 15).padStart(2, "0")}`, "YYYY-MM-DD HH:mm").tz(tz);
const SLOT_SQL = "DATE_FORMAT(k.start_stamp, '%Y-%m-%d %H') AS h, FLOOR(MINUTE(k.start_stamp) / 15) AS q";
/* ------------------------------------------------------------------ summary */
const summary = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const rows = await run(sequelize, `${callsCte(sequelize, range, scope, where)}
        SELECT ${SLOT_SQL}, k.dir, k.outcome, COUNT(*) AS n, SUM(k.talk) AS talk, SUM(k.charge) AS charge
        FROM k GROUP BY h, q, k.dir, k.outcome`);
    const fmt = queueSeries_1.BUCKET_FORMAT[range.interval].moment;
    const keys = (0, queueSeries_1.bucketKeys)(range.from, range.to, range.tz, range.interval);
    const buckets = new Map(keys.map((key) => [key, { start: key, in: 0, out: 0, internal: 0, missed: 0 }]));
    const heat = new Map();
    const outcomes = {};
    const totals = { calls: 0, in: 0, out: 0, internal: 0, answered: 0, missed: 0, abandoned: 0, flowed_out: 0, voicemail: 0, blocked: 0, talk_seconds: 0, charge: 0 };
    for (const r of rows) {
        const n = num(r.n);
        const local = localOf(r.h, r.q, range.tz);
        const key = local.format(fmt);
        const b = buckets.get(key);
        const dir = r.dir === "in" || r.dir === "out" || r.dir === "internal" ? r.dir : null;
        if (b && dir) {
            b[dir] += n;
            if (r.outcome === "missed" || r.outcome === "abandoned")
                b.missed += n;
        }
        const hk = `${local.day()}_${local.hour()}`;
        heat.set(hk, (heat.get(hk) || 0) + n);
        outcomes[r.outcome] = (outcomes[r.outcome] || 0) + n;
        totals.calls += n;
        if (dir)
            totals[dir] += n;
        if (r.outcome in totals)
            totals[r.outcome] += n;
        totals.talk_seconds += num(r.talk);
        totals.charge += num(r.charge);
    }
    totals.charge = money(totals.charge);
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        totals,
        buckets: Array.from(buckets.values()),
        heat: Array.from(heat.entries()).map(([k, count]) => { const [dow, hour] = k.split("_").map(Number); return { dow, hour, count }; }).sort((a, b) => a.dow - b.dow || a.hour - b.hour),
        outcomes: Object.entries(outcomes).map(([key, count]) => ({ key, status: exports.OUTCOME_LABEL[key] || key, count })).sort((a, b) => b.count - a.count),
    };
};
/* ----------------------------------------------------------- repeat callers */
const repeatCallers = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const limit = clampInt(request === null || request === void 0 ? void 0 : request.limit, 1, 500, 100);
    const minCalls = clampInt(request === null || request === void 0 ? void 0 : request.min_calls, 2, 1000, 2);
    const cte = `${callsCte(sequelize, range, scope, where)},
        r AS (
          SELECT REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '') AS caller, k.*
          FROM k WHERE k.dir = 'in' AND k.outcome <> 'blocked' AND k.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1 the lead did not call*/
        ),
        p AS (
          SELECT r.caller, COUNT(*) AS calls,
                 SUM(r.outcome = 'answered') AS answered,
                 SUM(r.outcome IN ('missed', 'abandoned')) AS abandoned,
                 SUM(r.outcome = 'voicemail') AS voicemail,
                 MAX(r.start_stamp) AS last_at,
                 SUBSTRING_INDEX(GROUP_CONCAT(TRIM(r.caller_id_number) ORDER BY r.start_stamp DESC SEPARATOR '\\n'), '\\n', 1) AS shown,
                 SUBSTRING_INDEX(GROUP_CONCAT(r.outcome ORDER BY r.start_stamp DESC SEPARATOR ','), ',', 1) AS last_outcome,
                 SUBSTRING_INDEX(GROUP_CONCAT(NULLIF(TRIM(r.contact_name), '') ORDER BY r.start_stamp DESC SEPARATOR '\\n'), '\\n', 1) AS name,
                 GROUP_CONCAT(DISTINCT CASE WHEN r.ftype = 'QUEUE' THEN NULLIF(TRIM(r.forward_name), '') END ORDER BY r.forward_name SEPARATOR '\\n') AS queues
          FROM r WHERE r.caller <> '' GROUP BY r.caller HAVING COUNT(*) >= ${minCalls}
        )`;
    const [rows, count] = await Promise.all([
        run(sequelize, `${cte} SELECT * FROM p ORDER BY p.calls DESC, p.last_at DESC LIMIT ${limit}`),
        run(sequelize, `${cte} SELECT COUNT(*) AS numbers, COALESCE(SUM(p.calls), 0) AS calls FROM p`),
    ]);
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        total_numbers: num(count[0] && count[0].numbers),
        total_calls: num(count[0] && count[0].calls),
        rows: rows.map((r) => ({
            number: r.shown || showNumber(r.caller),
            name: r.name || "",
            calls: num(r.calls),
            answered: num(r.answered),
            abandoned: num(r.abandoned),
            voicemail: num(r.voicemail),
            queues: r.queues ? Array.from(new Set(String(r.queues).split("\n").filter(Boolean))) : [],
            last_status: exports.OUTCOME_LABEL[r.last_outcome] || r.last_outcome || "",
            last_at: r.last_at ? moment_timezone_1.default.utc(r.last_at).toISOString() : null,
        })),
    };
};
/* ------------------------------------------------------------------ numbers */
const dids = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const target = clampInt(request === null || request === void 0 ? void 0 : request.sl_seconds, 1, 600, 20);
    const [rows, directory] = await Promise.all([
        run(sequelize, `${callsCte(sequelize, range, scope, where)},
        d AS (
          SELECT CASE
                   WHEN k.cvm = 1 THEN IF(LENGTH(REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '')) >= 7, REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', ''), '') /*MCM_TENANT_CAMPAIGN_VM_V1 as before: the outgoing leg*/
                   WHEN k.dir = 'in' AND COALESCE(k.caller_destination, '') <> '' THEN REGEXP_REPLACE(k.caller_destination, '[^0-9]', '')
                   WHEN k.dir = 'in' AND k.destination_number NOT REGEXP '[a-zA-Z]'
                        AND LENGTH(REGEXP_REPLACE(COALESCE(k.destination_number, ''), '[^0-9]', '')) >= 7
                     THEN REGEXP_REPLACE(k.destination_number, '[^0-9]', '') /*MCM_TENANT_REPORTS_V5_1 no caller_destination stored*/
                   WHEN k.dir = 'out' AND LENGTH(REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '')) >= 7
                     THEN REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '')
                   ELSE ''
                 END AS did, k.*
          FROM k
        )
        SELECT d.did,
               SUM(d.dir = 'in' AND d.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1*/ AND d.outcome <> 'blocked') AS offered,
               SUM(d.outcome = 'answered') AS answered,
               SUM(d.outcome IN ('missed', 'abandoned')) AS abandoned,
               SUM(d.outcome = 'voicemail' AND d.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1*/) AS voicemail,
               SUM(d.outcome = 'flowed_out') AS flowed_out,
               SUM(d.outcome = 'blocked') AS blocked,
               SUM(d.outcome = 'answered' AND d.waitsec IS NOT NULL) AS answered_measured,
               SUM(d.outcome = 'answered' AND d.waitsec IS NOT NULL AND d.waitsec <= ${target}) AS answered_within,
               SUM(d.dir = 'out' OR d.cvm = 1 /*MCM_TENANT_CAMPAIGN_VM_V1*/) AS out_calls,
               SUM(d.talk) AS talk,
               SUM(d.charge) AS charge,
               GROUP_CONCAT(DISTINCT CASE WHEN d.dir = 'in' AND d.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1*/ THEN NULLIF(TRIM(d.forward_name), '') END SEPARATOR '\\n') AS routes
        FROM d WHERE d.did <> '' GROUP BY d.did ORDER BY offered DESC, out_calls DESC`),
        directoryOf(scope.company_uuid),
    ]);
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        sl_seconds: target,
        /*MCM_TENANT_REPORTS_V5_1 a caller ID that is not a company number and took no incoming call is not a number of ours */
        rows: rows.filter((r) => directory.didInfo.has(r.did) || num(r.offered) > 0).map((r) => {
            const info = directory.didInfo.get(r.did) || null;
            const offered = num(r.offered);
            const answered = num(r.answered);
            const abandoned = num(r.abandoned);
            const measured = num(r.answered_measured);
            const routes = r.routes ? Array.from(new Set(String(r.routes).split("\n").filter(Boolean))) : [];
            return {
                did: (info && info.number) || showNumber(r.did),
                label: (info && info.label) || "",
                routes_to: routes.length ? routes.slice(0, 3).join(", ") : (info && info.routes_to) || "",
                office: info && info.site_uuid ? directory.siteName.get(info.site_uuid) || "" : "",
                calls: offered,
                offered,
                answered,
                abandoned,
                abandon_pct: pctOf(abandoned, offered),
                voicemail: num(r.voicemail),
                flowed_out: num(r.flowed_out),
                blocked: num(r.blocked),
                answered_measured: measured,
                answered_unmeasured: answered - measured,
                answered_within: num(r.answered_within),
                sl_pct: pctOf(num(r.answered_within), measured + abandoned),
                out_calls: num(r.out_calls),
                talk_seconds: num(r.talk),
                charge: money(r.charge),
                company_number: !!info,
            };
        }),
    };
};
/** Office of a call: its person's office, else the leg's site, else its number's office. */
const officeOf = (directory, ext, siteUuid, did) => {
    const person = ext ? directory.byExt.get(String(ext)) : null;
    const site = (person && person.site_uuid) || siteUuid || (did && directory.didInfo.get(did) ? directory.didInfo.get(did).site_uuid : null);
    return site ? directory.siteName.get(site) || "Office not found" : "No office";
};
/* ------------------------------------------------------------------ quality */
/*MCM_TENANT_REPORTS_V4 - the call-quality lines of Targets & settings.
 * The website saves them company-wide in the company_settings section
 * "analytics_targets" (src/pages/analytics/data/targets.ts). Read the same way
 * the website reads them: each value must be a number from 1 to 4.5 (rounded to
 * one decimal) or it falls back on its own; a good line that is not above the
 * poor line is no rule, so both fall back. No row, no table, or an unreadable
 * row = the platform lines (4.0 / 3.6), source "default". Good is from the
 * good line (at or above; MCM_TENANT_MOS_GOOD_AT_V1) and poor below the poor line. */
const TARGET_MIN = 1, TARGET_MAX = 4.5;
const checkMos = (value) => {
    if (value === null || value === undefined || value === "" || typeof value === "boolean")
        return null;
    const n = typeof value === "number" ? value : Number(String(value).trim());
    if (!Number.isFinite(n) || n < TARGET_MIN || n > TARGET_MAX)
        return null;
    return Number(n.toFixed(1));
};
const readQualityTargets = (stored) => {
    let raw = stored;
    if (typeof raw === "string") {
        try {
            raw = JSON.parse(raw);
        }
        catch (_e) {
            raw = null;
        }
    }
    raw = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const good = checkMos(raw.mosGood), poor = checkMos(raw.mosPoor);
    let out = { good_above: good !== null && good !== void 0 ? good : GOOD_MOS, poor_below: poor !== null && poor !== void 0 ? poor : FAIR_MOS, source: good !== null || poor !== null ? "company" : "default" };
    if (out.poor_below >= out.good_above)
        out = { good_above: GOOD_MOS, poor_below: FAIR_MOS, source: "default" };
    return out;
};
exports.readQualityTargets = readQualityTargets;
const qualityTargets = async (sequelize) => {
    try {
        const rows = await run(sequelize, "SELECT settings FROM company_settings WHERE section = 'analytics_targets' LIMIT 1");
        return (0, exports.readQualityTargets)(rows && rows[0] ? rows[0].settings : null);
    }
    catch (_e) {
        return (0, exports.readQualityTargets)(null); /* no company_settings table yet */
    }
};
const quality = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const worstN = clampInt(request === null || request === void 0 ? void 0 : request.worst, 1, 100, 20);
    const cte = callsCte(sequelize, range, scope, where);
    /*MCM_TENANT_REPORTS_V4 the company's own lines (Targets & settings), else 4.0 / 3.6. Numbers
      checked and rounded to one decimal before they reach the SQL. */
    const targets = await qualityTargets(sequelize);
    const GOOD = targets.good_above.toFixed(1), POOR = targets.poor_below.toFixed(1);
    const dropped = DROPPED_CAUSES.map((c) => `'${c}'`).join(", ");
    const [head, byDir, byExt, worst, directory] = await Promise.all([
        run(sequelize, `${cte}
            SELECT SUM(k.mos IS NOT NULL) AS measured, AVG(k.mos) AS avg_mos,
                   SUM(k.mos >= ${GOOD}) AS good, SUM(k.mos >= ${POOR} AND k.mos < ${GOOD}) AS fair, SUM(k.mos < ${POOR}) AS poor, /*MCM_TENANT_MOS_GOOD_AT_V1 4.0 is good*/
                   AVG(k.jitter) AS jitter, SUM(k.talk > 0) AS answered,
                   SUM(k.talk > 0 AND k.hangup_cause IN (${dropped})) AS dropped
            FROM k`),
        run(sequelize, `${cte}
            SELECT k.dir, COUNT(*) AS measured, AVG(k.mos) AS avg_mos, SUM(k.mos < ${POOR}) AS poor, AVG(k.jitter) AS jitter
            FROM k WHERE k.mos IS NOT NULL GROUP BY k.dir`),
        run(sequelize, `${cte}
            SELECT k.extension, k.site_uuid, COUNT(*) AS measured, SUM(k.mos) AS sum_mos, SUM(k.mos < ${POOR}) AS poor,
                   SUM(k.jitter) AS sum_jitter, SUM(k.jitter IS NOT NULL) AS n_jitter
            FROM k WHERE k.mos IS NOT NULL GROUP BY k.extension, k.site_uuid`),
        run(sequelize, `${cte}
            SELECT k.sipcall_id, k.extension, k.dir, k.mos, k.jitter, k.has_rec, k.start_stamp
            FROM k WHERE k.mos IS NOT NULL AND k.mos < ${POOR} ORDER BY k.mos ASC, k.start_stamp DESC LIMIT ${worstN}`),
        directoryOf(scope.company_uuid),
    ]);
    const h = head[0] || {};
    const measured = num(h.measured);
    const offices = new Map();
    byExt.forEach((r) => {
        const office = officeOf(directory, r.extension, r.site_uuid, null);
        const o = offices.get(office) || { office, calls: 0, sum_mos: 0, poor: 0, sum_jitter: 0, n_jitter: 0 };
        o.calls += num(r.measured);
        o.sum_mos += num(r.sum_mos);
        o.poor += num(r.poor);
        o.sum_jitter += num(r.sum_jitter);
        o.n_jitter += num(r.n_jitter);
        offices.set(office, o);
    });
    const DIR_LABEL = { in: "Incoming", out: "Outgoing", internal: "Internal", other: "Other" };
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        thresholds: targets, /*MCM_TENANT_REPORTS_V4 { good_above, poor_below, source: company | default } */
        measured,
        avg_mos: measured ? round2(num(h.avg_mos)) : null,
        poor: num(h.poor),
        poor_pct: pctOf(num(h.poor), measured),
        avg_jitter_ms: h.jitter == null ? null : round2(num(h.jitter)),
        answered: num(h.answered),
        dropped: num(h.dropped),
        bands: [
            { band: "good", count: num(h.good) },
            { band: "fair", count: num(h.fair) },
            { band: "poor", count: num(h.poor) },
        ],
        by_direction: byDir.map((r) => ({
            direction: r.dir,
            label: DIR_LABEL[r.dir] || r.dir,
            calls: num(r.measured),
            avg_mos: round2(num(r.avg_mos)),
            poor: num(r.poor),
            jitter_ms: r.jitter == null ? null : round2(num(r.jitter)),
        })).sort((a, b) => b.calls - a.calls),
        by_office: Array.from(offices.values()).map((o) => ({
            office: o.office,
            calls: o.calls,
            avg_mos: o.calls ? round2(o.sum_mos / o.calls) : null,
            poor: o.poor,
            jitter_ms: o.n_jitter ? round2(o.sum_jitter / o.n_jitter) : null,
        })).sort((a, b) => b.calls - a.calls),
        worst: worst.map((w) => {
            const person = w.extension ? directory.byExt.get(String(w.extension)) : null;
            return {
                sipcall_id: w.sipcall_id,
                user: person ? person.name || person.extension : w.extension ? `Extension ${w.extension}` : "",
                extension: w.extension || "",
                direction: w.dir,
                mos: round2(num(w.mos)),
                jitter_ms: w.jitter == null ? null : round2(num(w.jitter)),
                has_recording: num(w.has_rec) === 1,
                start_stamp: w.start_stamp ? moment_timezone_1.default.utc(w.start_stamp).toISOString() : null,
            };
        }),
    };
};
/* --------------------------------------------------------------------- cost */
const cost = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const cte = `${callsCte(sequelize, range, scope, where)},
        d AS (
          SELECT CASE
                   WHEN k.dir = 'in' AND k.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1*/ THEN REGEXP_REPLACE(COALESCE(k.caller_destination, ''), '[^0-9]', '')
                   WHEN (k.dir = 'out' OR k.cvm = 1) AND LENGTH(REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '')) >= 7
                     THEN REGEXP_REPLACE(COALESCE(k.caller_id_number, ''), '[^0-9]', '')
                   ELSE ''
                 END AS did, k.*
          FROM k
        )`;
    const [slots, byNumber, byOffice, directory] = await Promise.all([
        run(sequelize, `${cte}
            SELECT DATE_FORMAT(d.start_stamp, '%Y-%m-%d %H') AS h, FLOOR(MINUTE(d.start_stamp) / 15) AS q,
                   COUNT(*) AS n, SUM(d.charge > 0) AS billed, SUM(d.charge) AS charge,
                   SUM(CASE WHEN d.dir = 'out' OR d.cvm = 1 /*MCM_TENANT_CAMPAIGN_VM_V1*/ THEN d.talk ELSE 0 END) AS out_talk
            FROM d GROUP BY h, q`),
        run(sequelize, `${cte}
            SELECT d.did, SUM(d.charge > 0) AS billed, COUNT(*) AS calls, SUM(d.charge) AS charge, SUM(d.talk) AS talk
            FROM d GROUP BY d.did HAVING SUM(d.charge) > 0 ORDER BY SUM(d.charge) DESC`),
        run(sequelize, `${cte}
            SELECT d.extension, d.site_uuid, d.did, COUNT(*) AS calls, SUM(d.charge) AS charge,
                   SUM(CASE WHEN d.dir = 'out' OR d.cvm = 1 /*MCM_TENANT_CAMPAIGN_VM_V1*/ THEN d.talk ELSE 0 END) AS out_talk
            FROM d GROUP BY d.extension, d.site_uuid, d.did`),
        directoryOf(scope.company_uuid),
    ]);
    const days = new Map((0, queueSeries_1.bucketKeys)(range.from, range.to, range.tz, "day").map((day) => [day, { day, calls: 0, billed_calls: 0, sms: null }]));
    let callCharge = 0;
    let outTalk = 0;
    let billed = 0;
    let calls = 0;
    slots.forEach((s) => {
        const day = localOf(s.h, s.q, range.tz).format("YYYY-MM-DD");
        const d = days.get(day);
        if (d) {
            d.calls += num(s.charge);
            d.billed_calls += num(s.billed);
        }
        callCharge += num(s.charge);
        outTalk += num(s.out_talk);
        billed += num(s.billed);
        calls += num(s.n);
    });
    const offices = new Map();
    byOffice.forEach((r) => {
        const office = officeOf(directory, r.extension, r.site_uuid, r.did);
        const o = offices.get(office) || { office, calls: 0, out_seconds: 0, call_charge: 0, sms_charge: null };
        o.calls += num(r.calls);
        o.out_seconds += num(r.out_talk);
        o.call_charge += num(r.charge);
        offices.set(office, o);
    });
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        calls,
        billed_calls: billed,
        call_charge: money(callCharge),
        /* Text messages are kept by sms-api, not in this database: the page
           counts them from the message log, and these say so by being null. */
        sms_charge: null,
        out_minutes: Math.round(outTalk / 60),
        out_seconds: outTalk,
        by_day: Array.from(days.values()).map((d) => (Object.assign(Object.assign({}, d), { calls: money(d.calls) }))),
        by_number: byNumber.map((r) => {
            const info = r.did ? directory.didInfo.get(r.did) : null;
            return {
                did: r.did ? (info && info.number) || showNumber(r.did) : "",
                label: r.did ? (info && info.label) || "" : "No number (extension caller ID)",
                billed_calls: num(r.billed),
                calls: num(r.calls),
                charge: money(r.charge),
                talk_seconds: num(r.talk),
            };
        }),
        by_office: Array.from(offices.values()).map((o) => ({
            office: o.office,
            calls: o.calls,
            out_minutes: Math.round(o.out_seconds / 60),
            call_charge: money(o.call_charge),
            sms_charge: null,
        })).sort((a, b) => b.call_charge - a.call_charge || b.calls - a.calls),
    };
};
/*MCM_TENANT_SMS_PER_PERSON_V1 (27 Oct 2026, AN-PG-1) - text messages per person, for report/calls/users.
 *
 * WHERE THEY ARE. sms-api keeps one MongoDB document per text (collection did_message_lists; each
 * conversation in did_sms_lists). Nothing about texts is in the tenant databases. The SMS log
 * (Analytics > Business Phone > SMS log; sms-api POST sms/logs) lists the company's documents
 * (companyId) whose conversation exists, and the page counts a text as SENT when its direction - else its
 * conversation's - reads "out" or "mt", otherwise as RECEIVED (website data/sms-figures.ts smsDirection).
 * The same documents and the same reading here, so the people's totals add up to the SMS log's
 * Sent / Received for the same days.
 * WHOSE. A text is the person's on userUuid (who sent it; for a received text, whom it was for), else the
 * person named at the end of its chatId; only people of the company with an extension count (as for calls).
 * RANGE AND REACH. The report's from / to in its time zone (createdAt between utcFrom and utcTo), and the
 * same reach as the call rows: the whole company; the people of a location / group scope (by extension);
 * an own scope (an agent) only the person themself (user_uuid). user_uuids narrows to those people.
 * queue_uuids (one queue's calls) has no texts: null, as before.
 * SAFE. Reads only (one aggregate, counts only). The connection is SMS_DB_CONNECTION_STR in tenant-api's
 * .env; the driver is tenant-api's own "mongodb" if it ever has one, else SMS_MONGO_DRIVER (default:
 * sms-api's, on this server). Unset, unreachable, slow (SMS_TIMEOUT_MS) or any error: sms_sent /
 * sms_received stay null exactly as before and sms_counted is false - the call figures never wait on or
 * fail with the text figures. The log line [REPORT_SMS] names the error class only, never the address.
 */
const SMS_TIMEOUT_MS = 4000;
const SMS_UUID_TAIL = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/i;
const SMS_NOTE = "Text messages are counted from the SMS log: a sent text to the person who sent it, a received text to the person it was for.";
let smsClient = null;
const smsDb = async () => {
    const url = String(process.env.SMS_DB_CONNECTION_STR || "").trim();
    if (!url)
        return null;
    if (!smsClient) {
        let driver;
        try {
            driver = require("mongodb");
        }
        catch (_e) {
            driver = require(process.env.SMS_MONGO_DRIVER || "/var/www/prod/sms-api/node_modules/mongodb");
        }
        const client = new driver.MongoClient(url, { maxPoolSize: 2, serverSelectionTimeoutMS: SMS_TIMEOUT_MS, connectTimeoutMS: SMS_TIMEOUT_MS });
        smsClient = client.connect().catch((error) => { smsClient = null; throw error; });
    }
    const client = await smsClient;
    return client.db(process.env.SMS_DB_NAME || undefined);
};
/** Map user_uuid -> { sent, received } for the people in reach, or null when the texts cannot be counted. */
const smsByPerson = async (range, scope, directory, request) => {
    if (Array.isArray(request === null || request === void 0 ? void 0 : request.queue_uuids) && request.queue_uuids.length)
        return null;
    const work = (async () => {
        const db = await smsDb();
        if (!db)
            return null;
        const from = new Date(`${range.utcFrom.replace(" ", "T")}.000Z`);
        const to = new Date(`${range.utcTo.replace(" ", "T")}.999Z`);
        const groups = await db.collection("did_message_lists").aggregate([
            { $match: { companyId: scope.company_uuid, createdAt: { $gte: from, $lte: to } } },
            { $project: { _id: 0, userUuid: 1, chatId: 1, direction: 1 } },
            /* the SMS log lists a text only when its conversation exists (sms-api smsLogs) */
            { $lookup: { from: "did_sms_lists", let: { chatId: "$chatId" }, pipeline: [{ $match: { $expr: { $eq: ["$chatId", "$$chatId"] } } }, { $limit: 1 }, { $project: { _id: 0, d: "$metaData.direction" } }], as: "t" } },
            { $match: { t: { $ne: [] } } },
            { $group: { _id: { u: "$userUuid", c: "$chatId", d: { $ifNull: ["$direction", { $first: "$t.d" }] } }, n: { $sum: 1 } } },
        ], { maxTimeMS: SMS_TIMEOUT_MS }).toArray();
        const personOf = (v) => { const p = directory.byUuid.get(String(v !== null && v !== void 0 ? v : "").trim()); return p && p.extension ? p : null; };
        const only = Array.isArray(request === null || request === void 0 ? void 0 : request.user_uuids) && request.user_uuids.length ? new Set(request.user_uuids.map(cleanId)) : null;
        const allowed = scope.level === "company" ? null : new Set(scope.extensions || []);
        const per = new Map();
        for (const g of groups) {
            const key = g._id || {};
            const tail = SMS_UUID_TAIL.exec(String(key.c || ""));
            const person = personOf(key.u) || (tail ? personOf(tail[1]) : null);
            if (!person)
                continue;
            if (only && !only.has(person.uuid))
                continue;
            if (scope.level === "own" ? person.uuid !== scope.user_uuid : allowed && !allowed.has(person.extension))
                continue;
            const said = String(key.d !== null && key.d !== void 0 ? key.d : "").toLowerCase();
            const t = per.get(person.uuid) || { sent: 0, received: 0 };
            if (said.includes("out") || said.includes("mt"))
                t.sent += num(g.n);
            else
                t.received += num(g.n);
            per.set(person.uuid, t);
        }
        return per;
    })();
    let timer = null;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), SMS_TIMEOUT_MS + 1000); });
    try {
        const got = await Promise.race([work, late]);
        if (got === "late") {
            work.catch(() => null);
            console.warn("[REPORT_SMS] text counts not counted: no answer in time");
            return null;
        }
        return got;
    }
    catch (error) {
        console.warn("[REPORT_SMS] text counts not counted:", String((error && (error.codeName || error.name)) || "error"));
        return null;
    }
    finally {
        clearTimeout(timer);
    }
};
/* -------------------------------------------------------------------- users */
/*MCM_TENANT_REPORTS_V5 the person an incoming call reached (see the header), as SQL over k
  joined to its first leg f2; '' when none of the candidates is a person of the company. */
const receiverSql = (sequelize, personExts) => {
    if (!personExts.length)
        return "''";
    const inList = personExts.map((e) => sequelize.escape(e)).join(", ");
    return `CASE
             WHEN k.ftype = 'EXTENSION' AND k.forward_value IN (${inList}) THEN k.forward_value
             WHEN k.extension IN (${inList}) THEN k.extension
             WHEN k.destination_number IN (${inList}) THEN k.destination_number
             WHEN f2.vm_target_extension IN (${inList}) THEN f2.vm_target_extension
             ELSE '' END`;
};
exports.receiverSql = receiverSql;
/** The same rule in JS, for one call row (rings): first candidate that is a person. */
const receiverOf = (c, isPerson) => {
    const pick = (v) => { const s = String(v !== null && v !== void 0 ? v : "").trim(); return s && isPerson(s) ? s : ""; };
    return (c.ftype === "EXTENSION" ? pick(c.forward_value) : "") || pick(c.extension) || pick(c.destination_number) || pick(c.vm_target_extension) || "";
};
exports.receiverOf = receiverOf;
const USER_NOTES = [
    "An incoming call is credited to the person it reached: the extension it was forwarded to, else the queue agent on the call, else the extension dialled, else whose voicemail took it.",
    "Outgoing calls are credited to the caller; internal calls to the caller and to the person called.",
    "A campaign call that ended in a person's voicemail is that person's voicemail, not an outgoing call.", /*MCM_TENANT_CAMPAIGN_VM_V1*/
];
const users = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    /* A call belongs to the person on its `extension` (who placed it); an
       incoming call to the person who received it (MCM_TENANT_REPORTS_V5);
       an internal call also belongs to the person it rang. */
    const directory = await directoryOf(scope.company_uuid);
    const personExts = Array.from(directory.byExt.keys()).filter(Boolean);
    const recv = receiverSql(sequelize, personExts);
    const smsPending = smsByPerson(range, scope, directory, request); /*MCM_TENANT_SMS_PER_PERSON_V1 beside the call query, never fails*/
    const rows = await run(sequelize, `${callsCte(sequelize, range, scope, where)},
        o AS (
          SELECT CASE WHEN k.cvm = 1 THEN COALESCE(f2.vm_target_extension, '') /*MCM_TENANT_CAMPAIGN_VM_V1 whose voicemail it is*/
                      WHEN k.dir = 'in' THEN ${recv}
                      WHEN k.dir = 'internal' AND k.ftype = 'QUEUE' THEN COALESCE(k.caller_id_number, '') /*MCM_TENANT_REPORTS_V5_1 the caller; extension is the agent*/
                      ELSE COALESCE(k.extension, '') END AS ext, k.*
          FROM k JOIN call_history f2 ON f2.id = k.first_id
        ),
        a AS (
          SELECT o.ext, 'own' AS side, o.dir, o.outcome, o.talk FROM o WHERE o.ext <> ''
          UNION ALL
          SELECT kc.callee AS ext, 'callee' AS side, kc.dir, kc.outcome, kc.talk
          FROM (SELECT k.*, CASE WHEN k.ftype = 'QUEUE' THEN COALESCE(k.extension, '') ELSE COALESCE(k.destination_number, '') END AS callee,
                       CASE WHEN k.ftype = 'QUEUE' THEN COALESCE(k.caller_id_number, '') ELSE COALESCE(k.extension, '') END AS caller FROM k) kc
          WHERE kc.dir = 'internal' AND kc.callee <> '' AND kc.callee <> kc.caller /*MCM_TENANT_REPORTS_V5_1 an internal queue call rang the agent who took it*/
        )
        SELECT a.ext,
               SUM(a.outcome = 'answered') AS inbound,
               SUM(a.dir = 'out') AS outbound,
               SUM(a.dir = 'internal') AS internal,
               SUM(a.outcome = 'missed' OR (a.side = 'callee' AND a.outcome = 'internal_unanswered')) AS missed,
               SUM(a.outcome = 'voicemail') AS voicemail,
               SUM(CASE WHEN a.outcome IN ('answered', 'out_answered', 'internal_answered') THEN a.talk ELSE 0 END) AS talk
        FROM a GROUP BY a.ext`);
    const sms = await smsPending; /*MCM_TENANT_SMS_PER_PERSON_V1 Map user_uuid -> { sent, received }, or null: not counted*/
    /* Rows for people only, and only the people inside the scope. */
    const allowed = scope.level === "company" ? null : new Set(scope.extensions || []);
    const out = [];
    rows.forEach((r) => {
        const ext = String(r.ext || "");
        const person = directory.byExt.get(ext);
        if (!person)
            return;
        if (allowed && !allowed.has(ext))
            return;
        out.push({
            user_uuid: person.uuid,
            extension: ext,
            in: num(r.inbound),
            out: num(r.outbound),
            internal: num(r.internal),
            missed: num(r.missed),
            voicemail: num(r.voicemail),
            talk_seconds: num(r.talk),
            /*MCM_TENANT_SMS_PER_PERSON_V1 texts from sms-api's message log (smsByPerson); null when not counted */
            sms_sent: sms ? (sms.get(person.uuid) || { sent: 0 }).sent : null,
            sms_received: sms ? (sms.get(person.uuid) || { received: 0 }).received : null,
        });
    });
    if (sms) { /*MCM_TENANT_SMS_PER_PERSON_V1 a person who texted but made or took no call in the range still has a row*/
        const listed = new Set(out.map((r) => r.user_uuid));
        sms.forEach((t, uuid) => {
            const person = directory.byUuid.get(uuid);
            if (!person || listed.has(uuid))
                return;
            out.push({ user_uuid: uuid, extension: person.extension, in: 0, out: 0, internal: 0, missed: 0, voicemail: 0, talk_seconds: 0, sms_sent: t.sent, sms_received: t.received });
        });
    }
    out.sort((a, b) => b.in + b.out + b.internal - (a.in + a.out + a.internal));
    return { range: rangeOut(range), scope: scopeOut(scope), rows: out, notes: sms ? USER_NOTES.concat([SMS_NOTE]) : USER_NOTES, sms_counted: Boolean(sms) }; /*MCM_TENANT_SMS_PER_PERSON_V1*/
};
/* ------------------------------------------------------------------- rings */
/* MCM_TENANT_REPORTS_V4 - report/calls/rings: rings offered to a person and
 * whether they answered, per route (queue, ring group, direct).
 *
 * WHAT IS RECORDED. call_history keeps one row per call (the legs a switch
 * makes to ring each phone are not stored as calls - the "Outbound/extension"
 * device legs are left out exactly as summary leaves them out). What a call's
 * row says about who was rung:
 *   ring group (forward_type GROUP/DEPARTMENT)  `members` = every extension it
 *            rang; `extension` = the member who took it. Each member is one
 *            offer; answered only for the member who took it.
 *   queue    `extension` = the agent who took the call, or the agent being
 *            rung when the caller gave up (real rows: is_missed 1 with the
 *            agent on it). Other agents a queue tried are NOT stored per call
 *            (queue-agent-service keeps only a running no-answer counter on
 *            the agent, reset on every answer, with no date) - so a queue
 *            agent's not_answered counts only the calls that ended on them.
 *            by_route has every queue call (offered / answered by an agent).
 *   direct   incoming to a person (forward_type EXTENSION: forward_value) and
 *            internal calls (the callee, destination_number): one offer.
 *   other    an incoming call routed some other way (IVR, number) whose
 *            `extension` is a company person: one offer to that person.
 * answered = the call's outcome is answered (summary's outcome: talk time, no
 * voicemail; internal: talk time and no voicemail). Everything else rung is
 * not answered (no answer, caller hung up while it rang, busy, voicemail).
 * Ring time: queue = the caller's measured wait (waitsec) where the switch
 * measured it; else the row's duration minus talk time (seconds from the
 * start of the call to the answer, or to the end when nobody answered).
 * Blocked calls and outgoing calls are not rings.
 * Same calls, scope and filters as summary (callsCte + prepare); people
 * outside the caller's scope get no row, as on report/calls/users.
 */
const RING_NOTES = [
    "Ring groups: every member the group rang is one ring; only the member who took the call answered it.",
    "Queues: a call records only the agent who took it, or the agent it was ringing when the caller hung up. Other agents the queue tried are not stored per call, so a queue agent's not_answered counts only calls that ended on them; by_route counts every queue call.",
    "Direct and internal calls: one ring to the person called.",
    "Incoming calls routed some other way (IVR, a number, voicemail): one ring to the person it reached - the extension it was forwarded to, the extension dialled, or whose voicemail took it.", /*MCM_TENANT_REPORTS_V5*/
];
const rings = async (tenantDbName, request, authUser) => {
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const [calls, directory] = await Promise.all([
        run(sequelize, `${callsCte(sequelize, range, scope, where)}
        SELECT k.dir, k.ftype, k.forward_value, k.forward_name, k.extension, k.destination_number, k.outcome, k.qoutcome /*MCM_TENANT_REPORTS_V5_1*/, k.vm, k.waitsec,
               f2.members, f2.vm_target_extension /*MCM_TENANT_REPORTS_V5*/, GREATEST(COALESCE(f2.duration, 0) - COALESCE(f2.billsec, 0), 0) AS ring_s
        FROM k JOIN call_history f2 ON f2.id = k.first_id
        WHERE k.dir IN ('in', 'internal') AND k.outcome <> 'blocked' AND k.cvm = 0 /*MCM_TENANT_CAMPAIGN_VM_V1 nobody was rung*/`),
        directoryOf(scope.company_uuid),
    ]);
    const allowed = scope.level === "company" ? null : new Set(scope.extensions || []);
    const wantedUuids = Array.isArray(request === null || request === void 0 ? void 0 : request.user_uuids) && request.user_uuids.length
        ? new Set(request.user_uuids.map((u) => String(u !== null && u !== void 0 ? u : "").trim()))
        : null;
    const personAt = (ext) => {
        const e = String(ext !== null && ext !== void 0 ? ext : "").trim();
        const p = e ? directory.byExt.get(e) : null;
        if (!p)
            return null;
        if (allowed && !allowed.has(e))
            return null;
        if (wantedUuids && !wantedUuids.has(p.uuid))
            return null;
        return p;
    };
    const rows = new Map();
    const routes = new Map();
    const add = (person, route, answered, vm, ringS) => {
        const key = `${person.extension}|${route.type}|${route.id || ""}`;
        const r = rows.get(key) || { user_uuid: person.uuid, extension: person.extension, name: person.name || null,
            queue_uuid: route.type === "QUEUE" ? route.id || null : null, route_type: route.type, route_uuid: route.id || null,
            route_name: route.name || null, offered: 0, answered: 0, not_answered: 0, voicemail: 0, ring_sum: 0, ring_n: 0 };
        r.offered += 1;
        if (answered)
            r.answered += 1;
        else {
            r.not_answered += 1;
            if (vm)
                r.voicemail += 1;
        }
        if (ringS !== null && Number.isFinite(ringS)) {
            r.ring_sum += ringS;
            r.ring_n += 1;
        }
        if (!r.route_name && route.name)
            r.route_name = route.name;
        rows.set(key, r);
    };
    const addRoute = (route, answered, ringS) => {
        const key = `${route.type}|${route.id || ""}`;
        const r = routes.get(key) || { route_type: route.type, route_uuid: route.id || null, route_name: route.name || null,
            queue_uuid: route.type === "QUEUE" ? route.id || null : null, offered: 0, answered: 0, not_answered: 0, ring_sum: 0, ring_n: 0 };
        r.offered += 1;
        if (answered)
            r.answered += 1;
        else
            r.not_answered += 1;
        if (ringS !== null && Number.isFinite(ringS)) {
            r.ring_sum += ringS;
            r.ring_n += 1;
        }
        if (!r.route_name && route.name)
            r.route_name = route.name;
        routes.set(key, r);
    };
    for (const c of calls) {
        const vm = num(c.vm) === 1;
        const ringS = num(c.ring_s);
        const ext = String(c.extension || "").trim();
        if (c.ftype === "QUEUE") {
            const route = { type: "QUEUE", id: nz(c.forward_value), name: nz(c.forward_name) };
            const answered = (c.qoutcome || c.outcome) === "answered"; /*MCM_TENANT_REPORTS_V5_1 incoming and internal queue calls alike*/
            const wait = c.waitsec === null || c.waitsec === undefined ? null : num(c.waitsec);
            addRoute(route, answered, wait);
            const p = personAt(ext);
            if (p)
                add(p, route, answered, vm, wait);
            continue;
        }
        if (c.ftype === "GROUP" || c.ftype === "DEPARTMENT") {
            const route = { type: "GROUP", id: nz(c.forward_value), name: nz(c.forward_name) };
            const answeredCall = c.outcome === "answered";
            addRoute(route, answeredCall, ringS);
            const members = Array.from(new Set(String(c.members || "").split(",").map((m) => m.trim()).filter(Boolean)));
            if (!members.length && ext)
                members.push(ext);
            for (const m of members) {
                const p = personAt(m);
                if (p)
                    add(p, route, answeredCall && m === ext, vm, ringS);
            }
            continue;
        }
        if (c.dir === "internal") {
            const callee = [c.destination_number, c.forward_value].map((v) => String(v || "").trim()).find((v) => v && v !== ext && directory.byExt.has(v));
            const p = callee ? personAt(callee) : null;
            if (p)
                add(p, { type: "INTERNAL", id: null, name: null }, c.outcome === "internal_answered" && !vm, vm, ringS);
            continue;
        }
        /* incoming, direct to a person or some other route */
        const direct = c.ftype === "EXTENSION";
        /*MCM_TENANT_REPORTS_V5 the person it reached (same rule as report/calls/users); v4 read only `extension` here */
        const target = receiverOf(c, (v) => directory.byExt.has(v)) || null;
        const p = target ? personAt(target) : null;
        if (p)
            add(p, direct ? { type: "EXTENSION", id: null, name: null } : { type: "OTHER", id: c.ftype || null, name: c.ftype ? c.ftype.toLowerCase() : null }, c.outcome === "answered", vm, ringS);
    }
    const avg = (r) => (r.ring_n ? round2(r.ring_sum / r.ring_n) : null);
    const out = Array.from(rows.values()).map((r) => {
        const { ring_sum, ring_n } = r, rest = Object.assign({}, r);
        delete rest.ring_sum;
        delete rest.ring_n;
        return Object.assign(Object.assign({}, rest), { avg_ring_seconds: ring_n ? round2(ring_sum / ring_n) : null });
    }).sort((a, b) => b.offered - a.offered || String(a.extension).localeCompare(String(b.extension)) || String(a.route_type).localeCompare(String(b.route_type)));
    const people = new Map();
    let ringSum = 0, ringN = 0;
    rows.forEach((r) => {
        const p = people.get(r.user_uuid) || { user_uuid: r.user_uuid, extension: r.extension, name: r.name, offered: 0, answered: 0, not_answered: 0, voicemail: 0, ring_sum: 0, ring_n: 0 };
        ["offered", "answered", "not_answered", "voicemail", "ring_sum", "ring_n"].forEach((k) => { p[k] += r[k]; });
        people.set(r.user_uuid, p);
        ringSum += r.ring_sum;
        ringN += r.ring_n;
    });
    const byPerson = Array.from(people.values()).map((p) => ({ user_uuid: p.user_uuid, extension: p.extension, name: p.name,
        offered: p.offered, answered: p.answered, not_answered: p.not_answered, voicemail: p.voicemail,
        answer_pct: pctOf(p.answered, p.offered), avg_ring_seconds: avg(p) })).sort((a, b) => b.offered - a.offered);
    const totals = { offered: 0, answered: 0, not_answered: 0, voicemail: 0 };
    rows.forEach((r) => { totals.offered += r.offered; totals.answered += r.answered; totals.not_answered += r.not_answered; totals.voicemail += r.voicemail; });
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        rows: out,
        totals: Object.assign(Object.assign({}, totals), { answer_pct: pctOf(totals.answered, totals.offered), avg_ring_seconds: ringN ? round2(ringSum / ringN) : null }),
        by_person: byPerson,
        /* Queue and ring-group totals over every call routed there (also calls nobody took). Not shown to own-calls scope. */
        by_route: scope.level === "own" ? [] : Array.from(routes.values()).map((r) => ({ route_type: r.route_type, route_uuid: r.route_uuid, queue_uuid: r.queue_uuid,
            route_name: r.route_name, offered: r.offered, answered: r.answered, not_answered: r.not_answered,
            answer_pct: pctOf(r.answered, r.offered), avg_ring_seconds: avg(r) })).sort((a, b) => b.offered - a.offered),
        notes: RING_NOTES,
    };
};
/* ---------------------------------------------------------------- call list */
/* MCM_TENANT_REPORTS_V2 - report/calls/list: one row per call, paged.
 *
 * The rows are exactly the calls summary counts for the same body (the same
 * callsCte, scope, queue_uuids/user_uuids narrowing and grouping), so with
 * direction "all" and no search the rows over every page add up to
 * summary totals.calls, internal calls included.
 *
 * direction  all | in | out | internal (the call's direction), or
 *            missed    = outcome missed or abandoned (summary's buckets.missed:
 *                        an incoming call nobody talked on - the call list's
 *                        "Missed" rewrite - plus queue calls no agent took),
 *            voicemail = outcome voicemail (summary's totals.voicemail).
 * search     case-insensitive, any leg of the call: caller / dialled / DID
 *            numbers (as typed, and digits only), contact / caller-ID / DID /
 *            route names, extensions, and the names of the company's people
 *            and numbers. LIKE wildcards in the text are matched literally.
 *            Applied per call (a leg matching marks its call), so a filter
 *            never changes how a call is grouped or what its outcome is.
 * sort       time_desc (default) | time_asc | talk_desc, each ending on the
 *            call's first leg id, so a page boundary between calls that
 *            started in the same second is stable.
 */
const LIST_DIRECTIONS = {
    all: "1 = 1",
    in: "k.dir = 'in'",
    out: "k.dir = 'out'",
    internal: "k.dir = 'internal'",
    missed: "k.outcome IN ('missed', 'abandoned')",
    voicemail: "k.outcome = 'voicemail'",
};
const LIST_SORTS = {
    time_desc: "k.start_stamp DESC, k.first_id DESC",
    time_asc: "k.start_stamp ASC, k.first_id ASC",
    talk_desc: "k.talk DESC, k.start_stamp DESC, k.first_id DESC",
};
const LIST_OUTCOME = {
    answered: "answered", missed: "missed", abandoned: "abandoned", flowed_out: "flowed_out",
    voicemail: "voicemail", blocked: "blocked",
    out_answered: "answered", out_unanswered: "not_answered",
    internal_answered: "answered", internal_unanswered: "not_answered",
};
const SEARCH_TEXT_COLUMNS = ["caller_id_number", "display_caller_number", "caller_destination", "destination_number",
    "extension", "contact_name", "did_name", "forward_name", "destination_name"];
const SEARCH_NUMBER_COLUMNS = ["caller_id_number", "display_caller_number", "caller_destination", "destination_number", "extension"];
/** The text for LIKE ... ESCAPE '!': wildcards and the escape character itself are literal. */
const likeLiteral = (text) => text.replace(/[!%_]/g, (c) => `!${c}`);
/** "This leg matches the search", as SQL over call_history ch (values escaped). */
const searchLegSql = (sequelize, text, directory) => {
    const lower = text.toLowerCase();
    const pattern = sequelize.escape(`%${likeLiteral(lower)}%`);
    const parts = SEARCH_TEXT_COLUMNS.map((c) => `LOWER(COALESCE(ch.${c}, '')) LIKE ${pattern} ESCAPE '!'`);
    const d = digits(text);
    if (d.length >= 3) {
        const dp = sequelize.escape(`%${d}%`);
        SEARCH_NUMBER_COLUMNS.forEach((c) => parts.push(`REGEXP_REPLACE(COALESCE(ch.${c}, ''), '[^0-9]', '') LIKE ${dp}`));
    }
    /* People by name (or extension text) -> the legs they are on. */
    const exts = [];
    directory.byExt.forEach((p, ext) => { if (p.name && p.name.toLowerCase().includes(lower)) exts.push(ext); });
    if (exts.length) {
        const list = exts.slice(0, 2000).map((e) => sequelize.escape(e)).join(", ");
        parts.push(`ch.extension IN (${list})`, `ch.destination_number IN (${list})`);
    }
    /* Company numbers by their label -> calls in on / out from them. */
    const nums = [];
    directory.didInfo.forEach((info, key) => { if (key && info.label && info.label.toLowerCase().includes(lower)) nums.push(key); });
    if (nums.length) {
        const list = nums.slice(0, 2000).map((n) => sequelize.escape(n)).join(", ");
        parts.push(`REGEXP_REPLACE(COALESCE(ch.caller_destination, ''), '[^0-9]', '') IN (${list})`);
        parts.push(`(ch.direction = 'Outbound' AND REGEXP_REPLACE(COALESCE(ch.caller_id_number, ''), '[^0-9]', '') IN (${list}))`);
    }
    return `(${parts.join(" OR ")})`;
};
const iso = (v) => (v ? moment_timezone_1.default.utc(v).toISOString() : null);
/* MCM_TENANT_REPORTS_V3: names compared case- and space-insensitively. */
const sameName = (a, b) => String(a || "").trim().replace(/\s+/g, " ").toLowerCase() === String(b || "").trim().replace(/\s+/g, " ").toLowerCase();
const nz = (v) => { const s = String(v !== null && v !== void 0 ? v : "").trim(); return s || null; };
const callList = async (tenantDbName, request, authUser) => {
    const body = request || {};
    const direction = String(body.direction || "all").trim().toLowerCase();
    if (!(direction in LIST_DIRECTIONS))
        throw new ReportInputError(`direction must be one of ${Object.keys(LIST_DIRECTIONS).join(", ")}`);
    const sort = String(body.sort || "time_desc").trim().toLowerCase();
    if (!(sort in LIST_SORTS))
        throw new ReportInputError(`sort must be one of ${Object.keys(LIST_SORTS).join(", ")}`);
    if (body.search !== undefined && body.search !== null && typeof body.search !== "string" && typeof body.search !== "number")
        throw new ReportInputError("search must be text");
    const search = String(body.search !== null && body.search !== void 0 ? body.search : "").trim().slice(0, 100);
    const page = clampInt(body.page, 1, 100000, 1);
    const limit = clampInt(body.limit, 10, 100, 25);
    const { range, sequelize, scope, where } = await prepare(tenantDbName, request, authUser);
    const directory = await directoryOf(scope.company_uuid);
    const cte = callsCte(sequelize, range, scope, where, { hit: search ? searchLegSql(sequelize, search, directory) : null });
    const filter = `${LIST_DIRECTIONS[direction]}${search ? " AND k.hit = 1" : ""}`;
    const [counts, rows] = await Promise.all([
        run(sequelize, `${cte}
            SELECT COUNT(*) AS calls, COALESCE(SUM(k.dir = 'in'), 0) AS n_in, COALESCE(SUM(k.dir = 'out'), 0) AS n_out,
                   COALESCE(SUM(k.dir = 'internal'), 0) AS n_internal, COALESCE(SUM(${filter}), 0) AS matched
            FROM k`),
        run(sequelize, `${cte}
            SELECT k.* FROM k WHERE ${filter}
            ORDER BY ${LIST_SORTS[sort]} LIMIT ${limit} OFFSET ${(page - 1) * limit}`),
    ]);
    const c = counts[0] || {};
    const showCharge = scope.level === "company" || scope.level === "location";
    const person = (ext) => { const p = ext ? directory.byExt.get(String(ext)) : null; return p || null; };
    const numberOf = (raw) => { const d = digits(raw); const info = d ? directory.didInfo.get(d) : null; return { d, info }; };
    return {
        range: rangeOut(range),
        scope: scopeOut(scope),
        page,
        limit,
        total: num(c.matched),
        totals: { calls: num(c.calls), in: num(c.n_in), out: num(c.n_out), internal: num(c.n_internal) },
        rows: rows.map((r) => {
            const agentP = person(r.extension);
            let from, to, did = null;
            if (r.dir === "in") {
                /*MCM_TENANT_REPORTS_V5_1 a destination with letters is a switch target (a message file, a menu), not the number dialled */
                const dialled = nz(r.caller_destination) || (/[a-zA-Z]/.test(String(r.destination_number || "")) ? null : nz(r.destination_number));
                const via = numberOf(dialled);
                did = via.info ? via.info.number : via.d.length >= 7 ? showNumber(via.d) : null;
                const answeredBy = agentP || person(r.destination_number);
                from = { number: nz(r.caller_id_number), name: num(r.cvm) === 1 && /^outbound call$/i.test(String(r.contact_name || "").trim()) ? null : nz(r.contact_name), extension: null }; /*MCM_TENANT_CAMPAIGN_VM_V1 "Outbound Call" is the switch's placeholder, not the lead's name*/
                to = {
                    number: dialled,
                    name: (via.info && via.info.label) || null,
                    extension: answeredBy ? answeredBy.extension : null,
                };
            }
            else if (r.dir === "out") {
                const via = numberOf(r.caller_id_number);
                did = via.info ? via.info.number : via.d.length >= 7 ? showNumber(via.d) : null;
                /*MCM_TENANT_REPORTS_V3 contact_name names the party called unless it is the caller's own
                  name; the caller is the person on the extension (a web phone's "1000_web" is person 1000).
                  When the caller is no known person, contact_name cannot be told apart and names nobody. */
                const callerP = agentP || person(String(r.extension || "").replace(/_[A-Za-z]+$/, ""));
                const callerName = (callerP && callerP.name) || null;
                const contact = nz(r.contact_name);
                const calledName = contact && callerName && !sameName(contact, callerName) ? contact : null;
                from = { number: nz(r.caller_id_number), name: callerName, extension: nz(r.extension) };
                const callee = person(r.destination_number);
                const calleeName = callee && callee.name && !(callerName && sameName(callee.name, callerName)) ? callee.name : null;
                to = { number: nz(r.destination_number), name: calledName || calleeName, extension: callee ? callee.extension : null };
            }
            else if (r.ftype === "QUEUE") {
                /*MCM_TENANT_REPORTS_V5_1 an extension calling a queue (stored Local): the caller is caller_id_number, the
                  agent (extension) is whoever picked up, or nobody */
                const callerP = person(r.caller_id_number);
                from = { number: nz(r.caller_id_number), name: (callerP && callerP.name) || null, extension: callerP ? callerP.extension : null };
                to = { number: nz(r.destination_number), name: nz(r.forward_name), extension: nz(r.destination_number) };
            }
            else {
                const callee = person(r.destination_number);
                from = { number: nz(r.caller_id_number) || nz(r.extension), name: (agentP && agentP.name) || nz(r.contact_name), extension: nz(r.extension) };
                to = { number: nz(r.destination_number), name: callee ? callee.name || null : null, extension: nz(r.destination_number) };
            }
            const sip = String(r.call_id || "");
            return {
                id: sip.startsWith("row-") ? null : sip,
                sipcall_id: nz(r.sipcall_id),
                start: iso(r.start_stamp),
                end: iso(r.last_end),
                direction: r.dir,
                outcome: LIST_OUTCOME[r.outcome] || (num(r.talk) > 0 ? "answered" : "not_answered"),
                from,
                to,
                did,
                route: r.ftype ? { type: r.ftype, id: nz(r.forward_value), name: nz(r.forward_name) } : null,
                agent: agentP ? { extension: agentP.extension, name: agentP.name || null } : { extension: null, name: null },
                talk_seconds: num(r.talk),
                wait_seconds: r.waitsec === null || r.waitsec === undefined ? null : num(r.waitsec),
                mos: r.mos === null || r.mos === undefined ? null : round2(num(r.mos)),
                charge: showCharge ? money(r.charge) : null,
                has_recording: num(r.has_rec) === 1,
                legs: num(r.legs),
            };
        }),
    };
};
exports.REPORTS = {
    summary,
    "repeat-callers": repeatCallers,
    dids,
    quality,
    cost,
    users,
    list: callList, /*MCM_TENANT_REPORTS_V2*/
    rings, /*MCM_TENANT_REPORTS_V4*/
};
