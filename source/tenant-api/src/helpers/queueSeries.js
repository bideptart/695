"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assembleQueueSeries = exports.measure = exports.addCounts = exports.emptyCounts = exports.planQueueSeries = exports.bucketKeys = exports.buildSql = exports.caseFor = exports.targetsFor = exports.sanitiseQueueUuid = exports.QueueSeriesInputError = exports.FLOW_OUT_MARK = exports.BUCKET_FORMAT = exports.MAX_DAYS = exports.DEFAULT_TARGET = void 0;
/**
 * Service level by interval and by day, from totals.
 *
 * The queue report answers "how did this queue do over the range" with one
 * figure. Anyone running a contact centre also needs "when did it go wrong":
 * the same figures per hour and per day, so a bad afternoon is visible as a
 * bad afternoon and not as a slightly worse week. This module plans that
 * query and turns its rows into the response; everything in it is pure so it
 * can be tested without a database.
 *
 * Rules, all of them deliberate:
 *
 *   - Every bucket figure is computed from counts, and every total is the sum
 *     of those counts. A percentage is never averaged with another
 *     percentage: a queue that took 2 calls at 100% and 200 calls at 40% did
 *     not run at 70%.
 *   - The call log records, per queue call, whether an agent ever came on the
 *     line (`is_missed`). On a queue call that is the only thing that settles
 *     answered versus abandoned - the queue answers the caller straight away
 *     to play hold music, so talk time alone reads every abandon as handled.
 *   - A hang-up inside the queue's own floor is a misdial, not a customer
 *     giving up. It is counted, set aside, and left out of both service level
 *     and abandon rate.
 *   - Service level is answered within the queue's target over the calls that
 *     could be judged: answered calls whose wait was recorded, plus abandons
 *     beyond the floor. An answered call whose wait nobody measured is
 *     reported as `answered_unmeasured` rather than silently counted as slow
 *     or as instant.
 *   - Speed of answer is the mean wait of the calls somebody answered.
 *   - A caller the queue sent on - to voicemail, a menu, an extension, or
 *     whose wait the queue ended itself - did not give up and was not
 *     served: a flow-out. The call log marks one in its routing record
 *     (`call_flow.flow_out`). It stays in offered, is its own count
 *     (`flow_outs`), and is out of abandoned and out of the service-level
 *     denominator. Abandon rate is over everything a caller could have
 *     abandoned: answered, abandoned and flowed out. Rows written before the
 *     mark existed carry none and still read as abandons.
 *   - Buckets are calendar hours or days in the caller's timezone (the one the
 *     report screens already send). Hours with no calls are still in the
 *     series, at zero, so a chart shows the quiet hour as quiet.
 *   - `waiting` is a live figure and a historical bucket has none; it is 0 by
 *     contract so a client can lay a live snapshot over the same shape.
 *   - `sla_within_20_sec_percent` is a deprecated alias of
 *     `service_level_percent`, kept for one release for the readers that still
 *     use the old name. It is measured against the queue's target, not 20.
 */
const moment_timezone_1 = __importDefault(require("moment-timezone"));
exports.DEFAULT_TARGET = { percent: 80, seconds: 20, short_abandon_seconds: 5 };
/** The return call of an in-queue callback: placed by the platform, so
 *  Outbound on the call log, but the queue interaction that carries the
 *  caller's whole wait. Admitted to the series alongside inbound calls. */
exports.CALLBACK_RETURN_MARK = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(call_flow), call_flow, NULL), '$.callback.return')), '') = 'true'";
/** Hour buckets over a long range make a series nobody can read; days carry further. */
exports.MAX_DAYS = { hour: 31, day: 400 };
exports.BUCKET_FORMAT = {
    hour: { sql: "%Y-%m-%d %H:00", moment: "YYYY-MM-DD HH:00" },
    day: { sql: "%Y-%m-%d", moment: "YYYY-MM-DD" },
};
/**
 * The flow-out mark in the call log's routing record, as SQL over the
 * `call_flow` column. Never NULL and never an error: an empty or invalid
 * record reads as unmarked, so a plain `NOT (...)` keeps the row. Single
 * quotes only (the tenant databases run with ANSI_QUOTES).
 */
