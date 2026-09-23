"use strict";
/*MCM_AUDIT_OUTCOME_V1
 *
 * What the audit trail records, and what happened.
 *
 * WHY THIS FILE EXISTS
 *
 * Until 20 Sep 2026 `middlewares/AuditTrail.js` opened its finish listener
 * with:
 *
 *     if (res.statusCode < 200 || res.statusCode >= 300) return;
 *
 * so `company_audit_logs` held successes and nothing else. Two things followed
 * from that, both measured on 104.194.8.181 ("reliablesite") on 20 Sep 2026:
 *
 *   1. `getMediaFile` hands a call recording over with `response.redirect(url)`
 *      (controllers/Media/MediaController.js:261), which is a 302. In the five
 *      days 15-19 Sep, nginx logged 661 x 302 on
 *      GET /api/media/<uuid>/recording/<file>, and the table held ZERO
 *      `recordings.play` rows. Control: the same table held 527 rows across 22
 *      other actions in the same window.
 *   2. In the same window the same route answered 4 x 401 and 3 x 403 and
 *      recorded none of them. Somebody being refused a call recording is
 *      precisely what an audit trail is for.
 *
 * The decision is kept here, apart from Express, so it can be tested without a
 * request, a response or a database. It is the exact twin of the frontend
 * specification module `src/lib/audit-outcome.ts` in mycountrymobile-web,
 * which carries the 16 tests this behaviour was agreed against.
 *
 * THE COLUMNS THIS DEPENDS ON
 *
 * `company_audit_logs.outcome` and `company_audit_logs.status_code` must exist
 * before anything here is switched on. A denial recorded without an outcome
 * column is indistinguishable from a success, which is worse than not
 * recording it. See migrations/20260920120000-company-audit-logs-outcome.js.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.normaliseStatusCode = exports.normaliseOutcome = exports.auditDecision = exports.AUDIT_OUTCOMES = void 0;

/** Every value `outcome` may hold. Anything else is stored as "succeeded",
 *  because the column is NOT NULL and a row is worth more than a crash. */
exports.AUDIT_OUTCOMES = Object.freeze(["succeeded", "denied", "rejected", "failed"]);

/**
 * Given the status the response finished with, is there something to record,
 * and what happened?
 *
 * A redirect is a success. That is the whole recording-playback defect: the
 * product delivers a recording by redirecting to a signed URL, so the audited
 * event and the 2xx test have never once been true at the same time.
 *
 * A refusal is worth more than a success. 401 and 403 on an audited route are
 * somebody being told no, and a trail that holds only the times people were
 * told yes cannot answer the question anyone ever asks of it.
 *
 * A server error is recorded because a mutation that failed partway is the
 * event most worth having later, and because silence there reads identically
 * to the request never happening.
 *
 * An ordinary 4xx - a validation refusal, a not-found - is noise on most
 * routes and evidence on a few, so it is off unless the rule opts in with
 * `record_rejections: true`.
 */
function auditDecision(statusCode, options) {
    var recordRejections = !!(options && options.recordRejections);
    var code = Number(statusCode);
    if (!Number.isFinite(code) || code < 100 || code > 599) {
        return { record: false, outcome: null, why: "no usable status code" };
    }
    if (code < 200) {
        return { record: false, outcome: null, why: "informational; the response is not finished" };
    }
    if (code < 400) {
        return {
            record: true,
            outcome: "succeeded",
            why: code < 300 ? "completed" : "redirect: the resource was handed over",
        };
    }
    if (code === 401 || code === 403) {
        return { record: true, outcome: "denied", why: "the caller was refused" };
    }
    if (code < 500) {
        return recordRejections
            ? { record: true, outcome: "rejected", why: "the request was rejected and this rule records that" }
            : { record: false, outcome: "rejected", why: "ordinary client error; this rule does not record it" };
    }
    return { record: true, outcome: "failed", why: "the server failed partway through" };
}
exports.auditDecision = auditDecision;

/** The column is VARCHAR(12) NOT NULL. Never hand it null, never hand it a
 *  word it does not know. */
function normaliseOutcome(outcome) {
    return exports.AUDIT_OUTCOMES.indexOf(outcome) === -1 ? "succeeded" : outcome;
}
exports.normaliseOutcome = normaliseOutcome;

/** SMALLINT UNSIGNED NULL. An HTTP status or nothing; never a string, never a
 *  number the column cannot hold. */
function normaliseStatusCode(statusCode) {
    var code = Number(statusCode);
    if (!Number.isFinite(code)) return null;
    code = Math.trunc(code);
    return code < 100 || code > 599 ? null : code;
}
exports.normaliseStatusCode = normaliseStatusCode;