exports.FLOW_OUT_MARK = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(call_flow), call_flow, NULL), '$.flow_out')), '') = 'true'";
/** Bad input, reported as 422 by the caller. */
class QueueSeriesInputError extends Error {
    constructor() {
        super(...arguments);
        this.status = 422;
    }
}
exports.QueueSeriesInputError = QueueSeriesInputError;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** Only what a Mongo id or uuid can contain; anything else cannot reach the SQL. */
const sanitiseQueueUuid = (value) => String(value !== null && value !== void 0 ? value : "").replace(/[^A-Za-z0-9_-]/g, "");
exports.sanitiseQueueUuid = sanitiseQueueUuid;
const clamp = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n))
        return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
};
/**
 * One target per selected queue, from the three maps the gateway sends
 * (seconds and floor exactly as the existing queue report receives them,
 * percent alongside). A queue absent from a map keeps the platform default
 * for that figure. Bounds mirror the sender and the editor.
 */
const targetsFor = (queueUuids, request) => {
    const seconds = request.service_levels || {};
    const percents = request.service_level_percents || {};
    const floors = request.short_abandons || {};
    const targets = {};
    queueUuids.forEach((uuid) => {
        const secondsRaw = Number(seconds[uuid]);
        targets[uuid] = {
            percent: clamp(percents[uuid], 1, 100, exports.DEFAULT_TARGET.percent),
            /* Zero or missing means "never set", which is the default - not one second. */
            seconds: Number.isFinite(secondsRaw) && secondsRaw > 0 ? clamp(secondsRaw, 1, 600, exports.DEFAULT_TARGET.seconds) : exports.DEFAULT_TARGET.seconds,
            /* Zero is a real choice here ("count every hang-up") and is kept. */
            short_abandon_seconds: clamp(floors[uuid], 0, 60, exports.DEFAULT_TARGET.short_abandon_seconds),
        };
    });
    return targets;
};
exports.targetsFor = targetsFor;
/** CASE queue_uuid WHEN '...' THEN n ... ELSE fallback END, on sanitised ids only. */
const caseFor = (targets, field, fallback) => {
    const arms = Object.entries(targets)
        .map(([uuid, target]) => [(0, exports.sanitiseQueueUuid)(uuid), target[field]])
        .filter(([uuid]) => uuid.length > 0)
        .map(([uuid, value]) => `WHEN '${uuid}' THEN ${value}`);
    return arms.length ? `CASE queue_uuid ${arms.join(" ")} ELSE ${fallback} END` : String(fallback);
};
exports.caseFor = caseFor;
/**
 * The query. One row per queue per bucket. The inner query folds the call
 * log's rows into one row per call first, so a call that left two rows (a
 * transfer, a second leg) is counted once and its wait summed once.
 */
const buildSql = (granularity, targets) => {
    const sl = (0, exports.caseFor)(targets, "seconds", exports.DEFAULT_TARGET.seconds);
    const sa = (0, exports.caseFor)(targets, "short_abandon_seconds", exports.DEFAULT_TARGET.short_abandon_seconds);
    // The caller's wait, or the whole call when the wait was never stamped: on
    // an abandoned queue call the two are the same thing.
    const abandonWait = "GREATEST(COALESCE(waitsec, 0), COALESCE(duration, 0))";
    // Sent on by the queue rather than hung up: neither an abandon nor a misdial.
    const flowOut = "is_answered = 0 AND is_voicemail = 0 AND flow_out_mark = 1";
    return `
SELECT queue_uuid,
    DATE_FORMAT(CONVERT_TZ(start_stamp, '+00:00', :tz), '${exports.BUCKET_FORMAT[granularity].sql}') AS bucket,
    COUNT(*) AS offered,
    SUM(is_answered) AS answered,
    SUM(CASE WHEN is_answered = 1 AND waitsec IS NOT NULL THEN 1 ELSE 0 END) AS answered_measured,
    SUM(CASE WHEN is_answered = 1 AND waitsec IS NOT NULL AND waitsec <= (${sl}) THEN 1 ELSE 0 END) AS answered_within_target,
    SUM(CASE WHEN is_answered = 1 AND waitsec IS NOT NULL THEN waitsec ELSE 0 END) AS answered_wait_total,
    SUM(is_voicemail) AS voicemail,
    SUM(CASE WHEN ${flowOut} THEN 1 ELSE 0 END) AS flow_outs,
    SUM(CASE WHEN is_answered = 0 AND is_voicemail = 0 AND flow_out_mark = 0 AND ${abandonWait} < (${sa}) THEN 1 ELSE 0 END) AS short_abandons,
    SUM(CASE WHEN is_answered = 0 AND is_voicemail = 0 AND flow_out_mark = 0 AND ${abandonWait} >= (${sa}) THEN 1 ELSE 0 END) AS abandoned
FROM (
    SELECT forward_value AS queue_uuid,
        sipcall_id,
        MIN(start_stamp) AS start_stamp,
        MAX(CASE WHEN is_voicemail = 1 THEN 1 ELSE 0 END) AS is_voicemail,
        MAX(CASE WHEN COALESCE(is_voicemail, 0) = 0 AND (is_missed = 0 OR (is_missed IS NULL AND COALESCE(billsec, 0) > 0)) THEN 1 ELSE 0 END) AS is_answered,
        MAX(waitsec) AS waitsec,
        MAX(duration) AS duration,
        MAX(CASE WHEN ${exports.FLOW_OUT_MARK} THEN 1 ELSE 0 END) AS flow_out_mark
    FROM call_history
    WHERE forward_type = 'QUEUE'
        AND forward_value IN (:uuids)
        AND (direction IN ('Inbound', 'Local') OR ${exports.CALLBACK_RETURN_MARK}) /*MCM_TENANT_HISTORY_V1 Local: an extension calling a queue*/
        AND is_deleted = 'N'
        AND start_stamp BETWEEN :from AND :to
    GROUP BY forward_value, sipcall_id
) AS calls
GROUP BY queue_uuid, bucket
ORDER BY queue_uuid, bucket`.trim();
};
exports.buildSql = buildSql;
/**
 * Every calendar bucket between the two dates, in the zone, in order. On the
 * night clocks go back one local hour happens twice; the database folds both
 * into one label, so the list does too (one two-hour bucket, not a doubled
 * one). On the night clocks go forward the skipped hour is simply absent.
 */
const bucketKeys = (from, to, timezone, granularity) => {
    const keys = [];
    const cursor = moment_timezone_1.default.tz(from, "YYYY-MM-DD", timezone).startOf("day");
    const end = moment_timezone_1.default.tz(to, "YYYY-MM-DD", timezone).endOf("day");
    while (cursor.isSameOrBefore(end)) {
        const key = cursor.format(exports.BUCKET_FORMAT[granularity].moment);
        if (keys[keys.length - 1] !== key)
            keys.push(key);
        cursor.add(1, granularity);
    }
    return keys;
};
exports.bucketKeys = bucketKeys;
/** Validates the request and returns everything the repository needs to run it. */
const planQueueSeries = (request) => {
    var _a, _b, _c, _d;
    const granularity = String(request.granularity || "hour").toLowerCase();
    if (granularity !== "hour" && granularity !== "day") {
        throw new QueueSeriesInputError("granularity must be 'hour' or 'day'");
    }
    const timezone = String(request.timezone || "").trim();
    if (!timezone || !moment_timezone_1.default.tz.zone(timezone)) {
        throw new QueueSeriesInputError("timezone must be a known IANA zone");
    }
    const from = String((_b = (_a = request.filter_date) === null || _a === void 0 ? void 0 : _a.from) !== null && _b !== void 0 ? _b : "").slice(0, 10);
    const to = String((_d = (_c = request.filter_date) === null || _c === void 0 ? void 0 : _c.to) !== null && _d !== void 0 ? _d : "").slice(0, 10);
    if (!DATE_ONLY.test(from) || !DATE_ONLY.test(to)) {
        throw new QueueSeriesInputError("filter_date.from and filter_date.to are required as YYYY-MM-DD");
    }
    const start = moment_timezone_1.default.tz(from, "YYYY-MM-DD", timezone).startOf("day");
    const end = moment_timezone_1.default.tz(to, "YYYY-MM-DD", timezone).endOf("day");
    if (!start.isValid() || !end.isValid() || end.isBefore(start)) {
        throw new QueueSeriesInputError("filter_date.to must not be before filter_date.from");
    }
    const days = end.diff(start, "days") + 1;
    if (days > exports.MAX_DAYS[granularity]) {
        throw new QueueSeriesInputError(`a ${granularity} series covers at most ${exports.MAX_DAYS[granularity]} days`);
    }
    const queueUuids = Array.from(new Set((request.queue_uuids || []).map(exports.sanitiseQueueUuid).filter(Boolean)));
    if (!queueUuids.length) {
        throw new QueueSeriesInputError("queue_uuids must name at least one queue");
    }
    const targets = (0, exports.targetsFor)(queueUuids, request);
    return {
        granularity,
        timezone,
        from,
        to,
        queueUuids,
        targets,
        buckets: (0, exports.bucketKeys)(from, to, timezone, granularity),
        sql: (0, exports.buildSql)(granularity, targets),
        replacements: {
            tz: timezone,
            uuids: queueUuids,
            from: start.clone().utc().format("YYYY-MM-DD HH:mm:ss"),
            to: end.clone().utc().format("YYYY-MM-DD HH:mm:ss"),
        },
    };
};
exports.planQueueSeries = planQueueSeries;
const emptyCounts = () => ({
    offered: 0,
    answered: 0,
    answered_measured: 0,
    answered_unmeasured: 0,
    answered_within_target: 0,
    answered_wait_total: 0,
    abandoned: 0,
    short_abandons: 0,
    voicemail: 0,
    flow_outs: 0,
});
exports.emptyCounts = emptyCounts;
const addCounts = (into, add) => {
    Object.keys(into).forEach((key) => {
        into[key] += add[key];
    });
    return into;
};
exports.addCounts = addCounts;
const round1 = (value) => Math.round(value * 10) / 10;
/**
 * Percentages and the mean, from one set of counts. Nulls, not zeros, when
 * there is nothing to judge: an hour with no calls has no service level, and
 * printing 0% for it would read as an hour of total failure.
 */
const measure = (counts) => {
    const judged = counts.answered_measured + counts.abandoned;
    const outcomes = counts.answered + counts.abandoned + (counts.flow_outs || 0);
    const serviceLevel = judged ? round1((counts.answered_within_target / judged) * 100) : null;
    return {
        service_level_percent: serviceLevel,
        sla_within_20_sec_percent: serviceLevel,
        abandon_percent: outcomes ? round1((counts.abandoned / outcomes) * 100) : null,
        asa_seconds: counts.answered_measured ? Math.round(counts.answered_wait_total / counts.answered_measured) : null,
        waiting: 0,
    };
};
exports.measure = measure;
const countsFromRow = (row) => {
    const n = (key) => Number((row === null || row === void 0 ? void 0 : row[key]) || 0) || 0;
    const answered = n("answered");
    const measured = n("answered_measured");
    return {
        offered: n("offered"),
        answered,
        answered_measured: measured,
        answered_unmeasured: Math.max(0, answered - measured),
        answered_within_target: n("answered_within_target"),
        answered_wait_total: n("answered_wait_total"),
        abandoned: n("abandoned"),
        short_abandons: n("short_abandons"),
        voicemail: n("voicemail"),
        flow_outs: n("flow_outs"),
    };
};
/** Rows from the query, in; the full response shape, out. Pure. */
const assembleQueueSeries = (rows, plan) => {
    const byQueue = {};
    plan.queueUuids.forEach((uuid) => {
        byQueue[uuid] = {};
    });
    (rows || []).forEach((row) => {
        const uuid = String((row === null || row === void 0 ? void 0 : row.queue_uuid) || "");
        const bucket = String((row === null || row === void 0 ? void 0 : row.bucket) || "");
        if (!byQueue[uuid] || !bucket)
            return;
        /* Two rows for one bucket cannot happen from GROUP BY, but summing is
           the safe reading if a driver ever splits them. */
        byQueue[uuid][bucket] = (0, exports.addCounts)(byQueue[uuid][bucket] || (0, exports.emptyCounts)(), countsFromRow(row));
    });
    const grandByBucket = {};
    plan.buckets.forEach((bucket) => {
        grandByBucket[bucket] = (0, exports.emptyCounts)();
    });
    const grandTotal = (0, exports.emptyCounts)();
    const queues = plan.queueUuids.map((uuid) => {
        const total = (0, exports.emptyCounts)();
        const series = plan.buckets.map((bucket) => {
            const counts = byQueue[uuid][bucket] || (0, exports.emptyCounts)();
            (0, exports.addCounts)(total, counts);
            (0, exports.addCounts)(grandByBucket[bucket], counts);
            return Object.assign(Object.assign({ bucket }, counts), (0, exports.measure)(counts));
        });
        (0, exports.addCounts)(grandTotal, total);
        return {
            queue_uuid: uuid,
            target: plan.targets[uuid],
            totals: Object.assign(Object.assign({}, total), (0, exports.measure)(total)),
            series,
        };
    });
    return {
        granularity: plan.granularity,
        timezone: plan.timezone,
        from: plan.from,
        to: plan.to,
        buckets: plan.buckets,
        queues,
        totals: {
            totals: Object.assign(Object.assign({}, grandTotal), (0, exports.measure)(grandTotal)),
            series: plan.buckets.map((bucket) => (Object.assign(Object.assign({ bucket }, grandByBucket[bucket]), (0, exports.measure)(grandByBucket[bucket])))),
        },
    };
};
exports.assembleQueueSeries = assembleQueueSeries;
//# sourceMappingURL=queueSeries.js.map